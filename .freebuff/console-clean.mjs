/**
 * .freebuff/console-clean.mjs — boot the served app over the E2E harness (login
 * stub) and report every page error and every 4xx/5xx response, so a broken
 * module or a missing asset is named with its URL instead of guessed at.
 *
 * Run: node .freebuff/console-clean.mjs
 */
import { spawn } from 'node:child_process';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = 4949;

async function launchAny() {
  const CACHED = '/Users/alex/Library/Caches/ms-playwright/chromium-1234/chrome-mac-arm64/'
    + 'Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing';
  const tries = [];
  if (fs.existsSync(CACHED)) tries.push({ executablePath: CACHED });
  tries.push({}, { channel: 'msedge' }, { channel: 'chrome' });
  let last = null;
  for (const a of tries) {
    try { return await chromium.launch(Object.assign({ headless: true }, a)); }
    catch (e) { last = e; }
  }
  throw last;
}

function startHarness() {
  const child = spawn(process.execPath, [path.join(ROOT, 'e2e/harness.mjs')], {
    cwd: ROOT,
    env: Object.assign({}, process.env, { E2E_PORT: String(PORT) }),
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('harness did not start')), 20000);
    child.stdout.on('data', (d) => {
      if (String(d).indexOf('serving public/') !== -1) { clearTimeout(t); resolve(child); }
    });
  });
}

const harness = await startHarness();
const browser = await launchAny();
const page = await browser.newPage({ viewport: { width: 1440, height: 1100 } });

const errors = [];
const failed = [];
page.on('pageerror', (e) => errors.push(String((e && e.message) || e)));
page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
page.on('response', (r) => { if (r.status() >= 400) failed.push(r.status() + ' ' + r.url()); });

await page.goto('http://127.0.0.1:' + PORT + '/', { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => !!window.TRIPDESIGNER_TEMPLATE, null, { timeout: 40000 });
await page.waitForFunction(() => !!document.getElementById('shell-canvas'), null, { timeout: 30000 });
await page.evaluate(() => {
  window.globalMountTripDesignerView(document.getElementById('shell-canvas'), { locale: 'en' });
});
await page.waitForTimeout(1200);

const runtime = await page.evaluate(() => ({
  template: typeof window.TRIPDESIGNER_TEMPLATE,
  mounted: !!document.querySelector('#td-env-forecast-btn'),
  whenChips: document.querySelectorAll('.td-when-chip').length,
}));

console.log('runtime:', JSON.stringify(runtime));
console.log('pageerrors (' + errors.length + '):');
errors.slice(0, 10).forEach((e) => console.log('  - ' + e.slice(0, 220)));
console.log('failed responses (' + failed.length + '):');
failed.slice(0, 15).forEach((u) => console.log('  - ' + u));

await browser.close();
harness.kill();
process.exit(errors.length || failed.length || !runtime.mounted ? 1 : 0);
