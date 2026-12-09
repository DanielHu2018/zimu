// Needs the built Japanese pack (node scripts/build-packs.mjs ja); skipped otherwise.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { createJa, kataToHira, toRomaji } from '../extension/lib/langs/ja.js';

const dir = fileURLToPath(new URL('../build/packs/ja/', import.meta.url));
const built = existsSync(dir + 'jmdict.txt');
const require = createRequire(import.meta.url);

let engine;
async function getEngine() {
  if (engine) return engine;
  const kuromoji = require('kuromoji');
  const tokenizer = await new Promise((res, rej) => kuromoji.builder({ dicPath: fileURLToPath(new URL('../node_modules/kuromoji/dict/', import.meta.url)) }).build((e, t) => (e ? rej(e) : res(t))));
  engine = createJa({ jmdictText: readFileSync(dir + 'jmdict.txt', 'utf8'), kanjiText: readFileSync(dir + 'kanji.txt', 'utf8'), tokenizer });
  return engine;
}
const words = (segs) => segs.filter((s) => s.word).map((s) => s.text);

test('kataToHira', () => {
  assert.equal(kataToHira('タベル・カタカナ'), 'たべる・かたかな');
});

test('toRomaji: Hepburn with digraphs, doubled consonants, n and long vowels', () => {
  assert.equal(toRomaji('しゃしん'), 'shashin');
  assert.equal(toRomaji('きゃく'), 'kyaku');
  assert.equal(toRomaji('ちょっと'), 'chotto');
  assert.equal(toRomaji('まっちゃ'), 'matcha');
  assert.equal(toRomaji('きって'), 'kitte');
  assert.equal(toRomaji('ほんや'), "hon'ya");
  assert.equal(toRomaji('しんぶん'), 'shinbun');
  assert.equal(toRomaji('トーキョー'), 'tōkyō');
  assert.equal(toRomaji('ファイル'), 'fairu');
  assert.equal(toRomaji('ティー'), 'tī');
  assert.equal(toRomaji('ジェット'), 'jetto');
  assert.equal(toRomaji('を'), 'o');
});

test('groups verbs with their endings and adds romaji', { skip: !built }, async () => {
  const e = await getEngine();
  const segs = e.segment('私は昨日映画を見ました。');
  assert.deepEqual(words(segs), ['私', 'は', '昨日', '映画', 'を', '見ました']);
  const eiga = segs.find((s) => s.text === '映画');
  assert.equal(eiga.reading, 'eiga');
  assert.equal(segs.find((s) => s.text === 'は').reading, 'wa'); // particle read as spoken
  assert.equal(segs.find((s) => s.text === '見ました').reading, 'mimashita');
  assert.equal(words(e.segment('ご飯を食べている')).at(-1), '食べている');
});

test('volitional う is a long vowel, a verb ending in う is not', { skip: !built }, async () => {
  const e = await getEngine();
  const reading = (line, w) => e.segment(line).find((s) => s.text === w).reading;
  assert.equal(reading('行こう', '行こう'), 'ikō');
  assert.equal(reading('食べよう', '食べよう'), 'tabeyō');
  assert.equal(reading('そうでしょう', 'でしょう'), 'deshō');
  assert.equal(reading('思う', '思う'), 'omou');
});

test('card shows the dictionary form, kana and kanji tiles', { skip: !built }, async () => {
  const e = await getEngine();
  const line = 'ご飯を食べている';
  const seg = e.segment(line).find((s) => s.text === '食べている');
  const c = e.card(line, seg);
  assert.equal(c.headword, '食べる');
  assert.equal(c.reading, 'taberu');
  assert.ok(c.blocks[0].extras.some((x) => x.label === 'Kana:' && x.value === 'たべる'));
  assert.ok(c.blocks[0].defs[0].includes('to eat'));
  assert.deepEqual(c.notes, [{ label: 'Seen as:', value: '食べている' }]);
  assert.equal(c.tiles[0].text, '食');
  assert.match(c.tiles[0].def, /eat/);
});

test('reading disambiguates homographs', { skip: !built }, async () => {
  const e = await getEngine();
  const line = '今日は行かない';
  const seg = e.segment(line).find((s) => s.text.startsWith('行'));
  const c = e.card(line, seg);
  assert.equal(c.headword, '行く');
  assert.match(c.reading, /^(i|yu)ku$/);
  assert.ok(c.blocks[0].defs.some((d) => d.includes('to go')));
});
