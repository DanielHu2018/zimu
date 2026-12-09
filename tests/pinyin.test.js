import test from 'node:test';
import assert from 'node:assert/strict';
import { toMarks, syllableToMarks } from '../extension/lib/pinyin.js';

test('basic conversion', () => {
  assert.equal(toMarks('dian4 ying3'), 'diàn yǐng');
  assert.equal(toMarks('wo3 men5'), 'wǒ men');
  assert.equal(toMarks('ming2 tian1'), 'míng tiān');
});

test('placement rules: a/e first, o in ou, else last vowel', () => {
  assert.equal(syllableToMarks('hao3'), 'hǎo');
  assert.equal(syllableToMarks('xue2'), 'xué');
  assert.equal(syllableToMarks('dou1'), 'dōu');
  assert.equal(syllableToMarks('liu2'), 'liú');
  assert.equal(syllableToMarks('gui4'), 'guì');
  assert.equal(syllableToMarks('xiong2'), 'xióng');
});

test('ü handling and tone 5', () => {
  assert.equal(syllableToMarks('lü4'), 'lǜ');
  assert.equal(syllableToMarks('nu:3'), 'nǚ');
  assert.equal(syllableToMarks('lv4'), 'lǜ');
  assert.equal(syllableToMarks('r5'), 'r');
  assert.equal(syllableToMarks('ma5'), 'ma');
});

test('capitals and passthrough', () => {
  assert.equal(syllableToMarks('Bei3'), 'Běi');
  assert.equal(syllableToMarks('An1'), 'Ān');
  assert.equal(toMarks('san1 C'), 'sān C');
  assert.equal(toMarks(''), '');
});
