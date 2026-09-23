'use strict';
/**
 * .freebuff/td-day-wx-origin.cjs — three user reports, read out of the SERVED app:
 *
 *  1. "for the days just show D1 WED or D2 THU etc in 1 line" — the Conditions
 *     card's day strip: one line per chip, and the row no taller than it was.
 *  2. "it is not showing me the min and max temperatures when I hover over
 *     #td-env-weather-grid. also, hide the wind and rain sections unless we
 *     hover over" — the hero grid's hi/lo pair + the wind/rain metrics are
 *     hidden by OPACITY at rest and revealed by a hover on the GRID.
 *  3. "instead of showing 'my location' or location name and then the
 *     coordinates, we show the coordinates twice" — the map card's overlay
 *     states the NAME and, beside it, the position (never the same string).
 *
 * Run: node .freebuff/td-day-wx-origin.cjs    (exit 0 = all checks pass)
 */
const { spawn } = require('child_process');
const path = require('path');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..');
const PORT = 4997;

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
    const t = setTimeout(() => reject(new Error('harness did not start')), 25000);
    child.stdout.on('data', (d) => {
      if (String(d).indexOf('serving public/') !== -1) { clearTimeout(t); resolve(child); }
    });
  });
}

const checks = [];
function ok(label, pass, detail) {
  checks.push({ label, pass: !!pass });
  console.log((pass ? '  ok   ' : '  FAIL ') + label + (pass || detail === undefined ? '' : '  → ' + detail));
}

/** Mount the real conditions card on the served app with a live-shaped payload. */
const SEED = `(function () {
  var canvas = document.getElementById('shell-canvas');
  window.globalMountTripDesignerView(canvas, { locale: 'en' });
  window.__tdCanvas = canvas;
  var st = window.__tripDesignerState;
  st.origin = 'Madrid';
  st.originName = 'Madrid';
  st.originLat = 40.41; st.originLon = -3.70;
  st.destination = 'Toledo';
  st.destinationLat = 39.86; st.destinationLon = -4.02;
  st.startDate = window.tdFormatDateToISO(new Date(Date.now() + 3600000));
  st.durationDays = 3;
  st.activity = 'hike';
  // A live-shaped payload: the day carries its own real extremes.
  window.__tdLastWeatherData = {
    location: 'Madrid',
    temp: 21, feel: 20, wind: 12, windDeg: 67, rain: 10, uvi: 5, condition: 'Clouds',
    days: [
      { weekday: 'Wed', dt: Math.floor(Date.now() / 1000),
        actualHigh: 29, actualLow: 11,
        peak: { temp: 24, slot: { temp: 24, rain: 10, wind: 12, condition: 'Clouds' } },
        cold: { temp: 15, slot: { temp: 15, rain: 0, wind: 8, condition: 'Clear' } } },
      { weekday: 'Thu', dt: Math.floor(Date.now() / 1000) + 86400,
        actualHigh: 27, actualLow: 13,
        peak: { temp: 27, slot: { temp: 27, rain: 0, wind: 9, condition: 'Clear' } },
        cold: { temp: 13, slot: { temp: 13, rain: 0, wind: 6, condition: 'Clear' } } },
      { weekday: 'Fri', dt: Math.floor(Date.now() / 1000) + 2 * 86400,
        actualHigh: 25, actualLow: 12,
        peak: { temp: 25, slot: { temp: 25, rain: 0, wind: 7, condition: 'Clear' } },
        cold: { temp: 12, slot: { temp: 12, rain: 0, wind: 5, condition: 'Clear' } } }
    ]
  };
  window.__tdForecastOrigin = '40.41,-3.7';
  window.__tdForecastFetchTime = Date.now();
  window.tdRefreshEnvironmentPreview(canvas, st);
  return { mounted: !!canvas.querySelector('#td-env-day-strip') };
}())`;

const MEASURE_STRIP = `(function () {
  var strip = window.__tdCanvas.querySelector('#td-env-day-strip');
  if (!strip) return { error: 'no strip' };
  var chips = Array.prototype.slice.call(strip.querySelectorAll('.td-env-day-chip'));
  return {
    hidden: !!strip.hidden,
    stripH: Math.round(strip.getBoundingClientRect().height * 100) / 100,
    chips: chips.map(function (c) {
      var r = c.getBoundingClientRect();
      var cs = window.getComputedStyle(c);
      var kids = Array.prototype.slice.call(c.children);
      return {
        text: String(c.textContent).replace(/\\s+/g, ' ').trim(),
        h: Math.round(r.height * 100) / 100,
        pad: cs.paddingTop + '/' + cs.paddingBottom,
        minH: cs.minHeight,
        lineH: kids.length ? window.getComputedStyle(kids[kids.length - 1]).lineHeight : null,
        kidTexts: kids.map(function (k) { return String(k.textContent).trim(); }),
        kids: kids.length,
        kidCls: kids.map(function (k) { return k.className; }),
        month: !!c.querySelector('.td-env-day-month'),
        num: !!c.querySelector('.td-env-day-num'),
      };
    }),
    rowH: Math.round((strip.parentElement ? strip.parentElement.getBoundingClientRect().height : 0) * 100) / 100,
  };
}())`;

