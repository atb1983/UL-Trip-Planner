/**
 * triggers-conditions.tests.js — the ✨ Triggers entries render as PILLS in the
 * Details section's condition strip (#td-detail-conditions).
 * ==========================================================================
 *
 * User request: "show them as pills, and add them to the id='td-detail-conditions'".
 *
 * The strip is the ONE place that answers "what is driving this trip?" while the
 * trip is still being edited, so it must state every row `tdBuildTripTriggers`
 * returns — including the hazard counts, which that builder only counts
 * from a risk list it is HANDED. The strip used to call the builder with
 * `(state, null, null)`, so the "N high · M med hazards" row the pop shows was
 * silently missing from the strip. What this file pins:
 *
 *   • the triggers render as `.td-fc-pill--trigger` pills (the canonical pill
 *     component, not a second row-style list),
 *   • every row the builder produces reaches the strip — the two surfaces are
 *     one list, and the hazard row is present,
 *   • labels are escaped (a custom activity name is user text, never markup),
 *     in the visible label AND in the pill's title,
 *   • the condition pills still render through `GearKit.triggerBadgesHtml`, and
 *     a missing GearKit does not drop the trigger pills,
 *   • an empty strip collapses (empty container) instead of rendering a box.
 *
 * The real modules are loaded (i18n.mjs → renderers.mjs → triggers.mjs, the same
 * order index-shell.html uses), so this measures the shipped renderer and the
 * shipped escaper rather than copies of their rules.
 *
 * Run: node js/views/trip-designer/triggers-conditions.tests.js
 */

'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const DESIGNER_DIR = __dirname;

let passed = 0;
let failed = 0;
function assert(cond, label) {
  if (cond) { passed++; return; }
  failed++;
  console.log('  \u2717 ' + label);
}

function stripImports(src) {
  return src
    .replace(/^\s*import\s+[^;]+;\s*$/gm, '')
    .replace(/^\s*export\s+default\s+/gm, '')
    .replace(/^\s*export\s+/gm, '');
}

/** A started trip: the builder reports nothing until the trip exists. */
function startedTrip() {
  return {
    activity: 'run',
    intensity: 'high',
    origin: 'Balloch, Scotland',
    destination: 'Conic Hill',
    durationDays: 1,
    durationHours: 5,
  };
}

function fakeStrip() {
  return {
    _html: '',
    get innerHTML() { return this._html; },
    set innerHTML(v) { this._html = String(v); },
    closest: function () { return null; },
    querySelector: function () { return null; },
  };
}

function buildSandbox(opts) {
  opts = opts || {};
  const calls = { badgesHtml: [] };
  const win = {
    localStorage: { getItem: function () { return null; }, setItem: function () {} },
    i18nDict: {},
    GearKit: opts.gearKit
      ? {
        triggerBadgesHtml: function (badges, cls) {
          calls.badgesHtml.push({ badges: badges, cls: cls });
          return '<div class="td-fc-pill" data-test-condition-pill="1">Cold</div>';
        },
      }
      : null,
  };
  win.window = win;
  const canvas = { id: 'shell-canvas' };
  const sandbox = {
    console: console,
    window: win,
    globalThis: null,
    document: { getElementById: function (id) { return id === 'shell-canvas' ? canvas : null; } },
    Date: Date, Math: Math, JSON: JSON, isNaN: isNaN, isFinite: isFinite,
    parseInt: parseInt, parseFloat: parseFloat,
    String: String, Number: Number, Object: Object, Array: Array, Boolean: Boolean,
    RegExp: RegExp, setTimeout: setTimeout, clearTimeout: clearTimeout,
  };
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);

  for (const file of ['i18n.mjs', 'renderers.mjs', 'triggers.mjs']) {
    vm.runInContext(stripImports(fs.readFileSync(path.join(DESIGNER_DIR, file), 'utf8')), sandbox);
  }
  if (opts.risks) sandbox.tdEnvDeriveRisks = function () { return opts.risks; };
  if (opts.activityLabel) sandbox.tdActivityChipLabel = function () { return opts.activityLabel; };
  return { sandbox: sandbox, win: win, calls: calls };
}

function refresh(sb, state) {
  const strip = fakeStrip();
  const root = { querySelector: function (sel) { return sel === '#td-detail-conditions' ? strip : null; } };
  sb.tdRefreshDetailConditions(root, state);
  return strip.innerHTML;
}

const MODULES_LOADED = (function () {
  try {
    const sb = buildSandbox({}).sandbox;
    return typeof sb.tdRefreshDetailConditions === 'function'
      && typeof sb.tdBuildTripTriggers === 'function'
      && typeof sb.tdEscapeHtml === 'function';
  } catch (e) {
    console.log('  \u2717 modules failed to load: ' + (e && e.message));
    return false;
  }
})();
assert(MODULES_LOADED, 'triggers.mjs, renderers.mjs and i18n.mjs load (precondition)');

