'use strict';
/**
 * .freebuff/at-route-dedupe-probe.cjs — measure the route facts the Briefing
 * Route Map card and the Active Trip panel each render, side by side, in the
 * REAL built app. Run with no args for "before/after" evidence.
 */
const { spawn } = require('child_process');
const path = require('path');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..');
const PORT = 4902;
const PHASE = process.argv[2] || 'a';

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

/** Route facts per surface: what a user can read about the route's shape,
 *  distance, and stops. Geometry is counted structurally (svg path / markers). */
const READ = () => {
  const txt = (el) => (el ? String(el.textContent || '').replace(/\s+/g, ' ').trim() : null);
  const km = (s) => (s ? (s.match(/\d[\d.,]*\s*(?:km|mi)\b/gi) || []) : []);
  const card = document.querySelector('.br-card--route');
  const atPanel = document.querySelector('.atf-root') || document.querySelector('#at-canvas-inspector-activetrip');
  const atIds = ['#atf-map-svg', '.atf-map-wrap', '.atf-map-badge', '.atf-map-empty'];
  const present = {};
  atIds.forEach((sel) => { present[sel] = !!(atPanel && atPanel.querySelector(sel)); });
  const atSvgLine = atPanel ? atPanel.querySelector('.atf-route-line') : null;
  const cardSvgPath = card ? card.querySelector('.br-route-path') : null;
  return {
    briefing: card ? {
      head: txt(card.querySelector('.br-card-title')),
      action: txt(card.querySelector('.br-card-action')),
      ends: txt(card.querySelector('.br-route-ends')),
      svgGeometry: !!cardSvgPath,
      svgPoints: cardSvgPath ? String(cardSvgPath.getAttribute('d') || '').slice(0, 60) : null,
      distances: km(txt(card)),
      allText: txt(card),
    } : null,
    atPanel: atPanel ? {
      host: atPanel.id || atPanel.className,
      cardCount: atPanel.querySelectorAll('.atf-card').length,
      svgGeometry: !!(present['.atf-map-wrap'] || atSvgLine),
      atfMapWrap: present['.atf-map-wrap'],
      atfMapBadge: txt(atPanel.querySelector('.atf-map-badge')),
      atfMapEmpty: present['.atf-map-empty'],
      atfRouteLinePath: atSvgLine ? String(atSvgLine.getAttribute('d') || '').slice(0, 60) : null,
      cardTitles: Array.prototype.map.call(atPanel.querySelectorAll('.atf-card-title'), (el) => txt(el)).filter(Boolean),
      distances: km(txt(atPanel)),
      distanceSamples: km(txt(atPanel)).slice(0, 8),
      hasBriefingLink: !!atPanel.querySelector('[data-at-open-briefing-route]'),
      htmlHasRouteMapCard: atPanel.innerHTML.indexOf('Route Map &') !== -1,
      htmlHasAtfRouteLine: atPanel.innerHTML.indexOf('atf-route-line') !== -1,
      mapPlugin: (typeof window.globalIsPluginEnabled === 'function')
        ? window.globalIsPluginEnabled('map')
        : ('no-fn:' + String(window.localStorage.getItem('plugin_map'))),
      tabPanes: Array.prototype.map.call(atPanel.querySelectorAll('.atf-tab-pane'), (el) => el.id),
    } : null,
  };
};

