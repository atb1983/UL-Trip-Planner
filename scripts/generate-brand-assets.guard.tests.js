'use strict';

/**
 * A Node-only host must still be able to build.
 *
 * Render's npm build ran this script inside a Python environment with no
 * cairosvg, and the build failed even though every rendered PNG is committed.
 * The script now keeps those PNGs and still writes the favicon data-URI.
 */

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const source = fs.readFileSync(path.join(__dirname, 'generate-brand-assets.py'), 'utf8');

test('the six rendered PNGs are the fallback contract', () => {
  for (const name of [
    'favicon-16x16.png', 'favicon-32x32.png', 'apple-touch-icon.png',
    'android-chrome-192x192.png', 'android-chrome-512x512.png', 'og-image.png',
  ]) {
    assert.ok(source.includes('"' + name + '"'), name + ' is listed');
  }
});

test('a missing cairosvg is not fatal when the committed PNGs exist', () => {
  assert.ok(/committed_pngs_present\(\)/.test(source), 'the fallback checks the committed files');
  assert.ok(/cairosvg unavailable — keeping the committed PNG assets/.test(source), 'and says so');
});

test('it still fails when there is genuinely nothing to ship', () => {
  assert.ok(/committed PNG assets are missing/.test(source), 'missing assets with no cairosvg is an error');
});

test('the data-URI step does not depend on cairosvg', () => {
  const start = source.indexOf('def write_data_uri');
  const end = source.indexOf('def main');
  const body = source.slice(start, end);
  assert.ok(start !== -1 && end > start, 'write_data_uri exists');
  assert.ok(!/cairosvg/.test(body), 'no cairosvg import in the stdlib-only step');
});

test('both the venv failure and the explicit skip fall back', () => {
  assert.ok(/except Exception as e:/.test(source), 'venv/pip failures are caught');
  assert.ok(/TD_SKIP_ASSET_GENERATION/.test(source), 'an explicit skip exists');
});
