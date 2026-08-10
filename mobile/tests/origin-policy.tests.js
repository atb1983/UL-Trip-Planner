'use strict';

/**
 * Unit tests for mobile/lib/origin-policy.js — plain Node, no Capacitor.
 */

const assert = require('node:assert');
const { classify, isLoopback, normalizePath, isAllowedDeepLink } = require('../lib/origin-policy');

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
  allowedOrigins: ['https://accounts.google.com'],
  development: false,
};
const DEV_OPTS = Object.assign({}, OPTS, { development: true });

function decision(url, opts) {
  return classify(url, opts || OPTS).decision;
}

// ── classify() ───────────────────────────────────────────────────────

test('app origin itself + subpaths are internal', () => {
  assert.strictEqual(decision('https://app.tripdialed.com'), 'internal');
  assert.strictEqual(decision('https://app.tripdialed.com/api/auth/csrf'), 'internal');
});

test('subdomains are NOT internal (exact origin match)', () => {
  assert.strictEqual(decision('https://www.tripdialed.com'), 'external');
  assert.strictEqual(decision('https://app.tripdialed.com.evil.example'), 'external');
});

test('http variant of the app origin is NOT internal', () => {
  assert.strictEqual(decision('http://app.tripdialed.com'), 'external');
});

test('allowlisted origins (auth providers) are internal', () => {
  assert.strictEqual(decision('https://accounts.google.com/o/oauth2/auth'), 'internal');
});

test('other https origins are external', () => {
  assert.strictEqual(decision('https://tile.openstreetmap.org/10/500/391.png'), 'external');
});

test('non-http schemes are blocked', () => {
  assert.strictEqual(decision('javascript:alert(1)'), 'block');
  assert.strictEqual(decision('file:///etc/passwd'), 'block');
  assert.strictEqual(decision('mailto:a@b.com'), 'block');
  assert.strictEqual(decision('data:text/html,<script>1</script>'), 'block');
});

test('unparsable input is blocked', () => {
  assert.strictEqual(decision(''), 'block');
  assert.strictEqual(decision('not a url'), 'block');
});

test('development mode allows localhost loopback only', () => {
  assert.strictEqual(decision('http://localhost:3000', DEV_OPTS), 'internal');
  assert.strictEqual(decision('http://127.0.0.1:4000', DEV_OPTS), 'internal');
  assert.strictEqual(decision('http://localhost:3000', OPTS), 'external');
});

test('isLoopback detects localhost/127.0.0.1/::1', () => {
  assert.strictEqual(isLoopback(new URL('http://localhost:3000')), true);
  assert.strictEqual(isLoopback(new URL('http://127.0.0.1:3000')), true);
  assert.strictEqual(isLoopback(new URL('https://example.com')), false);
});

// ── normalizePath() ──────────────────────────────────────────────────

test('normalizePath accepts plain absolute paths', () => {
  assert.strictEqual(normalizePath('/trip/123'), '/trip/123');
  assert.strictEqual(normalizePath('trip/123'), '/trip/123', 'leading slash is added');
});

test('normalizePath rejects traversal, backslashes, schemes, empty', () => {
  assert.strictEqual(normalizePath('/../etc/passwd'), null);
  assert.strictEqual(normalizePath('..'), null);
  assert.strictEqual(normalizePath('/a/../b'), null);
  assert.strictEqual(normalizePath('/a\\b'), null);
  assert.strictEqual(normalizePath('https://evil.example'), null);
  assert.strictEqual(normalizePath(''), null);
  assert.strictEqual(normalizePath('//evil'), null);
});

// ── isAllowedDeepLink() ──────────────────────────────────────────────

test('default allowlist admits only the app root', () => {
  assert.strictEqual(isAllowedDeepLink('/'), true);
  assert.strictEqual(isAllowedDeepLink('/trip/123'), false, 'unregistered routes are denied by default');
  assert.strictEqual(isAllowedDeepLink('/locations/1'), false);
});

test('registered prefixes match on path-segment boundaries only', () => {
  const opts = { deepLinks: ['/trip', '/location'] };
  assert.strictEqual(isAllowedDeepLink('/trip/123', opts), true);
  assert.strictEqual(isAllowedDeepLink('/trip', opts), true);
  assert.strictEqual(isAllowedDeepLink('/location/42/edit', opts), true);
  assert.strictEqual(isAllowedDeepLink('/trips/123', opts), false, "'/trip' must not match '/trips'");
  assert.strictEqual(isAllowedDeepLink('/trip-evil', opts), false);
});

test('deep-link input is normalized before matching', () => {
  const opts = { deepLinks: ['/trip'] };
  assert.strictEqual(isAllowedDeepLink('trip/123', opts), true, 'missing leading slash is normalized');
  assert.strictEqual(isAllowedDeepLink('/../etc/passwd', opts), false);
  assert.strictEqual(isAllowedDeepLink('https://evil.example/trip', opts), false);
});

test('deep links reject arbitrary external origins (no host confusion)', () => {
  const opts = { deepLinks: ['/trip'] };
  assert.strictEqual(isAllowedDeepLink('//evil.example/trip', opts), false);
});

console.log('\n' + passed + ' passed · ' + failed + ' failed');
process.exit(failed === 0 ? 0 : 1);
