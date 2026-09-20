'use strict';
/**
 * .freebuff/td-cache-truth.cjs — after a trip-area download, what does the card
 * say? (Served public/ bundle, headless Chromium, REAL tile fetches.)
 *
 * User report: "just downloaded the map successfully but it says ... that it is
 * partially downloaded" — the Offline & freshness Map row reads `Partial` with
 * the notice sentence "Map data incomplete offline — ~11 MB missing." while the
 * notice's own button sits on a disabled "🔎 Verifying… 633/633".
 *
 * Three questions this answers with numbers instead of guesses:
 *   1. does the warm converge (attempted / failed / verified, and the coverage
 *      the app's own reader reports afterwards)?
 *   2. is the row's `Partial` a REAL coverage gap, or a bookkeeping mismatch
 *      (a different tile id / window than the warm stored)?
 *   3. does the notice return to a usable state, and does the missing-size
 *      sentence quote the missing share or the whole area?
 *
 * Run: node .freebuff/td-cache-truth.cjs
 */
const { spawn } = require('child_process');
const path = require('path');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..');
const PORT = 4971;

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

/** Seat a small manual trip on the designer and read the card's own numbers. */
const SEAT = (arg) => {
  document.querySelectorAll('.shared-modal-overlay').forEach((el) => el.remove());
  const canvas = document.getElementById('shell-canvas');
  const st = window.__tripDesignerState;
  st.origin = 'Start';
  st.originName = 'Start';
  st.originLat = arg.oLat;
  st.originLon = arg.oLon;
  st.destination = 'End';
  st.destinationName = 'End';
  st.destinationLat = arg.dLat;
  st.destinationLon = arg.dLon;
  st.destinations = [];
  st.distance = arg.distance;
  if (typeof window.tdRefreshCacheReadiness === 'function') window.tdRefreshCacheReadiness(canvas);
  const bbox = window.tdTripCacheBbox(canvas);
  return {
    bbox: bbox,
    est: bbox ? window.tdCacheEstimate(bbox) : null,
    activeTile: window.mapLeaflet.activeTileId ? window.mapLeaflet.activeTileId() : null,
  };
};

/** Everything the user can see on the map row + the notice, plus the button. */
const READ = () => {
  const canvas = document.getElementById('shell-canvas');
  const txt = (sel) => {
    const el = canvas.querySelector(sel);
    return el ? String(el.textContent).replace(/\s+/g, ' ').trim() : null;
  };
  const btn = canvas.querySelector('#td-cache-readiness-action');
  const chip = canvas.querySelector('[data-bind="td-off-map-state"]');
  const notice = canvas.querySelector('#td-cache-readiness');
  return {
    chip: chip ? { state: chip.getAttribute('data-state'), label: String(chip.textContent).trim() } : null,
    sub: txt('[data-bind="td-off-map-sub"]'),
    verdict: txt('[data-bind="td-off-verdict"]'),
    lead: txt('[data-bind="td-off-lead"]'),
    noticeHidden: notice ? !!notice.hidden : null,
    sentence: txt('[data-bind="td-cache-readiness-text"]') + '|'
      + txt('[data-bind="td-cache-readiness-est"]') + '|'
      + txt('[data-bind="td-cache-readiness-suffix"]'),
    button: btn ? { hidden: !!btn.hidden, disabled: !!btn.disabled, label: String(btn.textContent).trim() } : null,
  };
};

/** The app's own coverage read, at the window the app derives for this area. */
const COVERAGE = () => {
  const canvas = document.getElementById('shell-canvas');
  const bbox = window.tdTripCacheBbox(canvas);
  const win = window.tdCacheEstimate(bbox);
  return window.mapLeaflet.checkCacheCoverage(bbox, {
    tileId: 'osm', minZoom: win.minZoom, maxZoom: win.maxZoom,
  }).then((cov) => ({
    state: cov.state, cached: cov.cached, total: cov.total,
    missing: (cov.missingUrls || []).length,
    sample: (cov.missingUrls || []).slice(0, 3),
    window: { minZoom: win.minZoom, maxZoom: win.maxZoom },
  }));
};

async function main() {
  const child = await startHarness();
  const browser = await launchAny();
  const page = await browser.newPage({ viewport: { width: 1440, height: 1100 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e.message || e)));
  const out = {};

  try {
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

    // ── A small manual trip: Madrid city centre → 3 km away ───────────────
    out.seated = await page.evaluate(SEAT, {
      oLat: 40.4168, oLon: -3.7038, dLat: 40.4432, dLon: -3.7038, distance: 3,
    });
    await page.waitForTimeout(2500);
    out.beforeDownload = await page.evaluate(READ);
    out.coverageBefore = await page.evaluate(COVERAGE);

    // ── Click the notice's Download for real ──────────────────────────────
    const clicked = await page.evaluate(() => {
      const canvas = document.getElementById('shell-canvas');
      const b = canvas.querySelector('#td-cache-readiness-action');
      if (!b || b.hidden || b.disabled) return false;
      b.click();
      return true;
    });
    out.clicked = clicked;
    // The warm reports progress through the button; capture the last label.
    let lastLabel = null;
    for (let i = 0; i < 120; i++) {
      const cur = await page.evaluate(() => {
        const canvas = document.getElementById('shell-canvas');
        const b = canvas.querySelector('#td-cache-readiness-action');
        const toast = document.getElementById('app-toast');
        return {
          label: b ? String(b.textContent).trim() : null,
          disabled: b ? !!b.disabled : null,
          toast: toast ? String(toast.textContent).trim() : null,
        };
      });
      if (cur.label && cur.label !== lastLabel) lastLabel = cur.label;
      if (cur.toast) out.toast = cur.toast;
      // Settled: the button is usable again (or gone) AND the toast announced.
      if (cur.disabled === false && out.toast) break;
      await page.waitForTimeout(500);
    }
    out.lastProgressLabel = lastLabel;
    await page.waitForTimeout(1500);

    out.afterDownload = await page.evaluate(READ);
    out.coverageAfter = await page.evaluate(COVERAGE);

    // ── Is the row's answer still there after a re-render (the card's own
    //    re-measure path, which is what a Where edit triggers)? ────────────
    out.afterRerender = await page.evaluate(() => {
      const canvas = document.getElementById('shell-canvas');
      if (typeof window.tdRefreshCacheReadiness === 'function') window.tdRefreshCacheReadiness(canvas);
      return true;
    });
    await page.waitForTimeout(2500);
    out.rerendered = await page.evaluate(READ);

    out.errors = errors;
  } finally {
    await browser.close();
    child.kill('SIGTERM');
  }

  console.log(JSON.stringify(out, null, 2));
}

main().catch((e) => { console.error('harness crashed:', e); process.exit(2); });
