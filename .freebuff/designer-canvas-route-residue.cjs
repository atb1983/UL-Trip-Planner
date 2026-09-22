'use strict';
/**
 * .freebuff/designer-canvas-route-residue.cjs — does a route applied in one
 * designer session survive into the NEXT trip?
 *
 * User report: "I'm still seeing a loaded route in the trip designer when I
 * just created a new trip. in the trip designer we do not want to load a
 * previous 'draft'."
 *
 * #shell-canvas is ONE DOM node for the whole session, and the designer keeps
 * its applied route on that node (`canvasEl._tdRoute`, plus `_tdSelectedRouteId`,
 * `_tdRouteFieldBackup` and the module-level route-cache controller). The probe:
 *   1. seeds a saved route + a home location, opens the designer,
 *   2. APPLIES the route (the real picker: Load a saved route → row → Use),
 *   3. leaves to the dashboard and runs "Plan New Trip",
 *   4. reads every route surface of the NEW trip.
 *
 * Run: node .freebuff/designer-canvas-route-residue.cjs
 */
const { spawn } = require('child_process');
const path = require('path');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..');
const PORT = 4993;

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
const say = (label, value) => out.push(String(label).padEnd(40) + ' : ' + value);

function SEED() {
  try {
    window.localStorage.clear();
    window.localStorage.setItem('user_location_coords', JSON.stringify({ lat: 38.98, lon: -3.93 }));
    window.localStorage.setItem('user_location_name', 'Ciudad Real');
    window.localStorage.setItem('plugin_weather', 'true');
    window.localStorage.setItem('plugin_map', 'true');
    window.localStorage.setItem('td_saved_routes', JSON.stringify([{
      id: 'route-old-1', name: 'OLD Ridge Loop', distance: 42.5, duration: 3.2,
      activity: 'hiking',
      waypoints: [
        { name: 'Old Start', lat: 40.4168, lon: -3.7038 },
        { name: 'Old Mid', lat: 40.45, lon: -3.65 },
        { name: 'Old End', lat: 40.5, lon: -3.6 },
      ],
      feature: { type: 'Feature', geometry: { type: 'LineString', coordinates: [[-3.7038, 40.4168], [-3.65, 40.45], [-3.6, 40.5]] } },
    }]));
  } catch (e) { return 'seed failed: ' + e.message; }
  return 'seeded (no draft, no active trip)';
}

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
      text: String(el.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 110),
    };
  };
  const stale = [];
  if (canvas) {
    Array.from(canvas.querySelectorAll('*')).forEach((el) => {
      if (el.children.length) return;
      const t = String(el.textContent || '').trim();
      if (!t || !/Old Start|Old End|Old Mid|OLD Ridge|42\.5/.test(t)) return;
      if (!vis(el)) return;
      stale.push((el.id ? '#' + el.id : el.tagName.toLowerCase()
        + (el.className ? '.' + String(el.className).split(/\s+/)[0] : '')) + ' "' + t.slice(0, 50) + '"');
    });
  }
  return {
    designerMounted: !!(canvas && canvas.querySelector('#td-canvas-map-card, #td-route-bar')),
    tdRouteHandle: canvas ? (canvas._tdRoute ? (canvas._tdRoute.name || canvas._tdRoute.id || 'object') : null) : 'no canvas',
    tdSelectedRouteId: canvas ? (canvas._tdSelectedRouteId || null) : null,
    routeFieldBackup: canvas && canvas._tdRouteFieldBackup ? 'present' : null,
    applied: one('#td-route-applied'),
    chain: one('#td-route-chain'),
    routeBarClass: (function () { const el = canvas && canvas.querySelector('#td-route-bar'); return el ? String(el.className || '') : null; })(),
    mapStats: one('[data-bind="canvas-map-stats"]'),
    mapActions: one('#td-canvas-map-actions'),
    mapRouteSvgVisible: (function () { const el = canvas && canvas.querySelector('#td-canvas-map-route'); return el ? vis(el) : null; })(),
    mapWaypointPins: (function () {
      const host = canvas && canvas.querySelector('#td-canvas-leaflet-host');
      return host ? host.querySelectorAll('.leaflet-marker-icon').length : null;
    })(),
    originValue: (function () { const el = canvas && canvas.querySelector('#td-origin'); return el ? String(el.value || '') : null; })(),
    distancePill: one('#td-distance-pill-val'),
    staleVisibleLeaves: stale.slice(0, 8),
    staleCount: stale.length,
  };
};