// ─── 1. The triggers render as PILLS inside #td-detail-conditions ──────────
{
  const risks = [{ severity: 'high' }, { severity: 'med' }, { severity: 'med' }];
  const sb = buildSandbox({ risks: risks }).sandbox;
  const state = startedTrip();
  const html = refresh(sb, state);

  const expected = sb.tdBuildTripTriggers(state, risks, null);
  assert(expected.length > 0, 'precondition: the builder produces trigger rows');
  const pillCount = (html.match(/class="td-fc-pill td-fc-pill--trigger"/g) || []).length;
  assert(pillCount === expected.length,
    'one pill per trigger row (' + pillCount + ' pills / ' + expected.length + ' rows)');

  let missing = null;
  for (const row of expected) {
    if (html.indexOf(sb.tdEscapeHtml(row.label)) === -1) missing = row.label;
  }
  assert(missing === null, 'every row the builder produces reaches the strip (missing: ' + missing + ')');

  // The hazard row is the parity fix: the strip now derives the same risk list
  // the pop's open derives instead of passing null.
  const hazards = expected.filter(function (r) { return /hazards/.test(r.label); });
  assert(hazards.length === 1 && html.indexOf(sb.tdEscapeHtml(hazards[0].label)) !== -1,
    'the hazard row is present (the strip derives its own risk list)');

  assert(html.indexOf('td-trigger-detail-item') === -1 && html.indexOf('role="listitem"') === -1,
    'no leftover row-style trigger list in the strip');
  assert(html.indexOf('td-detail-triggers') === -1,
    'no second (trigger-only) strip wrapper — one band of pills');

  // The condition pills share the band (no GearKit here → the local pill set).
  assert(html.indexOf('class="td-fc-pill"') !== -1,
    'the condition pills render in the same band');
}

// ─── 2. Labels are TEXT, never markup ──────────────────────────────────────
{
  const nasty = '<img src=x onerror="alert(1)"> & \'quoted\'';
  const sb = buildSandbox({ activityLabel: nasty }).sandbox;
  const state = startedTrip();
  const html = refresh(sb, state);
  // The row label is the FORMATTED one (the builder wraps the activity name),
  // so the title is compared against that exact string, escaped.
  const row = sb.tdBuildTripTriggers(state, null, null)[0];

  assert(html.indexOf('<img') === -1, 'an activity label cannot inject an element');
  assert(html.indexOf('onerror="alert(1)"') === -1, 'no raw event-handler attribute survives');
  assert(html.indexOf(sb.tdEscapeHtml(row.label)) !== -1, 'the label renders escaped');
  assert(html.indexOf('title="' + sb.tdEscapeHtml(row.label) + '"') !== -1,
    'the title attribute carries the SAME escaped label (a quote cannot truncate the tag)');
}

// ─── 2b. The top intensity tier prints its LABEL, not the enum ─────────────
// User request: the pill read "veryHigh intensity". The intensity map was
// missing the ladder's top tier (`veryHigh`, a run), so the row fell through to
// the raw enum. It now reads through the same dictionary labels the activity
// chips use ("Very High" / "Muy Alta").
{
  const sb = buildSandbox({}).sandbox;
  const st = startedTrip();
  st.intensity = 'veryHigh';
  const html = refresh(sb, st);
  assert(/Very High intensity/.test(html),
    'the top intensity tier prints "Very High intensity" (got ' + html.slice(0, 400) + ')');
  assert(html.indexOf('veryHigh') === -1,
    'and the raw enum never reaches the pill');
}

// ─── 3. GearKit renders the conditions; it never drops the triggers ────────
{
  const sb = buildSandbox({ gearKit: true, risks: [{ severity: 'med' }] });
  const html = refresh(sb.sandbox, startedTrip());

  assert(html.indexOf('data-test-condition-pill="1"') !== -1,
    'the condition pills render through GearKit.triggerBadgesHtml');
  assert(sb.calls.badgesHtml.length === 1 && sb.calls.badgesHtml[0].cls === 'td-fc',
    "GearKit is asked to render with this surface's own pill prefix ('td-fc')");
  assert(Array.isArray(sb.calls.badgesHtml[0].badges),
    'and it is handed the pill set (never undefined)');
  assert(html.indexOf('class="td-fc-pill td-fc-pill--trigger"') !== -1,
    'the trigger pills still render when GearKit is loaded (GearKit owns the conditions, not the triggers)');
}

// ─── 4. An unstarted trip states no triggers; nothing to state → empty ─────
{
  const sb = buildSandbox({}).sandbox;
  const html = refresh(sb, {});
  assert(html.indexOf('td-fc-pill--trigger') === -1,
    'a trip that does not exist yet states NO trigger pills');

  // The strip's own empty handling, with the pill set controlled: no triggers
  // and no condition pills → an EMPTY container, which is what makes the
  // `#td-detail-conditions` box collapse through `.td-fc-strip:empty`.
  sb.tdComputeDetailConditionPills = function () { return []; };
  assert(refresh(sb, {}) === '', 'nothing to state → the container is emptied (no empty box)');
}

// ─── 4b. The strip's TITLE lives and dies with the strip ───────────────────
// User request: "add a title label saying 'Important info about the trip' or
// something similar". The label sits in the block that also holds the strip, so
// the ONE writer of the strip's contents decides whether the band has anything
// to name — a title left over an empty strip would name nothing.
{
  const sb = buildSandbox({ risks: [{ severity: 'med' }] }).sandbox;
  const block = {
    hidden: true,
    classList: { contains: function (c) { return c === 'td-detail-cond-block'; } },
  };
  const strip = fakeStrip();
  strip.parentNode = block;
  const root = { querySelector: function (sel) { return sel === '#td-detail-conditions' ? strip : null; } };
  sb.tdRefreshDetailConditions(root, startedTrip());
  assert(strip.innerHTML !== '' && block.hidden === false,
    'a strip with rows shows the title block');

  sb.tdBuildTripTriggers = function () { return []; };
  sb.tdComputeDetailConditionPills = function () { return []; };
  sb.tdRefreshDetailConditions(root, {});
  assert(strip.innerHTML === '' && block.hidden === true,
    'nothing to state → the title hides with the strip');
}

