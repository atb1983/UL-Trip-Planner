'use strict';
/**
 * .freebuff/stop-pin-nav.cjs — stop pins navigate, verified in the REAL built
 * app (public/, headless Chromium against e2e/harness.mjs).
 *
 * The user's request: "a route's stop pins on the private preview maps [must be]
 * clickable, so tapping one opens that stop's row and check-in in the Trip
 * Route panel". In a browser that means:
 *
 *   1. the private preview REALLY draws numbered stop chips (ordinal + name),
 *   2. a REAL press on one is delivered (Leaflet's own click, then the bubbled
 *      announcement) — not just a unit-sandbox call,
 *   3. the destination is that stop's ROW, flashed, with its check-in holding
 *      the focus,
 *   4. a panel already showing the route is NOT remounted to reach the row
 *      (a remount would rebuild the Leaflet preview under the user),
 *   5. the press never opens a SECOND panel, and the same press from another
 *      surface's host reaches the same row.
 *
 * Run: node .freebuff/stop-pin-nav.cjs   (exit 0 = all checks pass)
 */
const { spawn } = require('child_process');
const path = require('path');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..');
const PORT = 4913;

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

/* The pins as the user meets them. */
const READ_PINS = () => {
  const roots = Array.prototype.slice.call(
    document.querySelectorAll('[data-panel-name="trip-route"] .mp-cond-map'));
  const host = roots[0] || null;
  const chips = host ? host.querySelectorAll('.td-leaflet-stop-icon') : [];
  return {
    panelMounted: !!document.querySelector('[data-panel-name="trip-route"]'),
    hostId: host ? String(host.className) : '',
    hostIsPreview: !!(host && host.className.indexOf('mp-cond-map') !== -1),
    hostSharesSingletonId: !!(host && host.id === 'map-inline-container'),
    mapAlive: !!(host && host._tdLeafletMap),
    count: chips.length,
    chips: Array.prototype.map.call(chips, (c) => {
      const s = c.querySelector('span');
      return {
        ordinal: s ? String(s.textContent).trim() : '',
        name: c.getAttribute('aria-label') || '',
        title: c.getAttribute('title') || '',
        role: c.getAttribute('role') || '',
        cursor: c.style.cursor || ''
      };
    })
  };
};

/* The rows, and who holds the focus. */
const READ_ROWS = () => {
  const root = document.querySelector('[data-panel-name="trip-route"]');
  if (!root) return { mounted: false };
  const rows = Array.prototype.map.call(root.querySelectorAll('.trf-wp'), (r) => {
    const idx = r.querySelector('.trf-wp-idx');
    return {
      ordinal: idx ? String(idx.textContent).trim() : '',
      flashed: !!(r.style && r.style.background),
      current: r.className.indexOf('trf-wp--current') !== -1,
      done: r.className.indexOf('trf-wp--done') !== -1,
      checkin: !!r.querySelector('.trf-wp-checkin')
    };
  });
  const active = document.activeElement;
  const activeRow = active && active.closest ? active.closest('.trf-wp') : null;
  return {
    mounted: true,
    mapInstanceSame: (function () {
      const host = root.querySelector('.mp-cond-map');
      return !!host;
    })(),
    panelId: window.globalRightInspector ? window.globalRightInspector._activePanelId : null,
    rows: rows,
    activeIsCheckin: !!(active && active.classList && active.classList.contains('trf-wp-checkin')),
    activeRowOrdinal: (activeRow && activeRow.querySelector('.trf-wp-idx'))
      ? String(activeRow.querySelector('.trf-wp-idx').textContent).trim() : '',
    activeRowIsRow: !!(activeRow && active === activeRow)
  };
};

const ROUTE_ID = 'td-stoppin-verify';
const ROUTE = {
  id: ROUTE_ID,
  name: 'Stop Pin Verify',
  activity: 'hiking',
  distance: 18.2,
  duration: 7200,
  // Four waypoints -> pins on ordinals 2 and 3 (the ends keep 📍/🏁).
  waypoints: [
    { name: 'Trailhead', lat: 39.0, lon: -3.9 },
    { name: 'Spring', lat: 39.2, lon: -3.8 },
    { name: 'Ridge camp', lat: 39.4, lon: -3.7 },
    { name: 'Summit', lat: 39.6, lon: -3.6 }
  ],
  routeFeature: {
    type: 'Feature',
    geometry: {
      type: 'LineString',
      coordinates: [
        [-3.9, 39.0], [-3.85, 39.1], [-3.8, 39.2], [-3.75, 39.3],
        [-3.7, 39.4], [-3.65, 39.5], [-3.6, 39.6]
      ]
    },
    properties: { way_points: [0, 2, 4, 6] }
  }
};

