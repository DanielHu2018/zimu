import test from 'node:test';
import assert from 'node:assert/strict';
import { categorize, guessFromDefs } from '../extension/lib/langs/category.js';

test('categorize maps dictionary part-of-speech labels', () => {
  assert.equal(categorize('godan verb'), 'Verbs');
  assert.equal(categorize('i-adjective'), 'Adjectives');
  assert.equal(categorize('na-adjective'), 'Adjectives');
  assert.equal(categorize('noun'), 'Nouns');
  assert.equal(categorize('proper noun'), 'Proper nouns');
  assert.equal(categorize('adverb'), 'Adverbs');
  assert.equal(categorize('particle'), 'Particles');
  assert.equal(categorize('counter'), 'Measure words');
  assert.equal(categorize('pronoun'), 'Pronouns');
  assert.equal(categorize('expression'), 'Expressions');
  assert.equal(categorize('interjection'), 'Particles');
  assert.equal(categorize(''), 'Other');
});

test('guessFromDefs for CC-CEDICT definitions', () => {
  assert.equal(guessFromDefs(['to eat', 'to consume']), 'Verbs');
  assert.equal(guessFromDefs(['movie', 'film'], { measureWords: true }), 'Nouns');
  assert.equal(guessFromDefs(['classifier for books']), 'Measure words');
  assert.equal(guessFromDefs(['(particle suggesting something)', '…right?']), 'Particles');
  assert.equal(guessFromDefs(['beautiful']), 'Adjectives');
  assert.equal(guessFromDefs(['surname Wang']), 'Proper nouns');
  assert.equal(guessFromDefs(['we', 'us', 'ourselves', 'our']), 'Pronouns');
  assert.equal(guessFromDefs(['together', 'in the same place']), 'Adverbs');
  assert.equal(guessFromDefs([]), 'Other');
});
