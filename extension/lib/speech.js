// Pick a text-to-speech voice for a learning language (see `tts` in langs/registry.js).

/** The best voice whose language starts with one of `prefixes` (in order), or null. */
export function pickVoice(voices, prefixes) {
  if (!voices || !prefixes) return null;
  const norm = (v) => String(v.lang || '').toLowerCase().replace(/_/g, '-');
  for (const p of prefixes) {
    const hits = voices.filter((v) => { const l = norm(v); return l === p || l.startsWith(p + '-'); });
    // Chrome's online "Google" voices sound far better than most system ones.
    if (hits.length) return hits.find((v) => /google/i.test(v.name)) || hits[0];
  }
  return null;
}
