// Korean engine: words are space-separated eojeol (noun + particles, verb + endings).
// Lemmas come from Wiktionary conjugation tables (forms.txt), then particle stripping,
// then rules that undo common sound changes. Romanization follows Revised Romanization
// with the main sound-change rules (liaison, nasalization, ㄹ assimilation).

import { categorize } from './category.js';

const S_BASE = 0xac00;
const L = ['g', 'kk', 'n', 'd', 'tt', 'r', 'm', 'b', 'pp', 's', 'ss', '', 'j', 'jj', 'ch', 'k', 't', 'p', 'h'];
const V = ['a', 'ae', 'ya', 'yae', 'eo', 'e', 'yeo', 'ye', 'o', 'wa', 'wae', 'oe', 'yo', 'u', 'wo', 'we', 'wi', 'yu', 'eu', 'ui', 'i'];
// Finals: [coda romanization, liaison initial (as an L index or null), remaining coda when split]
const T = [
  null, ['k', 0], ['k', 1], ['k', 9, 'k'], ['n', 2], ['n', 12, 'n'], ['n', 18, 'n'], ['t', 3], ['l', 5],
  ['k', 0, 'l'], ['m', 6, 'l'], ['p', 7, 'l'], ['l', 9, 'l'], ['l', 16, 'l'], ['p', 17, 'l'], ['l', 18, 'l'],
  ['m', 6], ['p', 7], ['p', 9, 'p'], ['t', 9], ['t', 10], ['ng', null], ['t', 12], ['t', 14], ['k', 15], ['t', 16], ['p', 17], ['t', 18],
];
const T_KG = [1, 2, 3, 9, 24];
const T_TG = [7, 19, 20, 22, 23, 25, 27];
const T_PG = [17, 18, 26, 14, 11];

export const isHangul = (ch) => { const c = ch.codePointAt(0); return c >= S_BASE && c <= 0xd7a3; };
export function decompose(ch) {
  const c = ch.codePointAt(0) - S_BASE;
  return [Math.floor(c / 588), Math.floor((c % 588) / 28), c % 28];
}
export const compose = (l, v, t) => String.fromCodePoint(S_BASE + l * 588 + v * 28 + t);

/** Revised Romanization of a Hangul string (other characters pass through). */
export function romanize(text) {
  const chars = Array.from(text);
  let out = '';
  for (let i = 0; i < chars.length; i++) {
    const ch = chars[i];
    if (!isHangul(ch)) { out += ch; continue; }
    const [l, v, t] = decompose(ch);
    const prev = i > 0 && isHangul(chars[i - 1]) ? decompose(chars[i - 1]) : null;
    const next = i + 1 < chars.length && isHangul(chars[i + 1]) ? decompose(chars[i + 1]) : null;

    // Initial, considering the previous syllable's final.
    let ini = L[l];
    if (prev && prev[2]) {
      const pt = prev[2];
      if (l === 11 && v === 20 && (pt === 7 || pt === 25)) ini = pt === 7 ? 'j' : 'ch'; // palatalization: 같이 gachi, 굳이 guji
      else if (l === 11 && T[pt][1] != null) ini = T[pt][1] === 18 ? '' : L[T[pt][1]]; // liaison (a moved ㅎ is silent)
      else if (l === 5 && (pt === 4 || pt === 8)) ini = 'l'; // ㄴ/ㄹ + ㄹ
      else if (l === 5) ini = 'n'; // ㄹ after other finals
      else if (pt === 27 && (l === 0 || l === 3 || l === 12)) ini = { 0: 'k', 3: 't', 12: 'ch' }[l]; // ㅎ + ㄱㄷㅈ
    }

    // Final, considering the next syllable's initial.
    let fin = '';
    if (t) {
      const [coda, liaison, rest] = T[t];
      fin = coda;
      if (next) {
        const nl = next[0];
        if (nl === 11 && liaison != null) fin = rest || ''; // moved to the next syllable
        else if (t === 27) fin = ''; // ㅎ: aspirates or drops
        else if (nl === 2 || nl === 6) { // nasalization before ㄴ/ㅁ
          if (T_KG.includes(t)) fin = 'ng'; else if (T_TG.includes(t)) fin = 'n'; else if (T_PG.includes(t)) fin = 'm';
        } else if (nl === 5 && t === 4) fin = 'l'; // ㄴ + ㄹ -> ll
        else if (nl === 5 && (T_KG.includes(t))) fin = 'ng';
        else if (nl === 5 && T_PG.includes(t)) fin = 'm';
      }
    }
    out += ini + V[v] + fin;
  }
  return out;
}

export function parseKo(text) {
  const map = new Map();
  for (const line of text.split('\n')) {
    if (!line) continue;
    const [word, pos, roman, hanja, ...defs] = line.split('\t');
    const e = { word, pos, roman, hanja, defs };
    const list = map.get(word);
    if (list) list.push(e); else map.set(word, [e]);
  }
  return map;
}

export function parseForms(text) {
  const map = new Map();
  for (const line of text.split('\n')) {
    const i = line.indexOf('\t');
    if (i > 0) map.set(line.slice(0, i), line.slice(i + 1));
  }
  return map;
}

const PARTICLES = [
  '에서부터', '으로부터', '에게서는', '한테서', '에게서', '께서는', '에서는', '에게는', '한테는', '으로는', '이라도', '까지는', '부터는', '이라고',
  '처럼', '보다', '에서', '에게', '한테', '께서', '으로', '이나', '이랑', '까지', '부터', '마저', '조차', '밖에', '라도', '라고', '이다', '이야', '이에요', '예요',
  '는', '은', '이', '가', '을', '를', '에', '의', '도', '만', '로', '와', '과', '랑', '나', '께', '요', '야',
].sort((a, b) => b.length - a.length);

