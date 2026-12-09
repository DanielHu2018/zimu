import test from 'node:test';
import assert from 'node:assert/strict';
import { SPEEDS, nextSpeed, speedLabel, createRepeatState, noteSeek, repeatStep } from '../extension/lib/playback.js';

// Two lines with a gap, then two back-to-back lines.
const cues = [
  { start: 1, end: 3, text: 'a' },
  { start: 5, end: 7, text: 'b' },
  { start: 7, end: 9, text: 'c' },
];

function run(mode, times, { st = createRepeatState(), paused = false } = {}) {
  let now = 10000;
  const out = [];
  for (const t of times) {
    now += 150;
    const a = repeatStep(st, { mode, t, paused, cues, now });
    if (a) out.push([t, a]);
  }
  return out;
}

test('speed cycles through SPEEDS and labels it', () => {
  assert.deepEqual(SPEEDS, [1, 0.75, 0.5]);
  assert.equal(nextSpeed(1), 0.75);
  assert.equal(nextSpeed(0.75), 0.5);
  assert.equal(nextSpeed(0.5), 1);
  assert.equal(nextSpeed(1.5), 1);
  assert.equal(speedLabel(0.75), '0.75×');
  assert.equal(speedLabel(1), '1×');
});

test('off never acts', () => {
  assert.deepEqual(run('off', [1.5, 2.9, 3.1, 4]), []);
});

test('pause stops once at the end of each line', () => {
  assert.deepEqual(run('pause', [1.5, 2.9, 3.05, 3.2, 4, 5.5, 7.02, 7.2, 8.99]), [
    [3.05, { pause: true }],
    [7.02, { pause: true }],
    [8.99, { pause: true }],
  ]);
});

test('pause does not fire again when playback resumes in the gap', () => {
  const st = createRepeatState();
  assert.deepEqual(run('pause', [2, 3.0], { st }), [[3.0, { pause: true }]]);
  assert.deepEqual(run('pause', [3.2, 4, 4.9], { st }), []);
});

test('loop seeks back to the start of the line', () => {
  assert.deepEqual(run('loop', [1.5, 2.96]), [[2.96, { seek: 1 }]]);
});

test('a jump far past the end is not treated as the line ending', () => {
  assert.deepEqual(run('loop', [2, 6]), []);
  assert.deepEqual(run('pause', [2, 6]), []);
});

test('paused video is left alone', () => {
  assert.deepEqual(run('loop', [2, 3.1], { paused: true }), []);
});

test('noteSeek makes the seek target the line to loop', () => {
  const st = createRepeatState();
  noteSeek(st, cues, 5.05, 0);
  // Stale clock while the seek lands is ignored, then the new line loops.
  assert.equal(repeatStep(st, { mode: 'loop', t: 2.99, paused: false, cues, now: 100 }), null);
  assert.equal(repeatStep(st, { mode: 'loop', t: 6, paused: false, cues, now: 600 }), null);
  assert.deepEqual(repeatStep(st, { mode: 'loop', t: 6.98, paused: false, cues, now: 800 }), { seek: 5 });
});
