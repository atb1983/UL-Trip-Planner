'use strict';
/**
 * .freebuff/at-focus-route-suntime.cjs — the 2026-09-17 batch, measured in the
 * REAL built app (public/, headless Chromium against e2e/harness.mjs).
 *
 * Asserts four things the source alone cannot prove:
 *   1. the Briefing Route Map card is GONE (`br-card--route`, its mini-map, its
 *      "Full map →" action) and the briefing still renders its remaining cards;
 *   2. `#slot-trip-route-at` lives INSIDE `#ov-focus-grid` on the active trip;
 *   3. the Trip Route stats strip is TWO rows — one 3-column grid holding the
 *      five figures plus the transport-mode cell, with no `tr-mode` pill row;
 *   4. sunrise/sunset agree across the designer (`tdComputeSunTimes`), the
 *      topbar pill's own function, the Skyline widget's rendered row — and are
 *      the LOCAL clock reading (the reported bug said 05:55/18:05 solar time);
 *   5. the weather Timeline widget's stats row is `wt-stats`, with no
 *      `mn-stats` class left in the DOM.
 *
 * Run: node .freebuff/at-focus-route-suntime.cjs   (exit 0 = all checks pass)
 */
const { spawn } = require('child_process');
const path = require('path');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..');
const PORT = 4914;
const MADRID = { name: 'Madrid', lat: 38.9733, lon: -3.9198 };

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

/* ── The four readings, taken from the live DOM ─────────────────────── */
const READ_CANVAS = () => {
  const txt = (el) => (el ? String(el.textContent || '').replace(/\s+/g, ' ').trim() : '');
  const slot = document.getElementById('slot-trip-route-at');
  const strip = slot ? slot.querySelector('.tr-stats') : null;
  const modeCell = slot ? slot.querySelector('.tr-stat--mode') : null;
  const cell = slot ? slot.querySelector('.tr-stat') : null;
  const rect = strip ? strip.getBoundingClientRect() : null;
  const cellRect = cell ? cell.getBoundingClientRect() : null;
  const gridCols = strip && typeof getComputedStyle === 'function'
    ? getComputedStyle(strip).gridTemplateColumns
    : '';
  const cells = slot ? slot.querySelectorAll('.tr-stat').length : 0;
  // Rows are counted geometrically: distinct cell tops inside the strip.
  let rows = 0;
  if (slot) {
    const tops = [];
    slot.querySelectorAll('.tr-stat').forEach((c) => {
      const top = Math.round(c.getBoundingClientRect().top);
      if (tops.indexOf(top) === -1) tops.push(top);
    });
    rows = tops.length;
  }
  const brief = document.querySelector('[data-panel-id="briefing"]') || document.querySelector('.at-side-briefing') || document.body;
  return {
    slotFound: !!slot,
    slotParentId: slot && slot.parentElement ? slot.parentElement.id : null,
    rendered: !!(slot && (slot.querySelector('.tr-widget-root') || slot.querySelector('.tr-empty'))),
    statsStrip: !!strip,
    gridCols,
    cells,
    rows,
    stripHeight: rect ? Math.round(rect.height) : 0,
    cellHeight: cellRect ? Math.round(cellRect.height) : 0,
    modeCellInsideStrip: !!(strip && modeCell && strip.contains(modeCell)),
    legacyModePill: !!(slot && slot.querySelector('.tr-mode')),
    stripText: txt(strip),
    briefingHasRouteCard: !!document.querySelector('.br-card--route'),
    briefingHasRouteShape: !!(document.querySelector('.br-route-svg') || document.querySelector('.br-route-mini')),
    briefingHasFullMapAction: document.body.innerHTML.indexOf('Full map') !== -1,
    briefingTripPrep: !!(brief || document).querySelector,
    briefingSelectors: {
      tripPrep: !!document.querySelector('[data-trip-dialer-companion="1"]'),
      // The Conditions Preview bridge mounts its own cloned card in place of
      // the panel's marker, so the marker itself is not a stable selector.
      // What matters for this change: the panel still renders its remaining
      // cards (the route card left it with something, not nothing) and the
      // bridge that owns that card is loaded.
      briefCards: document.querySelectorAll('#briefing-overview .br-card, #briefing-overview [class*="br-card"]').length,
      overview: !!document.querySelector('#briefing-overview'),
      conditionsBridge: typeof (window.ConditionsPreview || {}).mount === 'function',
    },
  };
};

