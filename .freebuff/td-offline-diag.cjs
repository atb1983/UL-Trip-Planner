'use strict';
/**
 * .freebuff/td-offline-diag.cjs — the Offline & freshness card against a MANUAL
 * Where edit, in the served app (headless Chromium against public/).
 *
 * User report: "if this really working? when I change the Where section with
 * manual start and destination it doesn't seem to be updated. It does work when
 * I click calculate route. Also, because we do not apply zoom to fit we get
 * 'Area too large — zoom in or reduce distance'."
 *
 * Proven here, in the served bundle:
 *   1. the manual destination is part of the area (it never used to be: the
 *      resolver returned a [lat, lon] ARRAY and the caller read dest.lat)
 *   2. editing Where MOVES the area and re-measures the card (the reuse key
 *      read bbox.south on an array → one key for every area)
 *   3. a 160 km trip is priced in MB, not GB — and the Download action is
 *      offered instead of "Area too large"
 *   4. a short trip keeps the historical deep window (12–16)
 *   5. the download warms the SAME window the card priced
 *
 * Run: node .freebuff/td-offline-diag.cjs
 */
const { spawn } = require('child_process');
const path = require('path');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..');
const PORT = 4941;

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

/** Mount the designer, apply a Where shape, and read what the card says. */
const READ_WHERE = (arg) => {
  const canvas = document.getElementById('shell-canvas');
  document.querySelectorAll('.shared-modal-overlay').forEach((el) => el.remove());
  const st = window.__tripDesignerState;
  // A manual trip: start + end named places (the picker writes the coords).
  st.origin = arg.originLabel || 'Start';
  st.originName = st.origin;
  st.originLat = arg.oLat;
  st.originLon = arg.oLon;
  st.destination = arg.destLabel == null ? '' : arg.destLabel;
  st.destinationName = st.destination;
  if (arg.dLat !== undefined) { st.destinationLat = arg.dLat; st.destinationLon = arg.dLon; }
  st.destinations = arg.destinations || [];
  st.distance = arg.distance || 0;

  const readBbox = () => {
    const b = window.tdTripCacheBbox(canvas);
    if (!b) return null;
    const n = (v) => (typeof v === 'number' && isFinite(v) ? Math.round(v * 10000) / 10000 : null);
    return { s: n(b[0] != null ? b[0] : b.south), w: n(b[1] != null ? b[1] : b.west),
             n: n(b[2] != null ? b[2] : b.north), e: n(b[3] != null ? b[3] : b.east) };
  };
  const txt = (sel) => {
    const el = canvas.querySelector(sel);
    return el ? String(el.textContent).replace(/\s+/g, ' ').trim() : null;
  };
  const state = () => {
    const el = canvas.querySelector('[data-bind="td-off-map-state"]');
    return el ? { state: el.getAttribute('data-state'), label: String(el.textContent).trim() } : null;
  };

  if (typeof window.tdRefreshCacheReadiness === 'function') window.tdRefreshCacheReadiness(canvas);
  const bbox = readBbox();
  const est = bbox ? window.tdCacheEstimate(bbox) : null;
  // `immediate` is read in the same tick as the refresh (the re-measure); the
  // settled reading is taken by the caller after the probe lands.
  return {
    bbox: bbox,
    est: est,
    chipImmediate: state(),
    sub: txt('[data-bind="td-off-map-sub"]'),
    lead: txt('[data-bind="td-off-lead"]'),
    verdict: txt('[data-bind="td-off-verdict"]'),
    noticeHidden: (() => { const el = canvas.querySelector('#td-cache-readiness'); return el ? !!el.hidden : null; })(),
    noticeSentence: txt('[data-bind="td-cache-readiness-text"]') + '|'
      + txt('[data-bind="td-cache-readiness-est"]') + '|' + txt('[data-bind="td-cache-readiness-suffix"]'),
    download: (() => {
      const b = canvas.querySelector('#td-cache-readiness-action');
      return b ? { hidden: !!b.hidden, disabled: !!b.disabled, label: String(b.textContent).trim() } : null;
    })(),
  };
};

