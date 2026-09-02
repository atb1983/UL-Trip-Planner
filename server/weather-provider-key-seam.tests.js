'use strict';

/**
 * server/weather-provider-key-seam.tests.js — regression: the live weather
 * provider must resolve the request user's stored OpenWeather key.
 *
 * Symptom it pins: OpenWeatherMapProvider reads its API key via
 * `globalThis.getApiKey` — a delegation seam that nothing installed after
 * the GAS-shim era, so the provider was ALWAYS `disabled` server-side and
 * every 'live' weather RPC silently returned scenario-shaped mock data to
 * users who HAVE a stored key (the widget badge said "Live data" while the
 * content was mock — a real user report). server.js now installs
 * Utils/EnvKey.getApiKey on that seam; this test proves a key stored on the
 * ALS request user actually reaches the provider.
 */

const assert = require('node:assert/strict');

(async () => {
  // CJS require: user-context installs globalThis.__tdGetCurrentUser at load.
  const { runWithUser } = require('./user-context');
  // What server.js does at boot: install the ALS-aware reader on the seam.
  const { getApiKey } = await import('../Utils/EnvKey.mjs');
  globalThis.getApiKey = getApiKey;
  const { OpenWeatherMapProvider } = await import('../src/services/weather-providers/OpenWeatherMapProvider.mjs');

  // Outside any request context there is no user → no key → provider disabled
  // (this is the correct fail-closed default for unscoped paths).
  const bare = new OpenWeatherMapProvider();
  assert.equal(bare.disabled, true, 'no request context → provider disabled (no key)');

  // Inside a runWithUser store with a stored openweather key (the shape the
  // /api/rpc dispatcher builds after decrypting user.apiKeys) the provider
  // resolves it and is NOT disabled.
  await runWithUser({ id: 'u1', isDeveloper: false, apiKeys: { openweather: 'live-key-abc' } }, async () => {
    const p = new OpenWeatherMapProvider();
    assert.equal(p.disabled, false, 'user key reaches the provider (not disabled)');
    assert.equal(p.apiKey, 'live-key-abc', 'provider exposes the user\'s stored key');
  });

  // Developer without an env key still falls back to their stored key
  // (dev env vars take priority ONLY when set — never a hard dependency).
  const hadEnvKey = process.env.OPENWEATHER_KEY;
  delete process.env.OPENWEATHER_KEY;
  try {
    await runWithUser({ id: 'u2', isDeveloper: true, apiKeys: { openweather: 'dev-user-key' } }, async () => {
      const p = new OpenWeatherMapProvider();
      assert.equal(p.apiKey, 'dev-user-key', 'developer without env key falls back to the stored key');
    });
  } finally {
    if (hadEnvKey !== undefined) process.env.OPENWEATHER_KEY = hadEnvKey;
  }

  console.log('weather-provider-key-seam.tests.js: all assertions passed');
})().catch((error) => {
  console.error('weather-provider-key-seam.tests.js FAILED:', error);
  process.exitCode = 1;
});
