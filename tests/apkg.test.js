import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { inflateRawSync } from 'node:zlib';
import { buildApkg, boldWord, noteFields, FIELDS } from '../extension/lib/apkg.js';
import { crc32, makeZip } from '../extension/lib/zip.js';

const require = createRequire(import.meta.url);
const initSqlJs = require('sql.js');

// Read a zip's entries (stored or deflated) without extracting anything to disk.
function unzip(buf) {
  const b = Buffer.from(buf);
  let eocd = b.length - 22;
  while (b.readUInt32LE(eocd) !== 0x06054b50) eocd--;
  let p = b.readUInt32LE(eocd + 16);
  const out = {};
  for (let i = 0; i < b.readUInt16LE(eocd + 10); i++) {
    const method = b.readUInt16LE(p + 10);
    const crc = b.readUInt32LE(p + 16);
    const size = b.readUInt32LE(p + 20);
    const nameLen = b.readUInt16LE(p + 28);
    const extra = b.readUInt16LE(p + 30) + b.readUInt16LE(p + 32);
    const local = b.readUInt32LE(p + 42);
    const name = b.toString('utf8', p + 46, p + 46 + nameLen);
    const start = local + 30 + b.readUInt16LE(local + 26) + b.readUInt16LE(local + 28);
    const data = b.subarray(start, start + size);
    out[name] = { data: method === 8 ? inflateRawSync(data) : data, crc };
    p += 46 + nameLen + extra;
  }
  return out;
}

const items = [
  { word: '电影', surface: '电影', pinyin: 'diàn yǐng', defs: ['movie', 'film'], sentence: '我们明天一起去看电影吧', english: 'Let’s see a movie <tomorrow>.', where: 'S1 E4 · 12:09', lang: 'zh' },
  { word: '行く', surface: '行こう', pinyin: 'iku', defs: ['to go'], sentence: '映画を見に行こうよ', english: 'Let’s go see a movie.', where: 'E2 · 3:10', lang: 'ja', level: 'JLPT N5' },
];

test('crc32 matches the standard check value', () => {
  assert.equal(crc32(new TextEncoder().encode('123456789')), 0xcbf43926);
});

test('zip round-trips with correct CRCs', () => {
  const z = unzip(makeZip([{ name: 'a.txt', data: 'hello' }, { name: 'b.bin', data: new Uint8Array([1, 2, 3]) }]));
  assert.equal(z['a.txt'].data.toString(), 'hello');
  assert.equal(z['a.txt'].crc, crc32(new TextEncoder().encode('hello')));
  assert.deepEqual([...z['b.bin'].data], [1, 2, 3]);
});

test('fields: sentence with the word in bold, everything HTML-escaped', () => {
  assert.equal(boldWord('我们去看电影吧', '电影'), '我们去看<b>电影</b>吧');
  assert.equal(boldWord('a < b', 'zz'), 'a &lt; b');
  const f = noteFields(items[0], { langName: 'Chinese', level: 'HSK 1' });
  assert.equal(f.length, FIELDS.length);
  assert.equal(f[4], 'Let’s see a movie &lt;tomorrow&gt;.');
  assert.equal(f[5], 'HSK 1');
  assert.equal(noteFields(items[1])[5], 'JLPT N5', 'a level saved on the word wins');
});

test('buildApkg makes a valid Anki collection with one note and card per word', async () => {
  const SQL = await initSqlJs();
  const apkg = await buildApkg(items, { SQL, deckName: 'Zìmù', langName: (it) => ({ zh: 'Chinese', ja: 'Japanese' }[it.lang]), now: 1765300000000 });
  const z = unzip(apkg);
  assert.deepEqual(Object.keys(z).sort(), ['collection.anki2', 'media']);
  assert.equal(z.media.data.toString(), '{}');
  const db = new SQL.Database(z['collection.anki2'].data);
  const one = (sql) => db.exec(sql)[0].values;
  assert.equal(one('SELECT ver FROM col')[0][0], 11);
  const models = JSON.parse(one('SELECT models FROM col')[0][0]);
  const model = Object.values(models)[0];
  assert.deepEqual(model.flds.map((f) => f.name), FIELDS);
  assert.ok(model.tmpls[0].qfmt.includes('{{Word}}'));
  const decks = JSON.parse(one('SELECT decks FROM col')[0][0]);
  assert.ok(Object.values(decks).some((d) => d.name === 'Zìmù'));
  const notes = one('SELECT id, guid, mid, flds, sfld, csum, tags FROM notes ORDER BY id');
  assert.equal(notes.length, 2);
  assert.equal(notes[0][3].split('\x1f').length, FIELDS.length);
  assert.equal(notes[0][4], '电影');
  assert.equal(String(notes[0][2]), String(model.id));
  assert.match(notes[0][6], /zimu chinese/);
  const cards = one('SELECT nid, did, type, queue, due FROM cards ORDER BY id');
  assert.deepEqual(cards.map((c) => [c[0], c[2], c[3], c[4]]), [[notes[0][0], 0, 0, 1], [notes[1][0], 0, 0, 2]]);
  assert.ok(decks[String(cards[0][1])], 'cards are in the Zìmù deck');
  // Same word + sentence -> same guid next time (Anki updates instead of duplicating).
  const again = unzip(await buildApkg([items[0]], { SQL, now: 1800000000000 }));
  const db2 = new SQL.Database(again['collection.anki2'].data);
  assert.equal(db2.exec('SELECT guid FROM notes')[0].values[0][0], notes[0][1]);
  db.close();
  db2.close();
});
