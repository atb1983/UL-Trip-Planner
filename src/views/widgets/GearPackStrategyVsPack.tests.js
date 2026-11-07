/**
 * GearPackStrategyVsPack.tests.js — the strategy menu's THIRD comparison.
 *
 * The two engine rows (Recommended / Ultralight) used to compare only with
 * each other, so on a manual pack the menu described a trade between two lists
 * nobody was carrying and "your pack" had no number at all (user request:
 * "manual vs recommended vs ultralight"). Each row now quotes what switching
 * to it would change about the pack on screen — ` · 340 g lighter than your
 * pack` / ` · 120 g heavier than your pack`.
 *
 * That sentence is a CLAIM about the user's own pack, so it is pinned here:
 * which seam the number comes from, when the line must stay silent, and that
 * both locales carry it. The display helpers (`_tGpFormat`) are exercised by
 * the widget suite; this file owns the comparison's contract.
 */

'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

// This file lives in src/views/widgets/, so the project root is three up.
const ROOT = path.join(__dirname, '..', '..', '..');
const WIDGET = path.join(__dirname, 'GearPackWidget.mjs');
const DICT = path.join(ROOT, 'js', 'i18n-dict.mjs');

function read(file) { return fs.readFileSync(file, 'utf8'); }

/** The `_stratWeightHtml` body — the one place the phrase is emitted. */
function weightTxtBody() {
  const src = read(WIDGET);
  // The manual pack is resolved ABOVE the per-mode formatter (`var packG = 0`
  // … `var _stratWeightTxt`), so the slice starts at the read, not at the
  // formatter: a slice of the formatter alone cannot see where the number
  // comes from and would pass on a private storage read.
  const start = src.indexOf('var packG = 0;');
  assert.ok(start !== -1, 'the manual-pack read (var packG) was not found in GearPackWidget.mjs');
  const end = src.indexOf('var stratRadio = function', start);
  assert.ok(end > start, 'the read is not followed by stratRadio — the slice would be empty');
  const body = src.slice(start, end);
  assert.ok(body.includes('_stratWeightHtml'), 'the slice covers the read AND the formatter');
  return body;
}

test('the manual pack comes from the published seam, not a private storage read', () => {
  const body = weightTxtBody();
  assert.match(body, /window\.gearPackChecklistProgress/, 'it reads the published bridge');
  assert.match(body, /packWeightKg/, 'the number is the pack owner\'s own carried weight');
  // GearPackCore owns td_gear_checklist; a second reader here would be the
  // "two surfaces, two numbers" failure the bridge exists to prevent.
  assert.doesNotMatch(body, /localStorage|td_gear_checklist/,
    'the helper never reads the pack keys directly (GearPackCore owns them)');
});

test('the delta is your pack vs the mode, and a zero delta says nothing', () => {
  const body = weightTxtBody();
  assert.match(body, /if \(packG > 0 && packGaps === 0 && isFinite\(w\.carryG\)\) vsPackG = Math\.round\(w\.carryG - packG\)/,
    'the delta is (that mode\'s carried weight − your pack), in grams, and only when the pack covers the trip');
  assert.match(body, /if \(vsPackG !== 0\) \{/,
    'a zero delta emits no line — "±0 g" reads as a broken control');
});

test('lighter and heavier are chosen by the SIGN, not by two near-identical strings', () => {
  const body = weightTxtBody();
  const pick = body.slice(body.indexOf('_tGpFormat(vsPackG < 0'), body.indexOf('var stratRadio = function'));
  assert.ok(pick.length > 0, 'the sign is what selects the phrase');
  assert.match(pick, /widget\.gearpack\.strategy\.netLighter/, 'negative delta → lighter');
  assert.match(pick, /widget\.gearpack\.strategy\.netHeavier/, 'positive delta → heavier');
  assert.match(pick, /Math\.abs\(vsPackG\)/, 'the magnitude is absolute — the sign is already carried by the words');
});

test('both locales carry the phrase (EN + ES)', () => {
  const dict = read(DICT);
  for (const key of ['widget.gearpack.strategy.netLighter', 'widget.gearpack.strategy.netHeavier']) {
    assert.ok(dict.includes("'" + key + "'"), key + ' is missing from the dictionary');
  }
  // The DELTA placeholder is what both sentences interpolate; a translation
  // that drops it renders a comparison with no number in it.
  // Only the two DELTA sentences: netCarried states a weight with no comparison
  // in it, so it interpolates {wt}, not {delta}.
  const lines = dict.split('\n').filter((l) => /widget\.gearpack\.strategy\.net(Lighter|Heavier)/.test(l));
  assert.ok(lines.length >= 4, 'expected EN + ES entries for both keys (got ' + lines.length + ')');
  for (const line of lines) {
    assert.ok(line.includes('{delta}'), 'every locale keeps the {delta} placeholder: ' + line.trim().slice(0, 80));
  }
  // An untranslated tail (identical EN and ES) is not a translation.
  const lighter = dict.match(/'widget\.gearpack\.strategy\.netLighter':[^\n]*/g) || [];
  assert.equal(lighter.length, 2, 'the key has exactly one EN and one ES home');
  assert.notEqual(lighter[0], lighter[1], 'the ES sentence is not a copy of the EN one');
});
