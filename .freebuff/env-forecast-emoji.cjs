'use strict';
/**
 * .freebuff/env-forecast-emoji.cjs — the Conditions card's Forecast button as
 * the SERVED app renders it.
 *
 * User request: the button needed an emoji back (it wore the detail-view chart
 * icon after the chrome→SVG migration). Proves: the glyph is the sun-behind-
 * cloud emoji (U+26C5), the accessible name is intact, and the emoji's line box
 * is not clipped by the button's tight `line-height: 1` box.
 *
 * Run: node .freebuff/env-forecast-emoji.cjs
 */
const { spawn } = require('child_process');
const path = require('path');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..');
const PORT = 4947;
const SHOT = '/tmp/env-forecast-emoji.png';

let passed = 0;
const failures = [];
function ok(label, cond, detail) {
  if (cond) { passed++; console.log('  ✓ ' + label); }
  else { failures.push(label + (detail ? ' — ' + detail : '')); console.log('  ✗ ' + label + (detail ? ' — ' + detail : '')); }
}

async function launchAny() {
  const CACHED = '/Users/alex/Library/Caches/ms-playwright/chromium-1234/chrome-mac-arm64/'
    + 'Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing';
  const tries = [];
  if (require('fs').existsSync(CACHED)) tries.push({ executablePath: CACHED });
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

const READ_BUTTON = () => {
  const canvas = document.getElementById('shell-canvas');
  if (typeof window.globalMountTripDesignerView === 'function') {
    window.globalMountTripDesignerView(canvas, { locale: 'en' });
  }
  const btn = canvas.querySelector('#td-env-forecast-btn');
  if (!btn) return null;
  const cs = getComputedStyle(btn);
  const box = btn.getBoundingClientRect();
  // The emoji's own line box (the tight `line-height: 1` box the audit of
  // visual clipping cares about).
  const range = document.createRange();
  range.selectNodeContents(btn);
  const textBox = range.getBoundingClientRect();
  const contentH = box.height - (parseFloat(cs.paddingTop) || 0) - (parseFloat(cs.paddingBottom) || 0);
  return {
    text: btn.textContent,
    codepoints: Array.from(btn.textContent).map((c) => 'U+' + c.codePointAt(0).toString(16).toUpperCase()),
    hasSvg: !!btn.querySelector('svg'),
    ariaLabel: btn.getAttribute('aria-label'),
    title: btn.getAttribute('title'),
    font: cs.fontSize + '/' + cs.lineHeight,
    buttonHeight: Math.round(box.height * 10) / 10,
    contentHeight: Math.round(contentH * 10) / 10,
    lineBoxHeight: Math.round(textBox.height * 10) / 10,
    lineBoxTop: Math.round((textBox.top - box.top - (parseFloat(cs.paddingTop) || 0)) * 10) / 10,
  };
};

(async () => {
  const harness = await startHarness();
  const browser = await launchAny();
  const page = await browser.newPage({ viewport: { width: 1440, height: 1100 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e.message || e)));
  await page.goto('http://127.0.0.1:' + PORT + '/', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => !!window.TRIPDESIGNER_TEMPLATE, null, { timeout: 40000 });
  await page.waitForFunction(() => !!document.getElementById('shell-canvas'), null, { timeout: 30000 });
  await page.waitForTimeout(500);

  const out = await page.evaluate(READ_BUTTON);
  console.log('\n' + JSON.stringify(out, null, 2));
  ok('the forecast button renders an emoji, not the chart SVG',
    out && out.text === '\u26C5' && out.hasSvg === false, out && JSON.stringify({ text: out.text, hasSvg: out.hasSvg }));
  ok('it is U+26C5 (sun behind cloud), with no stray U+FE0F',
    out && out.codepoints.join(',') === 'U+26C5', out && out.codepoints.join(','));
  ok('the accessible name and tooltip survive',
    out && out.ariaLabel === 'Open full forecast' && out.title === 'Forecast');
  ok('the emoji is not clipped by the button box',
    out && out.lineBoxHeight <= out.contentHeight + 0.6,
    out && ('line box ' + out.lineBoxHeight + ' vs content ' + out.contentHeight));
  await page.screenshot({ path: SHOT });
  console.log('\nscreenshot: ' + SHOT);
  console.log(passed + ' passed, ' + failures.length + ' failed');
  failures.forEach((f) => console.log('  - ' + f));
  if (errors.length) console.log('PAGE ERRORS: ' + JSON.stringify(errors.slice(0, 4)));
  await browser.close();
  harness.kill();
  process.exit(failures.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
