'use strict';
/**
 * .freebuff/viewer-scenarios.cjs — the two view-only scenarios of the Map panel,
 * driven in the REAL built app (headless Chromium).
 *
 * User request: "Mapview - view only has 2 sub modes or scenarios. scenario 1)
 * mapview, view only with loaded route — we show it as it is now. scenario 2) no
 * route loaded, just the mapview — the activity pill should be hidden, and export
 * or download, and the map options should be hidden too; the search should work."
 *
 * So: a route viewer keeps the activity label + the ⋮ menu (its route actions)
 * and every reader control; a bare viewer keeps the basemap picker but loses the
 * route's chrome; and the sidebar search FLIES the map in both — it was wired
 * below the viewer return, i.e. a visible box that did nothing. A viewer's
 * lookup must not adopt the place either (the header keeps naming what it was
 * handed).
 *
 * Run: node .freebuff/viewer-scenarios.cjs   (exit 0 = all checks pass)
 */
const { spawn } = require('child_process');
const path = require('path');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..');
const PORT = 4961;
const PLACES = [
  { lat: 40.02, lon: -3.02, name: 'Rio mirador', pointType: 'water' },
  { lat: 40.03, lon: -3.03, name: 'Casa rural', pointType: 'camp' },
];
const ROUTE_WPS = [
  { lat: 40.0, lon: -3.0, name: 'Trailhead', type: 'origin' },
  { lat: 40.02, lon: -3.02, name: 'Water cache', pointType: 'water' },
  { lat: 40.4, lon: -3.4, name: 'Roadhead', type: 'dest' },
];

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

const checks = [];
const ok = (n, p, d) => checks.push({ n, p: !!p, d: d === undefined ? '' : String(d) });

/** Mount the Map panel in a viewer, wait for the sidebar, report the chrome. */
async function mountViewer(page, props) {
  return page.evaluate(async (p) => {
    const insp = window.globalRightInspector;
    if (typeof window.globalIsPluginEnabled === 'function') window.globalIsPluginEnabled = function () { return true; };
    const registered = insp && typeof insp.getPanel === 'function' ? !!insp.getPanel('map') : false;
    if (!registered && window.MapPanel) {
      try { insp.registerPanel('map', window.MapPanel); } catch (_) {}
    }
    try { insp.mountPanel('map', p, { fullscreen: true }); } catch (e) { return { error: String((e && e.message) || e) }; }
    for (let i = 0; i < 60; i++) {
      const host = document.getElementById('map-inline-container');
      if (host && host.querySelector('.leaflet-container') && document.getElementById('mp-search')) break;
      await new Promise((r) => setTimeout(r, 100));
    }
    const q = (sel) => !!document.querySelector(sel);
    const header = document.querySelector('.mp-header-sub');
    return {
      readOnlyBadge: !!document.querySelector('.mp-viewonly'),
      activityPill: q('#mp-activity-pill'),
      moreWrap: q('#mp-more-wrap'),
      morePopover: q('#mp-more-popover'),
      tilePill: q('#mp-tile-pill'),
      tilePopover: q('#mp-tile-popover'),
      search: q('#mp-search'),
      searchGo: q('#mp-search-go'),
      exportItem: q('[data-action="export-route"]'),
      downloadItem: q('[data-action="download-map"]'),
      headerSub: header ? String(header.textContent).replace(/\s+/g, ' ').trim() : null,
      mapReady: !!(window.mapLeaflet && window.mapLeaflet.mapInstance),
    };
  }, props);
}

/** A viewer opens with the sidebar FOLDED to its 45px rail, so the search box
 *  is off-screen until the grip expands it (that is the viewer's own contract).
 *  Returns whether it had to expand (and whether the grip actually did). */
async function ensureSidebarOpen(page) {
  const folded = await page.evaluate(() => {
    const body = document.querySelector('.mp-body');
    return !!body && body.classList.contains('mp-body--collapsed');
  });
  if (!folded) return { folded: false, expanded: true };
  await page.click('#mp-sidebar-toggle');
  await page.waitForTimeout(300);
  const expanded = await page.evaluate(() => {
    const body = document.querySelector('.mp-body');
    const grip = document.getElementById('mp-sidebar-toggle');
    return !!body && !body.classList.contains('mp-body--collapsed')
      && !!grip && grip.getAttribute('aria-expanded') === 'true';
  });
  return { folded: true, expanded: expanded };
}

/** Type coordinates into the box, press the requested gesture, read the map. */
async function runSearch(page, gesture, coords) {
  const query = coords || '40.4168, -3.7038';
  const before = await page.evaluate(() => {
    const mi = window.mapLeaflet && window.mapLeaflet.mapInstance;
    const c = mi && typeof mi.getCenter === 'function' ? mi.getCenter() : null;
    return { lat: c ? c.lat : null, lng: c ? c.lng : null };
  });
  await page.fill('#mp-search', query);
  if (gesture === 'enter') await page.press('#mp-search', 'Enter');
  else await page.click('#mp-search-go');
  await page.waitForTimeout(2200);   // flyTo animates (~1.5s)
  return page.evaluate((b) => {
    const mi = window.mapLeaflet && window.mapLeaflet.mapInstance;
    const c = mi && typeof mi.getCenter === 'function' ? mi.getCenter() : null;
    const header = document.querySelector('.mp-header-sub');
    return {
      before: b,
      lat: c ? c.lat : null,
      lng: c ? c.lng : null,
      zoom: mi && typeof mi.getZoom === 'function' ? mi.getZoom() : null,
      headerSub: header ? String(header.textContent).replace(/\s+/g, ' ').trim() : null,
      inputValue: (document.getElementById('mp-search') || {}).value,
    };
  }, before);
}

