'use strict';
/**
 * .freebuff/offline-readiness-e2e.cjs — real-browser verification of the
 * Offline & freshness card (built app public/, headless Chromium + the
 * e2e/harness.mjs server, so the REAL DOM, the REAL AppCache and the REAL
 * designer modules are exercised).
 *
 * Checks:
 *   1  the card renders in the side panel with three rows + a verdict
 *   2  a 6h-old device copy reads OUTDATED (not "just now") and the lead
 *      names the forecast as the stale piece
 *   3  a fresh device copy reads SAVED with its real age
 *   4  no device copy reads NEEDS SIGNAL
 *   5  trip data counts the local-first rows
 *   6  the map row agrees with the notice on ONE price (shared formula)
 *   7  the notice stays visible across a second paint and keeps its estimate
 *      node (the DOM regression the flat-sibling markup fixed)
 *   8  with the API unreachable and the page reloaded, the forecast still
 *      renders from the device copy and the card says SAVED (offline claim)
 *   9  the freshness line reports the STORE age, never "just now" for an
 *      hours-old payload
 *
 * Run: node .freebuff/offline-readiness-e2e.cjs   (exit 0 = every check passed)
 */
const { spawn } = require('child_process');
const path = require('path');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..');
const PORT = 4931;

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

/** Seed the designer draft + the home coords, and return the forecast params
 *  the designer itself will use (so the device copy is keyed exactly right). */
const SEED_DRAFT = () => {
  const start = new Date();
  start.setDate(start.getDate() + 1);
  const draft = {
    origin: 'My Location', originName: 'My Location', originLat: 38.984, originLon: -3.9298,
    destination: 'madrid', destinationName: 'madrid', destinationLat: 40.4168, destinationLon: -3.7038,
    activity: 'hike', crew: 'solo', startDate: start.toISOString().slice(0, 10), durationDays: 2,
    distance: 46.1, packWeight: 8, tripName: 'Offline Readiness Verify',
    route: {
      name: 'OR Verify Route',
      waypoints: [
        { name: '38.9840, -3.9298', lat: 38.984, lon: -3.9298 },
        { name: 'madrid', lat: 40.4168, lon: -3.7038 },
      ],
    },
  };
  try {
    localStorage.setItem('td_shell_designer_draft', JSON.stringify(draft));
    localStorage.setItem('td_saved_routes', JSON.stringify([{ id: 'r1', name: 'R1' }, { id: 'r2', name: 'R2' }]));
    localStorage.setItem('td_poi_places', JSON.stringify([{ id: 'p1' }, { id: 'p2' }, { id: 'p3' }]));
  } catch (e) { return 'seed failed: ' + e.message; }
  return 'seeded';
};

/** Write a device copy through the app's own AppCache, then age it. */
const SEED_DEVICE_COPY = (ageHours) => {
  const st = window.__tripDesignerState || {};
  const params = window.tdResolveForecastLocation(st);
  if (!params) return { ok: false, why: 'no forecast params' };
  const payload = {
    temp: 17, wind: 12, name: 'My Location', lastUpdated: 'N/A',
    days: [{ dt: Math.floor(Date.now() / 1000), actualLow: 12, actualHigh: 21 }],
    hourly: [{ dt: Math.floor(Date.now() / 1000), temp: 17, wind: 12 }],
  };
  window.AppCache.put('getCurrentWeather', params, payload, 21600);
  // Age the entry by rewriting its stored ts (the API has no back-date, and an
  // old payload is the whole point of the check).
  const raw = JSON.parse(localStorage.getItem('__app_cache') || '{}');
  let key = null;
  Object.keys(raw).forEach((k) => { if (k.indexOf('getCurrentWeather') === 0) key = k; });
  if (!key) return { ok: false, why: 'no cache key written' };
  raw[key].ts = Date.now() - ageHours * 3600 * 1000;
  localStorage.setItem('__app_cache', JSON.stringify(raw));
  window.__tdLastWeatherData = payload;
  window.__tdForecastFetchTime = Date.now();
  return { ok: true, key: key, params: params };
};

const READ_CARD = () => {
  const q = (sel) => document.querySelector(sel);
  const txt = (sel) => { const el = q(sel); return el ? String(el.textContent || '').replace(/\s+/g, ' ').trim() : null; };
  const chip = (sel) => { const el = q(sel); return el ? { state: el.getAttribute('data-state'), text: String(el.textContent || '').trim() } : null; };
  const notice = q('#td-cache-readiness');
  const noticeEst = q('[data-bind="td-cache-readiness-est"]');
  return {
    found: !!q('#td-canvas-offline'),
    verdict: (() => { const el = q('[data-bind="td-off-verdict"]'); return el ? { level: el.getAttribute('data-level'), text: String(el.textContent || '').trim() } : null; })(),
    lead: txt('[data-bind="td-off-lead"]'),
    forecast: chip('[data-bind="td-off-forecast-state"]'),
    forecastSub: txt('[data-bind="td-off-forecast-sub"]'),
    map: chip('[data-bind="td-off-map-state"]'),
    mapSub: txt('[data-bind="td-off-map-sub"]'),
    data: chip('[data-bind="td-off-data-state"]'),
    dataSub: txt('[data-bind="td-off-data-sub"]'),
    checked: txt('[data-bind="td-off-checked"]'),
    notice: notice ? { hidden: notice.hidden, text: String(notice.textContent || '').replace(/\s+/g, ' ').trim() } : null,
    noticeEst: noticeEst ? { exists: true, text: String(noticeEst.textContent || '').trim() } : { exists: false },
    // The Conditions card's own freshness line — the surface that used to
    // claim "just now" for a payload that came off the device.
    envFresh: txt('[data-bind="env-fresh-text"]'),
  };
};

