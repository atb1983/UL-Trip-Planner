/**
 * environment.i18n.tests.js — Quick Risks hazard rows localize (EN + ES).
 * =======================================================================
 *
 * User report: "hazards are not translated" — the Quick Risks card's weather
 * rows (heavy rain / high gusts / freezing low / heat) were hardcoded English
 * in tdEnvWeatherRisks. They now resolve through the designer i18n seam
 * (tdI18nFmt → designer.env.risk.*), so a language switch reaches them.
 *
 * This test loads the real dict + the real module and asserts the rendered
 * rows follow the active locale.
 *
 * Run: node js/views/trip-designer/environment.i18n.tests.js
 */

'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..', '..', '..');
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

function loadSandbox(locale, dict) {
  const win = {
    i18nDict: {},
    __tripDesignerLocale: locale,
    localStorage: { getItem: function (k) { return k === 'td_locale' ? locale : null; } },
  };
  win.window = win;
  const sandbox = {
    console,
    window: win,
    globalThis: null,
    navigator: { language: 'en-US' },
    Date,
    Math,
    JSON,
    isNaN,
    isFinite,
    parseInt,
    String,
    Number,
    Object,
    Array,
    // Minimal seams tdEnvWeatherRisks calls directly.
    tdEnvPayloadCoversSelected: function () { return true; },
    tdIntensityFor: function () { return 'mod'; },
    tdEnvPreviewDate: undefined,
  };
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  // Re-create the dict INSIDE the context realm: a host-realm nested object
  // does not survive cross-realm keyed access (window.i18nDict[key] read
  // undefined), which would make every lookup fall back to English.
  vm.runInContext('window.i18nDict = ' + JSON.stringify(dict) + ';', sandbox);
  vm.runInContext(stripImports(fs.readFileSync(path.join(DESIGNER_DIR, 'i18n.mjs'), 'utf8')), sandbox);
  vm.runInContext(stripImports(fs.readFileSync(path.join(DESIGNER_DIR, 'environment.mjs'), 'utf8')), sandbox);
  return sandbox;
}

function envDict() {
  const src = fs.readFileSync(path.join(ROOT, 'js', 'i18n-dict.mjs'), 'utf8');
  const m = src.match(/const TD_ATTR_BRIDGE_DICT\s*=\s*(\{[\s\S]*?\n\});/);
  if (!m) throw new Error('could not extract TD_ATTR_BRIDGE_DICT');
  // The dict object is plain data — evaluate it in an isolated context.
  const sb = { };
  vm.createContext(sb);
  const bridge = vm.runInContext('(' + m[1] + ')', sb);
  // Reshape to the app's runtime shape: window.i18nDict is keyed by KEY with
  // a { en, es } pair per key (NOT partitioned by locale like the source).
  const flat = {};
  Object.keys(bridge.en).forEach(function (k) {
    flat[k] = { en: bridge.en[k], es: bridge.es[k] !== undefined ? bridge.es[k] : bridge.en[k] };
  });
  return flat;
}

// A single trip day whose 14:00 block is heavy rain + high gusts.
// Future-dated: tdEnvWeatherRisks skips trip days that have already elapsed,
// so a literal date turns this whole suite red the day after it passes. Keep
// the fixture 30 days ahead of the run instead.
const START = (function () {
  const d = new Date();
  d.setDate(d.getDate() + 30);
  const p = (n) => (n < 10 ? '0' : '') + n;
  return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate());
})();
function wxRain() {
  const dt = Math.floor(new Date(START + 'T14:00:00').getTime() / 1000);
  return {
    temp: 12, isDemo: true,
    days: [{
      dt,
      hourly: [{ time: '14:00', slot: { temp: 12, rain: 85, wind: 55 } }],
    }],
  };
}
// The same 14:00 block, with the amount measured: the chance row now states
// its volume after the percentage.
function wxRainAmount() {
  const dt = Math.floor(new Date(START + 'T14:00:00').getTime() / 1000);
  return {
    temp: 12, isDemo: true,
    days: [{
      dt,
      hourly: [{ time: '14:00', slot: { temp: 12, rain: 85, wind: 5, precipMm: 8 } }],
    }],
  };
}
// An UNLIKELY but heavy block: 20% chance, 12 mm — the chance row must not
// claim it (below the 60% threshold), and the volume row must.
function wxRainVolumeOnly() {
  const dt = Math.floor(new Date(START + 'T14:00:00').getTime() / 1000);
  return {
    temp: 12, isDemo: true,
    days: [{
      dt,
      hourly: [{ time: '14:00', slot: { temp: 12, rain: 20, wind: 5, precipMm: 12 } }],
    }],
  };
}
// A hot day for the heatwave branch (36°+ = severe).
function wxHeat() {
  const dt = Math.floor(new Date(START + 'T14:00:00').getTime() / 1000);
  return {
    temp: 37, isDemo: true,
    days: [{
      dt,
      hourly: [{ time: '14:00', slot: { temp: 37, rain: 0, wind: 5 } }],
    }],
  };
}

const dict = envDict();
const state = {
  startDate: START, durationDays: 1, activity: 'hike', intensity: 'mod',
  origin: 'Test Ridge',
};

function rowsFor(locale, wxRaw) {
  const sb = loadSandbox(locale, dict);
  return vm.runInContext(
    'tdEnvWeatherRisks(' + JSON.stringify(state) + ', ' + JSON.stringify(wxRaw) + ')',
    sb
  );
}

const enRain = rowsFor('en', wxRain());
assert(Array.isArray(enRain) && enRain.length > 0, 'en: the rainy day yields weather rows');
const enRainText = (enRain || []).map((r) => r.label).join(' | ');
assert(/Heavy rain up to 85% around 14:00/.test(enRainText), 'en: heavy-rain row is English (got ' + enRainText + ')');
assert(/High gusts to 55 km\/h around 14:00/.test(enRainText), 'en: high-wind row is English');

