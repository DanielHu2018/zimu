import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { romanize, createKo } from '../extension/lib/langs/ko.js';

test('Revised Romanization with sound changes', () => {
  assert.equal(romanize('사람'), 'saram');
  assert.equal(romanize('한국어'), 'hangugeo'); // liaison
  assert.equal(romanize('먹어요'), 'meogeoyo');
  assert.equal(romanize('합니다'), 'hamnida'); // nasalization
  assert.equal(romanize('감사합니다'), 'gamsahamnida');
  assert.equal(romanize('신라'), 'silla'); // ㄴ+ㄹ
  assert.equal(romanize('종로'), 'jongno');
  assert.equal(romanize('좋아요'), 'joayo'); // ㅎ drops
  assert.equal(romanize('읽어'), 'ilgeo'); // compound final splits
  assert.equal(romanize('안녕하세요'), 'annyeonghaseyo');
  assert.equal(romanize('같이'), 'gachi'); // palatalization
  assert.equal(romanize('굳이'), 'guji');
});

const dir = fileURLToPath(new URL('../build/packs/ko/', import.meta.url));
const built = existsSync(dir + 'ko.txt');
const engine = built ? createKo({ koText: readFileSync(dir + 'ko.txt', 'utf8'), formsText: readFileSync(dir + 'forms.txt', 'utf8') }) : null;
const lemma = (w) => engine.lemmas(w)[0]?.lemma;

test('lemmas from conjugation tables, particles and stem rules', { skip: !built }, () => {
  assert.equal(lemma('먹었어요'), '먹다');
  assert.equal(lemma('했어요'), '하다');
  assert.equal(lemma('사람이'), '사람');
  assert.equal(lemma('학교에서'), '학교');
  assert.equal(lemma('친구를'), '친구');
  assert.equal(lemma('봐요'), '보다');
  assert.equal(lemma('공부해요'), '공부하다');
});

test('segment and card', { skip: !built }, () => {
  const line = '저는 밥을 먹었어요.';
  const segs = engine.segment(line);
  assert.deepEqual(segs.filter((s) => s.word).map((s) => s.text), ['저는', '밥을', '먹었어요']);
  assert.equal(segs.find((s) => s.text === '밥을').reading, 'babeul');
  const c = engine.card(line, segs.find((s) => s.text === '먹었어요'));
  assert.equal(c.headword, '먹다');
  assert.equal(c.reading, 'meokda');
  assert.ok(c.blocks[0].defs.some((d) => /eat/.test(d)));
  assert.deepEqual(c.notes, [{ label: 'Seen as:', value: '먹었어요' }]);
});
