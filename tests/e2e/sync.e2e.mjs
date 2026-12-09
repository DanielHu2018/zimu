// End-to-end check of saved-word sync (background.js + lib/sync.js), run by npm run test:e2e.
// Loads the unpacked extension, saves words locally, checks they reach chrome.storage.sync,
// then plays "another computer" by writing sync storage directly and checks the merge.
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

const ctx = await chromium.launchPersistentContext(mkdtempSync(join(os.tmpdir(), 'zimu-e2e-')), {
  executablePath: chromePath(), headless: false,
  args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`, '--headless=new'],
});
try {
  const sw = ctx.serviceWorkers()[0] || await ctx.waitForEvent('serviceworker', { timeout: 15000 });
  const id = new URL(sw.url()).host;
  const page = await ctx.newPage();
  await page.goto(`chrome-extension://${id}/panel/panel.html`);
  const until = async (fn, what) => {
    for (let i = 0; i < 40; i++) { if (await page.evaluate(fn)) return; await page.waitForTimeout(250); }
    assert.fail(`timed out: ${what}`);
  };
  const word = (w, t) => ({ word: w, sentence: `${w}的句子`, savedAt: t, defs: ['x'], lang: 'zh' });

  // 1. Local words reach sync storage.
  await page.evaluate((list) => chrome.storage.local.set({ saved: list }), [word('电影', 2), word('明天', 1)]);
  await until(async () => ((await chrome.storage.sync.get('zs:0'))['zs:0'] || []).length === 2, 'local words synced');
  await until(async () => (await chrome.storage.local.get('syncStatus')).syncStatus?.synced === 2, 'sync status');

  // 2. "Another computer" adds 一起 and deletes 明天: both arrive here.
  await page.evaluate(async (w) => {
    const all = await chrome.storage.sync.get(null);
    const meta = all['zs:meta'];
    await chrome.storage.sync.set({
      'zs:0': [w, ...all['zs:0'].filter((x) => x.word !== '明天')],
      'zs:meta': { ...meta, gone: { ...meta.gone, ['明天\u0000明天的句子']: Date.now() } },
    });
  }, word('一起', 3));
  await until(async () => {
    const s = (await chrome.storage.local.get('saved')).saved.map((x) => x.word).join(',');
    return s === '一起,电影';
  }, 'remote add + delete merged');

  // 3. Deleting here removes it from sync and doesn't come back.
  await page.evaluate(async () => {
    const { saved } = await chrome.storage.local.get('saved');
    await chrome.storage.local.set({ saved: saved.filter((x) => x.word !== '电影') });
  });
  await until(async () => (await chrome.storage.sync.get('zs:0'))['zs:0'].map((x) => x.word).join(',') === '一起', 'local delete synced');
  await page.waitForTimeout(2500);
  assert.equal((await page.evaluate(async () => (await chrome.storage.local.get('saved')).saved.map((x) => x.word).join(','))), '一起', 'deleted word stays deleted');
  console.log('e2e sync: ok');

  // 4. Review badge: the toolbar icon counts saved words that are due.
  await page.evaluate((list) => chrome.storage.local.set({ saved: list }), [
    word('电影', 5), { ...word('明天', 4), due: Date.now() - 1000 }, { ...word('一起', 3), due: Date.now() + 86400000 },
  ]);
  await until(async () => (await chrome.action.getBadgeText({})) === '2', 'badge shows 2 due (new + overdue)');
  await page.evaluate(() => chrome.storage.local.set({ saved: [] }));
  await until(async () => (await chrome.action.getBadgeText({})) === '', 'badge clears');
  console.log('e2e badge: ok');
} finally {
  await ctx.close();
}
