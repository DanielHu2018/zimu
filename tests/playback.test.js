import test from 'node:test';
import assert from 'node:assert/strict';
import { SPEEDS, nextSpeed, speedLabel, createAutoPauseState, noteSeek, autoPauseStep } from '../extension/lib/playback.js';

// Two lines with a gap, then two back-to-back lines.
const cues = [
  { start: 1, end: 3, text: 'a' },
  { start: 5, end: 7, text: 'b' },
  { start: 7, end: 9, text: 'c' },
];

function run(times, { on = true, st = createAutoPauseState(), paused = false } = {}) {
  let now = 10000;
  const out = [];
  for (const t of times) {
    now += 150;
    if (autoPauseStep(st, { on, t, paused, cues, now })) out.push(t);
  }
  return out;
}

test('speed cycles through SPEEDS and labels it', () => {
  assert.deepEqual(SPEEDS, [1, 0.9, 0.75, 0.6, 0.5]);
  assert.equal(nextSpeed(1), 0.9);
  assert.equal(nextSpeed(0.5), 1);
  assert.equal(nextSpeed(1.5), 1);
  assert.equal(speedLabel(0.75), '0.75×');
  assert.equal(speedLabel(1), '1×');
});

test('off never pauses', () => {
  assert.deepEqual(run([1.5, 2.9, 3.1, 4], { on: false }), []);
});

test('pauses once at the end of each line', () => {
  assert.deepEqual(run([1.5, 2.9, 3.05, 3.2, 4, 5.5, 7.02, 7.2, 8.99]), [3.05, 7.02, 8.99]);
});

test('does not pause again when playback resumes in the gap', () => {
  const st = createAutoPauseState();
  assert.deepEqual(run([2, 3.0], { st }), [3.0]);
  assert.deepEqual(run([3.2, 4, 4.9], { st }), []);
});

test('a jump far past the end is not treated as the line ending', () => {
  assert.deepEqual(run([2, 6]), []);
});

test('paused video is left alone', () => {
  assert.deepEqual(run([2, 3.1], { paused: true }), []);
});

test('after a seek (replay), the line pauses at its end again', () => {
  const st = createAutoPauseState();
  assert.deepEqual(run([2, 3.0], { st }), [3.0]);
  noteSeek(st, cues, 1.05, 0);
  // Stale clock while the seek lands is ignored.
  assert.equal(autoPauseStep(st, { on: true, t: 3.1, paused: false, cues, now: 100 }), false);
  assert.equal(autoPauseStep(st, { on: true, t: 2, paused: false, cues, now: 600 }), false);
  assert.equal(autoPauseStep(st, { on: true, t: 2.98, paused: false, cues, now: 800 }), true);
});