/** The hero grid's reveal state, read through computed opacity. */
const WX_AT_REST = `(function () {
  var card = window.__tdCanvas;
  var hilo = card.querySelector('.td-env-wx-hilo');
  var metrics = card.querySelector('.td-env-wx-metrics');
  if (!hilo || !metrics) return { error: 'no weather hero' };
  var cs = function (el) { return window.getComputedStyle(el); };
  var grid = card.querySelector('#td-env-weather-grid');
  return {
    gridVisible: !grid.hidden,
    hiloHiddenAttr: hilo.hasAttribute('hidden'),
    hiloText: String(hilo.textContent).trim(),
    hiloOpacity: cs(hilo).opacity,
    metricsOpacity: cs(metrics).opacity,
    hiloBox: Math.round(hilo.getBoundingClientRect().width * 100) / 100,
    metricsBox: Math.round(metrics.getBoundingClientRect().width * 100) / 100,
    gridBox: [Math.round(grid.getBoundingClientRect().width), Math.round(grid.getBoundingClientRect().height)],
    gridHovered: grid.matches(':hover'),
    topAtGrid: (function () {
      var r = grid.getBoundingClientRect();
      var el = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      if (!el) return null;
      return (el.id ? '#' + el.id : '') + (el.className && typeof el.className === 'string' ? '.' + el.className.split(' ').slice(0, 2).join('.') : '');
    })(),
  };
}())`;

/** Same read, but with the pointer genuinely over the grid. */
const WX_ON_HOVER = (async () => WX_AT_REST)();

const ORIGIN = `(function () {
  var canvas = window.__tdCanvas;
  // A trip whose start point IS the home fix (the reported \"my location\"
  // case) and which has NO destination at all: the overlay under test is the
  // origin-only one, so the route branches must not be reachable (a leftover
  // destinationLat would draw the trip chain instead).
  var st = window.__tripDesignerState;
  window.localStorage.setItem('user_location_coords', JSON.stringify({ lat: 38.9839, lon: -3.9306 }));
  st.origin = '38.9839, -3.9306';
  st.originName = 'My Location';
  st.originLat = 38.9839; st.originLon = -3.9306;
  st.destination = '';
  st.destinationLat = null; st.destinationLon = null;
  st.destinationObj = null;
  st.route = null; st.routeId = null;
  canvas._tdRoute = null;
  // Through the card's OWN seam (the designer passes the same state).
  window.TripMapPreviewCard.refresh(canvas, st, null, {});
  var card = canvas.querySelector('#td-canvas-map-card') || canvas;
  var hint = card.querySelector('[data-bind=\"canvas-map-hint\"]');
  var coords = card.querySelector('[data-bind=\"canvas-map-coords\"]');
  return {
    hint: hint ? String(hint.textContent).trim() : null,
    coords: coords ? String(coords.textContent).trim() : null,
  };
}())`;

