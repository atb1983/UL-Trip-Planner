'use strict';
const { spawn } = require('child_process');
const path = require('path');
const { chromium } = require('playwright');
const ROOT = path.resolve(__dirname, '..');
const PORT = 4916;
function startHarness() {
  const child = spawn(process.execPath, [path.join(ROOT, 'e2e/harness.mjs')], { cwd: ROOT, env: Object.assign({}, process.env, { E2E_PORT: String(PORT) }), stdio: ['ignore', 'pipe', 'pipe'] });
  return new Promise((res, rej) => {
    const t = setTimeout(() => rej(new Error('no harness')), 20000);
    child.stdout.on('data', (d) => { if (String(d).indexOf('serving public/') !== -1) { clearTimeout(t); res(child); } });
  });
}
(async () => {
  const h = await startHarness();
  const b = await chromium.launch({ headless: true });
  const page = await b.newPage({ viewport: { width: 1440, height: 980 } });
  const errs = [];
  page.on('pageerror', (e) => errs.push(String(e.message || e)));
  await page.goto('http://127.0.0.1:' + PORT + '/', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => !!window.TRIPDESIGNER_TEMPLATE, null, { timeout: 40000 });
  const today = await page.evaluate(() => new Date().toISOString().slice(0, 10));
  await page.evaluate((today) => {
    const route = { id: 'p1', name: 'Probe Route', activity: 'hiking', distance: 46.1, duration: 7200, transportMode: 'cycle',
      waypoints: [{ name: 'My Location', lat: 38.984, lon: -3.9298, elevation: 640 }, { name: 'Penon del Moral', lat: 39.02, lon: -3.9, elevation: 720 }, { name: 'Madrid', lat: 40.4168, lon: -3.7038, elevation: 657 }] };
    localStorage.setItem('td_shell_designer_draft', JSON.stringify({ origin: 'My Location', destination: 'Madrid', activity: 'hike', crew: 'solo', startDate: today, durationDays: 2, distance: 46.1, tripName: 'Probe', routeId: 'p1' }));
    localStorage.setItem('td_saved_routes', JSON.stringify([route]));
    localStorage.setItem('td_active_trip_confirm_state', JSON.stringify({ weatherConfirmed: true, packedComplete: true, tripState: 'active' }));
    localStorage.setItem('mission_deployed_at', String(Date.now() - 3600000));
  }, today);
  await page.evaluate(() => { if (window.globalShellMode && window.globalShellMode.set) window.globalShellMode.set('deployed'); });
  await page.waitForSelector('.at-hero', { timeout: 30000 }).catch(() => {});
  await page.waitForTimeout(1500);
  await page.evaluate(() => { document.querySelectorAll('.shared-modal-overlay').forEach((e) => e.remove()); window.globalIsPluginEnabled = function () { return true; }; });
  await page.evaluate(() => { try { window.globalShowPanel('activetrip'); } catch (e) {} });
  await page.waitForTimeout(3000);
  const info = await page.evaluate(() => {
    const slot = document.getElementById('slot-trip-route-at');
    return {
      exists: !!slot,
      parent: slot && slot.parentElement ? slot.parentElement.id : null,
      innerLen: slot ? slot.innerHTML.length : -1,
      head: slot ? slot.innerHTML.slice(0, 300) : '',
      display: slot ? getComputedStyle(slot).display : '',
      state: slot ? slot.getAttribute('data-widget-state') : null,
      mountFn: typeof window.mountTripRouteWidget,
      registry: typeof window.WidgetRegistry,
      registryKeys: window.WidgetRegistry ? Object.keys(window.WidgetRegistry) : [],
      catalogHasTripRoute: !!(window.WidgetRegistry && typeof window.WidgetRegistry.getCatalogue === 'function' ? null : null),
      allSlots: Array.from(document.querySelectorAll('#ov-focus-grid [data-widget]')).map((el) => el.id + ':' + el.innerHTML.length),
      secSlots: Array.from(document.querySelectorAll('#ov-secondary-grid [data-widget]')).map((el) => el.id + ':' + el.innerHTML.length),
      ai: typeof window.atApplyStepWidgetLayout,
    };
  });
  console.log(JSON.stringify(info, null, 2));
  console.log('ERRORS', JSON.stringify(errs.slice(0, 6)));
  await b.close(); h.kill();
})().catch((e) => { console.error(e); process.exit(1); });