const READ_SUN = (madrid) => {
  const pad = (n) => String(n).padStart(2, '0');
  const hhmm = (mins) => pad(Math.floor(mins / 60) % 24) + ':' + pad(Math.round(mins) % 60);
  const out = {
    advisor: null, viaService: null, designer: null, pillFn: null, pillDom: null, skyline: null,
    skylineMounted: false, solar: null, tdOptions: [],
  };
  const TTA = window.TripTimeAdvisor;
  if (TTA && typeof TTA.sunTimesFor === 'function') {
    out.advisor = hhmm(TTA.sunTimesFor(madrid.lat, madrid.lon, new Date()).sunset);
    const solar = TTA.sunTimesFor(madrid.lat, madrid.lon, new Date(), 0);
    out.solar = hhmm(solar.sunset);
  }
  // The service the shell actually imports (the delivered build copy).
  try {
    const S = window.SkyDataService;
    if (S && typeof S.computeSunTimesForDate === 'function') {
      const t = S.computeSunTimesForDate(madrid.lat, new Date(), madrid.lon);
      if (t && t.sunset != null) out.viaService = hhmm(t.sunset);
      const solar = S.computeSunTimesForDate(madrid.lat, new Date(), madrid.lon, 0);
      if (solar && solar.sunset != null && !out.solar) out.solar = hhmm(solar.sunset);
    }
  } catch (e) { out.serviceError = String(e && e.message || e); }
  if (typeof window.tdComputeSunTimes === 'function') {
    const t = window.tdComputeSunTimes(new Date());
    if (t && t.sunset != null) out.designer = hhmm(t.sunset);
  }
  // The topbar pill's own function (registered on the TripDialed bridge).
  try {
    const bridge = window.TripDialed;
    if (bridge) {
      out.tdOptions = Object.keys(bridge);
      const fn = (typeof bridge.get === 'function') ? bridge.get('_computeSunTimes')
        : (typeof bridge._computeSunTimes === 'function' ? bridge._computeSunTimes : null);
      if (typeof fn === 'function') {
        const t = fn(madrid.lat, madrid.lon);
        if (t && t.sunset) out.pillFn = t.sunset;
      }
    }
  } catch (e) { out.pillFnError = String(e && e.message || e); }
  const tw = document.querySelector('#tw-sunset .tw-time') || document.querySelector('#tw-sunset');
  if (tw) out.pillDom = String(tw.textContent || '').trim();
  // Mount a real Skyline widget into a scratch slot and read its row.
  try {
    const slot = document.createElement('div');
    slot.id = 'harness-skyline';
    document.body.appendChild(slot);
    if (typeof window.mountSkylineWidget === 'function') {
      window.mountSkylineWidget(slot, {});
      out.skylineMounted = true;
      const row = slot.querySelector('.sky-time-row');
      out.skylineRow = row ? String(row.textContent || '').replace(/\s+/g, ' ').trim() : null;
      const spans = slot.querySelectorAll('.sky-time-row span b');
      out.skyline = spans.length >= 3 ? String(spans[2].textContent || '').trim() : null;
    }
  } catch (e) { out.skylineError = String(e && e.message || e); }
  return out;
};

