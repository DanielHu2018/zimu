// Cantonese pack: CC-Canto (Cantonese words) + CC-CEDICT with CC-Canto's Cantonese readings.
// Output yue.txt in CEDICT layout with Jyutping in the reading column:
//   traditional \t simplified \t jyutping \t def1 \t def2 ...
// References inside definitions ("X|Y[pin1 yin1]", "CL:個|个[ge4]") are rewritten to Jyutping.
import { createRequire } from 'node:module';
import { cached, readZip, clean } from '../lib/sources.mjs';
import { fontPackFiles } from '../lib/fonts.mjs';
import { cantoneseFreqFile } from '../lib/levels.mjs';

const require = createRequire(import.meta.url);

const LINE = /^(\S+)\s+(\S+)\s+\[([^\]]*)\]\s+\{([^}]*)\}\s*(?:\/(.*)\/)?\s*$/;
const normPy = (p) => p.toLowerCase().replace(/\s+/g, '').replace(/u:/g, 'v');

export async function build() {
  const { default: J } = await import('to-jyutping');
  const zipText = (zipPath) => [...readZip(zipPath).values()][0].toString('utf8');
  const canto = zipText(await cached('yue', 'cccanto.zip', 'https://cantonese.org/cccanto-170202.zip'));
  const readings = zipText(await cached('yue', 'readings.zip', 'https://cantonese.org/cccedict-canto-readings-150923.zip'));

  const jyutOf = (hz) => {
    const list = J.getJyutpingList(hz);
    if (!list.length || list.some(([, r]) => !r)) return null;
    return list.map(([, r]) => r).join(' ');
  };
  const rewriteRefs = (def) => def
    .replace(/(\p{Script=Han}+)\|(\p{Script=Han}+)\[([A-Za-z0-9: ]+)\]/gu, (all, trad, simp) => {
      const j = jyutOf(trad);
      return j ? `${trad}|${simp}[${j}]` : all;
    })
    .replace(/(^|[^|\p{Script=Han}])(\p{Script=Han}+)\[([A-Za-z0-9: ]+)\]/gu, (all, pre, hz) => {
      const j = jyutOf(hz);
      return j ? `${pre}${hz}[${j}]` : all;
    });

  const readingMap = new Map();
  for (const line of readings.split(/\r?\n/)) {
    const m = LINE.exec(line.trim());
    if (m) readingMap.set(`${m[1]}|${m[2]}|${normPy(m[3])}`, m[4].trim());
  }

  const out = [];
  const seen = new Set();
  const push = (trad, simp, jp, defs, proper) => {
    if (!jp || !defs.length) return;
    let reading = jp.trim().replace(/\s+/g, ' ');
    if (proper) reading = reading[0].toUpperCase() + reading.slice(1);
    const row = [clean(trad), clean(simp), reading, ...defs.map((d) => clean(rewriteRefs(d))).filter(Boolean)];
    const key = row.join('\t');
    if (seen.has(key)) return;
    seen.add(key);
    out.push(key);
  };

  // 1. CC-Canto: Cantonese-specific words, with their own Jyutping.
  let cantoCount = 0;
  for (const line of canto.split(/\r?\n/)) {
    if (line.startsWith('#')) continue;
    const m = LINE.exec(line.trim());
    if (!m || !m[5]) continue;
    push(m[1], m[2], m[4], m[5].split('/'), /^[A-Z]/.test(m[3]));
    cantoCount++;
  }

  // 2. CC-CEDICT with Cantonese readings (from the readings file, else computed).
  const cedict = require('cedict-json');
  for (const e of cedict) {
    const jp = readingMap.get(`${e.traditional}|${e.simplified}|${normPy(e.pinyin)}`) || jyutOf(e.traditional);
    push(e.traditional, e.simplified, jp, e.english || [], /^[A-Z]/.test(e.pinyin));
  }

  console.log(`yue: ${out.length} entries (${cantoCount} from CC-Canto)`);
  const freq = await cantoneseFreqFile();
  console.log(`yue: ${freq.count} words with frequencies (HKCanCor)`);
  return {
    files: [
      freq.file,
      { name: 'yue.txt', data: out.join('\n') + '\n' },
      { name: 'LICENSE.txt', data: 'CC-Canto and CC-CEDICT Cantonese readings (cantonese.org): CC BY-SA 3.0.\nCC-CEDICT (cc-cedict.org): CC BY-SA 4.0.\n' + freq.license },
      ...fontPackFiles('@fontsource/noto-serif-hk', ['500.css', '700.css']),
    ],
  };
}