// ─── 5. The Quick Trip range prints ≤, never its escaped entity ────────────
// User report: the Quick Trip pill read "&le; 6 h". The pill set is handed to
// a renderer that inserts it as MARKUP, so a value written as the entity
// "&le; 6 h" is escaped by its owner into "&amp;le;" and the DOM prints the five
// literal characters. The value must therefore be the ≤ character itself.
{
  const sb = buildSandbox({}).sandbox;
  const html = refresh(sb, startedTrip());

  assert(html.indexOf('>Quick Trip<') !== -1,
    'precondition: a 5h trip states the Quick Trip condition pill');
  assert(html.indexOf('>\u2264 6 h</span>') !== -1,
    'the Quick Trip range renders the ≤ character, not an entity');
  assert(html.indexOf('&le;') === -1 && html.indexOf('&amp;le;') === -1,
    'no "&le;" entity reaches the markup (it printed as the literal text)');

  const src = fs.readFileSync(path.join(DESIGNER_DIR, 'triggers.mjs'), 'utf8');
  assert(src.indexOf("esc('&le; 6 h')") === -1,
    'and the pill owner no longer ships the double-escaping entity');
}

// ─── 5b. The forecast pills are a WEATHER surface ─────────────────────────
// User report 2026-11: with the forecast plugin switched off the strip still
// stated Min Temp / Max Temp / Rainy, describing a forecast the app was no
// longer fetching. The plan-shape pills (Quick Trip, Not overnight) are not
// weather and stay.
{
  const sb = buildSandbox({}).sandbox;
  sb.window.localStorage.getItem = function (k) {
    return k === 'plugin_weather' ? 'false' : null;
  };
  const state = Object.assign(startedTrip(), { startDate: '2026-08-10T09:00', durationDays: 1 });
  sb.tdEnvScopeAggregate = function () {
    return {
      wxRaw: { current: { temp: 4, tempMax: 16, wind: 30, uv: 9 } },
      dayIdx: 0, isNow: true,
      scopeAgg: { lo: 4, hi: 16, windHi: 30, rainHi: 22, uvMax: 9 },
      subDayAgg: null,
    };
  };
  const html = refresh(sb, state);

  assert(html.indexOf('>Min Temp<') === -1 && html.indexOf('>Max Temp<') === -1,
    'weather off: no Min/Max forecast pills (got ' + html.slice(0, 300) + ')');
  assert(html.indexOf('>Rainy<') === -1 && html.indexOf('>Windy<') === -1 && html.indexOf('>UV<') === -1,
    'weather off: no Rainy/Windy/UV forecast pills either');
  assert(html.indexOf('>Quick Trip<') !== -1 || html.indexOf('>Not overnight<') !== -1,
    'weather off: the plan-shape pills (Quick Trip / Not overnight) still render');

  // Control: the same state with the plugin on keeps the forecast pills.
  const onSb = buildSandbox({}).sandbox;
  const onStrip = fakeStrip();
  const onRoot = { querySelector: function (sel) { return sel === '#td-detail-conditions' ? onStrip : null; } };
  onSb.tdRefreshDetailConditions(onRoot, Object.assign({}, state), {
    wx: { days: [] },
    wxAll: { temp: 4, tempMax: 16, wind: 30, rain: 40, uvi: 9, condition: 'Clouds' },
  });
  assert(onStrip.innerHTML.indexOf('>Rainy<') !== -1,
    'weather on: the forecast pills still render (got ' + onStrip.innerHTML.slice(0, 300) + ')');
}

// ─── 6. Min/Max follow the Conditions card's SCOPE, not one live reading ───
//
// User report 2026-10-18: the banner said "12–19°C" while this strip's pills
// said Min 19 / Max 20 — the pills read `getWeatherData().current` (one live
// observation that does not depend on the trip's day) instead of the SCOPE the
// card states, so they also never moved when the day chip or the start date
// changed. They now resolve through tdEnvScopeAggregate, the same seam the card
// uses, from the same payload (window.__tdLastWeatherData).
{
  const sb = buildSandbox({}).sandbox;
  const state = Object.assign(startedTrip(), { startDate: '2026-08-10T09:00', durationDays: 1 });
  let scopeCalls = 0;
  let scopeOut = {
    wxRaw: null, dayIdx: -1, isNow: false,
    scopeAgg: { lo: 12, hi: 19, windHi: 9, rainHi: 5 },
    subDayAgg: null,
  };
  let scopeOpts = null;
  sb.tdEnvScopeAggregate = function (s, payload, wxAll, opts) {
    scopeCalls++;
    scopeOpts = opts || null;
    return scopeOut;
  };
  // The live service disagrees on purpose: its current reading is what the
  // pills used to print (19/20). The payload the card rendered from wins.
  sb.window.__tdWeatherService = {
    getWeatherData: function () {
      return { current: { temp: 19, tempMin: 19, tempMax: 20, wind: 3, rain: 0, uvi: 1 } };
    },
  };
  sb.window.__tdLastWeatherData = {
    current: { temp: 19, tempMin: 19, tempMax: 20, wind: 3, rain: 0, uvi: 1 },
    days: [{ start: { temp: 12 }, peak: { temp: 19 }, cold: { temp: 14 } }],
  };
  let html = refresh(sb, state);
  assert(scopeCalls === 1,
    'the pill set resolves its scope through tdEnvScopeAggregate (got ' + scopeCalls + ' calls)');
  assert(!!(scopeOpts && scopeOpts.tripScope),
    'and always asks for the WHOLE TRIP scope, never the card\'s selected day / NOW');
  assert(html.indexOf('>Min Temp</span><span class="td-fc-v"') !== -1
      && html.indexOf('>12°C<') !== -1,
    'Min Temp states the SCOPE low (12°C), not the live current reading (19°C)');
  assert(html.indexOf('>19°C<') !== -1, 'Max Temp states the SCOPE high (19°C)');
  assert(html.indexOf('>20°C<') === -1,
    'the live current reading (20°C) never reaches a scope pill');

  // A different scope (the user taps D2, or moves the start date) is a
  // different answer — the pills are derived per render, never frozen.
  scopeOut = {
    wxRaw: null, dayIdx: 1, isNow: false,
    scopeAgg: { lo: 4, hi: 11, windHi: 34, rainHi: 70 },
    subDayAgg: null,
  };
  html = refresh(sb, state);
  assert(html.indexOf('>4°C<') !== -1 && html.indexOf('>11°C<') !== -1,
    'a NEW scope re-derives Min/Max (4°C / 11°C), so a day or start-date change moves them');
  assert(html.indexOf('>34 km/h<') !== -1,
    'Windy states the scope peak wind (34 km/h), not the live reading');
  assert(html.indexOf('>70%<') !== -1, 'Rainy states the scope peak probability (70%)');

  // A source that states a range keeps stating it even when nothing else does:
  // the pills are derived per render from the scope, never frozen to a reading.
  scopeOut = { wxRaw: null, dayIdx: -1, isNow: true, scopeAgg: null, subDayAgg: null };
  html = refresh(sb, state);
  assert(html.indexOf('>Min Temp</span><span class="td-fc-v"') !== -1,
    'with no scope aggregate the strip still states a Min/Max pill from its payload');
}