// Undo vowel contractions and irregular stems on the last syllable of a stem candidate.
function stemVariants(stem, after) {
  const chars = Array.from(stem);
  const last = chars.at(-1);
  if (!last || !isHangul(last)) return [stem];
  const head = chars.slice(0, -1).join('');
  const out = new Set([stem]);
  let [l, v, t] = decompose(last);
  const variants = [[l, v, t]];
  if (t === 20) variants.push([l, v, 0]); // past ㅆ: 했 -> 해, 갔 -> 가
  if (t === 4 || t === 8 || t === 16) variants.push([l, v, 0]); // attributive/future/noun ㄴ ㄹ ㅁ: 예쁜 -> 예쁘
  for (const [vl, vv, vt] of [...variants]) {
    if (vt !== 0) continue;
    const back = { 1: [0], 9: [8], 14: [13], 6: [20], 10: [11], 4: [18] }[vv] || []; // ㅐ->ㅏ, ㅘ->ㅗ, ㅝ->ㅜ, ㅕ->ㅣ, ㅙ->ㅚ, ㅓ->ㅡ
    for (const b of back) variants.push([vl, b, 0]);
  }
  for (const [vl, vv, vt] of variants) out.add(head + compose(vl, vv, vt));
  if (t === 8) out.add(head + compose(l, v, 7)); // ㄷ irregular: 들어 -> 듣
  if (t === 0 && /^[우워와]/.test(after || '')) out.add(head + compose(l, v, 17)); // ㅂ irregular: 추워 -> 춥
  if (t === 8 && /^[라러]/.test(after || '')) out.add(head + compose(l, v, 0) + '르'); // 르 irregular: 몰라 -> 모르
  if (t === 0 && /^[아어으]/.test(after || '')) out.add(head + compose(l, v, 19)); // ㅅ irregular: 나아 -> 낫
  return [...out];
}

export function createKo({ koText, formsText }) {
  const dict = parseKo(koText);
  const forms = parseForms(formsText);
  const isPred = (w) => (dict.get(w) || []).some((e) => e.pos === 'verb' || e.pos === 'adjective');

  /** Candidate lemmas for an eojeol, best first. */
  function lemmas(word) {
    const out = [];
    const add = (w, how) => { if (dict.has(w) && !out.some((o) => o.lemma === w)) out.push({ lemma: w, how }); };
    add(word, 'exact');
    if (forms.has(word)) add(forms.get(word), 'form');
    const noPolite = word.endsWith('요') && word.length > 1 ? word.slice(0, -1) : null;
    if (noPolite && forms.has(noPolite)) add(forms.get(noPolite), 'form');
    for (const p of PARTICLES) {
      if (word.length > p.length && word.endsWith(p)) {
        const rest = word.slice(0, -p.length);
        add(rest, 'particle');
        if (forms.has(rest)) add(forms.get(rest), 'form');
      }
    }
    const chars = Array.from(word);
    for (let n = chars.length; n >= 1; n--) {
      const stem = chars.slice(0, n).join('');
      const after = chars.slice(n).join('');
      for (const s of stemVariants(stem, after)) {
        if (isPred(s + '다')) add(s + '다', 'stem');
      }
      if (out.length >= 3) break;
    }
    if (!out.length) {
      for (let n = chars.length - 1; n >= 1; n--) {
        const w = chars.slice(0, n).join('');
        if (dict.has(w)) { add(w, 'prefix'); break; }
      }
    }
    return out;
  }

  function segment(line) {
    const segs = [];
    const chars = Array.from(line);
    let i = 0;
    while (i < chars.length) {
      const isWord = /[\p{L}\p{N}]/u.test(chars[i]);
      let j = i;
      while (j < chars.length && /[\p{L}\p{N}]/u.test(chars[j]) === isWord) j++;
      const text = chars.slice(i, j).join('');
      if (isWord) segs.push({ text, word: true, start: i, reading: /[가-힣]/.test(text) ? romanize(text) : '' });
      else segs.push({ text, word: false });
      i = j;
    }
    return segs;
  }

  function card(line, seg) {
    const cands = lemmas(seg.text);
    const best = cands[0];
    const entries = best ? dict.get(best.lemma) : [];
    const blocks = entries.slice(0, 4).map((e) => ({
      reading: '',
      defs: e.defs.slice(0, 6),
      extras: [
        { label: 'Type:', value: e.pos },
        ...(e.hanja ? [{ label: 'Hanja:', value: e.hanja }] : []),
      ],
    }));
    const headword = best ? best.lemma : seg.text;
    return {
      category: categorize(blocks[0]?.extras.find((x) => x.label === 'Type:')?.value),
      headword,
      reading: entries[0]?.roman || romanize(headword),
      found: blocks.length > 0,
      notes: headword !== seg.text ? [{ label: 'Seen as:', value: seg.text }] : [],
      blocks,
      tiles: [],
      alternatives: cands.slice(1, 5).map((c) => {
        const e = dict.get(c.lemma)[0];
        return { seg: { ...seg, forceLemma: c.lemma }, text: c.lemma, reading: e.roman || romanize(c.lemma), def: e.defs[0] || '' };
      }),
    };
  }

  // Alternatives pass a forced lemma through seg.
  function cardWithForce(line, seg) {
    if (!seg.forceLemma) return card(line, seg);
    const entries = dict.get(seg.forceLemma) || [];
    const c = card(line, { ...seg, text: seg.forceLemma });
    c.notes = seg.forceLemma !== seg.text ? [{ label: 'Seen as:', value: seg.text }] : [];
    if (!entries.length) c.found = false;
    return c;
  }

  return { id: 'ko', segment, card: cardWithForce, lemmas };
}
