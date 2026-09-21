'use strict';
/**
 * .freebuff/td-edit-roundtrip-chain.cjs — the trip's WHERE chain across the
 * Active Trip → "back to the Trip Designer" round trip, read from the SERVED
 * app.
 *
 * User report: «I have a start point and destination. I go to the active trip
 * and go back to the trip designer. I see that [the Trip Map Preview shows one
 * pinned origin and no route] … it is not loading the route selected. we need
 * to save as a route when the user creates a trip, even if the route is not
 * calculated (we only have a straight line between A and B, or even if we only
 * have A)».
 *
 * The deploy save already writes the trip's route record (`_tdTripRouteForSave`
 * → RouteUiHelpers.buildTripRoute, which is happy with a straight chain or a
 * single point). So this measures the RETURN leg: the draft the save wrote is
 * restored through the edit path (`window.__tdEditActivePending` → mount →
 * tdHydrateEditDraft), and the chain the map card draws is read from there.
 *
 * Run: node .freebuff/td-edit-roundtrip-chain.cjs     (exit 0 = all checks pass)
 */
const { startHarness, launchAny, PORT } = require('./td-area-settle.cjs');

const results = [];
function check(ok, label, detail) {
  results.push(!!ok);
  console.log((ok ? '  ok   ' : '  FAIL ') + label
    + (ok || detail === undefined ? '' : '  → ' + detail));
}

/** The kind of draft CREATE TRIP writes: named points WITH their coordinates,
 *  plus the trip's own inline route record built from the chain. */
const DRAFT = {
  origin: 'Waypoint 1', originName: 'Madrid', originLat: 40.4168, originLon: -3.7038,
  destination: 'Waypoint 2', destinationName: 'Toledo', destinationLat: 39.8628, destinationLon: -4.0273,
  destinations: [],
  activity: 'hike', intensity: 'mod', crew: 'solo',
  startDate: '2026-09-22T08:00', durationDays: 1, distance: 0,
  routeId: '', routeName: '',
  route: {
    id: null, inline: true, name: 'Trip route', activity: 'hike', transportMode: 'foot',
    waypoints: [
      { name: 'Waypoint 1', lat: 40.4168, lon: -3.7038 },
      { name: 'Waypoint 2', lat: 39.8628, lon: -4.0273 },
    ],
    routeFeature: null, gpx: null,
    distance: null, duration: null, ascent: null, descent: null,
  },
};

const READ = () => {
  const canvas = document.getElementById('shell-canvas');
  const st = window.__tripDesignerState || {};
  const card = canvas.querySelector('#td-canvas-map-card');
  const q = (sel) => (card ? card.querySelector(sel) : null);
  const txt = (el) => (el ? String(el.textContent).replace(/\s+/g, ' ').trim() : null);
  const RU = window.RouteUiHelpers || null;
  let chain = [];
  try { chain = (RU && RU.orderedTripPoints) ? (RU.orderedTripPoints(st) || []) : []; } catch (_) { chain = []; }
  return {
    origin: st.origin || '', originLat: st.originLat === undefined ? null : st.originLat,
    destination: st.destination || '', destinationLat: st.destinationLat === undefined ? null : st.destinationLat,
    destinationLon: st.destinationLon === undefined ? null : st.destinationLon,
    chainLen: chain.length,
    chain: chain.map((p) => ({ name: p.name, lat: Math.round(p.lat * 100) / 100 })),
    // What the map card does with that state.
    stats: txt(q('[data-bind="canvas-map-stats"]')),
    hint: txt(q('[data-bind="canvas-map-hint"]')),
    coords: txt(q('[data-bind="canvas-map-coords"]')),
    svgDisplay: (function () { const s = q('#td-canvas-map-route'); return s ? getComputedStyle(s).display : null; })(),
    routeHost: !!q('#td-canvas-leaflet-host'),
    originHost: !!q('#td-canvas-origin-host'),
    actionsHidden: (function () { const a = q('#td-canvas-map-actions'); return a ? a.hidden : null; })(),
    // The trip's own route record, and the handle the route surfaces read.
    stateRoute: st.route ? { inline: !!st.route.inline, waypoints: (st.route.waypoints || []).length } : null,
    routeHandle: !!canvas._tdRoute,
    // The WHERE pills (what the user sees as their start/destination).
    originPill: txt(canvas.querySelector('#td-pill-origin-label') || canvas.querySelector('[data-bind="td-pill-origin"]')),
    destPill: txt(canvas.querySelector('#td-pill-dest-label') || canvas.querySelector('[data-bind="td-pill-dest"]')),
  };
};

