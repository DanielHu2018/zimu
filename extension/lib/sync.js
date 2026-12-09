// Saved words across the user's Chrome browsers, through chrome.storage.sync.
//
// chrome.storage.local stays the source of truth; the background worker mirrors it into
// sync storage and merges what other browsers wrote. Merging is a union by word+sentence
// (newest version of each wins); deletions are remembered as tombstones ("gone") so a word
// removed on one computer doesn't come back from another. Sync storage is small (about
// 100 KB, 8 KB per key), so the newest words that fit are synced and the rest stay local.

export const savedKey = (word, sentence) => `${word}\u0000${sentence}`;
const keyOf = (it) => savedKey(it.word, it.sentence);
const stamp = (it) => it.updatedAt || it.savedAt || 0;

export const SYNC_BUDGET = 60000; // saved words' share of chrome.storage.sync's 102,400 bytes (known words and progress use the rest)
export const CHUNK_BYTES = 7600; // per key (limit 8,192 including the key)
export const MAX_GONE = 300; // tombstones kept (newest)
export const PREFIX = 'zs:';

const bytes = (v) => new TextEncoder().encode(typeof v === 'string' ? v : JSON.stringify(v)).length;

/** Union of two saved lists, newest version of each word, minus tombstoned ones. Newest first. */
export function mergeSaved(a, b, gone = {}) {
  const map = new Map();
  for (const it of [...(a || []), ...(b || [])]) {
    if (!it || typeof it.word !== 'string') continue;
    const k = keyOf(it);
    const cur = map.get(k);
    if (!cur || stamp(it) > stamp(cur)) map.set(k, it);
  }
  return [...map.values()]
    .filter((it) => !(gone[keyOf(it)] >= stamp(it)))
    .sort((x, y) => (y.savedAt || 0) - (x.savedAt || 0));
}

/** Union of two tombstone maps (key -> deletion time), newest MAX_GONE kept. */
export function mergeGone(a = {}, b = {}) {
  const out = { ...a };
  for (const [k, t] of Object.entries(b || {})) if (!(out[k] >= t)) out[k] = t;
  const keys = Object.keys(out);
  if (keys.length <= MAX_GONE) return out;
  return Object.fromEntries(keys.sort((x, y) => out[y] - out[x]).slice(0, MAX_GONE).map((k) => [k, out[k]]));
}

/** Tombstones for words that were in `before` and aren't in `after`. */
export function tombstones(before = [], after = [], now = Date.now()) {
  const kept = new Set((after || []).map(keyOf));
  const out = {};
  for (const it of before || []) if (it && !kept.has(keyOf(it))) out[keyOf(it)] = Math.max(now, stamp(it));
  return out;
}

/**
 * Lay out saved words + tombstones as sync storage items: `zs:meta` plus `zs:0`, `zs:1`...
 * each under CHUNK_BYTES. Returns { items, synced, total }.
 */
export function packSync(saved, gone, budget = SYNC_BUDGET) {
  const meta = { v: 1, gone: fitGone(gone, CHUNK_BYTES - 200), n: 0 };
  let used = bytes(meta) + 64;
  const chunks = [];
  let cur = [];
  let curBytes = 2;
  let synced = 0;
  for (const it of saved || []) {
    const b = bytes(it) + 1;
    if (b > CHUNK_BYTES - 16) continue; // a single huge entry can't sync; it stays local
    if (used + b + 16 > budget) break;
    if (curBytes + b > CHUNK_BYTES) { chunks.push(cur); cur = []; curBytes = 2; used += 16; }
    cur.push(it);
    curBytes += b;
    used += b;
    synced++;
  }
  if (cur.length) chunks.push(cur);
  meta.n = chunks.length;
  const items = { [`${PREFIX}meta`]: meta };
  chunks.forEach((c, i) => { items[`${PREFIX}${i}`] = c; });
  return { items, synced, total: (saved || []).length };
}

