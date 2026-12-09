// Helpers for the dictionary build scripts: download into .data-cache/, read zip / tar.gz
// archives and stream .jsonl.gz files. Archives are treated as data only: entries are
// read into memory and parsed, never extracted or executed.
import { createReadStream, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gunzipSync, inflateRawSync, createGunzip } from 'node:zlib';
import { createInterface } from 'node:readline';

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
export const CACHE = join(ROOT, '.data-cache');

/** Download url to .data-cache/<dir>/<name> unless it is already there. */
export async function cached(dir, name, url) {
  const path = join(CACHE, dir, name);
  if (existsSync(path)) return path;
  mkdirSync(dirname(path), { recursive: true });
  console.log(`Downloading ${url}`);
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  writeFileSync(path, Buffer.from(await res.arrayBuffer()));
  return path;
}

/** Map of entry name -> Buffer for a .zip file (stored or deflated entries). */
export function readZip(path) {
  const buf = readFileSync(path);
  let eocd = buf.length - 22;
  while (eocd >= 0 && buf.readUInt32LE(eocd) !== 0x06054b50) eocd--;
  if (eocd < 0) throw new Error(`${path}: not a zip file`);
  const count = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  const out = new Map();
  for (let i = 0; i < count; i++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) throw new Error('bad zip central directory');
    const method = buf.readUInt16LE(p + 10);
    const csize = buf.readUInt32LE(p + 20);
    const nameLen = buf.readUInt16LE(p + 28);
    const extraLen = buf.readUInt16LE(p + 30);
    const commentLen = buf.readUInt16LE(p + 32);
    const local = buf.readUInt32LE(p + 42);
    const name = buf.toString('utf8', p + 46, p + 46 + nameLen);
    p += 46 + nameLen + extraLen + commentLen;
    const lNameLen = buf.readUInt16LE(local + 26);
    const lExtraLen = buf.readUInt16LE(local + 28);
    const start = local + 30 + lNameLen + lExtraLen;
    const data = buf.subarray(start, start + csize);
    if (name.endsWith('/')) continue;
    out.set(name, method === 0 ? data : method === 8 ? inflateRawSync(data) : null);
  }
  return out;
}

/** Map of entry name -> Buffer for a .tar.gz / .tgz file. */
export function readTarGz(path) {
  const buf = gunzipSync(readFileSync(path));
  const out = new Map();
  let p = 0;
  while (p + 512 <= buf.length) {
    const name = buf.toString('utf8', p, p + 100).replace(/\0.*$/s, '');
    if (!name) break;
    const size = parseInt(buf.toString('utf8', p + 124, p + 136).replace(/\0.*$/s, '').trim() || '0', 8);
    const type = String.fromCharCode(buf[p + 156] || 48);
    const prefix = buf.toString('utf8', p + 345, p + 500).replace(/\0.*$/s, '');
    const full = prefix ? `${prefix}/${name}` : name;
    if (type === '0' || type === '\0') out.set(full, buf.subarray(p + 512, p + 512 + size));
    p += 512 + Math.ceil(size / 512) * 512;
  }
  return out;
}

/** Async iterator over parsed lines of a .jsonl.gz file. */
export async function* jsonlGz(path) {
  const rl = createInterface({ input: createReadStream(path).pipe(createGunzip()), crlfDelay: Infinity });
  for await (const line of rl) {
    if (!line) continue;
    try { yield JSON.parse(line); } catch (_) { /* skip bad line */ }
  }
}

export const clean = (s) => String(s ?? '').replace(/[\t\r\n]+/g, ' ').trim();

export function writeData(rel, lines) {
  const path = join(ROOT, rel);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, lines.join('\n') + '\n', 'utf8');
  return path;
}
