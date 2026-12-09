// Build an Anki deck package (.apkg) of saved words: a zip holding collection.anki2 (an
// SQLite database in Anki's schema 11, written with sql.js) and an empty media list.
// Notes get a stable guid from word + sentence, so importing a newer export updates the
// cards already in Anki instead of adding duplicates.
import { makeZip } from './zip.js';

const MODEL_ID = 1765300000101; // fixed: re-imports map onto the same note type
const DECK_ID = 1765300000202;
export const FIELDS = ['Word', 'Reading', 'Meaning', 'Sentence', 'English', 'Level', 'Language', 'Source'];

const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** The sentence with the word in bold (HTML-escaped). */
export function boldWord(sentence, word) {
  const s = String(sentence || '').replace(/\s*\n\s*/g, ' ');
  const at = word ? s.indexOf(word) : -1;
  if (at < 0) return esc(s);
  return `${esc(s.slice(0, at))}<b>${esc(word)}</b>${esc(s.slice(at + word.length))}`;
}

/** The note's fields, in FIELDS order. */
export function noteFields(it, { langName = '', level = '' } = {}) {
  return [
    esc(it.word),
    esc(it.pinyin),
    esc((it.defs || []).join('; ')),
    boldWord(it.sentence, it.surface || it.word),
    esc(it.english),
    esc(it.level || level),
    esc(langName),
    esc(it.where),
  ];
}

