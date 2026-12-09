// Study playback helpers: speed steps, and "pause after each line".
import { cueIndexAt } from './subtitles.js';

export const SPEEDS = [1, 0.9, 0.75, 0.6, 0.5];

/** The speed after `rate` in SPEEDS (an unknown rate goes back to 1). */
export function nextSpeed(rate) {
  const i = SPEEDS.findIndex((s) => Math.abs(s - rate) < 0.01);
  return SPEEDS[(i + 1) % SPEEDS.length];
}

/** "0.75×" */
export function speedLabel(rate) {
  return `${Math.round((Number(rate) || 1) * 100) / 100}×`;
}

const END_SLACK = 0.05; // act this close to a cue's end (time arrives every ~150 ms)
const JUMP = 1.5; // further than this past the end means the viewer jumped, not played through
const SEEK_SETTLE_MS = 500; // ignore the clock this long after a seek while it lands

/** State for autoPauseStep: the cue being watched, the cue already paused after, the last seek time. */
export function createAutoPauseState() {
  return { idx: -1, done: -1, seekAt: -Infinity };
}

/** Call when Zìmù seeks, so the line that starts at `seconds` is the one to pause after. */
export function noteSeek(st, cues, seconds, now) {
  st.idx = cueIndexAt(cues, seconds + 0.001);
  st.done = -1;
  st.seekAt = now;
}

/** One clock tick. Returns true when playback should pause at the end of the current line. */
export function autoPauseStep(st, { on, t, paused, cues, now }) {
  if (!cues.length) return false;
  const at = cueIndexAt(cues, t + 0.001);
  const settled = now - st.seekAt >= SEEK_SETTLE_MS;
  if (on && !paused && settled) {
    const c = cues[st.idx];
    if (c && st.done !== st.idx && t >= c.end - END_SLACK && t < c.end + JUMP) {
      st.done = st.idx;
      st.idx = at;
      return true;
    }
  }
  if (settled) st.idx = at;
  return false;
}
