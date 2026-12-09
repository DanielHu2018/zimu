// End-to-end check of the on-video line, run with: npm run test:e2e
// Loads the unpacked extension in Chromium, serves a fake netflix.com/watch page with a
// v4 manifest (subtitle files only readable by netflix.com, like Netflix's CDN), turns on
// "Show on video", and checks the line, the English line and the word card.
// Needs a Playwright Chromium (npx playwright install chromium) or CHROME_PATH.
import { chromium } from 'playwright-core';
import { existsSync, readdirSync, mkdtempSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import os from 'node:os';
import assert from 'node:assert/strict';

const ext = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'extension');
function chromePath() {
  if (process.env.CHROME_PATH) return process.env.CHROME_PATH;
  const base = process.env.PLAYWRIGHT_BROWSERS_PATH || join(os.homedir(), process.platform === 'win32' ? 'AppData/Local/ms-playwright' : process.platform === 'darwin' ? 'Library/Caches/ms-playwright' : '.cache/ms-playwright');
  const dir = existsSync(base) && readdirSync(base).filter((d) => /^chromium-\d+$/.test(d)).sort().at(-1);
  if (!dir) return undefined;
  for (const p of ['chrome-win64/chrome.exe', 'chrome-win/chrome.exe', 'chrome-linux/chrome', 'chrome-linux64/chrome', 'chrome-mac/Chromium.app/Contents/MacOS/Chromium']) {
    if (existsSync(join(base, dir, p))) return join(base, dir, p);
  }
  return undefined;
}

const VTT = { zh: 'WEBVTT\n\n00:00:00.000 --> 00:10:00.000\n我们明天一起去看电影吧\n', en: 'WEBVTT\n\n00:00:00.000 --> 00:10:00.000\nLet’s go see a movie together tomorrow.\n' };
const manifest = { version: 2, result: { movieId: 81234567, textTracks: ['zh-Hans', 'en'].map((language) => ({
  id: `T:${language}`, language, languageDescription: language, rawTrackType: 'subtitles', isNoneTrack: false,
  downloadables: [{ contentProfile: 'webvtt-lssdh-ios8', urls: [{ url: `https://ipv4-c001.nflxvideo.net/${language.slice(0, 2)}.vtt` }] }],
})), pad: 'x'.repeat(200) } };
const PAGE = `<!doctype html><html><body style="margin:0;background:#000"><div id="player" style="position:fixed;inset:0;background:#335"><video></video>
<div class="player-timedtext"><div class="player-timedtext-text-container">NETFLIX OWN SUBTITLE</div></div></div>
<script>setTimeout(() => JSON.parse(${JSON.stringify(JSON.stringify(manifest))}), 300);</script></body></html>`;

const ctx = await chromium.launchPersistentContext(mkdtempSync(join(os.tmpdir(), 'zimu-e2e-')), {
  executablePath: chromePath(), headless: false, viewport: { width: 1280, height: 720 },
  args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`, '--headless=new'],
});
try {
  await ctx.route('https://www.netflix.com/**', (r) => r.fulfill({ contentType: 'text/html', body: PAGE }));
  await ctx.route('https://ipv4-c001.nflxvideo.net/**', (r) => r.fulfill({
    contentType: 'text/vtt', body: r.request().url().endsWith('zh.vtt') ? VTT.zh : VTT.en,
    headers: { 'access-control-allow-origin': 'https://www.netflix.com' },
  }));
  const sw = ctx.serviceWorkers()[0] || await ctx.waitForEvent('serviceworker', { timeout: 15000 });
  const id = new URL(sw.url()).host;
  const setup = await ctx.newPage();
  await setup.goto(`chrome-extension://${id}/panel/panel.html`);
  await setup.evaluate(() => chrome.storage.local.set({ settings: { overlay: true, english: 'shown' } }));

  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto('https://www.netflix.com/watch/81234567');
  let frame;
  for (let i = 0; i < 40 && !frame; i++) {
    frame = page.frames().find((f) => f.url().includes('/overlay/overlay.html'));
    if (!frame) await page.waitForTimeout(250);
  }
  assert.ok(frame, 'overlay frame injected');
  await frame.waitForSelector('#line .word', { timeout: 15000 });
  assert.equal(await frame.evaluate(() => [...document.querySelectorAll('#line .word .hz')].map((e) => e.textContent).join('')), '我们明天一起去看电影吧');
  await frame.waitForFunction(() => document.getElementById('enText').textContent !== '', null, { timeout: 15000 });
  assert.equal(await frame.textContent('#enText'), 'Let’s go see a movie together tomorrow.');
  assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector('.player-timedtext')).opacity), '0', 'Netflix subtitles hidden');
  await frame.click('#line .word:nth-child(6)');
  await frame.waitForSelector('#card:not([hidden])');
  assert.equal(await frame.textContent('#cardHz'), '电影');
  // A long entry makes a taller card, not a scrolling one.
  await frame.click('#line .word:nth-child(5)');
  await frame.waitForFunction(() => document.getElementById('cardHz').textContent === '看');
  await page.waitForTimeout(300);
  const card = await frame.evaluate(() => { const c = document.getElementById('card'); return { scroll: c.scrollHeight, client: c.clientHeight, frameH: innerHeight, appH: document.getElementById('app').getBoundingClientRect().height }; });
  assert.ok(card.scroll <= card.client + 1, `card scrolls: ${JSON.stringify(card)}`);
  assert.ok(card.client > 340, `card taller than the old cap: ${JSON.stringify(card)}`);
  assert.ok(card.appH <= card.frameH + 1, `frame fits the content: ${JSON.stringify(card)}`);
  assert.deepEqual(errors.filter((e) => !/favicon/.test(e)), [], 'no console errors');
  console.log('e2e overlay: ok');
} finally {
  await ctx.close();
}
