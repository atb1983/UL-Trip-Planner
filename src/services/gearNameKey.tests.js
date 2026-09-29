/**
 * gearNameKey.tests.js — the ONE gear-name normalizer (audit D8, PR-SEP-1).
 *
 * Three private implementations used to answer "do I already own this?" and
 * disagreed on any name with a separator: the closet keyed "Sea to Summit" as
 * "sea to summit" and GearPackCore as "seatosummit", so the two surfaces could
 * return OPPOSITE answers for the same item.
 *
 * Two properties are load-bearing and are pinned apart from the rest:
 *
 *   1. `normGearName` output is FROZEN. `td_gear_checklist` is keyed by the name
 *      an item was packed under and compared through this normalization, so any
 *      change to it re-keys every user's stored packed state. The seam exists so
 *      the closet can JOIN the pack's rule, not so the pack's rule can move.
 *   2. The strip-everything rule is the stricter one, so it can only find MORE
 *      duplicates and never fewer — and the failure that costs data (a create or
 *      rename overwriting an existing item) lives on the "not found" side.
 */
'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..', '..');
const SEAM = path.join(ROOT, 'src', 'services', 'gearNameKey.mjs');

// Load the module source as a module (it is ESM; strip the export keywords the
// same way the sandbox harness does) so the assertions run the REAL functions.
const src = fs.readFileSync(SEAM, 'utf8')
  .replace(/^\s*import\s+[^;]+;\s*$/gm, '')
  .replace(/^\s*export\s+default\s+/gm, 'void ')
  .replace(/^\s*export\s+/gm, '');
// Stripping the `export` keywords turns the declarations into plain functions in
// the wrapper's scope, so they are read off its RETURN value rather than off
// `module.exports` (which nothing assigns to any more).
const api = new Function('module', 'exports', 'window',
  src + '; return { normGearName: normGearName, stemGearName: stemGearName, isSameGearName: isSameGearName };'
)({ exports: {} }, {}, undefined);
const { normGearName, stemGearName, isSameGearName } = api;

test('the canonical key is byte-identical to the frozen GearPackCore rule', () => {
  // The exact expression it replaced. If this ever fails, stored packed-state
  // keys have been re-keyed for every user.
  const previous = function (n) {
    return String(n || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  };
  const corpus = [
    'Puffy Jacket', 'Puffy Jacket 🧥', 'Sea to Summit', 'Sea-To-Summit',
    'Rain Shell V2', 'MAT_Pro', 'Black Diamond Dawn Patrol 55L',
    'Wool Socks (3-pack)', 'carabinière', '', null, undefined, 0,
    'Osprey Atmos LTX 65', 'SILVA Stance Headlamp',
  ];
  for (const n of corpus) {
    assert.equal(normGearName(n), previous(n),
      'normGearName(' + JSON.stringify(n) + ') must match the previous rule exactly');
  }
});

test('the closet and the pack now key a separator-bearing name IDENTICALLY', () => {
  // The D8 disagreement, stated as the fix: every pair below used to key
  // differently between the two surfaces.
  const pairs = [
    ['Sea to Summit', 'Sea-to-Summit'],
    ['Rain Shell', 'rain  shell'],
    ['Black Diamond Dawn Patrol 55L', 'Black-Diamond Dawn Patrol 55 L'],
    ['Puffy Jacket 🧥', 'Puffy Jacket'],
  ];
  for (const [a, b] of pairs) {
    assert.equal(normGearName(a), normGearName(b),
      JSON.stringify(a) + ' and ' + JSON.stringify(b) + ' are one item and must key alike');
  }
});

test('the version/model stem strips noise but never empties a name', () => {
  assert.equal(stemGearName('Rain Shell V2'), 'rainshell');
  assert.equal(stemGearName('Rain Shell mk3'), 'rainshell');
  assert.equal(stemGearName('Osprey Atmos 65'), 'ospreyatmos');
  // A name that is ENTIRELY version noise must not collapse to '' — that would
  // make every noise-named item match every other one, so it falls back to the
  // plain key. A genuinely EMPTY name is a different case and stays empty, or
  // every unnamed item would become a duplicate of every other unnamed one.
  assert.equal(stemGearName('V2'), 'v2', 'an all-noise name keeps its plain key');
  assert.equal(stemGearName('2.5'), '25', 'a bare number keeps its plain key');
  assert.equal(stemGearName(''), '', 'an empty name stays empty — nothing to compare');
  assert.equal(stemGearName(null), '');
});

test('isSameGearName answers the ownership question both ways round', () => {
  assert.equal(isSameGearName('Sea to Summit', 'sea-to-summit'), true);
  assert.equal(isSameGearName('Rain Shell V2', 'Rain Shell'), true);
  assert.equal(isSameGearName('Rain Shell', 'Wind Shell'), false);
  // An empty name owns nothing, and matches nothing - the guard that stops an
  // unnamed create from being reported as a duplicate of every other.
  assert.equal(isSameGearName('', 'Rain Shell'), false);
  assert.equal(isSameGearName(null, undefined), false);
});

test('BOTH consumers delegate to the seam (one judgement, not three)', () => {
  const core = fs.readFileSync(path.join(ROOT, 'src', 'views', 'widgets', 'GearPackCore.mjs'), 'utf8');
  const closet = fs.readFileSync(path.join(ROOT, 'src', 'panels', 'GearClosetPanel.mjs'), 'utf8');
  for (const [name, srcText] of [['GearPackCore', core], ['GearClosetPanel', closet]]) {
    assert.ok(
      /window\.GearNameKey/.test(srcText) && /(normGearName|stemGearName)/.test(srcText),
      name + ' reads the shared seam rather than deciding normalisation for itself',
    );
  }
  // And the closet must not keep a SECOND, private implementation of the rule.
  const privateCopy = /function _normItemName\(s\)\s*\{\s*return String\(s \|\| ''\)\.toLowerCase\(\)\.replace\(\/\[\^a-z0-9\]/.test(closet);
  assert.equal(privateCopy, false,
    'the closet keeps only the load-order fallback, not a live second opinion');
});
