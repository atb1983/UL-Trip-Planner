'use strict';
/**
 * .freebuff/ep-at-canvas.cjs — the ELEVATION CARD in the REAL Active Trip
 * canvas: does it chart the trip's own route?
 *
 * The earlier probe (.freebuff/ep-active-trip.cjs) mounts the widget DIRECTLY,
 * handing it the props it *believes* the AT passes (activeTripSummary: true).
 * This one mounts the real Active Trip view (globalMountActiveTripView) and
 * reads the card out of #slot-elevation-at, so the props the AT actually
 * passes are the ones under test.
 *
 * User report: "in the active trip I see this widget showing some elevation
 * profile, but it is not showing the one related to the active trip."
 *
 * Run: node .freebuff/ep-at-canvas.cjs    (exit 0 = all checks pass)
 */
const { spawn } = require('child_process');
const path = require('path');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..');
const PORT = 4967;

// A stray route from the map's draw tool — the auto-name MapPanel's draw flow
// gives it, at the distance/elevation the report showed.
const STRAY_ROUTE = {
  id: 'sr-stray-draw',
  name: 'Waypoint 1 \u2192 Waypoint 2',
  activity: 'hiking',
  distance: 209.3, ascent: 2402, descent: 2409,
  transportMode: 'walk',
  routeFeature: {
    type: 'Feature',
    geometry: {
      type: 'LineString',
      coordinates: [[-4.00, 39.00, 458], [-4.10, 39.10, 1048], [-4.20, 39.20, 700]],
    },
    properties: { way_points: [0, 2] },
  },
  waypoints: [
    { lat: 39.00, lon: -4.00, name: 'Waypoint 1' },
    { lat: 39.20, lon: -4.20, name: 'Waypoint 2' },
  ],
};

// The user's trip: a manual chain (start + destination), no route loaded and
// no calculated geometry — the trip has never been on the stray route.
const MANUAL_TRIP = {
  tripName: 'Madrid Ridge Walk',
  name: 'Madrid Ridge Walk',
  activity: 'hike',
  intensity: 'Moderate',
  durationDays: 1,
  routeId: null,
  origin: 'malagon',
  originName: 'malagon',
  originLat: 39.17,
  originLon: -3.93,
  destination: 'madrid',
  destinationName: 'madrid',
  destinationLat: 40.42,
  destinationLon: -3.70,
};

const CONFIRM_ACTIVE = {
  weatherConfirmed: true, packedComplete: true, hazardsAcknowledged: true,
  tripState: 'active',
};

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

const checks = [];
const ok = (n, p, d) => checks.push({ n, p: !!p, d: d === undefined ? '' : String(d) });

/** Mount the real Active Trip view into its own host and read the elevation card. */
const MOUNT_AND_READ = (seed) => {
  // The plugin gate is not this probe's subject: the harness page has no
  // plugin catalogue, so every gate reads false and the AT canvas skips the
  // map-owned Elevation card entirely (data-widget-unavailable=plugin-disabled)
  // instead of mounting it. Force the gates ON so the card under test mounts.
  if (window.WidgetRegistry && window.WidgetRegistry._pluginUnavailable) {
    window.WidgetRegistry._pluginUnavailable = function () { return false; };
  }
  const prev = document.getElementById('ep-at-canvas-host');
  if (prev) prev.remove();
  const host = document.createElement('div');
  host.id = 'ep-at-canvas-host';
  host.style.cssText = 'position:fixed;left:0;top:0;width:1280px;height:900px;'
    + 'z-index:99999;background:#0b1220;overflow:auto';
  document.body.appendChild(host);
  try { window.globalMountActiveTripView(host, {}); } catch (e) { return { error: String(e && e.message) }; }
  return { mounted: true };
};

/** Read the AT canvas's elevation card (it lives in the shell canvas, not the
 *  host — globalMountActiveTripView renders into #shell-canvas). */