(async () => {
  const harness = await startHarness();
  const browser = await launchAny();
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e.message || e)));

  await page.goto('http://127.0.0.1:' + PORT + '/', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => !!window.globalRightInspector, null, { timeout: 40000 });
  await page.evaluate(() => {
    try { window.globalCloseSharedModal('smc-server-error'); } catch (_) {}
    document.querySelectorAll('.shared-modal-overlay').forEach((el) => el.remove());
  });
  await page.waitForTimeout(200);

  // ── Scenario 1: a viewer holding a ROUTE (unchanged) ──
  const routeView = await mountViewer(page, { readOnly: true, routeId: 'r-viewer', routeName: 'Lakes loop', waypoints: ROUTE_WPS });
  console.log('ROUTE VIEWER ' + JSON.stringify(routeView));
  ok('scenario 1 mounts as a read-only route viewer with a live map',
    routeView.mapReady && routeView.readOnlyBadge, JSON.stringify(routeView));
  ok('scenario 1 keeps the activity label',
    routeView.activityPill === true, String(routeView.activityPill));
  ok('scenario 1 keeps the ⋮ menu with its route actions',
    routeView.moreWrap && routeView.morePopover && routeView.exportItem && routeView.downloadItem,
    JSON.stringify(routeView));
  ok('scenario 1 keeps the basemap picker and the search box',
    routeView.tilePill && routeView.search && routeView.searchGo, JSON.stringify(routeView));
  const routeGrip = await ensureSidebarOpen(page);
  ok('scenario 1: the folded sidebar expands on the grip (the search box lives inside it)',
    routeGrip.expanded, JSON.stringify(routeGrip));
  const routeSearch = await runSearch(page, 'enter');
  console.log('ROUTE SEARCH ' + JSON.stringify(routeSearch));
  ok('scenario 1: Enter in the search box flies the map to the place',
    routeSearch.lat !== null && Math.abs(routeSearch.lat - 40.4168) < 0.01
      && Math.abs(routeSearch.lng + 3.7038) < 0.01,
    JSON.stringify(routeSearch));
  ok('...and the field is cleared for the next lookup',
    routeSearch.inputValue === '', String(routeSearch.inputValue));

  // ── Scenario 2: a viewer with NO route — the map and nothing about a route ──
  const bareView = await mountViewer(page, { readOnly: true, name: 'Saved Place', waypoints: PLACES });
  console.log('BARE VIEWER ' + JSON.stringify(bareView));
  ok('scenario 2 mounts as a read-only viewer with a live map',
    bareView.mapReady && bareView.readOnlyBadge, JSON.stringify(bareView));
  ok('scenario 2 hides the activity label (nothing for it to describe)',
    bareView.activityPill === false, String(bareView.activityPill));
  ok('scenario 2 hides the ⋮ menu (every item in it is a route action)',
    bareView.moreWrap === false && bareView.morePopover === false, JSON.stringify(bareView));
  ok('"...so Export and Download map are gone with it"',
    bareView.exportItem === false && bareView.downloadItem === false, JSON.stringify(bareView));
  ok('scenario 2 keeps the basemap picker (a map option)',
    bareView.tilePill === true && bareView.tilePopover === true, JSON.stringify(bareView));
  ok('scenario 2 keeps the search box and its GO button',
    bareView.search === true && bareView.searchGo === true, JSON.stringify(bareView));

  const headerBefore = bareView.headerSub;
  const bareGrip = await ensureSidebarOpen(page);
  ok('scenario 2: the folded sidebar expands on the grip too',
    bareGrip.expanded, JSON.stringify(bareGrip));
  const bareEnter = await runSearch(page, 'enter');
  console.log('BARE SEARCH (Enter) ' + JSON.stringify(bareEnter));
  ok('scenario 2: Enter in the search box flies the map to the place',
    bareEnter.lat !== null && Math.abs(bareEnter.lat - 40.4168) < 0.01
      && Math.abs(bareEnter.lng + 3.7038) < 0.01,
    JSON.stringify(bareEnter));
  ok('...and the viewer does NOT adopt the result as its own place (the header still names it)',
    bareEnter.headerSub === headerBefore, JSON.stringify([headerBefore, bareEnter.headerSub]));
  // A DIFFERENT place, so "GO ran the same lookup" cannot be satisfied by the
  // map simply staying where the Enter search left it.
  const bareGo = await runSearch(page, 'go', '41.3874, 2.1686');
  console.log('BARE SEARCH (GO) ' + JSON.stringify(bareGo));
  ok('...and the GO button runs the SAME lookup (two gestures, one path)',
    bareGo.lat !== null && Math.abs(bareGo.lat - 41.3874) < 0.01
      && Math.abs(bareGo.lng - 2.1686) < 0.01,
    JSON.stringify(bareGo));

  await browser.close();
  harness.kill();

  const failed = checks.filter((c) => !c.p);
  console.log('\n── view-only scenarios ──');
  for (const c of checks) console.log((c.p ? '  ✓ ' : '  ✗ ') + c.n + (c.p ? '' : '  → ' + c.d));
  if (errors.length) console.log('  page errors: ' + JSON.stringify(errors.slice(0, 4)));
  console.log('\n' + (checks.length - failed.length) + '/' + checks.length + ' checks passed');
  process.exit(failed.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
