// Convert the cedict-json npm package into data/cedict.txt:
//   traditional \t simplified \t pinyin \t def1 \t def2 ...
// and copy its CC BY-SA 4.0 license next to it.
import { createRequire } from 'node:module';
import { mkdirSync, writeFileSync, copyFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const entries = require('cedict-json');
const pkgDir = dirname(require.resolve('cedict-json/package.json'));

const clean = (s) => String(s).replace(/[\t\r\n]+/g, ' ').trim();
const lines = [];
for (const e of entries) {
  const defs = (e.english || []).map(clean).filter(Boolean);
  if (!e.simplified || !defs.length) continue;
  lines.push([clean(e.traditional), clean(e.simplified), clean(e.pinyin), ...defs].join('\t'));
}

mkdirSync(join(root, 'extension', 'data'), { recursive: true });
writeFileSync(join(root, 'extension', 'data', 'cedict.txt'), lines.join('\n') + '\n', 'utf8');
copyFileSync(join(pkgDir, 'LICENSE'), join(root, 'extension', 'data', 'CEDICT-LICENSE.txt'));
writeFileSync(join(root, 'extension', 'data', 'README.md'),
  '# Dictionary data\n\n`cedict.txt` is generated from [CC-CEDICT](https://cc-cedict.org/) via the npm package `cedict-json` ' +
  'by `npm run build:dict`. CC-CEDICT is licensed under CC BY-SA 4.0 (see `CEDICT-LICENSE.txt`).\n', 'utf8');
console.log(`Wrote data/cedict.txt (${lines.length} entries)`);