// ─── 6b2. The pills describe the WHOLE TRIP, never the card's NOW tap ──────
//
// User request 2026-10-18: "the min and max temp (and the rest of the pills)
// should be related to the whole trip, not just NOW". The card's day / NOW
// chips are the CARD's scope; the strip is a statement about the plan, so it
// asks the resolver for the trip scope and a NOW tap or a selected day cannot
// narrow it.
{
  const sb = buildSandbox({}).sandbox;
  vm.runInContext(stripImports(fs.readFileSync(path.join(DESIGNER_DIR, '..', '..', '..', 'src', 'services', 'WeatherHazards.mjs'), 'utf8')), sb);
  vm.runInContext(stripImports(fs.readFileSync(path.join(DESIGNER_DIR, 'environment.mjs'), 'utf8')), sb);
  sb.window.WeatherHazards = sb.window.WeatherHazards || {
    filterHourlySlotsInWindow: function (hourly, win) {
      return hourly.filter(function (h) { return h.dt * 1000 >= win.startMs && h.dt * 1000 < win.endMs; });
    },
    aggregateSubDayWeather: sb.aggregateSubDayWeather,
  };
  // The trip spans two calendar days: today 09:00 → tomorrow 18:00.
  const base = new Date();
  base.setHours(0, 0, 0, 0);
  const at = function (dayOffset, h) { return Math.floor((base.getTime() + dayOffset * 86400000 + h * 3600000) / 1000); };
  const startISO = new Date(base.getTime() + 9 * 3600000).toISOString().slice(0, 16);
  const state = Object.assign(startedTrip(), { startDate: startISO, durationDays: 2 });
  sb.tdEnvCalendarDayCount = function () { return 2; };
  sb.tdTripEndDate = function () { return new Date(base.getTime() + 86400000 + 18 * 3600000); };
  sb.tdEnvPreviewDayIndex = function () { return 0; };   // the card is on D1
  sb.globalThis._tdEnvPreviewNow = false;
  // D1 is mild, D2 is the cold one; the live reading is a warm afternoon.
  sb.window.__tdLastWeatherData = {
    current: { temp: 25, tempMin: 25, tempMax: 25, wind: 2, rain: 0, uvi: 1, feel: 25 },
    days: [
      { dt: at(0, 9), actualLow: 10, actualHigh: 18,
        start: { temp: 12, feel: 12, wind: 4, rain: 0, uvi: 2 },
        peak: { temp: 18, feel: 18, wind: 6, rain: 0, uvi: 4 },
        cold: { temp: 10, feel: 9, wind: 3, rain: 0, uvi: 0 } },
      { dt: at(1, 9), actualLow: 4, actualHigh: 12,
        start: { temp: 5, feel: 2, wind: 30, rain: 60, uvi: 3 },
        peak: { temp: 12, feel: 10, wind: 34, rain: 70, uvi: 7 },
        cold: { temp: 4, feel: -1, wind: 12, rain: 20, uvi: 0 } },
    ],
  };
  sb.window.__tdWeatherService = null;

  let html = refresh(sb, state);
  assert(sb.tdEnvScopeAggregate(state, sb.window.__tdLastWeatherData, { temp: 25 })
      .dayIdx === 0,
    'precondition: the CARD is on D1 (a narrower scope than the trip)');
  assert(html.indexOf('>4°C<') !== -1 && html.indexOf('>18°C<') !== -1,
    'the pills state the TRIP\'s band (4–18°C), not the selected D1 band (10–18°C)');
  assert(html.indexOf('>10°C<') === -1,
    'the selected day\'s low (10°C) never stands in for the trip\'s coldest');
  assert(html.indexOf('>25°C<') === -1, 'the live current reading (25°C) never reaches a pill');
  assert(html.indexOf('>34 km/h<') !== -1, 'Windy states the trip\'s peak wind (34 km/h)');
  assert(html.indexOf('>70%<') !== -1, 'Rainy states the trip\'s peak probability (70%)');
  assert(html.indexOf('>UVI 7<') !== -1, 'UV states the trip\'s worst index (7), not the current 1');
  assert(html.indexOf('>Cold<') !== -1, 'Cold states the trip\'s coldest feels-like (-1°C)');

  // A NOW tap is the card's own scope: the strip keeps stating the trip.
  sb.globalThis._tdEnvPreviewNow = true;
  html = refresh(sb, state);
  assert(html.indexOf('>4°C<') !== -1 && html.indexOf('>18°C<') !== -1,
    'with the card on NOW the strip still states the trip band (4–18°C)');
  assert(html.indexOf('>25°C<') === -1, 'and never the NOW reading it is showing');
}