const READ_CARD = () => {
  const card = document.querySelector('[data-widget="ElevationProfile"]');
  const t = (sel) => { const e = card && card.querySelector(sel); return e ? String(e.textContent || '').trim() : null; };
  let canonical = null;
  try {
    const d = window.globalGetActiveTripRoute();
    canonical = {
      routeName: d && d.routeName, routeId: d && d.routeId,
      wps: (d && d.waypoints || []).length,
      verts: (d && d.routeFeature && d.routeFeature.geometry
        && d.routeFeature.geometry.coordinates || []).length,
    };
  } catch (e) { canonical = { error: String(e && e.message) }; }
  if (!card) return { canonical, mounted: false };
  return {
    canonical, mounted: true,
    unavailable: card.getAttribute('data-widget-unavailable'),
    route: t('.ep-route'),
    miniName: t('.ep-mini-name'),
    miniGain: t('.ep-mini-gain'),
    gain: t('.ep-tile--gain strong'),
    loss: t('.ep-tile--loss strong'),
    high: t('.ep-tile--high strong'),
    low: t('.ep-tile--low strong'),
    stops: Array.from(card.querySelectorAll('.ep-stop-item')).map((el) => String(el.textContent || '').trim()),
    hasChart: !!card.querySelector('.ep-chart--scrub'),
    fallback: t('.ep-chart-fallback'),
    empty: t('.ep-empty'),
  };
};

