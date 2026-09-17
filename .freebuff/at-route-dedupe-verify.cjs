'use strict';
/**
 * .freebuff/at-route-dedupe-verify.cjs — ONE route surface, verified in the
 * REAL built app (public/, headless Chromium against e2e/harness.mjs).
 *
 * Asserts the de-duplication the user asked for:
 *   • the Briefing Route Map card still draws the route's geometry + distance,
 *   • the Active Trip panel draws none of it (no map card, no polyline, no
 *     distance badge), counts stops instead of restating a distance, and its
 *     progress line reports the distance COVERED — never the route total.
 *
 * Run: node .freebuff/at-route-dedupe-verify.cjs   (exit 0 = all checks pass)
 */
const { spawn } = require('child_process');
const path = require('path');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..');
const PORT = 4907;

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

/* Read the two route surfaces the way a user reads them. */
const READ = () => {
  const txt = (el) => (el ? String(el.textContent || '').replace(/\s+/g, ' ').trim() : '');
  const card = document.querySelector('.br-card--route');
  const at = document.querySelector('.atf-root') || document.querySelector('#at-canvas-inspector-activetrip');
  const statusChips = at ? at.querySelector('.atf-status-chips') : null;
  const routePane = at ? at.querySelector('#atf-pane-route') : null;
  const routeHead = routePane ? routePane.firstElementChild : null;
  const km = (s) => (s.match(/\d[\d.,]*\s*(?:km|mi)\b/gi) || []);
  return {
    briefing: card ? {
      head: txt(card.querySelector('.br-card-title')),
      ends: txt(card.querySelector('.br-route-ends')),
      geometry: !!card.querySelector('.br-route-path'),
      distances: km(txt(card)),
      action: txt(card.querySelector('.br-card-action')),
    } : null,
    at: at ? {
      // Structure: none of the retired map surface may exist.
      mapWrap: !!at.querySelector('.atf-map-wrap'),
      mapBadge: !!at.querySelector('.atf-map-badge'),
      mapEmpty: !!at.querySelector('.atf-map-empty'),
      polyline: !!at.querySelector('.atf-route-line'),
      htmlRouteMapCard: at.innerHTML.indexOf('Route Map &') !== -1,
      // Copy: the status card speaks in stops, not in route distance.
      statusChips: txt(statusChips),
      statusDistances: km(txt(statusChips)),
      // …and in trip STATE, never in the route's endpoints (the Briefing card
      // owns those). 'Madrid' is this probe's seeded destination.
      statusSub: txt(at.querySelector('#atf-status-sub')),
      statusEnds: /Madrid/.test(txt(at.querySelector('#atf-status-sub')) + ' ' + txt(statusChips)),
      // Route tab: itinerary only, no restated total.
      routePaneText: txt(routePane),
      routeHeadText: txt(routeHead),
      // Active state renders the timeline (not the pre-deploy row list), so
      // give both forms a name to be checked by.
      timelineDots: at.querySelectorAll('#atf-pane-route [style*="border-radius:50%"]').length,
      routeDistances: km(txt(routePane)),
      hasTotal: / total\b/.test(txt(routePane)),
      doneLabel: (txt(routePane).match(/[\d.,]+ (?:km|mi) done\b/i) || [null])[0],
      waypointRows: at.querySelectorAll('.atf-wp-row').length,
      timelineRows: at.querySelectorAll('.atf-tab-pane#atf-pane-route [style*="border-radius:50%"]').length,
    } : null,
  };
};

