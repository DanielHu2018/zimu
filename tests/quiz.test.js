import test from 'node:test';
import assert from 'node:assert/strict';
import { shuffle, gapWorthy, pickGapIndex, gapChoices, meaningChoices, nextKind, makeQuestion, availableKinds, isRight } from '../extension/lib/quiz.js';

// Deterministic "random" for tests.
const seeded = (seed = 1) => () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
const w = (text, extra = {}) => ({ text, word: true, ...extra });
const p = (text) => ({ text, word: false });
const line = [w('我们'), w('明天'), w('一起'), w('去'), w('看'), w('电影'), w('吧'), p('。')];

test('shuffle keeps every item', () => {
  assert.deepEqual(shuffle([1, 2, 3, 4], seeded()).sort(), [1, 2, 3, 4]);
});

test('gapWorthy skips punctuation, particles and tiny Latin words', () => {
  assert.equal(gapWorthy(p('。')), false);
  assert.equal(gapWorthy(w('に', { headPos: '助詞' })), false);
  assert.equal(gapWorthy(w('de')), false);
  assert.equal(gapWorthy(w('cine')), true);
  assert.equal(gapWorthy(w('去')), true);
});

test('gap prefers saved words, then unknown, then longer', () => {
  assert.equal(pickGapIndex(line, { saved: new Set(['去']) }), 3);
  assert.equal(pickGapIndex(line, { known: new Set(['我们', '明天', '一起', '电影']) }), 3);
  assert.equal(pickGapIndex([p('。')]), -1);
});

test('gap choices: answer plus same-script words, no duplicates', () => {
  const c = gapChoices('电影', ['电影', '请客', 'movie', '开心', '工作', '请客', '我'], seeded());
  assert.equal(c.length, 4);
  assert.ok(c.includes('电影'));
  assert.ok(!c.includes('movie'));
  assert.equal(new Set(c).size, 4);
});

test('meaning choices: answer plus distinct other English lines', () => {
  const c = meaningChoices('Let’s go see a movie.', ['Let’s go see a movie.', 'I’ll treat you.', 'Why so happy?', '', 'Then I pick the film.', 'I’ll treat you.'], seeded());
  assert.equal(c.length, 4);
  assert.ok(c.includes('Let’s go see a movie.'));
  assert.equal(new Set(c).size, 4);
});

test('kinds rotate and skip what a line cannot do', () => {
  const all = { listening: true, gap: true, meaning: true };
  assert.equal(nextKind(null, all), 'listening');
  assert.equal(nextKind('listening', all), 'gap');
  assert.equal(nextKind('meaning', all), 'listening');
  assert.equal(nextKind('listening', { listening: true, gap: false, meaning: true }), 'meaning');
  assert.equal(nextKind('gap', { listening: false, gap: false, meaning: false }), null);
});

test('makeQuestion builds each kind', () => {
  const pools = { words: ['请客', '开心', '工作', '真的'], english: ['I’ll treat you.', 'Why so happy?', 'Then I pick the film.'] };
  const ln = { text: '我们明天一起去看电影吧。', english: 'Let’s go see a movie tomorrow.' };
  const l = makeQuestion({ kind: 'listening', line: ln, segs: line, pools, rng: seeded() });
  assert.equal(l.answer, ln.english); // listening asks for the meaning of the hidden line
  assert.equal(l.choices.length, 4);
  assert.ok(l.choices.includes(ln.english));
  const g = makeQuestion({ kind: 'gap', line: ln, segs: line, pools, saved: new Set(['电影']), rng: seeded() });
  assert.equal(g.answer, '电影');
  assert.equal(g.gap, 5);
  assert.equal(g.choices.length, 4);
  const m = makeQuestion({ kind: 'meaning', line: ln, segs: line, pools, rng: seeded() });
  assert.equal(m.choices.length, 4);
  assert.equal(makeQuestion({ kind: 'meaning', line: { text: 'x', english: '' }, segs: null, pools }), null);
  assert.deepEqual(availableKinds({ line: ln, segs: line, pools }), { listening: true, gap: true, meaning: true });
});

test('isRight', () => {
  assert.equal(isRight({ kind: 'listening', answer: 'a' }, 'a'), true);
  assert.equal(isRight({ kind: 'listening', answer: 'a' }, 'b'), false);
  assert.equal(availableKinds({ line: { text: 'x', english: '' }, segs: null, pools: { english: ['a', 'b', 'c'] } }).listening, false);
  assert.equal(isRight({ kind: 'gap', answer: '电影' }, '电影'), true);
  assert.equal(isRight({ kind: 'meaning', answer: 'a' }, 'b'), false);
});
