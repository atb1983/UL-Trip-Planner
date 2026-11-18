/**
 * preset-theme.tests.js — a saved place TYPE is not a trip THEME.
 * ===============================================================
 *
 * Every suggested chip read "Location · Walk · 1d · 10km · …" because the
 * destination pool resolved a saved place's `category: 'Location'` as its
 * theme, and that value overwrote the idea's own badge on all six chips. The
 * theme line is supposed to say what the place is FOR (Sunset · Views), not
 * repeat the fact that it is a place.
 *
 * Run: node js/views/trip-designer/preset-theme.tests.js
 */

'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert');

function stripImports(src) {
  return src.replace(/^\s*import\s+[^;]+;\s*$/gm, '');
}

function buildSandbox(storage) {
  const sb = {
    console, Date, Math, JSON, isFinite, isNaN, parseInt, parseFloat,
    String, Number, Object, Array, Boolean, RegExp, setTimeout, clearTimeout,
  };
  sb.window = sb;
  sb.globalThis = sb;
  sb.document = {
    getElementById() { return null; },
    querySelector() { return null; },
    createElement() {
      return { style: {}, classList: { add() {}, remove() {} }, setAttribute() {}, appendChild() {} };
    },
  };
  sb.localStorage = {
    getItem(k) { return Object.prototype.hasOwnProperty.call(storage, k) ? storage[k] : null; },
    setItem(k, v) { storage[k] = String(v); },
  };
  vm.createContext(sb);
  vm.runInContext(stripImports(fs.readFileSync(path.join(__dirname, 'misc-utils.mjs'), 'utf8')), sb);
  return sb;
}

let passed = 0;
let failed = 0;
function check(name, fn) {
  try { fn(); passed++; }
  catch (e) { failed++; console.log('  \u2717 ' + name + ' — ' + (e && e.message)); }
}

check('a place typed "Location" contributes no theme', () => {
  const themes = buildSandbox({
    td_favourite_places: JSON.stringify([{ name: 'Ermita-convento', category: 'Location' }]),
  }).tdReadSuggestionPlaceThemes();
  assert.strictEqual(themes['ermita-convento'], undefined,
    'the chip falls back to its own idea badge (got ' + themes['ermita-convento'] + ')');
});

check('the type word is filtered out of a tag list too, real tags survive', () => {
  const themes = buildSandbox({
    td_discovery_places: JSON.stringify([
      { name: 'Ridge', tags: ['Location', 'Sunset', 'Views'] },
      { name: 'Moor', tags: ['Location'] },
    ]),
  }).tdReadSuggestionPlaceThemes();
  assert.strictEqual(themes.ridge, 'Sunset · Views');
  assert.strictEqual(themes.moor, undefined, 'a tag list of only the type word states no theme');
});

check('the Spanish type words are filtered the same way', () => {
  const themes = buildSandbox({
    td_favourite_places: JSON.stringify([
      { name: 'Mirador', category: 'Lugar' },
      { name: 'Senda', tags: ['Ubicación', 'Naturaleza'] },
    ]),
  }).tdReadSuggestionPlaceThemes();
  assert.strictEqual(themes.mirador, undefined);
  assert.strictEqual(themes.senda, 'Naturaleza');
});

check('a real category or region still answers as the theme', () => {
  const themes = buildSandbox({
    td_favourite_places: JSON.stringify([
      { name: 'Laguna', category: 'Wetland' },
      { name: 'Sierra', region: 'Gredos' },
    ]),
  }).tdReadSuggestionPlaceThemes();
  assert.strictEqual(themes.laguna, 'Wetland');
  assert.strictEqual(themes.sierra, 'Gredos');
});

check('the generic test is exact, not a substring match', () => {
  const sb = buildSandbox({});
  assert.strictEqual(sb.tdPlaceThemeIsGeneric('Location'), true);
  assert.strictEqual(sb.tdPlaceThemeIsGeneric(' location '), true);
  assert.strictEqual(sb.tdPlaceThemeIsGeneric('Lugar'), true);
  assert.strictEqual(sb.tdPlaceThemeIsGeneric('Location sunset'), false);
  assert.strictEqual(sb.tdPlaceThemeIsGeneric('Rural awareness'), false);
});

check('the roadmap lists only filled pills, in chain order', () => {
  const sb = buildSandbox({});
  const pill = (label, filled) => ({
    classList: { contains: (c) => (c === 'filled' ? filled : false) },
    querySelector: () => ({ textContent: label })
  });
  const steps = sb.tdRoadmapSteps([
    pill('Ciudad Real', true),
    pill('', true),
    pill('Toledo', false),
    pill('Miguelturra', true)
  ]);
  // JSON, not deepStrictEqual: the steps are built inside the vm realm, and a
  // cross-realm array never compares reference-equal to a literal in this one.
  assert.strictEqual(JSON.stringify(steps.map((s) => s.label)),
    JSON.stringify(['Ciudad Real', 'Miguelturra']));
  assert.strictEqual(steps.length, 2, 'an unfilled or empty pill is not a stop');
});

check('each point states the leg that reaches it, gaps included', () => {
  const sb = buildSandbox({});
  // 3 points measured (legs 10 and 6) → the middle and last carry a distance.
  assert.strictEqual(JSON.stringify(sb.tdLegByPoint(3, [10, 6], [1, 2])), JSON.stringify([0, 10, 6]));
  // A duplicate pick (zero gap) is skipped, so the leg lands on the point it
  // actually reaches — 4 points, the second leg ending at index 3.
  assert.strictEqual(JSON.stringify(sb.tdLegByPoint(4, [10, 6], [1, 3])), JSON.stringify([0, 10, 0, 6]));
  // Nothing measured → every entry is zero, so no node invents a distance.
  assert.strictEqual(JSON.stringify(sb.tdLegByPoint(2, [], [])), JSON.stringify([0, 0]));
});

check('a stop states its distance from the start, not from the previous stop', () => {
  const sb = buildSandbox({});
  // 3 points, legs 10 and 6 → the middle point is 10 km out, the last 16 km.
  assert.strictEqual(JSON.stringify(sb.tdDistanceByPoint(3, [10, 6], [1, 2])),
    JSON.stringify([0, 10, 16]));
  // A skipped duplicate gap must not carry its distance forward twice.
  assert.strictEqual(JSON.stringify(sb.tdDistanceByPoint(4, [10, 6], [1, 3])),
    JSON.stringify([0, 10, 10, 16]));
  assert.strictEqual(JSON.stringify(sb.tdDistanceByPoint(2, [], [])), JSON.stringify([0, 0]));
});

console.log('\n' + passed + ' passed, ' + failed + ' failed');
process.exit(failed === 0 ? 0 : 1);
