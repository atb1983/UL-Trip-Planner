'use strict';
/**
 * .freebuff/sr-cache-already-stored.cjs — the Saved Routes "Download map" CTA
 * when the tile cache ALREADY holds the whole area (user report, headless
 * Chromium against the real built app).
 *
 * The report:
 *   [offline-map] download start … storedBefore: false
 *   [tile-cache] coverage read {"cached":834,"missing":0,"total":834}
 *   [tile-cache] warm done {"attempted":0,"skipped":834,"verified":834,"verifiedAll":true,"coverage":100}
 *   [offline-map] download verdict: FAILED (panel.savedRoutes.cacheFailed)
 * …and the control kept saying Retry forever, for an area that was 100%
 * available offline.
 *
 * The SW tile cache is shared with ordinary browsing, so "every tile is already
 * cached" is a normal state — and the CTA is marker-gated (`hasDownloadMarker`),
 * so without a recorded download it still offers "Download map". This harness
 * recreates exactly that: warm the tiles THROUGH THE SEAM (no CTA, so no marker),
 * then press the CTA and check the verdict + the record it leaves behind.
 *
 * Run: node .freebuff/sr-cache-already-stored.cjs   (exit 0 = all checks pass)
 */
const { spawn } = require('child_process');
const path = require('path');
const fs = require('fs');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..');
const PORT = 4983;
const ROUTE_ID = 'sr-already';
const WPS = [
  { lat: 40.0, lon: -3.0, name: 'Trailhead', type: 'origin' },
  { lat: 40.004, lon: -3.004, name: 'Roadhead', type: 'dest' },
];
const SEED_ROUTE = {
  id: ROUTE_ID,
  name: 'Already stored',
  activity: 'hiking',
  transportMode: 'walk',
  distance: 0.6,
  duration: 600,
  waypoints: WPS,
  // A deliberately tight window (zoom 12 only): a handful of tiles, no marker.
  mapCacheZoomMin: 12,
  mapCacheZoomMax: 12,
};

