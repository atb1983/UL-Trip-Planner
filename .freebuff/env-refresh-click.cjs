'use strict';
/**
 * .freebuff/env-refresh-click.cjs — the Conditions card's ↻ Refresh and its
 * location bar, read out of the SERVED app.
 *
 * User reports:
 *   1. "I click on refresh and nothing happens."
 *   2. "also we could consolidate and remove duplicated text and save some
 *      height" (the bar spent two lines saying one thing).
 *
 * Four things are proved here, each in the real browser against public/:
 *   A  a healthy refresh on a NAME-only destination lands its answer AND leaves
 *      the trip's ORIGIN coordinates alone (the geocode used to park the
 *      destination's coords on originLat/Lon);
 *   B  a deck whose source is not live does NOT offer the control at all — a ↻
 *      that cannot fetch is not on screen, so it can no longer be clicked into
 *      silence;
 *   C  a refresh that FAILS says so (strip = error variant + copy), which is
 *      what makes the click observable when the network is the problem;
 *   D  the bar is ONE line: the chips and the ↻ share the status row's line and
 *      only the guidance strip sits below them.
 *
 * Run: node .freebuff/env-refresh-click.cjs
 */
const { spawn } = require('child_process');
const path = require('path');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..');
const PORT = 4963;

let passed = 0;
const failures = [];
function ok(label, cond, detail) {
  if (cond) { passed++; console.log('  ok   ' + label); }
  else { failures.push(label + (detail ? ' — ' + detail : '')); console.log('  FAIL ' + label + (detail ? ' — ' + detail : '')); }
}

