/**
 * Config.activities.tests.js — the app's ONE activity order.
 *
 * "the activity order across the app should be, walk, hike, cycling, running"
 * (user request). UNIFIED_ACTIVITIES is the catalog every ordered surface
 * reads (Preferences, PluginsManager, ActivitiesConfigPanel, import pickers),
 * so its array order IS the product order. A source pin is the right layer
 * here: this is a constant's declared order, not runtime behaviour.
 *
 * Run: node src/utils/Config.activities.tests.js
 */
'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const CONFIG = fs.readFileSync(path.join(__dirname, 'Config.mjs'), 'utf8');
const SAVED_ROUTES = fs.readFileSync(path.join(__dirname, '..', 'panels', 'SavedRoutesPanel.mjs'), 'utf8');
const GEAR_EDIT = fs.readFileSync(path.join(__dirname, '..', 'components', 'GearEditDialog.html'), 'utf8');

function canonicalValues(src) {
  const block = /UNIFIED_ACTIVITIES = \[([\s\S]*?)\n\];/.exec(src);
  assert.ok(block, 'UNIFIED_ACTIVITIES must stay a literal array');
  return [...block[1].matchAll(/value: '([a-z]+)'/g)].map((m) => m[1]);
}

test('the canonical catalog lists Walk, Hike, Cycling, Running', () => {
  assert.deepEqual(canonicalValues(CONFIG), ['walk', 'hike', 'cycle', 'run'],
    'UNIFIED_ACTIVITIES order is the order every activity surface renders');
});

test('the saved-route filter chips follow the same order', () => {
  const block = /var ACTIVITY_ORDER = \[([^\]]*)\]/.exec(SAVED_ROUTES);
  assert.ok(block, 'SavedRoutesPanel must keep its ACTIVITY_ORDER array');
  const order = [...block[1].matchAll(/'([a-z]+)'/g)].map((m) => m[1]);
  assert.deepEqual(order, ['walking', 'hiking', 'cycling', 'running'],
    'the route vocabulary follows walk, hike, cycling, running too');
});

test('the gear edit dialog offers its activity pills in the same order', () => {
  const block = /const GEAR_ACT_ORDER = \[([^\]]*)\]/.exec(GEAR_EDIT);
  assert.ok(block, 'GearEditDialog must keep its GEAR_ACT_ORDER array');
  const order = [...block[1].matchAll(/'([a-z]+)'/g)].map((m) => m[1]);
  assert.deepEqual(order, ['walk', 'hiking', 'cycling', 'running'],
    'the gear activity pills follow walk, hike, cycling, running');
});
