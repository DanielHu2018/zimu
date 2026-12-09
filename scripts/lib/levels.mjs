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

/**
 * freq.txt for Cantonese, counted from HKCanCor (Hong Kong Cantonese Corpus: transcribed
 * conversations and radio, already word-segmented; CC BY 4.0), as hosted by pycantonese.
 */
export async function cantoneseFreqFile() {
  const BASE = 'https://raw.githubusercontent.com/jacksonllee/pycantonese/main/src/pycantonese/data/hkcancor';
  const listPath = await cached('hkcancor', 'files.json', 'https://api.github.com/repos/jacksonllee/pycantonese/contents/src/pycantonese/data/hkcancor');
  const names = JSON.parse(readFileSync(listPath, 'utf8')).map((f) => f.name).filter((n) => n.endsWith('.cha'));
  const counts = new Map();
  for (const name of names) {
    const text = readFileSync(await cached('hkcancor', name, `${BASE}/${name}`), 'utf8');
    for (const line of text.split('\n')) {
      if (!line.startsWith('*')) continue; // utterance lines: "*XXA:\tword word word ."
      for (const w of line.slice(line.indexOf('\t') + 1).split(/\s+/)) {
        if (/\p{Script=Han}/u.test(w)) counts.set(w, (counts.get(w) || 0) + 1);
      }
    }
  }
  let words = [...counts].filter(([, n]) => n >= 2).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([w]) => w);
  // HKCanCor's spellings for some particles differ from what subtitles usually write; give the
  // common spelling the same rank (placed right after the corpus spelling).
  const VARIANTS = { 喇: ['啦', '嘞'], 𡃉: ['㗎'], 囖: ['咯', '囉'], 嘞: ['喇'] };
  const have = new Set(words);
  words = words.flatMap((w) => [w, ...(VARIANTS[w] || []).filter((v) => !have.has(v) && (have.add(v), true))]);
  return {
    file: { name: 'freq.txt', data: words.join('\n') + '\n' },
    license: 'Word frequencies counted from HKCanCor (Hong Kong Cantonese Corpus, Luke & Wong), CC BY 4.0, via pycantonese.\n',
    count: words.length,
  };
}
