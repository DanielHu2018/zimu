import test from 'node:test';
import assert from 'node:assert/strict';
import {
  parseVTT, parseTTML, parseSubtitles, cueIndexAt, overlappingText, decodeEntities, formatTime, parseTtmlTime,
} from '../extension/lib/subtitles.js';

const VTT = `WEBVTT

NOTE this is a comment
spanning two lines

1
00:00:01.000 --> 00:00:03.500 position:50% line:85% align:center
<c.bg_transparent>&lrm;我们明天一起去看电影吧</c.bg_transparent>

2
00:04.000 --> 00:06.000
<c.bg_transparent>好啊&nbsp;&#25105;请客</c.bg_transparent>
<i>第二行</i>

3
00:00:07.000 --> 00:00:08.000
A &amp; B &lt;tag&gt; &#x4F60;‏
`;

test('parseVTT: header, NOTE, ids, settings, tags, entities', () => {
  const cues = parseVTT(VTT);
  assert.equal(cues.length, 3);
  assert.deepEqual(cues[0], { start: 1, end: 3.5, text: '我们明天一起去看电影吧' });
  assert.equal(cues[1].start, 4);
  assert.equal(cues[1].text, '好啊 我请客\n第二行');
  assert.equal(cues[2].text, 'A & B <tag> 你');
});

test('parseVTT: CRLF and hour-less times', () => {
  const cues = parseVTT('WEBVTT\r\n\r\n01:02.500 --> 01:04.000\r\n你好\r\n');
  assert.deepEqual(cues, [{ start: 62.5, end: 64, text: '你好' }]);
});

test('parseVTT: merges identical timings and sorts', () => {
  const cues = parseVTT(`WEBVTT

00:00:05.000 --> 00:00:06.000
second

00:00:01.000 --> 00:00:02.000
top

00:00:01.000 --> 00:00:02.000
bottom
`);
  assert.equal(cues.length, 2);
  assert.equal(cues[0].text, 'top\nbottom');
  assert.equal(cues[1].text, 'second');
});

const TTML = `<?xml version="1.0" encoding="UTF-8"?>
<tt xmlns="http://www.w3.org/ns/ttml" xmlns:ttp="http://www.w3.org/ns/ttml#parameter" ttp:tickRate="10000000">
<body><div>
<p begin="10000000t" end="25000000t" region="r1"><span style="s1">你今天怎么</span><br/>这么开心？</p>
<p begin="00:00:04.000" end="00:00:05.500">因为我终于找到工作了！</p>
<p begin="6s" end="7500ms">好啊 &amp; 嗯</p>
<p begin="30000000t" end="35000000t">同一时间</p>
<p begin="30000000t" end="35000000t">第二个</p>
</div></body></tt>`;

test('parseTTML: ticks, clock, s/ms, br, merging', () => {
  const cues = parseTTML(TTML);
  assert.equal(cues.length, 4);
  assert.deepEqual(cues[0], { start: 1, end: 2.5, text: '你今天怎么\n这么开心？' });
  assert.deepEqual(cues[1], { start: 3, end: 3.5, text: '同一时间\n第二个' });
  assert.deepEqual(cues[2], { start: 4, end: 5.5, text: '因为我终于找到工作了！' });
  assert.deepEqual(cues[3], { start: 6, end: 7.5, text: '好啊 & 嗯' });
});

test('parseTTML: default tick rate and namespaced tags', () => {
  const xml = '<tt:tt xmlns:tt="x"><tt:body><tt:p begin="20000000t" end="30000000t">你好<tt:br/>世界</tt:p></tt:body></tt:tt>';
  assert.deepEqual(parseTTML(xml), [{ start: 2, end: 3, text: '你好\n世界' }]);
});

test('parseTtmlTime units', () => {
  assert.equal(parseTtmlTime('123t', 100), 1.23);
  assert.equal(parseTtmlTime('2m'), 120);
  assert.equal(parseTtmlTime('01:00:00.5'), 3600.5);
});

test('parseSubtitles detects format', () => {
  assert.equal(parseSubtitles(VTT).length, 3);
  assert.equal(parseSubtitles(TTML).length, 4);
  assert.deepEqual(parseSubtitles('garbage'), []);
});

test('cueIndexAt: binary search, keeps the last line during gaps', () => {
  const cues = [{ start: 1, end: 2 }, { start: 4, end: 5 }, { start: 8, end: 9 }];
  assert.equal(cueIndexAt(cues, 0.5), -1);
  assert.equal(cueIndexAt(cues, 1), 0);
  assert.equal(cueIndexAt(cues, 3), 0); // gap: still the previous line
  assert.equal(cueIndexAt(cues, 4.2), 1);
  assert.equal(cueIndexAt(cues, 100), 2);
  assert.equal(cueIndexAt([], 3), -1);
});

test('overlappingText joins overlapping English cues', () => {
  const en = [
    { start: 0, end: 1, text: 'before' },
    { start: 1, end: 2.2, text: 'Let’s go' },
    { start: 2.2, end: 3, text: 'see a movie.' },
    { start: 3, end: 4, text: 'after' },
  ];
  assert.equal(overlappingText(en, 1, 3), 'Let’s go see a movie.');
});

test('decodeEntities and formatTime', () => {
  assert.equal(decodeEntities('&amp;&#20320;&#x597D;&unknown;'), '&你好&unknown;');
  assert.equal(formatTime(729), '12:09');
  assert.equal(formatTime(3725), '1:02:05');
  assert.equal(formatTime(5), '0:05');
});
