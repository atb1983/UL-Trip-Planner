/**
 * Utils/EnvKey.tests.js — PR-R5.2 (updated for PR-A4)
 * Tests for getApiKey: user-key resolution, developer priority, fallbacks.
 *
 * PR-A4 retired the `globalThis.currentUser` mirror. Per-request users are
 * bound through the AsyncLocalStorage bridge (server/user-context.js
 * runWithUser), exactly as the /api/rpc dispatcher does — the mirror is
 * never planted or read.
 */
import { getApiKey } from './EnvKey.mjs';
import { runWithUser } from '../server/user-context.js';

const assert = (condition, message) => {
  if (!condition) {
    console.error('Utils/EnvKey.tests.js FAILED:', message);
    process.exit(1);
  }
};

// Helper: run `fn` with the given env + ALS-bound user, then fully restore.
function withContext(mocks, fn) {
  const savedEnv = { ...process.env };

  // Remove all env keys, then set only the mock ones
  for (const k of Object.keys(process.env)) delete process.env[k];
  if (mocks.env) Object.assign(process.env, mocks.env);

  try {
    // Bind the user through the ALS store (the PR-A4 identity contract) —
    // not through the retired globalThis.currentUser mirror.
    return runWithUser(mocks.user !== undefined ? mocks.user : null, () => {
      fn();
    });
  } finally {
    // Full restore
    for (const k of Object.keys(process.env)) delete process.env[k];
    Object.assign(process.env, savedEnv);
  }
}

// ── Non-developer with saved key returns user key ───────────────────
(function () {
  withContext({
    user: { apiKeys: { openweather: 'user-key-123' }, isDeveloper: false },
    env: {}
  }, () => {
    const result = getApiKey('OPENWEATHER_KEY');
    assert(result === 'user-key-123', 'non-dev returns user key: "' + result + '"');
  });
})();

// ── Developer with env var returns env var first ────────────────────
(function () {
  withContext({
    user: { apiKeys: { openweather: 'user-key-123' }, isDeveloper: true },
    env: { OPENWEATHER_KEY: 'env-key-456' }
  }, () => {
    const result = getApiKey('OPENWEATHER_KEY');
    assert(result === 'env-key-456', 'dev returns env var before user key: "' + result + '"');
  });
})();

// ── Developer with empty env var falls back to user key ─────────────
(function () {
  withContext({
    user: { apiKeys: { openweather: 'user-key-123' }, isDeveloper: true },
    env: { OPENWEATHER_KEY: '' }
  }, () => {
    const result = getApiKey('OPENWEATHER_KEY');
    assert(result === 'user-key-123', 'dev with empty env falls back to user key: "' + result + '"');
  });
})();

// ── No user, no env → empty string for mapped key ───────────────────
(function () {
  withContext({
    user: null,
    env: {}
  }, () => {
    const result = getApiKey('OPENWEATHER_KEY');
    assert(result === '', 'no user and no env returns empty string: "' + result + '"');
  });
})();

// ── Non-mapped key returns env var directly ─────────────────────────
(function () {
  withContext({
    user: null,
    env: { SOME_OTHER_KEY: 'other-val' }
  }, () => {
    const result = getApiKey('SOME_OTHER_KEY');
    assert(result === 'other-val', 'non-mapped key returns env directly: "' + result + '"');
  });
})();

// ── Non-mapped key with no env → empty string ───────────────────────
(function () {
  withContext({
    user: null,
    env: {}
  }, () => {
    const result = getApiKey('SOME_OTHER_KEY');
    assert(result === '', 'non-mapped key with no env returns empty string: "' + result + '"');
  });
})();

// ── NASA_API_KEY maps to nasa user key ──────────────────────────────
(function () {
  withContext({
    user: { apiKeys: { nasa: 'nasa-key' }, isDeveloper: false },
    env: {}
  }, () => {
    const result = getApiKey('NASA_API_KEY');
    assert(result === 'nasa-key', 'NASA_API_KEY maps to nasa: "' + result + '"');
  });
})();

// ── IPGEOLOCATION_KEY maps to ipgeolocation user key ────────────────
(function () {
  withContext({
    user: { apiKeys: { ipgeolocation: 'ip-key' }, isDeveloper: false },
    env: {}
  }, () => {
    const result = getApiKey('IPGEOLOCATION_KEY');
    assert(result === 'ip-key', 'IPGEOLOCATION_KEY maps to ipgeolocation: "' + result + '"');
  });
})();

// ── Env var normalize: trimming ─────────────────────────────────────
(function () {
  withContext({
    user: null,
    env: { SOME_KEY: '  spaced-value  ' }
  }, () => {
    const result = getApiKey('SOME_KEY');
    assert(result === 'spaced-value', 'env var is trimmed: "' + result + '"');
  });
})();

// ── Env var normalize: quoted ───────────────────────────────────────
(function () {
  withContext({
    user: null,
    env: { SOME_KEY: '"quoted-value"' }
  }, () => {
    const result = getApiKey('SOME_KEY');
    assert(result === 'quoted-value', 'quoted env var stripped: "' + result + '"');
  });
})();

// ── Env var normalize: single-quoted ────────────────────────────────
(function () {
  withContext({
    user: null,
    env: { SOME_KEY: "'single-quoted'" }
  }, () => {
    const result = getApiKey('SOME_KEY');
    assert(result === 'single-quoted', 'single-quoted env var stripped: "' + result + '"');
  });
})();

// ── Env var normalize: trailing semicolon ───────────────────────────
(function () {
  withContext({
    user: null,
    env: { SOME_KEY: 'my-key;' }
  }, () => {
    const result = getApiKey('SOME_KEY');
    assert(result === 'my-key', 'trailing semicolon stripped: "' + result + '"');
  });
})();

// ── No user object at all → empty for mapped keys ──────────────────
(function () {
  withContext({
    user: undefined,
    env: {}
  }, () => {
    const result = getApiKey('OPENWEATHER_KEY');
    assert(result === '', 'no user object returns empty string: "' + result + '"');
  });
})();

// ── Developer with env but no user key → env wins ───────────────────
(function () {
  withContext({
    user: { isDeveloper: true },
    env: { OPENWEATHER_KEY: 'dev-env-key' }
  }, () => {
    const result = getApiKey('OPENWEATHER_KEY');
    assert(result === 'dev-env-key', 'dev with env but no apiKeys returns env: "' + result + '"');
  });
})();

console.log('Utils/EnvKey.tests.js: all tests passed');
