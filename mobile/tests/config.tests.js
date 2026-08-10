'use strict';

/**
 * Unit tests for mobile/config.js — plain Node, no Capacitor.
 */

const assert = require('node:assert');

// Load config with a fresh module per test to isolate process.env.
function loadConfig() {
  delete require.cache[require.resolve('../config')];
  return require('../config');
}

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

test('mode defaults to production', () => {
  delete process.env.TD_MOBILE_MODE;
  assert.strictEqual(loadConfig().mode(), 'production');
});

test('mode accepts production/staging/development', () => {
  process.env.TD_MOBILE_MODE = 'staging';
  assert.strictEqual(loadConfig().mode(), 'staging');
  process.env.TD_MOBILE_MODE = 'development';
  assert.strictEqual(loadConfig().mode(), 'development');
  process.env.TD_MOBILE_MODE = 'garbage';
  assert.strictEqual(loadConfig().mode(), 'production', 'unknown mode falls back to production');
});

test('apiOrigin defaults to the documented hosted deployment', () => {
  delete process.env.TD_MOBILE_API_ORIGIN;
  const cfg = loadConfig();
  assert.strictEqual(cfg.apiOrigin(), cfg.DEFAULT_API_ORIGIN);
  assert.ok(/^https:\/\//.test(cfg.apiOrigin()), 'default origin is HTTPS');
});

test('apiOrigin honors the TD_MOBILE_API_ORIGIN override and trims trailing slashes', () => {
  process.env.TD_MOBILE_API_ORIGIN = 'https://staging.example.com/';
  assert.strictEqual(loadConfig().apiOrigin(), 'https://staging.example.com');
  delete process.env.TD_MOBILE_API_ORIGIN;
});

test('allowedOrigins contains exactly the API origin', () => {
  process.env.TD_MOBILE_API_ORIGIN = 'https://app.example.com';
  const cfg = loadConfig();
  assert.deepStrictEqual(cfg.allowedOrigins(), ['https://app.example.com']);
  delete process.env.TD_MOBILE_API_ORIGIN;
});

test('isDevelopment / isStaging follow mode', () => {
  process.env.TD_MOBILE_MODE = 'development';
  const dev = loadConfig();
  assert.strictEqual(dev.isDevelopment(), true);
  assert.strictEqual(dev.isStaging(), false);
  process.env.TD_MOBILE_MODE = 'staging';
  const stg = loadConfig();
  assert.strictEqual(stg.isStaging(), true);
  assert.strictEqual(stg.isDevelopment(), false);
  delete process.env.TD_MOBILE_MODE;
});

test('config module holds no credential values and reads no secret env vars', () => {
  const src = require('fs').readFileSync(require.resolve('../config'), 'utf8');
  assert.ok(!/TD_MOBILE_(API_KEY|SECRET|PASSWORD|TOKEN)/.test(src),
    'no secret-shaped env vars are read');
  assert.ok(!/sk-|Bearer\s|api[_-]?key\s*[:=]/.test(src),
    'no credential-shaped literals are present');
});

console.log('\n' + passed + ' passed · ' + failed + ' failed');
process.exit(failed === 0 ? 0 : 1);
