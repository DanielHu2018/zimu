// Guards against invisible control characters in source (a stray backspace once turned
// /^en\b/ into a pattern that never matched "en").
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, extname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const DIRS = ['extension/lib', 'extension/panel', 'extension/overlay', 'extension/content', 'scripts', 'tests'];
const EXT = new Set(['.js', '.mjs', '.css', '.html', '.json']);

function* files(dir) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) yield* files(p);
    else if (EXT.has(extname(p))) yield p;
  }
}

test('no control characters in source files', () => {
  const bad = [];
  for (const d of DIRS) {
    for (const f of files(join(root, d))) {
      const text = readFileSync(f, 'utf8');
      const m = /[\x00-\x08\x0B\x0C\x0E-\x1F]/.exec(text);
      if (m) bad.push(`${f.slice(root.length)}: U+${m[0].charCodeAt(0).toString(16).padStart(4, '0')} at line ${text.slice(0, m.index).split('\n').length}`);
    }
  }
  assert.deepEqual(bad, []);
});
