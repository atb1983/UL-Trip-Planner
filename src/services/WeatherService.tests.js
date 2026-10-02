/**
 * WeatherService.tests.js — the DAY hi/lo rule (one owner)
 * ========================================================
 *
 * `WeatherInteractor._processForecastDays` is the only place a forecast day's
 * `actualHigh` / `actualLow` are decided, and every range surface reads them
 * (the Forecast widget's hero + 5-day cards, the Forecast Detail hero and day
 * tabs, the designer's envelope/cache cards, JournalService's day summary).
 * So the rule is pinned here rather than per surface:
 *
 *   A day's range is the extremes of the readings THIS PAYLOAD states for that
 *   local calendar day — and for today that includes the reading itself, which
 *   can only widen a range the day's own blocks already state.
 *
 * The defect this replaces: idx 0 preferred OWM's `/weather` main.temp_min/max,
 * which are the reading's own instantaneous band ("temperature at the moment"),
 * not a daily aggregate. On the reported payload that printed `19° / 19°` — a
 * 0°-wide range wearing a hi/lo label — on a day whose own blocks run to 34°
 * (the hazard chip on the same card said "Hot day up to 34°C around 17:00").
 *
 * Strategy mirrors src/services/weather-providers.tests.js: load the .mjs with
 * vm.runInContext after stripping ESM syntax, stubbing the names its imports
 * would have provided. Only `_processForecastDays` is exercised, so the
 * provider is a fake that echoes `main.temp`.
 *
 * Run with:  node src/services/WeatherService.tests.js
 */

'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');

// ─── SimpleTester (in-house, matches the project's minimal-deps style) ────

class SimpleTester {
  constructor() { this.passed = 0; this.failed = 0; this.failures = []; }
  group(name, fn) {
    console.log(`\n${name}`);
    const t = new SimpleTester();
    return Promise.resolve(fn(t)).then(() => {
      this.passed += t.passed; this.failed += t.failed;
      this.failures.push(...t.failures);
    });
  }
  assert(cond, msg) {
    if (cond) { this.passed++; }
    else { this.failed++; this.failures.push(msg); console.log(`  ✗ ${msg}`); }
  }
  report() {
    console.log(`\n${this.passed} passed, ${this.failed} failed`);
    if (this.failed > 0) this.failures.forEach(f => console.log(`  - ${f}`));
    return this.failed === 0;
  }
}

// ─── ESM → CJS source transform + sandbox ──────────────────────────────────
//
// vm.runInContext parses as CJS (no import/export keywords). The stripped
// imports become bare references, so every name WeatherService.mjs imported
// is provided by the sandbox — the providers/logistics stubs are only touched
// by the module's globalThis mirror block at load, never by the day model.

function stripEsm(src) {
  return src
    .replace(/^\s*import\s+[^;]+;\s*$/gm, '')
    .replace(/^\s*export\s+/gm, '');
}

const SRC = fs.readFileSync(path.join(__dirname, 'WeatherService.mjs'), 'utf8');

function loadInteractor() {
  const sandbox = {
    console, setTimeout, clearTimeout, setInterval, clearInterval,
    Date, Math, JSON, Intl, Number, String, Object, Array, Map, Set,
    Error, TypeError, RegExp, isFinite, isNaN, parseFloat, parseInt,
    BaseWeatherProvider: function () {},
    OpenWeatherMapProvider: function () {},
    MockWeatherProvider: function () {},
    WeatherNextProvider: function () {},
    LogisticsEvaluator: {},
    MissionWindowService: {},
    WeatherDemoState: {},
  };
  vm.createContext(sandbox);
  vm.runInContext(stripEsm(SRC), sandbox);
  return sandbox.WeatherInteractor;
}

// `formatSlot` is the only provider method the day model calls; the fake echoes
// the reading so a test can read the model's own arithmetic back out.
const FAKE_PROVIDER = { formatSlot: (b) => ({ temp: b.main ? b.main.temp : b.temp }) };

// Timestamps on one local calendar day: midnight + 01:00, so a +3h/+6h/+9h
// block list stays inside the same date at tzOffset 0.
const DAY_START = 1700000000 - (1700000000 % 86400) + 3600;

function payload({ currentTemp, momentary, blocks }) {
  const current = {
    dt: DAY_START,
    name: 'Malagon',
    id: 1,
    sys: { sunrise: DAY_START, sunset: DAY_START },
    main: {
      temp: currentTemp,
      feels_like: currentTemp,
      ...(momentary ? { temp_min: momentary[0], temp_max: momentary[1] } : {}),
    },
  };
  const list = (blocks || []).map((temp, i) => ({
    dt: DAY_START + (i + 1) * 3 * 3600,
    main: { temp, feels_like: temp },
  }));
  return { current, forecast: { list, city: { timezone: 0 } } };
}