(async () => {
  let harness = null; let browser = null;
  try {
    harness = await startHarness();
    browser = await launchAny();
    const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e && e.message)));
    await page.goto('http://127.0.0.1:' + PORT + '/', { waitUntil: 'domcontentloaded' });
    await page.waitForFunction('typeof window.globalMountTripDesignerView === "function"', null, { timeout: 45000 });
    await page.evaluate(() => document.querySelectorAll('.shared-modal-overlay').forEach((m) => m.remove()));
    const seeded = await page.evaluate(SEED);
    if (seeded && seeded.mounted === false) console.log('  note: strip not mounted at seed');
    await page.waitForTimeout(600);

    // ── 1. Day chips: one line, D<n> + weekday ────────────────────────────
    const strip = await page.evaluate(MEASURE_STRIP);
    console.log('\n  day strip: ' + JSON.stringify(strip, null, 2) + '\n');
    const dayChips = (strip.chips || []).slice(1);
    ok('the strip renders its day chips',
      dayChips.length >= 2, JSON.stringify(strip.chips));
    ok('each day chip is D<n> + weekday on ONE line (no month/date spans)',
      dayChips.length > 0 && dayChips.every((c) => c.kids === 2 && !c.month && !c.num
        && /^D\d$/.test(c.kidTexts[0]) && c.kidTexts[1].length >= 2),
      JSON.stringify(dayChips.map((c) => c.kidTexts)));
    // The chip is a single control line: its height is the shared tab
    // control's own min-height (38px), not the three stacked spans the
    // month + date chips needed (user request: "too much height needed").
    ok('and no chip wraps to a second line',
      dayChips.every((c) => c.h <= 44),
      JSON.stringify(dayChips.map((c) => c.h + 'px pad=' + c.pad + ' minH=' + c.minH + ' lineH=' + c.lineH)));
    ok('and the chip row is no taller than one control line',
      strip.stripH <= 52, JSON.stringify({ stripH: strip.stripH, rowH: strip.rowH }));

    // ── 2. Weather hero: hi/lo + metrics revealed on hover ────────────────
    const rest = await page.evaluate(WX_AT_REST);
    console.log('\n  weather hero at rest: ' + JSON.stringify(rest) + '\n');
    if (rest.error) {
      ok('the weather hero renders', false, JSON.stringify(rest));
    } else {
      ok('the hi/lo pair carries a real day range (today\\u2019s max/min)',
        rest.hiloHiddenAttr === false && /Lo \d+\u00b0C \u00b7 Hi \d+\u00b0C/.test(rest.hiloText),
        JSON.stringify({ hidden: rest.hiloHiddenAttr, text: rest.hiloText }));
      ok('the pair is invisible at rest but keeps its box',
        parseFloat(rest.hiloOpacity) === 0 && rest.hiloBox > 0,
        JSON.stringify({ opacity: rest.hiloOpacity, box: rest.hiloBox }));
      ok('the wind/rain metrics are invisible at rest but keep their box',
        parseFloat(rest.metricsOpacity) === 0 && rest.metricsBox > 0,
        JSON.stringify({ opacity: rest.metricsOpacity, box: rest.metricsBox }));

      // A real pointer over the GRID (the reported hover target). The harness
      // boot raises the shared server-error overlay, which answers every hover
      // for the page — clear it first or the measurement reads nothing.
      await page.evaluate(() => {
        document.querySelectorAll('.shared-modal-overlay').forEach((m) => m.remove());
        try { window.globalCloseSharedModal('smc-server-error'); } catch (_) {}
      });
      const grid = await page.$('#shell-canvas #td-env-weather-grid') || await page.$('#td-env-weather-grid');
      if (grid) {
        // Bring it into the viewport first: elementFromPoint answers nothing
        // for a point outside it, and a hover on an off-screen box is a no-op.
        try { await grid.scrollIntoViewIfNeeded(); } catch (_) {}
        await page.waitForTimeout(150);
        try { await grid.hover({ force: true }); }
        catch (_) {
          const box = await grid.boundingBox();
          if (box) await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
        }
        await page.waitForTimeout(350);
      }
      const hov = await page.evaluate(WX_AT_REST);
      console.log('  weather hero on hover: ' + JSON.stringify(hov) + '\n');
      ok('the pointer is genuinely over the grid',
        hov.gridHovered === true, JSON.stringify({ hovered: hov.gridHovered, top: hov.topAtGrid }));
      ok('hovering the GRID reveals the pair',
        parseFloat(hov.hiloOpacity) > 0.9, JSON.stringify(hov));
      ok('and reveals the wind/rain metrics',
        parseFloat(hov.metricsOpacity) > 0.9, JSON.stringify(hov));
      ok('the reveal moves NOTHING (same boxes before and after)',
        hov.hiloBox === rest.hiloBox && hov.metricsBox === rest.metricsBox
          && String(hov.gridBox) === String(rest.gridBox),
        JSON.stringify({ rest: [rest.hiloBox, rest.metricsBox, rest.gridBox], hov: [hov.hiloBox, hov.metricsBox, hov.gridBox] }));
    }

    // ── 3. Map overlay: name + position, never the same string twice ──────
    const origin = await page.evaluate(ORIGIN);
    console.log('\n  map overlay: ' + JSON.stringify(origin) + '\n');
    ok('the overlay names the place (a home start reads \"My location\")',
      origin.hint === 'My location', JSON.stringify(origin));
    ok('and states the coordinates beside it',
      origin.coords === '38.98, -3.93', JSON.stringify(origin));
    ok('the two lines are never the same string',
      origin.hint !== origin.coords, JSON.stringify(origin));

    ok('no page errors during the run', errors.length === 0, JSON.stringify(errors.slice(0, 2)));

    const failed = checks.filter((c) => !c.pass).length;
    console.log('\n  ' + checks.length + ' checks, ' + failed + ' failed\n');
    process.exitCode = failed ? 1 : 0;
  } catch (e) {
    console.log('  FAIL probe crashed — ' + (e && e.stack ? e.stack : e));
    process.exitCode = 1;
  } finally {
    if (browser) { try { await browser.close(); } catch (_) {} }
    if (harness) { try { harness.kill(); } catch (_) {} }
  }
})();
