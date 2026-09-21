'use strict';
/**
 * .freebuff/ep-active-trip.cjs — WHICH ROUTE does the elevation widget describe
 * in the Active Trip, driven in the REAL built app (headless Chromium against
 * the built public/ bundle).
 *
 * User report: "in the active trip I see this widget showing some elevation
 * profile, but it is not showing the one related to the active trip."
 *
 * The widget resolves its route from `props.routeId || draft.routeId` and falls
 * back to the FIRST saved route — neither of which is the trip's own route for
 * a trip built (or calculated) in the designer, whose route lives inline on the
 * draft (`draft.route`). This harness seeds both a trip draft with an inline
 * route and an unrelated saved route, mounts the widget exactly the way the AT
 * mounts it, and reports which one the card drew.
 *
 * Run: node .freebuff/ep-active-trip.cjs    (exit 0 = all checks pass)
 */
const { spawn } = require('child_process');
const path = require('path');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..');
const PORT = 4963;

// The TRIP's own route: 4 vertices, its own elevations (z on each coordinate).
const TRIP_GEO = [
  [-3.10, 40.10, 700], [-3.20, 40.25, 980],
  [-3.30, 40.40, 1240], [-3.45, 40.55, 660],
];
// An UNRELATED saved route — different name, distance and profile. It is the
// one the old resolution order reaches for.
const SAVED_GEO = [
  [-4.00, 39.00, 300], [-4.10, 39.10, 900], [-4.20, 39.20, 400],
];
const SAVED_ROUTE = {
  id: 'saved-other-1',
  name: 'Waypoint 1 \u2192 Waypoint 2',
  activity: 'hike',
  distance: 209.3, ascent: 2402, descent: 2409,
  routeFeature: {
    type: 'Feature',
    geometry: { type: 'LineString', coordinates: SAVED_GEO },
    properties: { way_points: [0, 2] },
  },
  waypoints: [
    { lat: 39.00, lon: -4.00, name: 'Waypoint 1' },
    { lat: 39.20, lon: -4.20, name: 'Waypoint 2' },
  ],
};
const TRIP_DRAFT = {
  tripName: 'Cascade Ridge Overnight',
  activity: 'hike',
  routeId: null,
  route: {
    id: null,
    inline: true,
    name: 'Cascade Ridge Overnight',
    activity: 'hike',
    waypoints: [
      { lat: 40.10, lon: -3.10, name: 'Trailhead' },
      { lat: 40.25, lon: -3.20, name: 'Canyon View' },
      { lat: 40.40, lon: -3.30, name: 'Ridge Camp' },
      { lat: 40.55, lon: -3.45, name: 'Summit' },
    ],
    routeFeature: {
      type: 'Feature',
      geometry: { type: 'LineString', coordinates: TRIP_GEO },
      properties: { way_points: [0, 1, 2, 3] },
    },
    distance: 12.4, ascent: 640, descent: 700, duration: 14400,
  },
};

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

/** Mount a fresh widget into its own slot with the given props. */
async function mountEp(page, props, id) {
  return page.evaluate(({ p, slotId }) => {
    const slot = document.createElement('div');
    slot.id = slotId;
    slot.style.cssText = 'position:fixed;left:0;top:0;width:420px;height:600px;z-index:99999;'
      + 'background:#0b1220;overflow:auto';
    document.body.appendChild(slot);
    if (typeof window.mountElevationProfileWidget !== 'function') {
      return { error: 'mountElevationProfileWidget missing' };
    }
    window.mountElevationProfileWidget(slot, p);
    return { mounted: true };
  }, { p: props, slotId: id });
}

