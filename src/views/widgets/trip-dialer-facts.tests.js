/**
 * trip-dialer-facts.tests.js — "Plan in the Window" carries the window's LENGTH.
 * ==========================================================================
 *
 * The dashboard card reads "Clear weather window in ~4h — ideal for planning
 * your trip start", so its CTA opens the Trip Designer. It used to open a
 * blank form: the window it promised to start in said nothing about how long
 * that window runs, and the designer's default duration took over (user report
 * 2026-11: "double check that the duration of the trip (i.e. here 5hs) is set
 * in the trip designer").
 *
 * The compact widget OWNS the scan (it is the only surface that reads the
 * forecast for the card), so it leaves the measured span in this module and the
 * rule's click consumes it — no window global, no second scan, and the span is
 * used ONCE so a later trip cannot inherit it.
 *
 * Run: node src/views/widgets/trip-dialer-facts.tests.js
 */

'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert');

const SRC = path.join(__dirname, 'trip-dialer-facts.mjs');

function stripEsm(src) {
  return src
    .replace(/^\s*import\s+[^;]+;\s*$/gm, '')
    .replace(/^\s*export\s+default\s+/gm, '')
    .replace(/^\s*export\s+/gm, '');
}

function buildSandbox() {
  const calls = { duration: [], custom: [], mode: [] };
  const canvas = { id: 'shell-canvas' };
  const win = {
    localStorage: {
      _store: {},
      getItem(k) { return Object.prototype.hasOwnProperty.call(this._store, k) ? this._store[k] : null; },
      setItem(k, v) { this._store[k] = String(v); },
      removeItem(k) { delete this._store[k]; },
    },
    globalShellMode: { set: function (m) { calls.mode.push(m); } },
    tdSetDuration: function (el, days, source) { calls.duration.push({ el: el, days: days, source: source }); },
    tdSelectCustomPreset: function (el) { calls.custom.push(el); },
  };
  win.window = win;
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
  vm.runInContext(stripEsm(fs.readFileSync(SRC, 'utf8')), sandbox);
  return { sandbox: sandbox, win: win, calls: calls, canvas: canvas };
}

let passed = 0;
let failed = 0;
function check(label, fn) {
  try { fn(); passed++; }
  catch (e) { failed++; console.log('  \u2717 ' + label + ' \u2014 ' + (e && e.message)); }
}

check('the rule table and the span seam load', function () {
  const sb = buildSandbox();
  assert.strictEqual(typeof sb.sandbox.runDashboardAdvisorAction, 'function', 'runDashboardAdvisorAction is exported');
  assert.strictEqual(typeof sb.sandbox.setPendingWeatherWindow, 'function', 'setPendingWeatherWindow is exported');
});

check('Plan in the Window seeds the measured length as the trip duration', function () {
  const sb = buildSandbox();
  sb.sandbox.setPendingWeatherWindow({ startOffset: 4, hours: 5 });
  const routed = sb.sandbox.runDashboardAdvisorAction('weather_planning_window');
  assert.strictEqual(routed, true, 'the rule routes the click');
  assert.deepStrictEqual(sb.calls.mode, ['designing'], 'it still opens the Trip Designer');
  assert.strictEqual(sb.calls.duration.length, 1, 'it writes ONE duration, through the designer seam');
  assert.strictEqual(sb.calls.duration[0].el, sb.canvas, 'written on the designer canvas');
  assert.strictEqual(sb.calls.duration[0].days, Math.round((5 / 24) * 10000) / 10000,
    'a 5 h window is 5/24 in the designer canonical fractional days');
  assert.strictEqual(sb.calls.custom.length, 1, 'and the Custom preset is selected (a new trip has no preset)');
});

check('a very short or long window keeps the same conversion', function () {
  const short = buildSandbox();
  short.sandbox.setPendingWeatherWindow({ startOffset: 2, hours: 3 });
  short.sandbox.runDashboardAdvisorAction('weather_planning_window');
  assert.strictEqual(short.calls.duration[0].days, Math.round((3 / 24) * 10000) / 10000, '3 h → 0.125 days');

  const long = buildSandbox();
  long.sandbox.setPendingWeatherWindow({ startOffset: 2, hours: 9 });
  long.sandbox.runDashboardAdvisorAction('weather_planning_window');
  assert.strictEqual(long.calls.duration[0].days, Math.round((9 / 24) * 10000) / 10000, '9 h → 0.375 days');
});

check('the span is consumed once — a later trip cannot inherit it', function () {
  const sb = buildSandbox();
  sb.sandbox.setPendingWeatherWindow({ startOffset: 2, hours: 3 });
  sb.sandbox.runDashboardAdvisorAction('weather_planning_window');
  sb.sandbox.runDashboardAdvisorAction('weather_planning_window');
  assert.strictEqual(sb.calls.duration.length, 1, 'the second click seeds nothing');
  assert.strictEqual(sb.calls.mode.length, 2, '…while the designer still opens both times');
});

check('a malformed or zero-length span seeds nothing but still opens the designer', function () {
  const zero = buildSandbox();
  zero.sandbox.setPendingWeatherWindow({ startOffset: 1, hours: 0 });
  zero.sandbox.runDashboardAdvisorAction('weather_planning_window');
  assert.strictEqual(zero.calls.duration.length, 0, 'zero hours is not a duration to write');
  assert.deepStrictEqual(zero.calls.mode, ['designing'], 'the destination is unchanged');

  const junk = buildSandbox();
  junk.sandbox.setPendingWeatherWindow({ hours: 5 });
  junk.sandbox.runDashboardAdvisorAction('weather_planning_window');
  assert.strictEqual(junk.calls.duration.length, 0, 'a span without a start offset is not a window');
});

