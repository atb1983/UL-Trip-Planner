'use strict';
/**
 * .freebuff/designer-new-trip-route.cjs — what the TRIP DESIGNER shows when a
 * NEW trip is created while a previous trip's draft (with a loaded route) is
 * still in localStorage.
 *
 * User report: "I'm still seeing a loaded route in the trip designer when I
 * just created a new trip. in the trip designer we do not want to load a
 * previous 'draft'."
 *
 * The probe seeds a COMPLETE previous trip — an active-trip confirm state, a
 * saved route in the library, a draft associated with it (`routeId`/`routeName`),
 * an inline calculated route record (`route`), a named chain with coordinates,
 * a distance — boots the app in 'deployed', goes back to the dashboard and runs
 * the dashboard's own "Plan New Trip" CTA. Then it reads every route surface the
 * designer owns AND sweeps the whole canvas for any VISIBLE leaf element that
 * still names the old trip, so no surface can be missed.
 *
 * Run: node .freebuff/designer-new-trip-route.cjs
 */
const { spawn } = require('child_process');
const path = require('path');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..');
const PORT = 4991;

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

const out = [];
const say = (label, value) => out.push(String(label).padEnd(38) + ' : ' + value);

// A COMPLETE previous trip: library route + association + inline record.
function SEED() {
  try {
    window.localStorage.clear();
    window.localStorage.setItem('user_location_coords', JSON.stringify({ lat: 38.98, lon: -3.93 }));
    window.localStorage.setItem('user_location_name', 'Ciudad Real');
    window.localStorage.setItem('plugin_weather', 'true');
    window.localStorage.setItem('plugin_map', 'true');
    // The saved-route library entry the old trip was associated with.
    window.localStorage.setItem('td_saved_routes', JSON.stringify([{
      id: 'route-old-1', name: 'OLD Ridge Loop', distance: 42.5, duration: 3.2,
      waypoints: [
        { name: 'Old Start', lat: 40.4168, lon: -3.7038 },
        { name: 'Old End', lat: 40.5, lon: -3.6 },
      ],
      feature: { type: 'Feature', geometry: { type: 'LineString', coordinates: [[-3.7038, 40.4168], [-3.6, 40.5]] } },
    }]));
    // An in-progress (deployed) trip, so the app boots into 'deployed'.
    window.localStorage.setItem('td_active_trip_confirm_state', JSON.stringify({
      tripState: 'active', deployedAt: Date.now(),
      draft: { origin: 'Old Start', destination: 'Old End' },
    }));
    const startIso = new Date(Date.now() + 86400000).toISOString();
    window.localStorage.setItem('td_shell_designer_draft', JSON.stringify({
      name: 'OLD Caldera Trek', tripName: 'OLD Caldera Trek',
      activity: 'hike', intensity: 'moderate',
      origin: 'Old Start', originName: 'Old Start', originLat: 40.4168, originLon: -3.7038,
      destination: 'Old End', destinationName: 'Old End', destinationLat: 40.5, destinationLon: -3.6,
      destinations: ['Old Mid'], 'destination-1Lat': 40.45, 'destination-1Lon': -3.65, 'destination-1Name': 'Old Mid',
      routeId: 'route-old-1', routeName: 'OLD Ridge Loop',
      route: {
        id: 'route-old-1', name: 'OLD Ridge Loop', inline: false, distance: 42.5,
        waypoints: [
          { name: 'Old Start', lat: 40.4168, lon: -3.7038 },
          { name: 'Old End', lat: 40.5, lon: -3.6 },
        ],
        feature: { type: 'Feature', geometry: { type: 'LineString', coordinates: [[-3.7038, 40.4168], [-3.6, 40.5]] } },
      },
      distance: 42.5, durationDays: 2, startDate: startIso.slice(0, 16), forecastSource: 'live',
    }));
  } catch (e) { return 'seed failed: ' + e.message; }
  return 'seeded';
}

// Everything the designer can say about a route, in one read.
const READ = () => {
  const canvas = document.getElementById('shell-canvas');
  const vis = (el) => {
    if (!el) return null;
    const cs = window.getComputedStyle(el);
    if (!cs || cs.display === 'none' || cs.visibility === 'hidden') return false;
    const r = el.getBoundingClientRect();
    return !!(r.width > 0 && r.height > 0);
  };
  const one = (sel) => {
    const el = canvas && canvas.querySelector(sel);
    if (!el) return null;
    return {
      hidden: !!el.hidden, visible: vis(el),
      text: String(el.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 120),
    };
  };
  // Sweep: every VISIBLE leaf element whose text still names the old trip —
  // catches any surface, however it is built.
  const stale = [];
  const OLD = /Old Start|Old End|OLD Ridge|Old Mid|42\.5/;
  if (canvas) {
    Array.from(canvas.querySelectorAll('*')).forEach((el) => {
      if (el.children.length) return;
      const t = String(el.textContent || '').trim();
      if (!t || !OLD.test(t)) return;
      if (!vis(el)) return;
      stale.push((el.id ? '#' + el.id : el.tagName.toLowerCase()
        + (el.className ? '.' + String(el.className).split(/\s+/)[0] : '')) + ' "' + t.slice(0, 60) + '"');
    });
  }
  return {
    designerMounted: !!(canvas && canvas.querySelector('#td-canvas-map-card, #td-route-bar, .td-canvas-grid')),
    tdRouteHandle: canvas ? (canvas._tdRoute ? (canvas._tdRoute.name || canvas._tdRoute.id || 'object') : null) : 'no canvas',
    tdSelectedRouteId: canvas ? (canvas._tdSelectedRouteId || null) : null,
    applied: one('#td-route-applied'),
    chain: one('#td-route-chain'),
    routeBar: one('#td-route-bar'),
    routeBarClass: (function () { const el = canvas && canvas.querySelector('#td-route-bar'); return el ? String(el.className || '') : null; })(),
    mapCard: one('#td-canvas-map-card'),
    mapStats: one('[data-bind="canvas-map-stats"]'),
    mapActions: one('#td-canvas-map-actions'),
    mapRouteSvg: one('#td-canvas-map-route'),
    mapSvgPath: (function () { const el = canvas && canvas.querySelector('#td-canvas-map-route-line'); return el ? String(el.getAttribute('d') || '').slice(0, 40) : null; })(),
    originValue: (function () { const el = canvas && canvas.querySelector('#td-origin'); return el ? String(el.value || '') : null; })(),
    destValue: (function () { const el = canvas && canvas.querySelector('#td-destination'); return el ? String(el.value || '') : null; })(),
    distancePill: one('#td-distance-pill-val'),
    staleVisibleLeaves: stale.slice(0, 10),
    staleCount: stale.length,
  };
};

