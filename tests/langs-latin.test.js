// Needs built packs (node scripts/build-packs.mjs es fr de); skipped otherwise.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createLatin } from '../extension/lib/langs/latin.js';

function load(id) {
  const dir = fileURLToPath(new URL(`../build/packs/${id}/`, import.meta.url));
  if (!existsSync(dir + 'dict.txt')) return null;
  return createLatin({ id, dictText: readFileSync(dir + 'dict.txt', 'utf8'), formsText: readFileSync(dir + 'forms.txt', 'utf8') });
}
const es = load('es');
const fr = load('fr');
const de = load('de');
const words = (segs) => segs.filter((s) => s.word).map((s) => s.text);

test('Spanish: inflected forms point to the lemma, with alternatives', { skip: !es }, () => {
  const line = '¿Fuimos a la casa ayer?';
  const segs = es.segment(line);
  assert.deepEqual(words(segs), ['Fuimos', 'a', 'la', 'casa', 'ayer']);
  const c = es.card(line, segs[1]);
  assert.equal(c.headword, 'ir');
  assert.match(c.notes[0].value, /Fuimos \(first-person plural preterite/);
  assert.ok(c.blocks[0].defs[0].includes('to go'));
  assert.ok(c.alternatives.some((a) => a.text === 'ser'));
  const ser = es.card(line, c.alternatives.find((a) => a.text === 'ser').seg);
  assert.equal(ser.headword, 'ser');
});

test('Spanish: a lemma shows its own entry and the forms headline', { skip: !es }, () => {
  const line = 'la casa';
  const c = es.card(line, es.segment(line).find((s) => s.text === 'casa'));
  assert.equal(c.headword, 'casa');
  assert.ok(c.blocks.some((b) => b.extras.some((x) => x.label === 'Forms:' && /casa f/.test(x.value))));
});

test('French elision splits unknown contractions, offsets stay right', { skip: !fr }, () => {
  const segs = fr.segment("C'est l'homme qu'il aime.");
  // Contractions Wiktionary lists as words (c'est, qu'il) stay whole; others split.
  assert.deepEqual(words(segs), ["C'est", "l'", 'homme', "qu'il", 'aime']);
  const homme = segs.find((s) => s.text === 'homme');
  assert.equal(homme.start, Array.from("C'est l'").length);
  const c = fr.card("C'est l'homme qu'il aime.", segs.find((s) => s.text === 'aime'));
  assert.equal(c.headword, 'aimer');
});

test('German: capitalised nouns and sentence-initial words', { skip: !de }, () => {
  const line = 'Das Haus ist groß.';
  const segs = de.segment(line);
  assert.equal(de.card(line, segs.find((s) => s.text === 'Haus')).headword, 'Haus');
  assert.ok(de.card(line, segs.find((s) => s.text === 'Das')).found);
  assert.equal(de.card(line, segs.find((s) => s.text === 'ist')).headword, 'sein');
});
