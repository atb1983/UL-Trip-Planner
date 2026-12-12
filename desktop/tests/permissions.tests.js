'use strict';

/**
 * Unit tests for desktop/lib/permissions.js — plain Node, no Electron.
 */

const assert = require('node:assert');
const { decide, ALLOWED_ON_ORIGIN } = require('../lib/permissions');

let passed = 0;
let failed = 0;

function test(name, fn) {
  try {
    fn();
    passed += 1;
    console.log('  ✓ ' + name);
  } catch (err) {
    failed += 1;
    console.error('  ✗ ' + name + '\n    ' + err.message);
  }
}

const OPTS = { appOrigin: 'https://app.tripdialed.com' };

test('geolocation is allowed on the approved origin', () => {
  assert.strictEqual(decide('geolocation', 'https://app.tripdialed.com', OPTS), true);
});

test('geolocation is allowed on approved-origin subpaths', () => {
  assert.strictEqual(decide('geolocation', 'https://app.tripdialed.com/designer', OPTS), true);
});

test('geolocation is denied on any other origin', () => {
  assert.strictEqual(decide('geolocation', 'https://evil.tripdialed.com', OPTS), false);
  assert.strictEqual(decide('geolocation', 'https://accounts.google.com', OPTS), false);
  assert.strictEqual(decide('geolocation', 'https://example.com', OPTS), false);
});

test('notifications and clipboard write are allowed on the approved origin', () => {
  assert.strictEqual(decide('notifications', 'https://app.tripdialed.com', OPTS), true);
  assert.strictEqual(decide('clipboard-sanitized-write', 'https://app.tripdialed.com', OPTS), true);
  assert.strictEqual(decide('fullscreen', 'https://app.tripdialed.com', OPTS), true);
});

test('sensitive permissions are always denied, even on the approved origin', () => {
  assert.strictEqual(decide('media', 'https://app.tripdialed.com', OPTS), false);
  assert.strictEqual(decide('camera', 'https://app.tripdialed.com', OPTS), false);
  assert.strictEqual(decide('microphone', 'https://app.tripdialed.com', OPTS), false);
  assert.strictEqual(decide('openExternal', 'https://app.tripdialed.com', OPTS), false);
  assert.strictEqual(decide('midiSysex', 'https://app.tripdialed.com', OPTS), false);
});

test('bare origin strings are accepted (permission check handler passes origins)', () => {
  assert.strictEqual(decide('geolocation', 'app.tripdialed.com', OPTS), true);
});

test('unparsable requesting URLs are denied', () => {
  assert.strictEqual(decide('geolocation', '', OPTS), false);
  assert.strictEqual(decide('geolocation', '::not-a-url', OPTS), false);
});

test('allowlist exposes only the documented permission types', () => {
  const list = Array.from(ALLOWED_ON_ORIGIN).sort();
  assert.deepStrictEqual(list, [
    'clipboard-sanitized-write',
    'fullscreen',
    'geolocation',
    'notifications',
  ]);
});

test('local bundled file:// is allowed only when local bundle mode is enabled', () => {
  assert.strictEqual(decide('geolocation', 'file:///Users/alex/app/public/index.html', OPTS), false);
  assert.strictEqual(decide('geolocation', 'file:///Users/alex/app/public/index.html', Object.assign({}, OPTS, { allowLocalBundle: true })), true);
  assert.strictEqual(decide('notifications', 'file:///Users/alex/app/public/index.html', Object.assign({}, OPTS, { allowLocalBundle: true })), true);
  assert.strictEqual(decide('camera', 'file:///Users/alex/app/public/index.html', Object.assign({}, OPTS, { allowLocalBundle: true })), false);
});

console.log('\n' + passed + ' passed · ' + failed + ' failed');
process.exit(failed === 0 ? 0 : 1);