// ─── 6b3. A short window that CROSSES MIDNIGHT is still the window ─────────
//
// User report 2026-10-18: a 22:12 → 00:36 trip (2h24m) showed the WHOLE DAY's
// conditions. The window-hours scope was gated on the trip staying inside one
// calendar day, so a midnight-crossing plan fell through to the two-day band.
// Both the card and this strip read the same resolver, so the strip must state
// the hours too.
{
  const sb = buildSandbox({}).sandbox;
  vm.runInContext(stripImports(fs.readFileSync(path.join(DESIGNER_DIR, '..', '..', '..', 'src', 'services', 'WeatherHazards.mjs'), 'utf8')), sb);
  vm.runInContext(stripImports(fs.readFileSync(path.join(DESIGNER_DIR, 'environment.mjs'), 'utf8')), sb);
  sb.window.WeatherHazards = sb.window.WeatherHazards || {
    filterHourlySlotsInWindow: function (hourly, win) {
      return hourly.filter(function (h) { return h.dt * 1000 >= win.startMs && h.dt * 1000 < win.endMs; });
    },
    aggregateSubDayWeather: sb.aggregateSubDayWeather,
  };
  const base = new Date();
  base.setHours(0, 0, 0, 0);
  const at = function (ms) { return Math.floor(ms / 1000); };
  const start = new Date(base.getTime() + 22 * 3600000 + 12 * 60000);
  const nextMidnight = new Date(base.getTime() + 86400000);
  // LOCAL "YYYY-MM-DDTHH:MM" (the designer's own convention) — an ISO/UTC
  // string would shift the window by the zone offset and test the wrong hours.
  const pad2 = function (n) { return String(n).padStart(2, '0'); };
  const localISO = function (d) {
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate())
      + 'T' + pad2(d.getHours()) + ':' + pad2(d.getMinutes());
  };
  const state = Object.assign(startedTrip(), {
    startDate: localISO(start),
    durationDays: 0.1, // 2.4h → 00:36, the user's own range
  });
  sb.tdEnvPreviewDayIndex = function () { return -1; };
  sb.globalThis._tdEnvPreviewNow = false;
  // The window's end comes from the app's ONE resolver (when.mjs); state the
  // same 2.4h span here.
  sb.tdTripEndDate = function (s) { return new Date(Date.parse(s.startDate) + (s.durationDays * 86400000)); };
  sb.window.__tdLastWeatherData = {
    // Both days are 12–20 all day — the band the bug quoted.
    current: { temp: 20, tempMin: 20, tempMax: 20, wind: 5, rain: 100, uvi: 1, feel: 20 },
    days: [
      { dt: at(start.getTime()), actualLow: 12, actualHigh: 20,
        hourly: [
          { dt: at(start.getTime() - 3600000), slot: { temp: 9, feel: 9, wind: 4, rain: 0, uvi: 0 } },
          // In-window peak wind is 18; the 20 km/h slot sits at 06:00, OUTSIDE
          // the window, so a day-band read would print 20.
          { dt: at(start.getTime()), slot: { temp: 15, feel: 15, wind: 18, rain: 20, uvi: 1 } },
        ] },
      { dt: at(nextMidnight.getTime()), actualLow: 12, actualHigh: 20,
        hourly: [
          { dt: at(nextMidnight.getTime()), slot: { temp: 16, feel: 16, wind: 14, rain: 60, uvi: 1 } },
          { dt: at(nextMidnight.getTime() + 6 * 3600000), slot: { temp: 7, feel: 7, wind: 20, rain: 90, uvi: 0 } },
        ] },
    ],
  };
  sb.window.__tdWeatherService = null;

  const html = refresh(sb, state);
  assert(html.indexOf('>Min Temp</span><span class="td-fc-v"') !== -1
      && html.indexOf('>15°C<') !== -1,
    'Min Temp states the window\'s own low (15°C), not the days\' 12°C band');
  assert(html.indexOf('>16°C<') !== -1 && html.indexOf('>20°C<') === -1,
    'Max Temp states the window\'s own high (16°C), never the day band\'s 20°C');
  assert(html.indexOf('>18 km/h<') !== -1 && html.indexOf('>60%<') !== -1,
    'Windy and Rainy are the window\'s own slots (18 km/h, 60%)');
  assert(html.indexOf('>20 km/h<') === -1 && html.indexOf('>90%<') === -1,
    'the out-of-window neighbours (20 km/h at 06:00, 90% at 06:00) never reach a pill');
}

// ─── 6c. The strip states the CARD's own weather ───────────────────────────
//
// The card pipeline hands its resolved weather to the strip ({ wx, wxAll }).
// With no __tdLastWeatherData and no weather service at all, the pills must
// still state exactly what the banner says — this is the case that produced a
// strip with NO Min/Max/Windy/Rainy under a card that showed conditions (user
// report 2026-10-18).
{
  const sb = buildSandbox({}).sandbox;
  const state = Object.assign(startedTrip(), { startDate: '2026-08-10T09:00', durationDays: 1 });
  sb.tdEnvScopeAggregate = function () {
    return { wxRaw: null, dayIdx: -1, isNow: true, scopeAgg: null, subDayAgg: null };
  };
  sb.window.__tdLastWeatherData = null;
  sb.window.__tdWeatherService = null;
  const weather = {
    wx: { days: [] },
    wxAll: { temp: 19, feel: 17, wind: 22, rain: 40, uvi: 6, condition: 'Clouds' },
  };
  const strip = fakeStrip();
  const root = { querySelector: function (sel) { return sel === '#td-detail-conditions' ? strip : null; } };
  sb.tdRefreshDetailConditions(root, state, weather);
  const html = strip.innerHTML;
  assert(html.indexOf('>19°C<') !== -1,
    'the strip states the card\'s temperature even with no global/service payload');
  assert(html.indexOf('>22 km/h<') !== -1, 'Windy comes from the card\'s reading');
  assert(html.indexOf('>40%<') !== -1, 'Rainy comes from the card\'s reading');
  assert(html.indexOf('>UVI 6<') !== -1, 'UV comes from the card\'s reading');
  assert(html.indexOf('>Cold<') === -1,
    'a 17° feels-like reading does not fabricate a Cold pill (the ladders are the card\'s)');
}