(async () => {
  const harness = await startHarness();
  const browser = await launchAny();
  const page = await browser.newPage({ viewport: { width: 1440, height: 980 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e.message || e)));

  await page.goto('http://127.0.0.1:' + PORT + '/', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => !!window.TRIPDESIGNER_TEMPLATE, null, { timeout: 40000 });

  // Seed an APPLIED saved route + a deployed (active) trip whose first two of
  // three waypoints are already checked in.
  const ROUTE_ID = 'td-dedupe-verify';
  await page.evaluate((routeId) => {
    const start = new Date();
    start.setDate(start.getDate() - 1);
    const iso = start.toISOString().slice(0, 10);
    const draft = {
      origin: 'My Location', destination: 'Madrid', activity: 'hike', crew: 'solo',
      startDate: iso, durationDays: 2, distance: 46.1, packWeight: 8,
      tripName: 'Dedupe Verify', routeId,
    };
    const route = {
      id: routeId, name: 'Dedupe Verify Route', activity: 'hiking', distance: 46.1, duration: 7200,
      waypoints: [
        { name: 'My Location', lat: 38.984, lon: -3.9298, elevation: 640 },
        { name: 'Penon del Moral', lat: 39.02, lon: -3.9, elevation: 720 },
        { name: 'Madrid', lat: 40.4168, lon: -3.7038, elevation: 657 },
      ],
    };
    const now = Date.now();
    try {
      localStorage.setItem('td_shell_designer_draft', JSON.stringify(draft));
      localStorage.setItem('td_saved_routes', JSON.stringify([route]));
      localStorage.setItem('td_active_trip_confirm_state', JSON.stringify({ weatherConfirmed: true, packedComplete: true, tripState: 'active' }));
      localStorage.setItem('mission_deployed_at', String(now - 3 * 3600 * 1000));
      localStorage.setItem('td_wp_checkins', JSON.stringify([
        { wpId: 'wp-0', routeKey: routeId, timestamp: now - 2 * 3600 * 1000 },
        { wpId: 'wp-1', routeKey: routeId, timestamp: now - 1 * 3600 * 1000 },
      ]));
    } catch (e) { /* storage blocked — the checks below would fail loudly */ }
  }, ROUTE_ID);

  await page.evaluate(() => {
    if (window.globalShellMode && typeof window.globalShellMode.set === 'function') window.globalShellMode.set('deployed');
  });
  await page.waitForSelector('.at-hero', { timeout: 30000 }).catch(() => {});
  await page.waitForTimeout(2000);
  await page.evaluate(() => { document.querySelectorAll('.shared-modal-overlay').forEach((el) => el.remove()); });

  // The map plugin is pro-tier; force the gate so the route surface is mounted.
  await page.evaluate(() => { window.globalIsPluginEnabled = function () { return true; }; });

  // 1) Briefing panel — the card that OWNS the route map.
  await page.evaluate(() => { try { window.globalShowPanel('briefing'); } catch (e) {} });
  await page.waitForTimeout(1800);
  const briefing = await page.evaluate(READ);

  // 2) Active Trip panel — the surface de-duplicated.
  await page.evaluate(() => { try { window.globalShowPanel('activetrip'); } catch (e) {} });
  await page.waitForTimeout(1200);
  // The panel caches a render; hop away and back so it repaints with the gate on.
  await page.evaluate(() => { try { window.globalShowPanel('briefing'); } catch (e) {} });
  await page.waitForTimeout(600);
  await page.evaluate(() => { try { window.globalShowPanel('activetrip'); } catch (e) {} });
  await page.waitForTimeout(2200);

  const checks = [];
  const ok = (name, pass, detail) => { checks.push({ name, pass: !!pass, detail: detail || '' }); };

  // ── Briefing card keeps the route map ────────────────────────────────
  ok('briefing: Route Map card renders', !!(briefing.briefing && briefing.briefing.geometry),
    briefing.briefing ? briefing.briefing.head : 'no card');
  ok('briefing: card states the route distance', !!(briefing.briefing && briefing.briefing.distances.length),
    briefing.briefing ? JSON.stringify(briefing.briefing.distances) : '');
  ok('briefing: card keeps its Full map entry point', !!(briefing.briefing && /Full map/.test(briefing.briefing.action)),
    briefing.briefing ? briefing.briefing.action : '');

  // ── Active Trip panel: none of it ────────────────────────────────────
  const at0 = await page.evaluate(READ);
  const at = at0.at;
  ok('AT: panel mounted', !!at, at0.at ? 'ok' : 'no .atf-root / #at-canvas-inspector-activetrip');
  if (at) {
    ok('AT: no route map wrapper', !at.mapWrap);
    ok('AT: no distance badge', !at.mapBadge);
    ok('AT: no map empty state', !at.mapEmpty);
    ok('AT: no route polyline', !at.polyline);
    ok('AT: no "Route Map & Leg 1 Itinerary" card', !at.htmlRouteMapCard);
    ok('AT: status chips count stops', /\d+ stops?\b/.test(at.statusChips), at.statusChips);
    ok('AT: status chips carry no route distance', at.statusDistances.length === 0, JSON.stringify(at.statusDistances));
    ok('AT: the status card names no route endpoint', !at.statusEnds,
      'sub="' + at.statusSub + '" chips="' + at.statusChips + '"');
    ok('briefing: the card still states the ends',
      !!(briefing.briefing && /madrid/i.test(briefing.briefing.ends)),
      briefing.briefing ? briefing.briefing.ends : '');
    ok('AT: route tab states a waypoint COUNTER, not a distance',
      /(\d+\/\d+|\d+) waypoints?/.test(at.routeHeadText) && !/\d+\/\d+ km/.test(at.routeHeadText),
      at.routeHeadText);

    // Open the route tab and read the live pane.
    await page.evaluate(() => {
      const t = document.querySelector('#at-canvas-inspector-activetrip [data-atf-tab="route"]');
      if (t) t.click();
    });
    await page.waitForTimeout(900);
    const routeTab = (await page.evaluate(READ)).at;
    ok('AT route tab: no route total restated', !routeTab.hasTotal,
      routeTab.routePaneText.slice(0, 160));
    ok('AT route tab: progress reports the distance covered', !!routeTab.doneLabel,
      String(routeTab.doneLabel));
    if (routeTab.doneLabel) {
      const n = parseFloat(String(routeTab.doneLabel).replace(/[^\d.]/g, ''));
      ok('AT route tab: covered figure is a real part of the route (0 < x < 46.1)', n > 0 && n < 46.1,
        String(n));
    }
    ok('AT route tab: every waypoint is still listed',
      routeTab.waypointRows >= 3 || (routeTab.timelineDots >= 3
        && ['My Location', 'Penon del Moral', 'Madrid'].every((n) => routeTab.routePaneText.indexOf(n) !== -1)),
      routeTab.waypointRows + ' rows / ' + routeTab.timelineDots + ' timeline dots');
  }

  // ── Report ───────────────────────────────────────────────────────────
  console.log('BRIEFING ' + JSON.stringify(briefing.briefing));
  console.log('AT       ' + JSON.stringify(at));
  const failed = checks.filter((c) => !c.pass);
  checks.forEach((c) => {
    console.log((c.pass ? '  ✓ ' : '  ✗ ') + c.name + (c.detail ? '  [' + c.detail + ']' : ''));
  });
  console.log('\n' + (checks.length - failed.length) + '/' + checks.length + ' checks passed'
    + (failed.length ? ' — FAILED: ' + failed.map((f) => f.name).join('; ') : ''));
  if (errors.length) console.log('PAGE ERRORS ' + JSON.stringify(errors.slice(0, 4)));
  await page.screenshot({ path: path.join(ROOT, '.freebuff/at-route-dedupe-verified.png') });
  await browser.close();
  harness.kill();
  process.exit(failed.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
