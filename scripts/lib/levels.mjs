// Difficulty data for language packs (read by extension/lib/levels.js):
//   freq.txt   most common words in film/TV subtitles, one per line (hermitdave/FrequencyWords,
//              OpenSubtitles 2018; CC BY-SA 4.0)
//   levels.txt JLPT level per Japanese word (Jonathan Waller's lists via
//              stephenmk/yomitan-jlpt-vocab; CC BY / CC BY-SA 4.0)
import { readFileSync } from 'node:fs';
import { cached } from './sources.mjs';

const FREQ_WORDS = 30000;

/** freq.txt for a language code (es, fr, it, pt, de, ko) and its license line. */
export async function freqFile(lang) {
  const path = await cached('freq', `${lang}_50k.txt`, `https://raw.githubusercontent.com/hermitdave/FrequencyWords/master/content/2018/${lang}/${lang}_50k.txt`);
  const words = [];
  const seen = new Set();
  for (const line of readFileSync(path, 'utf8').split('\n')) {
    const w = line.split(' ')[0].trim().toLowerCase();
    if (!w || seen.has(w) || !/\p{L}/u.test(w)) continue; // skip numbers and punctuation
    seen.add(w);
    words.push(w);
    if (words.length >= FREQ_WORDS) break;
  }
  return {
    file: { name: 'freq.txt', data: words.join('\n') + '\n' },
    license: 'Word frequencies: hermitdave/FrequencyWords (OpenSubtitles 2018), CC BY-SA 4.0.\n',
  };
}

/** levels.txt with JLPT N5–N1 for Japanese words, and its license line. */
export async function jlptFile() {
  const kanjiLines = [];
  const kanaLines = [];
  for (const n of [5, 4, 3, 2, 1]) {
    const path = await cached('jlpt', `n${n}.csv`, `https://raw.githubusercontent.com/stephenmk/yomitan-jlpt-vocab/main/original_data/n${n}.csv`);
    const rows = readFileSync(path, 'utf8').split('\n').slice(1);
    for (const row of rows) {
      const [, kana, kanji] = row.split(','); // first three columns are never quoted
      if (kanji) kanjiLines.push(`${kanji.trim()}\tN${n}`);
      if (kana) kanaLines.push(`${kana.trim()}\tN${n}`);
    }
  }
  // Kanji spellings first: a kana reading only counts when no kanji spelling matched.
  return {
    file: { name: 'levels.txt', data: [...kanjiLines, ...kanaLines].join('\n') + '\n' },
    license: 'JLPT levels: Jonathan Waller (tanos.co.uk), CC BY, via stephenmk/yomitan-jlpt-vocab (CC BY-SA 4.0).\n',
  };
}
