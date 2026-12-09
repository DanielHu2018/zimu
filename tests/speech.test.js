import test from 'node:test';
import assert from 'node:assert/strict';
import { pickVoice } from '../extension/lib/speech.js';
import { langById } from '../extension/lib/langs/registry.js';

const voices = [
  { name: 'Microsoft Huihui', lang: 'zh-CN' },
  { name: 'Google 普通话（中国大陆）', lang: 'zh-CN' },
  { name: 'Google 粤語（香港）', lang: 'zh-HK' },
  { name: 'Microsoft Haruka', lang: 'ja_JP' },
  { name: 'Google português do Brasil', lang: 'pt-BR' },
  { name: 'Google US English', lang: 'en-US' },
];

test('prefers a Google voice for the language', () => {
  assert.equal(pickVoice(voices, langById('zh').tts).name, 'Google 普通话（中国大陆）');
});

test('Cantonese and Mandarin get different voices', () => {
  assert.equal(pickVoice(voices, langById('yue').tts).name, 'Google 粤語（香港）');
  assert.equal(pickVoice(voices.filter((v) => v.lang !== 'zh-CN'), langById('zh').tts), null);
});

test('underscored language tags match', () => {
  assert.equal(pickVoice(voices, langById('ja').tts).name, 'Microsoft Haruka');
});

test('no voice for the language gives null', () => {
  assert.equal(pickVoice(voices, langById('ko').tts), null);
  assert.equal(pickVoice([], ['es']), null);
});

test('every language has voice prefixes', () => {
  for (const id of ['zh', 'yue', 'ja', 'ko', 'es', 'fr', 'it', 'pt', 'de']) assert.ok(langById(id).tts.length, id);
});
