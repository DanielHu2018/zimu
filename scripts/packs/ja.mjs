// Japanese pack: JMdict (words), KANJIDIC2 (kanji tiles), kuromoji's IPADIC files
// (tokenizer), Noto Serif JP. Sources: jmdict-simplified releases (CC BY-SA 4.0, EDRDG).
//   jmdict.txt: kanji forms (|) \t kana forms (|) \t common (1/0) \t sense \t sense ...
//               sense = "<part of speech>§gloss; gloss"
//   kanji.txt:  kanji \t on'yomi (,) \t kun'yomi (,) \t meanings (; )
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { cached, readTarGz, clean, ROOT } from '../lib/sources.mjs';
import { fontPackFiles } from '../lib/fonts.mjs';
import { jlptFile } from '../lib/levels.mjs';

const RELEASE_API = 'https://api.github.com/repos/scriptin/jmdict-simplified/releases/latest';

async function releaseAsset(re) {
  const res = await fetch(RELEASE_API, { headers: { accept: 'application/vnd.github+json' } });
  if (!res.ok) throw new Error(`jmdict-simplified release lookup: HTTP ${res.status}`);
  const asset = (await res.json()).assets.find((a) => re.test(a.name));
  if (!asset) throw new Error(`no asset matching ${re}`);
  return asset.browser_download_url;
}

// Short part-of-speech labels for the card. Unlisted codes fall back to JMdict's description.
const POS = [
  [/^n$|^n-adv$|^n-t$|^n-suf$|^n-pref$/, 'noun'], [/^pn$/, 'pronoun'], [/^v1/, 'ichidan verb'], [/^v5/, 'godan verb'],
  [/^vs/, 'suru verb'], [/^vk$/, 'kuru verb'], [/^vz$/, 'zuru verb'], [/^adj-i$|^adj-ix$/, 'i-adjective'],
  [/^adj-na$/, 'na-adjective'], [/^adj-no$/, 'no-adjective'], [/^adj-pn$/, 'pre-noun adjectival'], [/^adv/, 'adverb'],
  [/^prt$/, 'particle'], [/^conj$/, 'conjunction'], [/^int$/, 'interjection'], [/^exp$/, 'expression'],
  [/^aux/, 'auxiliary'], [/^ctr$/, 'counter'], [/^suf$/, 'suffix'], [/^pref$/, 'prefix'], [/^cop/, 'copula'], [/^num$/, 'numeric'],
];
const posLabel = (codes, tags) => {
  for (const c of codes) {
    if (c === 'vt' || c === 'vi') continue;
    for (const [re, label] of POS) if (re.test(c)) return label;
  }
  const c = codes.find((x) => x !== 'vt' && x !== 'vi');
  return c ? String(tags[c] || c).replace(/\s*\(.*\)$/, '').toLowerCase().slice(0, 40) : '';
};

export async function build() {
  const jmPath = await cached('ja', 'jmdict.json.tgz', await releaseAsset(/^jmdict-eng-\d.*\.json\.tgz$/));
  const kdPath = await cached('ja', 'kanjidic.json.tgz', await releaseAsset(/^kanjidic2-en-.*\.json\.tgz$/));
  const jm = JSON.parse([...readTarGz(jmPath).values()][0].toString('utf8'));
  const kd = JSON.parse([...readTarGz(kdPath).values()][0].toString('utf8'));

  const words = [];
  for (const w of jm.words) {
    const kanji = w.kanji.filter((k) => !k.tags.includes('sK') && !k.tags.includes('iK') && !k.tags.includes('oK')).map((k) => clean(k.text));
    const kana = w.kana.filter((k) => !k.tags.includes('sk') && !k.tags.includes('ik') && !k.tags.includes('ok')).map((k) => clean(k.text));
    if (!kana.length) continue;
    const common = w.kanji.some((k) => k.common) || w.kana.some((k) => k.common);
    let lastPos = [];
    const senses = [];
    for (const s of w.sense) {
      if (s.partOfSpeech.length) lastPos = s.partOfSpeech;
      const glosses = s.gloss.filter((g) => g.lang === 'eng').map((g) => clean(g.text)).filter(Boolean).slice(0, 5);
      if (!glosses.length) continue;
      senses.push(`${posLabel(lastPos, jm.tags)}§${glosses.join('; ')}`);
      if (senses.length >= 8) break;
    }
    if (!senses.length) continue;
    words.push([kanji.join('|'), kana.join('|'), common ? '1' : '0', ...senses].join('\t'));
  }

  const kanji = [];
  for (const c of kd.characters) {
    const rm = c.readingMeaning;
    if (!rm) continue;
    const rs = rm.groups.flatMap((g) => g.readings);
    const ms = rm.groups.flatMap((g) => g.meanings).filter((m) => m.lang === 'en').map((m) => clean(m.value));
    const on = rs.filter((r) => r.type === 'ja_on').map((r) => r.value);
    const kun = rs.filter((r) => r.type === 'ja_kun').map((r) => r.value);
    if (!ms.length && !on.length && !kun.length) continue;
    kanji.push([c.literal, on.join(','), kun.join(','), ms.slice(0, 5).join('; ')].join('\t'));
  }

  const dictDir = join(ROOT, 'node_modules', 'kuromoji', 'dict');
  const kuromoji = readdirSync(dictDir).filter((f) => f.endsWith('.dat.gz'))
    .map((f) => ({ name: `kuromoji/${f}`, data: readFileSync(join(dictDir, f)) }));

  console.log(`ja: ${words.length} words, ${kanji.length} kanji, ${kuromoji.length} tokenizer files`);
  const jlpt = await jlptFile();
  return {
    files: [
      jlpt.file,
      { name: 'jmdict.txt', data: words.join('\n') + '\n' },
      { name: 'kanji.txt', data: kanji.join('\n') + '\n' },
      ...kuromoji,
      { name: 'LICENSE.txt', data: 'JMdict and KANJIDIC2 (Electronic Dictionary Research and Development Group), CC BY-SA 4.0, via jmdict-simplified.\nkuromoji dictionary (IPADIC via kuromoji.js): see the kuromoji license (Apache-2.0) and IPADIC terms.\n' + jlpt.license },
      ...fontPackFiles('@fontsource/noto-serif-jp', ['500.css', '700.css']),
    ],
  };
}
