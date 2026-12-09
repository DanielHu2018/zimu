// Korean pack: Wiktionary via kaikki.org (CC BY-SA), Noto Serif KR.
//   ko.txt:    word \t part of speech \t romanization \t hanja \t def \t def ...
//   forms.txt: inflected form \t lemma   (from Wiktionary conjugation tables)
import { cached, jsonlGz, clean } from '../lib/sources.mjs';
import { fontPackFiles } from '../lib/fonts.mjs';
import { freqFile } from '../lib/levels.mjs';

const HANGUL = /[가-힣]/;
const KEEP_POS = new Set(['noun', 'verb', 'adj', 'adv', 'pron', 'num', 'particle', 'intj', 'det', 'counter', 'conj', 'name', 'phrase', 'postp', 'suffix', 'prefix']);
const POS_LABEL = { adj: 'adjective', adv: 'adverb', pron: 'pronoun', num: 'numeral', intj: 'interjection', det: 'determiner', conj: 'conjunction', name: 'proper noun', postp: 'postposition' };

export function glossesOf(entry, max = 6) {
  const out = [];
  for (const s of entry.senses || []) {
    if ((s.tags || []).includes('form-of')) continue;
    const g = (s.glosses || []).at(-1);
    if (g && !out.includes(g)) out.push(clean(g).slice(0, 200));
    if (out.length >= max) break;
  }
  return out;
}

export async function build() {
  const path = await cached('ko', 'korean.jsonl.gz', 'https://kaikki.org/dictionary/Korean/kaikki.org-dictionary-Korean.jsonl.gz');
  const rows = [];
  const forms = new Map();
  for await (const e of jsonlGz(path)) {
    const word = e.word || '';
    if (!HANGUL.test(word) || word.includes(' ') || !KEEP_POS.has(e.pos)) continue;
    const roman = (e.forms || []).find((f) => (f.tags || []).includes('romanization'))?.form || '';
    const hanja = (e.forms || []).find((f) => (f.tags || []).includes('hanja'))?.form || '';
    for (const f of e.forms || []) {
      const form = f.form || '';
      if (f.source === 'conjugation' && HANGUL.test(form) && !form.includes(' ') && form !== word && !forms.has(form)) forms.set(form, word);
    }
    // Form-of entries (e.g. contractions) map to their lemma.
    for (const s of e.senses || []) {
      for (const fo of s.form_of || []) if (fo.word && HANGUL.test(fo.word) && !forms.has(word)) forms.set(word, fo.word);
    }
    const defs = glossesOf(e);
    if (!defs.length) continue;
    rows.push([word, POS_LABEL[e.pos] || e.pos, clean(roman), clean(hanja), ...defs].join('\t'));
  }
  const formRows = [...forms].map(([f, l]) => `${f}\t${l}`);
  console.log(`ko: ${rows.length} entries, ${formRows.length} inflected forms`);
  const freq = await freqFile('ko');
  return {
    files: [
      freq.file,
      { name: 'ko.txt', data: rows.join('\n') + '\n' },
      { name: 'forms.txt', data: formRows.join('\n') + '\n' },
      { name: 'LICENSE.txt', data: 'Korean dictionary data from Wiktionary (via kaikki.org / wiktextract), CC BY-SA 4.0 and GFDL.\n' + freq.license },
      ...fontPackFiles('@fontsource/noto-serif-kr', ['500.css', '700.css']),
    ],
  };
}
