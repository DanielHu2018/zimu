// Downloadable language packs: fetched from the GitHub release on first use, verified
// against index.json's SHA-256, cached in Cache Storage (works offline afterwards).
import { decodePack } from '../lib/pack.js';

export const DEFAULT_INDEX_URL = 'https://github.com/DanielHu2018/zimu/releases/download/packs/index.json';
const CACHE_NAME = 'zimu-packs-v1';
const keyFor = (id, sha) => `https://zimu-pack.local/${id}/${sha}`;

async function sha256Hex(buf) {
  const d = await crypto.subtle.digest('SHA-256', buf);
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

async function download(url, expected, onProgress) {
  const res = await fetch(url, { credentials: 'omit' });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const total = Number(res.headers.get('content-length')) || expected || 0;
  const reader = res.body.getReader();
  const chunks = [];
  let got = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    got += value.length;
    if (onProgress && total) onProgress(Math.min(1, got / total));
  }
  const out = new Uint8Array(got);
  let p = 0;
  for (const c of chunks) { out.set(c, p); p += c.length; }
  return out;
}

async function gunzip(bytes) {
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/**
 * @param {{ indexUrl: string, storageGet: Function, storageSet: Function }} opts
 */
export function createPackStore({ indexUrl = DEFAULT_INDEX_URL, storageGet, storageSet }) {
  let indexPromise = null;

  function getIndex() {
    if (!indexPromise) {
      indexPromise = (async () => {
        try {
          const r = await fetch(indexUrl, { cache: 'no-store', credentials: 'omit' });
          if (!r.ok) throw new Error(`HTTP ${r.status}`);
          const idx = await r.json();
          storageSet({ packIndex: idx }).catch?.(() => {});
          return idx;
        } catch (err) {
          const saved = (await storageGet(['packIndex'])).packIndex;
          if (saved) return saved;
          indexPromise = null; // retry next time
          throw err;
        }
      })();
    }
    return indexPromise;
  }

  /** Load a pack: { meta, files: Map<name, Uint8Array> }. onProgress(0..1) while downloading. */
  async function load(id, onProgress) {
    const cache = await caches.open(CACHE_NAME);
    let idx = null;
    try { idx = await getIndex(); } catch (_) { /* offline: use any cached copy below */ }
    const entry = idx && idx.packs && idx.packs[id];
    let bytes;
    if (entry) {
      const key = keyFor(id, entry.sha256);
      const hit = await cache.match(key);
      if (hit) {
        bytes = new Uint8Array(await hit.arrayBuffer());
      } else {
        bytes = await download(new URL(entry.file, indexUrl).href, entry.size, onProgress);
        if ((await sha256Hex(bytes)) !== entry.sha256) throw new Error('download was corrupted, please try again');
        await cache.put(key, new Response(bytes));
        for (const req of await cache.keys()) {
          if (req.url.startsWith(`https://zimu-pack.local/${id}/`) && req.url !== key) await cache.delete(req);
        }
      }
    } else {
      const req = (await cache.keys()).find((r) => r.url.startsWith(`https://zimu-pack.local/${id}/`));
      if (!req) throw new Error(idx ? 'this language pack is not published yet' : 'no internet connection');
      bytes = new Uint8Array(await (await cache.match(req)).arrayBuffer());
    }
    return decodePack(await gunzip(bytes));
  }

  return { load, getIndex };
}

const registeredFonts = new Set();
/** Register a pack's fonts (fonts.json + woff2 files) with the FontFace API. */
export function registerPackFonts(files) {
  const spec = files.get('fonts.json');
  if (!spec) return;
  const urls = new Map();
  for (const f of JSON.parse(new TextDecoder().decode(spec))) {
    const key = `${f.family}|${f.weight}|${f.unicodeRange}`;
    if (registeredFonts.has(key) || !files.has(f.file)) continue;
    registeredFonts.add(key);
    if (!urls.has(f.file)) urls.set(f.file, URL.createObjectURL(new Blob([files.get(f.file)], { type: 'font/woff2' })));
    const face = new FontFace(f.family, `url(${urls.get(f.file)}) format('woff2')`, {
      weight: String(f.weight), style: 'normal', display: 'swap', ...(f.unicodeRange ? { unicodeRange: f.unicodeRange } : {}),
    });
    document.fonts.add(face);
  }
}
