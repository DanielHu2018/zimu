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

  // 5. Known words sync both ways; a word unmarked on another computer is dropped here.
  await page.evaluate(() => chrome.storage.local.set({ known: { zh: { 电影: ['电影'], 明天: ['明天'] } } }));
  await until(async () => /电影/.test((await chrome.storage.sync.get('zk:0'))['zk:0'] || ''), 'known words reach sync');
  await page.evaluate(async () => {
    const all = await chrome.storage.sync.get(null);
    const meta = all['zk:meta'];
    const later = Date.now() + 120000; // the other computer acted after us
    await chrome.storage.sync.set({
      'zk:0': `${all['zk:0']}一起|${Math.round((later - Date.UTC(2024, 0, 1)) / 60000).toString(36)};`,
      'zk:meta': { ...meta, gone: { ...meta.gone, ['zh\u0000明天']: later } },
    });
  });
  await until(async () => {
    const { known } = await chrome.storage.local.get('known');
    return known && known.zh && Object.keys(known.zh).sort().join(',') === '一起,电影';
  }, 'remote known add + unmark merged');
  console.log('e2e known sync: ok');

  // 6. Progress: this computer's days reach sync; another computer's days come back summed.
  const day = new Date().toISOString().slice(0, 10);
  await page.evaluate((d) => chrome.storage.local.set({ stats: { days: { [d]: { reviews: 3 } } } }), day);
  await until(async () => Object.entries(await chrome.storage.sync.get(null)).some(([k, v]) => k.startsWith('zp:') && /=3,/.test(v.d)), 'own progress synced');
  await page.evaluate((d) => chrome.storage.sync.set({ 'zp:othercomp': { u: Date.now(), d: `${d.replace(/-/g, '')}=2,1,1,0,0` } }), day);
  await until(async () => Object.values((await chrome.storage.local.get('statsOthers')).statsOthers || {}).some((d) => d.reviews === 2), 'other computer progress arrives');
  console.log('e2e progress sync: ok');

  // 7. Anki deck export runs sql.js (WebAssembly) under the extension's CSP.
  await page.evaluate((list) => chrome.storage.local.set({ saved: list }), [word('电影', 2), word('明天', 1)]);
  await page.waitForTimeout(300);
  const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 15000 }), page.evaluate(() => document.getElementById('exportBtn').click())]);
  assert.match(dl.suggestedFilename(), /^zimu-\d{4}-\d{2}-\d{2}\.apkg$/);
  const { readFileSync } = await import('node:fs');
  const bytes = readFileSync(await dl.path());
  assert.equal(bytes.subarray(0, 2).toString(), 'PK', 'a zip file');
  assert.ok(bytes.includes(Buffer.from('SQLite format 3')), 'holds the SQLite collection');
  console.log('e2e anki export: ok');
} finally {
  await ctx.close();
}
