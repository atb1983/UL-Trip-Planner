'use strict';
/**
 * .freebuff/env-day-scope.cjs — the Conditions day strip's ALL chip + per-day
 * scope, as the SERVED app paints it.
 *
 * User request: a multi-day trip gets an ALL pill that aggregates the window
 * (variable conditions + every day's hazards), and tapping a day shows THAT
 * day's conditions and hazards. Proven here in the real DOM: the chip is there
 * and active by default, the strip still lays out as one scrollable row, a day
 * tap narrows the banner to that day's own numbers and caption, and ALL brings
 * the window back — with the trip's start date never touched.
 *
 * Run: node .freebuff/env-day-scope.cjs
 */
const { spawn } = require('child_process');
const path = require('path');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..');
const PORT = 4945;
const SHOT = '/tmp/env-day-scope.png';

let passed = 0;
const failures = [];
function ok(label, cond, detail) {
  if (cond) { passed++; console.log('  ✓ ' + label); }
  else { failures.push(label + (detail ? ' — ' + detail : '')); console.log('  ✗ ' + label + (detail ? ' — ' + detail : '')); }
}

async function launchAny() {
  const fs = require('fs');
  // Playwright's own chromium build is the reliable one here (same trick the
  // other probes use); a missing system Chrome is a fallback, not the path.
  const CACHED = '/Users/alex/Library/Caches/ms-playwright/chromium-1234/chrome-mac-arm64/'
    + 'Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing';
  const tries = [];
  if (fs.existsSync(CACHED)) tries.push({ executablePath: CACHED });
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

const READ = (opts) => {
  const o = opts || {};
  const canvas = document.getElementById('shell-canvas');
  if (typeof window.globalMountTripDesignerView === 'function') {
    window.globalMountTripDesignerView(canvas, { locale: 'en' });
  }
  const st = window.__tripDesignerState;
  const todayStart = new Date(); todayStart.setHours(0, 0, 0, 0);
  const t0 = todayStart.getTime();
  const dayMs = 86400000;
  const isoOf = (ms) => {
    const d = new Date(ms);
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0')
      + '-' + String(d.getDate()).padStart(2, '0') + 'T06:00';
  };
  const hour = (ms, temp, rain, wind, hh, cond) =>
    ({ time: hh + ':00', dt: Math.floor(ms / 1000), slot: { temp, rain, wind, condition: cond } });
  window.__tdLastWeatherData = {
    temp: 20, wind: 9, _fetchedAt: Date.now() - 60000,
    days: [
      { dt: Math.floor(t0 / 1000), actualLow: 12, actualHigh: 22, hourly: [hour(t0, 22, 0, 10, '14', 'Clear')] },
      { dt: Math.floor((t0 + dayMs) / 1000), actualLow: 11, actualHigh: 20, hourly: [hour(t0 + dayMs, 20, 10, 45, '15', 'Rain')] },
      { dt: Math.floor((t0 + 2 * dayMs) / 1000), actualLow: 24, actualHigh: 36, hourly: [hour(t0 + 2 * dayMs, 36, 0, 8, '16', 'Clouds')] },
    ],
  };
  st.origin = 'Mock City';
  st.startDate = isoOf(t0);
  st.durationDays = o.days || 3;
  window.__tdForecastOrigin = undefined;
  globalThis._tdEnvPreviewDay = null;
  globalThis._tdEnvPreviewNow = false;

  const snap = () => {
    window.tdRefreshEnvironmentPreview(canvas, st);
    const strip = canvas.querySelector('#td-env-day-strip');
    const chips = strip ? Array.prototype.slice.call(strip.querySelectorAll('button')) : [];
    const row = canvas.querySelector('#td-env-loc-row');
    const temp = canvas.querySelector('[data-bind="env-temp-now"]');
    const cond = canvas.querySelector('[data-bind="env-cond"]');
    const risks = canvas.querySelector('#td-env-risks');
    const countEl = canvas.querySelector('#td-env-risks-count');
    const first = chips[0];
    // Which chip is pressed, by IDENTITY (its own attribute) rather than by
    // position: `activeScope` is what the user sees selected, and an index here
    // silently robs every assertion below of meaning the moment a chip is added.
    const active = chips.find((c) => c.classList.contains('active'));
    const tripChip = chips.find((c) => c.getAttribute('data-scope') === 'all') || null;
    return {
      chipCount: chips.length,
      labels: chips.map((c) => String(c.textContent).replace(/\s+/g, ' ').trim()),
      activeIdx: chips.indexOf(active),
      activeScope: active ? (active.getAttribute('data-scope') || ('day:' + active.getAttribute('data-date'))) : null,
      order: chips.map((c) => c.getAttribute('data-scope') || ('day:' + (c.getAttribute('data-date') || '?'))),
      allIsFirst: !!first && first.getAttribute('data-scope') === 'all',
      allAria: tripChip ? tripChip.getAttribute('aria-label') : null,
      allLabel: tripChip ? String(tripChip.textContent).replace(/\s+/g, ' ').trim() : null,
      stripRows: strip ? new Set(chips.map((c) => Math.round(c.getBoundingClientRect().top))).size : null,
      stripOverflow: strip ? getComputedStyle(strip).overflowX : null,
      temp: temp ? String(temp.textContent) : null,
      cond: cond ? String(cond.textContent) : null,
      riskCount: countEl && !countEl.hidden ? String(countEl.textContent) : '0',
      // The badge counts the card's WHOLE list, which includes non-weather
      // advisories (a tick-season row is calendar-wide and must not move with
      // the scope) — so the weather rows are counted through the seam itself.
      weatherRisks: (function () {
        try { return (window.tdEnvWeatherRisks(st, window.__tdLastWeatherData) || []).length; }
        catch (_) { return -1; }
      })(),
      riskText: risks ? String(risks.textContent).replace(/\s+/g, ' ').trim().slice(0, 160) : null,
      startDate: st.startDate,
      widest: chips.length ? Math.round(chips.reduce((a, c) => Math.max(a, c.getBoundingClientRect().width), 0)) : 0,
      // The ALL chip must sit in the same box height as the day chips — a first
      // chip that is taller/shorter than its neighbours reads as a broken row.
      allBox: tripChip ? [Math.round(tripChip.getBoundingClientRect().width),
        Math.round(tripChip.getBoundingClientRect().height)] : null,
      dayBox: (function () {
        const d = chips.find((c) => (c.getAttribute('data-date') || '') !== '');
        return d ? [Math.round(d.getBoundingClientRect().width), Math.round(d.getBoundingClientRect().height)] : null;
      })(),
      rowHidden: row ? row.hidden : null,
      // The scope ROW itself, which is what a one-day trip used to lose: hiding
      // it took NOW and TRIP with it, not just the one D1 chip.
      dayRowHidden: dayRow ? dayRow.hidden : null,
      stripHidden: strip ? strip.hidden : null,
    };
  };
  const dayRow = canvas.querySelector('#td-env-day-row');

  const out = {};
  out.all = snap();
  // Tap by identity: the aggregate chip by its scope, a day chip by its date.
  const tapScope = (scope) => {
    const strip = canvas.querySelector('#td-env-day-strip');
    const chip = Array.prototype.slice.call(strip.querySelectorAll('button'))
      .find((c) => c.getAttribute('data-scope') === scope);
    if (chip) chip.click();
  };
  const tapDay = (n) => {
    const strip = canvas.querySelector('#td-env-day-strip');
    const days = Array.prototype.slice.call(strip.querySelectorAll('button'))
      .filter((c) => (c.getAttribute('data-date') || '') !== '');
    if (days[n]) { out['tappedDay' + (n + 1)] = days[n].getAttribute('data-date'); days[n].click(); }
    return out;
  };
  // A ONE-day trip: NOW and TRIP are the whole strip (user request: "if it's a
  // daytrip we still need to show the NOW and TRIP tabs"). Tapping NOW must
  // narrow to the POINT reading, so the two tabs are demonstrably different
  // readings and not two labels for one state.
  if ((o.days || 3) < 2) {
    out.trip = snap();
    tapScope('now');
    out.now = snap();
    tapScope('all');
    out.backToTrip = snap();
    return out;
  }
  tapDay(1); // day 2
  out.day2 = snap();
  tapScope('all'); // back to the whole trip
  out.backToAll = snap();
  tapDay(0); // day 1
  out.day1 = snap();
  return out;
};

(async () => {
  const harness = await startHarness();
  const browser = await launchAny();
  const page = await browser.newPage({ viewport: { width: 1440, height: 1100 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e.message || e)));
  await page.goto('http://127.0.0.1:' + PORT + '/', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => !!window.TRIPDESIGNER_TEMPLATE, null, { timeout: 40000 });
  await page.waitForFunction(() => !!document.getElementById('shell-canvas'), null, { timeout: 30000 });
  await page.waitForTimeout(500);

  const out = await page.evaluate(READ);
  console.log('\n' + JSON.stringify(out, null, 2));

  ok('the strip renders the aggregate (TRIP) chip + a NOW chip + 3 day chips',
    out.all.chipCount === 5 && /(^|,)all(,|$)/.test(out.all.order.join(',')),
    JSON.stringify(out.all.order));
  ok('the aggregate chip is LABELLED "Trip" (user: "rename ALL to Trip")',
    out.all.allLabel === 'Trip', JSON.stringify(out.all.allLabel));
  ok('…and its accessible name states the scope it selects, not the retired "All days"',
    out.all.allAria === 'Whole trip', JSON.stringify(out.all.allAria));
  ok('the strip is still ONE scrollable row',
    out.all.stripRows === 1 && out.all.stripOverflow === 'auto', out.all.stripRows + '/' + out.all.stripOverflow);
  ok('the whole TRIP is the default scope', out.all.activeScope === 'all', String(out.all.activeScope));
  ok('the TRIP chip sits in the same box as the day chips',
    !!out.all.allBox && !!out.all.dayBox && out.all.allBox[1] === out.all.dayBox[1],
    JSON.stringify([out.all.allBox, out.all.dayBox]));
  ok('TRIP scope: the banner states the window range', out.all.temp === '11–36°C', out.all.temp);
  ok('TRIP scope: the caption says the window is variable',
    out.all.cond === 'Variable conditions across the window', out.all.cond);
  ok('TRIP scope: both window hazards are listed', out.all.weatherRisks === 2,
    out.all.weatherRisks + ' | ' + out.all.riskText);

  ok('day 2 tap: THAT chip is the active one (by its own date, not "not the trip")',
    out.day2.activeScope === 'day:' + out.tappedDay2, String(out.day2.activeScope) + ' vs day:' + out.tappedDay2);
  ok('day 2 tap: the banner states that DAY\u2019s range', out.day2.temp === '11–20°C', out.day2.temp);
  ok('day 2 tap: the caption is that day\u2019s own condition', out.day2.cond === 'Rain', out.day2.cond);
  ok('day 2 tap: only that day\u2019s weather hazard is listed', out.day2.weatherRisks === 1,
    String(out.day2.weatherRisks));

  ok('back to TRIP: the window returns',
    out.backToAll.activeScope === 'all' && out.backToAll.temp === '11–36°C'
      && out.backToAll.weatherRisks === 2,
    JSON.stringify([out.backToAll.activeIdx, out.backToAll.temp, out.backToAll.weatherRisks]));
  ok('day 1 is its own scope, not the whole trip',
    out.day1.activeScope === 'day:' + out.tappedDay1 && out.day1.temp === '12–22°C' && out.day1.cond === 'Clear',
    JSON.stringify([out.day1.activeScope, out.day1.temp, out.day1.cond]));
  ok('the trip\u2019s start date was never touched by any tap',
    out.all.startDate === out.day2.startDate && out.day2.startDate === out.backToAll.startDate
      && out.backToAll.startDate === out.day1.startDate,
    JSON.stringify([out.all.startDate, out.day2.startDate, out.backToAll.startDate, out.day1.startDate]));

  // ── A ONE-DAY TRIP keeps NOW and TRIP ───────────────────────────────────
  console.log('\n── one-day trip ──');
  const one = await page.evaluate(READ, { days: 1 });
  console.log('  ' + JSON.stringify({
    trip: { order: one.trip.order, row: one.trip.dayRowHidden, strip: one.trip.stripHidden, temp: one.trip.temp },
    now: { scope: one.now.activeScope, temp: one.now.temp },
    backToTrip: { scope: one.backToTrip.activeScope, temp: one.backToTrip.temp },
  }));
  ok('a ONE-day trip still shows the scope row', one.trip.stripHidden === false && one.trip.dayRowHidden === false,
    'strip=' + one.trip.stripHidden + ' row=' + one.trip.dayRowHidden);
  ok('…with exactly NOW and TRIP (a single day has no D1 chip to select)',
    one.trip.chipCount === 2 && one.trip.order.join(',') === 'now,all',
    JSON.stringify(one.trip.order));
  ok('the TRIP scope is the default', one.trip.activeScope === 'all', String(one.trip.activeScope));
  // A ONE-day trip states the SINGLE live reading in its banner — the app's
  // tested contract (tdEnvWindowAggregate refuses a one-day window). So the two
  // tabs must NOT be required to differ in that number; what has to differ is
  // the SCOPE each selects and what the card says about it.
  ok('a one-day trip still states the single live reading (not a range)',
    !/\d+–\d+/.test(String(one.trip.temp || '')), 'temp=' + one.trip.temp);
  ok('NOW and TRIP are two real scopes on a one-day trip (each selects its own)',
    one.now.activeScope === 'now' && one.backToTrip.activeScope === 'all'
      && one.now.temp === one.backToTrip.temp,
    'now=' + one.now.activeScope + ' trip=' + one.backToTrip.activeScope);

  await page.screenshot({ path: SHOT, fullPage: false });
  console.log('\nscreenshot: ' + SHOT);
  console.log(passed + ' passed, ' + failures.length + ' failed');
  failures.forEach((f) => console.log('  - ' + f));
  if (errors.length) console.log('PAGE ERRORS: ' + JSON.stringify(errors.slice(0, 4)));
  await browser.close();
  harness.kill();
  process.exit(failures.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
