// CC-CEDICT loading, lookup, segmentation and display cleanup.
// data/cedict.txt: one entry per line, "traditional\tsimplified\tpinyin\tdef1\tdef2...".

import { toMarks } from './pinyin.js';

export const MAX_WORD_LEN = 8;
const HAN = /\p{Script=Han}/u;
const DEMOTE = /^(?:(?:old|archaic|ancient|obscure|erroneous|Japanese|Korean|Taiwan|non-standard)\s+)*variant of\b|^see\b|^see also\b|^used in\b/i;

export function isHan(ch) {
  return HAN.test(ch);
}

// Very common characters whose everyday reading CEDICT doesn't list first or that
// has few senses (mostly neutral-tone particles). Used only to order readings.
const PREFERRED_READING = {
  了: 'le5', 吧: 'ba5', 着: 'zhe5', 的: 'de5', 得: 'de5', 么: 'me5', 呢: 'ne5', 吗: 'ma5',
  啊: 'a5', 嘛: 'ma5', 那: 'na4', 哪: 'na3', 谁: 'shei2', 誰: 'shei2', 這: 'zhe4', 这: 'zhe4', 过: 'guo4', 们: 'men5', 個: 'ge4', 个: 'ge4', 子: 'zi5', 头: 'tou5',
};

function rank(entry) {
  let score = 0;
  if (/^[A-Z]/.test(entry.pinyin)) score += 2; // capitalised pinyin = proper noun
  if (entry.defs.length && entry.defs.every((d) => DEMOTE.test(d))) score += 1;
  return score;
}

function compareEntries(key) {
  const pref = PREFERRED_READING[key];
  return (a, b) => {
    const r = rank(a[1]) - rank(b[1]);
    if (r) return r;
    if (pref) {
      const pa = a[1].pinyin === pref ? 0 : 1;
      const pb = b[1].pinyin === pref ? 0 : 1;
      if (pa !== pb) return pa - pb;
    }
    // more senses usually means the everyday reading (看 kàn over kān)
    return b[1].defs.length - a[1].defs.length || a[0] - b[0];
  };
}

export class Dictionary {
  constructor(text) {
    /** @type {Map<string, {trad:string, simp:string, pinyin:string, defs:string[]}[]>} */
    this.index = new Map();
    let start = 0;
    const len = text.length;
    while (start < len) {
      let end = text.indexOf('\n', start);
      if (end < 0) end = len;
      const line = text.slice(start, end).replace(/\r$/, '');
      start = end + 1;
      if (!line || line[0] === '#') continue;
      const parts = line.split('\t');
      if (parts.length < 4) continue;
      const [trad, simp, pinyin, ...defs] = parts;
      const entry = { trad, simp, pinyin, defs };
      this.#add(simp, entry);
      if (trad !== simp) this.#add(trad, entry);
    }
    for (const [key, list] of this.index) {
      if (list.length > 1) {
        const sorted = list.map((e, i) => [i, e]).sort(compareEntries(key)).map((x) => x[1]);
        list.splice(0, list.length, ...sorted);
      }
    }
  }

  #add(key, entry) {
    const list = this.index.get(key);
    if (list) list.push(entry); else this.index.set(key, [entry]);
  }

  has(word) {
    return this.index.has(word);
  }

  lookup(word) {
    return this.index.get(word) || [];
  }
}

// ---------- Segmentation ----------

function maxMatchForward(chars, dict, maxLen) {
  const out = [];
  let i = 0;
  while (i < chars.length) {
    let len = Math.min(maxLen, chars.length - i);
    for (; len > 1; len--) {
      if (dict.has(chars.slice(i, i + len).join(''))) break;
    }
    out.push(chars.slice(i, i + len).join(''));
    i += len;
  }
  return out;
}

function maxMatchBackward(chars, dict, maxLen) {
  const out = [];
  let j = chars.length;
  while (j > 0) {
    let len = Math.min(maxLen, j);
    for (; len > 1; len--) {
      if (dict.has(chars.slice(j - len, j).join(''))) break;
    }
    out.push(chars.slice(j - len, j).join(''));
    j -= len;
  }
  return out.reverse();
}

/** Bidirectional maximum matching over one run of Han characters. */
export function segmentHan(run, dict, maxLen = MAX_WORD_LEN) {
  const chars = Array.from(run);
  const fwd = maxMatchForward(chars, dict, maxLen);
  const bwd = maxMatchBackward(chars, dict, maxLen);
  if (fwd.length !== bwd.length) return fwd.length < bwd.length ? fwd : bwd;
  const singles = (segs) => segs.filter((s) => Array.from(s).length === 1).length;
  const sf = singles(fwd);
  const sb = singles(bwd);
  if (sf !== sb) return sf < sb ? fwd : bwd;
  return bwd;
}

/**
 * Split a subtitle line into segments: { text, word: true, start } for Han words
 * (start = code point offset in the line) and { text, word: false } for everything else.
 */
export function segment(line, dict, maxLen = MAX_WORD_LEN) {
  const chars = Array.from(line);
  const out = [];
  let i = 0;
  while (i < chars.length) {
    const han = isHan(chars[i]);
    let j = i;
    while (j < chars.length && isHan(chars[j]) === han) j++;
    const run = chars.slice(i, j).join('');
    if (han) {
      let pos = i;
      for (const w of segmentHan(run, dict, maxLen)) {
        out.push({ text: w, word: true, start: pos });
        pos += Array.from(w).length;
      }
    } else {
      out.push({ text: run, word: false });
    }
    i = j;
  }
  return out;
}

