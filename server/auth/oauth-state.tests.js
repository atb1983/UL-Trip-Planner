'use strict';

const assert = require('node:assert/strict');
const { createOAuthState, consumeOAuthState } = require('./oauth-state.mjs');

const req = { session: {} };
const state = createOAuthState(req);
assert.equal(typeof state, 'string');
assert.equal(state.length, 64, 'state is 32 random bytes encoded as hex');
assert.equal(req.session.oauthState, state);
assert.equal(consumeOAuthState(req, state), true, 'matching state is accepted');
assert.equal(req.session.oauthState, undefined, 'state is consumed after validation');
assert.equal(consumeOAuthState(req, state), false, 'state replay is rejected');

const mismatchReq = { session: {} };
const mismatchState = createOAuthState(mismatchReq);
const mismatchFinal = mismatchState.endsWith('0') ? '1' : '0';
assert.equal(consumeOAuthState(mismatchReq, mismatchState.slice(0, -1) + mismatchFinal), false);
assert.equal(mismatchReq.session.oauthState, undefined, 'mismatched state is consumed and cannot be retried');
assert.equal(consumeOAuthState({ session: {} }, undefined), false, 'missing callback state is rejected');

console.log('oauth-state.tests.js: all assertions passed');
