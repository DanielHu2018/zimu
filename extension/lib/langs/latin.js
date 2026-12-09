// Spanish / French / Italian / Portuguese / German engine. Words are letter runs;
// French/Italian elisions (l'homme, dell'acqua) split after the apostrophe. Inflected
// forms map to their lemma via Wiktionary form-of entries (fuimos -> ir, ser).

import { categorize } from './category.js';

const WORD = /[\p{L}\p{M}]+(?:['’][\p{L}\p{M}]+)*(?:-[\p{L}\p{M}]+)*|\p{N}+/gu;
const ELISION = /^([\p{L}]{1,7}['’])([\p{L}\p{M}].*)$/u; // l'homme, qu'il, dell'acqua

export function parseDict(text) {
  const map = new Map();
  for (const line of text.split('\n')) {
    if (!line) continue;
    const [word, pos, head, ...defs] = line.split('\t');
    const list = map.get(word);
    const e = { word, pos, head, defs };
    if (list) list.push(e); else map.set(word, [e]);
  }
  return map;
}

export function parseForms(text) {
  const map = new Map();
  for (const line of text.split('\n')) {
    if (!line) continue;
    const [form, lemma, desc] = line.split('\t');
    const list = map.get(form);
    const f = { lemma, desc: desc || '' };
    if (list) list.push(f); else map.set(form, [f]);
  }
  return map;
}

export function createLatin({ id, dictText, formsText }) {
  const dict = parseDict(dictText);
  const forms = parseForms(formsText);

  const variants = (w) => {
    const n = w.replace(/’/g, "'");
    const lower = n.toLocaleLowerCase(id);
    const cap = lower.charAt(0).toLocaleUpperCase(id) + lower.slice(1);
    return [...new Set([n, lower, cap])];
  };

  function segment(line) {
    const segs = [];
    const chars = Array.from(line);
    const text = chars.join('');
    let last = 0; // UTF-16 index
    let cp = 0; // code point index of `last`
    const cpLen = (s) => Array.from(s).length;
    const pushGap = (to) => {
      if (to > last) { const g = text.slice(last, to); segs.push({ text: g, word: false }); cp += cpLen(g); }
    };
    for (const m of text.matchAll(WORD)) {
      pushGap(m.index);
      const w = m[0];
      const el = ELISION.exec(w);
      if (el && !variants(w).some((v) => dict.has(v) || forms.has(v))) {
        segs.push({ text: el[1], word: true, start: cp });
        segs.push({ text: el[2], word: true, start: cp + cpLen(el[1]) });
      } else {
        segs.push({ text: w, word: true, start: cp });
      }
      cp += cpLen(w);
      last = m.index + w.length;
    }
    pushGap(text.length);
    return segs;
  }

  const block = (e) => ({
    reading: '',
    defs: e.defs.slice(0, 6),
    extras: [{ label: 'Type:', value: e.pos }, ...(e.head ? [{ label: 'Forms:', value: e.head }] : [])],
  });

  function card(line, seg) {
    const vs = variants(seg.forceLemma || seg.text);
    let direct = null;
    let formOf = [];
    for (const v of vs) {
      if (!direct && dict.has(v)) direct = { word: v, entries: dict.get(v) };
      if (!formOf.length && forms.has(v)) formOf = forms.get(v);
    }
    // Hyphenated words not in the dictionary: fall back to the first part.
    if (!direct && !formOf.length && seg.text.includes('-')) {
      return card(line, { ...seg, text: seg.text.split('-')[0] });
    }

    let headword = seg.text;
    let blocks = [];
    let notes = [];
    let alts = [];
    if (direct && !seg.forceLemma) {
      headword = direct.word;
      blocks = direct.entries.slice(0, 4).map(block);
      alts = formOf;
    } else if (formOf.length || seg.forceLemma) {
      const f = seg.forceLemma ? (formOf.find((x) => x.lemma === seg.forceLemma) || { lemma: seg.forceLemma, desc: '' }) : formOf[0];
      headword = f.lemma;
      blocks = (dict.get(f.lemma) || []).slice(0, 4).map(block);
      notes = [{ label: 'Seen as:', value: f.desc ? `${seg.text} (${f.desc})` : seg.text }];
      alts = formOf.filter((x) => x.lemma !== f.lemma);
      if (direct && seg.forceLemma) alts = [];
    }

    return {
      category: categorize(blocks[0]?.extras.find((x) => x.label === 'Type:')?.value),
      headword,
      reading: '',
      found: blocks.length > 0,
      notes,
      blocks,
      tiles: [],
      alternatives: alts.slice(0, 5).map((f) => ({
        seg: { ...seg, forceLemma: f.lemma },
        text: f.lemma,
        reading: '',
        def: f.desc || (dict.get(f.lemma)?.[0]?.defs[0] ?? ''),
      })),
    };
  }

  return { id, segment, card };
}
