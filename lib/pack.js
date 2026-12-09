// Language pack container, shared by the build (node) and the panel (browser).
// Layout before gzip: "ZPK1" | uint32 LE header length | header JSON | file bodies.
// Header: { id, version, files: [{ name, size }] }.

const MAGIC = 'ZPK1';

export function encodePack(meta, files) {
  const enc = new TextEncoder();
  const bodies = files.map((f) => (typeof f.data === 'string' ? enc.encode(f.data) : new Uint8Array(f.data)));
  const header = enc.encode(JSON.stringify({ ...meta, files: files.map((f, i) => ({ name: f.name, size: bodies[i].length })) }));
  const total = 8 + header.length + bodies.reduce((n, b) => n + b.length, 0);
  const out = new Uint8Array(total);
  out.set(enc.encode(MAGIC), 0);
  new DataView(out.buffer).setUint32(4, header.length, true);
  out.set(header, 8);
  let p = 8 + header.length;
  for (const b of bodies) { out.set(b, p); p += b.length; }
  return out;
}

/** @returns {{ meta: object, files: Map<string, Uint8Array> }} */
export function decodePack(bytes) {
  const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const dec = new TextDecoder();
  if (dec.decode(u8.subarray(0, 4)) !== MAGIC) throw new Error('not a Zìmù pack');
  const hlen = new DataView(u8.buffer, u8.byteOffset, u8.byteLength).getUint32(4, true);
  const meta = JSON.parse(dec.decode(u8.subarray(8, 8 + hlen)));
  const files = new Map();
  let p = 8 + hlen;
  for (const f of meta.files) {
    files.set(f.name, u8.subarray(p, p + f.size));
    p += f.size;
  }
  return { meta, files };
}

export const textOf = (files, name) => (files.has(name) ? new TextDecoder().decode(files.get(name)) : '');
