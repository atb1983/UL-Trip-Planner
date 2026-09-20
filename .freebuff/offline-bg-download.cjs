'use strict';
/**
 * .freebuff/offline-bg-download.cjs — the background download contract, probed
 * in the REAL built app (public/, headless Chromium against e2e/harness.mjs).
 *
 * The user's ask: "move the offline map download into the background with a
 * persistent progress toast, so closing the map no longer cancels the warm".
 *
 * The tile fetching itself is in-page (`warmTilesForBbox` = caches.open + fetch
 * + cache.put, no map instance, no panel) so this probe does NOT need real
 * tiles: it stubs the warm seam with a controllable one and reads the CONTRACT
 * the user actually experiences —
 *
 *   1. starting a download shows its OWN persistent progress card (dismissable,
 *      and deliberately NOT `#app-toast` — that one element is shared with every
 *      other message in the app),
 *   2. closing the surface does NOT stop the warm: progress keeps arriving,
 *   3. the download card and an ordinary toast coexist — a check-in during a
 *      minutes-long warm neither steals the progress nor is overwritten by the
 *      next tick,
 *   4. the completion is announced once on the app toast (and nothing clears
 *      it), while the control that started it settles truthfully,
 *   5. reopening the surface does not offer to start a SECOND warm for an area
 *      that is already warming.
 *
 * Run: node .freebuff/offline-bg-download.cjs   (exit 0 = all checks pass)
 */
const { spawn } = require('child_process');
const path = require('path');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..');
const PORT = 4916;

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

/* What the user can see of the download right now. */
const READ = () => {
  const toast = document.getElementById('app-toast');
  const shown = !!(toast && toast.classList.contains('show'));
  const cta = document.querySelector('#sr-cache-btn');
  const dl = document.querySelector('[data-offline-download]');
  // `.show` is the card's own visibility contract (same class the shared toast
  // uses), so the probe reads what the user sees, not the attribute.
  const dlShown = !!(dl && dl.classList && dl.classList.contains('show'));
  const probe = window.__warmProbe || { started: 0, done: 0, progress: 0, cancelled: 0 };
  return {
    toastShown: shown,
    toastTitle: shown ? String((toast.querySelector('.toast-title') || {}).textContent || '') : '',
    toastMsg: shown ? String((toast.querySelector('.toast-msg') || {}).textContent || '') : '',
    toastSticky: shown ? toast.classList.contains('toast-sticky') : false,
    toastVariant: toast ? String(toast.className) : '',
    toastCloseVisible: !!(toast && toast.querySelector('.toast-close')
      && toast.querySelector('.toast-close').offsetParent !== null),
    // The dedicated persistent download card (if the surface exists).
    dlShown: dlShown,
    dlText: dlShown ? String(dl.textContent || '').replace(/\s+/g, ' ').trim() : '',
    dlState: dl ? String(dl.getAttribute('data-state') || '') : '',
    dlMsg: dl ? String((dl.querySelector('.toast-msg') || {}).textContent || '') : '',
    dlTitle: dl ? String((dl.querySelector('.toast-title') || {}).textContent || '') : '',
    dlIsAppToast: !!(dl && dl.id === 'app-toast'),
    dlCloseVisible: !!(dl && dl.querySelector('.toast-close')
      && dl.querySelector('.toast-close').offsetParent !== null),
    cardCount: document.querySelectorAll('[data-offline-download]').length,
    ctaPresent: !!cta,
    ctaText: cta ? String(cta.textContent || '').replace(/\s+/g, ' ').trim() : '',
    ctaDisabled: !!(cta && cta.disabled),
    ctaBusy: !!(cta && cta.getAttribute('aria-busy') === 'true'),
    ctaCacheState: cta ? String(cta.getAttribute('data-cache-state') || '') : '',
    starts: probe.started,
    settles: probe.done,
    progressEvents: probe.progress,
    cancels: probe.cancelled
  };
};

/* The controllable warm seam: starts, reports progress only when the probe
 * says so, and settles only when the probe says so. */
const INSTALL_STUB = () => {
  window.__warmProbe = { started: 0, done: 0, progress: 0, cancelled: 0, cbs: null, resolve: null };
  window.mapLeaflet.warmRouteTiles = function (target, opts) {
    const P = window.__warmProbe;
    P.started++;
    P.cbs = opts || {};
    return new Promise(function (resolve) {
      P.resolve = function (loaded, failed, result) {
        P.done++;
        const r = result || { attempted: loaded + failed, cached: loaded, total: 2000, coverage: 100, verified: 2000, verifiedAll: true };
        if (P.cbs.onComplete) P.cbs.onComplete(loaded, failed, r);
        resolve(r);
      };
    });
  };
  window.mapLeaflet.isRouteCached = function () { return Promise.resolve('missing'); };
  window.__nudge = function (done, total, phase) {
    const P = window.__warmProbe;
    P.progress++;
    if (P.cbs && P.cbs.onProgress) P.cbs.onProgress(done, total, phase || 'warming');
  };
  return true;
};

