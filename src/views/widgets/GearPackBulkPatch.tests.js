/**
 * GearPackBulkPatch.tests.js — pure rules for the open checklist's in-place
 * pack/unpack patch.
 */

'use strict';

const assert = require('node:assert/strict');
const { gearPackBulkPatchMissingSet, gearPackBulkPatchAllowed } = require('./GearPackBulkPatch.mjs');

const norm = (v) => String(v).toLowerCase();
const resolve = (list, raw) => raw + ' resolved';

const mainNoMissing = { querySelector: () => null };
const mainWithMissing = { querySelector: (sel) => (sel === '[data-gp-missing]' ? {} : null) };

assert.deepEqual(
  gearPackBulkPatchMissingSet([{ _name: 'Tent' }, { name: 'Stove' }], norm, resolve),
  { tent: true, 'tent resolved': true, stove: true, 'stove resolved': true },
  'missing names include both the raw and resolved row names');
assert.deepEqual(gearPackBulkPatchMissingSet(null, norm, resolve), {},
  'an absent missing list yields no names');

assert.equal(gearPackBulkPatchAllowed(mainWithMissing, ['Tent'], {}, norm), false,
  'a recommendation row in the canvas keeps the full canvas re-mount');
assert.equal(gearPackBulkPatchAllowed(mainNoMissing, ['Tent'], { tent: true }, norm), false,
  'a packed recommendation row keeps the full canvas re-mount');
assert.equal(gearPackBulkPatchAllowed(mainNoMissing, ['Tent'], { stove: true }, norm), true,
  'checklist rows only can repaint in place');
assert.equal(gearPackBulkPatchAllowed(mainNoMissing, [], {}, norm), false,
  'an empty subject keeps the full re-mount');
assert.equal(gearPackBulkPatchAllowed(null, ['Tent'], {}, norm), false,
  'a missing canvas keeps the full re-mount');

console.log('GearPackBulkPatch tests: 8 passed');
