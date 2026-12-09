// Collect @fontsource woff2 files and their @font-face descriptors for a language pack.
// The panel registers them with the FontFace API (blob URLs, so unicode-range chunks load lazily).
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

const require = createRequire(import.meta.url);

/** @returns {{ files: {name, data}[], faces: {family, weight, unicodeRange, file}[] }} */
export function fontPackFiles(pkg, cssFiles) {
  const pkgDir = dirname(require.resolve(`${pkg}/package.json`));
  const files = [];
  const faces = [];
  const seen = new Set();
  for (const css of cssFiles) {
    const src = readFileSync(join(pkgDir, css), 'utf8');
    for (const block of src.match(/@font-face\s*{[^}]*}/g) || []) {
      const file = /url\(\.\/files\/([^)]+?\.woff2)\)/.exec(block)?.[1];
      if (!file) continue;
      const family = /font-family:\s*'([^']+)'/.exec(block)?.[1];
      const weight = /font-weight:\s*(\d+)/.exec(block)?.[1] || '400';
      const unicodeRange = /unicode-range:\s*([^;]+);/.exec(block)?.[1]?.trim();
      const name = `fonts/${file}`;
      if (!seen.has(name)) {
        seen.add(name);
        files.push({ name, data: readFileSync(join(pkgDir, 'files', file)) });
      }
      faces.push({ family, weight, unicodeRange, file: name });
    }
  }
  files.push({ name: 'fonts.json', data: JSON.stringify(faces) });
  files.push({ name: `fonts/LICENSE-${pkg.split('/').pop()}.txt`, data: readFileSync(join(pkgDir, 'LICENSE')) });
  return files;
}
