'use strict';
/**
 * .freebuff/td-area-settle.cjs — what the Offline & freshness card + the tile
 * notice say BEFORE, DURING and AFTER a real map download, in the served app.
 *
 * User report: "just downloaded the map successfully but it says [Map area
 * … Partial / 'Map data incomplete offline — ~11 MB missing.'] that it is
 * partially downloaded", with the notice's action stuck disabled on
 * "🔎 Verifying… 633/633".
 *
 * The download is REAL (the page stores tiles in the shared tile cache), so the
 * reported states are the app's own.
 *
 * Run: node .freebuff/td-area-settle.cjs
 */
const { spawn } = require('child_process');
const path = require('path');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..');
const PORT = 4943;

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

/** Apply a Where shape (the picker's own write path: label + coords). */
const SET_WHERE = (arg) => {
  const st = window.__tripDesignerState;
  st.origin = arg.originLabel; st.originName = arg.originLabel;
  st.originLat = arg.oLat; st.originLon = arg.oLon;
  st.destination = arg.destLabel; st.destinationName = arg.destLabel;
  st.destinationLat = arg.dLat; st.destinationLon = arg.dLon;
  st.destinations = arg.destinations || [];
  st.distance = arg.distance || 0;
  if (typeof window.tdRefreshCacheReadiness === 'function') {
    window.tdRefreshCacheReadiness(document.getElementById('shell-canvas'));
  }
  return true;
};

/** One reading of every surface in the report. */
const READ = () => {
  const canvas = document.getElementById('shell-canvas');
  const txt = (sel) => {
    const el = canvas.querySelector(sel);
    return el ? String(el.textContent).replace(/\s+/g, ' ').trim() : null;
  };
  const notice = canvas.querySelector('#td-cache-readiness');
  const btn = canvas.querySelector('#td-cache-readiness-action');
  const chip = canvas.querySelector('[data-bind="td-off-map-state"]');
  const bbox = window.tdTripCacheBbox(canvas);
  return {
    chip: chip ? { state: chip.getAttribute('data-state'), label: String(chip.textContent).trim() } : null,
    sub: txt('[data-bind="td-off-map-sub"]'),
    verdict: txt('[data-bind="td-off-verdict"]'),
    lead: txt('[data-bind="td-off-lead"]'),
    noticeHidden: notice ? !!notice.hidden : null,
    warming: btn ? btn.getAttribute('data-td-warming') : null,
    btn: btn ? { hidden: !!btn.hidden, disabled: !!btn.disabled, label: String(btn.textContent).trim() } : null,
    sentence: txt('[data-bind="td-cache-readiness-text"]') + '|'
      + txt('[data-bind="td-cache-readiness-est"]') + '|' + txt('[data-bind="td-cache-readiness-suffix"]'),
    est: bbox ? window.tdCacheEstimate(bbox) : null,
  };
};

module.exports = { startHarness, launchAny, SET_WHERE, READ, PORT };

if (require.main === module) {
  (async () => {
    const harness = await startHarness();
    const browser = await launchAny();
    const page = await browser.newPage({ viewport: { width: 1440, height: 1100 } });
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e.message || e)));

    await page.goto('http://127.0.0.1:' + PORT + '/', { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => !!window.TRIPDESIGNER_TEMPLATE, null, { timeout: 40000 });
    await page.waitForFunction(() => !!document.getElementById('shell-canvas'), null, { timeout: 30000 });
    await page.evaluate(() => {
      const canvas = document.getElementById('shell-canvas');
      if (typeof window.globalMountTripDesignerView === 'function') {
        window.globalMountTripDesignerView(canvas, { locale: 'en' });
      }
    });
    await page.waitForTimeout(800);

    // The shape the user reported: a short trip, deep window, ~633 tiles.
    await page.evaluate(SET_WHERE, { originLabel: 'Start', oLat: 38.9838, oLon: -3.9305,
                                    destLabel: 'Camp', dLat: 38.9945, dLon: -3.86 });
    await page.waitForTimeout(2500);

    console.log('\nBEFORE the download');
    const before = await page.evaluate(READ);
    console.log('  ' + JSON.stringify(before, null, 2).replace(/\n/g, '\n  '));

    // Click the notice's Download for real.
    await page.evaluate(() => {
      const b = document.getElementById('shell-canvas').querySelector('#td-cache-readiness-action');
      if (b) b.click();
    });

    const seen = [];
    const t0 = Date.now();
    let last = null;
    while (Date.now() - t0 < 240000) {
      const r = await page.evaluate(READ);
      const key = JSON.stringify([r.chip && r.chip.state, r.noticeHidden, r.warming, r.btn && r.btn.label, r.btn && r.btn.disabled]);
      if (key !== last) { seen.push({ at: Date.now() - t0, key: key }); last = key; console.log('  t+' + (Date.now() - t0) + 'ms ' + key); }
      const settled = r.btn && !/Caching…|Verifying…/.test(r.btn.label) && !r.warming;
      if (settled && Date.now() - t0 > 3000) break;
      await page.waitForTimeout(400);
    }

    await page.waitForTimeout(2000);
    console.log('\nAFTER the download');
    const after = await page.evaluate(READ);
    console.log('  ' + JSON.stringify(after, null, 2).replace(/\n/g, '\n  '));

    // The truth, read directly.
    const truth = await page.evaluate(async () => {
      const bbox = window.tdTripCacheBbox(document.getElementById('shell-canvas'));
      const win = window.__fitZoomWindowForTest || null;
      const cov = await window.mapLeaflet.checkCacheCoverage(bbox, { tileId: 'osm', minZoom: 12, maxZoom: 16 });
      const area = await window.tdReadMapAreaForTest ? null : null;
      return { state: cov.state, cached: cov.cached, total: cov.total, missing: (cov.missingUrls || []).length, win: win };
    });
    console.log('\nDIRECT coverage read: ' + JSON.stringify(truth));

    console.log('\nTRANSITIONS: ' + seen.length);
    console.log('PAGE ERRORS: ' + (errors.length ? JSON.stringify(errors) : 'none'));

    await browser.close();
    harness.kill();
    process.exit(0);
  })().catch((e) => { console.error(e); process.exit(1); });
}
