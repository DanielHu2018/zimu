import test from 'node:test';
import assert from 'node:assert/strict';
import { DAY, AGAIN_MS, dueItems, dueCount, schedule, intervalLabel, previewIntervals, nextDue } from '../extension/lib/review.js';

const NOW = 1_800_000_000_000;
const w = (word, extra = {}) => ({ word, sentence: word, savedAt: 1, ...extra });

test('new and overdue words are due; overdue come first, then oldest saved', () => {
  const saved = [w('new2', { savedAt: 5 }), w('later', { due: NOW + DAY }), w('over1', { due: NOW - 10 }), w('new1', { savedAt: 2 }), w('over0', { due: NOW - 99 })];
  assert.deepEqual(dueItems(saved, NOW).map((x) => x.word), ['over0', 'over1', 'new1', 'new2']);
  assert.equal(dueCount(saved, NOW), 4);
  assert.equal(dueItems(saved, NOW, 2).length, 2);
});

test('first reviews: good = 1 day, then 3 days, then grows by ease', () => {
  let it = w('x');
  it = schedule(it, 'good', NOW);
  assert.equal(it.interval, 1);
  assert.equal(it.due, NOW + DAY);
  it = schedule(it, 'good', NOW);
  assert.equal(it.interval, 3);
  it = schedule(it, 'good', NOW);
  assert.equal(it.interval, 8); // 3 * 2.5 rounded
  assert.equal(it.reps, 3);
  assert.equal(it.updatedAt, NOW);
});

test('again resets and comes back in 10 minutes; ease never drops below 1.3', () => {
  let it = schedule(schedule(w('x'), 'good', NOW), 'good', NOW);
  it = schedule(it, 'again', NOW);
  assert.equal(it.reps, 0);
  assert.equal(it.lapses, 1);
  assert.equal(it.due, NOW + AGAIN_MS);
  for (let i = 0; i < 20; i++) it = schedule(it, 'again', NOW);
  assert.equal(it.ease, 1.3);
});

test('hard < good < easy', () => {
  const base = schedule(schedule(w('x'), 'good', NOW), 'good', NOW); // interval 3
  const [h, g, e] = ['hard', 'good', 'easy'].map((gr) => schedule(base, gr, NOW).interval);
  assert.ok(h < g && g < e, `${h} ${g} ${e}`);
  assert.ok(schedule(base, 'easy', NOW).ease > base.ease);
  assert.ok(schedule(base, 'hard', NOW).ease < base.ease);
});

test('the input item is not changed', () => {
  const it = w('x');
  schedule(it, 'good', NOW);
  assert.deepEqual(it, w('x'));
});

test('interval labels and previews', () => {
  assert.equal(intervalLabel(AGAIN_MS), '10m');
  assert.equal(intervalLabel(DAY), '1d');
  assert.equal(intervalLabel(21 * DAY), '3w');
  assert.equal(intervalLabel(90 * DAY), '3mo');
  assert.equal(intervalLabel(500 * DAY), '1.4y');
  assert.deepEqual(previewIntervals(w('x'), NOW), { again: '10m', hard: '1d', good: '1d', easy: '2d' });
});

test('nextDue finds the soonest future review', () => {
  assert.equal(nextDue([w('a', { due: NOW + 5 }), w('b', { due: NOW + 2 }), w('c', { due: NOW - 1 }), w('d')], NOW), NOW + 2);
  assert.equal(nextDue([w('d')], NOW), null);
});
