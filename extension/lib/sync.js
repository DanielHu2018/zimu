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

export const SYNC_BUDGET = 90000; // bytes of chrome.storage.sync's 102,400 we use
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
export function packSync(saved, gone) {
  const meta = { v: 1, gone: gone || {}, n: 0 };
  let used = bytes(meta) + 64;
  const chunks = [];
  let cur = [];
  let curBytes = 2;
  let synced = 0;
  for (const it of saved || []) {
    const b = bytes(it) + 1;
    if (b > CHUNK_BYTES - 16) continue; // a single huge entry can't sync; it stays local
    if (used + b + 16 > SYNC_BUDGET) break;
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