const ROUTE_ID = 'td-bgdl-verify';
const ROUTE = {
  id: ROUTE_ID, name: 'Background Download Verify', activity: 'hiking',
  distance: 18.2, duration: 7200,
  waypoints: [
    { name: 'Trailhead', lat: 39.0, lon: -3.9 },
    { name: 'Spring', lat: 39.2, lon: -3.8 },
    { name: 'Ridge camp', lat: 39.4, lon: -3.7 },
    { name: 'Summit', lat: 39.6, lon: -3.6 },
  ],
  routeFeature: {
    type: 'Feature',
    geometry: { type: 'LineString', coordinates: [
      [-3.9, 39.0], [-3.85, 39.1], [-3.8, 39.2], [-3.75, 39.3],
      [-3.7, 39.4], [-3.65, 39.5], [-3.6, 39.6]] },
    properties: { way_points: [0, 2, 4, 6] },
  },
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
    try {
      localStorage.setItem('td_saved_routes', JSON.stringify([route]));
      localStorage.removeItem('td_wp_checkins');
    } catch (e) {}
  }, { routeId: ROUTE_ID, route: ROUTE });

  const checks = [];
  const ok = (name, pass, detail) => { checks.push({ name, pass: !!pass, detail: detail || '' }); };

  // Open Saved Routes and its route detail — a real host of the shared action.
  await page.evaluate(() => { try { window.globalShowPanel('saved-routes'); } catch (e) {} });
  await page.waitForTimeout(2000);
  // The rail tab mounts the CONDENSED card; "Open Routes" is the full one.
  await page.evaluate(() => {
    const open = document.querySelector('#sr-open-full');
    if (open) open.click();
  });
  await page.waitForTimeout(1500);
  const rowClicked = await page.evaluate((id) => {
    const row = document.querySelector('.sr-course-item[data-route-id="' + id + '"]')
      || document.querySelector('.sr-course-item');
    if (!row) return false;
    row.click();
    return true;
  }, ROUTE_ID);
  await page.waitForTimeout(1500);
  await page.evaluate(INSTALL_STUB);
  await page.evaluate(() => { document.querySelectorAll('.shared-modal-overlay').forEach((el) => el.remove()); });

  const before = await page.evaluate(READ);
  console.log('DEBUG panel', JSON.stringify(await page.evaluate((id) => {
    const sheet = document.querySelector('#sheet-saved-routes') || document.querySelector('.rail-sheet-panel');
    return {
      sheetFound: !!sheet,
      items: document.querySelectorAll('.sr-course-item').length,
      anyRouteId: Array.prototype.map.call(document.querySelectorAll('[data-route-id]'),
        (e) => e.className + '#' + e.getAttribute('data-route-id')).slice(0, 6),
      savedRoutes: (function () {
        try { return (window.RouteUiHelpers.readSavedRoutes() || []).length; } catch (e) { return 'err:' + e.message; }
      })(),
      raw: (function () { try { return (JSON.parse(localStorage.getItem('td_saved_routes') || '[]') || []).length; } catch (e) { return 'err'; } })(),
      heading: sheet ? String(sheet.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 160) : ''
    };
  }, ROUTE_ID)));
  ok('a saved-route detail offers the download CTA', rowClicked && before.ctaPresent, before.ctaText);
  console.log('DEBUG before', JSON.stringify(before));

  // ── 1. Start the download ───────────────────────────────────────────
  await page.evaluate(() => {
    const b = document.querySelector('#sr-cache-btn');
    if (b) b.click();
  });
  await page.waitForTimeout(900);
  await page.evaluate(() => window.__nudge(120, 2000));
  await page.waitForTimeout(400);
  const warming = await page.evaluate(READ);
  console.log('DEBUG warming', JSON.stringify(warming));
  ok('starting a download actually starts the warm', warming.starts === 1, 'starts=' + warming.starts);
  ok('the control says it is caching', warming.ctaDisabled === true || warming.ctaBusy === true,
    warming.ctaText);
  ok('a persistent progress card is shown', warming.dlShown === true, warming.dlText);
  ok('the progress card is NOT the shared #app-toast',
    warming.dlIsAppToast === false && warming.toastShown === false,
    'card=' + warming.dlIsAppToast + ' toastShown=' + warming.toastShown);
  ok('exactly ONE progress card exists', warming.cardCount === 1, 'count=' + warming.cardCount);
  ok('the progress card is dismissable', warming.dlCloseVisible === true);
  ok('the progress card names the job and carries its own progress',
    /Downloading map/.test(warming.dlTitle) && /120|6%|Caching/.test(warming.dlMsg + ' ' + warming.dlText),
    JSON.stringify(warming.dlTitle + ' / ' + warming.dlMsg));

  // ── 2. Close the surface: the warm must keep going ──────────────────
  await page.evaluate(() => {
    try { window.globalRightInspector.close(); } catch (e) {}
  });
  await page.waitForTimeout(700);
  await page.evaluate(() => window.__nudge(600, 2000));
  await page.waitForTimeout(400);
  const afterClose = await page.evaluate(READ);
  ok('closing the surface does NOT cancel the warm',
    afterClose.cancels === 0 && afterClose.settles === 0,
    'cancels=' + afterClose.cancels + ' settles=' + afterClose.settles);
  ok('progress keeps arriving after the surface is closed',
    afterClose.progressEvents > warming.progressEvents,
    warming.progressEvents + ' → ' + afterClose.progressEvents);
  ok('the persistent progress is still on screen after the surface closed',
    (afterClose.dlShown || afterClose.toastShown) === true,
    'card=' + afterClose.dlShown + ' toast=' + afterClose.toastShown);

  // ── 3. Another toast must not steal the download's progress ─────────
  await page.evaluate(() => { window.globalShowToast('Check-in saved', 'success'); });
  await page.waitForTimeout(300);
  const collided = await page.evaluate(READ);
  await page.evaluate(() => window.__nudge(900, 2000));
  await page.waitForTimeout(400);
  const afterCollide = await page.evaluate(READ);
  // Both are on screen at once, each with its own content: the app toast holds
  // the check-in, the card holds the download.
  ok('the download card and an ordinary toast coexist',
    afterCollide.dlShown === true && afterCollide.toastShown === true,
    'card=' + afterCollide.dlShown + ' toast=' + afterCollide.toastShown);
  ok('another toast does not steal the download\u2019s progress',
    /900|45%|Caching|\/\s?2000/i.test(afterCollide.dlMsg + ' ' + afterCollide.dlText),
    'card=' + JSON.stringify(afterCollide.dlMsg));
  ok('a progress tick does not overwrite the other toast',
    /Check-in saved/.test(afterCollide.toastTitle + ' ' + afterCollide.toastMsg),
    'toast=' + JSON.stringify(afterCollide.toastTitle + ' / ' + afterCollide.toastMsg));
  ok('the check-in never landed in the download card',
    !/Check-in/i.test(collided.dlMsg) && /%|\/\s?2000|Caching/i.test(collided.dlMsg),
    'card=' + JSON.stringify(collided.dlMsg));

  // ── 4. Reopen the surface: no SECOND warm for the same area ─────────
  // The CTA lives in the route DETAIL, so reaching it again takes the same two
  // steps as the first time (the rail sheet is the condensed card).
  await page.evaluate(() => { try { window.globalShowPanel('saved-routes'); } catch (e) {} });
  await page.waitForTimeout(1600);
  await page.evaluate(() => {
    const open = document.querySelector('#sr-open-full');
    if (open) open.click();
  });
  await page.waitForTimeout(1400);
  await page.evaluate((id) => {
    const row = document.querySelector('.sr-course-item[data-route-id="' + id + '"]')
      || document.querySelector('.sr-course-item');
    if (row) row.click();
  }, ROUTE_ID);
  await page.waitForTimeout(1400);
  const reopened = await page.evaluate(READ);
  ok('a surface that mounts mid-download shows the job, not a fresh download offer',
    reopened.ctaDisabled === true || reopened.ctaBusy === true
      || /Caching/i.test(reopened.ctaText),
    'cta=' + JSON.stringify(reopened.ctaText) + ' busy=' + reopened.ctaBusy);
  ok('reopening the surface does NOT start a second warm',
    reopened.starts === 1, 'starts=' + reopened.starts);
  await page.evaluate(() => {
    const b = document.querySelector('#sr-cache-btn');
    if (b) b.click();
  });
  await page.waitForTimeout(800);
  const afterSecondClick = await page.evaluate(READ);
  ok('a second click on a warming area does NOT start a second warm',
    afterSecondClick.starts === 1, 'starts=' + afterSecondClick.starts);
  ok('the warm is still the same one (no cancel/restart)',
    afterSecondClick.cancels === 0, 'cancels=' + afterSecondClick.cancels);

  // ── 5. Settle ───────────────────────────────────────────────────────
  await page.evaluate(() => {
    const P = window.__warmProbe;
    console.log('PROBE STATE', JSON.stringify({ started: P.started, done: P.done,
      progress: P.progress, hasResolve: typeof P.resolve }));
    if (typeof P.resolve === 'function') P.resolve(2000, 0, null);
  });
  await page.waitForTimeout(1200);
  const settled = await page.evaluate(READ);
  ok('the warm settles exactly once', settled.settles === 1, 'settles=' + settled.settles);
  ok('the progress UI is gone once the download is done',
    settled.dlShown === false, 'card=' + settled.dlShown + ' text=' + JSON.stringify(settled.dlText));
  ok('the outcome is announced', settled.toastShown === true || settled.ctaCacheState !== '',
    'toast=' + JSON.stringify(settled.toastTitle) + ' cta=' + settled.ctaCacheState);

  ok('no page errors', errors.length === 0, errors.slice(0, 3).join(' | '));

  console.log('\nbackground offline download (served app)');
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
