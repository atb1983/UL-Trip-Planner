'use strict';
/**
 * .freebuff/trf-full-panel.cjs — the inspector "Trip Route" full panel, driven in
 * the REAL built app (headless Chromium against the built public/ bundle).
 *
 * User report + request:
 *   1. "Trip route full widget shows the map but it shows a straight line between
 *      stops instead of the correct route" — so the polyline must be the
 *      calculated route's geometry, not the stop chain.
 *   2. "ideally we should be able to check in stops as well there" — each stop
 *      row offers a check-in that writes the canonical store, in place.
 *   3. "a route detail (calculated route with the steps if available) would be
 *      nice to have (default collapsed)".
 *
 * The unit suite pins the wiring on a stubbed DOM; this proves the same three
 * things where it actually matters: the shipped bundle, a real Leaflet instance
 * and the real localStorage-backed check-in store.
 *
 * Run: node .freebuff/trf-full-panel.cjs    (exit 0 = all checks pass)
 */
const { spawn } = require('child_process');
const path = require('path');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..');
const PORT = 4962;

// Geometry that deliberately does NOT pass through the middle stop: the router
// went around the ridge. Four vertices, GeoJSON [lon, lat].
const GEO = [[-3.10, 40.10], [-3.55, 40.45], [-3.40, 40.60], [-3.30, 40.30]];
const ROUTE = {
  routeId: 'trf-harness-1',
  routeName: 'Cascade Ridge Loop',
  transportMode: 'walk',
  distance: 12.4, ascent: 640, descent: 700, duration: 14400,
  routeFeature: {
    type: 'Feature',
    geometry: { type: 'LineString', coordinates: GEO },
    properties: {
      // ORS answers with one geometry index per waypoint it was sent, in request
      // order — the vertex the route actually passes through. It is what decides
      // where a stop's pin sits (RouteUiHelpers.routeStopPositions).
      way_points: [0, 1, 3],
      segments: [{ steps: [
        { instruction: 'Head <b>north</b> on the ridge trail', distance: 640 },
        { instruction: 'Turn right toward the col', distance: 1250 },
        { instruction: 'Arrive at Summit Cabin', distance: 300 },
      ] }],
    },
  },
  waypoints: [
    { lat: 40.10, lon: -3.10, name: 'Trailhead' },
    { lat: 40.20, lon: -3.20, name: 'Canyon View' },
    { lat: 40.30, lon: -3.30, name: 'Summit Cabin' },
  ],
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

/** Mount the widget in a real slot on the live page, seeded with our route. */
async function mountPanel(page, route) {
  return page.evaluate((r) => {
    const slot = document.createElement('div');
    slot.id = 'trf-harness-slot';
    slot.style.cssText = 'position:fixed;left:0;top:0;width:420px;height:720px;z-index:99999;'
      + 'background:#0b1220;overflow:auto';
    document.body.appendChild(slot);
    if (typeof window.mountTripRouteFull !== 'function') {
      return { error: 'mountTripRouteFull missing' };
    }
    window.mountTripRouteFull(slot, { routeData: r });
    const host = slot.querySelector('.trf-map-host');
    return { mounted: true, hasHost: !!host };
  }, route);
}

async function readPanel(page) {
  return page.evaluate(async () => {
    const slot = document.getElementById('trf-harness-slot');
    const host = slot && slot.querySelector('.trf-map-host');
    // Let the lazy Leaflet loader settle before reading the drawn line.
    for (let i = 0; i < 40 && !(host && host._tdLeafletMap); i++) {
      await new Promise((res) => setTimeout(res, 100));
    }
    const poly = host && host._tdLeafletPolyline;
    const drawn = poly && typeof poly.getLatLngs === 'function' ? poly.getLatLngs() : null;
    // The stop pins, read BOTH ways: the layer's own markers (where they are)
    // and the rendered chips (what the user sees). A pin that exists only in
    // one of the two is not a pin.
    const layer = host && host._tdLeafletStopLayer;
    const pins = (layer && typeof layer.getLayers === 'function')
      ? layer.getLayers().map((m) => {
          const ll = m.getLatLng();
          const el = m.getElement && m.getElement();
          return {
            lat: ll.lat, lon: ll.lng,
            text: el ? String(el.textContent || '').trim() : '',
            label: el ? (el.getAttribute('aria-label') || '') : '',
          };
        })
      : [];
    const domPins = host
      ? Array.from(host.querySelectorAll('.td-leaflet-stop-icon')).map((el) => ({
          text: String(el.textContent || '').trim(),
          label: el.getAttribute('aria-label') || '',
        }))
      : [];
    const details = slot && slot.querySelector('[data-bind="trf-details"]');
    const body = slot && slot.querySelector('[data-bind="trf-details-body"]');
    return {
      rows: slot ? slot.querySelector('[data-bind="trf-wps"]').innerHTML : '',
      sub: slot ? String(slot.querySelector('[data-bind="trf-sub"]').textContent) : '',
      drawn: drawn ? drawn.map((ll) => [ll.lat, ll.lng]) : null,
      pins: pins,
      domPins: domPins,
      detailsHidden: details ? details.hidden : null,
      detailsCount: (() => {
        const c = slot && slot.querySelector('[data-bind="trf-details-count"]');
        return c ? String(c.textContent) : null;
      })(),
      bodyHidden: body ? body.hidden : null,
      bodyHtml: body ? body.innerHTML : '',
      stored: (() => {
        try { return JSON.parse(window.localStorage.getItem('td_wp_checkins') || '[]'); }
        catch (_) { return null; }
      })(),
    };
  });
}

async function main() {
  const child = await startHarness();
  const browser = await launchAny();
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e && e.message)));

  try {
    await page.goto(`http://127.0.0.1:${PORT}/`, { waitUntil: 'domcontentloaded' });
    // The shell boot is what publishes the widget + the shared seams.
    await page.waitForFunction(
      () => typeof window.mountTripRouteFull === 'function'
        && !!(window.RouteUiHelpers && window.RouteUiHelpers.routeStepsHtml)
        && typeof window.WaypointCheckins === 'object',
      { timeout: 30000 }
    );
    // The harness page boots without a session, so the app raises its server-error
    // modal; it is unrelated to this panel and its overlay would swallow the
    // real pointer clicks below (same dismissal the sibling harnesses do).
    await page.evaluate(() => {
      try { window.globalCloseSharedModal('smc-server-error'); } catch (_) {}
      document.querySelectorAll('.shared-modal-overlay').forEach((el) => el.remove());
      try { window.localStorage.removeItem('td_wp_checkins'); } catch (_) {}
    });

    const mount = await mountPanel(page, ROUTE);
    ok('the widget mounts in the live page with the canonical preview host',
      mount && mount.mounted && mount.hasHost, JSON.stringify(mount));
    await page.waitForTimeout(2500);

    const first = await readPanel(page);
    const drawn = first.drawn || [];
    ok('the polyline is the CALCULATED geometry (4 vertices), not the 3 stop hops',
      drawn.length === GEO.length, 'drawn=' + drawn.length + ' want=' + GEO.length);
    ok('and it is in [lat, lon] order, vertex by vertex',
      drawn.length > 1 && Math.abs(drawn[1][0] - GEO[1][1]) < 1e-6
        && Math.abs(drawn[1][1] - GEO[1][0]) < 1e-6,
      JSON.stringify(drawn[1] || null));
    // ── The stops ON the line (user request) ────────────────────────────────
    // One pin per INTERMEDIATE stop, sitting on the geometry vertex the router
    // went through (way_points = [0,1,3], so the middle stop belongs on v1 —
    // NOT on the coordinate typed, which is off the routed line).
    ok('the stop between the ends is pinned on the map',
      first.pins.length === 1 && first.domPins.length === 1,
      'layer=' + JSON.stringify(first.pins) + ' dom=' + JSON.stringify(first.domPins));
    ok('and it sits ON the drawn line, not on the coordinate typed',
      first.pins.length === 1
        && Math.abs(first.pins[0].lat - GEO[1][1]) < 1e-6
        && Math.abs(first.pins[0].lon - GEO[1][0]) < 1e-6,
      JSON.stringify(first.pins[0] || null) + ' want ' + JSON.stringify([GEO[1][1], GEO[1][0]]));
    ok('the pin reads as the stop\u2019s ordinal in the chain',
      first.domPins[0] && first.domPins[0].text === '2',
      JSON.stringify(first.domPins[0] || null));
    ok('and names the stop it marks, so a numbered chip is not a mystery',
      first.domPins[0] && /Canyon View/.test(first.domPins[0].label),
      JSON.stringify((first.domPins[0] || {}).label || null));
    // The chip must be STYLED where it renders (the shell-wide rule), not an
    // unstyled Leaflet box — the whole point of a numbered pin.
    const pinStyle = await page.evaluate(() => {
      const el = document.querySelector('#trf-harness-slot .td-leaflet-stop-icon');
      if (!el) return null;
      const cs = getComputedStyle(el);
      const r = el.getBoundingClientRect();
      return { radius: cs.borderTopLeftRadius, border: cs.borderTopWidth, weight: cs.fontWeight, w: Math.round(r.width) };
    });
    ok('the pin is styled by the shell stylesheet (circular chip, not a bare box)',
      !!pinStyle && parseFloat(pinStyle.radius) >= 9 && parseFloat(pinStyle.border) >= 1
        && pinStyle.weight === '800' && pinStyle.w >= 18,
      JSON.stringify(pinStyle));
    ok('and no VERTEX of the line gained a pin — only stops are pinned',
      first.domPins.length === 1 && (first.drawn || []).length === GEO.length,
      'pins=' + first.domPins.length + ' vertices=' + (first.drawn || []).length);

    ok('the stop rows still list every stop',
      (first.rows.match(/class="trf-wp[ "]/g) || []).length === 3,
      'rows=' + ((first.rows.match(/class="trf-wp[ "]/g) || []).length));
    ok('every unchecked stop offers a check-in action',
      (first.rows.match(/class="trf-wp-checkin"/g) || []).length === 3,
      'buttons=' + ((first.rows.match(/class="trf-wp-checkin"/g) || []).length));

    ok('route details are offered, DEFAULT COLLAPSED',
      first.detailsHidden === false && first.bodyHidden === true,
      'details=' + first.detailsHidden + ' body=' + first.bodyHidden);
    ok('and the disclosure says how many steps are behind it',
      first.detailsCount === '3 steps', String(first.detailsCount));
    ok('with the shared step list inside (semantic <ol>, provider markup stripped)',
      /<ol class="trf-step-list">/.test(first.bodyHtml)
        && (first.bodyHtml.match(/class="trf-step-row"/g) || []).length === 3
        && first.bodyHtml.indexOf('<b>') === -1
        && first.bodyHtml.indexOf('Head north') !== -1,
      first.bodyHtml.slice(0, 160));

    // Expand it with a real click (the control is a real button, not a proxy).
    await page.click('#trf-harness-slot #trf-details-toggle');
    await page.waitForTimeout(200);
    const expanded = await readPanel(page);
    ok('clicking the control reveals the steps',
      expanded.bodyHidden === false
        && (await page.getAttribute('#trf-details-toggle', 'aria-expanded')) === 'true',
      'body=' + expanded.bodyHidden);

    // Check in the second stop with a real click on its own button.
    await page.click('#trf-harness-slot .trf-wp-checkin[data-trf-wp-idx="1"]');
    await page.waitForTimeout(400);
    const after = await readPanel(page);
    const stored = (after.stored || []).filter((r) => r && r.routeKey === ROUTE.routeId);
    ok('clicking a stop\u2019s check-in writes the canonical route-scoped record',
      stored.length === 1 && stored[0].wpId === 'wp-1'
        && stored[0].lat === ROUTE.waypoints[1].lat && stored[0].lon === ROUTE.waypoints[1].lon,
      JSON.stringify(stored));
    ok('the row updates in place — done state, no duplicate action, the line stays',
      after.rows.indexOf('data-trf-wp-idx="1"') === -1
        && after.rows.indexOf('trf-wp--done') !== -1
        && (after.rows.match(/class="trf-wp-checkin"/g) || []).length === 2,
      'buttons=' + ((after.rows.match(/class="trf-wp-checkin"/g) || []).length));
    ok('and the progress subline advances',
      after.sub.indexOf('1/3') !== -1, after.sub);
    ok('the drawn line survived the check-in (no remount, no rebuilt map)',
      (after.drawn || []).length === GEO.length,
      'drawn=' + ((after.drawn || []).length));
    ok('and so did the stop pin (the re-render never rebuilds the map)',
      (after.domPins || []).length === 1 && after.domPins[0].text === '2',
      JSON.stringify(after.domPins || []));

    // ── The SAME stop, marked by the OTHER surface (user request: the Trip
    // Route panel and the designer card mark the same points) ─────────────
    const card = await page.evaluate(async (r) => {
      const root = document.createElement('div');
      root.id = 'tmc-harness-root';
      root.innerHTML = '<div id="td-canvas-map-card"><div class="td-insp-map"></div></div>';
      document.body.appendChild(root);
      const init = (typeof window.TripMapPreviewCard === 'object'
        && typeof window.TripMapPreviewCard.initRouteMap === 'function')
        ? window.TripMapPreviewCard.initRouteMap(root, r) : 'no-card';
      const host = root.querySelector('#td-canvas-leaflet-host');
      for (let i = 0; i < 40 && !(host && host._tdLeafletMap); i++) {
        await new Promise((res) => setTimeout(res, 100));
      }
      const layer = host && host._tdLeafletStopLayer;
      const pins = (layer && typeof layer.getLayers === 'function')
        ? layer.getLayers().map((m) => { const ll = m.getLatLng(); return [ll.lat, ll.lng]; })
        : [];
      const chips = host ? Array.from(host.querySelectorAll('.td-leaflet-stop-icon')) : [];
      return { init: init, pins: pins, chips: chips.map((el) => String(el.textContent || '').trim()) };
    }, ROUTE);
    ok('the designer card pins the same stop from the same rule',
      card.pins.length === 1 && card.chips.length === 1 && card.chips[0] === '2',
      JSON.stringify(card));
    ok('and it marks the SAME point the panel does',
      card.pins.length === 1 && first.pins.length === 1
        && Math.abs(card.pins[0][0] - first.pins[0].lat) < 1e-9
        && Math.abs(card.pins[0][1] - first.pins[0].lon) < 1e-9,
      JSON.stringify({ card: card.pins[0] || null, panel: first.pins[0] || null }));

    await page.screenshot({ path: path.join(__dirname, 'trf-full-panel.png') });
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
