// Difficulty tags for the word card: an exam level (HSK for Chinese, JLPT for Japanese)
// or, for other languages, how common the word is in film and TV subtitles.
//
// levels.txt: word \t label            ("爱\tHSK 1", "会う\tN5")
// freq.txt:   one word per line, most frequent first (rank = line number)

/** Map of word -> label from levels.txt text. The first label seen for a word wins. */
export function parseLevels(text) {
  const map = new Map();
  for (const line of String(text || '').split('\n')) {
    const tab = line.indexOf('\t');
    if (tab < 1) continue;
    const word = line.slice(0, tab);
    const label = line.slice(tab + 1).trim();
    if (label && !map.has(word)) map.set(word, label);
  }
  return map;
}

/** Map of word (lowercase) -> rank (1 = most common) from freq.txt text. */
export function parseFreq(text) {
  const map = new Map();
  let rank = 0;
  for (const line of String(text || '').split('\n')) {
    const w = line.trim().toLowerCase();
    if (!w) continue;
    rank++;
    if (!map.has(w)) map.set(w, rank);
  }
  return map;
}

export const FREQ_BANDS = [
  [1000, 'Very common'],
  [5000, 'Common'],
  [20000, 'Less common'],
  [Infinity, 'Rare'],
];

/** Tag for a rank: { label, title }. */
export function freqTag(rank, where = 'in subtitles') {
  const [, label] = FREQ_BANDS.find(([max]) => rank <= max);
  return { label, title: `#${rank.toLocaleString('en')} most common word ${where}` };
}

/**
 * A lookup function (forms) -> { label, title } | null. Tries each form in order
 * (dictionary form first, then the word as it appears).
 */
export function createLevelLookup({ levels, freq, label: show, title, freqWhere }) {
  return (forms) => {
    const list = forms.filter(Boolean);
    if (levels) {
      for (const f of list) {
        const label = levels.get(f);
        if (label) return { label: show ? show(label) : label, title: title ? title(label) : label };
      }
    }
    if (freq) {
      let best = Infinity;
      for (const f of list) best = Math.min(best, freq.get(String(f).toLowerCase()) ?? Infinity);
      if (best !== Infinity) return freqTag(best, freqWhere);
    }
    return null;
  };
}
