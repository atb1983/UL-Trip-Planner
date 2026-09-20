'use strict';
/**
 * .freebuff/viewer-pois.cjs — what a VIEW-ONLY map actually shows.
 *
 * User report: "Map view - view only, on the POI tab or mapview the pois are not
 * shown."
 *
 * This probe seeds a saved route that carries BOTH routing stops and TAGGED
 * places (pointType), then opens the read-only map through the real seams and
 * reads what the panel really rendered:
 *   • the routing/stops rows and the POI rows in the sidebar,
 *   • the POI count badge,
 *   • whether the list is hidden because the remembered "markers off"
 *     preference is in play,
 *   • how many markers are on the map and what each one is (POI pin vs stop).
 *
 * Run: node .freebuff/viewer-pois.cjs
 */
const { spawn } = require('child_process');
const path = require('path');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..');
const PORT = 4921;

async function launchAny() {
  const tries = [
    {},
    { channel: 'msedge' },
    { channel: 'chrome' },
    { executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe' },
    { executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe' },
  ];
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

/* Everything the panel rendered, as the user meets it. */
const READ_PANEL = () => {
  const slot = document.querySelector('#shell-inspector');
  const q = (sel) => (slot ? slot.querySelector(sel) : null);
  const rows = (sel) => Array.prototype.slice.call(slot ? slot.querySelectorAll(sel) : []);
  const poiList = q('#mp-poi-list');
  const stopsList = q('#mp-route-stops');
  const map = window.mapLeaflet ? window.mapLeaflet.mapInstance : null;
  const poiMarkers = map && map._mpPoiGroup ? map._mpPoiGroup.getLayers().length : -1;
  const wpMarkers = map && map._mpWpGroup ? map._mpWpGroup.getLayers().length : -1;
  const icons = [];
  if (map && map._mpWpGroup) {
    map._mpWpGroup.eachLayer((l) => {
      const el = l && l.getElement ? l.getElement() : null;
      icons.push(el ? String(el.textContent || '').trim().slice(0, 4) : '?');
    });
  }
  return {
    panelId: window.globalRightInspector ? window.globalRightInspector._activePanelId : null,
    viewOnlyBadge: !!q('.mp-viewonly'),
    readonlyClass: !!(slot && slot.querySelector('.mp-readonly-mode')),
    poiTabPresent: !!q('[data-mp-tab="pois"], #mp-tab-pois'),
    poiCount: q('#mp-pois-count') ? String(q('#mp-pois-count').textContent).trim() : null,
    poiListDisplay: poiList ? (poiList.style ? poiList.style.display : '') : 'n/a',
    poiRowNames: rows('#mp-poi-list .mp-poi-name').map((e) => String(e.textContent).trim()),
    poiEmpty: !!q('#mp-poi-list .mp-empty-title'),
    stopRowNames: rows('#mp-route-stops .mp-poi-name, #mp-route-stops .mp-wp-name')
      .map((e) => String(e.textContent).trim()),
    stopsEmpty: !!q('#mp-route-stops .mp-empty-title'),
    hiddenNoteShown: (function () {
      const n = q('#mp-poi-hidden-note');
      return !!(n && n.hidden !== true);
    })(),
    togglePois: q('#mp-toggle-pois')
      ? { present: true, pressed: q('#mp-toggle-pois').getAttribute('aria-pressed') }
      : { present: false, pressed: null },
    poiMarkers,
    wpMarkers,
    markerIcons: icons
  };
};

const ROUTE = {
  id: 'viewer-poi-route',
  name: 'Viewer POI Route',
  activity: 'hiking',
  transportMode: 'walk',
  distance: 12.4,
  duration: 5400,
  waypoints: [
    { name: 'Trailhead', lat: 39.00, lon: -3.90 },
    // Two TAGGED places — a viewer must list these as POIs.
    { name: 'Fuente del Roble', lat: 39.12, lon: -3.86, pointType: 'water' },
    { name: 'Refugio Viejo', lat: 39.24, lon: -3.80, pointType: 'camp' },
    { name: 'Summit', lat: 39.40, lon: -3.70 }
  ],
  routeFeature: {
    type: 'Feature',
    geometry: {
      type: 'LineString',
      coordinates: [[-3.90, 39.00], [-3.86, 39.12], [-3.80, 39.24], [-3.70, 39.40]]
    },
    properties: { way_points: [0, 1, 2, 3] }
  }
};

(async () => {
  const harness = await startHarness();
  const browser = await launchAny();
  const page = await browser.newPage({ viewport: { width: 1440, height: 980 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e.message || e)));

  await page.goto('http://127.0.0.1:' + PORT + '/', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => !!window.mapLeaflet && !!window.RouteUiHelpers, null, { timeout: 40000 });
  await page.evaluate(() => { window.globalIsPluginEnabled = function () { return true; }; });
  await page.evaluate(() => {
    document.querySelectorAll('.shared-modal-overlay').forEach((el) => el.remove());
  });

  // Seed the saved route + a trip draft associated with it.
  await page.evaluate((route) => {
    const draft = {
      origin: 'Trailhead', originName: 'Trailhead', originLat: 39.0, originLon: -3.9,
      destination: 'Summit', destinationName: 'Summit',
      destinationLat: 39.4, destinationLon: -3.7,
      activity: 'hike', crew: 'solo', startDate: '2026-07-10', durationDays: 1,
      distance: 12.4, packWeight: 8, tripName: 'Viewer POI Trip',
      routeId: route.id, routeName: route.name,
      mission_deployed_at: new Date().toISOString()
    };
    try {
      localStorage.setItem('td_saved_routes', JSON.stringify([route]));
      localStorage.setItem('td_shell_designer_draft', JSON.stringify(draft));
      localStorage.removeItem('td_wp_checkins');
      localStorage.removeItem('td_map_pois_visible');
    } catch (e) { /* the reads below would show it */ }
  }, ROUTE);
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => !!window.mapLeaflet && !!window.RouteUiHelpers, null, { timeout: 40000 });
  await page.evaluate(() => { window.globalIsPluginEnabled = function () { return true; }; });
  await page.evaluate(() => {
    document.querySelectorAll('.shared-modal-overlay').forEach((el) => el.remove());
  });

  const checks = [];
  const ok = (name, pass, detail) => { checks.push({ name, pass: !!pass, detail: detail || '' }); };

  // ── A. The Active Trip's "Open full map" (the view-only drill-in) ────
  const aOpened = await page.evaluate(() => {
    try {
      if (typeof window.globalOpenActiveTripMap === 'function') return window.globalOpenActiveTripMap() !== false;
    } catch (e) { return 'threw: ' + e.message; }
    return 'no opener';
  });
  await page.waitForTimeout(2500);
  const A = await page.evaluate(READ_PANEL);
  console.log('\n── A. Active Trip "Open full map" (view only) ──');
  console.log(JSON.stringify(A, null, 2));
  ok('A: the viewer mounted the map panel readonly', A.panelId === 'map' && A.readonlyClass,
    'panel=' + A.panelId + ' readonly=' + A.readonlyClass + ' opened=' + aOpened);
  ok('A: the POI tab lists the two tagged places',
    A.poiRowNames.length === 2 && /Fuente|Refugio/.test(A.poiRowNames.join(' ')),
    JSON.stringify(A.poiRowNames));

  // ── B. The shared reference-location seam (Favourites / Discovery) ──
  await page.evaluate(() => { try { window.globalRightInspector.close(); } catch (e) {} });
  await page.waitForTimeout(600);
  const bOpened = await page.evaluate(() => {
    const pts = [
      { name: 'Fuente del Roble', lat: 39.12, lon: -3.86, pointType: 'water' },
      { name: 'Refugio Viejo', lat: 39.24, lon: -3.80, pointType: 'camp' }
    ];
    return window.mapLeaflet.openReadOnlyLocationsMap(pts, { push: true });
  });
  await page.waitForTimeout(2500);
  const B = await page.evaluate(READ_PANEL);
  console.log('\n── B. openReadOnlyLocationsMap with TAGGED points ──');
  console.log(JSON.stringify(B, null, 2));
  ok('B: the viewer mounted', bOpened === true && B.panelId === 'map',
    'opened=' + bOpened + ' panel=' + B.panelId);
  ok('B: a tagged place reaches the POI tab', B.poiRowNames.length === 2,
    JSON.stringify(B.poiRowNames));

  ok('no page errors during the flow', errors.length === 0, errors.slice(0, 3).join(' | '));

  await browser.close();
  try { harness.kill(); } catch (_) { /* best-effort */ }

  const failed = checks.filter((c) => !c.pass);
  console.log('');
  checks.forEach((c) => {
    console.log((c.pass ? '  ok   ' : '  FAIL ') + c.name + (c.detail ? '  [' + c.detail + ']' : ''));
  });
  console.log('\n' + (checks.length - failed.length) + '/' + checks.length + ' checks passed');
  process.exit(0);
})().catch((e) => {
  console.error('probe crashed: ' + (e && e.stack ? e.stack : e));
  process.exit(2);
});
