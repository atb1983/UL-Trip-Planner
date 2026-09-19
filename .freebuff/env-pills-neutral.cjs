'use strict';
/**
 * .freebuff/env-pills-neutral.cjs — the Conditions card's Recommended
 * start / return pills, as the SERVED app paints them.
 *
 * User request: "remove the colorful bg colors" (they were a cyan tint on
 * depart + a purple tint on arrive). Proven here: both pills now paint the
 * app's neutral surface + border, the time value keeps the emphasis through
 * --td-text-primary, and no cyan/purple remains anywhere in the pair.
 *
 * Run: node .freebuff/env-pills-neutral.cjs
 */
const { spawn } = require('child_process');
const path = require('path');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..');
const PORT = 4943;
const SHOT = '/tmp/env-pills-neutral.png';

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

const READ_PILLS = () => {
  const canvas = document.getElementById('shell-canvas');
  if (typeof window.globalMountTripDesignerView === 'function') {
    window.globalMountTripDesignerView(canvas, { locale: 'en' });
  }
  const style = (el) => {
    if (!el) return null;
    const cs = getComputedStyle(el);
    return {
      bg: cs.backgroundColor,
      bgImage: cs.backgroundImage,
      border: cs.borderTopColor,
      color: cs.color,
      text: String(el.textContent).replace(/\s+/g, ' ').trim(),
    };
  };
  const depart = canvas.querySelector('#td-env-pill-depart');
  const arrive = canvas.querySelector('#td-env-pill-arrive');
  const valueRule = Array.prototype.find.call(document.styleSheets, () => true) ? null : null;
  void valueRule;
  return {
    depart: style(depart),
    arrive: style(arrive),
    departVal: style(depart ? depart.querySelector('.td-env-pill-val') : null),
    departLabelColor: style(depart ? depart.querySelector('.td-env-pill-label') : null),
    // Any cyan/purple still reachable from the pair's OWN rules?
    sourceHasTint: /td-env-pill-depart[\s\S]{0,400}?(6,182,212|168,85,247)|td-env-pill-arrive[\s\S]{0,400}?(6,182,212|168,85,247)/.test(
      String(Array.prototype.map.call(document.styleSheets, (s) => {
        try { return Array.prototype.map.call(s.cssRules, (r) => r.cssText).join('\n'); } catch (_) { return ''; }
      }).join('\n'))),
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

  const out = await page.evaluate(READ_PILLS);
  console.log('\n' + JSON.stringify(out, null, 2));

  const NEUTRAL_BG = 'rgba(255, 255, 255, 0.04)';
  ok('depart pill paints the neutral surface', out.depart && out.depart.bg === NEUTRAL_BG, out.depart && out.depart.bg);
  ok('arrive pill paints the neutral surface', out.arrive && out.arrive.bg === NEUTRAL_BG, out.arrive && out.arrive.bg);
  ok('depart pill has no gradient background', out.depart && out.depart.bgImage === 'none', out.depart && out.depart.bgImage);
  ok('arrive pill has no gradient background', out.arrive && out.arrive.bgImage === 'none', out.arrive && out.arrive.bgImage);
  ok('depart border is the neutral hairline', out.depart && out.depart.border === 'rgba(255, 255, 255, 0.1)', out.depart && out.depart.border);
  ok('arrive border is the neutral hairline', out.arrive && out.arrive.border === 'rgba(255, 255, 255, 0.1)', out.arrive && out.arrive.border);
  ok('no cyan/purple left in the pair\'s rules', out.sourceHasTint === false);
  ok('pills are not tinted cyan', out.depart && out.depart.color !== 'rgb(103, 232, 249)', out.depart && out.depart.color);
  ok('pills are not tinted purple', out.arrive && out.arrive.color !== 'rgb(192, 132, 252)', out.arrive && out.arrive.color);
  ok('the time value keeps the emphasis (primary text)',
    out.departVal && out.departVal.color === 'rgb(248, 250, 252)', out.departVal && out.departVal.color);

  await page.screenshot({ path: SHOT, fullPage: false });
  console.log('\nscreenshot: ' + SHOT);
  console.log(passed + ' passed, ' + failures.length + ' failed');
  failures.forEach((f) => console.log('  - ' + f));
  if (errors.length) console.log('PAGE ERRORS: ' + JSON.stringify(errors.slice(0, 4)));
  await browser.close();
  harness.kill();
  process.exit(failures.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