// The amount rides the SAME heavy-rain row (one statement of one block), after
// the percentage — chance first, volume second, the order the tile uses.
const enRainAmtText = (rowsFor('en', wxRainAmount()) || []).map((r) => r.label).join(' | ');
assert(/Heavy rain up to 85% around 14:00 \u00B7 8 mm/.test(enRainAmtText),
  'en: the heavy-rain row states its amount after the chance (got ' + enRainAmtText + ')');
const esRainAmtText = (rowsFor('es', wxRainAmount()) || []).map((r) => r.label).join(' | ');
assert(/Lluvia intensa de hasta 85% sobre las 14:00 \u00B7 8 mm/.test(esRainAmtText),
  'es: the amount suffix is locale-independent mm (got ' + esRainAmtText + ')');
assert(!/\bmm\b/.test(enRainText),
  'a block that measured no amount states none (no "0 mm") (got ' + enRainText + ')');

// Chance below the heavy-rain threshold, volume above it: its own row.
const enVolText = (rowsFor('en', wxRainVolumeOnly()) || []).map((r) => r.label).join(' | ');
assert(/Heavy rain volume up to 12 mm around 14:00/.test(enVolText),
  'en: an unlikely but heavy block is reported as VOLUME (got ' + enVolText + ')');
assert(!/Heavy rain up to/.test(enVolText),
  'en: the chance row is not claimed for a 20% block (got ' + enVolText + ')');
const esVolText = (rowsFor('es', wxRainVolumeOnly()) || []).map((r) => r.label).join(' | ');
assert(/Volumen de lluvia intensa de hasta 12 mm/.test(esVolText),
  'es: the volume row is Spanish (got ' + esVolText + ')');

const esRain = rowsFor('es', wxRain());
const esRainText = (esRain || []).map((r) => r.label).join(' | ');
assert(/Lluvia intensa de hasta 85%/.test(esRainText), 'es: heavy-rain row is Spanish (got ' + esRainText + ')');
assert(/Rachas fuertes de hasta 55 km\/h/.test(esRainText), 'es: high-wind row is Spanish');
assert(!/Heavy rain|High gusts/.test(esRainText), 'es: no English hazard text leaks');

const enHeat = rowsFor('en', wxHeat());
const enHeatText = (enHeat || []).map((r) => r.label).join(' | ');
assert(/Heatwave up to 37°C/.test(enHeatText), 'en: heatwave row is English (got ' + enHeatText + ')');

const esHeat = rowsFor('es', wxHeat());
const esHeatText = (esHeat || []).map((r) => r.label).join(' | ');
assert(/Ola de calor de hasta 37°C/.test(esHeatText), 'es: heatwave row is Spanish (got ' + esHeatText + ')');

// A ROUND TRIP HAS NO DESTINATION (user report 2026-11): the far point is the
// turnaround, so the location chip must name that role while keeping the
// `destination` forecast key. One-way trips keep the Destination word.
{
  const sb = loadSandbox('en', dict);
  vm.runInContext('globalThis.tdOriginLabel = function () { return "A"; };'
    + ' globalThis.tdLooksLikeCoords = function () { return false; };', sb);
  const optsRound = vm.runInContext(
    'tdEnvLocOptions(' + JSON.stringify({
      origin: 'A', startDate: START, destination: 'B', destinationName: 'B', roundTrip: true
    }) + ')', sb);
  const roundDest = (optsRound || []).filter((o) => o.key === 'destination')[0] || {};
  assert(/Turnaround \u2014 B/.test(String(roundDest.label)) && !/Destination/.test(String(roundDest.label)),
    'en round trip: the far-point chip says Turnaround (got ' + roundDest.label + ')');
  const optsOneWay = vm.runInContext(
    'tdEnvLocOptions(' + JSON.stringify({
      origin: 'A', startDate: START, destination: 'B', destinationName: 'B'
    }) + ')', sb);
  const oneWayDest = (optsOneWay || []).filter((o) => o.key === 'destination')[0] || {};
  assert(/Destination \u2014 B/.test(String(oneWayDest.label)),
    'en one-way: the end point is still the Destination (got ' + oneWayDest.label + ')');
}
{
  const sb = loadSandbox('es', dict);
  vm.runInContext('globalThis.tdOriginLabel = function () { return "A"; };'
    + ' globalThis.tdLooksLikeCoords = function () { return false; };', sb);
  const optsRound = vm.runInContext(
    'tdEnvLocOptions(' + JSON.stringify({
      origin: 'A', startDate: START, destination: 'B', destinationName: 'B', roundTrip: true
    }) + ')', sb);
  const roundDest = (optsRound || []).filter((o) => o.key === 'destination')[0] || {};
  assert(/Punto de giro \u2014 B/.test(String(roundDest.label)),
    'es round trip: the far-point chip says Punto de giro (got ' + roundDest.label + ')');
}

// The designer's own fallback label path (no window.i18nDict) must still work.
{
  const sb = loadSandbox('es', {});
  const rows = vm.runInContext(
    'tdEnvWeatherRisks(' + JSON.stringify(state) + ', ' + JSON.stringify(wxRain()) + ')',
    sb
  );
  const txt = (rows || []).map((r) => r.label).join(' | ');
  assert(/Heavy rain up to 85%/.test(txt), 'missing dict falls back to the English literal, never the key');
}

console.log('\nenvironment.i18n.tests.js: ' + passed + ' passed, ' + failed + ' failed');
if (failed > 0) {
  console.log('FAIL');
  process.exit(1);
}
console.log('ALL PASS');
