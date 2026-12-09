// Mandarin and Cantonese engines. Both use the CEDICT-format dictionary core in
// ../dictionary.js; they differ in reading format (pinyin with tone marks vs Jyutping)
// and in where line readings come from.
import { Dictionary, segment, lookupCard, formatMeasureWords } from '../dictionary.js';
import { toMarks } from '../pinyin.js';
import { guessFromDefs } from './category.js';

function chineseEngine(id, dict, fmt, lineReadings, { traditional = false } = {}) {
  return {
    id,
    dict,
    segment(line) {
      const segs = segment(line, dict);
      const per = lineReadings ? lineReadings(line) : null;
      for (const s of segs) {
        if (!s.word) continue;
        if (per) {
          const n = Array.from(s.text).length;
          s.reading = per.slice(s.start, s.start + n).filter(Boolean).join(' ');
        } else {
          const e = dict.lookup(s.text)[0];
          s.reading = e ? fmt(e.pinyin) : '';
        }
      }
      return segs;
    },
    card(line, seg) {
      const info = lookupCard(dict, line, seg.start, seg.text, { fmt });
      const blocks = info.readings.map((r) => ({
        reading: r.pinyin,
        defs: r.defs,
        extras: r.measureWords.length
          ? [{ label: 'Measure words:', value: formatMeasureWords(traditional ? r.measureWords.map((m) => ({ ...m, hz: m.trad })) : r.measureWords) }]
          : [],
      }));
      // Put the reading the line actually uses (in-context reading) first.
      if (seg.reading) {
        const i = blocks.findIndex((b) => b.reading.toLowerCase() === seg.reading.toLowerCase());
        if (i > 0) blocks.unshift(...blocks.splice(i, 1));
      }
      return {
        category: guessFromDefs(blocks[0]?.defs, { measureWords: !!blocks[0]?.extras.length }),
        headword: seg.text,
        reading: blocks[0] ? blocks[0].reading : '',
        found: info.found,
        notes: [],
        blocks,
        tiles: info.chars.map((c) => ({ text: c.hz, reading: c.py, def: c.def })),
        alternatives: info.alternatives.map((a) => ({
          seg: { text: a.word, word: true, start: a.start },
          text: a.word,
          reading: a.py,
          def: a.def,
        })),
      };
    },
  };
}

/** Mandarin: data/cedict.txt, pinyin with tone marks. */
export function createZh(cedictText) {
  return chineseEngine('zh', new Dictionary(cedictText), toMarks, null);
}

const jyut = (s) => String(s || '').trim().replace(/\s+/g, ' ');

/**
 * Cantonese: yue.txt (CEDICT format with Jyutping in the reading column, built from
 * CC-Canto + CC-CEDICT Cantonese readings). Line readings come from to-jyutping, which
 * picks readings in context (行 in 銀行 = hong4).
 */
export function createYue(yueText, toJyutping) {
  const lineReadings = toJyutping
    ? (line) => {
      const out = [];
      for (const [ch, r] of toJyutping.getJyutpingList(line)) {
        for (let i = 0; i < Array.from(ch).length; i++) out.push(i === 0 ? r : null);
      }
      return out;
    }
    : null;
  return chineseEngine('yue', new Dictionary(yueText), jyut, lineReadings, { traditional: true });
}
