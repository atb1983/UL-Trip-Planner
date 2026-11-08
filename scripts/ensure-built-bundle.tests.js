'use strict';

/**
 * The prestart guard is the difference between a deploy that fails with the
 * Build Command named and one that serves the maintenance page forever.
 */

const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

test('only a real bundle counts as usable', async () => {
  const mod = await import(path.join(__dirname, 'ensure-built-bundle.mjs'));
  assert.equal(mod.MIN_BUNDLE_BYTES, 1024);
  assert.equal(mod.bundleIsUsable(0), false);
  assert.equal(mod.bundleIsUsable(1023), false);
  assert.equal(mod.bundleIsUsable(1024), true);
  assert.equal(mod.bundleIsUsable(Number.NaN), false);
  assert.equal(mod.bundleBytes(path.join(__dirname, '__no-such-bundle__.html')), 0);
});

test('prestart is wired into npm start', async () => {
  const pkg = require(path.join(__dirname, '..', 'package.json'));
  assert.equal(pkg.scripts.prestart, 'node scripts/ensure-built-bundle.mjs');
});