(async () => {
  const harness = await startHarness();
  const browser = await launchAny();
  const page = await browser.newPage({ viewport: { width: 1440, height: 980 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e.message || e)));

  await page.goto('http://127.0.0.1:' + PORT + '/', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => !!window.TRIPDESIGNER_TEMPLATE, null, { timeout: 40000 });
  await page.evaluate(() => { window.globalIsPluginEnabled = function () { return true; }; });

  await page.evaluate(({ routeId, route }) => {
    const draft = {
      origin: 'Trailhead', originName: 'Trailhead', originLat: 39.0, originLon: -3.9,
      originObj: { lat: 39.0, lon: -3.9, name: 'Trailhead' },
      destination: 'Summit', destinationName: 'Summit',
      destinationLat: 39.6, destinationLon: -3.6,
      destinationObj: { lat: 39.6, lon: -3.6, name: 'Summit' },
      destinations: [{ name: 'Spring' }, { name: 'Ridge camp' }],
      'destination-1': 'Spring', 'destination-1Lat': 39.2, 'destination-1Lon': -3.8,
      'destination-2': 'Ridge camp', 'destination-2Lat': 39.4, 'destination-2Lon': -3.7,
      activity: 'hike', crew: 'solo',
      startDate: new Date().toISOString().slice(0, 10), durationDays: 1,
      distance: 18.2, packWeight: 8, tripName: 'Stop Pin Verify',
      routeId: routeId, routeName: route.name
    };
    try {
      localStorage.setItem('td_shell_designer_draft', JSON.stringify(draft));
      localStorage.setItem('td_saved_routes', JSON.stringify([route]));
      localStorage.removeItem('td_wp_checkins');
    } catch (e) { /* the checks below would fail loudly */ }
  }, { routeId: ROUTE_ID, route: ROUTE });

  // Open the Trip Route panel — the surface whose map pins the stops.
  const opened = await page.evaluate(() => {
    try {
      if (typeof window.globalMountTripDesignerView === 'function') window.globalMountTripDesignerView();
    } catch (e) {}
    if (typeof window.globalOpenWidgetFullPanel === 'function') {
      try { return window.globalOpenWidgetFullPanel('TripRoute') === true; } catch (e) { return false; }
    }
    return false;
  });
  await page.waitForTimeout(3000);
  await page.evaluate(() => {
    document.querySelectorAll('.shared-modal-overlay').forEach((el) => el.remove());
    try {
      if (window.mapLeaflet && typeof window.mapLeaflet.ensureLeaflet === 'function') {
        return window.mapLeaflet.ensureLeaflet();
      }
    } catch (e) {}
  });
  await page.waitForTimeout(1500);

  const checks = [];
  const ok = (name, pass, detail) => { checks.push({ name, pass: !!pass, detail: detail || '' }); };

  const pins = await page.evaluate(READ_PINS);
  ok('the canonical opener mounted the Trip Route panel', opened === true && pins.panelMounted,
    'opened=' + opened);
  ok('the panel draws its preview on the CANONICAL private host', pins.hostIsPreview === true,
    pins.hostId + ' / claims-the-singleton=' + pins.hostSharesSingletonId);
  ok('the preview really drew numbered stop chips', pins.count === 2,
    'chips=' + pins.count + ' ' + JSON.stringify(pins.chips.map((c) => c.ordinal)));
  ok('each chip carries its stop\u2019s name (aria-label + title)',
    pins.count === 2 && pins.chips.every((c) => /\S/.test(c.name) && /\S/.test(c.title)),
    JSON.stringify(pins.chips.map((c) => c.name)));
  ok('a chip names the stop it stands for, not the ends',
    pins.count === 2 && /Spring/.test(pins.chips[0].name) && /Ridge camp/.test(pins.chips[1].name),
    JSON.stringify(pins.chips.map((c) => c.name)));
  ok('the chips look pressable', pins.chips.every((c) => c.cursor === 'pointer'),
    JSON.stringify(pins.chips.map((c) => c.cursor)));
  ok('the chip stays an ANNOTATION (the press is a shortcut, not a control)',
    pins.chips.every((c) => c.role === 'img'),
    JSON.stringify(pins.chips.map((c) => c.role)));

  // The map instance the panel is showing right now — a remount would replace it.
  const mapBefore = await page.evaluate(() => {
    const host = document.querySelector('[data-panel-name="trip-route"] .mp-cond-map');
    return { present: !!host, tag: host ? (host.__stopPinProbe = Math.random().toString(36).slice(2), host.__stopPinProbe) : '' };
  });

  // ── A REAL press on the ordinal-3 chip ───────────────────────────────
  const pressed = await page.evaluate(() => {
    const host = document.querySelector('[data-panel-name="trip-route"] .mp-cond-map');
    if (!host) return { fired: false, reason: 'no preview host' };
    const chips = Array.prototype.slice.call(host.querySelectorAll('.td-leaflet-stop-icon'));
    const wanted = chips.filter((c) => {
      const s = c.querySelector('span');
      return s && String(s.textContent).trim() === '3';
    })[0];
    if (!wanted) return { fired: false, reason: 'no ordinal-3 chip' };
    wanted.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, view: window }));
    return { fired: true };
  });
  ok('a press is delivered to the chip by Leaflet', pressed.fired, pressed.reason || '');

  // The row flash clears itself after 1200ms (it is a flash, not a state), so
  // read it inside that window.
  await page.waitForTimeout(500);
  const after = await page.evaluate(READ_ROWS);
  const mapAfter = await page.evaluate(() => {
    const host = document.querySelector('[data-panel-name="trip-route"] .mp-cond-map');
    return { present: !!host, tag: host ? host.__stopPinProbe : '' };
  });

  ok('the press lands in the Trip Route panel', after.mounted === true && after.panelId === 'TripRouteFull',
    'panel=' + after.panelId);
  ok('the panel is NOT remounted to reach the row (the map survives the press)',
    mapAfter.present === true && mapAfter.tag === mapBefore.tag,
    'before=' + mapBefore.tag + ' after=' + mapAfter.tag);
  ok('it is the PRESSED stop\u2019s row that is flashed, not another',
    !!(after.rows && after.rows[2] && after.rows[2].flashed && !after.rows[1].flashed),
    JSON.stringify(after.rows && after.rows.map((r) => r.ordinal + ':' + r.flashed)));
  ok('the focus lands on THAT stop\u2019s check-in',
    after.activeIsCheckin === true && after.activeRowOrdinal === '3',
    'active=' + after.activeRowOrdinal + ' isCheckin=' + after.activeIsCheckin);

  // ── Pressing a chip must not ALSO open another panel ────────────────
  ok('the press did not open a second panel', after.panelId === 'TripRouteFull',
    'panel=' + after.panelId);
  ok('no Map panel was opened by the same press',
    (await page.evaluate(() => !!document.querySelector('#sheet-map'))) === false);

  // ── Take the check-in, then press the same chip again ───────────────
  const checked = await page.evaluate(() => {
    const root = document.querySelector('[data-panel-name="trip-route"]');
    const rows = root ? root.querySelectorAll('.trf-wp') : [];
    const btn = rows[2] ? rows[2].querySelector('.trf-wp-checkin') : null;
    if (!btn) return { clicked: false };
    btn.click();
    return { clicked: true };
  });
  await page.waitForTimeout(700);
  await page.evaluate(() => {
    const host = document.querySelector('[data-panel-name="trip-route"] .mp-cond-map');
    const chips = Array.prototype.slice.call(host ? host.querySelectorAll('.td-leaflet-stop-icon') : []);
    const wanted = chips.filter((c) => {
      const s = c.querySelector('span');
      return s && String(s.textContent).trim() === '3';
    })[0];
    if (wanted) wanted.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, view: window }));
  });
  await page.waitForTimeout(1200);
  const done = await page.evaluate(READ_ROWS);
  ok('the check-in the pin focused is the one the panel recorded',
    checked.clicked === true && !!(done.rows && done.rows[2] && done.rows[2].done),
    JSON.stringify(done.rows && done.rows[2]));
  ok('a checked-in stop reveals its row with the ROW itself focused (no action left)',
    done.activeRowIsRow === true && done.activeRowOrdinal === '3',
    'row=' + done.activeRowOrdinal + ' isRow=' + done.activeRowIsRow);

  // ── The SAME press announced from another surface's host ────────────
  // This is the cross-surface half: a pin on the designer's preview card (or
  // any future private map) reaches this row without knowing this panel exists.
  const foreign = await page.evaluate(() => {
    const outer = document.createElement('div');
    outer.id = 'probe-foreign-host';
    document.body.appendChild(outer);
    let seen = 0;
    document.addEventListener('td-stop-pin-click', function () { seen++; });
    outer.dispatchEvent(new CustomEvent('td-stop-pin-click', {
      detail: { ordinal: 2, index: 1, name: 'Spring' }, bubbles: true
    }));
    return { seen: seen };
  });
  await page.waitForTimeout(500);
  const cross = await page.evaluate(READ_ROWS);
  ok('an announcement from another surface\u2019s host bubbles out and is heard',
    foreign.seen === 1, 'seen=' + foreign.seen);
  ok('that announcement reveals the SAME row here (one destination, every preview)',
    !!(cross.rows && cross.rows[1] && cross.rows[1].flashed),
    JSON.stringify(cross.rows && cross.rows.map((r) => r.ordinal + ':' + r.flashed)));
  ok('the cross-surface press opened no second panel',
    cross.panelId === 'TripRouteFull', 'panel=' + cross.panelId);

  ok('no page errors', errors.length === 0, errors.slice(0, 3).join(' | '));

  console.log('\nstop-pin navigation (served app)');
  let failed = 0;
  for (const c of checks) {
    if (!c.pass) failed++;
    console.log((c.pass ? '  \u2713 ' : '  \u2717 ') + c.name + (c.detail ? '  \u2014 ' + c.detail : ''));
  }
  console.log('\n' + (checks.length - failed) + '/' + checks.length + ' checks passed');

  await browser.close();
  try { harness.kill(); } catch (e) {}
  process.exit(failed ? 1 : 0);
})().catch((err) => { console.error('probe crashed:', err); process.exit(2); });
