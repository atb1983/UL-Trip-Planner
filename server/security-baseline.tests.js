'use strict';

const assert = require('node:assert/strict');
const {
  SESSION_MAX_AGE_MS,
  applyPrivateCacheHeaders,
  applySecurityHeaders,
  getSessionClearCookieOptions,
  getSessionCookieOptions,
} = require('./security-baseline');

function responseStub() {
  const headers = new Map();
  return {
    headers,
    setHeader(name, value) {
      headers.set(name, value);
    },
  };
}

const developmentCookie = getSessionCookieOptions({ NODE_ENV: 'development' });
assert.deepEqual(developmentCookie, {
  httpOnly: true,
  secure: false,
  sameSite: 'lax',
  maxAge: SESSION_MAX_AGE_MS,
});

const clearCookie = getSessionClearCookieOptions({ NODE_ENV: 'production' });
assert.deepEqual(clearCookie, {
  httpOnly: true,
  secure: true,
  sameSite: 'lax',
  path: '/',
});

const productionCookie = getSessionCookieOptions({ NODE_ENV: 'production' });
assert.equal(productionCookie.httpOnly, true);
assert.equal(productionCookie.secure, true);
assert.equal(productionCookie.sameSite, 'lax');
assert.equal(productionCookie.maxAge, SESSION_MAX_AGE_MS);

const privateResponse = responseStub();
assert.equal(applyPrivateCacheHeaders(privateResponse), privateResponse);
assert.equal(privateResponse.headers.get('Cache-Control'), 'no-store, no-cache, must-revalidate, private');
assert.equal(privateResponse.headers.get('Pragma'), 'no-cache');
assert.equal(privateResponse.headers.get('Expires'), '0');
assert.equal(privateResponse.headers.get('Vary'), 'Cookie');

const developmentResponse = responseStub();
applySecurityHeaders(developmentResponse, { NODE_ENV: 'development' });
assert.equal(developmentResponse.headers.get('X-Content-Type-Options'), 'nosniff');
assert.equal(developmentResponse.headers.get('X-Frame-Options'), 'SAMEORIGIN');
assert.equal(developmentResponse.headers.get('Referrer-Policy'), 'strict-origin-when-cross-origin');
assert.equal(developmentResponse.headers.get('Permissions-Policy'), 'camera=(), microphone=(), geolocation=(self)');
assert.equal(developmentResponse.headers.has('Strict-Transport-Security'), false);

const productionResponse = responseStub();
applySecurityHeaders(productionResponse, { NODE_ENV: 'production' });
assert.equal(productionResponse.headers.get('Strict-Transport-Security'), 'max-age=31536000; includeSubDomains');

console.log('security-baseline.tests.js: all assertions passed');
