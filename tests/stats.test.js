import test from 'node:test';
import assert from 'node:assert/strict';
import { dayKey, bump, streak, lastDays, accuracy, MAX_DAYS } from '../extension/lib/stats.js';

const day = (y, m, d) => new Date(y, m - 1, d, 12);

test('dayKey is the local calendar day', () => {
  assert.equal(dayKey(day(2026, 3, 7)), '2026-03-07');
});

test('bump adds counts to today without changing the input', () => {
  const a = bump(null, { reviews: 2, quizTotal: 1, quizRight: 1 }, day(2026, 12, 9));
  const b = bump(a, { reviews: 1, bogus: 5 }, day(2026, 12, 9));
  assert.deepEqual(a.days['2026-12-09'], { reviews: 2, quizTotal: 1, quizRight: 1 });
  assert.deepEqual(b.days['2026-12-09'], { reviews: 3, quizTotal: 1, quizRight: 1 });
});

test('only the last MAX_DAYS days are kept', () => {
  let s = null;
  for (let i = 0; i < MAX_DAYS + 5; i++) s = bump(s, { saved: 1 }, day(2025, 1, 1 + i));
  assert.equal(Object.keys(s.days).length, MAX_DAYS);
  assert.ok(!('2025-01-01' in s.days));
});

test('streak counts back from today, or from yesterday if today is empty', () => {
  let s = null;
  for (const d of [5, 6, 7, 8]) s = bump(s, { reviews: 1 }, day(2026, 12, d));
  assert.equal(streak(s, day(2026, 12, 8)), 4);
  assert.equal(streak(s, day(2026, 12, 9)), 4); // nothing yet today: streak still alive
  assert.equal(streak(s, day(2026, 12, 10)), 0); // missed a day
  assert.equal(streak(bump(null, { quizRight: 3 }, day(2026, 12, 9)), day(2026, 12, 9)), 0); // right without total doesn't count
});

test('lastDays: oldest first, activity = reviews + quiz answers', () => {
  const s = bump(bump(null, { reviews: 2, quizTotal: 3 }, day(2026, 12, 9)), { saved: 4 }, day(2026, 12, 8));
  const days = lastDays(s, 3, day(2026, 12, 9));
  assert.deepEqual(days.map((d) => d.key), ['2026-12-07', '2026-12-08', '2026-12-09']);
  assert.deepEqual(days.map((d) => d.activity), [0, 0, 5]);
});

test('accuracy over recent days', () => {
  let s = bump(null, { quizRight: 3, quizTotal: 4 }, day(2026, 12, 9));
  s = bump(s, { quizRight: 1, quizTotal: 4 }, day(2026, 12, 1)); // outside 7 days
  assert.deepEqual(accuracy(s, 7, day(2026, 12, 9)), { right: 3, total: 4, pct: 75 });
  assert.equal(accuracy(null).pct, null);
});
