// Word categories for grouping saved words. Engines report a part of speech in their own
// terms (JMdict "godan verb", Wiktionary "adj", ...); this maps them onto one short list.
// CC-CEDICT (Chinese, Cantonese) has no parts of speech, so those are guessed from the
// English definitions.

export const CATEGORIES = ['Verbs', 'Adjectives', 'Nouns', 'Adverbs', 'Pronouns', 'Particles', 'Measure words', 'Expressions', 'Proper nouns', 'Other'];

const RULES = [
  [/\bverb|copula|auxiliary/i, 'Verbs'], // \b so "adverb" isn't a verb
  [/adjective|adjectival|^adj/i, 'Adjectives'],
  [/proper noun|^name$|surname/i, 'Proper nouns'],
  [/pronoun/i, 'Pronouns'],
  [/adverb|^adv/i, 'Adverbs'],
  [/counter|classifier|measure/i, 'Measure words'],
  [/particle|postposition|preposition|conjunction|article|determiner|interjection|contraction/i, 'Particles'],
  [/expression|phrase|idiom|proverb/i, 'Expressions'],
  [/noun|numeral|numeric|^num$/i, 'Nouns'],
];

/** Map a part-of-speech label from any dictionary to a category. */
export function categorize(pos) {
  const p = String(pos || '').trim();
  if (!p) return 'Other';
  for (const [re, cat] of RULES) if (re.test(p)) return cat;
  return 'Other';
}

const ADJ_SUFFIX = /(ful|ous|ive|able|ible|ic|ish|less|ent|ant|ary|al|y)$/i;

/** Guess a category from English definitions (for CC-CEDICT, which has no parts of speech). */
export function guessFromDefs(defs, { measureWords = false } = {}) {
  const ds = (defs || []).map((d) => String(d).trim()).filter(Boolean);
  if (!ds.length) return 'Other';
  const first = ds[0];
  if (/^classifier for|^measure word/i.test(first)) return 'Measure words';
  if (/^\(?(surname|name of|.*\bproper noun)/i.test(first) || /^[A-Z][a-z]+ \(/.test(first)) return 'Proper nouns';
  if (/^\((final |modal |sentence-final |aspect )?particle|^\(?interjection|^\(?onom|^\(?conjunction|^\(?preposition/i.test(first)) return 'Particles';
  if (/^\(?pronoun|^(I|me|we|us|you|he|she|it|they|them|my|our|your|his|her|their)\b[;,]?/i.test(first) && first.length < 30) return 'Pronouns';
  if (/^\(?(idiom|saying|proverb)/i.test(first)) return 'Expressions';
  if (measureWords) return 'Nouns'; // only nouns take measure words

  // Vote over the first few definitions.
  const votes = new Map();
  ds.slice(0, 4).forEach((d, i) => {
    const w = 4 - i; // earlier definitions count more
    let cat = null;
    if (/^to [a-z]/i.test(d)) cat = 'Verbs';
    else if (/^\(?adverb/i.test(d) || ADVERB.test(d) || /^[a-z]+ly$/i.test(d)) cat = 'Adverbs';
    else if (/^(at|in|on|by|as|with|without|for) [a-z]/i.test(d)) cat = 'Adverbs'; // "as one wishes", "at random"
    else if (/^\(?adj/i.test(d) || (!/\s/.test(d) && ADJ_SUFFIX.test(d) && d.length > 3)) cat = 'Adjectives';
    else if (/^(a |an |the )?[a-z]+( [a-z]+)?$/i.test(d)) cat = 'Nouns';
    if (cat) votes.set(cat, (votes.get(cat) || 0) + w);
  });
  let best = 'Other';
  let top = 0;
  for (const [cat, n] of votes) if (n > top) { best = cat; top = n; }
  return best;
}

const ADVERB = /^(very|really|already|also|still|again|just|only|always|never|often|together|at last|at once|in the end|immediately|perhaps|maybe|probably|certainly|of course|not)\b/i;
