// Build extension/data/hsk.txt (word \t "HSK n") for the word card's level tag, from
// drkameleon/complete-hsk-vocabulary (MIT). HSK 3.0 levels; its "7" is the 7–9 band.
// Simplified and traditional spellings both get a line. Run: npm run build:hsk
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT, cached } from './lib/sources.mjs';

const BASE = 'https://raw.githubusercontent.com/drkameleon/complete-hsk-vocabulary/main';
const path = await cached('hsk', 'complete.json', `${BASE}/complete.json`);
const license = await cached('hsk', 'LICENSE', `${BASE}/LICENSE`);
const words = JSON.parse(readFileSync(path, 'utf8'));

const best = new Map(); // word -> lowest HSK 3.0 level
for (const w of words) {
  const levels = (w.level || []).map((l) => /^new-(\d)$/.exec(l)).filter(Boolean).map((m) => Number(m[1]));
  if (!levels.length) continue;
  const level = Math.min(...levels);
  const spellings = new Set([w.simplified, ...(w.forms || []).map((f) => f.traditional)].filter(Boolean));
  for (const s of spellings) if (!best.has(s) || level < best.get(s)) best.set(s, level);
}

const label = (n) => (n >= 7 ? 'HSK 7–9' : `HSK ${n}`);
const lines = [...best].sort((a, b) => a[1] - b[1] || a[0].localeCompare(b[0])).map(([w, n]) => `${w}\t${label(n)}`);
writeFileSync(join(ROOT, 'extension', 'data', 'hsk.txt'), lines.join('\n') + '\n', 'utf8');
writeFileSync(join(ROOT, 'extension', 'data', 'HSK-LICENSE.txt'),
  `HSK word lists from https://github.com/drkameleon/complete-hsk-vocabulary\n\n${readFileSync(license, 'utf8')}`, 'utf8');
console.log(`Wrote data/hsk.txt (${lines.length} spellings)`);