async function readEp(page, id) {
  return page.evaluate((slotId) => {
    const slot = document.getElementById(slotId);
    if (!slot) return { error: 'no slot' };
    const txt = (sel) => {
      const el = slot.querySelector(sel);
      return el ? String(el.textContent || '').trim() : null;
    };
    return {
      route: txt('.ep-route'),
      miniName: txt('.ep-mini-name'),
      miniGain: txt('.ep-mini-gain'),
      gain: txt('.ep-tile--gain strong'),
      loss: txt('.ep-tile--loss strong'),
      high: txt('.ep-tile--high strong'),
      low: txt('.ep-tile--low strong'),
      peak: txt('.ep-peak-chip'),
      stops: Array.from(slot.querySelectorAll('.ep-stop-item')).map((el) => String(el.textContent || '').trim()),
      hasChart: !!slot.querySelector('.ep-chart--scrub'),
      fallback: txt('.ep-chart-fallback'),
      empty: txt('.ep-empty'),
    };
  }, id);
}

async function main() {
  const child = await startHarness();
  const browser = await launchAny();
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e && e.message)));

  try {
    await page.goto(`http://127.0.0.1:${PORT}/`, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(
      () => typeof window.mountElevationProfileWidget === 'function'
        && !!(window.ElevationProfile && window.ElevationProfile.extractPoints)
        && !!(window.RouteUiHelpers && window.RouteUiHelpers.resolveActiveRoute),
      { timeout: 30000 }
    );
    // The harness page boots without a session, so the app raises its
    // server-error modal; dismiss it like the sibling harnesses do.
    await page.evaluate(() => {
      try { window.globalCloseSharedModal('smc-server-error'); } catch (_) {}
      document.querySelectorAll('.shared-modal-overlay').forEach((el) => el.remove());
    });

    // Seed: the trip's own inline route on the draft + one unrelated saved route.
    await page.evaluate(({ saved, draft }) => {
      window.localStorage.setItem('td_saved_routes', JSON.stringify([saved]));
      window.localStorage.setItem('td_shell_designer_draft', JSON.stringify(draft));
    }, { saved: SAVED_ROUTE, draft: TRIP_DRAFT });

    // What the canonical AT seam says the trip's route is (the answer the card
    // must agree with).
    const canonical = await page.evaluate(() => {
      const fn = window.globalGetActiveTripRoute;
      if (typeof fn !== 'function') return { error: 'globalGetActiveTripRoute missing' };
      const d = fn();
      return {
        routeName: d && d.routeName, routeId: d && d.routeId,
        waypoints: (d && d.waypoints || []).length,
        verts: (d && d.routeFeature && d.routeFeature.geometry
          && d.routeFeature.geometry.coordinates || []).length,
      };
    });
    ok('the canonical AT seam resolves the trip\u2019s OWN inline route',
      canonical && canonical.verts === TRIP_GEO.length && canonical.waypoints === 4,
      JSON.stringify(canonical));

    // The AT mount (ActiveTripView atWidgetProps: activeTripSummary + routeId).
    const atProps = {
      mode: 'summary', readOnly: true, activeTripSummary: true,
      showConfirm: false, compact: true,
      routeId: (await page.evaluate(() => {
        try {
          const d = JSON.parse(window.localStorage.getItem('td_shell_designer_draft') || '{}');
          return d.routeId || null;
        } catch (_) { return null; }
      })),
    };
    await mountEp(page, atProps, 'ep-at-slot');
    await page.waitForTimeout(600);
    const at = await readEp(page, 'ep-at-slot');
    console.log('\n  [AT mount] ' + JSON.stringify(at, null, 0).slice(0, 700) + '\n');

    ok('the AT card describes the TRIP\u2019s route, not a saved one',
      at.route === 'Cascade Ridge Overnight',
      'route=' + JSON.stringify(at.route));
    // Locale-grouped ("1.240 m" / "1,240 m" depending on the ICU build).
    const sameMetres = (txt, want) => String(txt || '').replace(/[^0-9]/g, '') === String(want);
    ok('its profile is the trip\u2019s own elevation series (peak 1240 m, low 660 m)',
      sameMetres(at.high, 1240) && sameMetres(at.low, 660),
      'high=' + at.high + ' low=' + at.low);
    ok('and its stops are the trip\u2019s stops',
      (at.stops || []).length === 4 && /Summit/.test((at.stops || []).join(' ')),
      JSON.stringify(at.stops));
    ok('the mini (collapsed) preview names the same route',
      at.miniName === 'Cascade Ridge Overnight',
      'mini=' + JSON.stringify(at.miniName));

    // The dashboard mount keeps its documented contract: no props → the most
    // recent saved route (this card is a gallery preview there).
    await mountEp(page, {}, 'ep-dash-slot');
    await page.waitForTimeout(400);
    const dash = await readEp(page, 'ep-dash-slot');
    ok('a dashboard mount still previews the most recent saved route',
      dash.route === SAVED_ROUTE.name, 'route=' + JSON.stringify(dash.route));

    // ── A trip whose route IS a library route (routeId, no inline record) ────
    await page.evaluate((draft) => {
      window.localStorage.setItem('td_shell_designer_draft', JSON.stringify(draft));
    }, { tripName: 'Library Trip', activity: 'hike', routeId: SAVED_ROUTE.id, origin: 'Waypoint 1' });
    await mountEp(page, { activeTripSummary: true, routeId: SAVED_ROUTE.id }, 'ep-lib-slot');
    await page.waitForTimeout(400);
    const lib = await readEp(page, 'ep-lib-slot');
    ok('a trip ON a library route still charts that route',
      lib.route === SAVED_ROUTE.name && lib.high === '900 m',
      JSON.stringify({ route: lib.route, high: lib.high }));

    // ── A manual trip: a chain with no per-point altitude ──────────────────
    await page.evaluate((draft) => {
      window.localStorage.setItem('td_shell_designer_draft', JSON.stringify(draft));
    }, {
      tripName: 'Manual Ridge Walk',
      activity: 'hike',
      routeId: null,
      route: {
        id: null, inline: true, name: 'Manual Ridge Walk', activity: 'hike',
        waypoints: [
          { lat: 40.10, lon: -3.10, name: 'Trailhead' },
          { lat: 40.25, lon: -3.20, name: 'Ridge Camp' },
        ],
        routeFeature: null, gpx: null, distance: null,
      },
    });
    await mountEp(page, { activeTripSummary: true, routeId: null }, 'ep-manual-slot');
    await page.waitForTimeout(400);
    const manual = await readEp(page, 'ep-manual-slot');
    ok('a manual trip charts its OWN chain \u2014 never the library route',
      manual.route === 'Manual Ridge Walk' && manual.hasChart === false,
      JSON.stringify({ route: manual.route, hasChart: manual.hasChart }));
    ok('and with no altitude it reports no data rather than \u00b10 m',
      manual.gain === '--' && manual.loss === '--'
        && manual.fallback === 'No elevation data',
      JSON.stringify({ gain: manual.gain, loss: manual.loss, fallback: manual.fallback }));

    // ── A trip with nothing placed: the card says so, it does not borrow ────
    // The trip chain falls back to the persisted home location as its start,
    // so "nothing placed" means no draft AND no home coords to stand on.
    await page.evaluate(() => {
      window.localStorage.setItem('td_shell_designer_draft', JSON.stringify({ tripName: '', activity: '' }));
      window.localStorage.removeItem('user_location_coords');
      window.localStorage.removeItem('user_location_name');
    });
    await mountEp(page, { activeTripSummary: true, routeId: null }, 'ep-empty-slot');
    await page.waitForTimeout(400);
    const empty = await readEp(page, 'ep-empty-slot');
    ok('an Active Trip with nothing placed claims no route at all',
      empty.miniName === 'No trip route yet' && /No trip route yet|Add a start point/.test(empty.empty || ''),
      JSON.stringify({ mini: empty.miniName, empty: empty.empty, route: empty.route }));

    ok('no page errors during the run', errors.length === 0, errors.join(' | '));
  } finally {
    await browser.close();
    child.kill('SIGTERM');
  }

  let failed = 0;
  for (const c of checks) {
    if (!c.p) failed++;
    console.log((c.p ? '  \u2713 ' : '  \u2717 ') + c.n + (c.d ? '  \u2014 ' + c.d : ''));
  }
  console.log('\n' + (checks.length - failed) + '/' + checks.length + ' checks passed');
  process.exit(failed === 0 ? 0 : 1);
}

main().catch((e) => { console.error('harness crashed:', e); process.exit(2); });
