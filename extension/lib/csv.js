// CSV for saved words: parse (RFC 4180: quotes, "" escapes, CRLF/LF, UTF-8 BOM) and map the
// columns written by "Export for Anki" back to saved-word objects.

export function parseCsv(text) {
  const s = String(text || '').replace(/^﻿/, '');
  const rows = [];
  let row = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (quoted) {
      if (c === '"') {
        if (s[i + 1] === '"') { field += '"'; i++; } else quoted = false;
      } else {
        field += c;
      }
    } else if (c === '"') {
      quoted = true;
    } else if (c === ',') {
      row.push(field); field = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && s[i + 1] === '\n') i++;
      row.push(field); field = '';
      if (row.some((f) => f !== '')) rows.push(row);
      row = [];
    } else {
      field += c;
    }
  }
  row.push(field);
  if (row.some((f) => f !== '')) rows.push(row);
  return rows;
}

/**
 * Saved-word objects from an exported CSV (header: Word, Reading or Pinyin, Meaning,
 * Sentence, English, Where, Language, Type). `langIdForName` maps "Japanese" -> "ja".
 */
export function savedFromCsv(text, { langIdForName = () => null, categories = [], now = Date.now() } = {}) {
  const rows = parseCsv(text);
  if (!rows.length) return [];
  const head = rows[0].map((h) => h.trim().toLowerCase());
  const col = (...names) => head.findIndex((h) => names.includes(h));
  const c = {
    word: col('word'), reading: col('reading', 'pinyin'), meaning: col('meaning', 'definition'),
    sentence: col('sentence'), english: col('english', 'translation'), where: col('where'),
    language: col('language'), type: col('type', 'category'),
  };
  if (c.word < 0) throw new Error('this file has no "Word" column');
  const get = (r, i) => (i >= 0 && r[i] != null ? r[i].trim() : '');
  const out = [];
  rows.slice(1).forEach((r, i) => {
    const word = get(r, c.word);
    if (!word) return;
    const type = get(r, c.type);
    out.push({
      word,
      pinyin: get(r, c.reading),
      defs: get(r, c.meaning).split(/;\s*/).filter(Boolean).slice(0, 3),
      sentence: get(r, c.sentence),
      english: get(r, c.english),
      where: get(r, c.where),
      lang: langIdForName(get(r, c.language)) || 'zh',
      ...(categories.includes(type) ? { category: type } : {}),
      movieId: '',
      savedAt: now - i, // the export is newest first; keep that order
    });
  });
  return out;
}
