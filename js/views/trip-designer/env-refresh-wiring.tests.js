/**
 * env-refresh-wiring.tests.js — the Conditions card's refresh acts on the CARD.
 * =============================================================================
 *
 * User report 2026-11-17: the header refresh and the empty-strip Refresh did not
 * work on the Conditions card. Both entrances read `tdGetState()` at click time —
 * the designer's store — while the same card is mounted by the Briefing and the
 * Active Trip from a derived draft. There the designer store can be empty, so
 * both refresh seams returned without a fetch: no loading, no error, a control
 * that looks dead.
 *
 * The card already carries the state it was rendered from (`__tdEnvState`, set
 * by tdRefreshEnvironmentPreview). This suite pins that the action reads it:
 *   1. with a live card state and an empty designer store, the merged header
 *      pill asks the trip-wide seam to refresh the CARD's trip;
 *   2. the empty strip's Refresh is the same action (not a second copy);
 *   3. when the trip-wide seam declines, the place-level fallback gets the same
 *      card state (still never the empty store).
 *
 * Run: node js/views/trip-designer/env-refresh-wiring.tests.js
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

function el() {
  return {
    _wired: false,
    _listeners: {},
    addEventListener(type, fn) { (this._listeners[type] = this._listeners[type] || []).push(fn); },
    querySelector() { return null; },
    classList: { toggle() {}, add() {}, remove() {} },
    setAttribute() {},
    getAttribute() { return null; }
  };
}

/** A card carrying the state it was rendered from, plus the controls. The
 *  Stale pill and the head ↻ are ONE button now (user request: "combine both"). */
function buildCard(cardState) {
  const els = {
    '#td-env-stale-badge': el(),
    '#td-env-empty-refresh': el()
  };
  return {
    __tdEnvState: cardState,
    querySelector(sel) { return els[sel] || null; },
    controls: els
  };
}

function build() {
  const tripCalls = [];
  const placeCalls = [];
  const win = {};
  win.window = win;
  const sandbox = {
    console, window: win, navigator: { language: 'en-US' },
    document: { getElementById() { return null; }, querySelector() { return null; } },
    Date, Math, JSON, isNaN, isFinite, parseInt, parseFloat, String, Number,
    Object, Array, Promise, setTimeout
  };
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  // The designer store is EMPTY here — exactly the condition that made the
  // buttons no-ops on a surface rendering from a derived draft.
  vm.runInContext([
    'globalThis.tdGetState = function () { return { origin: "", destination: "", forecastSource: "" }; };',
    'globalThis.tdToggleEnvCard = function () {};',
    'globalThis.tdEnvRefreshTripForecast = function (canvas, state) {',
    '  globalThis.__tripCalls.push(state);',
    '  return globalThis.__tripMode === "decline" ? null : Promise.resolve({});',
    '};',
    'globalThis.tdRefreshForecastForLocation = function (canvas, state, force) {',
    '  globalThis.__placeCalls.push({ state: state, force: force });',
    '};',
    'globalThis.__tripCalls = [];',
    'globalThis.__placeCalls = [];',
    'globalThis.__tripMode = "start";'
  ].join('\n'), sandbox);
  vm.runInContext(stripImports(fs.readFileSync(path.join(DESIGNER_DIR, 'flash.mjs'), 'utf8')),
    sandbox, { filename: 'flash.mjs' });
  // Read the in-context arrays (host references would not see the pushes).
  sandbox.__tripCallsRead = () => vm.runInContext('globalThis.__tripCalls', sandbox);
  return { sb: sandbox, tripCalls, placeCalls };
}

const CARD_STATE = {
  origin: 'Ciudad Real, ES', originName: 'Ciudad Real, ES',
  destination: 'Pozuelo de Calatrava, ES', destinationName: 'Pozuelo de Calatrava, ES',
  startDate: '2026-12-01T08:00', durationDays: 1, forecastSource: 'live',
  envForecastLoc: 'origin'
};

function click(el) {
  const fn = el && el._listeners && el._listeners.click && el._listeners.click[0];
  if (fn) fn({ stopPropagation: function () {} });
  return !!fn;
}

function run() {
  const built = build();
  const card = buildCard(CARD_STATE);
  built.sb.tdWireEnvRefresh(card);

  assert(click(card.controls['#td-env-stale-badge']),
    'the merged stale/refresh pill is wired');
  const afterHead = built.sb.__tripCallsRead();
  assert(afterHead.length === 1,
    'the pill starts one trip refresh (got ' + afterHead.length + ')');
  assert(afterHead[0] && afterHead[0].origin === CARD_STATE.origin
    && afterHead[0].forecastSource === 'live',
    'the refresh refreshes the CARD\u2019s trip, not the empty designer store (got '
      + JSON.stringify(afterHead[0] && afterHead[0].origin) + ')');

  assert(click(card.controls['#td-env-empty-refresh']),
    'the empty-strip Refresh is wired');
  const afterEmpty = built.sb.__tripCallsRead();
  assert(afterEmpty.length === 2,
    'the strip\u2019s button is the SAME action, not a second copy (got ' + afterEmpty.length + ')');
  assert(afterEmpty[1] && afterEmpty[1].origin === CARD_STATE.origin,
    'and it also refreshes the card\u2019s trip');

  // The place-level fallback: the trip-wide seam declines (non-live deck, no
  // route cells) — the fetch must still be asked for the CARD's place.
  built.sb.__tripMode = 'decline';
  const before = built.sb.__placeCalls ? built.sb.__placeCalls.length : 0;
  click(card.controls['#td-env-stale-badge']);
  const place = vm.runInContext('globalThis.__placeCalls', built.sb);
  assert(place.length === before + 1,
    'a declined trip-wide refresh falls back to the place-level fetch (got ' + place.length + ')');
  const last = place[place.length - 1];
  assert(last && last.state && last.state.origin === CARD_STATE.origin && last.force === true,
    'and that fallback is forced, for the CARD\u2019s place (got '
      + JSON.stringify(last && last.state && last.state.origin) + ')');

  console.log('\nenv-refresh-wiring.tests.js: ' + passed + ' passed, ' + failed + ' failed');
  if (failed > 0) {
    console.log('FAIL');
    process.exit(1);
  }
  console.log('ALL PASS');
}

try {
  run();
} catch (err) {
  console.log('  \u2717 suite threw — ' + (err && err.message));
  failed++;
  console.log('\nenv-refresh-wiring.tests.js: ' + passed + ' passed, ' + failed + ' failed');
  console.log('FAIL');
  process.exit(1);
}
