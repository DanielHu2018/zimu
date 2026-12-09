import test from 'node:test';
import assert from 'node:assert/strict';
import { parseCsv, savedFromCsv } from '../extension/lib/csv.js';

test('parseCsv handles quotes, escaped quotes, commas, CRLF and BOM', () => {
  const rows = parseCsv('﻿"a","b, c","say ""hi"""\r\n"1",2,"line\nbreak"\r\n');
  assert.deepEqual(rows, [['a', 'b, c', 'say "hi"'], ['1', '2', 'line\nbreak']]);
});

test('savedFromCsv reads what Export for Anki writes', () => {
  const csv = '﻿"Word","Reading","Meaning","Sentence","English","Where","Language","Type"\r\n'
    + '"行く","iku","to go; to move (towards)","明日一緒に映画を見に行こうよ","Let’s go","E2 · 4:10","Japanese","Verbs"\r\n'
    + '"电影","diàn yǐng","movie; film","我们明天一起去看电影吧","Let’s go see a movie","S1 E4 · 12:09","Chinese","Nouns"\r\n';
  const items = savedFromCsv(csv, { langIdForName: (n) => ({ japanese: 'ja', chinese: 'zh' })[n.toLowerCase()], categories: ['Verbs', 'Nouns'], now: 1000 });
  assert.equal(items.length, 2);
  assert.deepEqual(items[0], {
    word: '行く', pinyin: 'iku', defs: ['to go', 'to move (towards)'], sentence: '明日一緒に映画を見に行こうよ',
    english: 'Let’s go', where: 'E2 · 4:10', lang: 'ja', category: 'Verbs', movieId: '', savedAt: 1000,
  });
  assert.equal(items[1].lang, 'zh');
  assert.ok(items[0].savedAt > items[1].savedAt); // newest first preserved
});

test('savedFromCsv accepts the older Pinyin header and rejects files without words', () => {
  const items = savedFromCsv('Word,Pinyin,Meaning\n你好,nǐ hǎo,hello\n');
  assert.equal(items[0].pinyin, 'nǐ hǎo');
  assert.equal(items[0].lang, 'zh');
  assert.throws(() => savedFromCsv('Foo,Bar\n1,2\n'), /Word/);
});
