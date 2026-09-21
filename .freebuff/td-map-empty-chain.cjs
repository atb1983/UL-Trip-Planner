'use strict';
/**
 * .freebuff/td-map-empty-chain.cjs — the designer canvas map card's "No trip
 * map yet" layer, read from the SERVED app across the whole lifecycle.
 *
 * User report: «here this is not working if we have 2 stops (start and
 * destination and we only have a straight line) and no calculated route. it
 * should work the same as id="td-canvas-map-card" in this case» — the guidance
 * layer standing over a card that already has a chain.
 *
 * Two facts are measured for every state, and they are NOT the same fact:
 *   • the layer EXISTS (a container wipe deletes it — then no rule can ever
 *     show or hide it again), and
 *   • the layer is HIDDEN iff the card has something to draw.
 *
 * Run: node .freebuff/td-map-empty-chain.cjs     (exit 0 = all checks pass)
 */
const { startHarness, launchAny, PORT } = require('./td-area-settle.cjs');

const results = [];
function check(ok, label, detail) {
  results.push({ ok: !!ok, label });
  console.log((ok ? '  ok   ' : '  FAIL ') + label
    + (ok || detail === undefined ? '' : '  → ' + detail));
}

const READ = () => {
  const canvas = document.getElementById('shell-canvas');
  const st = window.__tripDesignerState || {};
  const card = canvas.querySelector('#td-canvas-map-card');
  const q = (sel) => (card ? card.querySelector(sel) : null);
  const txt = (el) => (el ? String(el.textContent).replace(/\s+/g, ' ').trim() : null);
  const empty = q('#td-canvas-map-empty');
  const route = q('#td-canvas-map-route');
  const RU = window.RouteUiHelpers || null;
  let chain = [];
  try { chain = (RU && RU.orderedTripPoints) ? (RU.orderedTripPoints(st) || []) : []; } catch (_) { chain = []; }
  return {
    cardExists: !!card,
    // Every id the card carries: the fastest way to see a wipe.
    cardIds: card ? Array.from(card.querySelectorAll('[id]')).map((e) => e.id) : null,
    emptyExists: !!empty,
    emptyHidden: empty ? empty.hidden : null,
    emptyDisplay: empty ? getComputedStyle(empty).display : null,
    emptyTitle: txt(q('#td-canvas-map-empty .td-map-empty-title')),
    originHost: !!q('#td-canvas-origin-host'),
    routeExists: !!route,
    routeDisplay: route ? getComputedStyle(route).display : null,
    routeLineD: (function () { const p = q('#td-canvas-map-route-line'); return p ? String(p.getAttribute('d') || '').length : 0; })(),
    leafletHost: !!q('#td-canvas-leaflet-host'),
    coords: txt(q('[data-bind="canvas-map-coords"]')),
    hint: txt(q('[data-bind="canvas-map-hint"]')),
    stats: txt(q('[data-bind="canvas-map-stats"]')),
    chainLen: chain.length,
    origin: st.origin || '', destination: st.destination || '',
    appliedRoute: canvas._tdRoute ? (canvas._tdRoute.inline ? 'inline' : (canvas._tdRoute.id || 'route')) : null,
  };
};

