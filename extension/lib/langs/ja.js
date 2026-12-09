// Japanese engine: kuromoji tokens grouped into learner-sized words (verb + its endings
// become one unit: 食べ|て|いる -> 食べている), looked up by dictionary form in JMdict.
// Readings are shown in romaji (Hepburn), built from kuromoji's pronunciation so particles
// read as spoken (は -> wa) and long vowels get macrons (トーキョー -> tōkyō); kanji tiles from KANJIDIC2.

import { categorize } from './category.js';

const HAN = /\p{Script=Han}/u;
const MAX_ALT_LEN = 8;

export const kataToHira = (s) => String(s || '').replace(/[ァ-ヶ]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60));
const hasKanji = (s) => HAN.test(s);

// ---------- Kana -> romaji (Hepburn) ----------
const KANA = {
  あ: 'a', い: 'i', う: 'u', え: 'e', お: 'o', か: 'ka', き: 'ki', く: 'ku', け: 'ke', こ: 'ko',
  が: 'ga', ぎ: 'gi', ぐ: 'gu', げ: 'ge', ご: 'go', さ: 'sa', し: 'shi', す: 'su', せ: 'se', そ: 'so',
  ざ: 'za', じ: 'ji', ず: 'zu', ぜ: 'ze', ぞ: 'zo', た: 'ta', ち: 'chi', つ: 'tsu', て: 'te', と: 'to',
  だ: 'da', ぢ: 'ji', づ: 'zu', で: 'de', ど: 'do', な: 'na', に: 'ni', ぬ: 'nu', ね: 'ne', の: 'no',
  は: 'ha', ひ: 'hi', ふ: 'fu', へ: 'he', ほ: 'ho', ば: 'ba', び: 'bi', ぶ: 'bu', べ: 'be', ぼ: 'bo',
  ぱ: 'pa', ぴ: 'pi', ぷ: 'pu', ぺ: 'pe', ぽ: 'po', ま: 'ma', み: 'mi', む: 'mu', め: 'me', も: 'mo',
  や: 'ya', ゆ: 'yu', よ: 'yo', ら: 'ra', り: 'ri', る: 'ru', れ: 're', ろ: 'ro', わ: 'wa', ゐ: 'i', ゑ: 'e', を: 'o',
  ゔ: 'vu', ぁ: 'a', ぃ: 'i', ぅ: 'u', ぇ: 'e', ぉ: 'o', ゃ: 'ya', ゅ: 'yu', ょ: 'yo', ゎ: 'wa',
};
const SMALL_Y = { ゃ: 'a', ゅ: 'u', ょ: 'o' };
const SMALL_V = { ぁ: 'a', ぃ: 'i', ぅ: 'u', ぇ: 'e', ぉ: 'o' };
// Consonant used before a small vowel (ファ fa, ティ ti, ウィ wi, シェ she, ヴァ va...).
const V_STEM = { ふ: 'f', ゔ: 'v', う: 'w', て: 't', で: 'd', し: 'sh', ち: 'ch', じ: 'j', と: 't', ど: 'd', く: 'kw', ぐ: 'gw', つ: 'ts' };
const MACRON = { a: 'ā', i: 'ī', u: 'ū', e: 'ē', o: 'ō' };

/** Hepburn romaji for hiragana/katakana. Other characters pass through. */
export function toRomaji(kana) {
  const s = Array.from(kataToHira(kana));
  let out = '';
  let geminate = false;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    const next = s[i + 1];
    if (ch === 'っ') { geminate = true; continue; }
    if (ch === 'ー') {
      const last = out.at(-1);
      if (MACRON[last]) out = out.slice(0, -1) + MACRON[last];
      continue;
    }
    let r;
    if (ch === 'ん') {
      r = next && /^[aiueoy]/.test(KANA[next] || '') ? "n'" : 'n';
    } else if (next && SMALL_Y[next] && KANA[ch] && KANA[ch].endsWith('i') && KANA[ch].length > 1) {
      const stem = KANA[ch].slice(0, -1);
      r = (/^(sh|ch|j)$/.test(stem) ? stem : `${stem}y`) + SMALL_Y[next];
      i++;
    } else if (next && SMALL_V[next] && V_STEM[ch]) {
      r = V_STEM[ch] + SMALL_V[next];
      i++;
    } else {
      r = KANA[ch] ?? ch;
    }
    if (geminate) {
      if (/^[a-z]/.test(r) && !/^[aiueon]/.test(r)) r = (r.startsWith('ch') ? 't' : r[0]) + r;
      geminate = false;
    }
    out += r;
  }
  return out;
}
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
      const spoken = unit.tokens.map((t) => {
        // Volitional う (行こ+う, でしょ+う) lengthens the vowel before it: ikō, deshō.
        if (t.pos === '助動詞' && t.surface_form === 'う') return 'ー';
        if (t.pronunciation && t.pronunciation !== '*') return t.pronunciation;
        if (t.reading && t.reading !== '*') return t.reading;
        return t.surface_form;
      }).join('');
      const isJapanese = /[\u3040-\u30ff\p{Script=Han}]/u.test(unit.text);
      segs.push({
        text: unit.text,
        word: true,
        start: unit.start,
        base,
        headPos: head.pos,
        headReading: kataToHira(head.reading && head.reading !== '*' ? head.reading : head.surface_form),
        reading: isJapanese ? toRomaji(spoken) : '',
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
    const kunRaw = k.kun[0] ? k.kun[0].replace(/^-|-$/g, '') : '';
    const [stem, okuri] = kunRaw.split('.');
    const kun = kunRaw ? toRomaji(stem) + (okuri ? `(${toRomaji(okuri)})` : '') : '';
    const reading = [k.on[0] ? toRomaji(k.on[0]) : '', kun].filter(Boolean).join(' · ');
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
      const kana = pickKana(e, seg);
      return {
        reading: toRomaji(kana),
        defs,
        extras: [
          { label: 'Kana:', value: kana },
          ...(types.length ? [{ label: 'Type:', value: types.join(', ') }] : []),
        ],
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
      alternatives.push({ seg: { text: w, word: true, start: seg.start, base: w }, text: w, reading: toRomaji(e.kana[0]), def: e.senses[0]?.glosses.split('; ')[0] || '' });
      if (alternatives.length >= 5) break;
    }

    return {
      category: categorize(blocks[0]?.extras.find((x) => x.label === 'Type:')?.value),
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