function day0(interactor, p) {
  const days = interactor._processForecastDays(p.current, p.forecast, FAKE_PROVIDER, 0, { sunriseRaw: DAY_START, sunsetRaw: DAY_START });
  return days[0] || {};
}

async function runTests() {
  const tester = new SimpleTester();
  const W = loadInteractor();

  // ─── 1. The reported defect ───────────────────────────────────────────────
  await tester.group('today: the momentary pair never becomes the day range', (t) => {
    // Exactly the reported shape: now 19°, /weather saying 19/19, the day's own
    // blocks running 26 → 34 → 18.
    const d = day0(W, payload({ currentTemp: 19, momentary: [19, 19], blocks: [26, 34, 18] }));
    t.assert(d.actualHigh === 34, `today's high is the blocks' 34 (got ${d.actualHigh})`);
    t.assert(d.actualLow === 18, `today's low is the blocks' 18 (got ${d.actualLow})`);
    t.assert(d.actualHigh !== 19 && d.actualLow !== 19,
      'the momentary 19/19 pair is absent from the day range');
  });

  // ─── 2. The union rule ────────────────────────────────────────────────────
  await tester.group('today: the reading joins the union and can only widen it', (t) => {
    // A reading ABOVE every remaining block is part of today's range.
    const hot = day0(W, payload({ currentTemp: 36, momentary: [20, 22], blocks: [28, 30] }));
    t.assert(hot.actualHigh === 36, `a 36° reading raises the high above the 30° blocks (got ${hot.actualHigh})`);
    t.assert(hot.actualLow === 28, `the low stays the blocks' 28 (got ${hot.actualLow})`);

    // ...and a cold one lowers it.
    const cold = day0(W, payload({ currentTemp: 4, momentary: [8, 12], blocks: [10, 14] }));
    t.assert(cold.actualLow === 4, `a 4° reading lowers the low below the 10° blocks (got ${cold.actualLow})`);
    t.assert(cold.actualHigh === 14, `the high stays the blocks' 14 (got ${cold.actualHigh})`);

    // A reading INSIDE the block range must not shrink either side (the old
    // code's failure mode: a late flat read collapsed both ends onto one value).
    const inside = day0(W, payload({ currentTemp: 20, momentary: [20, 20], blocks: [26, 34, 18] }));
    t.assert(inside.actualHigh === 34 && inside.actualLow === 18,
      `an in-range reading neither shrinks nor replaces the pair (got ${inside.actualHigh} / ${inside.actualLow})`);
  });

  // ─── 3. Nothing is invented ───────────────────────────────────────────────
  await tester.group('today with no block for the day: null, not a one-reading range', (t) => {
    const d = day0(W, payload({ currentTemp: 19, momentary: [19, 19], blocks: [] }));
    t.assert(d.actualHigh === null && d.actualLow === null,
      `no block → null/null so surfaces paint '--' (got ${d.actualHigh}/${d.actualLow})`);

    // Same rule without a momentary pair in the payload at all.
    const bare = day0(W, payload({ currentTemp: 19, blocks: [] }));
    t.assert(bare.actualHigh === null && bare.actualLow === null,
      'a payload with no /weather pair behaves identically');
  });

  // ─── 4. Future days are untouched ─────────────────────────────────────────
  await tester.group('future days: blocks only — the reading is not part of them', (t) => {
    // Today's blocks PLUS a next-day block list, with the current reading (a
    // hot 36°) belonging to TODAY only: day 2 must read its own blocks alone.
    const p = payload({ currentTemp: 36, momentary: [36, 36], blocks: [26, 34, 18] });
    const nextStart = DAY_START + 86400;
    p.forecast.list = p.forecast.list.concat([
      { dt: nextStart, main: { temp: 11, feels_like: 11 } },
      { dt: nextStart + 3 * 3600, main: { temp: 15, feels_like: 15 } },
    ]);
    const days = W._processForecastDays(p.current, p.forecast, FAKE_PROVIDER, 0, { sunriseRaw: DAY_START, sunsetRaw: DAY_START });
    t.assert(days[1] && days[1].actualHigh === 15 && days[1].actualLow === 11,
      `day 2 is 15/11 from its own blocks (got ${days[1] && days[1].actualHigh}/${days[1] && days[1].actualLow})`);
    t.assert(days[0] && days[0].actualHigh === 36 && days[0].actualLow === 18,
      `day 1 unions today's reading (36) over today's blocks (got ${days[0] && days[0].actualHigh}/${days[0] && days[0].actualLow})`);
  });

  return tester.report();
}

runTests()
  .then(ok => { process.exit(ok ? 0 : 1); })
  .catch(err => { console.error('Test runner crashed:', err); process.exit(2); });
