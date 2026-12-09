import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
  Dictionary, segment, segmentHan, cleanDefs, cleanRefs, parseMeasureWords, formatMeasureWords, lookupCard,
} from '../extension/lib/dictionary.js';

const dict = new Dictionary(readFileSync(fileURLToPath(new URL('../extension/data/cedict.txt', import.meta.url)), 'utf8'));
const words = (line) => segment(line, dict).filter((s) => s.word).map((s) => s.text);

test('loads CC-CEDICT, indexed by simplified and traditional', () => {
  assert.ok(dict.index.size > 100000);
  assert.ok(dict.has('电影'));
  assert.ok(dict.has('電影'));
  assert.equal(dict.lookup('電影')[0].simp, '电影');
});

test('ranking: lowercase pinyin before proper nouns', () => {
  const list = dict.lookup('明');
  assert.match(list[0].pinyin, /^m/);
});

test('ranking: everyday readings first', () => {
  const first = (w) => dict.lookup(w)[0].pinyin;
  assert.equal(first('吧'), 'ba5');
  assert.equal(first('了'), 'le5');
  assert.equal(first('看'), 'kan4');
  assert.equal(first('还'), 'hai2');
  assert.equal(first('要'), 'yao4');
  assert.equal(first('那'), 'na4');
});

test('segmentation of the reference sentence', () => {
  assert.deepEqual(words('我们明天一起去看电影吧'), ['我们', '明天', '一起', '去', '看', '电影', '吧']);
});

test('segmentation keeps punctuation and Latin as non-clickable', () => {
  const segs = segment('好啊，我请客。OK', dict);
  assert.deepEqual(segs.map((s) => [s.text, s.word]), [['好', true], ['啊', true], ['，', false], ['我', true], ['请客', true], ['。OK', false]]);
  assert.deepEqual(segs.filter((s) => s.word).map((s) => s.start), [0, 1, 3, 4]);
});

test('segmentation works for traditional characters', () => {
  assert.deepEqual(words('我們明天一起去看電影吧'), ['我們', '明天', '一起', '去', '看', '電影', '吧']);
});

test('segmentation iterates by code point (astral Han)', () => {
  const segs = segmentHan('𠀀你好', dict);
  assert.deepEqual(segs, ['𠀀', '你好']);
});

test('bidirectional tie-break prefers fewer segments', () => {
  const fake = { has: (w) => ['研究', '研究生', '生命', '起源'].includes(w) };
  assert.deepEqual(segmentHan('研究生命起源', fake), ['研究', '生命', '起源']);
});

test('measure words are extracted', () => {
  assert.deepEqual(parseMeasureWords('CL:部[bu4],片[pian4]'), [{ hz: '部', trad: '部', py: 'bù' }, { hz: '片', trad: '片', py: 'piàn' }]);
  assert.deepEqual(parseMeasureWords('CL:個|个[ge4]'), [{ hz: '个', trad: '個', py: 'gè' }]);
  assert.equal(parseMeasureWords('movie'), null);
  const { defs, measureWords } = cleanDefs(['movie', 'film', 'CL:部[bu4],片[pian4],場|场[chang3]']);
  assert.deepEqual(defs, ['movie', 'film']);
  assert.equal(formatMeasureWords(measureWords), '部 bù · 片 piàn · 场 chǎng');
});

test('references are cleaned', () => {
  assert.equal(cleanRefs('variant of 們|们[men5]'), 'variant of 们 (men)');
  assert.equal(cleanRefs('see 電影|电影[dian4 ying3]'), 'see 电影 (diàn yǐng)');
  assert.equal(cleanRefs('abbr. for 北京[Bei3 jing1]'), 'abbr. for 北京 (Běi jīng)');
});

test('lookupCard: readings, tiles and alternatives', () => {
  const line = '我们明天一起去看电影吧';
  const card = lookupCard(dict, line, 8, '电影');
  assert.ok(card.found);
  assert.equal(card.readings[0].pinyin, 'diàn yǐng');
  assert.ok(card.readings[0].defs.includes('movie'));
  assert.ok(card.readings[0].defs.every((d) => !d.startsWith('CL:')));
  assert.deepEqual(card.chars.map((c) => [c.hz, c.py]), [['电', 'diàn'], ['影', 'yǐng']]);
  assert.ok(card.alternatives.some((a) => a.word === '电'));

  const multi = lookupCard(dict, '还', 0, '还');
  assert.ok(multi.readings.length >= 2, 'still/return readings');
  assert.equal(multi.chars.length, 0);

  const none = lookupCard(dict, '𠀀', 0, '𠀀');
  assert.equal(none.found, false);
});