async function main() {
  const harness = await startHarness();
  const browser = await launchAny();
  const page = await browser.newPage({ viewport: { width: 1440, height: 1100 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e.message || e)));
  await page.goto('http://127.0.0.1:' + PORT + '/', { waitUntil: 'domcontentloaded' });
  await page.evaluate(() => { try { window.localStorage.clear(); } catch (_) {} });
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => !!window.TRIPDESIGNER_TEMPLATE, null, { timeout: 40000 });
  await page.waitForFunction(() => !!document.getElementById('shell-canvas'), null, { timeout: 30000 });

  console.log('\n══ the draft CREATE TRIP wrote');
  await page.evaluate((draft) => {
    try { window.localStorage.setItem('td_shell_designer_draft', JSON.stringify(draft)); } catch (_) {}
  }, DRAFT);

  console.log('\n══ Active Trip → "← Trip Designer" (the edit mount)');
  await page.evaluate(() => {
    window.__tdEditActivePending = true;
    const canvas = document.getElementById('shell-canvas');
    if (typeof window.globalMountTripDesignerView === 'function') {
      window.globalMountTripDesignerView(canvas, { locale: 'en' });
    }
    document.querySelectorAll('.shared-modal-overlay').forEach((o) => o.remove());
  });
  await page.waitForTimeout(2500);
  const r = await page.evaluate(READ);
  console.log(JSON.stringify(r, null, 2));

  // The trip has two named points, both WITH coordinates in the draft.
  check(r.origin === 'Waypoint 1' && r.destination === 'Waypoint 2',
    'the WHERE labels come back', 'origin=' + r.origin + ' destination=' + r.destination);
  check(r.originLat !== null && r.destinationLat !== null && r.destinationLon !== null,
    'the WHERE COORDINATES come back with them (the chain is built from these)',
    JSON.stringify({ originLat: r.originLat, destinationLat: r.destinationLat, destinationLon: r.destinationLon }));
  check(r.chainLen >= 2,
    'the restored trip still resolves a 2-point chain',
    'chainLen=' + r.chainLen + ' chain=' + JSON.stringify(r.chain));
  check(r.stateRoute && r.stateRoute.waypoints >= 2,
    'the trip keeps its own route record (2 waypoints)', JSON.stringify(r.stateRoute));
  check(r.routeHandle === false,
    'and NOTHING is auto-applied as a loaded route (the earlier contract: the route is the user\'s act)',
    'canvas._tdRoute=' + r.routeHandle);
  check(r.svgDisplay === 'block' || r.routeHost,
    'the Trip Map Preview draws the trip\'s chain on return',
    'svg=' + r.svgDisplay + ' routeHost=' + r.routeHost + ' originHost=' + r.originHost);
  check(r.stats && r.stats !== '—',
    '...and the card describes it instead of showing an empty action bar', 'stats=' + JSON.stringify(r.stats));
  check(r.actionsHidden === false,
    'the Calculate/Save bar is live for the restored chain', 'actionsHidden=' + r.actionsHidden);

  // ── The other half of the report: "we need to save as a route when the user
  // creates a trip, even if the route is not calculated (only A→B, or only
  // A)". That is the deploy save, so this drives the REAL create handler and
  // reads the draft it writes.
  const deploy = () => page.evaluate(() => {
    const canvas = document.getElementById('shell-canvas');
    const st = window.__tripDesignerState;
    const btn = canvas.querySelector('#td-btn-deploy-sticky');
    if (btn) btn.click();
    const raw = window.localStorage.getItem('td_shell_designer_draft');
    let d = null;
    try { d = JSON.parse(raw || 'null'); } catch (_) { d = null; }
    return {
      clicked: !!btn,
      stateOrigin: st.origin || '', stateDestination: st.destination || '',
      savedOrigin: d ? d.origin : null,
      savedDest: d ? d.destination : null,
      savedOriginLat: d ? d.originLat : null,
      savedDestLat: d ? d.destinationLat : null,
      route: d && d.route ? {
        inline: !!d.route.inline,
        waypoints: (d.route.waypoints || []).map((w) => ({ name: w.name, lat: w.lat })),
        routeFeature: !!d.route.routeFeature,
        distance: d.route.distance,
      } : null,
    };
  });

  console.log('\n══ CREATE TRIP with a straight A→B chain (never calculated)');
  await page.evaluate(() => {
    const canvas = document.getElementById('shell-canvas');
    const st = window.__tripDesignerState;
    st.origin = 'Waypoint 1'; st.originName = 'Madrid'; st.originLat = 40.4168; st.originLon = -3.7038;
    st.destination = 'Waypoint 2'; st.destinationName = 'Toledo';
    st.destinationLat = 39.8628; st.destinationLon = -4.0273;
    st.activity = 'hike'; st.crew = 'solo'; st.durationDays = 1;
    st.startDate = new Date(Date.now() + 86400000).toISOString().slice(0, 16);
    st.route = null; st.routeId = '';
    window.tdRefreshCompletion(canvas, st);
  });
  await page.waitForTimeout(600);
  const dep2 = await deploy();
  console.log(JSON.stringify(dep2, null, 2));
  check(dep2.route && dep2.route.waypoints.length === 2,
    'a straight A→B trip is SAVED as a route (2 waypoints, no calculation)',
    JSON.stringify(dep2.route));
  check(dep2.route && dep2.route.inline === true && dep2.route.routeFeature === false,
    '...an inline trip record with no routed geometry (never invented)',
    JSON.stringify(dep2.route));

  console.log('\n══ CREATE TRIP with only a start point ("even if we only have A")');
  // The previous deploy left the ACTIVE TRIP on screen (the create handler
  // navigates), so the designer — and its Create Trip button — must be mounted
  // again before this leg can press it. Without this the leg clicked nothing
  // and read the previous leg's draft (a harness bug, not a product finding).
  await page.evaluate(() => {
    const canvas = document.getElementById('shell-canvas');
    document.querySelectorAll('.shared-modal-overlay').forEach((o) => o.remove());
    if (typeof window.globalMountTripDesignerView === 'function') {
      window.globalMountTripDesignerView(canvas, { locale: 'en' });
    }
  });
  await page.waitForTimeout(2200);
  await page.evaluate(() => {
    const canvas = document.getElementById('shell-canvas');
    const st = window.__tripDesignerState;
    st.origin = 'Waypoint 1'; st.originName = 'Madrid'; st.originLat = 40.4168; st.originLon = -3.7038;
    st.destination = ''; st.destinationName = '';
    st.destinationLat = null; st.destinationLon = null;
    st.destinations = [];
    st.activity = 'hike'; st.crew = 'solo'; st.durationDays = 1;
    st.startDate = new Date(Date.now() + 86400000).toISOString().slice(0, 16);
    st.route = null; st.routeId = '';
    window.tdRefreshCompletion(canvas, st);
  });
  await page.waitForTimeout(600);
  const dep1 = await deploy();
  console.log(JSON.stringify(dep1, null, 2));
  check(dep1.route && dep1.route.waypoints.length === 1
      && dep1.route.waypoints[0].name === 'Madrid',
    'a start-only trip is still saved as a route (1 waypoint, named by its PLACE)',
    JSON.stringify(dep1.route));
  check(dep1.savedOriginLat === 40.4168 && dep1.savedDestLat === null,
    'the saved draft carries the point coordinates it actually has',
    JSON.stringify({ originLat: dep1.savedOriginLat, destLat: dep1.savedDestLat }));

  console.log('\nPAGE ERRORS: ' + (errors.length ? errors.join(' | ') : 'none'));
  await browser.close();
  if (harness && typeof harness.kill === 'function') harness.kill();

  const failed = results.filter((x) => !x).length;
  console.log('\n' + (results.length - failed) + '/' + results.length + ' checks passed');
  process.exit(failed === 0 ? 0 : 1);
}

if (require.main === module) main();
module.exports = { READ, DRAFT };
