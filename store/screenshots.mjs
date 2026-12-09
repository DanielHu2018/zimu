// Store screenshots (1280×800) and the small promo tile (440×280), from the demo panel.
// Serve the repo first:  python -m http.server 8765   then:  node store/screenshots.mjs
import { chromium } from 'playwright-core';
import { readdirSync, mkdirSync, readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import os from 'node:os';

const here = dirname(fileURLToPath(import.meta.url));
const outDir = join(here, 'screenshots');
mkdirSync(outDir, { recursive: true });
const base = process.env.PLAYWRIGHT_BROWSERS_PATH || join(os.homedir(), 'AppData/Local/ms-playwright');
const dir = readdirSync(base).filter((d) => /^chromium-\d+$/.test(d)).sort().at(-1);
const exe = ['chrome-win64/chrome.exe', 'chrome-linux/chrome', 'chrome-mac/Chromium.app/Contents/MacOS/Chromium'].map((p) => join(base, dir, p)).find((p) => { try { readFileSync(p); return true; } catch { return false; } });
const browser = await chromium.launch({ executablePath: exe, args: ['--headless=new'] });
const SITE = 'http://localhost:8765/extension';
const logo = readFileSync(join(here, '..', 'extension', 'icons', 'icon128.png')).toString('base64');

const SCENE = 'radial-gradient(circle at 28% 34%, #3d6f8e 0, transparent 38%), radial-gradient(circle at 62% 58%, #a35a2c 0, transparent 34%), radial-gradient(circle at 45% 80%, #2c4a3a 0, transparent 40%), linear-gradient(160deg, #0f1d27, #2a1a12)';

/** A 1280×800 frame: the "show" on the left (headline, on-video line), the panel on the right.
 *  Each part is captured in its own page, then the two images are combined. */
async function shot(name, { headline, sub, panel, overlay, dark = false, prep }) {
  // Panel (400×800)
  const pp = await browser.newPage({ viewport: { width: 400, height: 800 } });
  await pp.goto(`${SITE}/panel/panel.html?demo&${panel}`);
  await pp.waitForSelector('#line .word', { timeout: 30000 });
  if (dark) await pp.click('#themeBtn');
  if (prep) await prep(pp);
  await pp.waitForTimeout(700);
  const panelPng = (await pp.screenshot()).toString('base64');
  await pp.close();
  // Show (880×800): scene, headline and, optionally, the on-video line
  const sp = await browser.newPage({ viewport: { width: 880, height: 800 } });
  if (overlay) {
    await sp.goto(`${SITE}/overlay/overlay.html?demo&${overlay}`);
    await sp.waitForSelector('#line .word', { timeout: 30000 });
    await sp.waitForTimeout(500);
  } else {
    await sp.setContent('<!doctype html><html><body style="margin:0"></body></html>');
  }
  await sp.evaluate(({ scene, headline, sub }) => {
    const bg = document.createElement('div');
    bg.style.cssText = `position:fixed;inset:0;z-index:-1;background:${scene}`;
    const h = document.createElement('div');
    h.style.cssText = 'position:fixed;left:56px;top:56px;max-width:640px;color:#fff;font-family:Nunito,Segoe UI,sans-serif;z-index:5';
    h.innerHTML = `<div style="font-size:46px;font-weight:800;line-height:1.1;text-shadow:0 2px 12px rgba(0,0,0,.4)">${headline}</div><div style="font-size:21px;font-weight:600;margin-top:14px;opacity:.9;text-shadow:0 2px 10px rgba(0,0,0,.4)">${sub}</div>`;
    document.body.prepend(bg);
    document.body.append(h);
    // The on-video line sits near the bottom of the picture, as on a real player.
    const app = document.getElementById('app');
    if (app) Object.assign(app.style, { position: 'fixed', left: '0', right: '0', bottom: '36px' });
  }, { scene: SCENE, headline, sub });
  await sp.waitForTimeout(300);
  const showPng = (await sp.screenshot()).toString('base64');
  await sp.close();
  // Combine
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  await page.setContent(`<!doctype html><html><body style="margin:0;display:flex;width:1280px;height:800px">
    <img src="data:image/png;base64,${showPng}" width="880" height="800"><img src="data:image/png;base64,${panelPng}" width="400" height="800" style="border-left:1px solid rgba(0,0,0,.08);box-sizing:border-box">
  </body></html>`);
  await page.waitForTimeout(100);
  await page.screenshot({ path: join(outDir, name) });
  await page.close();
  console.log('wrote', name);
}


const seed = (f) => f.evaluate(async () => {
  const { platform } = await import('/extension/panel/platform.js');
  const words = [['电影', 'diàn yǐng', 'movie; film', 'HSK 1'], ['请客', 'qǐng kè', 'to treat (pay)', 'HSK 2'], ['开心', 'kāi xīn', 'happy', 'HSK 2'], ['终于', 'zhōng yú', 'at last', 'HSK 3'], ['随便', 'suí biàn', 'as you like', 'HSK 4']];
  const saved = words.map(([w, p, d, l], i) => ({ word: w, surface: w, pinyin: p, defs: [d], level: l, sentence: '我们明天一起去看电影吧', english: 'Let’s go see a movie together tomorrow.', where: 'S1 E4 · 12:09', lang: 'zh', savedAt: i, category: 'Noun' }));
  const days = {};
  for (let i = 0; i < 13; i++) { const d = new Date(); d.setDate(d.getDate() - i); const a = [9, 14, 6, 11, 0, 8, 12, 15, 7, 10, 5, 13, 9][i]; if (a) days[d.toISOString().slice(0, 10)] = { reviews: Math.ceil(a * 0.6), quizTotal: Math.floor(a * 0.4), quizRight: Math.floor(a * 0.3), saved: i % 3, known: i % 4 }; }
  await platform.storageSet({ saved, stats: { days }, known: { zh: { 我们: ['我们'], 一起: ['一起'], 去: ['去'], 看: ['看'] } } });
});

await shot('1-tap-any-word.png', {
  headline: 'Tap any word in the subtitles', sub: 'Meaning, reading and how common it is. The show pauses while you read.',
  panel: 'select=电影&pinyin=on', overlay: 'pinyin=on',
});
await shot('2-on-the-video.png', {
  headline: 'Right on the show', sub: 'Subtitles with tappable words on the video, and a word card you can see through.',
  panel: 'pinyin=on', overlay: 'select=电影&pinyin=on', dark: true,
});
await shot('3-review.png', {
  headline: 'Save words, then review them', sub: 'Flashcards with the sentence you heard them in, on a spaced-repetition schedule.',
  panel: '', dark: false,
  prep: async (f) => { await seed(f); await f.click('#tabSaved'); await f.waitForTimeout(300); await f.click('#reviewBtn'); await f.waitForTimeout(300); await f.click('#reviewShow'); },
});
await shot('4-progress.png', {
  headline: 'Watch yourself improve', sub: 'Your streak, quiz scores and words learned, synced across your browsers.',
  panel: '', dark: true,
  prep: async (f) => { await seed(f); await f.click('#tabProgress'); },
});

// Small promo tile
const tile = await browser.newPage({ viewport: { width: 440, height: 280 } });
await tile.setContent(`<!doctype html><html><body style="margin:0;width:440px;height:280px;display:flex;align-items:center;gap:22px;padding:0 34px;box-sizing:border-box;background:#FBF5EA;font-family:Nunito,Segoe UI,sans-serif">
  <img src="data:image/png;base64,${logo}" width="112" height="112" style="flex:none">
  <div><div style="font-size:46px;font-weight:800;color:#2B211A;line-height:1">Zìmù</div>
  <div style="font-size:18px;font-weight:700;color:#9A4A08;margin-top:10px;line-height:1.3">Learn languages from the shows you watch</div></div>
</body></html>`);
await tile.screenshot({ path: join(here, 'promo-440x280.png') });
console.log('wrote promo-440x280.png');
await browser.close();
