'use strict';
/**
 * .freebuff/triggers-height.cjs — the three controls in the sticky deploy
 * bar's head row, measured in the REAL built app.
 *
 * User request: make #td-triggers-btn the same height as #td-btn-reset. The
 * Triggers button was a 22px leftover in a 44px row (and below the 44×44
 * touch target); Reset and the pin toggle were already 44px.
 *
 * Run: node .freebuff/triggers-height.cjs    (exit 0 = all checks pass)
 */
const { spawn } = require('child_process');
const path = require('path');
const fs = require('fs');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..');
const PORT = 5009;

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
    cwd: ROOT, env: Object.assign({}, process.env, { E2E_PORT: String(PORT) }),
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  return new Promise((res, rej) => {
    const t = setTimeout(() => rej(new Error('harness did not start')), 20000);
    child.stdout.on('data', (d) => { if (String(d).indexOf('serving public/') !== -1) { clearTimeout(t); res(child); } });
  });
}

const checks = [];
const ok = (n, p, d) => checks.push({ n, p: !!p, d: d === undefined ? '' : String(d) });

const READ = () => {
  const box = (sel) => {
    const el = document.querySelector(sel);
    if (!el) return null;
    const b = el.getBoundingClientRect();
    const cs = getComputedStyle(el);
    return { w: Math.round(b.width), h: Math.round(b.height), minH: cs.minHeight, radius: cs.borderTopLeftRadius, font: cs.fontSize };
  };
  const head = document.querySelector('.td-sticky-head');
  return {
    found: !!(head && document.querySelector('#td-triggers-btn')),
    head: head ? Math.round(head.getBoundingClientRect().height) : null,
    triggers: box('#td-triggers-btn'),
    reset: box('#td-btn-reset'),
    pin: box('#td-sticky-pin'),
    // Every control in the row shares one baseline band?
    sameTops: (function () {
      const s = ['#td-triggers-btn', '#td-btn-reset', '#td-sticky-pin']
        .map((q) => document.querySelector(q))
        .filter(Boolean)
        .map((e) => Math.round(e.getBoundingClientRect().top));
      return s.length === 3 && Math.max.apply(null, s) - Math.min.apply(null, s) <= 1;
    })(),
  };
};

(async () => {
  const child = await startHarness();
  const browser = await launchAny();
  const page = await browser.newPage({ viewport: { width: 1400, height: 1000 } });
  const errs = [];
  page.on('pageerror', (e) => errs.push(String(e)));
  try {
    await page.goto('http://127.0.0.1:' + PORT + '/index.html', { waitUntil: 'domcontentloaded' });
    await page.waitForFunction('typeof window.globalMountTripDesignerView === "function"', { timeout: 25000 });
    // Mount the designer into a host so the sticky bar is in the layout.
    await page.evaluate(() => {
      let host = document.getElementById('td-height-probe');
      if (host) host.remove();
      host = document.createElement('div');
      host.id = 'td-height-probe';
      host.style.cssText = 'position:fixed;left:0;top:0;width:1000px;height:1000px;overflow:auto;z-index:1;background:#0b1220;';
      document.body.appendChild(host);
      window.globalMountTripDesignerView(host);
    });
    await page.waitForSelector('#td-triggers-btn', { timeout: 15000 });
    await page.waitForTimeout(400);

    const m = await page.evaluate(READ);
    console.log(JSON.stringify(m, null, 2));
    ok('the sticky head row mounts in the real app', m.found);
    ok('Triggers and Reset are the SAME height', m.triggers.h === m.reset.h,
      m.triggers.h + 'px vs ' + m.reset.h + 'px');
    ok('that height is the 44px touch target', m.triggers.h >= 44, m.triggers.h + 'px');
    ok('the pin toggle agrees too (all three read as one tier)',
      m.pin.h === m.reset.h, m.pin.h + 'px');
    ok('the three controls sit on one line (tops aligned)', m.sameTops);
    ok('the label is not lost in the taller box', parseFloat(m.triggers.font) >= 11,
      m.triggers.font);
    ok('the row did not overflow its head', m.head <= 60, m.head + 'px head');

    await page.screenshot({ path: '/tmp/triggers-height.png', clip: await page.evaluate(() => {
      const s = document.querySelector('.td-sticky-deploy');
      const b = s.getBoundingClientRect();
      return { x: b.left - 4, y: b.top - 4, width: b.width + 8, height: b.height + 8 };
    }) });

    ok('no page errors', errs.length === 0, errs.join(' | '));
    for (const c of checks) console.log((c.p ? 'PASS ' : 'FAIL ') + c.n + (c.d ? '  — ' + c.d : ''));
    const bad = checks.filter((c) => !c.p).length;
    console.log('\n' + (checks.length - bad) + '/' + checks.length + ' checks passed');
    process.exitCode = bad ? 1 : 0;
  } catch (e) {
    console.error('PROBE ERROR', e);
    process.exitCode = 1;
  } finally {
    await browser.close();
    child.kill();
  }
})();