// ─── 6a. An unusable payload must not blank the weather pills ──────────────
//
// User report 2026-10-18 (right after the range was fixed): Min Temp, Max Temp
// and Rainy disappeared from the strip. `__tdLastWeatherData` can be a pending
// or other-place payload (`current: null`, no days), and preferring it
// unconditionally dropped every weather pill while the triggers stayed. It only
// wins when it can actually describe a trip.
{
  const sb = buildSandbox({}).sandbox;
  const state = Object.assign(startedTrip(), { startDate: '2026-08-10T09:00', durationDays: 1 });
  sb.tdEnvScopeAggregate = function () {
    return { wxRaw: null, dayIdx: -1, isNow: true, scopeAgg: null, subDayAgg: null };
  };
  sb.window.__tdLastWeatherData = { current: null, days: [] };
  sb.window.__tdWeatherService = {
    getWeatherData: function () {
      return { current: { temp: 14, tempMin: 11, tempMax: 18, wind: 22, rain: 40, uvi: 2 } };
    },
  };
  const html = refresh(sb, state);
  assert(html.indexOf('>Min Temp</span><span class="td-fc-v"') !== -1
      && html.indexOf('>11°C<') !== -1,
    'an empty/pending __tdLastWeatherData falls through to the weather service (Min Temp renders)');
  assert(html.indexOf('>18°C<') !== -1, 'Max Temp renders from the fallback payload');
  assert(html.indexOf('>22 km/h<') !== -1, 'Windy renders from the fallback payload');
  assert(html.indexOf('>40%<') !== -1, 'Rainy renders from the fallback payload');
}

// ─── 6b. The REAL scope resolver drives the pills end to end ───────────────
//
// The group above stubs the seam to pin the contract; this one loads the shipped
// environment.mjs (tdEnvScopeAggregate + the day/window aggregates) and the real
// WeatherHazards service, then feeds a day-trip payload whose window runs
// 12–19°C while the live "current" reading is 19°C. The pills must state 12/19 —
// the banner's own range — not the current reading.
{
  const sb = buildSandbox({}).sandbox;
  vm.runInContext(stripImports(fs.readFileSync(path.join(DESIGNER_DIR, '..', '..', '..', 'src', 'services', 'WeatherHazards.mjs'), 'utf8')), sb);
  vm.runInContext(stripImports(fs.readFileSync(path.join(DESIGNER_DIR, 'environment.mjs'), 'utf8')), sb);
  assert(typeof sb.tdEnvScopeAggregate === 'function',
    'environment.mjs publishes tdEnvScopeAggregate (precondition)');
  sb.window.WeatherHazards = sb.WeatherHazards || {
    filterHourlySlotsInWindow: function (hourly, win, key) {
      return hourly.filter(function (h) { return h.dt * 1000 >= win.startMs && h.dt * 1000 < win.endMs; });
    },
    aggregateSubDayWeather: sb.aggregateSubDayWeather,
  };
  sb.tdEnvPreviewDayIndex = function () { return -1; };
  sb.tdEnvPreviewIsNow = function () { return false; };
  sb.tdEnvCalendarDayCount = function () { return 1; };

  const base = new Date();
  base.setHours(0, 0, 0, 0);
  const start = new Date(base.getTime() + 9 * 3600000);
  const end = new Date(base.getTime() + 18 * 3600000 + 47 * 60000);
  sb.tdTripEndDate = function () { return end; };
  const at = function (h) { return Math.floor((base.getTime() + h * 3600000) / 1000); };
  const hourly = [
    { dt: at(9), temp: 12, wind: 8, rain: 5, uvi: 1 },
    { dt: at(12), temp: 15, wind: 12, rain: 5, uvi: 3 },
    { dt: at(15), temp: 19, wind: 20, rain: 5, uvi: 2 },
    { dt: at(18), temp: 16, wind: 9, rain: 5, uvi: 1 },
  ];
  sb.window.__tdLastWeatherData = {
    current: { temp: 19, tempMin: 19, tempMax: 20, wind: 3, rain: 0, uvi: 1 },
    days: [{ dt: Math.floor(base.getTime() / 1000), hourly: hourly }],
  };
  const state = Object.assign(startedTrip(), {
    startDate: start.toISOString().slice(0, 16),
    durationDays: 1,
    startTime: '09:00',
  });
  const html = refresh(sb, state);
  const scope = sb.tdEnvScopeAggregate(state, sb.window.__tdLastWeatherData, { temp: 19 });
  assert(scope && scope.subDayAgg && Math.round(scope.subDayAgg.tempMin) === 12
      && Math.round(scope.subDayAgg.tempMax) === 19,
    'the shipped resolver reads the day window as 12–19 (got '
      + JSON.stringify(scope && scope.subDayAgg && { lo: scope.subDayAgg.tempMin, hi: scope.subDayAgg.tempMax }) + ')');
  assert(html.indexOf('>12°C<') !== -1, 'the pills state the BANNER range low (12°C)');
  assert(html.indexOf('>19°C<') !== -1, 'and its high (19°C), not the current reading');
  assert(html.indexOf('>20°C<') === -1, 'the live current high (20°C) is never a scope pill');
}