async function launchAny() {
  const tries = [{}, { channel: 'msedge' }, { channel: 'chrome' }];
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

/** Mount the designer with a name-only destination selected for the forecast. */
const SETUP = (opts) => {
  const o = opts || {};
  const canvas = document.getElementById('shell-canvas');
  if (typeof window.globalMountTripDesignerView === 'function') {
    window.globalMountTripDesignerView(canvas, { locale: 'en' });
  }
  const st = window.__tripDesignerState;
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const iso = today.getFullYear() + '-' + String(today.getMonth() + 1).padStart(2, '0')
    + '-' + String(today.getDate()).padStart(2, '0') + 'T06:00';
  // LIVE weather unless the scenario says otherwise — a key is what makes the
  // ↻ control real at all.
  try { window.localStorage.setItem('td_api_keys', JSON.stringify({ openweather: 'test-key' })); } catch (_) {}
  st.origin = 'My Location';
  st.originName = 'My Location';
  st.originLat = 38.9838; st.originLon = -3.9305;
  // A NAME-only destination: no destinationLat/Lon, so the payload has to be
  // geocoded before the RPC can be called (the reported shape).
  st.destination = 'malagon';
  st.destinationName = 'malagon';
  st.destinations = [];
  st.startDate = iso;
  st.durationDays = 1;
  st.envForecastLoc = 'destination';
  st.forecastSource = o.source || 'live';
  window.tdRefreshEnvironmentPreview(canvas, st);

  window.__probe = { rpcs: [] };
  const orig = window.cachedRpc;
  window.__probe.orig = orig;
  window.cachedRpc = function (method, args) {
    window.__probe.rpcs.push({ method: method, args: args });
    if (method === 'getCurrentWeather') {
      if (o.fail) return Promise.reject(new Error('offline'));
      const name = (args && args.name) || 'Malagon';
      return new Promise((r) => setTimeout(() => r({ temp: 21, wind: 7, location: name }), 250));
    }
    if (method === 'getWeatherForecast') return new Promise((r) => r({ days: [] }));
    if (method === 'validateLocation') {
      return new Promise((r) => (o.fail ? r(null) : r({ lat: 39.16, lon: -4.68, name: 'Malagon', valid: true })));
    }
    return orig.apply(this, arguments);
  };

  const card = canvas.querySelector('#td-canvas-env');
  const refresh = card.querySelector('#td-env-refresh-btn');
  const line = card.querySelector('[data-bind="env-fresh-text"]');
  const chips = card.querySelector('#td-env-loc-chips');
  const strip = card.querySelector('#td-env-empty');
  const row = card.querySelector('#td-env-loc-row');
  return {
    refreshExists: !!refresh,
    refreshHidden: refresh ? refresh.hidden : null,
    refreshDisplay: refresh ? window.getComputedStyle(refresh).display : null,
    lineText: line ? line.textContent.trim() : null,
    chipTexts: chips ? Array.prototype.slice.call(chips.querySelectorAll('button'))
      .map((c) => String(c.textContent).replace(/\s+/g, ' ').trim()) : [],
    stripHidden: strip ? strip.hidden : null,
    stripTitle: (() => { const e = card.querySelector('[data-bind="env-empty-title"]'); return e ? e.textContent.trim() : null; })(),
    stripDesc: (() => { const e = card.querySelector('[data-bind="env-empty-desc"]'); return e ? e.textContent.trim() : null; })(),
    tempNow: (() => { const e = card.querySelector('[data-bind="env-temp-now"]'); return e ? e.textContent.trim() : null; })(),
    rowHeight: row ? Math.round(row.getBoundingClientRect().height) : null,
    originCoords: [st.originLat, st.originLon],
    source: st.forecastSource,
  };
};

/** Click ↻ and record what the card does while the fetch travels. */
const CLICK_REFRESH = async () => {
  const canvas = document.getElementById('shell-canvas');
  const card = canvas.querySelector('#td-canvas-env');
  const snap = () => {
    const strip = card.querySelector('#td-env-empty');
    return {
      hidden: strip ? strip.hidden : null,
      loading: strip ? strip.classList.contains('td-env-empty--loading') : null,
      error: strip ? strip.classList.contains('td-env-empty--error') : null,
      title: (() => { const e = card.querySelector('[data-bind="env-empty-title"]'); return e ? e.textContent.trim() : null; })(),
      desc: (() => { const e = card.querySelector('[data-bind="env-empty-desc"]'); return e ? e.textContent.trim() : null; })(),
      tempNow: (() => { const e = card.querySelector('[data-bind="env-temp-now"]'); return e ? e.textContent.trim() : null; })(),
    };
  };
  window.__probe.rpcs.length = 0;
  const frames = [snap()];
  const refresh = card.querySelector('#td-env-refresh-btn');
  if (!refresh) return { error: 'no refresh button' };
  refresh.click();
  frames.push(snap());
  const t0 = performance.now();
  while (performance.now() - t0 < 900) {
    await new Promise((r) => setTimeout(r, 60));
    frames.push(snap());
  }
  const st = window.__tripDesignerState;
  return {
    frames,
    rpcs: window.__probe.rpcs.map((c) => ({ method: c.method, args: c.args })),
    after: {
      stripHidden: (() => { const e = card.querySelector('#td-env-empty'); return e ? e.hidden : null; })(),
      stripError: (() => { const e = card.querySelector('#td-env-empty'); return e ? e.classList.contains('td-env-empty--error') : null; })(),
      title: (() => { const e = card.querySelector('[data-bind="env-empty-title"]'); return e ? e.textContent.trim() : null; })(),
      desc: (() => { const e = card.querySelector('[data-bind="env-empty-desc"]'); return e ? e.textContent.trim() : null; })(),
      tempNow: (() => { const e = card.querySelector('[data-bind="env-temp-now"]'); return e ? e.textContent.trim() : null; })(),
      originCoords: [st.originLat, st.originLon],
      error: window.__tdForecastError || null,
    },
  };
};

/** Where the pieces of the bar actually sit, in the browser's own layout. */
const GEOMETRY = () => {
  const canvas = document.getElementById('shell-canvas');
  const card = canvas.querySelector('#td-canvas-env');
  const box = (sel) => {
    const el = card.querySelector(sel);
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return { top: Math.round(r.top), bottom: Math.round(r.bottom), h: Math.round(r.height), w: Math.round(r.width), hidden: el.hidden };
  };
  // The strip's copy: are the title and the desc on ONE line (they used to
  // occupy one line each even for the two-word states)?
  const tEl = card.querySelector('[data-bind="env-empty-title"]');
  const dEl = card.querySelector('[data-bind="env-empty-desc"]');
  const tRect = tEl && tEl.getBoundingClientRect();
  const dRect = dEl && dEl.getBoundingClientRect();
  return {
    row: box('#td-env-loc-row'),
    statusRow: box('.td-env-status-row'),
    line: box('[data-bind="env-fresh-text"]'),
    chips: box('.td-env-loc-row-inner'),
    refresh: box('#td-env-refresh-btn'),
    strip: box('#td-env-empty'),
    chipCount: card.querySelectorAll('#td-env-loc-chips button').length,
    copy: {
      titleTop: tRect ? Math.round(tRect.top) : null,
      descTop: dRect ? Math.round(dRect.top) : null,
      descBottom: dRect ? Math.round(dRect.bottom) : null,
      descHeight: dRect ? Math.round(dRect.height) : null,
      sameLine: !!(tRect && dRect && Math.abs(tRect.top - dRect.top) < 4),
      stripHeight: (() => { const s = card.querySelector('#td-env-empty'); return s ? Math.round(s.getBoundingClientRect().height) : null; })(),
    },
  };
};

(async () => {
  let harness = null;
  let browser = null;
  try {
    harness = await startHarness();
    browser = await launchAny();
    const page = await browser.newPage();
    const pageErrors = [];
    page.on('pageerror', (e) => pageErrors.push(String(e && e.message || e)));
    await page.goto('http://127.0.0.1:' + PORT + '/', { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('#shell-canvas', { timeout: 20000 });
    await page.waitForTimeout(1200);

    // ── A. healthy refresh on a name-only destination ──────────────────────
    const setup = await page.evaluate(SETUP, {});
    console.log('\n  ── A. healthy refresh ──');
    console.log('  setup: ' + JSON.stringify(setup));
    ok('A1 the ↻ control is offered (live source, resolvable place, RPC bridge)',
      setup.refreshExists && setup.refreshHidden === false && setup.refreshDisplay !== 'none',
      'hidden=' + setup.refreshHidden + ' display=' + setup.refreshDisplay);
    ok('A2 the strip asks for a fetch (no coverage for the NAME-only destination)',
      setup.stripHidden === false && /Hit Refresh/.test(String(setup.stripDesc)), JSON.stringify(setup.stripDesc));
    ok('A3 the guidance does not re-name the place the chip already states',
      /malagon/i.test(setup.stripDesc) === false && setup.chipTexts.some((c) => /malagon/i.test(c)),
      JSON.stringify({ desc: setup.stripDesc, chips: setup.chipTexts }));
    ok('A4 the bar carries no second place statement of its own',
      setup.lineText === '', JSON.stringify(setup.lineText));

    // Bar geometry while the strip is VISIBLE (the pre-click state), so the
    // guidance block and its copy line count are measurable.
    const geoBefore = await page.evaluate(GEOMETRY);
    console.log('\n  ── D. bar geometry (strip visible) ──');
    console.log('  ' + JSON.stringify(geoBefore));
    ok('D1 the chips and the ↻ share the status row\u2019s line',
      geoBefore.chips && geoBefore.statusRow && geoBefore.refresh
        && geoBefore.chips.top === geoBefore.statusRow.top
        && geoBefore.refresh.top >= geoBefore.statusRow.top
        && geoBefore.refresh.bottom <= geoBefore.statusRow.bottom,
      JSON.stringify({ status: geoBefore.statusRow, chips: geoBefore.chips, refresh: geoBefore.refresh }));
    ok('D2 the place line, with nothing to say, occupies no width beside them',
      geoBefore.line && geoBefore.line.w === 0, JSON.stringify(geoBefore.line));
    ok('D3 the guidance strip sits BELOW that line, inside the same bar',
      geoBefore.strip && !geoBefore.strip.hidden && geoBefore.statusRow
        && geoBefore.strip.top >= geoBefore.statusRow.bottom && geoBefore.row
        && geoBefore.strip.bottom <= geoBefore.row.bottom,
      JSON.stringify({ status: geoBefore.statusRow, strip: geoBefore.strip, row: geoBefore.row }));
    ok('D4 the strip\u2019s title and copy share ONE line (they were two)',
      geoBefore.copy.sameLine && geoBefore.copy.descHeight < 20,
      JSON.stringify(geoBefore.copy));
    // The bar's whole height is its ONE row + the gap + the guidance strip +
    // its own 7px padding — nothing between them. (Before the consolidation the
    // same bar stacked a status row and a chip row under one another, so the
    // guidance started ~28px lower and its copy spent a second line.)
    const parts = geoBefore.statusRow.h + geoBefore.strip.h + 6 + 14;
    ok('D5 the bar\u2019s height IS its one row plus the guidance (no second text row)',
      geoBefore.row && geoBefore.statusRow && geoBefore.row.h <= parts + 2,
      'row=' + (geoBefore.row && geoBefore.row.h) + ' vs ' + parts + ' = status ' + geoBefore.statusRow.h
        + ' + strip ' + geoBefore.strip.h + ' + gap 6 + padding 14');
    ok('D6 nothing stands between the line and the guidance (the gap is the bar\u2019s own)',
      geoBefore.strip.top - geoBefore.statusRow.bottom <= 8,
      'gap=' + (geoBefore.strip.top - geoBefore.statusRow.bottom));

    const a = await page.evaluate(CLICK_REFRESH);
    console.log('  RPCs: ' + JSON.stringify(a.rpcs));
    console.log('  after: ' + JSON.stringify(a.after));
    const weather = a.rpcs.filter((c) => c.method === 'getCurrentWeather');
    ok('A5 the click reaches the fetch', weather.length >= 1, JSON.stringify(a.rpcs.map((c) => c.method)));
    ok('A6 the fetch asks for the SELECTED place, geocoded to its own coords',
      weather.length >= 1 && weather[0].args && weather[0].args.lat === 39.16 && weather[0].args.lon === -4.68,
      JSON.stringify(weather[0] && weather[0].args));
    ok('A7 the card states it is fetching while the RPC travels',
      a.frames.some((f) => f.loading && f.hidden === false),
      JSON.stringify(a.frames.filter((f) => f.loading).map((f) => f.title)));
    ok('A8 the answer lands on the card (temp painted, strip gone, no failure recorded)',
      a.after.stripHidden === true && /21/.test(String(a.after.tempNow)) && !a.after.error,
      JSON.stringify(a.after));
    ok('A9 the destination geocode never rewrites the trip ORIGIN coordinates',
      String(a.after.originCoords[0]) === '38.9838' && String(a.after.originCoords[1]) === '-3.9305',
      JSON.stringify(a.after.originCoords));

    // After the successful fetch the strip is gone: the bar is the ONE line.
    const geoAfter = await page.evaluate(GEOMETRY);
    console.log('\n  ── D. bar geometry (after the answer) ──');
    console.log('  ' + JSON.stringify(geoAfter));
    ok('D7 a settled card is one row tall, with no strip left behind',
      geoAfter.strip && geoAfter.strip.hidden && geoAfter.statusRow
        && geoAfter.row.h <= geoAfter.statusRow.h + 16,
      JSON.stringify({ row: geoAfter.row, status: geoAfter.statusRow, strip: geoAfter.strip }));

    // ── B. a source that is not live offers no ↻ at all ────────────────────
    const b = await page.evaluate(SETUP, { source: 'mock' });
    console.log('\n  ── B. non-live source ──');
    console.log('  setup: ' + JSON.stringify(b));
    ok('B1 the ↻ is NOT offered when the refresh could not run (no dead control)',
      b.refreshHidden === true || b.refreshDisplay === 'none',
      'hidden=' + b.refreshHidden + ' display=' + b.refreshDisplay);
    const bClick = await page.evaluate(CLICK_REFRESH);
    ok('B2 and a click on it fetches nothing (there is no control to click)',
      bClick.rpcs.filter((c) => c.method === 'getCurrentWeather').length === 0,
      JSON.stringify(bClick.rpcs.map((c) => c.method)));

    // ── C. a refresh that FAILS reports itself ─────────────────────────────
    const c = await page.evaluate(SETUP, { fail: true });
    console.log('\n  ── C. failing refresh ──');
    console.log('  setup: ' + JSON.stringify(c));
    ok('C1 the ↻ is offered for a failing-but-live deck (the click must be observable)',
      c.refreshHidden === false, 'hidden=' + c.refreshHidden);
    const cClick = await page.evaluate(CLICK_REFRESH);
    console.log('  after: ' + JSON.stringify(cClick.after));
    ok('C2 the failure is reported (error variant + copy), not a silent no-op',
      cClick.after.stripHidden === false && cClick.after.stripError === true
        && cClick.after.title === 'Refresh failed',
      JSON.stringify({ hidden: cClick.after.stripHidden, error: cClick.after.stripError, title: cClick.after.title }));
    ok('C3 the copy drives a retry without re-asking for the place',
      /Refresh/.test(String(cClick.after.desc)) && !/malagon/i.test(String(cClick.after.desc)),
      JSON.stringify(cClick.after.desc));
    ok('C4 the failure is booked against the SELECTED place',
      cClick.after.error && cClick.after.error.selKey === 'destination',
      JSON.stringify(cClick.after.error));
    ok('C5 no page errors across all three scenarios', pageErrors.length === 0, pageErrors.join(' | '));
  } catch (e) {
    failures.push('probe crashed — ' + (e && e.stack || e));
    console.log('  FAIL probe crashed — ' + (e && e.stack || e));
  } finally {
    try { if (browser) await browser.close(); } catch (_) {}
    try { if (harness) harness.kill(); } catch (_) {}
  }
  console.log('\n  ' + passed + ' passed, ' + failures.length + ' failed');
  if (failures.length) { failures.forEach((f) => console.log('   - ' + f)); process.exit(1); }
})();