// ---------- Definition cleanup ----------

const PY_IN_BRACKETS = String.raw`\[([A-Za-z:]+[1-6]?(?:\s+[A-Za-z:]+[1-6]?)*)\]`; // pinyin or Jyutping
const REF_TRAD_SIMP = new RegExp(String.raw`([^\s|\[\],;()（）]+)\|([^\s|\[\],;()（）]+)` + PY_IN_BRACKETS, 'g');
const REF_SINGLE = new RegExp(String.raw`(\p{Script=Han}[^\s|\[\],;()（）]*)` + PY_IN_BRACKETS, 'gu');

/** "trad|simp[pin1 yin1]" -> "simp (pīn yīn)"; "字[zi4]" -> "字 (zì)". */
export function cleanRefs(def, fmt = toMarks) {
  return def
    .replace(REF_TRAD_SIMP, (_, _trad, simp, py) => `${simp} (${fmt(py)})`)
    .replace(REF_SINGLE, (_, hz, py) => `${hz} (${fmt(py)})`);
}

/** Parse "CL:部[bu4],片[pian4]" into [{ hz, py }]. Returns null if the def isn't a CL line. */
export function parseMeasureWords(def, fmt = toMarks) {
  const m = /^CL:\s*(.+)$/.exec(def.trim());
  if (!m) return null;
  return m[1].split(/\s*,\s*/).map((item) => {
    const r = /^(?:([^|[]+)\|)?([^[]+)\[([^\]]+)\]$/.exec(item.trim());
    return r ? { hz: r[2], trad: r[1] || r[2], py: fmt(r[3]) } : { hz: item.trim(), trad: item.trim(), py: '' };
  });
}

/** Split on "; " that is not inside parentheses: "movie; film" -> ["movie", "film"]. */
export function splitSenses(def) {
  const out = [];
  let depth = 0;
  let cur = '';
  for (const ch of def) {
    if (ch === '(' || ch === '（') depth++;
    else if ((ch === ')' || ch === '）') && depth > 0) depth--;
    if (ch === ';' && depth === 0) { out.push(cur); cur = ''; continue; }
    cur += ch;
  }
  out.push(cur);
  return out.map((s) => s.trim()).filter(Boolean);
}

/** Split CEDICT defs into display definitions and measure words. */
export function cleanDefs(defs, fmt = toMarks) {
  const out = [];
  const measureWords = [];
  for (const d of defs) {
    const mw = parseMeasureWords(d, fmt);
    if (mw) { measureWords.push(...mw); continue; }
    for (const sense of splitSenses(cleanRefs(d, fmt))) {
      if (!out.includes(sense)) out.push(sense);
    }
  }
  return { defs: out, measureWords };
}

export function formatMeasureWords(mws) {
  return mws.map((m) => (m.py ? `${m.hz} ${m.py}` : m.hz)).join(' · ');
}

// ---------- Card ----------

/**
 * Everything the word card shows for a clicked segment.
 * @param {Dictionary} dict
 * @param {string} line   the full subtitle line
 * @param {number} start  code point offset of the word in the line
 * @param {string} word
 */
export function lookupCard(dict, line, start, word, { maxDefs = 6, maxReadings = 4, maxAlternatives = 6, fmt = toMarks } = {}) {
  const entries = dict.lookup(word);

  // Group by pinyin: one block per distinct reading.
  const groups = new Map();
  for (const e of entries) {
    const key = e.pinyin;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(e);
  }
  const readings = [...groups.entries()].slice(0, maxReadings).map(([pinyin, list]) => {
    const { defs, measureWords } = cleanDefs(list.flatMap((e) => e.defs), fmt);
    return { pinyin: fmt(pinyin), numbered: pinyin, defs: defs.slice(0, maxDefs), measureWords };
  });

  // Character tiles for multi-character words. Prefer the reading that matches the word's pinyin.
  const chars = Array.from(word);
  const wordSyllables = entries[0] ? entries[0].pinyin.toLowerCase().split(/\s+/) : [];
  const tiles = chars.length > 1
    ? chars.map((ch, i) => {
      const list = dict.lookup(ch);
      if (!list.length) return { hz: ch, py: '', def: '' };
      const want = wordSyllables.length === chars.length ? wordSyllables[i] : null;
      const strip = (p) => p.toLowerCase().replace(/[1-6]$/, '');
      const pick = (want && (list.find((e) => e.pinyin.toLowerCase() === want)
        || list.find((e) => strip(e.pinyin) === strip(want) && !/^[A-Z]/.test(e.pinyin))))
        || list[0];
      const { defs } = cleanDefs(pick.defs, fmt);
      return { hz: ch, py: fmt(pick.pinyin), def: defs.slice(0, 3).join('; ') };
    })
    : [];

  // Other dictionary words starting at the same position (covers mis-segmentation).
  const lineChars = Array.from(line);
  const alternatives = [];
  for (let len = 1; len <= MAX_WORD_LEN && start + len <= lineChars.length; len++) {
    const slice = lineChars.slice(start, start + len);
    if (!slice.every(isHan)) break;
    const w = slice.join('');
    if (w === word) continue;
    const list = dict.lookup(w);
    if (!list.length) continue;
    const { defs } = cleanDefs(list[0].defs, fmt);
    alternatives.push({ word: w, start, py: fmt(list[0].pinyin), def: defs[0] || '' });
    if (alternatives.length >= maxAlternatives) break;
  }

  return { word, found: entries.length > 0, readings, chars: tiles, alternatives };
}
