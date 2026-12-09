// Copy third-party browser code into vendor/ (committed, so the unpacked extension
// needs no build). kuromoji gets a small patch so it can read its dictionary from a
// downloaded language pack instead of fixed URLs.
import { mkdirSync, readFileSync, writeFileSync, copyFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { ROOT } from './lib/sources.mjs';

const pkg = (name) => join(ROOT, 'node_modules', name);
const out = join(ROOT, 'extension', 'vendor');
mkdirSync(out, { recursive: true });

// kuromoji (Apache-2.0)
const kSrc = readFileSync(join(pkg('kuromoji'), 'build', 'kuromoji.js'), 'utf8');
const anchor = 'BrowserDictionaryLoader.prototype.loadArrayBuffer = function (url, callback) {';
if (!kSrc.includes(anchor)) throw new Error('kuromoji loader not found; check the kuromoji version');
const hook = `${anchor}
    // Zìmù patch: read dictionary files from a language pack when a reader is installed.
    if (typeof self !== "undefined" && typeof self.__zimuKuromojiFile === "function") {
        Promise.resolve(self.__zimuKuromojiFile(String(url).split("/").pop())).then(function (ab) {
            var gz = new zlib.Zlib.Gunzip(new Uint8Array(ab));
            callback(null, gz.decompress().buffer);
        }, function (err) { callback(err, null); });
        return;
    }`;
writeFileSync(join(out, 'kuromoji.js'), kSrc.replace(anchor, hook));
copyFileSync(join(pkg('kuromoji'), 'LICENSE-2.0.txt'), join(out, 'LICENSE-kuromoji.txt'));

// to-jyutping (BSD-2-Clause), self-contained ES module
copyFileSync(join(pkg('to-jyutping'), 'dist', 'index.mjs'), join(out, 'to-jyutping.mjs'));
copyFileSync(join(pkg('to-jyutping'), 'LICENSE'), join(out, 'LICENSE-to-jyutping.txt'));
// sql.js (MIT): SQLite in WebAssembly, loaded only when exporting an Anki deck
copyFileSync(join(pkg('sql.js'), 'dist', 'sql-wasm.js'), join(out, 'sql-wasm.js'));
copyFileSync(join(pkg('sql.js'), 'dist', 'sql-wasm.wasm'), join(out, 'sql-wasm.wasm'));
copyFileSync(join(pkg('sql.js'), 'LICENSE'), join(out, 'LICENSE-sql.js.txt'));
console.log('Wrote vendor/');
