'use strict';
/**
 * .freebuff/env-fresh-row.cjs — the Conditions Preview's freshness row, as the
 * SERVED app paints it.
 *
 * User request: remove the graded trip-window min/max that sat beside the
 * location. Proven here, in the real DOM: the row states the PLACE and nothing
 * else, no leftover separator/dot is stranded before the ↻ button, the button
 * is still reachable, and no rule in the built stylesheet still paints a temp
 * span. Also drives the states the removed code branched on (cached, no
 * forecast, multi-day) so a removal cannot quietly break the row's layout.
 *
 * Run: node .freebuff/env-fresh-row.cjs
 */
const { spawn } = require('child_process');
const path = require('path');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..');
const PORT = 4944;
const SHOT = '/tmp/env-fresh-row.png';

let passed = 0;
const failures = [];
function ok(label, cond, detail) {
  if (cond) { passed++; console.log('  ✓ ' + label); }
  else { failures.push(label + (detail ? ' — ' + detail : '')); console.log('  ✗ ' + label + (detail ? ' — ' + detail : '')); }
}

async function launchAny() {
  const tries = [{}, { channel: 'msedge' }, { channel: 'chrome' }];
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

const READ = () => {
  const canvas = document.getElementById('shell-canvas');
  if (typeof window.globalMountTripDesignerView === 'function') {
    window.globalMountTripDesignerView(canvas, { locale: 'en' });
  }
  const st = window.__tripDesignerState;
  const out = {};
  // The ROW CONTAINS the empty-state guidance block, so read the line span
  // itself (`env-fresh-text`) — that is the thing this row states.
  const rowText = () => {
    const el = canvas.querySelector('[data-bind="env-fresh-text"]');
    return el ? String(el.textContent).replace(/\s+/g, ' ').trim() : null;
  };
  const paint = (payload, durationDays) => {
    st.origin = 'Mock City';
    st.startDate = '2026-08-07T12:00';
    st.durationDays = durationDays || 0.5;
    window.__tdForecastOrigin = undefined;
    window.__tdLastWeatherData = payload;
    window.tdRefreshEnvironmentPreview(canvas, st);
    const btn = canvas.querySelector('#td-env-refresh-btn');
    return {
      text: rowText(),
      // The row's OWN children, in order — the retired span would show up here.
      children: Array.prototype.map.call(
        canvas.querySelector('#td-env-loc-row .td-env-status-row').children,
        (c) => c.className || c.tagName,
      ),
      tempsEl: !!canvas.querySelector('[data-bind="env-fresh-temps"]'),
      anyTempSpan: !!canvas.querySelector('.td-env-fresh-temp'),
      sepDot: !!canvas.querySelector('.td-env-fresh-sep-dot'),
      // The ↻ button is hidden on purpose when there is no LIVE weather
      // (flash.mjs: `btn.hidden = !tdWeatherLive()`) — what this removal must
      // not have broken is its LAYOUT, so measure it once unhidden.
      btnHiddenAttr: !!btn && btn.hidden === true,
      btnDisplayUnhidden: (function () {
        if (!btn) return null;
        const was = btn.hidden;
        btn.hidden = false;
        const out = { display: getComputedStyle(btn).display, w: Math.round(btn.getBoundingClientRect().width) };
        btn.hidden = was;
        return out;
      })(),
      rowHidden: (function () {
        const row = canvas.querySelector('#td-env-loc-row');
        return row ? row.hidden : null;
      })(),
    };
  };

  out.cached = paint({
    temp: 21, wind: 9, _fetchedAt: Date.now() - 60000,
    days: [{ actualLow: 13, actualHigh: 26 }],
  });
  out.noForecast = (function () {
    st.origin = 'Mock City';
    st.startDate = '2026-08-07T12:00';
    window.__tdForecastOrigin = 'some-other-key';
    window.__tdLastWeatherData = { temp: 21, wind: 9, _fetchedAt: Date.now() - 60000 };
    window.tdRefreshEnvironmentPreview(canvas, st);
    return { text: rowText(), children: Array.prototype.map.call(
      canvas.querySelector('#td-env-loc-row .td-env-status-row').children,
      (c) => c.className || c.tagName) };
  })();
  out.multiDay = paint({
    temp: 26, wind: 9, _fetchedAt: Date.now() - 60000,
    days: [
      { actualLow: 4, actualHigh: 18 },
      { actualLow: 6, actualHigh: 22 },
      { actualLow: 5, actualHigh: 20 },
    ],
  }, 3);
  // Any rule left in the BUILT stylesheet that would still paint a temp span?
  out.ruleLeft = /td-env-fresh-(temps|temp|sep)/.test(String(Array.prototype.map.call(document.styleSheets, (s) => {
    try { return Array.prototype.map.call(s.cssRules, (r) => r.cssText).join('\n'); } catch (_) { return ''; }
  }).join('\n')));
  return out;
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

  const out = await page.evaluate(READ);
  console.log('\n' + JSON.stringify(out, null, 2));

  ok('cached: the row states the location and nothing else',
    !!out.cached.text && !/[\u00b0\u2013]/.test(out.cached.text), out.cached.text);
  ok('cached: no temperature survives in the line',
    !/\d+\s*\u00b0/.test(String(out.cached.text)), out.cached.text);
  ok('cached: the row has exactly the text + the ↻ button',
    out.cached.children.length === 2 && /td-env-fresh-text/.test(out.cached.children[0]),
    JSON.stringify(out.cached.children));
  ok('cached: no temp span exists', !out.cached.tempsEl && !out.cached.anyTempSpan && !out.cached.sepDot);
  ok('cached: the ↻ button is hidden only by its own `hidden` flag (no live weather)',
    out.cached.btnHiddenAttr === true, String(out.cached.btnHiddenAttr));
  ok('cached: the ↻ button still lays out when unhidden (its rule survived)',
    // A flex item blockifies, so the computed display is 'flex' — what matters
    // is that it renders as the compact 20px pill the rule describes.
    out.cached.btnDisplayUnhidden
      && /flex/.test(String(out.cached.btnDisplayUnhidden.display))
      && out.cached.btnDisplayUnhidden.w === 20,
    JSON.stringify(out.cached.btnDisplayUnhidden));
  ok('no-forecast: the row still says so and names the place',
    /^No forecast yet \u00b7 /.test(String(out.noForecast.text)), out.noForecast.text);
  ok('multi-day: the row still states just the place',
    !!out.multiDay.text && !/[\u00b0\u2013]/.test(String(out.multiDay.text)), out.multiDay.text);
  ok('multi-day: no stranded temperature range', !out.multiDay.tempsEl && !out.multiDay.anyTempSpan);
  ok('the built stylesheet carries no temp-span rule any more', out.ruleLeft === false);

  await page.screenshot({ path: SHOT, fullPage: false });
  console.log('\nscreenshot: ' + SHOT);
  console.log(passed + ' passed, ' + failures.length + ' failed');
  failures.forEach((f) => console.log('  - ' + f));
  if (errors.length) console.log('PAGE ERRORS: ' + JSON.stringify(errors.slice(0, 4)));
  await browser.close();
  harness.kill();
  process.exit(failures.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
