'use strict';

const assert = require('node:assert/strict');

(async () => {
  const { getGoogleCallbackUrl } = await import('./passport.mjs');

  assert.equal(
    getGoogleCallbackUrl({ port: 4310 }),
    'http://127.0.0.1:4310/api/auth/google/callback',
    'local OAuth callback keeps the development fallback',
  );
  assert.equal(
    getGoogleCallbackUrl({ port: 4310, appBaseUrl: 'https://tripdialed.app/' }),
    'https://tripdialed.app/api/auth/google/callback',
    'configured OAuth callback uses the normalized deployment origin',
  );

  console.log('passport.tests.js: all assertions passed');
})().catch((error) => {
  console.error('passport.tests.js FAILED:', error);
  process.exitCode = 1;
});