/** Read what packSync wrote (from chrome.storage.sync.get(null)). */
export function unpackSync(all) {
  const meta = all && all[`${PREFIX}meta`];
  if (!meta || meta.v !== 1) return { saved: [], gone: {} };
  const saved = [];
  for (let i = 0; i < meta.n; i++) {
    const c = all[`${PREFIX}${i}`];
    if (Array.isArray(c)) saved.push(...c);
  }
  return { saved, gone: meta.gone || {} };
}

/** The newest tombstones that fit in maxBytes of JSON (one sync key holds them). */
export function fitGone(gone = {}, maxBytes = CHUNK_BYTES - 200) {
  const keys = Object.keys(gone || {}).sort((a, b) => gone[b] - gone[a]);
  const out = {};
  let size = 2;
  for (const k of keys) {
    const add = bytes(JSON.stringify(k)) + String(gone[k]).length + 2; // as stored: JSON-escaped
    if (size + add > maxBytes) break;
    out[k] = gone[k];
    size += add;
  }
  return out;
}

// ---------------------------------------------------------------- known words
// Local: known = { lang: { headword: [spellings] } }, knownAt = { key: ms marked }.
// Sync: 'zk:meta' { v, n, gone, clearedAt } + 'zk:0'.. compact text chunks (see packKnown).
export const KNOWN_BUDGET = 26000;
export const KPREFIX = 'zk:';
export const knownKey = (lang, head) => `${lang}\u0000${head}`;

/** Flat list [{ lang, head, forms, t }] from the local format. */
export function knownToList(known = {}, knownAt = {}) {
  const out = [];
  for (const [lang, v] of Object.entries(known || {})) {
    const entries = Array.isArray(v) ? Object.fromEntries(v.map((f) => [f, [f]])) : v || {};
    for (const [head, forms] of Object.entries(entries)) out.push({ lang, head, forms: Array.isArray(forms) ? forms : [head], t: knownAt[knownKey(lang, head)] || 0 });
  }
  return out;
}

/** Local format { known, knownAt } from a flat list. */
export function listToKnown(list) {
  const known = {};
  const knownAt = {};
  for (const e of list) {
    (known[e.lang] ||= {})[e.head] = e.forms;
    if (e.t) knownAt[knownKey(e.lang, e.head)] = e.t;
  }
  return { known, knownAt };
}

/** Union of two lists (newer mark wins, spellings combined), minus tombstoned or cleared words. */
export function mergeKnown(a, b, gone = {}, clearedAt = 0) {
  const map = new Map();
  for (const e of [...(a || []), ...(b || [])]) {
    const k = knownKey(e.lang, e.head);
    const cur = map.get(k);
    if (!cur) map.set(k, { ...e, forms: [...new Set(e.forms)] });
    else map.set(k, { ...cur, t: Math.max(cur.t || 0, e.t || 0), forms: [...new Set([...cur.forms, ...e.forms])] });
  }
  return [...map.values()]
    .filter((e) => !(gone[knownKey(e.lang, e.head)] >= (e.t || 0)) && !((e.t || 0) < clearedAt))
    .sort((x, y) => (y.t || 0) - (x.t || 0) || (x.lang + x.head).localeCompare(y.lang + y.head));
}

/** Keys removed and added between two local known values. */
export function knownDiff(before = {}, after = {}) {
  const keys = (v) => new Set(knownToList(v).map((e) => knownKey(e.lang, e.head)));
  const b = keys(before);
  const a = keys(after);
  return { removed: [...b].filter((k) => !a.has(k)), added: [...a].filter((k) => !b.has(k)) };
}

// Compact text, no characters that JSON has to escape:
//   '@zh;' starts a language, then 'headword|marked|other,spellings;' per word
// "marked" is minutes since 2024 in base 36. Words containing | , ; @ aren't synced.
const EPOCH = Date.UTC(2024, 0, 1);
const toMin = (ms) => Math.max(0, Math.round(((ms || 0) - EPOCH) / 60000)).toString(36);
const fromMin = (s) => (s ? EPOCH + (parseInt(s, 36) || 0) * 60000 : 0);
const SAFE = /^[^|,;@]+$/;

