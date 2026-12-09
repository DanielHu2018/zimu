// Study playback helpers: speed steps, and "loop this line" / "pause after each line".
import { cueIndexAt } from './subtitles.js';

export const SPEEDS = [1, 0.75, 0.5];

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

/** State for repeatStep: the cue being watched, the cue already paused after, the last seek time. */
export function createRepeatState() {
  return { idx: -1, done: -1, seekAt: -Infinity };
}

/** Call when Zìmù seeks, so the line that starts at `seconds` is the one to loop or pause after. */
export function noteSeek(st, cues, seconds, now) {
  st.idx = cueIndexAt(cues, seconds + 0.001);
  st.done = -1;
  st.seekAt = now;
}

/**
 * One clock tick. mode is 'off' | 'loop' | 'pause'. Returns { seek: seconds } to replay the line,
 * { pause: true } to stop at its end, or null.
 */
export function repeatStep(st, { mode, t, paused, cues, now }) {
  if (!cues.length) return null;
  const at = cueIndexAt(cues, t + 0.001);
  if (mode !== 'off' && !paused && now - st.seekAt >= SEEK_SETTLE_MS) {
    const c = cues[st.idx];
    if (c && t >= c.end - END_SLACK && t < c.end + JUMP) {
      if (mode === 'loop') {
        st.seekAt = now;
        return { seek: c.start };
      }
      if (st.done !== st.idx) {
        st.done = st.idx;
        if (at !== st.idx) st.idx = at;
        return { pause: true };
      }
    }
  }
  if (now - st.seekAt >= SEEK_SETTLE_MS && at !== st.idx) st.idx = at;
  return null;
}
