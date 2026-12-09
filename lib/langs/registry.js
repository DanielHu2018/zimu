// Supported learning languages. Metadata only: engines are loaded on demand.
//
// Engine interface (see zh.js, ja.js, ko.js, latin.js):
//   segment(line) -> [{ text, word: true, start, reading?, ... } | { text, word: false }]
//   card(line, seg) -> Card
// Card:
//   { headword, reading, found, notes: [{label, value}], blocks: [{ reading, defs, extras: [{label, value}] }],
//     tiles: [{ text, reading, def }], alternatives: [{ seg, text, reading, def }] }

const lang = (re) => (t) => re.test(t.language || '');
const desc = (re) => (t) => re.test(t.languageDescription || '');

export const LANGS = [
  // Cantonese before Mandarin so zh-HK tracks go to Cantonese.
  { id: 'yue', name: 'Cantonese', reading: 'Jyutping', script: 'yue', match: (t) => lang(/^(yue|zh-HK)\b/i)(t) || desc(/cantonese|粵|廣東/i)(t) },
  { id: 'zh', name: 'Chinese', reading: 'Pinyin', script: 'zh', bundled: true, match: (t) => lang(/^(zh|cmn)\b/i)(t) || desc(/chinese|中文|mandarin/i)(t) },
  { id: 'ja', name: 'Japanese', reading: 'Furigana', script: 'ja', match: (t) => lang(/^ja\b/i)(t) || desc(/japanese|日本語/i)(t) },
  { id: 'ko', name: 'Korean', reading: 'Romanization', script: 'ko', match: (t) => lang(/^ko\b/i)(t) || desc(/korean|한국어/i)(t) },
  { id: 'es', name: 'Spanish', reading: null, script: 'latin', match: lang(/^es\b/i) },
  { id: 'fr', name: 'French', reading: null, script: 'latin', match: lang(/^fr\b/i) },
  { id: 'it', name: 'Italian', reading: null, script: 'latin', match: lang(/^it\b/i) },
  { id: 'pt', name: 'Portuguese', reading: null, script: 'latin', match: lang(/^pt\b/i) },
  { id: 'de', name: 'German', reading: null, script: 'latin', match: lang(/^de\b/i) },
];

export const LATIN_IDS = ['es', 'fr', 'it', 'pt', 'de'];

export function langById(id) {
  return LANGS.find((l) => l.id === id) || null;
}

export function langForTrack(track) {
  if (!track || /^en\b/i.test(track.language || '')) return null;
  return LANGS.find((l) => l.match(track)) || null;
}

/** Guess the language of on-screen text (fallback mode). `preferred` is the last-used language id. */
export function guessLang(text, preferred) {
  if (/[぀-ヿ]/.test(text)) return langById('ja');
  if (/[가-힯ᄀ-ᇿ]/.test(text)) return langById('ko');
  if (/\p{Script=Han}/u.test(text)) return langById(preferred === 'yue' ? 'yue' : 'zh');
  if (/\p{Script=Latin}/u.test(text) && LATIN_IDS.includes(preferred)) return langById(preferred);
  return null;
}
