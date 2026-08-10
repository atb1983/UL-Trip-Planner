'use strict';

/**
 * Unit tests for desktop/lib/url-policy.js — plain Node, no Electron.
 */

const assert = require('node:assert');
const { classify, isLoopback } = require('../lib/url-policy');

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

const OPTS = {
  appOrigin: 'https://app.tripdialed.com',
  authOrigins: ['https://accounts.google.com'],
  development: false,
};
const DEV_OPTS = Object.assign({}, OPTS, { development: true });

function decision(url, opts) {
  return classify(url, opts || OPTS).decision;
}

test('app origin itself is internal', () => {
  assert.strictEqual(decision('https://app.tripdialed.com'), 'internal');
});

test('app origin subpaths are internal', () => {
  assert.strictEqual(decision('https://app.tripdialed.com/designer'), 'internal');
  assert.strictEqual(decision('https://app.tripdialed.com/api/auth/csrf'), 'internal');
});

test('exact origin match: www and subdomains are NOT internal', () => {
  assert.strictEqual(decision('https://www.tripdialed.com'), 'external');
  assert.strictEqual(decision('https://evil.tripdialed.com'), 'external');
  assert.strictEqual(decision('https://app.tripdialed.com.evil.example'), 'external');
});

test('http variant of the app origin is NOT internal (protocol is part of origin)', () => {
  assert.strictEqual(decision('http://app.tripdialed.com'), 'external');
});

test('auth provider (Google) is internal for the sign-in flow', () => {
  assert.strictEqual(decision('https://accounts.google.com/o/oauth2/auth'), 'internal');
});

test('other https origins are external (safe for the OS browser)', () => {
  assert.strictEqual(decision('https://example.com/page'), 'external');
  assert.strictEqual(decision('https://tile.openstreetmap.org/10/500/391.png'), 'external');
});

test('file: scheme is blocked', () => {
  assert.strictEqual(decision('file:///etc/passwd'), 'block');
});

test('javascript: scheme is blocked', () => {
  assert.strictEqual(decision('javascript:alert(1)'), 'block');
});

test('data: and blob: schemes are blocked as navigation targets', () => {
  assert.strictEqual(decision('data:text/html,<script>1</script>'), 'block');
  assert.strictEqual(decision('blob:https://app.tripdialed.com/abc'), 'block');
});

test('custom schemes (shell:, smb:, mailto:) are blocked', () => {
  assert.strictEqual(decision('shell:openFolder'), 'block');
  assert.strictEqual(decision('mailto:a@b.com'), 'block');
});

test('unparsable input is blocked', () => {
  assert.strictEqual(decision(''), 'block');
  assert.strictEqual(decision('not a url'), 'block');
});

test('development mode allows localhost loopback (dev server)', () => {
  assert.strictEqual(decision('http://localhost:5173', DEV_OPTS), 'internal');
  assert.strictEqual(decision('http://127.0.0.1:4000/oauth/callback', DEV_OPTS), 'internal');
});

test('production mode treats loopback as external http', () => {
  assert.strictEqual(decision('http://localhost:5173', OPTS), 'external');
});

test('isLoopback detects localhost/127.0.0.1/::1', () => {
  assert.strictEqual(isLoopback(new URL('http://localhost:3000')), true);
  assert.strictEqual(isLoopback(new URL('http://127.0.0.1:3000')), true);
  assert.strictEqual(isLoopback(new URL('https://example.com')), false);
});

console.log('\n' + passed + ' passed · ' + failed + ' failed');
process.exit(failed === 0 ? 0 : 1);
