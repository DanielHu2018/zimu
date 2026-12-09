import test from 'node:test';
import assert from 'node:assert/strict';
import { savedKey, mergeSaved, mergeGone, tombstones, packSync, unpackSync, SYNC_BUDGET, CHUNK_BYTES, MAX_GONE } from '../extension/lib/sync.js';

const w = (word, savedAt, extra = {}) => ({ word, sentence: `${word}的句子`, savedAt, defs: ['x'], ...extra });

test('merge is a union, newest first, newest version of a word wins', () => {
  const a = [w('电影', 3), w('明天', 1)];
  const b = [w('电影', 3, { updatedAt: 9, pinyin: 'new' }), w('一起', 2)];
  const m = mergeSaved(a, b);
  assert.deepEqual(m.map((x) => x.word), ['电影', '一起', '明天']);
  assert.equal(m[0].pinyin, 'new');
});

test('a tombstone removes the word unless it was saved again later', () => {
  const k = savedKey('电影', '电影的句子');
  assert.deepEqual(mergeSaved([w('电影', 3)], [], { [k]: 5 }), []);
  assert.equal(mergeSaved([w('电影', 8)], [], { [k]: 5 }).length, 1);
});

test('tombstones come from words that disappeared', () => {
  const t = tombstones([w('电影', 3), w('明天', 1)], [w('明天', 1)], 100);
  assert.deepEqual(Object.keys(t), [savedKey('电影', '电影的句子')]);
  assert.equal(t[savedKey('电影', '电影的句子')], 100);
});

test('mergeGone keeps the newest deletion and caps the list', () => {
  assert.deepEqual(mergeGone({ a: 1, b: 5 }, { a: 3, b: 2 }), { a: 3, b: 5 });
  const many = Object.fromEntries(Array.from({ length: MAX_GONE + 50 }, (_, i) => [`k${i}`, i]));
  const kept = mergeGone(many, {});
  assert.equal(Object.keys(kept).length, MAX_GONE);
  assert.ok(!('k0' in kept) && `k${MAX_GONE + 49}` in kept);
});

test('pack and unpack round-trip, every key under the per-item limit', () => {
  const saved = Array.from({ length: 60 }, (_, i) => w(`词${i}`, 1000 - i, { english: 'Let’s go see a movie together tomorrow.' }));
  const gone = { x: 1 };
  const { items, synced, total } = packSync(saved, gone);
  assert.equal(synced, 60);
  assert.equal(total, 60);
  for (const [k, v] of Object.entries(items)) assert.ok(new TextEncoder().encode(k + JSON.stringify(v)).length < 8192, k);
  const back = unpackSync(items);
  assert.deepEqual(back.saved, saved);
  assert.deepEqual(back.gone, gone);
});

test('when sync storage is full, the newest words sync and the total stays under budget', () => {
  const long = '这是一个很长的句子，用来测试同步存储空间满了以后会发生什么事情。'.repeat(2);
  const saved = Array.from({ length: 600 }, (_, i) => w(`词${i}`, 10000 - i, { sentence: long + i, english: 'x'.repeat(80) }));
  const { items, synced } = packSync(saved, {});
  assert.ok(synced > 50 && synced < 600, String(synced));
  const size = Object.entries(items).reduce((n, [k, v]) => n + new TextEncoder().encode(k + JSON.stringify(v)).length, 0);
  assert.ok(size <= SYNC_BUDGET + 2000, String(size));
  assert.deepEqual(unpackSync(items).saved.map((x) => x.word), saved.slice(0, synced).map((x) => x.word));
});

test('an entry too big for one key is skipped, not fatal', () => {
  const huge = w('大', 5, { sentence: '长'.repeat(CHUNK_BYTES) });
  const { synced } = packSync([huge, w('小', 4)], {});
  assert.equal(synced, 1);
});

test('unpack ignores missing or foreign data', () => {
  assert.deepEqual(unpackSync({}), { saved: [], gone: {} });
  assert.deepEqual(unpackSync({ 'zs:meta': { v: 99 } }), { saved: [], gone: {} });
});

// ---------------------------------------------------------------- known words + progress
import { fitGone, knownKey, knownToList, listToKnown, mergeKnown, knownDiff, packKnown, unpackKnown, KNOWN_BUDGET, encodeDays, decodeDays, sumDays } from '../extension/lib/sync.js';