(async () => {
  const child = await startHarness();
  const browser = await launchAny();
  const page = await browser.newPage({ viewport: { width: 1400, height: 1000 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e && e.message)));
  try {
    await page.goto(`http://127.0.0.1:${PORT}/`, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => !!(window.globalMountActiveTripView
      && window.RouteUiHelpers && window.RouteUiHelpers.resolveActiveRoute
      && window.ElevationProfile), null, { timeout: 40000 });
    await page.evaluate(() => {
      try { window.globalCloseSharedModal('smc-server-error'); } catch (_) {}
      document.querySelectorAll('.shared-modal-overlay').forEach((el) => el.remove());
    });
    await page.evaluate(({ stray, manual, confirm }) => {
      window.localStorage.setItem('td_saved_routes', JSON.stringify([stray]));
      window.localStorage.setItem('td_shell_designer_draft', JSON.stringify(manual));
      window.localStorage.setItem('td_active_trip_confirm_state', JSON.stringify(confirm));
      window.localStorage.setItem('mission_deployed_at', String(Date.now() - 3 * 3600 * 1000));
      window.localStorage.setItem('plugin_map', 'true');
      window.localStorage.setItem('user_location_coords', JSON.stringify({ lat: 39.17, lon: -3.93 }));
      window.localStorage.setItem('user_location_name', 'malagon');
    }, { stray: STRAY_ROUTE, manual: MANUAL_TRIP, confirm: CONFIRM_ACTIVE });

    const read = async (label) => {
      await page.waitForTimeout(700);
      const r = await page.evaluate(READ_CARD);
      console.log('  [' + label + '] ' + JSON.stringify(r).slice(0, 620) + '\n');
      return r;
    };
    const seedDraft = async (draft) => {
      await page.evaluate((d) => {
        window.localStorage.setItem('td_shell_designer_draft', JSON.stringify(d));
      }, draft);
    };

    // ── A) a MANUAL trip + a stray saved route ────────────────────────────
    await page.evaluate(MOUNT_AND_READ);
    const A = await read('A manual trip');
    ok('A: the AT canvas mounts the card at all (not plugin-skipped)',
      A.mounted === true && !A.unavailable, 'mounted=' + A.mounted + ' unavail=' + A.unavailable);
    ok('A: the canonical AT seam gives the trip its own chain (no library route)',
      !!(A.canonical && A.canonical.routeId !== STRAY_ROUTE.id),
      JSON.stringify(A.canonical));
    ok('A: the card does NOT chart the stray saved route',
      A.route !== STRAY_ROUTE.name && A.miniName !== STRAY_ROUTE.name,
      'route=' + JSON.stringify(A.route) + ' mini=' + JSON.stringify(A.miniName));
    ok('A: the card does NOT carry the stray route\u2019s stop list',
      (A.stops || []).join(' ').indexOf('Waypoint 2') === -1, JSON.stringify(A.stops));

    // ── B) the trip CHANGES under a mounted canvas (edit → back to AT) ────
    await seedDraft({
      tripName: 'Cascade Ridge Overnight', activity: 'hike', routeId: null,
      route: {
        id: null, inline: true, name: 'Cascade Ridge Overnight', activity: 'hike',
        waypoints: [
          { lat: 40.10, lon: -3.10, name: 'Trailhead' },
          { lat: 40.55, lon: -3.45, name: 'Summit' },
        ],
        routeFeature: {
          type: 'Feature',
          geometry: { type: 'LineString', coordinates: [[-3.10, 40.10, 700], [-3.45, 40.55, 1240]] },
          properties: { way_points: [0, 1] },
        },
        distance: 12.4, ascent: 540, descent: 0, duration: 14400,
      },
    });
    // The central UI sync the AT runs on every state change — with the real
    // canvas, which is how it is called in the app (no canvas = early return).
    const sync = async () => page.evaluate(() => {
      const canvas = document.getElementById('shell-canvas');
      try { if (typeof window.globalUpdateTripUI === 'function') window.globalUpdateTripUI(canvas); } catch (_) {}
      const slot = document.querySelector('[data-widget="ElevationProfile"]');
      return { hasHook: typeof window.refreshElevationProfileWidget === 'function', slot: !!slot };
    });
    await sync();
    const B = await read('B after a live trip edit');
    ok('B: a live edit re-resolves the card to the trip\u2019s NEW route',
      /Cascade Ridge Overnight/.test(String(B.route || '')),
      'route=' + JSON.stringify(B.route) + ' canonical=' + JSON.stringify(B.canonical));

    // ── B2) an UNCHANGED trip must NOT rebuild the card ───────────────────
    // (a central sync runs on unrelated state changes; destroying the card's
    // chart on every one of them would drop a user's scrub position)
    const untouched = await page.evaluate(() => {
      const slot = document.querySelector('[data-widget="ElevationProfile"]');
      const chartBefore = slot && slot.querySelector('.ep-chart--scrub');
      const canvas = document.getElementById('shell-canvas');
      let repainted = null;
      if (typeof window.refreshElevationProfileWidget === 'function') {
        repainted = window.refreshElevationProfileWidget(slot, { ifRouteChanged: true });
      }
      try { window.globalUpdateTripUI(canvas); } catch (_) {}
      const chartAfter = slot && slot.querySelector('.ep-chart--scrub');
      return { repainted: repainted, sameNode: !!(chartBefore && chartBefore === chartAfter) };
    });
    ok('B2: an unchanged route does not repaint the card',
      untouched.repainted === false && untouched.sameNode,
      JSON.stringify(untouched));

    // ── B3) the ⋯ menu's Refresh item is offered (the hook exists) ────────
    const menu = await page.evaluate(() => {
      const slot = document.querySelector('[data-widget="ElevationProfile"]');
      window.widgetActionMenu.attach(slot, 'ElevationProfile', null, slot.id);
      const item = slot.querySelector('[data-wam-action="refresh"]');
      return { hasHook: typeof window.refreshElevationProfileWidget === 'function', item: !!item };
    });
    ok('B3: the card offers the ⋯ Refresh action',
      menu.hasHook && menu.item, JSON.stringify(menu));

    // ── C) a trip whose draft carries the stray routeId ───────────────────
    await seedDraft({
      tripName: 'Library Trip', activity: 'hike', routeId: STRAY_ROUTE.id,
      originName: 'Waypoint 1',
    });
    await sync();
    const C = await read('C associated library route');
    // An associated saved route IS the trip's route (resolveActiveRoute branch 4)
    // — the card must chart it, and its own elevation series.
    ok('C: the card follows the trip\u2019s ASSOCIATED saved route',
      C.route === STRAY_ROUTE.name && String(C.high || '').indexOf('1,048') !== -1,
      'route=' + JSON.stringify(C.route) + ' high=' + JSON.stringify(C.high));

    ok('no page errors during the run', errors.length === 0, errors.join(' | '));
  } finally {
    await browser.close();
    child.kill('SIGTERM');
  }

  let failed = 0;
  for (const chk of checks) {
    if (!chk.p) failed++;
    console.log((chk.p ? '  \u2713 ' : '  \u2717 ') + chk.n + (chk.d ? '  \u2014 ' + chk.d : ''));
  }
  console.log('\n' + (checks.length - failed) + '/' + checks.length + ' checks passed');
  process.exit(failed === 0 ? 0 : 1);
})().catch((e) => { console.error('harness crashed:', e); process.exit(2); });
