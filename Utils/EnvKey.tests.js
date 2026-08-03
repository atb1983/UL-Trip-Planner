/**
 * Utils/EnvKey.tests.js — PR-R5.2
 * Tests for getApiKey: user-key resolution, developer priority, fallbacks.
 */
import { getApiKey } from './EnvKey.mjs';

const assert = (condition, message) => {
  if (!condition) {
    console.error('Utils/EnvKey.tests.js FAILED:', message);
    process.exit(1);
  }
};

// Helper: set up globals, run test, then fully restore.
function withGlobals(mocks, fn) {
  const savedEnv = { ...process.env };
  const savedUser = globalThis.currentUser;

  // Remove all env keys, then set only the mock ones
  for (const k of Object.keys(process.env)) delete process.env[k];
  if (mocks.env) Object.assign(process.env, mocks.env);

  globalThis.currentUser = mocks.user !== undefined ? mocks.user : undefined;

  try {
    fn();
  } finally {
    // Full restore
    for (const k of Object.keys(process.env)) delete process.env[k];
    Object.assign(process.env, savedEnv);
    globalThis.currentUser = savedUser;
  }
}

// ── Non-developer with saved key returns user key ───────────────────
(function () {
  withGlobals({
    user: { apiKeys: { openweather: 'user-key-123' }, isDeveloper: false },
    env: {}
  }, () => {
    const result = getApiKey('OPENWEATHER_KEY');
    assert(result === 'user-key-123', 'non-dev returns user key: "' + result + '"');
  });
})();

// ── Developer with env var returns env var first ────────────────────
(function () {
  withGlobals({
    user: { apiKeys: { openweather: 'user-key-123' }, isDeveloper: true },
    env: { OPENWEATHER_KEY: 'env-key-456' }
  }, () => {
    const result = getApiKey('OPENWEATHER_KEY');
    assert(result === 'env-key-456', 'dev returns env var before user key: "' + result + '"');
  });
})();

// ── Developer with empty env var falls back to user key ─────────────
(function () {
  withGlobals({
    user: { apiKeys: { openweather: 'user-key-123' }, isDeveloper: true },
    env: { OPENWEATHER_KEY: '' }
  }, () => {
    const result = getApiKey('OPENWEATHER_KEY');
    assert(result === 'user-key-123', 'dev with empty env falls back to user key: "' + result + '"');
  });
})();

// ── No user, no env → empty string for mapped key ───────────────────
(function () {
  withGlobals({
    user: null,
    env: {}
  }, () => {
    const result = getApiKey('OPENWEATHER_KEY');
    assert(result === '', 'no user and no env returns empty string: "' + result + '"');
  });
})();

// ── Non-mapped key returns env var directly ─────────────────────────
(function () {
  withGlobals({
    user: null,
    env: { SOME_OTHER_KEY: 'other-val' }
  }, () => {
    const result = getApiKey('SOME_OTHER_KEY');
    assert(result === 'other-val', 'non-mapped key returns env directly: "' + result + '"');
  });
})();

// ── Non-mapped key with no env → empty string ───────────────────────
(function () {
  withGlobals({
    user: null,
    env: {}
  }, () => {
    const result = getApiKey('SOME_OTHER_KEY');
    assert(result === '', 'non-mapped key with no env returns empty string: "' + result + '"');
  });
})();

// ── NASA_API_KEY maps to nasa user key ──────────────────────────────
(function () {
  withGlobals({
    user: { apiKeys: { nasa: 'nasa-key' }, isDeveloper: false },
    env: {}
  }, () => {
    const result = getApiKey('NASA_API_KEY');
    assert(result === 'nasa-key', 'NASA_API_KEY maps to nasa: "' + result + '"');
  });
})();

// ── IPGEOLOCATION_KEY maps to ipgeolocation user key ────────────────
(function () {
  withGlobals({
    user: { apiKeys: { ipgeolocation: 'ip-key' }, isDeveloper: false },
    env: {}
  }, () => {
    const result = getApiKey('IPGEOLOCATION_KEY');
    assert(result === 'ip-key', 'IPGEOLOCATION_KEY maps to ipgeolocation: "' + result + '"');
  });
})();

// ── Env var normalize: trimming ─────────────────────────────────────
(function () {
  withGlobals({
    user: null,
    env: { SOME_KEY: '  spaced-value  ' }
  }, () => {
    const result = getApiKey('SOME_KEY');
    assert(result === 'spaced-value', 'env var is trimmed: "' + result + '"');
  });
})();

// ── Env var normalize: quoted ───────────────────────────────────────
(function () {
  withGlobals({
    user: null,
    env: { SOME_KEY: '"quoted-value"' }
  }, () => {
    const result = getApiKey('SOME_KEY');
    assert(result === 'quoted-value', 'quoted env var stripped: "' + result + '"');
  });
})();

// ── Env var normalize: single-quoted ────────────────────────────────
(function () {
  withGlobals({
    user: null,
    env: { SOME_KEY: "'single-quoted'" }
  }, () => {
    const result = getApiKey('SOME_KEY');
    assert(result === 'single-quoted', 'single-quoted env var stripped: "' + result + '"');
  });
})();

// ── Env var normalize: trailing semicolon ───────────────────────────
(function () {
  withGlobals({
    user: null,
    env: { SOME_KEY: 'my-key;' }
  }, () => {
    const result = getApiKey('SOME_KEY');
    assert(result === 'my-key', 'trailing semicolon stripped: "' + result + '"');
  });
})();

// ── No user object at all → empty for mapped keys ──────────────────
(function () {
  withGlobals({
    user: undefined,
    env: {}
  }, () => {
    const result = getApiKey('OPENWEATHER_KEY');
    assert(result === '', 'no user object returns empty string: "' + result + '"');
  });
})();

// ── Developer with env but no user key → env wins ───────────────────
(function () {
  withGlobals({
    user: { isDeveloper: true },
    env: { OPENWEATHER_KEY: 'dev-env-key' }
  }, () => {
    const result = getApiKey('OPENWEATHER_KEY');
    assert(result === 'dev-env-key', 'dev with env but no apiKeys returns env: "' + result + '"');
  });
})();

console.log('Utils/EnvKey.tests.js: all tests passed');