test('tombstones are trimmed to fit one sync key', () => {
  const gone = Object.fromEntries(Array.from({ length: 400 }, (_, i) => [`一个很长的句子里的词${i}\u0000这是那个句子${i}`, i]));
  const fit = fitGone(gone, 7400);
  assert.ok(new TextEncoder().encode(JSON.stringify(fit)).length <= 7400);
  assert.ok(Object.keys(fit).length > 50);
  assert.ok(`一个很长的句子里的词399\u0000这是那个句子399` in fit, 'newest kept');
  const { items } = packSync([], gone);
  assert.ok(new TextEncoder().encode('zs:meta' + JSON.stringify(items['zs:meta'])).length < 8192);
});

test('known words: local format <-> list, old flat lists still read', () => {
  const list = knownToList({ zh: { 电影: ['电影'], 明天: ['明天', '明'] }, ja: ['行く'] }, { [knownKey('zh', '电影')]: 5000 });
  assert.equal(list.length, 3);
  assert.equal(list.find((e) => e.head === '电影').t, 5000);
  assert.deepEqual(listToKnown(list).known.ja, { 行く: ['行く'] });
});

test('known merge: union, newer mark wins over a tombstone, clear-all drops older marks', () => {
  const a = [{ lang: 'zh', head: '电影', forms: ['电影'], t: 10 }, { lang: 'zh', head: '明天', forms: ['明天'], t: 10 }];
  const b = [{ lang: 'zh', head: '电影', forms: ['电影', '電影'], t: 20 }, { lang: 'zh', head: '一起', forms: ['一起'], t: 30 }];
  const m = mergeKnown(a, b, { [knownKey('zh', '明天')]: 15 });
  assert.deepEqual(m.map((e) => e.head).sort(), ['一起', '电影']);
  assert.deepEqual(m.find((e) => e.head === '电影').forms, ['电影', '電影']);
  assert.deepEqual(mergeKnown(a, b, {}, 25).map((e) => e.head), ['一起']);
  assert.equal(mergeKnown(a, [], { [knownKey('zh', '明天')]: 5 }).length, 2, 're-marked after the tombstone');
});

test('knownDiff finds removed and added words', () => {
  const d = knownDiff({ zh: { 电影: ['电影'], 明天: ['明天'] } }, { zh: { 明天: ['明天'], 一起: ['一起'] } });
  assert.deepEqual(d.removed, [knownKey('zh', '电影')]);
  assert.deepEqual(d.added, [knownKey('zh', '一起')]);
});

test('known pack/unpack round-trip, compact, newest first within the budget', () => {
  const base = Date.UTC(2026, 11, 9); // minute-aligned, as stored
  const list = Array.from({ length: 3000 }, (_, i) => ({ lang: i % 7 ? 'zh' : 'ja', head: `词${i}`, forms: i % 3 ? [`词${i}`] : [`词${i}`, `詞${i}`], t: base - i * 60000 }));
  const { items, synced } = packKnown(list, { [knownKey('zh', 'x')]: 1 }, 0);
  const size = Object.entries(items).reduce((n, [k, v]) => n + new TextEncoder().encode(k + JSON.stringify(v)).length, 0);
  assert.ok(size <= KNOWN_BUDGET + 200, String(size));
  assert.ok(synced > 1500, `fits ${synced} words`);
  for (const [k, v] of Object.entries(items)) assert.ok(new TextEncoder().encode(k + JSON.stringify(v)).length < 8192, k);
  const back = unpackKnown(items);
  assert.equal(back.list.length, synced);
  assert.deepEqual(back.list[0], list[0]);
  assert.deepEqual(back.gone, { [knownKey('zh', 'x')]: 1 });
});

test('progress days encode compactly and sum across computers', () => {
  const days = { '2026-12-08': { reviews: 3, quizTotal: 2, quizRight: 1 }, '2026-12-09': { saved: 4 } };
  const text = encodeDays(days);
  assert.equal(text, '20261208=3,1,2,0,0;20261209=0,0,0,4,0');
  assert.deepEqual(decodeDays(text), days);
  assert.deepEqual(sumDays(days, { '2026-12-09': { saved: 1, known: 2 } })['2026-12-09'], { saved: 5, known: 2 });
  assert.equal(encodeDays(Object.fromEntries(Array.from({ length: 90 }, (_, i) => [`2026-01-${String(i).padStart(2, '0')}`, { reviews: 1 }]))).split(';').length, 60);
});
