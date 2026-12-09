// Loads a language engine on demand: Chinese from the bundled dictionary, every other
// language from its downloadable pack.
import { createZh, createYue } from '../lib/langs/zh.js';
import { createJa } from '../lib/langs/ja.js';
import { createKo } from '../lib/langs/ko.js';
import { createLatin } from '../lib/langs/latin.js';
import { LATIN_IDS } from '../lib/langs/registry.js';
import { textOf } from '../lib/pack.js';
import { parseLevels, parseFreq, createLevelLookup } from '../lib/levels.js';
import { registerPackFonts } from './packs.js';

function loadScript(src) {
  return new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = src;
    s.onload = resolve;
    s.onerror = () => reject(new Error(`could not load ${src}`));
    document.head.append(s);
  });
}

async function buildJa(files) {
  if (!self.kuromoji) await loadScript(new URL('../vendor/kuromoji.js', import.meta.url).href);
  self.__zimuKuromojiFile = (name) => {
    const f = files.get(`kuromoji/${name}`);
    if (!f) throw new Error(`missing tokenizer file ${name}`);
    return f.slice().buffer;
  };
  const tokenizer = await new Promise((resolve, reject) => {
    self.kuromoji.builder({ dicPath: 'kuromoji/' }).build((err, t) => (err ? reject(err) : resolve(t)));
  });
  return createJa({ jmdictText: textOf(files, 'jmdict.txt'), kanjiText: textOf(files, 'kanji.txt'), tokenizer });
}

/**
 * @param {{ dictUrl: string, packs: { load: Function } }} deps
 */
export function createEngineLoader({ dictUrl, packs }) {
  const engines = new Map();

  async function build(id, onProgress) {
    if (id === 'zh') {
      const r = await fetch(dictUrl);
      const engine = createZh(await r.text());
      engine.levelOf = await hskLookup();
      return engine;
    }
    const { files } = await packs.load(id, onProgress);
    const engine = await buildFromPack(id, files);
    engine.levelOf = packLevelLookup(files, id);
    return engine;
  }

  async function buildFromPack(id, files) {
    registerPackFonts(files);
    if (id === 'yue') {
      const J = await import('../vendor/to-jyutping.mjs');
      return createYue(textOf(files, 'yue.txt'), J.default);
    }
    if (id === 'ja') return buildJa(files);
    if (id === 'ko') return createKo({ koText: textOf(files, 'ko.txt'), formsText: textOf(files, 'forms.txt') });
    if (LATIN_IDS.includes(id)) return createLatin({ id, dictText: textOf(files, 'dict.txt'), formsText: textOf(files, 'forms.txt') });
    throw new Error(`no engine for ${id}`);
  }

  // Difficulty tags (lib/levels.js): HSK bundled for Chinese; JLPT or subtitle frequency
  // from the pack for other languages (packs built before this have neither: no tag).
  async function hskLookup() {
    try {
      const r = await fetch(new URL('../data/hsk.txt', import.meta.url));
      if (!r.ok) return null;
      return createLevelLookup({ levels: parseLevels(await r.text()), title: (l) => `${l}: HSK 3.0 vocabulary level` });
    } catch (_) {
      return null;
    }
  }
  function packLevelLookup(files, id) {
    if (files.has('levels.txt')) {
      return createLevelLookup({ levels: parseLevels(textOf(files, 'levels.txt')), label: (l) => `JLPT ${l}`, title: (l) => `JLPT ${l} vocabulary` });
    }
    if (files.has('freq.txt')) {
      // Cantonese ranks come from transcribed everyday speech (HKCanCor), others from subtitles.
      return createLevelLookup({ freq: parseFreq(textOf(files, 'freq.txt')), freqWhere: id === 'yue' ? 'in spoken Cantonese' : 'in subtitles' });
    }
    return null;
  }

  /** Promise of the engine for a language id (cached; a failed load can be retried). */
  function load(id, onProgress) {
    if (!engines.has(id)) {
      const p = build(id, onProgress);
      engines.set(id, p);
      p.catch(() => engines.delete(id));
    }
    return engines.get(id);
  }

  return { load };
}