// ─── 6d. The DESIGNER's own payload is FLAT — and must still paint pills ───
//
// `window.__tdLastWeatherData` is written by tdMapWeatherToPreviewShape():
// temp / wind / rain / uvi sit at the TOP LEVEL and `days` is null when the
// provider stated no day rows. The strip used to accept only `{ current, days }`,
// so every payload the designer itself publishes was rejected — Min Temp, Max
// Temp, Windy and Rainy all vanished while the gear pack beside it stated
// 16° / 20° / 17 km/h / 100% (user report 2026-10-18).
{
  const sb = buildSandbox({}).sandbox;
  const state = Object.assign(startedTrip(), { startDate: '2026-08-10T09:00', durationDays: 1 });
  sb.tdEnvScopeAggregate = function () {
    return { wxRaw: null, dayIdx: -1, isNow: true, scopeAgg: null, subDayAgg: null };
  };
  sb.window.__tdLastWeatherData = {
    temp: 20, tempMin: 16, tempMax: 20, wind: 17, rain: 100, days: null,
  };
  const html = refresh(sb, state);
  assert(html.indexOf('>Min Temp</span><span class="td-fc-v" style="color:#fcd34d;">16°C<') !== -1,
    'a FLAT __tdLastWeatherData states Min Temp from its tempMin (16\u00b0C)');
  assert(html.indexOf('>Max Temp</span>') !== -1 && html.indexOf('>20°C<') !== -1,
    'and Max Temp from its tempMax (20\u00b0C)');
  assert(html.indexOf('>Windy</span>') !== -1 && html.indexOf('>17 km/h<') !== -1,
    'and Windy from its wind (17 km/h)');
  assert(html.indexOf('>Rainy</span>') !== -1 && html.indexOf('>100%<') !== -1,
    'and Rainy from its rain (100%)');

  // A flat payload that states only a temperature is still a reading: the
  // single value answers both ends rather than dropping the pills.
  sb.window.__tdLastWeatherData = { temp: 21, days: null };
  const onlyTemp = refresh(sb, state);
  assert(onlyTemp.indexOf('>Min Temp</span>') !== -1 && onlyTemp.indexOf('>21°C<') !== -1,
    'a flat payload with only `temp` still states the temperature pills');
}

// ─── 6e. No place payload at all → the trip's own ENVELOPE answers ─────────
//
// The envelope is the route-wide reading the gear pack and the Trip Score are
// built from. With no card payload and no service answer the strip used to be
// the only surface on screen with no weather, under a pack card that stated the
// band (user report 2026-10-18). It is a FALLBACK: a payload that exists always
// wins, or the strip would contradict the card above it.
{
  const sb = buildSandbox({}).sandbox;
  const state = Object.assign(startedTrip(), { startDate: '2026-08-10T09:00', durationDays: 1 });
  sb.tdEnvScopeAggregate = function () {
    return { wxRaw: null, dayIdx: -1, isNow: true, scopeAgg: null, subDayAgg: null };
  };
  sb.window.__tdLastWeatherData = null;
  sb.window.__tdWeatherService = null;
  sb.window.__tdTripEnvelope = {
    lo: 4, hi: 31, wind: 44, rainHi: 80,
    // Far days stay in the whole-trip range but are deliberately NOT what a
    // pack is built for — the ACTIONABLE tier is the band to state.
    actionable: { lo: 16, hi: 20, wind: 17, rain: 100 },
  };
  let html = refresh(sb, state);
  assert(html.indexOf('>Min Temp</span>') !== -1 && html.indexOf('>16°C<') !== -1,
    'the envelope ACTIONABLE low (16\u00b0C) becomes Min Temp, not the whole-trip low (4\u00b0C)');
  assert(html.indexOf('>20°C<') !== -1, 'and its high (20\u00b0C) becomes Max Temp');
  assert(html.indexOf('>17 km/h<') !== -1, 'Windy states the actionable peak wind');
  assert(html.indexOf('>100%<') !== -1, 'Rainy states the actionable peak probability');

  // Precedence: a place payload on screen wins — the envelope covers the whole
  // route while the card states one place, and the strip must not contradict it.
  sb.window.__tdLastWeatherData = { temp: 6, tempMin: 2, tempMax: 6, wind: 3, rain: 0, days: null };
  html = refresh(sb, state);
  assert(html.indexOf('>2°C<') !== -1 && html.indexOf('>6°C<') !== -1,
    'a place payload wins over the envelope (Min 2\u00b0C / Max 6\u00b0C)');
  assert(html.indexOf('>16°C<') === -1 && html.indexOf('>100%<') === -1,
    'and the envelope never leaks a pill beside it');
}

// ─── 6f. Source: the strip repaints when a weather source lands ────────────
//
// The envelope and the forecast resolve AFTER the first paint, and the render
// pipeline only re-runs this function when the Conditions card repaints. The
// strip subscribes to the same announcements every other weather reader uses,
// and resolves the element at EVENT time (a re-mount replaces it).
{
  const src = fs.readFileSync(path.join(DESIGNER_DIR, 'triggers.mjs'), 'utf8');
  assert(/window\.addEventListener\(events\[i\], handler\)/.test(src)
      && /'td:weather-updated'/.test(src)
      && /'weather:updated'/.test(src)
      && /'td:trip-envelope-updated'/.test(src),
    'the strip binds one handler to the weather/envelope announcements');
  assert(/var _tdDetailConditionsSyncBound = false;/.test(src),
    'the binding is module-scoped (no new window global) and happens once');
  const syncFn = src.slice(src.indexOf('function _tdWireDetailConditionsSync'));
  assert(/document\.getElementById\('td-detail-conditions'\)/.test(syncFn),
    'the handler resolves the strip at event time, never a captured node');
  assert(/tdRefreshDetailConditions\(document, null, wxNow \? \{ wx: wxNow \} : null\)/.test(syncFn),
    'and repaints through the SAME function, handing over the payload that landed');
}

