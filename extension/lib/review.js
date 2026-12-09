// Review (flashcards) for saved words: a small SM-2-style scheduler.
// Each saved word carries its own schedule, so it syncs with the word:
//   due (ms), interval (days), ease, reps (successful reviews in a row), lapses
// A word that has never been reviewed is due now.

export const DAY = 86400000;
export const AGAIN_MS = 10 * 60000; // "Again" brings the word back in 10 minutes
export const GRADES = ['again', 'hard', 'good', 'easy'];
const MIN_EASE = 1.3;

const isDue = (it, now) => !it.due || it.due <= now;

/** Words due now: overdue first (oldest due), then never-reviewed words (oldest saved). */
export function dueItems(saved, now = Date.now(), limit = 50) {
  const due = (saved || []).filter((it) => it && isDue(it, now));
  due.sort((a, b) => {
    if (!!a.due !== !!b.due) return a.due ? -1 : 1;
    return a.due ? a.due - b.due : (a.savedAt || 0) - (b.savedAt || 0);
  });
  return due.slice(0, limit);
}

/** Count of words due now. */
export const dueCount = (saved, now = Date.now()) => (saved || []).filter((it) => it && isDue(it, now)).length;

/** Next schedule for a word given a grade. Returns a new item (the input is not changed). */
export function schedule(it, grade, now = Date.now()) {
  const ease = it.ease || 2.5;
  const interval = it.interval || 0;
  const reps = it.reps || 0;
  let next;
  if (grade === 'again') {
    next = { ease: Math.max(MIN_EASE, ease - 0.2), interval: 0, reps: 0, lapses: (it.lapses || 0) + (reps ? 1 : 0), due: now + AGAIN_MS };
  } else {
    const good = reps === 0 ? 1 : reps === 1 ? 3 : Math.max(interval + 1, Math.round(interval * ease));
    let days;
    let e = ease;
    if (grade === 'hard') { days = Math.max(1, Math.round(Math.max(interval, 1) * 1.2)); e = Math.max(MIN_EASE, ease - 0.15); }
    else if (grade === 'good') days = good;
    else { days = Math.max(good + 1, Math.round(good * 1.3)); e = ease + 0.15; }
    next = { ease: Math.round(e * 100) / 100, interval: days, reps: reps + 1, lapses: it.lapses || 0, due: now + days * DAY };
  }
  return { ...it, ...next, updatedAt: now };
}

/** "10m", "1d", "3w", "2mo": how long until the word comes back for each grade. */
export function intervalLabel(ms) {
  const m = Math.round(ms / 60000);
  if (m < 60) return `${m}m`;
  const d = Math.round(ms / DAY);
  if (d < 1) return `${Math.round(ms / 3600000)}h`;
  if (d < 14) return `${d}d`;
  if (d < 60) return `${Math.round(d / 7)}w`;
  if (d < 365) return `${Math.round(d / 30)}mo`;
  return `${Math.round((d / 365) * 10) / 10}y`;
}

/** Labels for the four grade buttons. */
export function previewIntervals(it, now = Date.now()) {
  return Object.fromEntries(GRADES.map((g) => [g, intervalLabel(schedule(it, g, now).due - now)]));
}

/** When the next word is due after `now` (ms), or null if none are scheduled. */
export function nextDue(saved, now = Date.now()) {
  let best = null;
  for (const it of saved || []) if (it && it.due && it.due > now && (best === null || it.due < best)) best = it.due;
  return best;
}