(async () => {
  const harness = await startHarness();
  const browser = await launchAny();
  const page = await browser.newPage({ viewport: { width: 1440, height: 980 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e.message || e)));
  page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });

  await page.goto('http://127.0.0.1:' + PORT + '/', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => !!window.TRIPDESIGNER_TEMPLATE, null, { timeout: 40000 });

  await page.evaluate(() => {
    const start = new Date();
    start.setDate(start.getDate() + 1);
    const iso = start.toISOString().slice(0, 10);
    const draft = {
      origin: 'My Location', originName: 'My Location', originLat: 38.984, originLon: -3.9298,
      destination: 'madrid', destinationName: 'madrid', destinationLat: 40.4168, destinationLon: -3.7038,
      activity: 'hike', crew: 'solo', startDate: iso, durationDays: 2, distance: 46.1,
      packWeight: 8, tripName: 'Route Dedupe Probe', routeId: 'td-dedupe-probe',
      route: {
        name: 'Dedupe Route',
        distance: 46.1,
        waypoints: [
          { name: '38.9840, -3.9298', lat: 38.984, lon: -3.9298, elevation: 640 },
          { name: 'Penon del Moral', lat: 39.02, lon: -3.9, elevation: 720 },
          { name: 'madrid', lat: 40.4168, lon: -3.7038, elevation: 657 },
        ],
      },
    };
    try {
      localStorage.setItem('td_shell_designer_draft', JSON.stringify(draft));
      localStorage.setItem('user_location_coords', JSON.stringify({ lat: 38.984, lon: -3.9298 }));
      localStorage.setItem('user_location_name', 'My Location (38.9840, -3.9298)');
    } catch (e) {}
  });
  await page.evaluate(() => {
    if (window.globalShellMode && typeof window.globalShellMode.set === 'function') window.globalShellMode.set('deployed');
  });
  await page.waitForSelector('.at-hero', { timeout: 30000 }).catch(() => {});
  await page.waitForTimeout(2500);
  await page.evaluate(() => { document.querySelectorAll('.shared-modal-overlay').forEach((el) => el.remove()); });

  // 1) Briefing panel (the card's home).
  await page.evaluate(() => {
    if (window.globalShellMode && typeof window.globalShellMode.set === 'function') window.globalShellMode.set('designing');
  });
  await page.waitForTimeout(1200);
  await page.evaluate(() => {
    try { if (window.globalShowPanel) window.globalShowPanel('briefing'); } catch (e) {}
  });
  await page.waitForTimeout(1500);
  const briefing = await page.evaluate(READ);

  // 2) Active Trip panel (the surface to de-duplicate).
  await page.evaluate(() => {
    if (window.globalShellMode && typeof window.globalShellMode.set === 'function') window.globalShellMode.set('deployed');
  });
  await page.waitForTimeout(1500);
  // The map plugin is tier 'pro' (globalIsPluginEnabled applies the tier gate), so
  // a free-tier boot hides the widget's route surface — exactly the state where
  // the duplication is invisible. Force the gate ON (a pro session) so the probe
  // measures the surface the user reported.
  await page.evaluate(() => {
    window.globalIsPluginEnabled = function () { return true; };
  });
  await page.evaluate(() => {
    try { if (window.globalShowPanel) window.globalShowPanel('activetrip'); } catch (e) { window.__atErr = String(e); }
  });
  await page.waitForTimeout(2500);
  await page.evaluate(() => {
    // Re-mount with the gate forced: the panel caches its render, so hop panels.
    try { if (window.globalShowPanel) window.globalShowPanel('briefing'); } catch (e) {}
  });
  await page.waitForTimeout(800);
  await page.evaluate(() => {
    try { if (window.globalShowPanel) window.globalShowPanel('activetrip'); } catch (e) {}
  });
  await page.waitForTimeout(2000);
  const atPanel = await page.evaluate(READ);

  console.log('BRIEFING ' + JSON.stringify(briefing, null, 1));
  console.log('\nAT PANEL ' + JSON.stringify(atPanel, null, 1));
  const dBrief = (briefing.briefing && briefing.briefing.distances) || [];
  const dAt = (atPanel.atPanel && atPanel.atPanel.distances) || [];
  console.log('\nVERDICT briefingDistance=' + JSON.stringify(dBrief)
    + ' atDistance=' + JSON.stringify(dAt)
    + ' briefingGeometry=' + !!(briefing.briefing && briefing.briefing.svgGeometry)
    + ' atGeometry=' + !!(atPanel.atPanel && atPanel.atPanel.svgGeometry));
  console.log('ERRORS ' + JSON.stringify(errors.slice(0, 5)));
  await page.screenshot({ path: path.join(ROOT, '.freebuff/at-route-dedupe-' + PHASE + '-at.png') });
  await browser.close();
  harness.kill();
})().catch((e) => { console.error(e); process.exit(1); });
