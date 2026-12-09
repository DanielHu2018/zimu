// Learning activity for the Progress tab, one entry per local day:
//   { days: { 'YYYY-MM-DD': { reviews, quizRight, quizTotal, saved, known } } }
// Kept small: only the last MAX_DAYS days are stored.

export const MAX_DAYS = 400;
export const FIELDS = ['reviews', 'quizRight', 'quizTotal', 'saved', 'known'];

/** Local calendar day 'YYYY-MM-DD'. */
export function dayKey(d = new Date()) {
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}
const addDays = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);

/** A new stats object with `counts` ({ field: n }) added to today. */
export function bump(stats, counts, now = new Date()) {
  const days = { ...((stats && stats.days) || {}) };
  const k = dayKey(now);
  const day = { ...(days[k] || {}) };
  for (const [f, n] of Object.entries(counts)) if (FIELDS.includes(f) && n) day[f] = (day[f] || 0) + n;
  days[k] = day;
  const keys = Object.keys(days).sort();
  for (const old of keys.slice(0, Math.max(0, keys.length - MAX_DAYS))) delete days[old];
  return { days };
}

const active = (day) => !!day && FIELDS.some((f) => f !== 'quizRight' && day[f] > 0);

/** Days in a row with any activity, ending today (or yesterday, if nothing yet today). */
export function streak(stats, now = new Date()) {
  const days = (stats && stats.days) || {};
  let d = active(days[dayKey(now)]) ? now : addDays(now, -1);
  let n = 0;
  while (active(days[dayKey(d)])) { n++; d = addDays(d, -1); }
  return n;
}

/** The last `n` days, oldest first: [{ key, date, activity, ...day }]. Activity = reviews + quiz answers. */
export function lastDays(stats, n = 14, now = new Date()) {
  const days = (stats && stats.days) || {};
  const out = [];
  for (let i = n - 1; i >= 0; i--) {
    const date = addDays(now, -i);
    const key = dayKey(date);
    const day = days[key] || {};
    out.push({ key, date, ...day, activity: (day.reviews || 0) + (day.quizTotal || 0) });
  }
  return out;
}

/** Quiz accuracy over the last `n` days: { right, total, pct } (pct null with no answers). */
export function accuracy(stats, n = 7, now = new Date()) {
  let right = 0;
  let total = 0;
  for (const d of lastDays(stats, n, now)) { right += d.quizRight || 0; total += d.quizTotal || 0; }
  return { right, total, pct: total ? Math.round((right / total) * 100) : null };
}