(async () => {
  const server = await startHarness();
  const browser = await launchAny();
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 1400 } });
    const errors = [];
    page.on('pageerror', (e) => errors.push(String((e && e.message) || e)));
    await page.addInitScript(SEED);
    await page.goto('http://127.0.0.1:' + PORT + '/', { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => typeof window.globalShellMode !== 'undefined', null, { timeout: 25000 });
    await page.waitForTimeout(1500);
    say('shell mode at boot', await page.evaluate(() => (window.globalShellMode && window.globalShellMode.currentMode) || 'unknown'));

    // Back to the dashboard, the way the user gets there.
    await page.evaluate(() => {
      try { window.globalCloseSharedModal('smc-server-error'); } catch (_) {}
      document.querySelectorAll('.shared-modal-overlay').forEach((el) => el.remove());
      window.globalShellMode.set('dashboard');
    });
    await page.waitForSelector('#dashboard-btn-plan-new', { timeout: 25000 });
    await page.waitForTimeout(600);
    await page.evaluate(() => {
      try { window.globalCloseSharedModal('smc-server-error'); } catch (_) {}
      document.querySelectorAll('.shared-modal-overlay').forEach((el) => el.remove());
    });

    // The DASHBOARD's own "Plan New Trip" CTA — the flow the user reports.
    const clicked = await page.evaluate(() => {
      const cta = document.getElementById('dashboard-btn-plan-new');
      if (!cta) return 'no cta';
      cta.click();
      return 'clicked';
    });
    say('Plan New Trip CTA', clicked);
    // The shared create-trip gate: with a draft on the device it asks first.
    await page.waitForTimeout(700);
    const gate = await page.evaluate(() => {
      const overlay = document.getElementById('gconfirm-overlay');
      const body = overlay ? String(overlay.textContent || '').replace(/\s+/g, ' ').trim() : null;
      const ok = document.getElementById('gconfirm-confirm-btn');
      if (ok) ok.click();
      return { shown: !!overlay, body: body, confirmed: !!ok };
    });
    say('create-trip gate', JSON.stringify(gate));
    let mounted = 'never appeared (CTA did not mount the designer)';
    try {
      await page.waitForSelector('#shell-canvas #td-canvas-map-card', { timeout: 25000 });
      mounted = 'mounted by the shell on the CTA';
    } catch (_) { /* recorded below */ }
    say('designer mount', mounted);
    await page.waitForTimeout(2000);
    await page.evaluate(() => {
      try { window.globalCloseSharedModal('smc-server-error'); } catch (_) {}
      document.querySelectorAll('.shared-modal-overlay').forEach((el) => el.remove());
    });
    await page.waitForTimeout(500);
    say('shell mode after CTA', await page.evaluate(() => (window.globalShellMode && window.globalShellMode.currentMode) || 'unknown'));

    const read1 = await page.evaluate(READ);
    say('--- A. after "Plan New Trip" ---', '');
    for (const k of Object.keys(read1)) say('  ' + k, JSON.stringify(read1[k]));
    await page.screenshot({ path: path.join(__dirname, 'designer-new-trip-route.png') });

    // ── B. The ACTIVE TRIP's own "← Trip Designer" (edit) leg, on a device
    //    whose stored draft is a trip that HAS a route. This is the other way
    //    a user reaches the designer right after creating a trip.
    say('re-seed for the edit leg', await page.evaluate(SEED));
    await page.evaluate(() => {
      window.globalShellMode.set('dashboard');
    });
    await page.waitForTimeout(800);
    await page.evaluate(() => {
      // Exactly what the Active Trip's "← Trip Designer" CTA does.
      window.__tdEditActivePending = true;
      window.globalShellMode.set('designing');
    });
    await page.waitForSelector('#shell-canvas #td-canvas-map-card', { timeout: 25000 }).catch(() => {});
    await page.waitForTimeout(2000);
    await page.evaluate(() => {
      try { window.globalCloseSharedModal('smc-server-error'); } catch (_) {}
      document.querySelectorAll('.shared-modal-overlay').forEach((el) => el.remove());
    });
    await page.waitForTimeout(400);
    const read2 = await page.evaluate(READ);
    say('--- B. Active Trip → Trip Designer (draft HAS a route) ---', '');
    for (const k of Object.keys(read2)) say('  ' + k, JSON.stringify(read2[k]));
    await page.screenshot({ path: path.join(__dirname, 'designer-edit-leg.png') });

    say('page errors', errors.length ? errors.slice(0, 3).join(' | ') : 'none');
  } finally {
    await browser.close();
    try { server.kill(); } catch (_) {}
  }
  console.log(out.join('\n'));
  process.exit(0);
})();