// ─── 6g. A payload that STATES NOTHING cannot end the chain ────────────────
//
// "Has a current object" is not the same question as "can answer with a
// number". A pending or other-place payload arrives as `{ current: {}, days: [] }`
// or `{ current: { temp: null } }`; accepting it by shape alone made it the
// answer, blanked every weather pill, and — because it counted as a source —
// stopped the search before the payloads that COULD answer. That is the shape
// the strip was in while the gear pack beside it stated the band (user report
// 2026-10-18).
{
  const state = Object.assign(startedTrip(), { startDate: '2026-08-10T09:00', durationDays: 1 });
  const nowScope = function () {
    return { wxRaw: null, dayIdx: -1, isNow: true, scopeAgg: null, subDayAgg: null };
  };

  // The CARD hands its own pending payload; the seam the designer writes holds
  // the reading. The junk must lose, not answer with nothing.
  {
    const sb = buildSandbox({}).sandbox;
    sb.tdEnvScopeAggregate = nowScope;
    sb.window.__tdLastWeatherData = { temp: 20, tempMin: 16, tempMax: 20, wind: 17, rain: 100, days: null };
    sb.window.__tdWeatherService = null;
    const strip = fakeStrip();
    const root = { querySelector: function (sel) { return sel === '#td-detail-conditions' ? strip : null; } };
    sb.tdRefreshDetailConditions(root, state, { wx: { current: {}, days: [] }, wxAll: null });
    const html = strip.innerHTML;
    assert(html.indexOf('>16°C<') !== -1,
      'a card payload with an empty current + no days falls through to the next source (Min 16\u00b0C)');
    assert(html.indexOf('>17 km/h<') !== -1 && html.indexOf('>100%<') !== -1,
      'and the answering source is used whole (Windy 17 km/h, Rainy 100%)');
  }

  // A pending payload in the SEAM must not shadow the envelope either.
  {
    const sb = buildSandbox({}).sandbox;
    sb.tdEnvScopeAggregate = nowScope;
    sb.window.__tdLastWeatherData = { current: { temp: null }, days: [] };
    sb.window.__tdWeatherService = null;
    sb.window.__tdTripEnvelope = { actionable: { lo: 16, hi: 20, wind: 17, rain: 100 } };
    const html = refresh(sb, state);
    assert(html.indexOf('>16°C<') !== -1 && html.indexOf('>20°C<') !== -1,
      'a `{ current: { temp: null } }` seam falls through to the envelope band (16/20\u00b0C)');
    assert(html.indexOf('>17 km/h<') !== -1, 'and the envelope wind (17 km/h)');
  }

  // …and a day-only payload with no reading for the NOW scope is not an answer
  // either: it must not block the flat payload behind it.
  {
    const sb = buildSandbox({}).sandbox;
    sb.tdEnvScopeAggregate = nowScope;
    sb.window.__tdLastWeatherData = { temp: 20, tempMin: 16, tempMax: 20, wind: 17, rain: 100, days: null };
    sb.window.__tdWeatherService = null;
    const strip = fakeStrip();
    const root = { querySelector: function (sel) { return sel === '#td-detail-conditions' ? strip : null; } };
    sb.tdRefreshDetailConditions(root, state, { wx: { current: null, days: [{ start: { temp: 5 } }] }, wxAll: null });
    assert(strip.innerHTML.indexOf('>16°C<') !== -1,
      'a days-only card payload that states nothing for NOW does not shadow the flat seam');
  }
}

// ─── 7. Source: the strip derives risks and escapes through the one owner ──
{
  const src = fs.readFileSync(path.join(DESIGNER_DIR, 'triggers.mjs'), 'utf8');
  const fn = src.slice(src.indexOf('globalThis.tdRefreshDetailConditions'));
  assert(/typeof tdEscapeHtml === 'function'/.test(fn),
    'the strip resolves tdEscapeHtml (renderers.mjs) as its escaper');
  assert(/tdEnvDeriveRisks\(state, _wxIn\.wx \|\| null\)/.test(fn),
    'the strip derives its risk list from the designer seam, with the card\'s own payload (tdEnvDeriveRisks)');
  assert(/tdBuildTripTriggers\(state, risks, _tdTriggersCanvasEl\(strip\)\)/.test(fn),
    'and hands that list (plus the canvas) to the ONE trigger builder');

  // The strip states the card's SCOPE, so every scope change must repaint it.
  // A day/Now/Trip chip tap re-renders only the Conditions card through this
  // pipeline — without this call the pills kept the previously selected day's
  // numbers (user report 2026-10-18).
  const inspectorSrc = fs.readFileSync(path.join(DESIGNER_DIR, 'inspector.mjs'), 'utf8');
  const envFn = inspectorSrc.slice(inspectorSrc.indexOf('globalThis.tdRefreshEnvironmentPreview'));
  const envFnBody = envFn.slice(0, envFn.indexOf('\nglobalThis.'));
  assert(/tdRefreshDetailConditions\(_detailRoot, state, \{ wx: _aggRaw, wxAll: wxAll \}\)/.test(envFnBody),
    'the conditions pipeline also repaints the Details strip, so a day-scope change moves the pills');
  assert(/tdEnvScopeAggregate\(state,/.test(envFnBody),
    'and it resolves the card scope through the SAME helper the pills read');
}

console.log('\n' + passed + ' passed, ' + failed + ' failed');
process.exit(failed === 0 ? 0 : 1);
