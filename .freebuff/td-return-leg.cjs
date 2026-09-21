'use strict';
/**
 * .freebuff/td-return-leg.cjs — what the Trip Map Preview draws when the user
 * comes BACK to the designer from the Active Trip, read from the SERVED app.
 *
 * User report: «I have a start point and destination. I go to the active trip
 * and go back to the trip designer. I see that [the Trip Map Preview shows one
 * pinned origin and no line] … it is not loading the route selected. we need to
 * save as a route when the user creates a trip, even if the route it is not
 * calculated (we only have a straight line between A and B, or even if we only
 * have A)».
 *
 * The legs walk the REAL create → return path for the ways a trip can get its
 * WHERE chain, and read the card's CONTRACT (which points the chain resolver
 * reports, what the card says it is drawing, and whether a line/pins exist in
 * the map host) plus the draft CREATE TRIP actually wrote.
 *
 * Run: node .freebuff/td-return-leg.cjs      (exit 0 = all checks pass)
 */
const { startHarness, launchAny, PORT } = require('./td-area-settle.cjs');

const results = [];
function check(ok, label, detail) {
  results.push(!!ok);
  console.log((ok ? '  ok   ' : '  FAIL ') + label
    + (ok || detail === undefined ? '' : '  → ' + detail));
}

/** The library route the user SELECTED (“the route selected”). */
const LIB_ROUTE = {
  id: 'sr-ridge-loop',
  name: 'Ridge Loop',
  activity: 'hike',
  transportMode: 'foot',
  distance: 67.5,
  duration: 7200,
  ascent: 900,
  descent: 910,
  waypoints: [
    { name: 'Madrid', lat: 40.4168, lon: -3.7038 },
    { name: 'Toledo', lat: 39.8628, lon: -4.0273 },
  ],
  routeFeature: {
    type: 'Feature',
    properties: {},
    geometry: { type: 'LineString', coordinates: [[-3.7038, 40.4168], [-3.9, 40.1], [-4.0273, 39.8628]] },
  },
  gpx: null,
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
  const located = chain.filter((p) => p && typeof p.lat === 'number' && typeof p.lon === 'number');
  const area = q('.td-insp-map');
  const routeHost = q('#td-canvas-leaflet-host');
  const originHost = q('#td-canvas-origin-host');
  const host = routeHost || originHost || area;
  return {
    origin: st.origin || '', originLat: typeof st.originLat === 'number' ? st.originLat : null,
    originLon: typeof st.originLon === 'number' ? st.originLon : null,
    destination: st.destination || '',
    destinationLat: typeof st.destinationLat === 'number' ? st.destinationLat : null,
    destinationLon: typeof st.destinationLon === 'number' ? st.destinationLon : null,
    chainLen: chain.length,
    locatedLen: located.length,
    chain: chain.map((p) => ({ name: p.name, hasPt: p && typeof p.lat === 'number' })),
    stateRoute: st.route ? { inline: !!st.route.inline, wps: (st.route.waypoints || []).length } : null,
    stateRouteId: st.routeId || '',
    handle: canvas._tdRoute
      ? { inline: !!canvas._tdRoute.inline, wps: (canvas._tdRoute.waypoints || []).length }
      : null,
    // What the card says + what it actually drew.
    stats: txt(q('[data-bind="canvas-map-stats"]')),
    hint: txt(q('[data-bind="canvas-map-hint"]')),
    coords: txt(q('[data-bind="canvas-map-coords"]')),
    svgDisplay: (function () { const s = q('#td-canvas-map-route'); return s ? getComputedStyle(s).display : null; })(),
    emptyHidden: (function () { const e = q('#td-canvas-map-empty'); return e ? e.hidden : null; })(),
    actionsHidden: (function () { const a = q('#td-canvas-map-actions'); return a ? a.hidden : null; })(),
    routeHost: !!routeHost, originHost: !!originHost,
    routeHostHidden: routeHost ? routeHost.hidden : null,
    routeHostPaths: routeHost ? routeHost.querySelectorAll('path').length : 0,
    routeHostMarkers: routeHost ? routeHost.querySelectorAll('.leaflet-marker-icon').length : 0,
    drawnPaths: host ? host.querySelectorAll('.leaflet-overlay-pane path').length : 0,
    drawnMarkers: host ? host.querySelectorAll('.leaflet-marker-icon').length : 0,
    detailsHidden: (function () { const d = q('#td-canvas-route-details'); return d ? d.hidden : null; })(),
    appliedChipHidden: (function () { const a = canvas.querySelector('#td-route-applied'); return a ? a.hidden : null; })(),
    chainHidden: (function () { const a = canvas.querySelector('#td-route-chain'); return a ? a.hidden : null; })(),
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

  /** Fresh designer mount (the CREATE TRIP flow's starting point). */
  const mountDesigner = async () => {
    await page.evaluate(() => {
      const canvas = document.getElementById('shell-canvas');
      document.querySelectorAll('.shared-modal-overlay').forEach((o) => o.remove());
      if (typeof window.globalMountTripDesignerView === 'function') {
        window.globalMountTripDesignerView(canvas, { locale: 'en' });
      }
    });
    await page.waitForTimeout(2200);
  };
  /** The return leg: the Active Trip's ← Trip Designer badge. */
  const returnToDesigner = async () => {
    await page.evaluate(() => {
      window.__tdEditActivePending = true;
      const canvas = document.getElementById('shell-canvas');
      if (typeof window.globalMountTripDesignerView === 'function') {
        window.globalMountTripDesignerView(canvas, { locale: 'en' });
      }
      document.querySelectorAll('.shared-modal-overlay').forEach((o) => o.remove());
    });
    await page.waitForTimeout(2500);
  };
  /** CREATE TRIP through the REAL handler; reads the draft it wrote. */
  const createTrip = () => page.evaluate(() => {
    const canvas = document.getElementById('shell-canvas');
    const btn = canvas.querySelector('#td-btn-deploy-sticky');
    if (btn) btn.click();
    let d = null;
    try { d = JSON.parse(window.localStorage.getItem('td_shell_designer_draft') || 'null'); } catch (_) { d = null; }
    const st = window.__tripDesignerState || {};
    return {
      clicked: !!btn,
      origin: st.origin || '', destination: st.destination || '',
      draftOrigin: d ? d.origin : null, draftDest: d ? d.destination : null,
      draftOriginLat: d ? d.originLat : 'absent', draftDestLat: d ? d.destinationLat : 'absent',
      draftRouteId: d ? (d.routeId || '') : 'absent',
      draftRoute: d && d.route ? {
        inline: !!d.route.inline, id: d.route.id || null,
        wps: (d.route.waypoints || []).map((w) => ({ name: w.name, lat: w.lat })),
        routeFeature: !!d.route.routeFeature, distance: d.route.distance,
      } : null,
    };
  });

  // ── Leg 1: a trip whose chain the user placed (the reported case) ────────
  console.log('\n══ 1 · start + destination placed by hand, then CREATE TRIP');
  await mountDesigner();
  await page.evaluate(() => {
    const canvas = document.getElementById('shell-canvas');
    const st = window.__tripDesignerState;
    // The location picker's own write path.
    window.tdSetField(canvas, 'origin', 'Madrid');
    st.originName = 'Madrid'; st.originLat = 40.4168; st.originLon = -3.7038;
    window.tdSetField(canvas, 'destination', 'Toledo');
    st.destinationName = 'Toledo'; st.destinationLat = 39.8628; st.destinationLon = -4.0273;
    st.activity = 'hike'; st.crew = 'solo'; st.durationDays = 1;
    st.startDate = new Date(Date.now() + 86400000).toISOString().slice(0, 16);
    window.tdRefreshCompletion(canvas, st);
  });
  await page.waitForTimeout(700);
  const c1 = await createTrip();
  console.log(JSON.stringify(c1));
  check(c1.clicked, 'the Create Trip CTA is live', JSON.stringify(c1));
  check(!!(c1.draftRoute && c1.draftRoute.wps.length === 2),
    'CREATE TRIP saves the trip’s own route (2 waypoints, never calculated)', JSON.stringify(c1.draftRoute));
  await returnToDesigner();
  const r1 = await page.evaluate(READ);
  console.log(JSON.stringify(r1, null, 2));
  check(r1.locatedLen >= 2 && r1.chainLen >= 2,
    'the returned designer still resolves the 2-point chain (the card has something to draw)',
    'chainLen=' + r1.chainLen + ' located=' + r1.locatedLen + ' ' + JSON.stringify(r1.chain));
  check(r1.drawnPaths >= 1 || r1.svgDisplay === 'block',
    'the Trip Map Preview DRAWS the trip’s line on return',
    'paths=' + r1.drawnPaths + ' svg=' + r1.svgDisplay + ' markers=' + r1.drawnMarkers);
  check(r1.actionsHidden === false, 'the card’s action bar describes it', 'actionsHidden=' + r1.actionsHidden);
  check(r1.appliedChipHidden === true && r1.chainHidden === false,
    'and nothing is auto-APPLIED (the WHERE chain stays editable)',
    'applied=' + r1.appliedChipHidden + ' chainHidden=' + r1.chainHidden);

  // ── Leg 2: the trip SELECTED a library route (“the route selected”) ──────
  console.log('\n══ 2 · a saved route is selected, then CREATE TRIP');
  await mountDesigner();
  await page.evaluate((route) => {
    const canvas = document.getElementById('shell-canvas');
    const st = window.__tripDesignerState;
    window.tdApplyRoute(canvas, route);
    st.crew = 'solo'; st.durationDays = 1;
    st.startDate = new Date(Date.now() + 86400000).toISOString().slice(0, 16);
    window.tdRefreshCompletion(canvas, st);
  }, LIB_ROUTE);
  await page.waitForTimeout(700);
  const c2 = await createTrip();
  console.log(JSON.stringify(c2));
  check(c2.draftRouteId === LIB_ROUTE.id, 'the draft keeps the selected route’s id', c2.draftRouteId);
  await returnToDesigner();
  const r2 = await page.evaluate(READ);
  console.log(JSON.stringify(r2, null, 2));
  check(r2.locatedLen >= 2,
    'a SELECTED-route trip comes back with drawable endpoints',
    'located=' + r2.locatedLen + ' originLat=' + r2.originLat + ' destLat=' + r2.destinationLat);
  check(r2.drawnPaths >= 1 || r2.svgDisplay === 'block',
    '…and the preview draws its line',
    'paths=' + r2.drawnPaths + ' svg=' + r2.svgDisplay);
  check(r2.appliedChipHidden === true && r2.chainHidden === false,
    '…without auto-applying the route (the chain stays editable)',
    'applied=' + r2.appliedChipHidden + ' chainHidden=' + r2.chainHidden);

  // ── Leg 3: the MIGRATION case — a draft whose point coordinates are absent,
  //     while the trip's own route record still carries them.
  console.log('\n══ 3 · an older draft: labels + the trip’s route record, no point coords');
  await page.evaluate(() => {
    const rec = {
      id: null, inline: true, name: 'Trip route', activity: 'hike', transportMode: 'foot',
      waypoints: [
        { name: 'Madrid', lat: 40.4168, lon: -3.7038 },
        { name: 'Toledo', lat: 39.8628, lon: -4.0273 },
      ],
      routeFeature: null, gpx: null, distance: null, duration: null, ascent: null, descent: null,
    };
    try {
      window.localStorage.setItem('td_shell_designer_draft', JSON.stringify({
        origin: 'Madrid', originName: 'Madrid',
        destination: 'Toledo', destinationName: 'Toledo',
        destinations: [], activity: 'hike', crew: 'solo',
        startDate: '2026-09-25T08:00', durationDays: 1, distance: 0,
        routeId: '', routeName: '', route: rec,
      }));
    } catch (_) {}
  });
  await returnToDesigner();
  const r3 = await page.evaluate(READ);
  console.log(JSON.stringify(r3, null, 2));
  check(r3.locatedLen >= 2,
    'the point COORDINATES are restored from the trip’s own route record',
    'located=' + r3.locatedLen + ' originLat=' + r3.originLat + ' destLat=' + r3.destinationLat
      + ' record=' + JSON.stringify(r3.stateRoute));
  check(r3.drawnPaths >= 1 || r3.svgDisplay === 'block',
    '…so the preview draws the trip’s line instead of a lone origin pin',
    'paths=' + r3.drawnPaths + ' markers=' + r3.drawnMarkers + ' svg=' + r3.svgDisplay);

  // ── Leg 3b: a point that is only a NAME — a preset destination, or a typed
  //     place name — while a saved route carries that name.
  console.log('\n══ 3b · a destination that is only a NAME (no draft coords, no record)');
  await page.evaluate((route) => {
    try { window.localStorage.setItem('td_saved_routes', JSON.stringify([route])); } catch (_) {}
    try {
      window.localStorage.setItem('td_shell_designer_draft', JSON.stringify({
        origin: 'Madrid', originName: 'Madrid', originLat: 40.4168, originLon: -3.7038,
        destination: route.name, destinationName: route.name,
        destinations: [], activity: 'hike', crew: 'solo',
        startDate: '2026-09-25T08:00', durationDays: 1, distance: 0,
        routeId: '', routeName: '', route: null,
      }));
    } catch (_) {}
  }, LIB_ROUTE);
  await returnToDesigner();
  const r3b = await page.evaluate(READ);
  console.log(JSON.stringify(r3b, null, 2));
  check(r3b.locatedLen >= 2,
    'a NAME-ONLY destination is placed (a saved route with that name knows where it is)',
    'located=' + r3b.locatedLen + ' destLat=' + r3b.destinationLat + ' label=' + r3b.destination);
  check(r3b.drawnPaths >= 1 || r3b.svgDisplay === 'block',
    '…and the preview draws the trip’s line',
    'paths=' + r3b.drawnPaths + ' markers=' + r3b.drawnMarkers + ' svg=' + r3b.svgDisplay);

  // ── Leg 3c: a typed place name — the geocode path (no saved route answers).
  console.log('\n══ 3c · a TYPED place name, with no saved route matching it');
  await page.evaluate(() => {
    try {
      window.localStorage.setItem('td_shell_designer_draft', JSON.stringify({
        origin: 'Madrid', originName: 'Madrid', originLat: 40.4168, originLon: -3.7038,
        destination: 'Toledo', destinationName: 'Toledo',
        destinations: [], activity: 'hike', crew: 'solo',
        startDate: '2026-09-25T08:00', durationDays: 1, distance: 0,
        routeId: '', routeName: '', route: null,
      }));
    } catch (_) {}
  });
  // What this environment can answer with (informational — a signed-out dev
  // session has no geocode RPC, and the seam must then fail CLOSED).
  const geocodeProbe = await page.evaluate(async () => {
    const out = { coordinator: typeof window.LocationCoordinator, api: !!window.API };
    try {
      var p = window.cachedRpc ? window.cachedRpc('geocode', 'Toledo', { ttl: 60 })
        : (window.API && window.API.rpc ? window.API.rpc('geocode', 'Toledo') : null);
      out.answer = p ? await Promise.race([p.then((r) => JSON.stringify(r)).catch((e) => 'ERR ' + e),
        new Promise((r) => setTimeout(() => r('TIMEOUT'), 6000))]) : 'no seam';
    } catch (e) { out.answer = 'THREW ' + String(e); }
    return out;
  });
  console.log('  geocode availability: ' + JSON.stringify(geocodeProbe));

  // The REAL async path, with an answering resolver: the seam must place the
  // named point and repaint the card when the answer lands.
  await page.evaluate(() => {
    window.LocationCoordinator = {
      resolve: function (n) { return Promise.resolve({ lat: 39.8628, lon: -4.0273, name: n }); },
    };
  });
  await returnToDesigner();
  const before3c = await page.evaluate(READ);
  console.log('  immediately after the mount: destLat=' + before3c.destinationLat
    + ' located=' + before3c.locatedLen + ' paths=' + before3c.drawnPaths);
  await page.waitForTimeout(2500);   // the geocode answers asynchronously
  const r3c = await page.evaluate(READ);
  console.log(JSON.stringify(r3c, null, 2));
  check(r3c.locatedLen >= 2 && r3c.drawnPaths >= 1 && r3c.destinationLat === 39.8628,
    'a typed destination name is geocoded and the trip becomes drawable',
    'destLat=' + r3c.destinationLat + ' located=' + r3c.locatedLen + ' paths=' + r3c.drawnPaths);
  check((before3c.drawnPaths >= 1) === (before3c.locatedLen >= 2),
    '…and the card never draws a line it cannot place (state and drawing agree)',
    'before destLat=' + before3c.destinationLat + ' located=' + before3c.locatedLen
      + ' paths=' + before3c.drawnPaths);
  await page.evaluate(() => { try { delete window.LocationCoordinator; } catch (_) {} });

  // ── Leg 4: “even if we only have A” ─────────────────────────────────────
  console.log('\n══ 4 · only a start point, then CREATE TRIP');
  await mountDesigner();
  await page.evaluate(() => {
    const canvas = document.getElementById('shell-canvas');
    const st = window.__tripDesignerState;
    window.tdSetField(canvas, 'origin', 'Madrid');
    st.originName = 'Madrid'; st.originLat = 40.4168; st.originLon = -3.7038;
    st.destination = ''; st.destinationName = ''; st.destinationLat = null; st.destinationLon = null;
    st.activity = 'hike'; st.crew = 'solo'; st.durationDays = 1;
    st.startDate = new Date(Date.now() + 86400000).toISOString().slice(0, 16);
    window.tdRefreshCompletion(canvas, st);
  });
  await page.waitForTimeout(700);
  const c4 = await createTrip();
  console.log(JSON.stringify(c4));
  check(c4.clicked, 'a start-only trip can still be created', JSON.stringify(c4));
  check(!!(c4.draftRoute && c4.draftRoute.wps.length === 1 && c4.draftRoute.wps[0].name === 'Madrid'),
    '…and it is STILL saved as a route (1 waypoint)',
    JSON.stringify(c4.draftRoute) + ' dest=' + JSON.stringify(c4.draftDest));

  // ── Leg 5: the SUGGESTED PRESET flow — the user's own entry point. The chip
  //     carries a destination NAME from the saved-route pool; clicking it must
  //     produce a trip whose destination is a PLACE, or the line never appears.
  console.log('\n══ 5 · a suggested preset whose destination is a saved route’s name');
  await mountDesigner();
  const picked = await page.evaluate((routeName) => {
    const canvas = document.getElementById('shell-canvas');
    const chips = canvas.querySelectorAll('#td-suggested-presets .td-suggested-preset');
    let hit = null;
    for (let i = 0; i < chips.length; i++) {
      const info = chips[i].getAttribute('data-preset-info') || '';
      if (info.indexOf(routeName) !== -1) { hit = chips[i]; break; }
    }
    const names = [].map.call(chips, (c) => {
      const m = /Destination: ([^\n]*)/.exec(c.getAttribute('data-preset-info') || '');
      return m ? m[1] : '';
    });
    if (hit) hit.click();
    const st = window.__tripDesignerState || {};
    return {
      chipCount: chips.length,
      offeredDestinations: names,
      clicked: !!hit,
      destination: st.destination || '',
      destinationLat: typeof st.destinationLat === 'number' ? st.destinationLat : null,
      destinationLon: typeof st.destinationLon === 'number' ? st.destinationLon : null,
    };
  }, LIB_ROUTE.name);
  console.log(JSON.stringify(picked, null, 2));
  check(picked.clicked,
    'a suggested chip offers the saved route as its destination',
    JSON.stringify(picked.offeredDestinations));
  check(picked.destination === LIB_ROUTE.name && picked.destinationLat !== null,
    'picking it leaves the trip with a PLACED destination (not just a name)',
    JSON.stringify(picked));
  const r5 = await page.evaluate(READ);
  check(r5.locatedLen >= 2 && (r5.drawnPaths >= 1 || r5.svgDisplay === 'block'),
    '…so the map draws the trip from the first paint',
    'located=' + r5.locatedLen + ' paths=' + r5.drawnPaths + ' svg=' + r5.svgDisplay);

  console.log('\nPAGE ERRORS: ' + (errors.length ? errors.join(' | ') : 'none'));
  await browser.close();
  if (harness && typeof harness.kill === 'function') harness.kill();

  const failed = results.filter((x) => !x).length;
  console.log('\n' + (results.length - failed) + '/' + results.length + ' checks passed');
  process.exit(failed === 0 ? 0 : 1);
}

if (require.main === module) main();
module.exports = { READ, LIB_ROUTE };
