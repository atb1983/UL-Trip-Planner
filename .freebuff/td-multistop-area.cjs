'use strict';
/**
 * .freebuff/td-multistop-area.cjs — does the Offline & freshness card's AREA
 * follow a multi-destination chain? Reads the bbox, the price and the card's
 * own row for 2 points, then re-reads after adding stops (near and far), in
 * the served app.
 *
 * User report: "it is not taking into account if multidestination".
 *
 * Run: node .freebuff/td-multistop-area.cjs
 */
const { startHarness, launchAny, PORT } = require('./td-area-settle.cjs');

/** Write a chain the way the picker does, then read the card. */
const SHAPE = (arg) => {
  const canvas = document.getElementById('shell-canvas');
  const st = window.__tripDesignerState;
  st.origin = arg.origin[0]; st.originName = arg.origin[0];
  st.originLat = arg.origin[1]; st.originLon = arg.origin[2];
  st.destination = arg.dest[0]; st.destinationName = arg.dest[0];
  st.destinationLat = arg.dest[1]; st.destinationLon = arg.dest[2];
  // Clear every stop key the chain can read (both storage shapes).
  st.destinations = [];
  for (var k = 1; k <= 6; k++) {
    delete st['destination-' + k + 'Lat'];
    delete st['destination-' + k + 'Lon'];
    delete st['destination-' + k + 'Name'];
  }
  for (var i = 0; i < (arg.stops || []).length; i++) {
    var s = arg.stops[i];
    st.destinations.push({ name: s[0], lat: s[1], lon: s[2], pointType: s[3] || 'waypoint' });
    st['destination-' + (i + 1) + 'Name'] = s[0];
    st['destination-' + (i + 1) + 'Lat'] = s[1];
    st['destination-' + (i + 1) + 'Lon'] = s[2];
  }
  if (typeof window.tdRefreshCacheReadiness === 'function') window.tdRefreshCacheReadiness(canvas);
  const bbox = window.tdTripCacheBbox(canvas);
  const est = bbox ? window.tdCacheEstimate(bbox) : null;
  const pts = (window.RouteUiHelpers && window.RouteUiHelpers.orderedTripPoints)
    ? window.RouteUiHelpers.orderedTripPoints(st) : null;
  const txt = (sel) => {
    const el = canvas.querySelector(sel);
    return el ? String(el.textContent).replace(/\s+/g, ' ').trim() : null;
  };
  return {
    stops: (arg.stops || []).length,
    chainPoints: pts ? pts.length : null,
    chainNames: pts ? pts.map((p) => p.name) : null,
    bbox: bbox ? [bbox[0], bbox[1], bbox[2], bbox[3]] : null,
    est: est,
    rowSub: txt('[data-bind="td-off-map-sub"]'),
    rowChip: (() => {
      const el = canvas.querySelector('[data-bind="td-off-map-state"]');
      return el ? el.getAttribute('data-state') + '/' + String(el.textContent).trim() : null;
    })(),
  };
};

const fmt = (r) => 'stops=' + r.stops
  + ' chain=' + r.chainPoints + ' ' + JSON.stringify(r.chainNames)
  + ' bbox=' + JSON.stringify(r.bbox && r.bbox.map((v) => Math.round(v * 1000) / 1000))
  + ' tiles=' + (r.est && r.est.count) + ' ' + (r.est && r.est.kb) + 'KB'
  + ' win=' + (r.est && (r.est.minZoom + '-' + r.est.maxZoom))
  + ' row=' + r.rowChip + ' sub=' + r.rowSub;

(async () => {
  const harness = await startHarness();
  const browser = await launchAny();
  const page = await browser.newPage({ viewport: { width: 1440, height: 1100 } });
  await page.goto('http://127.0.0.1:' + PORT + '/', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => !!window.TRIPDESIGNER_TEMPLATE, null, { timeout: 40000 });
  await page.waitForFunction(() => !!document.getElementById('shell-canvas'), null, { timeout: 30000 });
  await page.evaluate(() => {
    const canvas = document.getElementById('shell-canvas');
    if (typeof window.globalMountTripDesignerView === 'function') {
      window.globalMountTripDesignerView(canvas, { locale: 'en' });
    }
  });
  await page.waitForTimeout(700);

  const SHORT = { origin: ['Start', 38.9838, -3.9305], dest: ['Camp', 38.9945, -3.86] };
  const mid = (name, lat, lon) => [name, lat, lon];
  const cases = [
    ['plain 2-point trip', { origin: SHORT.origin, dest: SHORT.dest }],
    ['+ 1 NEAR stop (1 km)', { origin: SHORT.origin, dest: SHORT.dest, stops: [mid('Water', 38.99, -3.9, 'water')] }],
    ['+ 1 FAR stop (Madrid)', { origin: SHORT.origin, dest: SHORT.dest, stops: [mid('Madrid', 40.4168, -3.7038, 'city')] }],
    ['+ 3 stops, the last FAR', { origin: SHORT.origin, dest: SHORT.dest, stops: [
      mid('Water', 38.99, -3.9, 'water'), mid('Shelter', 39.1, -3.85, 'shelter'), mid('Toledo', 39.8628, -4.0273, 'city')] }],
    ['dest FAR + 1 stop farther', { origin: SHORT.origin, dest: ['Toledo', 39.8628, -4.0273],
      stops: [mid('Cuenca', 40.07, -2.13, 'city')] }],
  ];
  for (const [label, arg] of cases) {
    const r = await page.evaluate(SHAPE, arg);
    console.log('\n' + label + '\n  ' + fmt(r));
  }

  await browser.close();
  harness.kill();
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
