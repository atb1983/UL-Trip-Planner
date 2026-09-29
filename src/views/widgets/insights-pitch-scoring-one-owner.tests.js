/**
 * insights-pitch-scoring-one-owner.tests.js — audit D18, PR-SEP-11.
 *
 * Six pitch-scorer functions existed TWICE, verbatim: `_pwSunsetMin`,
 * `_pwMinutesOfDay`, `_pwNearestHourly`, `_pitchWorstNight`,
 * `_pitchScoreFor` and `_pitchDrivers` were each declared in BOTH
 * `InsightsWidget.mjs` (the compact card) and `InsightsFullWidget.mjs` (the
 * full inspector).
 *
 * Measured, the copies were byte-identical once comments were stripped — the
 * audit filed them as "a second copy of the pitch scorers", and the drift had
 * simply not happened yet. That is the whole hazard rather than a reassurance:
 * the two surfaces render the SAME advisory from the SAME numbers, so a
 * one-sided edit to a threshold or a fallback would show two different scores
 * for one pitch, with each surface internally correct and nothing to catch the
 * disagreement.
 *
 * Both files are real ESM modules, so the fix is a plain import rather than a
 * relocation needing a new window bridge.
 */
'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..', '..', '..');
const DIR = path.join(ROOT, 'src', 'views', 'widgets');
const OWNER = path.join(DIR, 'insightsPitchScoring.mjs');
const WIDGET = path.join(DIR, 'InsightsWidget.mjs');
const FULL = path.join(DIR, 'InsightsFullWidget.mjs');

const NAMES = ['_pwSunsetMin', '_pwMinutesOfDay', '_pwNearestHourly',
  '_pitchWorstNight', '_pitchScoreFor', '_pitchDrivers'];

const ownerSrc = fs.readFileSync(OWNER, 'utf8');
const widgetSrc = fs.readFileSync(WIDGET, 'utf8');
const fullSrc = fs.readFileSync(FULL, 'utf8');

/** The scorers are declared exactly once, in the owner. */
test('none of the six scorers is declared in either surface any more', () => {
  for (const [label, src] of [['InsightsWidget', widgetSrc], ['InsightsFullWidget', fullSrc]]) {
    for (const n of NAMES) {
      assert.doesNotMatch(src, new RegExp('function\\s+' + n + '\\s*\\('),
        label + ' still declares ' + n + ' — the duplication D18 is about is back');
    }
  }
  for (const n of NAMES) {
    assert.match(ownerSrc, new RegExp('function\\s+' + n + '\\s*\\('),
      'the owner no longer declares ' + n);
  }
});

test('both surfaces import the one owner', () => {
  for (const [label, src] of [['InsightsWidget', widgetSrc], ['InsightsFullWidget', fullSrc]]) {
    assert.match(src, /from '\/js\/widgets\/insightsPitchScoring\.mjs'/,
      label + ' does not import the shared scoring owner');
    // And it imports the scorers rather than something else from it.
    for (const n of NAMES) {
      assert.match(src, new RegExp('import\\s*\\{[^}]*\\b' + n + '\\b[^}]*\\}'),
        label + ' imports the owner but not ' + n);
    }
  }
});

test('the owner exports all six, on one line and without a trailing comma', () => {
  // Not a style preference. The harnesses that load widget modules use a naive
  // `stripEsm` that deletes the word `export` and leaves the rest, so a
  // multi-line list with a trailing comma becomes `{ a, b, c, };` — a block
  // whose body is a comma expression, and a trailing comma in an expression is
  // a SyntaxError, so the whole module fails to load. Same family as the
  // `export default` trap the include pipeline's strip helper hit.
  const m = /export\s*\{([^}]*)\}/.exec(ownerSrc);
  assert.ok(m, 'the owner has no export list');
  assert.match(ownerSrc, /export\s*\{[^\n]*\};/,
    'the export list must be on ONE line, or the harnesses cannot strip it');
  assert.doesNotMatch(m[1], /,\s*$/,
    'the export list has a trailing comma, which becomes a syntax error once `export` is stripped');
  for (const n of NAMES) {
    assert.match(m[1], new RegExp('\\b' + n + '\\b'),
      n + ' is declared but not exported');
  }
});

test('the thresholds live in the owner, and the copy travels with them', () => {
  // The part that has to agree between the two surfaces. The words do not —
  // each surface owns its own dictionary — so `_pitchDrivers` takes the
  // caller's translate function rather than resolving i18n itself, which would
  // have picked one surface's dictionary for the other.
  assert.match(ownerSrc, /if\s*\(wind\s*>\s*15\)/, 'the wind threshold moved or changed');
  assert.match(ownerSrc, /if\s*\(rain\s*>\s*15\)/, 'the rain threshold moved or changed');
  assert.match(ownerSrc, /temp\s*<\s*5/, 'the cold threshold moved or changed');
  assert.match(ownerSrc, /temp\s*>\s*28/, 'the heat threshold moved or changed');
  assert.match(ownerSrc, /illum\s*>\s*65/, 'the moon threshold moved or changed');
  assert.match(ownerSrc, /function _pitchDrivers\(t,/,
    '_pitchDrivers must take the caller translate function first');
  // Both call sites pass it.
  for (const [label, src] of [['InsightsWidget', widgetSrc], ['InsightsFullWidget', fullSrc]]) {
    assert.match(src, /_pitchDrivers\(_t,/,
      label + ' does not pass its own _t to the shared scorer');
  }
});

test('the owner is a real module the build can mirror', () => {
  // The vite widget mirror copies every non-test `.mjs` out of this directory,
  // so the import resolves — but only if the file is named like its siblings.
  assert.match(ownerSrc, /^'use strict';/m, 'the owner must be a strict ES module');
  assert.ok(/insightsPitchScoring\.mjs/.test(path.basename(OWNER)));
  assert.ok(!fs.existsSync(OWNER.replace(/\.mjs$/, '.tests.js')),
    'a test file is named like the module and would shadow it in the mirror');
});