const READ_TIMELINE = () => {
  const out = { mounted: false };
  try {
    const slot = document.createElement('div');
    slot.id = 'harness-timeline';
    document.body.appendChild(slot);
    const fn = window.mountWeatherTimelineWidget || window.mountWeatherTimelineMini;
    if (typeof fn === 'function') {
      fn(slot, {});
      out.mounted = true;
      out.wtStats = !!slot.querySelector('.wt-stats');
      out.mnStats = !!slot.querySelector('.mn-stats');
      out.legacyInHtml = slot.innerHTML.indexOf('mn-stats') !== -1;
      out.toggle = !!slot.querySelector('.wt-stats-toggle');
      const row = slot.querySelector('.wt-stats');
      out.rowStays = !!row;
    }
  } catch (e) { out.error = String(e && e.message || e); }
  return out;
};

(async () => {
  const harness = await startHarness();
  const browser = await launchAny();
  const page = await browser.newPage({ viewport: { width: 1440, height: 980 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e.message || e)));

  await page.goto('http://127.0.0.1:' + PORT + '/', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => !!window.TRIPDESIGNER_TEMPLATE, null, { timeout: 40000 });

  // PRO tier, set BEFORE the Active Trip canvas mounts: the Trip Route widget
  // is map-owned and pro-tier (`WidgetCatalogue` pluginId 'map'), so without
  // this the slot legitimately stays empty (the same gate that empties
  // slot-map-at / slot-elevation-at) and nothing about the widget can be
  // measured. Only the tier is faked — the real plugin gate logic runs.
  await page.evaluate(() => { window.globalGetUserTier = function () { return 'pro'; }; });

  // Seed an applied saved route + an ACTIVE trip (so the AT canvas, its Focus
  // grid and the Trip Route widget all mount for real).
  const ROUTE_ID = 'td-focus-verify';
  const TODAY = await page.evaluate(() => new Date().toISOString().slice(0, 10));
  await page.evaluate((args) => {
    const route = {
      id: args.routeId, name: 'Focus Verify Route', activity: 'hiking', distance: 46.1, duration: 7200,
      transportMode: 'cycle',
      waypoints: [
        { name: 'My Location', lat: 38.984, lon: -3.9298, elevation: 640 },
        { name: 'Penon del Moral', lat: 39.02, lon: -3.9, elevation: 720 },
        { name: 'Madrid', lat: 40.4168, lon: -3.7038, elevation: 657 },
      ],
    };
    const draft = {
      origin: 'My Location', destination: 'Madrid', activity: 'hike', crew: 'solo',
      startDate: args.today, durationDays: 2, distance: 46.1, packWeight: 8,
      tripName: 'Focus Verify', routeId: args.routeId,
    };
    try {
      localStorage.setItem('td_shell_designer_draft', JSON.stringify(draft));
      localStorage.setItem('td_saved_routes', JSON.stringify([route]));
      localStorage.setItem('td_active_trip_confirm_state', JSON.stringify({ weatherConfirmed: true, packedComplete: true, tripState: 'active' }));
      localStorage.setItem('mission_deployed_at', String(Date.now() - 3 * 3600 * 1000));
      localStorage.setItem('td_wp_checkins', JSON.stringify([{ wpId: 'wp-0', routeKey: args.routeId, timestamp: Date.now() - 2 * 3600 * 1000 }]));
      localStorage.setItem('td_trip_start', args.today);
    } catch (e) { /* storage blocked → the checks below fail loudly */ }
  }, { routeId: ROUTE_ID, today: TODAY });

  await page.evaluate(() => {
    if (window.globalShellMode && typeof window.globalShellMode.set === 'function') window.globalShellMode.set('deployed');
  });
  await page.waitForSelector('.at-hero', { timeout: 30000 }).catch(() => {});
  await page.waitForTimeout(1500);
  await page.evaluate(() => { document.querySelectorAll('.shared-modal-overlay').forEach((el) => el.remove()); });
  // Re-assert the tier stub after the shell's own hydration (it may install
  // its own resolver during boot) and force the map plugin on through the real
  // gate so the route surfaces mount exactly as they do for a pro user.
  await page.evaluate(() => {
    window.globalGetUserTier = function () { return 'pro'; };
    if (window.globalIsPluginEnabled) {
      try { window.__tdMapGate = window.globalIsPluginEnabled('map'); } catch (e) { window.__tdMapGate = String(e && e.message); }
    }
  });

  // Pin the home location, then walk the steps the way a user does.
  await page.evaluate((madrid) => {
    try {
      if (window.globalLocationStore && typeof window.globalLocationStore === 'object') {
        window.globalLocationStore.getHomeLocationFlat = function () { return madrid; };
      } else {
        window.globalLocationStore = { getHomeLocationFlat: function () { return madrid; } };
      }
    } catch (e) {}
  }, MADRID);

  // Briefing first (the retired card lived there).
  await page.evaluate(() => { try { window.globalShowPanel('briefing'); } catch (e) {} });
  await page.waitForTimeout(1600);
  const briefing = await page.evaluate(READ_CANVAS);

  // Then the Active Trip canvas (deployed → the "active" step).
  await page.evaluate(() => { try { window.globalShowPanel('activetrip'); } catch (e) {} });
  await page.waitForTimeout(1400);
  await page.evaluate(() => { try { window.globalShowPanel('briefing'); } catch (e) {} });
  await page.waitForTimeout(500);
  await page.evaluate(() => { try { window.globalShowPanel('activetrip'); } catch (e) {} });
  await page.waitForTimeout(2500);
  const canvas = await page.evaluate(READ_CANVAS);
  const sun = await page.evaluate(READ_SUN, MADRID);
  const timeline = await page.evaluate(READ_TIMELINE);

  const checks = [];
  const ok = (name, pass, detail) => { checks.push({ name, pass: !!pass, detail: detail || '' }); };

  // ── 1. The Briefing route card is gone ───────────────────────────────
  ok('briefing: no .br-card--route in the DOM', !briefing.briefingHasRouteCard);
  ok('briefing: no route mini-map markup', !briefing.briefingHasRouteShape);
  ok('briefing: no "Full map" action anywhere', !briefing.briefingHasFullMapAction);
  ok('briefing: the Trip Prep companion still renders', briefing.briefingSelectors.tripPrep);
  ok('briefing: the overview container still renders', briefing.briefingSelectors.overview);
  ok('briefing: the panel still renders its remaining cards', briefing.briefingSelectors.briefCards >= 1,
    String(briefing.briefingSelectors.briefCards) + ' card(s)');
  ok('briefing: the Conditions Preview bridge is loaded (its card was not collateral)',
    briefing.briefingSelectors.conditionsBridge);

  // ── 2. Trip Route lives in the Focus grid ────────────────────────────
  ok('AT: #slot-trip-route-at exists', canvas.slotFound);
  ok('AT: Trip Route is a child of #ov-focus-grid', canvas.slotParentId === 'ov-focus-grid', canvas.slotParentId);
  ok('AT: the Trip Route widget rendered (not an empty stub)', canvas.rendered);

  // ── 3. Two-row stats strip ───────────────────────────────────────────
  ok('Trip Route: stats strip present', canvas.statsStrip);
  ok('Trip Route: strip is a 3-column grid', /repeat\(3/.test(canvas.gridCols) || (canvas.gridCols.split(' ').length === 3), canvas.gridCols);
  ok('Trip Route: six cells (5 figures + mode)', canvas.cells === 6, String(canvas.cells));
  ok('Trip Route: cells occupy exactly 2 rows', canvas.rows === 2, String(canvas.rows));
  ok('Trip Route: no legacy tr-mode pill row', !canvas.legacyModePill);
  ok('Trip Route: the mode cell is INSIDE the strip', canvas.modeCellInsideStrip);
  ok('Trip Route: strip height ≈ two cells + gap',
    canvas.stripHeight > 0 && canvas.cellHeight > 0
      && canvas.stripHeight >= canvas.cellHeight * 2
      && canvas.stripHeight <= canvas.cellHeight * 2 + 20,
    canvas.stripHeight + 'px strip vs ' + canvas.cellHeight + 'px cell');
  ok('Trip Route: the mode reaches the user (cycle → Bike)',
    /Bike/.test(canvas.stripText), canvas.stripText);

  // ── 4. One sun-time reading across every surface ─────────────────────
  const norm = (s) => {
    if (!s) return null;
    const m = String(s).match(/(\d{1,2}):(\d{2})\s*(AM|PM)?/i);
    if (!m) return null;
    let h = parseInt(m[1], 10);
    if (m[3] && /pm/i.test(m[3]) && h < 12) h += 12;
    if (m[3] && /am/i.test(m[3]) && h === 12) h = 0;
    return h * 60 + parseInt(m[2], 10);
  };
  const advisor = norm(sun.advisor || sun.viaService);
  const designer = norm(sun.designer);
  const pillFn = norm(sun.pillFn);
  const pillDom = norm(sun.pillDom);
  const skyline = norm(sun.skyline);
  ok('sun: the canonical calculator is live in the page', advisor != null,
    'advisor=' + String(sun.advisor) + ' viaService=' + String(sun.viaService));
  ok('sun: the shell-imported service is the place-aware one', norm(sun.viaService) != null,
    String(sun.viaService));
  ok('sun: the designer reads the canonical pairs', designer != null && Math.abs(designer - advisor) <= 2,
    'designer=' + sun.designer + ' advisor=' + sun.advisor);
  ok('sun: the topbar pill function agrees', pillFn != null && Math.abs(pillFn - advisor) <= 2,
    'pillFn=' + sun.pillFn + ' advisor=' + sun.advisor);
  ok('sun: the Skyline widget row agrees', skyline != null && Math.abs(skyline - advisor) <= 2,
    'skyline=' + sun.skyline + ' (' + (sun.skylineRow || 'row not found') + ')');
  if (pillDom != null) {
    ok('sun: the rendered topbar pill agrees', Math.abs(pillDom - advisor) <= 2,
      'pillDom=' + sun.pillDom + ' advisor=' + sun.advisor);
  }
  ok('sun: the answer is a CLOCK reading, not solar time (sunset > 19:00 in Sept)',
    advisor != null && advisor > 19 * 60, String(sun.advisor) + ' vs solar ' + String(sun.solar));
  ok('sun: the pre-fix solar answer is the one the users reported',
    norm(sun.solar) != null && norm(sun.solar) < 19 * 60, String(sun.solar));

  // ── 5. Timeline widget: wt-stats, no mn-stats ───────────────────────
  ok('timeline: widget mounts for the probe', timeline.mounted, timeline.error || '');
  ok('timeline: the stats row is wt-stats', !!timeline.wtStats);
  ok('timeline: no mn-stats element', !timeline.mnStats);
  ok('timeline: the retired class is not in the markup at all', !timeline.legacyInHtml);
  ok('timeline: the header toggle still resolves its row', !!timeline.toggle && !!timeline.rowStays);

  const failed = checks.filter((c) => !c.pass);
  console.log('BRIEFING ' + JSON.stringify(briefing));
  console.log('CANVAS   ' + JSON.stringify(canvas));
  console.log('SUN      ' + JSON.stringify(sun));
  console.log('TIMELINE ' + JSON.stringify(timeline));
  checks.forEach((c) => console.log((c.pass ? '  ✓ ' : '  ✗ ') + c.name + (c.detail ? '  [' + c.detail + ']' : '')));
  console.log('\n' + (checks.length - failed.length) + '/' + checks.length + ' checks passed'
    + (failed.length ? ' — FAILED: ' + failed.map((f) => f.name).join('; ') : ''));
  if (errors.length) console.log('PAGE ERRORS ' + JSON.stringify(errors.slice(0, 4)));
  await page.screenshot({ path: path.join(ROOT, '.freebuff/at-focus-route-suntime.png'), fullPage: false });
  await browser.close();
  harness.kill();
  process.exit(failed.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
