// Needs the built Cantonese pack (node scripts/build-packs.mjs yue); skipped otherwise.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createYue } from '../extension/lib/langs/zh.js';
import * as J from '../extension/vendor/to-jyutping.mjs';

const file = fileURLToPath(new URL('../build/packs/yue/yue.txt', import.meta.url));
const built = existsSync(file);
const engine = built ? createYue(readFileSync(file, 'utf8'), J.default) : null;

test('Cantonese words with in-context Jyutping', { skip: !built }, () => {
  const line = '我哋去銀行食飯啦';
  const segs = engine.segment(line).filter((s) => s.word);
  assert.deepEqual(segs.map((s) => s.text), ['我哋', '去', '銀行', '食飯', '啦']);
  assert.equal(segs.find((s) => s.text === '銀行').reading, 'ngan4 hong4');
  assert.equal(segs.find((s) => s.text === '我哋').reading, 'ngo5 dei6');
});

test('card puts the in-context reading first and converts measure words', { skip: !built }, () => {
  // (呢個係我嘅 segments 我嘅 as one CC-Canto word, so test 嘅 directly.)
  const line = '呢個係我嘅';
  const c = engine.card(line, { text: '嘅', word: true, start: 4, reading: 'ge3' });
  assert.equal(c.reading, 'ge3');
  const am = engine.segment('上午').find((s) => s.word);
  const mw = engine.card('上午', am).blocks[0].extras.find((x) => x.label === 'Measure words:');
  assert.equal(mw.value, '個 go3');
});
