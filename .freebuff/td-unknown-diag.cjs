'use strict';
/**
 * .freebuff/td-unknown-diag.cjs — why does the Offline & freshness card's map
 * row say "Unknown" (and offer no download) for a trip area that simply is not
 * cached?
 *
 * User report: «here it says that unknown but the route is just not cached. it
 * should say not cached and an option to download it».
 *
 * The row can reach "unknown" through four doors, and they need different
 * fixes, so this measures which one is open in the served app:
 *   1. no `mapLeaflet.checkCacheCoverage` seam,
 *   2. the read throws,
 *   3. the read never settles inside MAP_PROBE_TIMEOUT_MS (6000),
 *   4. the seam answered something unreadable.
 * It also reads the notice (hidden? action hidden?) and the plugin/offline
 * gates, plus the direct coverage read with the fitted window's TIMING.
 *
 * Run: node .freebuff/td-unknown-diag.cjs
 */
const { startHarness, launchAny, SET_WHERE, READ, PORT } = require('./td-area-settle.cjs');

if (require.main === module) {
  (async () => {
    const harness = await startHarness();
    const browser = await launchAny();
    const page = await browser.newPage({ viewport: { width: 1440, height: 1100 } });
    const errors = [];
    const tileLogs = [];
    page.on('pageerror', (e) => errors.push(String(e.message || e)));
    page.on('console', (m) => {
      const t = String(m.text() || '');
      if (/tile-cache|coverage|offline-map/.test(t)) tileLogs.push(t.slice(0, 220));
    });

    await page.goto('http://127.0.0.1:' + PORT + '/', { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => !!window.TRIPDESIGNER_TEMPLATE, null, { timeout: 40000 });
    await page.waitForFunction(() => !!document.getElementById('shell-canvas'), null, { timeout: 30000 });
    await page.evaluate(() => {
      const canvas = document.getElementById('shell-canvas');
      if (typeof window.globalMountTripDesignerView === 'function') {
        window.globalMountTripDesignerView(canvas, { locale: 'en' });
      }
    });
    await page.waitForTimeout(800);

    // A plain two-point trip — the shape in the report.
    await page.evaluate(SET_WHERE, { originLabel: 'Start', oLat: 38.9838, oLon: -3.9305,
                                    destLabel: 'Camp', dLat: 38.9945, dLon: -3.86 });
    await page.waitForTimeout(3000);

    const reading = await page.evaluate(READ);
    console.log('\nCARD ROW / NOTICE');
    console.log('  ' + JSON.stringify(reading, null, 2).replace(/\n/g, '\n  '));

    const gates = await page.evaluate(() => {
      const canvas = document.getElementById('shell-canvas');
      const notice = canvas.querySelector('#td-cache-readiness');
      const action = canvas.querySelector('#td-cache-readiness-action');
      return {
        offlineAllowed: (typeof window.isOfflineSupportAllowed === 'function')
          ? window.isOfflineSupportAllowed() : 'no-fn',
        mapPlugin: (typeof window.tdIsPluginEnabled === 'function')
          ? window.tdIsPluginEnabled('map') : 'no-fn',
        hasSeam: !!(window.mapLeaflet && typeof window.mapLeaflet.checkCacheCoverage === 'function'),
        hasWarm: !!(window.mapLeaflet && typeof window.mapLeaflet.warmTilesForBbox === 'function'),
        noticeHidden: notice ? !!notice.hidden : null,
        noticeDismissedAttr: notice ? notice.getAttribute('data-dismissed') : null,
        actionHidden: action ? !!action.hidden : null,
        actionDisabled: action ? !!action.disabled : null,
        actionLabel: action ? String(action.textContent).trim() : null,
      };
    });
    console.log('\nGATES / SEAMS');
    console.log('  ' + JSON.stringify(gates, null, 2).replace(/\n/g, '\n  '));

    const direct = await page.evaluate(async () => {
      const canvas = document.getElementById('shell-canvas');
      const bbox = window.tdTripCacheBbox(canvas);
      const est = window.tdCacheEstimate(bbox);
      const t0 = performance.now();
      let out = null;
      let err = null;
      try {
        out = await window.mapLeaflet.checkCacheCoverage(bbox, {
          tileId: 'osm', minZoom: est.minZoom, maxZoom: est.maxZoom,
        });
      } catch (e) { err = String((e && e.message) || e); }
      return {
        ms: Math.round(performance.now() - t0),
        requested: { tiles: est.count, minZoom: est.minZoom, maxZoom: est.maxZoom, tooLarge: est.tooLarge },
        answered: out ? { state: out.state, cached: out.cached, total: out.total,
          missing: Array.isArray(out.missingUrls) ? out.missingUrls.length : null } : null,
        err: err,
      };
    });
    console.log('\nDIRECT COVERAGE READ (the probe path, timed)');
    console.log('  ' + JSON.stringify(direct, null, 2).replace(/\n/g, '\n  '));

    // ── The unmeasurable moment, remembered as a measurement ──────────────
    // The card remembers a reading per AREA and reuses it on every re-render.
    // 'unknown' is what the painter writes when the seam is not there YET (or
    // the read failed) — so if it is remembered like a real answer, the row
    // parks on "Unknown" for that area and never re-tries, however long the
    // successful path is available afterwards.
    const sticky = await page.evaluate(async () => {
      const canvas = document.getElementById('shell-canvas');
      const rowState = () => {
        const el = canvas.querySelector('[data-bind="td-off-map-state"]');
        return el ? { state: el.getAttribute('data-state'), label: String(el.textContent).trim() } : null;
      };
      const seam = window.mapLeaflet.checkCacheCoverage;
      const warm = window.mapLeaflet.warmTilesForBbox;
      // (1) a moment where the seam is not available (mount race / partial boot)
      delete window.mapLeaflet.checkCacheCoverage;
      window.tdRenderOfflineReadiness(canvas);
      const atMissingSeam = rowState();
      // (2) the seam is there again, same area — does a plain re-render retry?
      window.mapLeaflet.checkCacheCoverage = seam;
      window.tdRenderOfflineReadiness(canvas);
      const afterSeamBack = rowState();
      await new Promise((r) => setTimeout(r, 1500));
      const afterSettle = rowState();
      // (3) and what the notice offers in the unmeasurable state
      const action = canvas.querySelector('#td-cache-readiness-action');
      return {
        atMissingSeam: atMissingSeam, afterSeamBack: afterSeamBack, afterSettle: afterSettle,
        warmSeamExists: typeof warm === 'function',
        noticeActionHidden: action ? !!action.hidden : null,
        noticeSentence: (() => {
          const c = canvas.querySelector('#td-cache-readiness');
          return c && !c.hidden
            ? String(c.textContent).replace(/\s+/g, ' ').trim().slice(0, 140) : '(notice hidden)';
        })(),
      };
    });
    console.log('\nUNMEASURABLE MOMENT → is it remembered?');
    console.log('  ' + JSON.stringify(sticky, null, 2).replace(/\n/g, '\n  '));

    // ── The fix, two halves ───────────────────────────────────────────────
    // (a) a seam that is not there YET must not be reported as a verdict: the
    //     card says "Checking…" and re-tries by itself, so it lands on the real
    //     state without the user touching anything.
    const selfHeal = await page.evaluate(async () => {
      const canvas = document.getElementById('shell-canvas');
      const rowState = () => {
        const el = canvas.querySelector('[data-bind="td-off-map-state"]');
        return el ? { state: el.getAttribute('data-state'), label: String(el.textContent).trim() } : null;
      };
      const seam = window.mapLeaflet.checkCacheCoverage;
      delete window.mapLeaflet.checkCacheCoverage;
      window.tdRefreshOfflineReadiness(canvas);
      const atOnce = rowState();
      window.mapLeaflet.checkCacheCoverage = seam; // the modules arrive
      await new Promise((r) => setTimeout(r, 1800)); // no further calls from us
      return { atOnce: atOnce, after: rowState() };
    });
    console.log('\n(a) SEAM ARRIVES AFTER THE RENDER → self-heals?');
    console.log('  ' + JSON.stringify(selfHeal));

    // (b) a check that FAILED (seam present, read throws) still offers the
    //     download — the trip can be stored even when the reading cannot.
    const failedCheck = await page.evaluate(async () => {
      const canvas = document.getElementById('shell-canvas');
      const seam = window.mapLeaflet.checkCacheCoverage;
      window.mapLeaflet.checkCacheCoverage = function () { throw new Error('seam down'); };
      window.tdRefreshOfflineReadiness(canvas);
      await new Promise((r) => setTimeout(r, 7000)); // past the 6s probe escape
      const action = canvas.querySelector('#td-cache-readiness-action');
      const notice = canvas.querySelector('#td-cache-readiness');
      const row = canvas.querySelector('[data-bind="td-off-map-state"]');
      const out = {
        row: row ? { state: row.getAttribute('data-state'), label: String(row.textContent).trim() } : null,
        noticeHidden: notice ? !!notice.hidden : null,
        sentence: notice && !notice.hidden
          ? String(notice.textContent).replace(/\s+/g, ' ').trim().slice(0, 160) : '(hidden)',
        action: action ? { hidden: !!action.hidden, disabled: !!action.disabled,
          label: String(action.textContent).trim() } : null,
        warmSeam: typeof window.mapLeaflet.warmTilesForBbox === 'function',
      };
      window.mapLeaflet.checkCacheCoverage = seam;
      return out;
    });
    console.log('\n(b) A FAILED CHECK → is the download still offered?');
    console.log('  ' + JSON.stringify(failedCheck, null, 2).replace(/\n/g, '\n  '));

    if (tileLogs.length) {
      console.log('\nTILE-CACHE LOG LINES');
      tileLogs.slice(-8).forEach((l) => console.log('  ' + l));
    }
    console.log('\nPAGE ERRORS: ' + (errors.length ? JSON.stringify(errors) : 'none'));

    await browser.close();
    harness.kill();
    process.exit(0);
  })().catch((e) => { console.error(e); process.exit(1); });
}