/** The settled reading: bbox / window / row chip once the probe has landed. */
const READ_SETTLED = () => {
  const canvas = document.getElementById('shell-canvas');
  const bb = window.tdTripCacheBbox(canvas);
  const txt = (sel) => {
    const el = canvas.querySelector(sel);
    return el ? String(el.textContent).replace(/\s+/g, ' ').trim() : null;
  };
  return {
    bbox: bb ? { s: bb[0], w: bb[1], n: bb[2], e: bb[3] } : null,
    est: bb ? window.tdCacheEstimate(bb) : null,
    chip: (() => {
      const el = canvas.querySelector('[data-bind="td-off-map-state"]');
      return el ? { state: el.getAttribute('data-state'), label: String(el.textContent).trim() } : null;
    })(),
    sub: txt('[data-bind="td-off-map-sub"]'),
    sentence: txt('[data-bind="td-cache-readiness-text"]') + ' '
      + txt('[data-bind="td-cache-readiness-est"]') + ' ' + txt('[data-bind="td-cache-readiness-suffix"]'),
  };
};

/** Click the notice's Download with the warm stubbed, and report the window it asked for. */
const WARM_WINDOW = () => {
  const canvas = document.getElementById('shell-canvas');
  const calls = [];
  window.mapLeaflet.warmTilesForBbox = function (bbox, opts) {
    calls.push({ bbox: bbox, minZoom: opts && opts.minZoom, maxZoom: opts && opts.maxZoom });
    return Promise.resolve({ attempted: 0, skipped: 0, failed: 0, cached: 0, total: 0, verified: 0 });
  };
  const btn = canvas.querySelector('#td-cache-readiness-action');
  if (btn) btn.click();
  const bbox = window.tdTripCacheBbox(canvas);
  return { calls: calls, priced: bbox ? window.tdCacheEstimate(bbox) : null };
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
  await page.evaluate(() => {
    const canvas = document.getElementById('shell-canvas');
    if (typeof window.globalMountTripDesignerView === 'function') {
      window.globalMountTripDesignerView(canvas, { locale: 'en' });
    }
  });
  await page.waitForTimeout(600);

  const long = { originLabel: 'Madrid', oLat: 40.4168, oLon: -3.7038,
                 destLabel: 'Ciudad Real', dLat: 38.9863, dLon: -3.9291 };
  const short = { originLabel: 'Start', oLat: 38.9838, oLon: -3.9305,
                  destLabel: 'Camp', dLat: 38.9945, dLon: -3.86 };

  // ── 1. A manual destination is part of the area ────────────────────────
  console.log('\n1. manual Where → the area spans start → destination');
  let a = await page.evaluate(READ_WHERE, long);
  ok('bbox exists', !!a.bbox, JSON.stringify(a.bbox));
  ok('destination inside the area (south edge reaches 38.9863)',
    a.bbox && a.bbox.s <= 38.9863 && a.bbox.n >= 40.4168, JSON.stringify(a.bbox));

  // ── 2. Editing Where MOVES the card ────────────────────────────────────
  console.log('\n2. editing the destination moves the card (re-measure, not reuse)');
  await page.waitForTimeout(1500);
  const before = await page.evaluate(READ_SETTLED);
  const moved = Object.assign({}, long, { destLabel: 'Bilbao', dLat: 43.2630, dLon: -2.9350 });
  const b = await page.evaluate(READ_WHERE, moved);
  ok('the area follows the new destination',
    b.bbox && b.bbox.n >= 43.2630 && before.bbox && before.bbox.n < 41,
    JSON.stringify({ before: before.bbox, after: b.bbox }));
  ok('the card re-measures rather than repainting the previous area',
    b.chipImmediate && b.chipImmediate.state === 'checking', JSON.stringify(b.chipImmediate));
  await page.waitForTimeout(1500);
  const afterMove = await page.evaluate(READ_SETTLED);
  ok('the priced area changes with the destination',
    before.est && afterMove.est && before.est.count !== afterMove.est.count,
    JSON.stringify({ before: before.est, after: afterMove.est }));
  ok('the row no longer reports the previous area\'s reading',
    afterMove.chip && afterMove.chip.state !== 'checking', JSON.stringify(afterMove.chip));

  // ── 3. A 160 km trip is priced in MB and stays downloadable ────────────
  console.log('\n3. a 160 km trip is not "Area too large"');
  await page.evaluate(READ_WHERE, long);
  await page.waitForTimeout(1500);
  const settledLong = await page.evaluate(READ_SETTLED);
  console.log('   ' + JSON.stringify(settledLong.est));
  ok('the 160 km area is priced in MB, not GB', settledLong.est && settledLong.est.kb < 102400,
    JSON.stringify(settledLong.est));
  ok('it is NOT flagged too large', settledLong.est && settledLong.est.tooLarge === false);
  ok('the row reports real coverage, not a parked Checking…',
    settledLong.chip && settledLong.chip.state !== 'checking', JSON.stringify(settledLong.chip));
  ok('no "Area too large" copy anywhere the user reads',
    !/too large/i.test(String(settledLong.sub)) && !/too large/i.test(settledLong.sentence),
    JSON.stringify({ sub: settledLong.sub, sentence: settledLong.sentence }));

  // ── 4. A short trip keeps the deep window ─────────────────────────────
  console.log('\n4. a short trip keeps the historical 12–16 window');
  await page.evaluate(READ_WHERE, short);
  await page.waitForTimeout(1200);
  const shortSettled = await page.evaluate(READ_SETTLED);
  ok('the short trip prices at 12–16',
    shortSettled.est && shortSettled.est.minZoom === 12 && shortSettled.est.maxZoom === 16,
    JSON.stringify(shortSettled.est));
  ok('the long trip prices lower, at levels that fit it',
    settledLong.est && shortSettled.est && settledLong.est.maxZoom < shortSettled.est.maxZoom,
    JSON.stringify({ short: shortSettled.est && [shortSettled.est.minZoom, shortSettled.est.maxZoom],
                     long: settledLong.est && [settledLong.est.minZoom, settledLong.est.maxZoom] }));

  // ── 5. A coordinate-string destination counts (the array bug) ─────────
  console.log('\n5. a "lat, lon" destination / stop is a point too');
  const strDest = await page.evaluate(READ_WHERE, {
    originLabel: 'Madrid', oLat: 40.4168, oLon: -3.7038, destLabel: '38.9863, -3.9291',
  });
  ok('a coordinate-string destination is inside the area',
    strDest.bbox && strDest.bbox.s <= 38.9863, JSON.stringify(strDest.bbox));
  const strStop = await page.evaluate(READ_WHERE, {
    originLabel: 'Madrid', oLat: 40.4168, oLon: -3.7038, destLabel: '', destinations: ['39.3901, -3.2106'],
  });
  ok('a coordinate-string stop is inside the area',
    strStop.bbox && strStop.bbox.s <= 39.3901, JSON.stringify(strStop.bbox));

  // ── 6. The download warms the window the card priced ──────────────────
  console.log('\n6. the download warms the SAME window the card priced');
  await page.evaluate(READ_WHERE, long);
  await page.waitForTimeout(1500);
  const warm = await page.evaluate(WARM_WINDOW);
  await page.waitForTimeout(300);
  ok('the warm ran', warm.calls.length === 1, JSON.stringify(warm.calls));
  ok('warm window === priced window',
    warm.calls.length === 1 && warm.priced
      && warm.calls[0].minZoom === warm.priced.minZoom && warm.calls[0].maxZoom === warm.priced.maxZoom,
    JSON.stringify({ warm: warm.calls[0] && [warm.calls[0].minZoom, warm.calls[0].maxZoom],
                     priced: warm.priced && [warm.priced.minZoom, warm.priced.maxZoom] }));
  ok('the warm window is not the fixed 12–16 for a 160 km trip',
    warm.calls.length === 1 && !(warm.calls[0].minZoom === 12 && warm.calls[0].maxZoom === 16),
    JSON.stringify(warm.calls[0] && [warm.calls[0].minZoom, warm.calls[0].maxZoom]));

  console.log('\n' + passed + ' passed, ' + failures.length + ' failed');
  failures.forEach((f) => console.log('  - ' + f));
  if (errors.length) console.log('PAGE ERRORS: ' + JSON.stringify(errors.slice(0, 5)));
  await browser.close();
  harness.kill();
  process.exit(failures.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
