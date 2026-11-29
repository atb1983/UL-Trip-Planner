/**
 * GearPackStrategyWeightRows.tests.js — what the strategy menu says about weight.
 *
 * The two engine rows used to quote a DELTA against the pack on screen
 * (" · 340 g lighter than your pack"), which answered a question about the
 * reader's gear closet instead of about the list on offer — and, against an
 * empty, partial or unconfirmed pack, it weighed a complete list against
 * something nobody had built. User request 2026-11-29: "don't mention the gear
 * closet's total kg, it is not relevant".
 *
 * Each row now states its own carried weight and its consumables. The only
 * comparison left is plan-to-plan (Ultralight vs Recommendations), where both
 * sides are complete lists. The display helpers (`_tGpFormat`) are exercised by
 * the widget suite; this file owns the contract of the numbers, the absence of
 * the retired comparison, and the dictionary entries both locales need.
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

/** The `_stratWeightHtml` body — the one place the row's weight sentence is built. */
function weightRowBody() {
  const src = read(WIDGET);
  const start = src.indexOf('var _stratWeightHtml = function');
  assert.ok(start !== -1, 'the per-mode weight formatter was not found in GearPackWidget.mjs');
  const end = src.indexOf('var stratRadio = function', start);
  assert.ok(end > start, 'the formatter is not followed by stratRadio — the slice would be empty');
  return src.slice(start, end);
}

test('each row states the list\u2019s OWN carried weight and its consumables', () => {
  const body = weightRowBody();
  assert.match(body, /widget\.gearpack\.strategy\.netCarried/,
    'the badge states what this list carries');
  assert.match(body, /widget\.gearpack\.strategy\.weightConsLine/,
    'with its consumables beside it');
  assert.match(body, /_fmtWt\(w\.carryG\)/, 'the carried figure comes from the mode\u2019s own weight');
  assert.match(body, /_fmtWt\(w\.consumG\)/, 'and so does the consumable figure');
});

test('nothing is weighed against the pack on screen any more', () => {
  const body = weightRowBody();
  assert.doesNotMatch(body, /packWeightKg|gearPackChecklistProgress|mandatoryGaps/,
    'the row never reads the pack on screen');
  assert.doesNotMatch(body, /vsPackG|netLighter|netHeavier/,
    'and the delta against it is gone, not merely quiet');
  assert.doesNotMatch(body, /lighter than your pack|heavier than your pack/,
    'no fallback sentence reintroduces the comparison either');
  const src = read(WIDGET);
  assert.ok(src.indexOf('netLighter') === -1 && src.indexOf('netHeavier') === -1,
    'the retired copy keys are not referenced anywhere in the widget');
});

test('the formatter never reads the pack keys directly', () => {
  // GearPackCore owns td_gear_checklist / td_gear_packed_missing; a second
  // reader here would be the "two surfaces, two numbers" failure the bridge
  // exists to prevent — true whether the number printed is a delta or a weight.
  const body = weightRowBody();
  assert.doesNotMatch(body, /localStorage|td_gear_checklist|td_gear_packed_missing/,
    'the helper never reads the pack keys directly');
});

test('the plan-to-plan comparison survives — both sides are complete lists', () => {
  const body = weightRowBody();
  assert.match(body, /widget\.gearpack\.strategy\.lighterLine/,
    'Ultralight still states what it saves over Recommendations');
  assert.match(body, /stratWts\.recommended\.carryG > w\.carryG/,
    'and it is stated only when it is a real saving');
});

test('both locales carry the sentences the rows print', () => {
  const dict = read(DICT);
  for (const key of [
    'widget.gearpack.strategy.netCarried',
    'widget.gearpack.strategy.weightConsLine',
    'widget.gearpack.strategy.lighterLine',
  ]) {
    const hits = dict.split("'" + key + "'").length - 1;
    assert.equal(hits, 2, key + ' must exist once per locale (found ' + hits + ')');
  }
});

test('the retired comparison\u2019s copy is gone from the dictionary', () => {
  const dict = read(DICT);
  assert.ok(dict.indexOf('widget.gearpack.strategy.netLighter') === -1,
    'no "{delta} lighter than your pack" string is left to be reintroduced');
  assert.ok(dict.indexOf('widget.gearpack.strategy.netHeavier') === -1,
    'nor its heavier twin');
});
