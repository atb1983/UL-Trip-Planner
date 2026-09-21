'use strict';
/**
 * .freebuff/ep-at-source.cjs — WHERE the Active Trip's elevation card gets its
 * route, across the trip shapes a real user can be in.
 *
 * User report (again, after the staleness fix): "in the active trip I see this
 * widget showing some elevation profile, but it is not showing the one related
 * to the active trip" — with a `Waypoint 1 → Waypoint 2` / 209.3 km profile,
 * the auto-name the map draw tool gives a SAVED route.
 *
 * The resolution rule is shared (`ElevationProfile.resolveRoute`) and branches:
 *   inline/calculated draft.route → associated saved route (draft.routeId) →
 *   the trip's own itinerary. This probe drives the REAL Active Trip view for
 *   every one of those states and prints what the elevation card, the Trip
 *   Route card and the canonical `globalGetActiveTripRoute()` each say, so the
 *   shape that disagrees is named by measurement instead of guessed.
 *
 * Run: node .freebuff/ep-at-source.cjs
 */
const { spawn } = require('child_process');
const path = require('path');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..');
const PORT = 4977;

const STRAY = {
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

const OLD_CALC = {
  name: 'Old Calculated Ridge',
  distance: 41.2, ascent: 900, descent: 880,
  routeFeature: {
    type: 'Feature',
    geometry: { type: 'LineString', coordinates: [[-5.0, 38.0, 600], [-5.1, 38.1, 900]] },
    properties: { way_points: [0, 1] },
  },
  waypoints: [{ lat: 38.0, lon: -5.0, name: 'Old Start' }, { lat: 38.1, lon: -5.1, name: 'Old End' }],
};

const base = {
  tripName: 'Madrid Ridge Walk', name: 'Madrid Ridge Walk',
  activity: 'hike', intensity: 'Moderate', durationDays: 1,
  startDate: new Date().toISOString(),
  origin: 'malagon', originName: 'malagon', originLat: 39.17, originLon: -3.93,
  destination: 'madrid', destinationName: 'madrid', destinationLat: 40.42, destinationLon: -3.70,
  routeId: null,
};

// The third element pre-decides the ONE-TIME reconcile: `markers: true` seeds
// both completion markers, so the boot-time sweep stays out of the way and the
// READ PATH is measured on its own. Without it a scenario cannot tell the two
// halves apart — the sweep would clean the draft before the AT ever mounts.
const SCENARIOS = [
  ['S1 manual chain, no routeId, stray in library', Object.assign({}, base)],
  ['S2 manual chain + routeId = the stray route', Object.assign({}, base, { routeId: 'sr-stray-draw' })],
  ['S3 manual chain + a STALE calculated draft.route (sweep runs)', Object.assign({}, base, { route: OLD_CALC })],
  ['S4 no points at all + stray in library',
    Object.assign({}, base, { origin: '', originName: '', originLat: null, originLon: null, destination: '', destinationName: '', destinationLat: null, destinationLon: null })],
  ['S5 chain + routeId + stale inline route (both, sweep runs)', Object.assign({}, base, { routeId: 'sr-stray-draw', route: OLD_CALC })],
  ['S6 S3 with the sweep already marked done (READ PATH alone)',
    Object.assign({}, base, { route: OLD_CALC }), { markers: true }],
  ['S7 S5 with the sweep already marked done (READ PATH alone)',
    Object.assign({}, base, { routeId: 'sr-stray-draw', route: OLD_CALC }), { markers: true }],
];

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
  const txt = (root, sel) => {
    const e = root && root.querySelector(sel);
    return e ? String(e.textContent || '').trim() : null;
  };
  const epCard = document.querySelector('[data-widget="ElevationProfile"]');
  const trCard = document.querySelector('[data-widget="TripRoute"]');
  let canonical = null;
  try {
    const d = window.globalGetActiveTripRoute();
    canonical = { name: d && d.routeName, id: d && d.routeId, wps: (d && d.waypoints || []).length };
  } catch (e) { canonical = { error: String(e && e.message) }; }
  let resolved = null;
  try {
    if (window.ElevationProfile && window.ElevationProfile.resolveRoute) {
      const r = window.ElevationProfile.resolveRoute({ activeTripSummary: true }, {});
      resolved = r ? { name: r.name, id: r.id, distance: r.distance } : null;
    }
  } catch (e) { resolved = { error: String(e && e.message) }; }
  // What the sweep left BEHIND in storage (a read alone tells you what the
  // cards say, not whether the residue is still stored).
  let stored = null;
  try {
    const d = JSON.parse(window.localStorage.getItem('td_shell_designer_draft') || 'null');
    stored = d ? {
      hasInlineRoute: !!d.route,
      hasRouteId: !!d.routeId,
      inlineName: (d.route && d.route.name) || null,
      inlineMarker: window.localStorage.getItem('td_route_inline_reconcile_v1'),
      assocMarker: window.localStorage.getItem('td_route_assoc_reconcile_v1'),
    } : null;
  } catch (e) { stored = { error: String(e && e.message) }; }
  return {
    canonical,
    stored,
    resolver: resolved,
    ep: epCard ? {
      route: txt(epCard, '.ep-route'), miniName: txt(epCard, '.ep-mini-name'),
      gain: txt(epCard, '.ep-tile--gain strong'), empty: txt(epCard, '.ep-empty'),
    } : null,
    tripRoute: trCard ? {
      name: txt(trCard, '.tr-mp-name'), hereName: txt(trCard, '.tr-here-name'),
      mpSub: txt(trCard, '.tr-mp-sub'), empty: txt(trCard, '.tr-empty-title'),
      startOnly: txt(trCard, '.tr-startonly-name'),
      stats: Array.from(trCard.querySelectorAll('.tr-stat')).map((el) => String(el.textContent || '').trim()),
    } : null,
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
    await page.waitForFunction(() => !!(window.globalMountActiveTripView && window.RouteUiHelpers
      && window.RouteUiHelpers.resolveActiveRoute && window.ElevationProfile),
      null, { timeout: 40000 });
    await page.evaluate(() => {
      try { window.globalCloseSharedModal('smc-server-error'); } catch (_) {}
      document.querySelectorAll('.shared-modal-overlay').forEach((el) => el.remove());
      if (window.WidgetRegistry && window.WidgetRegistry._pluginUnavailable) {
        window.WidgetRegistry._pluginUnavailable = function () { return false; };
      }
    });

    for (const [label, draft, opts] of SCENARIOS) {
      await page.evaluate(({ draft, stray, old, seedMarkers }) => {
        window.localStorage.setItem('td_saved_routes', JSON.stringify([stray, old]));
        window.localStorage.setItem('td_shell_designer_draft', JSON.stringify(draft));
        // Both half markers, or neither: a scenario either measures the sweep
        // (which then cleans the draft at boot) or the read path (which must
        // hold the line on its own).
        const markers = ['td_route_assoc_reconcile_v1', 'td_route_inline_reconcile_v1'];
        for (const m of markers) {
          if (seedMarkers) window.localStorage.setItem(m, '1');
          else window.localStorage.removeItem(m);
        }
        window.localStorage.setItem('td_active_trip_confirm_state', JSON.stringify({
          weatherConfirmed: true, packedComplete: true, hazardsAcknowledged: true, tripState: 'active',
        }));
        window.localStorage.setItem('mission_deployed_at', String(Date.now() - 3600 * 1000));
        window.localStorage.setItem('plugin_map', 'true');
        window.localStorage.setItem('plugin_saved-routes', 'true');
        window.localStorage.setItem('user_location_coords', JSON.stringify({ lat: 39.17, lon: -3.93 }));
        window.localStorage.setItem('user_location_name', 'malagon');
      }, { draft, stray: STRAY, old: OLD_CALC, seedMarkers: !!(opts && opts.markers) });

      // A page RELOAD per scenario: the AT view mounts once and later calls
      // re-render what is already mounted, so without this every scenario would
      // read S1's card (which is exactly how a probe can "pass" by accident).
      await page.reload({ waitUntil: 'domcontentloaded' });
      await page.waitForFunction(() => !!(window.globalMountActiveTripView && window.ElevationProfile),
        null, { timeout: 40000 });
      await page.evaluate(() => {
        try { window.globalCloseSharedModal('smc-server-error'); } catch (_) {}
        document.querySelectorAll('.shared-modal-overlay').forEach((el) => el.remove());
        if (window.WidgetRegistry && window.WidgetRegistry._pluginUnavailable) {
          window.WidgetRegistry._pluginUnavailable = function () { return false; };
        }
        const host = document.createElement('div');
        host.id = 'ep-src-host';
        host.style.cssText = 'position:fixed;left:0;top:0;width:1280px;height:900px;z-index:99999;'
          + 'background:#0b1220;overflow:auto';
        document.body.appendChild(host);
        try { window.globalMountActiveTripView(host, {}); } catch (_) {}
      });
      await page.waitForTimeout(1200);
      const r = await page.evaluate(READ);
      console.log('\n  ' + label);
      console.log('    stored draft after boot:              ' + JSON.stringify(r.stored));
      console.log('    canonical (globalGetActiveTripRoute): ' + JSON.stringify(r.canonical));
      console.log('    ElevationProfile.resolveRoute(AT):    ' + JSON.stringify(r.resolver));
      console.log('    elevation card:                       ' + JSON.stringify(r.ep));
      console.log('    trip route card text:                 ' + JSON.stringify(r.tripRoute));
    }
    console.log('\n  page errors: ' + JSON.stringify(errors.slice(0, 5)));
  } catch (e) {
    console.log('  PROBE CRASHED — ' + (e && e.stack || e));
  } finally {
    try { await browser.close(); } catch (_) {}
    try { child.kill(); } catch (_) {}
  }
})();