(async () => {
  const harness = await startHarness();
  const browser = await launchAny();
  const context = await browser.newContext({ viewport: { width: 1440, height: 950 } });
  const page = await context.newPage();
  // Only REAL page faults count: the harness has no backend, so aborted RPC
  // requests and its unimplemented endpoints log 404/ERR_FAILED noise by design.
  const errors = [];
  page.on('pageerror', (e) => errors.push('pageerror: ' + String(e.message || e)));
  page.on('console', (m) => {
    if (m.type() !== 'error') return;
    const txt = m.text();
    if (/Failed to load resource|net::ERR_FAILED|the server responded with a status/.test(txt)) return;
    errors.push('console: ' + txt);
  });

  const checks = [];
  const ok = (name, pass, detail) => checks.push({ name, pass: !!pass, detail: detail === undefined ? '' : String(detail) });

  // The API is unreachable for the whole run: this is the trail scenario, and
  // it forces every surface through the device copy (the live path is covered
  // by the unit suite).
  await context.route('**/api/rpc**', (route) => route.abort());

  await page.goto('http://127.0.0.1:' + PORT + '/', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => !!window.TRIPDESIGNER_TEMPLATE, null, { timeout: 40000 });
  ok('draft seeded', (await page.evaluate(SEED_DRAFT)) === 'seeded');

  await page.evaluate(() => { if (window.globalShellMode) window.globalShellMode.set('designing'); });
  await page.waitForTimeout(2500);

  // 1 — the card exists with its rows.
  const born = await page.evaluate(READ_CARD);
  ok('1 card renders in the side panel', born.found, JSON.stringify(born.verdict));
  ok('1 it is NOT inside the Where form',
    await page.evaluate(() => {
      const inWhere = !!document.querySelector('#td-sec-where #td-canvas-offline');
      const inSide = !!document.querySelector('.td-canvas-side #td-canvas-offline');
      return inSide && !inWhere;
    }));

  // 4 + 5 + the empty baseline (no device copy yet).
  ok('4 with no device copy the forecast row asks for a signal',
    born.forecast && born.forecast.state === 'none', JSON.stringify(born.forecast) + ' sub=' + born.forecastSub);
  ok('5 trip data reports the local-first rows',
    born.data && born.data.state === 'saved' && /2 routes/.test(born.dataSub || '') && /3 saved places/.test(born.dataSub || ''),
    born.dataSub);

  // 2 — a 6h-old device copy must read OUTDATED.
  const seedOld = await page.evaluate(SEED_DEVICE_COPY, 6);
  ok('2 device copy seeded (6h old)', seedOld && seedOld.ok, JSON.stringify(seedOld));
  await page.evaluate(() => window.tdRefreshCacheReadiness(document.getElementById('tripdesigner-view')));
  await page.waitForTimeout(400);
  const old = await page.evaluate(READ_CARD);
  ok('2 a 6h-old copy reads OUTDATED', old.forecast && old.forecast.state === 'outdated', JSON.stringify(old.forecast));
  ok('2 the verdict is partial and names the stale forecast',
    old.verdict && old.verdict.level === 'partial' && /Outdated/.test(old.lead || ''),
    JSON.stringify(old.verdict) + ' lead=' + old.lead);
  ok('2 the forecast sub-line states the real age', /6h ago/.test(old.forecastSub || ''), old.forecastSub);

  // 3 — a fresh copy reads SAVED.
  const seedFresh = await page.evaluate(SEED_DEVICE_COPY, 0.2);
  ok('3 fresh device copy seeded', seedFresh && seedFresh.ok, JSON.stringify(seedFresh));
  await page.evaluate(() => window.tdRefreshCacheReadiness(document.getElementById('tripdesigner-view')));
  await page.waitForTimeout(400);
  const fresh = await page.evaluate(READ_CARD);
  ok('3 a 12-minute copy reads SAVED with its age',
    fresh.forecast && fresh.forecast.state === 'saved' && /12 min ago|just now/.test(fresh.forecastSub || ''),
    JSON.stringify(fresh.forecast) + ' sub=' + fresh.forecastSub);

  // 6 — the card and the notice must quote ONE price for the same area.
  const price = await page.evaluate(() => {
    const parse = (s) => {
      const m = /([\d.]+)\s*(MB|KB)/i.exec(String(s || ''));
      if (!m) return null;
      const n = parseFloat(m[1]);
      return /MB/i.test(m[2]) ? Math.round(n * 1024) : Math.round(n);
    };
    const mapSub = document.querySelector('[data-bind="td-off-map-sub"]');
    const est = document.querySelector('[data-bind="td-cache-readiness-est"]');
    return { sub: mapSub ? mapSub.textContent : null, est: est ? est.textContent : null };
  });
  ok('6 the map row and the notice price the area the same way',
    !!price.sub && !!price.est && price.sub.replace(/[^\d]/g, '') === price.est.replace(/[^\d]/g, ''),
    JSON.stringify(price));

  // 7 — the notice stays visible across a second paint (the DOM regression).
  const notice1 = await page.evaluate(() => {
    const n = document.querySelector('#td-cache-readiness');
    return n ? { hidden: n.hidden, est: !!document.querySelector('[data-bind="td-cache-readiness-est"]'), text: n.textContent } : null;
  });
  await page.evaluate(() => window.tdRefreshCacheReadiness(document.getElementById('tripdesigner-view')));
  await page.waitForTimeout(400);
  const notice2 = await page.evaluate(READ_CARD);
  ok('7 the missing-area notice is visible', notice1 && notice1.hidden === false, JSON.stringify(notice1));
  ok('7 a second paint keeps the notice AND its estimate node',
    notice2.notice && notice2.notice.hidden === false && notice2.noticeEst.exists && /needed/.test(notice2.notice.text || ''),
    JSON.stringify({ hidden: notice2.notice && notice2.notice.hidden, est: notice2.noticeEst, text: notice2.notice && notice2.notice.text }));

  // 8 — reload with the API unreachable: the device copy still feeds the app.
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => !!window.TRIPDESIGNER_TEMPLATE, null, { timeout: 40000 });
  await page.evaluate(() => { if (window.globalShellMode) window.globalShellMode.set('designing'); });
  await page.waitForTimeout(2500);
  const afterReload = await page.evaluate(READ_CARD);
  ok('8 after a reload with no API the forecast row still says saved',
    afterReload.forecast && afterReload.forecast.state === 'saved', JSON.stringify(afterReload.forecast) + ' sub=' + afterReload.forecastSub);
  ok('8 the conditions card still renders a real reading (not the empty strip)',
    await page.evaluate(() => {
      const empty = document.querySelector('#td-env-empty');
      const grid = document.querySelector('#td-env-weather-grid');
      const loaded = document.querySelector('#td-canvas-env');
      return !!grid && grid.offsetHeight > 0 && (!empty || empty.hidden)
        && !!loaded && loaded.classList.contains('td-env-loaded');
    }));

  const layout = await page.evaluate(() => {
    const card = document.querySelector('#td-canvas-offline');
    const side = document.querySelector('.td-canvas-side');
    const row = document.querySelector('.td-off-row[data-off-row="map"]');
    const action = document.querySelector('#td-cache-readiness-action');
    const chip = document.querySelector('[data-bind="td-off-data-state"]');
    if (!card || !side) return null;
    return {
      cardW: Math.round(card.getBoundingClientRect().width),
      sideW: Math.round(side.getBoundingClientRect().width),
      overflowX: card.scrollWidth - card.clientWidth,
      rowOverflowX: row ? row.scrollWidth - row.clientWidth : null,
      actionVisible: !!action && action.getBoundingClientRect().width > 24 && getComputedStyle(action).display !== 'none',
      chipVisible: !!chip && chip.getBoundingClientRect().height > 8,
    };
  });
  ok('layout: the card fits the rail with no horizontal overflow',
    layout && layout.overflowX === 0 && layout.rowOverflowX === 0 && layout.cardW <= layout.sideW,
    JSON.stringify(layout));
  ok('layout: the relocated Download action is a real control in the card',
    layout && layout.actionVisible && layout.chipVisible, JSON.stringify(layout));

  // 9 — the freshness line must not claim "just now" for an hours-old payload.
  ok('9 the conditions freshness line reports the real age, never "just now"',
    !!afterReload.envFresh && !/just now/i.test(afterReload.envFresh) && /min ago|h ago/i.test(afterReload.envFresh),
    afterReload.envFresh);

  ok('no page errors', errors.length === 0, errors.slice(0, 3).join(' | '));

  console.log('');
  let failed = 0;
  for (const c of checks) {
    console.log((c.pass ? '  ✓ ' : '  ✗ ') + c.name + (c.detail ? '  →  ' + c.detail : ''));
    if (!c.pass) failed++;
  }
  console.log('\n' + (checks.length - failed) + '/' + checks.length + ' checks passed');

  await browser.close();
  try { harness.kill(); } catch (_) {}
  process.exit(failed ? 1 : 0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
