// A named frame sheet of every trick: one row each, left to right in time.
// Also lists which of them show a stiff straight body while turning over.
// Usage: node tests/tricksheet.mjs <url> <out-dir> [yaw] [names,comma,separated]
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';

const require = createRequire(import.meta.url);
const { chromium } = (() => {
  try { return require('playwright'); } catch { return require('/opt/node-tools/node_modules/playwright'); }
})();

const [url = 'http://localhost:5173/', out = '/tmp/tricks', yaw = '1.15', only = ''] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const ROWS = 12, COLS = 12, W = 1560, H = 1800;
const page = await browser.newPage({ viewport: { width: W, height: H } });
page.setDefaultTimeout(0);
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));

await page.goto(`${url}tests/viewer.html?sheet=idle&n=1`);
await page.waitForFunction('window.done');
const names = only ? only.split(',') : await page.evaluate(async () => [...new Set(Object.values((await import('/src/character/tricks.ts')).TRICKS).flat())]);
for (let i = 0, n = 1; i < names.length; i += ROWS, n++) {
  const rows = names.slice(i, i + ROWS);
  await page.setViewportSize({ width: W, height: Math.round((H * rows.length) / ROWS) });
  await page.goto(`${url}tests/viewer.html?sheet=${rows.join(',')}&n=${COLS}&yaw=${yaw}&bg=grey`);
  await page.waitForFunction('window.done');
  await page.screenshot({ path: `${out}/tricks_${n}.jpg`, type: 'jpeg', quality: 72 });
  console.log(`${out}/tricks_${n}.jpg  ${rows.join(' ')}`);
}
console.log(`${names.length} tricks`);
if (errors.length) console.log('page errors', errors.slice(0, 3));
await browser.close();