async function closeModals(page) {
  await page.evaluate(() => {
    try { window.globalCloseSharedModal('smc-server-error'); } catch (_) {}
    document.querySelectorAll('.shared-modal-overlay').forEach((el) => el.remove());
  });
}

async function openDesigner(page) {
  await page.waitForSelector('#dashboard-btn-plan-new', { timeout: 25000 });
  await closeModals(page);
  await page.evaluate(() => { document.getElementById('dashboard-btn-plan-new').click(); });
  await page.waitForTimeout(700);
  await page.evaluate(() => {
    const ok = document.getElementById('gconfirm-confirm-btn');
    if (ok) ok.click();
  });
  await page.waitForSelector('#shell-canvas #td-canvas-map-card', { timeout: 25000 });
  await page.waitForTimeout(1800);
  await closeModals(page);
  await page.waitForTimeout(400);
}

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
    await page.waitForTimeout(1200);
    say('seed', await page.evaluate(SEED));

    // ── 1. Open the designer and LOAD THE SAVED ROUTE through the real UI ──
    await openDesigner(page);
    const opened = await page.evaluate(() => {
      const open = document.querySelector('#shell-canvas #td-route-open');
      if (!open) return 'no #td-route-open';
      open.click();
      return 'picker opened';
    });
    say('open the route picker', opened);
    await page.waitForTimeout(700);
    const picked = await page.evaluate(() => {
      const row = document.querySelector('#shell-canvas #td-route-list .td-route-row');
      if (!row) return 'no route row in #td-route-list';
      row.click();
      const use = document.querySelector('#shell-canvas #td-route-use');
      if (!use) return 'no #td-route-use';
      use.click();
      return 'applied ' + (row.getAttribute('data-route-id') || '?');
    });
    say('pick + use the saved route', picked);
    await page.waitForTimeout(1800);
    const loaded = await page.evaluate(READ);
    say('--- 1. designer with the route loaded ---', '');
    for (const k of Object.keys(loaded)) say('  ' + k, JSON.stringify(loaded[k]));
    await page.screenshot({ path: path.join(__dirname, 'designer-route-loaded.png') });

    // ── 2. LEAVE the designer and start a NEW trip ──
    await page.evaluate(() => { window.globalShellMode.set('dashboard'); });
    await page.waitForTimeout(1200);
    await closeModals(page);
    const clicked = await page.evaluate(() => {
      const cta = document.getElementById('dashboard-btn-plan-new');
      if (!cta) return 'no cta';
      cta.click();
      return 'clicked';
    });
    say('Plan New Trip CTA', clicked);
    await page.waitForTimeout(800);
    await page.evaluate(() => {
      const ok = document.getElementById('gconfirm-confirm-btn');
      if (ok) ok.click();
    });
    await page.waitForSelector('#shell-canvas #td-canvas-map-card', { timeout: 25000 });
    await page.waitForTimeout(2000);
    await closeModals(page);
    await page.waitForTimeout(500);
    const fresh = await page.evaluate(READ);
    say('--- 2. NEW trip (must be a blank slate) ---', '');
    for (const k of Object.keys(fresh)) say('  ' + k, JSON.stringify(fresh[k]));
    await page.screenshot({ path: path.join(__dirname, 'designer-route-residue.png') });

    say('page errors', errors.length ? errors.slice(0, 3).join(' | ') : 'none');
  } finally {
    await browser.close();
    try { server.kill(); } catch (_) {}
  }
  console.log(out.join('\n'));
  process.exit(0);
})();
