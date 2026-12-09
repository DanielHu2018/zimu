// Spanish / French / Italian / Portuguese / German packs from Wiktionary via kaikki.org (CC BY-SA).
//   dict.txt:  word \t part of speech \t headline ("casa f (plural casas)") \t def \t def ...
//   forms.txt: form \t lemma \t description ("first-person plural preterite indicative")
import { cached, jsonlGz, clean } from '../lib/sources.mjs';
import { freqFile } from '../lib/levels.mjs';

const NAMES = { es: 'Spanish', fr: 'French', it: 'Italian', pt: 'Portuguese', de: 'German' };
const SKIP_POS = new Set(['character', 'symbol', 'punct', 'romanization', 'suffix', 'prefix', 'infix', 'interfix', 'affix', 'circumfix', 'combining_form', 'proverb', 'phrase', 'prep_phrase']);
const POS_LABEL = { adj: 'adjective', adv: 'adverb', pron: 'pronoun', num: 'numeral', intj: 'interjection', det: 'determiner', conj: 'conjunction', name: 'proper noun', prep: 'preposition', article: 'article', contraction: 'contraction', particle: 'particle', abbrev: 'abbreviation' };

export async function build(id) {
  const name = NAMES[id];
  const path = await cached(name, `${name}.jsonl.gz`, `https://kaikki.org/dictionary/${name}/kaikki.org-dictionary-${name}.jsonl.gz`);
  const dict = new Map(); // word -> rows
  const forms = new Map(); // form -> Map(lemma -> description)
  for await (const e of jsonlGz(path)) {
    const word = clean(e.word);
    if (!word || word.includes(' ') || SKIP_POS.has(e.pos)) continue;
    const defs = [];
    for (const s of e.senses || []) {
      const glosses = s.glosses || [];
      if ((s.tags || []).includes('form-of') && s.form_of?.length) {
        for (const fo of s.form_of) {
          const lemma = clean(fo.word);
          if (!lemma || lemma === word || lemma.includes(' ')) continue;
          const desc = clean(glosses.at(-1) || '').replace(new RegExp(`\\s+of\\s+${lemma.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*$`, 'i'), '').slice(0, 120);
          const m = forms.get(word) || new Map();
          if (!m.has(lemma)) m.set(lemma, desc);
          forms.set(word, m);
        }
        continue;
      }
      const g = clean(glosses.at(-1) || '');
      if (g && !defs.includes(g)) defs.push(g.slice(0, 200));
      if (defs.length >= 6) break;
    }
    if (!defs.length) continue;
    const head = clean((e.head_templates || []).map((h) => h.expansion).find(Boolean) || '');
    const rows = dict.get(word) || [];
    rows.push([word, POS_LABEL[e.pos] || e.pos, head !== word ? head.slice(0, 140) : '', ...defs].join('\t'));
    dict.set(word, rows);
  }
  const formRows = [];
  for (const [f, m] of forms) for (const [lemma, desc] of m) if (dict.has(lemma)) formRows.push(`${f}\t${lemma}\t${desc}`);
  const dictRows = [...dict.values()].flat();
  console.log(`${id}: ${dictRows.length} entries, ${formRows.length} inflected forms`);
  const freq = await freqFile(id);
  return {
    files: [
      freq.file,
      { name: 'dict.txt', data: dictRows.join('\n') + '\n' },
      { name: 'forms.txt', data: formRows.join('\n') + '\n' },
      { name: 'LICENSE.txt', data: `${name} dictionary data from Wiktionary (via kaikki.org / wiktextract), CC BY-SA 4.0 and GFDL.\n` + freq.license },
    ],
  };
}