/** What the card's OWN layers must be in a given state. */
function assertLayers(label, r, want) {
  check(r.emptyExists, label + ' — the guidance layer still exists', 'cardIds=' + JSON.stringify(r.cardIds));
  check(r.emptyDisplay === (want === 'shown' ? 'flex' : 'none'),
    label + ' — the guidance layer is ' + (want === 'shown' ? 'SHOWN' : 'hidden'),
    'display=' + r.emptyDisplay + ' hidden=' + r.emptyHidden);
  check(r.coords !== null && r.hint !== null,
    label + ' — the coords/hint overlay survived too (same container)', JSON.stringify({ coords: r.coords, hint: r.hint }));
  check(r.routeExists, label + ' — the SVG route fallback survived too', 'routeExists=' + r.routeExists);
}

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

  const mount = () => page.evaluate(() => {
    const canvas = document.getElementById('shell-canvas');
    if (typeof window.globalMountTripDesignerView === 'function') {
      window.globalMountTripDesignerView(canvas, { locale: 'en' });
    }
    document.querySelectorAll('.shared-modal-overlay').forEach((o) => o.remove());
  });
  const edit = (patch) => page.evaluate((p) => {
    const canvas = document.getElementById('shell-canvas');
    const st = window.__tripDesignerState;
    Object.keys(p).forEach((k) => { st[k] = p[k]; });
    if ('origin' in p) window.tdSetField(canvas, 'origin', p.origin);
    if ('destination' in p) window.tdSetField(canvas, 'destination', p.destination);
    return true;
  }, patch);

  await mount();
  await page.waitForTimeout(1500);

  console.log('\n══ 1. nothing picked (the state the guidance is FOR)');
  await edit({ origin: '', destination: '', originLat: undefined, originLon: undefined, distance: 0 });
  await page.waitForTimeout(900);
  const s1 = await page.evaluate(READ);
  console.log(JSON.stringify(s1, null, 2));
  check(s1.emptyDisplay === 'flex' && s1.emptyTitle === 'No trip map yet',
    'no chain at all → the guidance IS shown (the layer has a job to do)',
    JSON.stringify({ display: s1.emptyDisplay, title: s1.emptyTitle }));

  console.log('\n══ 2. a start point only');
  await edit({ origin: 'Madrid', originLat: 40.4168, originLon: -3.7038, distance: 0 });
  await page.waitForTimeout(900);
  const s2 = await page.evaluate(READ);
  console.log(JSON.stringify(s2, null, 2));
  assertLayers('start only', s2, 'hidden');

  console.log('\n══ 3. start + destination, NO calculated route (THE report)');
  await edit({ destination: 'Toledo', destinationLat: 39.8628, destinationLon: -4.0273 });
  await page.waitForTimeout(1200);
  const s3 = await page.evaluate(READ);
  console.log(JSON.stringify(s3, null, 2));
  check(s3.chainLen >= 2, 'the trip state really holds a 2-point chain', 'chainLen=' + s3.chainLen);
  assertLayers('manual 2-point chain', s3, 'hidden');
  check(s3.routeDisplay === 'block' || s3.leafletHost,
    '...and the preview draws the chain (SVG line or tile map)',
    'svg=' + s3.routeDisplay + ' d=' + s3.routeLineD + ' leafletHost=' + s3.leafletHost);

  console.log('\n══ 4. the same chain CALCULATED (the case the report says works)');
  await page.evaluate(async () => {
    const canvas = document.getElementById('shell-canvas');
    if (typeof window.tdCalculateRoute === 'function') {
      try { await window.tdCalculateRoute(canvas); } catch (_) {}
    }
  });
  await page.waitForTimeout(3000);
  const s4 = await page.evaluate(READ);
  console.log(JSON.stringify(s4, null, 2));
  check(s4.emptyDisplay === s3.emptyDisplay,
    'the manual chain and the calculated route agree about the guidance layer',
    'manual=' + s3.emptyDisplay + ' calculated=' + s4.emptyDisplay);

  console.log('\n══ 5. clear the destination again (back to a start point)');
  await page.evaluate(() => {
    const canvas = document.getElementById('shell-canvas');
    const btn = canvas.querySelector('#td-pill-dest-clear');
    if (btn) btn.click();
    else window.tdSetField(canvas, 'destination', '');
  });
  await page.waitForTimeout(1200);
  const s5 = await page.evaluate(READ);
  console.log(JSON.stringify(s5, null, 2));
  assertLayers('destination cleared', s5, 'hidden');

  console.log('\n══ 6. RE-MOUNT with a saved start + destination in the draft');
  console.log('   (the designer reopened on a trip that already has a chain)');
  await page.evaluate(() => {
    try {
      window.localStorage.setItem('td_shell_designer_draft', JSON.stringify({
        origin: 'Madrid', originLat: 40.4168, originLon: -3.7038,
        destination: 'Toledo', destinationLat: 39.8628, destinationLon: -4.0273,
        activity: 'hike', crew: 'solo', startDate: '', durationDays: 1, distance: 0,
      }));
    } catch (_) {}
  });
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => !!window.TRIPDESIGNER_TEMPLATE, null, { timeout: 40000 });
  await page.evaluate(() => { try { window.globalCloseSharedModal('smc-server-error'); } catch (_) {} });
  await mount();
  const s6a = await page.evaluate(READ);
  console.log('  at mount:');
  console.log(JSON.stringify(s6a, null, 2));
  check(s6a.emptyExists, 'reopened trip — the guidance layer exists', 'cardIds=' + JSON.stringify(s6a.cardIds));
  check(s6a.emptyDisplay === 'none',
    'reopened trip — the guidance layer is hidden from the first paint '
      + '(it ships hidden now, so no stale "No trip map yet" can precede the state read)',
    'display=' + s6a.emptyDisplay);
  await page.waitForTimeout(2500);
  const s6 = await page.evaluate(READ);
  console.log('  after it settles:');
  console.log(JSON.stringify(s6, null, 2));
  check(s6.emptyExists && s6.emptyDisplay === 'none',
    '...and it stays hidden — the origin map no longer wipes the card\'s layers',
    'exists=' + s6.emptyExists + ' display=' + s6.emptyDisplay
      + ' cardIds=' + JSON.stringify(s6.cardIds));

  console.log('\n══ 7. a COORDINATE origin — the legacy origin map still has to work');
  console.log('   (it now draws into #td-canvas-origin-host instead of the container)');
  await page.evaluate(() => {
    const canvas = document.getElementById('shell-canvas');
    const st = window.__tripDesignerState;
    window.tdSetField(canvas, 'origin', '51.5074,-0.1278');
    st.originLat = 51.5074; st.originLon = -0.1278;
    st.destination = ''; st.destinationLat = undefined; st.destinationLon = undefined;
    st.distance = 0;
    if (typeof window.tdTryInitLeafletMap === 'function') window.tdTryInitLeafletMap(canvas, st);
  });
  await page.waitForTimeout(3000);
  const map = await page.evaluate(() => {
    const canvas = document.getElementById('shell-canvas');
    const cont = canvas.querySelector('#td-canvas-map-card .td-insp-map');
    const host = cont && cont.querySelector('#td-canvas-origin-host');
    return {
      hasHost: !!host,
      hostHidden: host ? host.hidden : null,
      hostDisplay: host ? getComputedStyle(host).display : null,
      tiles: host ? host.querySelectorAll('.leaflet-tile').length : -1,
      // Leaflet puts .leaflet-container on the element it was given, so the
      // HOST itself is the container (not a descendant of it).
      leafletContainer: host ? host.classList.contains('leaflet-container') : false,
      // The map instance is still recorded on the CONTAINER (the contract the
      // reuse branch and initRouteMap's teardown both read).
      mapOnContainer: !!(cont && cont._leafletMap),
      marker: !!(cont && cont._leafletMarker),
      // The card's layers must still be there underneath it.
      empty: !!canvas.querySelector('#td-canvas-map-empty'),
      emptyDisplay: getComputedStyle(canvas.querySelector('#td-canvas-map-empty') || document.body).display,
    };
  });
  console.log(JSON.stringify(map, null, 2));
  check(map.hasHost && map.hostDisplay !== 'none',
    'a coordinate origin creates its OWN host (never the card container)',
    JSON.stringify({ hasHost: map.hasHost, display: map.hostDisplay }));
  check(map.leafletContainer && map.tiles > 0,
    '...and the origin thumbnail still renders tiles there',
    'tiles=' + map.tiles + ' container=' + map.leafletContainer);
  check(map.mapOnContainer && map.marker,
    'the map + marker are still recorded on the container (existing readers)',
    JSON.stringify({ map: map.mapOnContainer, marker: map.marker }));
  check(map.empty && map.emptyDisplay === 'none',
    '...and the card\'s own layers are untouched by it (the whole point)',
    JSON.stringify({ empty: map.empty, display: map.emptyDisplay }));

  console.log('\n══ 8. add a destination on the coordinate path (the straight line)');
  // The app's own refresh path runs here (tdSetField → inspector → the card),
  // exactly like a user edit: no direct tdTryInitLeafletMap call, so the two
  // maps are never driven from the harness at the same time.
  await page.evaluate(() => {
    const canvas = document.getElementById('shell-canvas');
    const st = window.__tripDesignerState;
    window.tdSetField(canvas, 'destination', '51.7520,-1.2577');
    st.destinationLat = 51.7520; st.destinationLon = -1.2577;
  });
  await page.waitForTimeout(3500);
  const line = await page.evaluate(() => {
    const canvas = document.getElementById('shell-canvas');
    const cont = canvas.querySelector('#td-canvas-map-card .td-insp-map');
    const host = cont && cont.querySelector('#td-canvas-origin-host');
    return {
      // Whichever map owns the surface, the LINE has to be somewhere in it —
      // the chain takeover hands the draw to the canonical route host.
      paths: cont ? cont.querySelectorAll('path.leaflet-interactive').length : -1,
      tiles: cont ? cont.querySelectorAll('.leaflet-tile').length : -1,
      originHost: !!host,
      routeHost: !!(cont && cont.querySelector('#td-canvas-leaflet-host')),
      emptyExists: !!canvas.querySelector('#td-canvas-map-empty'),
      emptyDisplay: getComputedStyle(canvas.querySelector('#td-canvas-map-empty') || document.body).display,
      coords: (canvas.querySelector('[data-bind="canvas-map-coords"]') || {}).textContent || null,
    };
  });
  console.log(JSON.stringify(line, null, 2));
  check(line.paths > 0 || line.tiles > 0,
    'a destination still puts a line/map on the surface',
    'paths=' + line.paths + ' tiles=' + line.tiles);
  check(line.emptyExists && line.emptyDisplay === 'none',
    '...and the card\'s layers are all still present and hidden',
    JSON.stringify({ exists: line.emptyExists, display: line.emptyDisplay }));

  console.log('\nPAGE ERRORS: ' + (errors.length ? errors.join(' | ') : 'none'));
  await browser.close();
  if (harness && typeof harness.kill === 'function') harness.kill();

  const failed = results.filter((r) => !r.ok).length;
  console.log('\n' + (results.length - failed) + '/' + results.length + ' checks passed');
  process.exit(failed === 0 ? 0 : 1);
}

if (require.main === module) main();
module.exports = { READ };
