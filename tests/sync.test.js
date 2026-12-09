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
