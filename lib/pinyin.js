// Numbered pinyin -> tone marks. "dian4 ying3" -> "diàn yǐng".

const MARKS = {
  a: 'āáǎà', e: 'ēéěè', i: 'īíǐì', o: 'ōóǒò', u: 'ūúǔù', ü: 'ǖǘǚǜ',
  A: 'ĀÁǍÀ', E: 'ĒÉĚÈ', I: 'ĪÍǏÌ', O: 'ŌÓǑÒ', U: 'ŪÚǓÙ', Ü: 'ǕǗǙǛ',
};
const VOWELS = 'aeiouü';

/** Convert one numbered syllable ("lu:4", "lv4", "r5", "Ming2") to a marked one. */
export function syllableToMarks(syl) {
  if (!syl) return syl;
  let s = syl.replace(/u:/g, 'ü').replace(/U:/g, 'Ü').replace(/v/g, 'ü').replace(/V/g, 'Ü');
  const m = /^([A-Za-zÜü]+)([1-5])$/.exec(s);
  if (!m) return s;
  const [, base, toneStr] = m;
  const tone = Number(toneStr);
  if (tone === 5) return base;
  const lower = base.toLowerCase();
  let idx = lower.indexOf('a');
  if (idx < 0) idx = lower.indexOf('e');
  if (idx < 0 && lower.includes('ou')) idx = lower.indexOf('o');
  if (idx < 0) {
    for (let i = lower.length - 1; i >= 0; i--) {
      if (VOWELS.includes(lower[i])) { idx = i; break; }
    }
  }
  if (idx < 0) return base; // syllabic m / n / ng: leave unmarked
  const ch = base[idx];
  return base.slice(0, idx) + MARKS[ch][tone - 1] + base.slice(idx + 1);
}

/** Convert a space-separated numbered pinyin string. Non-syllable tokens pass through. */
export function toMarks(pinyin) {
  if (!pinyin) return '';
  return pinyin.split(/\s+/).filter(Boolean).map(syllableToMarks).join(' ');
}