check('the empty-data CTAs mount the panel they name', function () {
  // The CTA copy promises a list, so the click must land on that panel. It used
  // to lead with `globalShowPanel`, which only navigates and returns undefined,
  // so the click looked handled whether or not a panel appeared.
  const fav = buildSandbox();
  const favMounted = [];
  fav.win.globalRightInspector = { mountPanel: function (id) { favMounted.push(id); return true; } };
  fav.sandbox.runDashboardAdvisorAction('favourites_empty');
  assert.deepStrictEqual(favMounted, ['favourites'], 'the Favourites CTA mounts the favourites panel');

  const routes = buildSandbox();
  const routesMounted = [];
  routes.win.globalRightInspector = { mountPanel: function (id) { routesMounted.push(id); return true; } };
  routes.sandbox.runDashboardAdvisorAction('no_saved_routes');
  assert.deepStrictEqual(routesMounted, ['saved-routes'], 'the routes CTA mounts the saved-routes panel');
});

check('the API-key CTA lands on the weather key input, like the topbar pill', function () {
  // The card names the SAME job as "Add weather key" in the topbar, so it must
  // reach the same destination: Preferences → API Keys with OpenWeather
  // focused. It used to stop at the Preferences panel, which left the user to
  // find the field the card had just asked for.
  const sb = buildSandbox();
  const opened = [];
  sb.win.globalOpenWeatherApiKeyConfig = function () { opened.push('canonical'); return true; };
  sb.win.globalShowPanel = function (id) { opened.push('panel:' + id); return true; };
  assert.strictEqual(sb.sandbox.runDashboardAdvisorAction('api_key_missing'), true, 'the click is routed');
  assert.deepStrictEqual(opened, ['canonical'], 'the canonical weather-key flow wins, and nothing else opens');

  // A build without the pill's flow still reaches the key section, then the panel.
  const fallback = buildSandbox();
  const fallbackOpened = [];
  fallback.win.globalOpenPreferencesModal = function (section) { fallbackOpened.push('modal:' + section); return true; };
  fallback.win.globalShowPanel = function (id) { fallbackOpened.push('panel:' + id); return true; };
  fallback.sandbox.runDashboardAdvisorAction('api_key_missing');
  assert.deepStrictEqual(fallbackOpened, ['modal:apikeys'],
    'the Preferences API-keys section is the fallback, and it stops once handled');
});

check('the plugins card upsells Basic and still opens Preferences for Pro', function () {
  // Every plugin toggle is Pro-gated, so "Manage Plugins" is a dead end for a
  // Basic user — the card promises an upgrade for them, and the click must
  // reach the canonical in-app upsell (Profile's own button), before the
  // Preferences fallbacks.
  const basic = buildSandbox();
  const upsells = [];
  const basicPanels = [];
  basic.win.globalIsProUser = function () { return false; };
  basic.win.__phase141DoUpsell = function (key) { upsells.push(key); };
  basic.win.globalShowPanel = function (id) { basicPanels.push(id); return true; };
  assert.strictEqual(basic.sandbox.runDashboardAdvisorAction('plugins_discover'), true, 'the click is routed');
  assert.deepStrictEqual(upsells, ['plugins'], 'Basic users get the canonical upsell');
  assert.deepStrictEqual(basicPanels, [], 'and never the locked plugins list');

  const pro = buildSandbox();
  const proPanels = [];
  pro.win.globalIsProUser = function () { return true; };
  pro.win.__phase141DoUpsell = function () { throw new Error('Pro must not be upsold'); };
  pro.win.globalShowPanel = function (id) { proPanels.push(id); return true; };
  pro.sandbox.runDashboardAdvisorAction('plugins_discover');
  assert.deepStrictEqual(proPanels, ['preferences'], 'Pro keeps the Manage Plugins destination');
});

check('the radar cells and the Inspiration card resolve to registered panels', function () {
  // Both open BY WIDGET NAME through DashboardView's PANEL_MAP. Favourites had
  // no entry, so the radar cell fell through to a `FavouritesFull` widget that
  // does not exist and the tap did nothing; Inspiration resolved to its
  // placeholder full widget instead of the config that feeds it.
  const dash = fs.readFileSync(path.join(__dirname, '..', 'DashboardView.mjs'), 'utf8');
  assert.ok(/'Favourites': 'favourites'/.test(dash),
    'the Favourites radar cell resolves to the favourites panel');
  assert.ok(/'Inspiration': 'inspiration-config'/.test(dash),
    'the Inspiration card opens the insp-cfg panel, not the curated placeholder list');
});

check('the home-base sheet title is translated in both locales', function () {
  const dict = fs.readFileSync(path.join(__dirname, '..', '..', '..', 'js', 'i18n-dict.mjs'), 'utf8');
  assert.ok(/'shell\.sheet\.title\.set-location': 'Set location'/.test(dict),
    'EN sheet head key exists');
  assert.ok(/'shell\.sheet\.title\.set-location': 'Establecer/.test(dict),
    'ES sheet head key exists (the ES sheet used to read the English prettified id)');
});

console.log('\n' + passed + ' passed, ' + failed + ' failed');
if (failed) process.exit(1);
