'use strict';

/**
 * server/auth/oauth-errors.tests.js — the callback's error classification.
 *
 * Run: node server/auth/oauth-errors.tests.js
 */

const assert = require('node:assert/strict');
const { describeOAuthFailure } = require('./oauth-errors.mjs');

function internalOAuthError(statusCode, data, message) {
  const err = new Error(message || 'failed to fetch user profile');
  err.oauthError = { statusCode, data: typeof data === 'string' ? data : JSON.stringify(data) };
  return err;
}

// 1. A replayed/expired authorization code: the provider says invalid_grant.
const replay = describeOAuthFailure(internalOAuthError(400, { error: 'invalid_grant', error_description: 'Bad Request' }));
assert.equal(replay.providerError, 'invalid_grant', 'the provider error is surfaced (the old log dropped it)');
assert.equal(replay.status, 400, 'the provider status is surfaced');
assert.equal(replay.retryable, true, 'an expired/used code is the user retrying, not a server outage');

// 2. A misconfigured client (wrong secret / redirect_uri) is NOT the user's retry.
const config = describeOAuthFailure(internalOAuthError(401, { error: 'invalid_client' }));
assert.equal(config.providerError, 'invalid_client');
assert.equal(config.retryable, false, 'a client/config failure must not be reported as "try again"');

// 3. A genuine upstream failure (Google 5xx) stays a gateway error.
const upstream = describeOAuthFailure(internalOAuthError(503, { error: 'server_error' }));
assert.equal(upstream.retryable, false);
assert.equal(upstream.status, 503);

// 4. Plain errors keep their own code, and malformed payloads do not throw.
const plain = new Error('socket hang up');
plain.code = 'ECONNRESET';
assert.equal(describeOAuthFailure(plain).code, 'ECONNRESET');
const junk = new Error('boom');
junk.oauthError = { statusCode: 400, data: 'not json at all' };
const junkOut = describeOAuthFailure(junk);
assert.equal(junkOut.providerError, null, 'an unparseable body yields no provider error');
assert.equal(junkOut.retryable, true, '...but a 400 from the token endpoint is still retryable');

// 5. Total: nothing/nonsense in, a usable shape out.
for (const value of [null, undefined, 'error', 42, {}]) {
  const out = describeOAuthFailure(value);
  assert.deepEqual(out, { code: null, status: null, providerError: null, retryable: false });
}

console.log('oauth-errors.tests.js: all assertions passed');