async function launchAny() {
  const cached = '/Users/alex/Library/Caches/ms-playwright/chromium-1234/chrome-mac-arm64/'
    + 'Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing';
  const tries = [];
  if (fs.existsSync(cached)) tries.push({ executablePath: cached });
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

const checks = [];
const ok = (n, p, d) => checks.push({ n, p: !!p, d: d === undefined ? '' : String(d) });
const CTA = () => {
  const btn = document.getElementById('sr-cache-btn');
  if (!btn) return { present: false };
  const label = btn.querySelector('[data-cache-label]');
  const hint = btn.querySelector('[data-cache-hint]');
  return {
    present: true,
    label: label ? String(label.textContent).trim() : null,
    hint: hint ? String(hint.textContent).trim() : null,
    state: btn.getAttribute('data-cache-state'),
    title: btn.getAttribute('title'),
  };
};

(async () => {
  const harness = await startHarness();
  const browser = await launchAny();
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  const errors = [];
  const logs = [];
  page.on('pageerror', (e) => errors.push(String(e.message || e)));
  page.on('console', (m) => logs.push(String(m.text())));

  await page.goto('http://127.0.0.1:' + PORT + '/', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => !!window.globalRightInspector, null, { timeout: 40000 });
  await page.evaluate((route) => {
    try { window.globalCloseSharedModal('smc-server-error'); } catch (_) {}
    document.querySelectorAll('.shared-modal-overlay').forEach((el) => el.remove());
    window.localStorage.setItem('td_saved_routes', JSON.stringify([route]));
  }, SEED_ROUTE);
  await page.waitForTimeout(200);

  // ── Put the tiles in the cache WITHOUT going through the CTA ──
  // Ordinary map browsing stores tiles the same way; no download marker is
  // recorded, which is what makes the CTA offer "Download map" for an area that
  // is already offline.
  const prewarm = await page.evaluate(async ([route, wps]) => {
    const seam = window.mapLeaflet;
    if (!seam || typeof seam.warmRouteTiles !== 'function') return { error: 'no warm seam' };
    const opts = {
      tileId: 'osm', minZoom: 12, maxZoom: 12, maxTiles: 2000,
      waypoints: wps,
    };
    let result = null;
    try {
      result = await seam.warmRouteTiles(Object.assign({}, route, { waypoints: wps }), opts);
    } catch (e) { return { error: String((e && e.message) || e) }; }
    return result ? {
      attempted: result.attempted, missing: result.skipped, total: result.total,
      coverage: result.coverage, verified: result.verified, verifiedAll: result.verifiedAll,
    } : { error: 'no result' };
  }, [SEED_ROUTE, WPS]);
  console.log('PREWARM ' + JSON.stringify(prewarm));
  ok('the tiles are in the shared cache before the CTA is pressed (no marker)',
    !!(prewarm && prewarm.verified > 0 && prewarm.total >= prewarm.verified), JSON.stringify(prewarm));
  ok('...and the route still has NO download marker, so the CTA offers a download',
    !(await page.evaluate((id) => {
      const routes = (window.SavedRoutesPanel && typeof window.SavedRoutesPanel.getRoutes === 'function')
        ? window.SavedRoutesPanel.getRoutes() : [];
      const r = routes.filter((x) => String(x.id) === String(id))[0];
      return !!(r && r.mapCachedAt);
    }, ROUTE_ID)),
    'mapCachedAt is unset');

  // ── Mount Saved Routes on that route and press the CTA ──
  const mount = await page.evaluate(async ([wps, RID]) => {
    const insp = window.globalRightInspector;
    if (typeof window.globalIsPluginEnabled === 'function') window.globalIsPluginEnabled = function () { return true; };
    if (typeof window.globalShowPanel !== 'function') return { error: 'no globalShowPanel' };
    window.globalShowPanel('saved-routes', { routeId: RID });
    for (let i = 0; i < 80; i++) {
      if (document.getElementById('sr-cache-btn')) break;
      await new Promise((r) => setTimeout(r, 100));
    }
    return { btn: !!document.getElementById('sr-cache-btn'), insp: !!insp, wps: wps.length };
  }, [WPS, ROUTE_ID]);
  console.log('MOUNT ' + JSON.stringify(mount));
  ok('the Saved Routes CTA is on screen for the route', mount.btn === true, JSON.stringify(mount));

  await page.waitForTimeout(1200);
  const before = await page.evaluate(CTA);
  console.log('CTA BEFORE ' + JSON.stringify(before));
  ok('the CTA offers a download (no marker) with its price in the sub-line',
    !!(before && before.present && /Download/i.test(before.label || '')), JSON.stringify(before));

  logs.length = 0;
  await page.click('#sr-cache-btn');
  await page.waitForTimeout(7000);
  const after = await page.evaluate(CTA);
  const flow = logs.filter((l) => /\[offline-map\]|\[tile-cache\]/.test(l));
  console.log('CTA AFTER ' + JSON.stringify(after));
  console.log('FLOW LOGS ' + JSON.stringify(flow, null, 1));

  ok('pressing it reaches the warm (the flow narrates itself)',
    flow.some((l) => /download start/.test(l)), JSON.stringify(flow.slice(0, 2)));
  ok('the warm finds every tile already cached — nothing to fetch',
    flow.some((l) => /"attempted":0/.test(l)), JSON.stringify(flow.filter((l) => /warm done/.test(l))));
  ok('...and it is NOT reported as a failure', !flow.some((l) => /verdict: FAILED/.test(l)),
    JSON.stringify(flow.filter((l) => /verdict/.test(l))));
  ok('...it reports success, naming why nothing was fetched',
    flow.some((l) => /verdict: OK \(nothing to fetch/.test(l)),
    JSON.stringify(flow.filter((l) => /verdict/.test(l))));
  ok('the control ends on Cached, not on Retry',
    !!(after && after.state === 'cached' && /Cached/i.test(after.label || '')), JSON.stringify(after));
  ok('...and no failure reason is left on it',
    !!(after && !/Retry|Could not cache/i.test(String(after.label || '') + String(after.title || ''))),
    JSON.stringify(after));

  const recorded = await page.evaluate((id) => {
    const routes = (window.SavedRoutesPanel && typeof window.SavedRoutesPanel.getRoutes === 'function')
      ? window.SavedRoutesPanel.getRoutes() : [];
    const r = routes.filter((x) => String(x.id) === String(id))[0] || null;
    return r ? {
      id: r.id, mapCachedAt: r.mapCachedAt || null, tileId: r.mapCacheTileId || null,
      zoomMin: r.mapCacheZoomMin, zoomMax: r.mapCacheZoomMax,
    } : null;
  }, ROUTE_ID);
  console.log('ROUTE RECORD ' + JSON.stringify(recorded));
  ok('the route records the download it was missing (the state self-heals)',
    !!(recorded && recorded.mapCachedAt), JSON.stringify(recorded));
  ok('...with the window that was warmed, so every surface measures the same tiles',
    !!(recorded && recorded.zoomMin === 12 && recorded.zoomMax === 12), JSON.stringify(recorded));
  ok('no page errors', errors.length === 0, JSON.stringify(errors.slice(0, 3)));

  console.log('');
  let failed = 0;
  for (const c of checks) {
    if (!c.p) failed++;
    console.log('  ' + (c.p ? '\u2713' : '\u2717') + ' ' + c.n + (c.d ? '  [' + c.d + ']' : ''));
  }
  console.log('\n' + (checks.length - failed) + '/' + checks.length + ' checks passed');
  await browser.close();
  harness.kill();
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error('HARNESS ERROR', e); process.exit(1); });
