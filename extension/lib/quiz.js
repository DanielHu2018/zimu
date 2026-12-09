// Comprehension checks built from the subtitles being watched:
//   listening  the line is hidden while it plays; afterwards you say how much you caught
//   gap        one word is blanked while it plays; afterwards you pick it from 4 words
//   meaning    the line shows, the English is hidden; afterwards you pick its English from 4
// Everything here is pure (rng passed in) so it can be tested.

export const KINDS = ['listening', 'gap', 'meaning'];
export const EVERY = 5; // a check about every 5th line while the quiz is on
export const CAUGHT = [
  { id: 'all', label: 'All of it', right: true },
  { id: 'most', label: 'Most', right: true },
  { id: 'some', label: 'Some', right: false },
  { id: 'none', label: 'None', right: false },
];

const CJK = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u;
const len = (t) => Array.from(String(t)).length;

export function shuffle(list, rng = Math.random) {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/** Is this segment worth blanking? Real words only: no punctuation, particles or tiny words. */
export function gapWorthy(seg) {
  if (!seg || !seg.word || !/\p{L}/u.test(seg.text)) return false;
  if (/^(助詞|助動詞)$/.test(seg.headPos || '')) return false; // Japanese particles / endings
  return CJK.test(seg.text) ? true : len(seg.text) >= 3;
}

/**
 * Index of the word to blank in a segmented line, or -1. Prefers words the learner saved,
 * then words not marked known, then longer words.
 */
export function pickGapIndex(segs, { known = new Set(), saved = new Set() } = {}) {
  let best = -1;
  let bestScore = -Infinity;
  segs.forEach((s, i) => {
    if (!gapWorthy(s)) return;
    const forms = [s.text, s.base].filter(Boolean);
    const score = (forms.some((f) => saved.has(f)) ? 6 : 0) + (forms.some((f) => known.has(f)) ? 0 : 3) + Math.min(len(s.text), 4);
    if (score > bestScore) { bestScore = score; best = i; }
  });
  return best;
}

/** The answer plus up to n-1 other words from the pool (same script, similar length first), shuffled. */
export function gapChoices(answer, pool, rng = Math.random, n = 4) {
  const cjk = CJK.test(answer);
  const seen = new Set([answer.toLowerCase()]);
  const cands = [];
  for (const w of pool) {
    const k = String(w).toLowerCase();
    if (!w || seen.has(k) || CJK.test(w) !== cjk) continue;
    seen.add(k);
    cands.push(w);
  }
  const close = shuffle(cands, rng).sort((a, b) => Math.abs(len(a) - len(answer)) - Math.abs(len(b) - len(answer)));
  return shuffle([answer, ...close.slice(0, n - 1)], rng);
}

/** The right English line plus up to n-1 others from the episode (similar length first), shuffled. */
export function meaningChoices(answer, pool, rng = Math.random, n = 4) {
  const norm = (s) => String(s).trim().toLowerCase();
  const seen = new Set([norm(answer)]);
  const cands = [];
  for (const e of pool) {
    if (!e || !e.trim() || seen.has(norm(e))) continue;
    seen.add(norm(e));
    cands.push(e.trim());
  }
  const close = shuffle(cands, rng).sort((a, b) => Math.abs(a.length - answer.length) - Math.abs(b.length - answer.length));
  return shuffle([answer, ...close.slice(0, n - 1)], rng);
}

/** The next question type after `prev`, skipping types this line can't support. */
export function nextKind(prev, available) {
  const start = prev ? KINDS.indexOf(prev) + 1 : 0;
  for (let k = 0; k < KINDS.length; k++) {
    const kind = KINDS[(start + k) % KINDS.length];
    if (available[kind]) return kind;
  }
  return null;
}

/**
 * A question for one subtitle line, or null if the line can't make one.
 * line: { text, english }, segs: engine segments (or null), pools: { words, english }
 */
export function makeQuestion({ kind, line, segs, pools, known, saved, rng = Math.random }) {
  if (kind === 'listening') return { kind, answer: line.text };
  if (kind === 'gap') {
    if (!segs) return null;
    const gap = pickGapIndex(segs, { known, saved });
    if (gap < 0) return null;
    const choices = gapChoices(segs[gap].text, pools.words || [], rng);
    if (choices.length < 2) return null;
    return { kind, gap, answer: segs[gap].text, choices };
  }
  if (kind === 'meaning') {
    if (!line.english) return null;
    const choices = meaningChoices(line.english, pools.english || [], rng);
    if (choices.length < 3) return null;
    return { kind, answer: line.english, choices };
  }
  return null;
}

/** Which kinds a line can support (for nextKind). */
export function availableKinds({ line, segs, pools, known, saved }) {
  return {
    listening: !!line.text,
    gap: !!segs && pickGapIndex(segs, { known, saved }) >= 0 && (pools.words || []).length >= 3,
    meaning: !!line.english && (pools.english || []).filter((e) => e && e !== line.english).length >= 3,
  };
}

/** Is this answer right? (listening: "all" or "most" counts as caught) */
export function isRight(q, answer) {
  if (q.kind === 'listening') return !!CAUGHT.find((c) => c.id === answer)?.right;
  return answer === q.answer;
}