async function sha1Hex(text) {
  const buf = await crypto.subtle.digest('SHA-1', new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
const stripHtml = (s) => s.replace(/<[^>]*>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&');

const CSS = `.card { font-family: "Nunito", "Segoe UI", system-ui, sans-serif; font-size: 18px; text-align: center; color: #2B211A; background: #FBF5EA; padding: 18px; }
.nightMode .card, .card.nightMode { color: #F5ECDF; background: #1A1613; }
.lang { font-size: 12px; font-weight: 700; letter-spacing: .05em; text-transform: uppercase; color: #9A4A08; }
.nightMode .lang, .nightMode .reading { color: #F2A866; }
.word { font-family: "Noto Serif SC", "Noto Serif JP", "Noto Serif KR", "Songti SC", "SimSun", serif; font-size: 44px; font-weight: 700; margin: 8px 0 12px; }
.sentence { font-family: "Noto Serif SC", "Noto Serif JP", "Noto Serif KR", "Songti SC", "SimSun", serif; font-size: 20px; line-height: 1.6; }
.sentence b { color: #9A4A08; background: #FCE3CB; border-radius: 6px; padding: 0 4px; }
.nightMode .sentence b { color: #F2A866; background: rgba(240, 160, 96, .18); }
.reading { font-size: 22px; font-weight: 700; color: #9A4A08; margin-top: 4px; }
.level { display: inline-block; margin-top: 6px; padding: 2px 10px; border-radius: 999px; background: #F5EAD8; font-size: 12px; font-weight: 800; color: #5A4A3C; }
.nightMode .level { background: #241E19; color: #D2C3B0; }
.meaning { font-size: 18px; margin-top: 10px; }
.english { font-size: 15px; color: #5A4A3C; margin-top: 10px; font-style: italic; }
.nightMode .english { color: #D2C3B0; }
.source { font-size: 11px; color: #725F4C; margin-top: 14px; }`;

const FRONT = `<div class="lang">{{Language}}</div>
<div class="word">{{Word}}</div>
<div class="sentence">{{Sentence}}</div>`;
const BACK = `{{FrontSide}}
<hr id="answer">
<div class="reading">{{Reading}}</div>
{{#Level}}<div class="level">{{Level}}</div>{{/Level}}
<div class="meaning">{{Meaning}}</div>
<div class="english">{{English}}</div>
<div class="source">{{Source}}</div>`;

const SCHEMA = `
CREATE TABLE col (id integer primary key, crt integer not null, mod integer not null, scm integer not null, ver integer not null, dty integer not null, usn integer not null, ls integer not null, conf text not null, models text not null, decks text not null, dconf text not null, tags text not null);
CREATE TABLE notes (id integer primary key, guid text not null, mid integer not null, mod integer not null, usn integer not null, tags text not null, flds text not null, sfld integer not null, csum integer not null, flags integer not null, data text not null);
CREATE TABLE cards (id integer primary key, nid integer not null, did integer not null, ord integer not null, mod integer not null, usn integer not null, type integer not null, queue integer not null, due integer not null, ivl integer not null, factor integer not null, reps integer not null, lapses integer not null, left integer not null, odue integer not null, odid integer not null, flags integer not null, data text not null);
CREATE TABLE revlog (id integer primary key, cid integer not null, usn integer not null, ease integer not null, ivl integer not null, lastIvl integer not null, factor integer not null, time integer not null, type integer not null);
CREATE TABLE graves (usn integer not null, oid integer not null, type integer not null);
CREATE INDEX ix_notes_usn on notes (usn);
CREATE INDEX ix_cards_usn on cards (usn);
CREATE INDEX ix_revlog_usn on revlog (usn);
CREATE INDEX ix_cards_nid on cards (nid);
CREATE INDEX ix_cards_sched on cards (did, queue, due);
CREATE INDEX ix_revlog_cid on revlog (cid);
CREATE INDEX ix_notes_csum on notes (csum);`;

/**
 * items: saved words; opts: { SQL (initialised sql.js), deckName, langName(it), levelOf(it), now }
 * Returns the .apkg file as a Uint8Array.
 */
export async function buildApkg(items, { SQL, deckName = 'Zìmù', langName = () => '', levelOf = () => '', now = Date.now() } = {}) {
  const sec = Math.floor(now / 1000);
  const model = {
    id: MODEL_ID, name: 'Zìmù word', type: 0, mod: sec, usn: -1, sortf: 0, did: DECK_ID,
    tmpls: [{ name: 'Word → meaning', ord: 0, qfmt: FRONT, afmt: BACK, did: null, bqfmt: '', bafmt: '' }],
    flds: FIELDS.map((name, ord) => ({ name, ord, sticky: false, rtl: false, font: 'Arial', size: 20, media: [] })),
    css: CSS, latexPre: '', latexPost: '', tags: [], vers: [], req: [[0, 'any', [0]]],
  };
  const deck = (id, name) => ({
    id, name, desc: '', mod: sec, usn: -1, collapsed: false, newToday: [0, 0], revToday: [0, 0], lrnToday: [0, 0],
    timeToday: [0, 0], dyn: 0, conf: 1, extendNew: 10, extendRev: 50,
  });
  const dconf = {
    1: {
      id: 1, name: 'Default', replayq: true, timer: 0, maxTaken: 60, usn: 0, mod: 0, autoplay: true,
      lapse: { leechFails: 8, minInt: 1, delays: [10], leechAction: 0, mult: 0 },
      rev: { perDay: 100, fuzz: 0.05, ivlFct: 1, maxIvl: 36500, ease4: 1.3, bury: true, minSpace: 1 },
      new: { perDay: 20, delays: [1, 10], separate: true, ints: [1, 4, 7], initialFactor: 2500, bury: true, order: 1 },
    },
  };
  const conf = {
    nextPos: items.length + 1, estTimes: true, activeDecks: [1], sortType: 'noteFld', timeLim: 0, sortBackwards: false,
    addToCur: true, curDeck: DECK_ID, newBury: true, newSpread: 0, dueCounts: true, curModel: String(MODEL_ID), collapseTime: 1200,
  };

  const db = new SQL.Database();
  try {
    db.run(SCHEMA);
    db.run('INSERT INTO col VALUES (1, ?, ?, ?, 11, 0, 0, 0, ?, ?, ?, ?, ?)', [
      sec, now, now, JSON.stringify(conf), JSON.stringify({ [MODEL_ID]: model }),
      JSON.stringify({ 1: deck(1, 'Default'), [DECK_ID]: deck(DECK_ID, deckName) }), JSON.stringify(dconf), '{}',
    ]);
    const note = db.prepare('INSERT INTO notes VALUES (?, ?, ?, ?, -1, ?, ?, ?, ?, 0, \'\')');
    const card = db.prepare('INSERT INTO cards VALUES (?, ?, ?, 0, ?, -1, 0, 0, ?, 0, 0, 0, 0, 0, 0, 0, 0, \'\')');
    let i = 0;
    for (const it of items) {
      const flds = noteFields(it, { langName: langName(it), level: levelOf(it) });
      const guid = (await sha1Hex(`zimu|${it.word}|${it.sentence}`)).slice(0, 16);
      const csum = parseInt((await sha1Hex(stripHtml(flds[0]))).slice(0, 8), 16);
      const tags = ` zimu ${String(langName(it) || '').toLowerCase().replace(/\s+/g, '_')} `.replace(/\s+/g, ' ');
      note.run([now + i, guid, MODEL_ID, sec, tags, flds.join('\x1f'), stripHtml(flds[0]), csum]);
      card.run([now + 1000000 + i, now + i, DECK_ID, sec, i + 1]);
      i++;
    }
    note.free();
    card.free();
    const bytes = db.export();
    return makeZip([{ name: 'collection.anki2', data: bytes }, { name: 'media', data: '{}' }]);
  } finally {
    db.close();
  }
}
