import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { parseLevels, parseFreq, freqTag, createLevelLookup } from '../extension/lib/levels.js';

test('parseLevels keeps the first label per word and skips junk lines', () => {
  const m = parseLevels('爱\tHSK 1\n爱\tHSK 3\n\nbad line\n会う\tN5\n');
  assert.equal(m.get('爱'), 'HSK 1');
  assert.equal(m.get('会う'), 'N5');
  assert.equal(m.size, 2);
});

test('parseFreq ranks by line, case-insensitive', () => {
  const m = parseFreq('de\nQue\n\nno\nde\n');
  assert.equal(m.get('de'), 1);
  assert.equal(m.get('que'), 2);
  assert.equal(m.get('no'), 3);
});

test('frequency bands', () => {
  assert.equal(freqTag(1).label, 'Very common');
  assert.equal(freqTag(1000).label, 'Very common');
  assert.equal(freqTag(1001).label, 'Common');
  assert.equal(freqTag(19999).label, 'Less common');
  assert.equal(freqTag(40000).label, 'Rare');
  assert.match(freqTag(1234).title, /#1,234/);
});

test('lookup prefers an exam level, tries forms in order, falls back to frequency', () => {
  const lookup = createLevelLookup({ levels: parseLevels('会う\tN5\n'), freq: parseFreq('casa\ncasas\n'), title: (l) => `JLPT ${l}` });
  assert.deepEqual(lookup(['会う', 'あう']), { label: 'N5', title: 'JLPT N5' });
  assert.equal(lookup([null, 'Casas']).label, 'Very common');
  assert.equal(lookup(['casa', 'casas']).title, '#1 most common word in subtitles');
  assert.equal(lookup(['nada']), null);
});

const hsk = new URL('../extension/data/hsk.txt', import.meta.url);
test('bundled HSK list covers common words, simplified and traditional', { skip: !existsSync(hsk) }, () => {
  const m = parseLevels(readFileSync(hsk, 'utf8'));
  assert.equal(m.get('爱'), 'HSK 1');
  assert.equal(m.get('愛'), 'HSK 1');
  assert.ok(m.get('电影'), 'has 电影');
  assert.ok(m.size > 10000, String(m.size));
});