/** Sync items for known words (newest that fit in the budget). Returns { items, synced, total }. */
export function packKnown(list, gone = {}, clearedAt = 0, budget = KNOWN_BUDGET) {
  const meta = { v: 2, n: 0, gone: fitGone(gone, CHUNK_BYTES - 300), clearedAt: clearedAt || 0 };
  let used = bytes(meta) + 64;
  const chunks = [];
  let cur = '';
  let lang = null;
  let synced = 0;
  for (const e of list || []) {
    const others = e.forms.filter((f) => f !== e.head && SAFE.test(f));
    if (!SAFE.test(e.head) || !SAFE.test(e.lang)) continue;
    const entry = `${e.head}|${e.t ? toMin(e.t) : ''}${others.length ? `|${others.join(',')}` : ''};`;
    let piece = (lang === e.lang ? '' : `@${e.lang};`) + entry;
    const b = bytes(JSON.stringify(piece)) - 2;
    if (used + b + 16 > budget) break;
    if (bytes(JSON.stringify(cur)) + b > CHUNK_BYTES) {
      chunks.push(cur);
      cur = '';
      used += 16;
      piece = `@${e.lang};${entry}`; // every chunk names its language first
    }
    cur += piece;
    lang = e.lang;
    used += b;
    synced++;
  }
  if (cur) chunks.push(cur);
  meta.n = chunks.length;
  const items = { [`${KPREFIX}meta`]: meta };
  chunks.forEach((c, i) => { items[`${KPREFIX}${i}`] = c; });
  return { items, synced, total: (list || []).length };
}

/** Read what packKnown wrote. */
export function unpackKnown(all) {
  const meta = all && all[`${KPREFIX}meta`];
  if (!meta || meta.v !== 2) return { list: [], gone: {}, clearedAt: 0 };
  const list = [];
  for (let i = 0; i < meta.n; i++) {
    const text = all[`${KPREFIX}${i}`];
    if (typeof text !== 'string') continue;
    let lang = null;
    for (const part of text.split(';')) {
      if (!part) continue;
      if (part[0] === '@') { lang = part.slice(1); continue; }
      const [head, t, others] = part.split('|');
      if (!lang || !head) continue;
      list.push({ lang, head, t: fromMin(t), forms: [head, ...(others ? others.split(',') : [])] });
    }
  }
  return { list, gone: meta.gone || {}, clearedAt: meta.clearedAt || 0 };
}


// ---------------------------------------------------------------- progress
// Each computer syncs its own last STATS_DAYS days under 'zp:<deviceId>' as
// { u: updated ms, d: 'YYYYMMDD=reviews,quizRight,quizTotal,saved,known;...' }.
// The Progress tab adds every computer's days together.
export const SPREFIX = 'zp:';
export const STATS_DAYS = 60;
export const MAX_DEVICES = 4;
const STAT_FIELDS = ['reviews', 'quizRight', 'quizTotal', 'saved', 'known'];

export function encodeDays(days = {}, n = STATS_DAYS) {
  return Object.keys(days || {}).sort().slice(-n)
    .map((k) => `${k.replace(/-/g, '')}=${STAT_FIELDS.map((f) => days[k][f] || 0).join(',')}`)
    .join(';');
}

export function decodeDays(text = '') {
  const days = {};
  for (const part of String(text || '').split(';')) {
    const [k, v] = part.split('=');
    if (!k || k.length !== 8 || !v) continue;
    const nums = v.split(',').map((x) => Number(x) || 0);
    const day = {};
    STAT_FIELDS.forEach((f, i) => { if (nums[i]) day[f] = nums[i]; });
    days[`${k.slice(0, 4)}-${k.slice(4, 6)}-${k.slice(6, 8)}`] = day;
  }
  return days;
}

/** Day-by-day sum of several { 'YYYY-MM-DD': {...} } maps. */
export function sumDays(...maps) {
  const out = {};
  for (const m of maps) {
    for (const [k, d] of Object.entries(m || {})) {
      const t = (out[k] ||= {});
      for (const f of STAT_FIELDS) if (d[f]) t[f] = (t[f] || 0) + d[f];
    }
  }
  return out;
}
