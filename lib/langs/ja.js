// Japanese engine: kuromoji tokens grouped into learner-sized words (verb + its endings
// become one unit: 食べ|て|いる -> 食べている), looked up by dictionary form in JMdict.
// Furigana comes from kuromoji's readings; kanji tiles from KANJIDIC2.

const HAN = /\p{Script=Han}/u;
const MAX_ALT_LEN = 8;

export const kataToHira = (s) => String(s || '').replace(/[ァ-ヶ]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60));
const hasKanji = (s) => HAN.test(s);
const isSpaceOrPunct = (s) => /^[\s\p{P}\p{S}]+$/u.test(s);

export function parseJmdict(text) {
  const entries = [];
  const index = new Map();
  for (const line of text.split('\n')) {
    if (!line) continue;
    const [k, kana, common, ...senses] = line.split('\t');
    const e = {
      kanji: k ? k.split('|') : [],
      kana: kana.split('|'),
      common: common === '1',
      senses: senses.map((s) => {
        const i = s.indexOf('§');
        return { pos: s.slice(0, i), glosses: s.slice(i + 1) };
      }),
    };
    const id = entries.push(e) - 1;
    for (const f of new Set([...e.kanji, ...e.kana])) {
      const list = index.get(f);
      if (list) list.push(id); else index.set(f, [id]);
    }
  }
  return { entries, index };
}

export function parseKanji(text) {
  const map = new Map();
  for (const line of text.split('\n')) {
    if (!line) continue;
    const [ch, on, kun, meanings] = line.split('\t');
    map.set(ch, { on: on ? on.split(',') : [], kun: kun ? kun.split(',') : [], meanings: meanings || '' });
  }
  return map;
}

/** Does `tok` continue the word unit whose last token is `last`? */
function attaches(last, tok) {
  const p = tok.pos;
  const d1 = tok.pos_detail_1;
  const lp = last.pos;
  const verbish = lp === '動詞' || lp === '形容詞' || lp === '助動詞';
  if (p === '助動詞' && verbish) return true; // 食べ+た, 行き+ます, 高かっ+た
  if (p === '助動詞' && lp === '名詞' && last.pos_detail_1 === '形容動詞語幹') return true; // 静か+だ
  if (p === '助詞' && d1 === '接続助詞' && /^(て|で|ちゃ|じゃ|ば)$/.test(tok.surface_form) && verbish) return true; // 食べ+て
  const afterTe = lp === '助詞' && /^(て|で)$/.test(last.surface_form);
  if (p === '動詞' && (d1 === '非自立' || d1 === '接尾') && (verbish || afterTe)) return true; // 食べて+いる, 食べ+られる
  if (p === '形容詞' && d1 === '非自立' && (verbish || afterTe)) return true; // 食べ+たい? (たい is 助動詞), て+ほしい
  return false;
}

