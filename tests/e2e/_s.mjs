import { chromium } from 'playwright-core';
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import os from 'node:os';
const base = join(os.homedir(), 'AppData/Local/ms-playwright');
const dir = readdirSync(base).filter((d) => /^chromium-\d+$/.test(d)).sort().at(-1);
const b = await chromium.launch({ executablePath: join(base, dir, 'chrome-win64/chrome.exe'), args: ['--headless=new'] });
const out = process.argv[2];
for (const [name, url, w, h] of [['side', 'panel/panel.html', 400, 760], ['ov', 'overlay/overlay.html', 900, 700]]) {
  const p = await b.newPage({ viewport: { width: w, height: h } });
  await p.goto(`http://localhost:8765/extension/${url}?demo&select=${encodeURIComponent(process.argv[3] || '电影')}`);
  await p.waitForSelector('#card:not([hidden])'); await p.waitForTimeout(300);
  console.log(name, await p.evaluate(() => { const c = document.getElementById('card'); const a = document.getElementById('app'); return { card: [c.scrollHeight, c.clientHeight], app: [a.scrollHeight, a.clientHeight] }; }));
  await p.screenshot({ path: `${out}/${name}.png` });
}
await b.close();
