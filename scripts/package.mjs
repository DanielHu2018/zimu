// Package extension/ for the Chrome Web Store: dist/zimu-<version>.zip
// The manifest's "key" (pins the extension id for unpacked development) is removed, since
// the store assigns its own id and rejects uploads that include a key. Run: npm run package
import { readdirSync, readFileSync, statSync, mkdirSync, writeFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { deflateRawSync } from 'node:zlib';
import { ROOT } from './lib/sources.mjs';
import { crc32 } from '../extension/lib/zip.js';

const src = join(ROOT, 'extension');
const manifest = JSON.parse(readFileSync(join(src, 'manifest.json'), 'utf8'));
delete manifest.key;

function walk(dir) {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? walk(p) : [p];
  });
}
const files = walk(src)
  .map((p) => relative(src, p).split(sep).join('/'))
  .filter((n) => !/(^|\/)(\.|Thumbs\.db$)/.test(n)) // no dotfiles
  .sort();

const enc = new TextEncoder();
const parts = [];
const central = [];
let offset = 0;
for (const name of files) {
  const raw = name === 'manifest.json' ? Buffer.from(JSON.stringify(manifest, null, 2) + '\n') : readFileSync(join(src, name));
  const packed = deflateRawSync(raw, { level: 9 });
  const store = packed.length >= raw.length; // already-compressed files (wasm, woff2, png) stay stored
  const data = store ? raw : packed;
  const nameBytes = enc.encode(name);
  const crc = crc32(raw);
  const local = Buffer.alloc(30);
  local.writeUInt32LE(0x04034b50, 0);
  local.writeUInt16LE(20, 4);
  local.writeUInt16LE(0x0800, 6); // UTF-8 names
  local.writeUInt16LE(store ? 0 : 8, 8);
  local.writeUInt32LE(crc, 14);
  local.writeUInt32LE(data.length, 18);
  local.writeUInt32LE(raw.length, 22);
  local.writeUInt16LE(nameBytes.length, 26);
  parts.push(local, nameBytes, data);
  const cd = Buffer.alloc(46);
  cd.writeUInt32LE(0x02014b50, 0);
  cd.writeUInt16LE(20, 4);
  cd.writeUInt16LE(20, 6);
  cd.writeUInt16LE(0x0800, 8);
  cd.writeUInt16LE(store ? 0 : 8, 10);
  cd.writeUInt32LE(crc, 16);
  cd.writeUInt32LE(data.length, 20);
  cd.writeUInt32LE(raw.length, 24);
  cd.writeUInt16LE(nameBytes.length, 28);
  cd.writeUInt32LE(offset, 42);
  central.push(cd, nameBytes);
  offset += 30 + nameBytes.length + data.length;
}
const cdBuf = Buffer.concat(central);
const end = Buffer.alloc(22);
end.writeUInt32LE(0x06054b50, 0);
end.writeUInt16LE(files.length, 8);
end.writeUInt16LE(files.length, 10);
end.writeUInt32LE(cdBuf.length, 12);
end.writeUInt32LE(offset, 16);
mkdirSync(join(ROOT, 'dist'), { recursive: true });
const out = join(ROOT, 'dist', `zimu-${manifest.version}.zip`);
const zip = Buffer.concat([...parts, cdBuf, end]);
writeFileSync(out, zip);
console.log(`Wrote ${relative(ROOT, out)}: ${files.length} files, ${(zip.length / 1048576).toFixed(1)} MB (no "key" in manifest)`);
