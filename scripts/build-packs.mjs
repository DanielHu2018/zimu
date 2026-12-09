// Build downloadable language packs into dist-packs/ (and unpacked copies into
// build/packs/<id>/ for tests). Usage: node scripts/build-packs.mjs [ids...]
// Sources are downloaded into .data-cache/ on first use (see scripts/packs/*.mjs).
import { mkdirSync, writeFileSync, rmSync, existsSync, readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { gzipSync } from 'node:zlib';
import { createHash } from 'node:crypto';
import { ROOT } from './lib/sources.mjs';
import { encodePack } from '../extension/lib/pack.js';

const ALL = ['yue', 'ja', 'ko', 'es', 'fr', 'it', 'pt', 'de'];
const LATIN = new Set(['es', 'fr', 'it', 'pt', 'de']);
const ids = process.argv.slice(2).length ? process.argv.slice(2) : ALL;
const VERSION = new Date().toISOString().slice(0, 10);

const outDir = join(ROOT, 'dist-packs');
mkdirSync(outDir, { recursive: true });
const indexPath = join(outDir, 'index.json');
const index = existsSync(indexPath) ? JSON.parse(readFileSync(indexPath, 'utf8')) : { format: 1, packs: {} };

for (const id of ids) {
  if (!ALL.includes(id)) throw new Error(`unknown pack ${id}`);
  const t0 = Date.now();
  const mod = await import(`./packs/${LATIN.has(id) ? 'latin' : id}.mjs`);
  const { files } = await mod.build(id);

  const unpacked = join(ROOT, 'build', 'packs', id);
  rmSync(unpacked, { recursive: true, force: true });
  for (const f of files) {
    const p = join(unpacked, f.name);
    mkdirSync(dirname(p), { recursive: true });
    writeFileSync(p, f.data);
  }

  const gz = gzipSync(encodePack({ id, version: VERSION }, files), { level: 9 });
  const file = `${id}.zpk`;
  writeFileSync(join(outDir, file), gz);
  const sha256 = createHash('sha256').update(gz).digest('hex');
  index.packs[id] = { file, size: gz.length, sha256, version: VERSION };
  console.log(`${id}: ${(gz.length / 1048576).toFixed(1)} MB in ${((Date.now() - t0) / 1000).toFixed(0)} s`);
}

index.updated = new Date().toISOString();
writeFileSync(indexPath, JSON.stringify(index, null, 2));
console.log(`Wrote ${indexPath}`);