export function createJa({ jmdictText, kanjiText, tokenizer }) {
  const { entries, index } = parseJmdict(jmdictText);
  const kanji = parseKanji(kanjiText);
  const lookup = (form) => (index.get(form) || []).map((i) => entries[i]);
  const has = (form) => index.has(form);

  function segment(line) {
    const tokens = tokenizer.tokenize(line);
    const segs = [];
    let pos = 0;
    let unit = null;
    const flush = () => {
      if (!unit) return;
      const head = unit.tokens[0];
      const base = head.basic_form && head.basic_form !== '*' ? head.basic_form : head.surface_form;
      const reading = unit.tokens.map((t) => kataToHira(t.reading && t.reading !== '*' ? t.reading : t.surface_form)).join('');
      segs.push({
        text: unit.text,
        word: true,
        start: unit.start,
        base,
        headPos: head.pos,
        headReading: kataToHira(head.reading && head.reading !== '*' ? head.reading : head.surface_form),
        reading: hasKanji(unit.text) ? reading : '',
      });
      unit = null;
    };
    for (const tok of tokens) {
      const s = tok.surface_form;
      const len = Array.from(s).length;
      if (tok.pos === '記号' || isSpaceOrPunct(s)) {
        flush();
        segs.push({ text: s, word: false });
      } else if (unit && attaches(unit.tokens[unit.tokens.length - 1], tok)) {
        unit.tokens.push(tok);
        unit.text += s;
      } else {
        flush();
        unit = { text: s, start: pos, tokens: [tok] };
      }
      pos += len;
    }
    flush();
    // Merge adjacent non-word segments for tidier rendering.
    return segs.reduce((out, s) => {
      const prev = out[out.length - 1];
      if (!s.word && prev && !prev.word) prev.text += s.text; else out.push(s);
      return out;
    }, []);
  }

  function rankEntries(list, seg) {
    const want = seg.headReading || '';
    // Stem of the head's reading: 食べ -> たべ matches たべる.
    const stem = seg.headPos === '動詞' || seg.headPos === '形容詞' ? want.slice(0, Math.max(1, want.length - 1)) : want;
    const score = (e) => (e.kana.some((k) => (stem ? k.startsWith(stem) : false)) ? 4 : 0)
      + (e.kana.includes(want) ? 2 : 0) + (e.common ? 1 : 0);
    return list.map((e, i) => [score(e), i, e]).sort((a, b) => b[0] - a[0] || a[1] - b[1]).map((x) => x[2]);
  }

  function pickKana(e, seg) {
    const want = seg.headReading || '';
    const stem = want.slice(0, Math.max(1, want.length - 1));
    return e.kana.find((k) => k === want) || e.kana.find((k) => stem && k.startsWith(stem)) || e.kana[0];
  }

  function tile(ch) {
    const k = kanji.get(ch);
    if (!k) return { text: ch, reading: '', def: '' };
    const kun = k.kun[0] ? k.kun[0].replace(/^-|-$/g, '').replace(/\.(.+)$/, '($1)') : '';
    const reading = [k.on[0], kun].filter(Boolean).join(' · ');
    return { text: ch, reading, def: k.meanings.split('; ').slice(0, 3).join('; ') };
  }

  function card(line, seg) {
    const forms = [...new Set([seg.base, seg.text].filter(Boolean))];
    let headword = seg.text;
    let list = [];
    for (const f of forms) {
      list = lookup(f);
      if (list.length) { headword = f; break; }
    }
    list = rankEntries(list, seg).slice(0, 3);

    const blocks = list.map((e) => {
      const defs = e.senses.map((s) => s.glosses).slice(0, 6);
      const types = [...new Set(e.senses.map((s) => s.pos).filter(Boolean))].slice(0, 3);
      return {
        reading: pickKana(e, seg),
        defs,
        extras: types.length ? [{ label: 'Type:', value: types.join(', ') }] : [],
      };
    });

    const tiles = [...new Set(Array.from(headword).filter(hasKanji))].map(tile);

    // Other dictionary words starting at the same position (covers splitting mistakes).
    const chars = Array.from(line);
    const alternatives = [];
    for (let len = 1; len <= MAX_ALT_LEN && seg.start + len <= chars.length; len++) {
      const w = chars.slice(seg.start, seg.start + len).join('');
      if (isSpaceOrPunct(chars[seg.start + len - 1])) break;
      if (w === headword || w === seg.text || !has(w)) continue;
      const e = lookup(w)[0];
      alternatives.push({ seg: { text: w, word: true, start: seg.start, base: w }, text: w, reading: e.kana[0], def: e.senses[0]?.glosses.split('; ')[0] || '' });
      if (alternatives.length >= 5) break;
    }

    return {
      headword,
      reading: blocks[0] ? blocks[0].reading : '',
      found: blocks.length > 0,
      notes: headword !== seg.text ? [{ label: 'Seen as:', value: seg.text }] : [],
      blocks,
      tiles,
      alternatives,
    };
  }

  return { id: 'ja', segment, card };
}
