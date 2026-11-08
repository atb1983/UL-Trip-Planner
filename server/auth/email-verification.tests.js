'use strict';

const assert = require('node:assert/strict');

(async () => {
  const { emailVerificationRequired, isUnverifiedLogin, UNVERIFIED_LOGIN_ERROR } =
    await import('./email-verification.mjs');

  const prod = { NODE_ENV: 'production' };
  const dev = { NODE_ENV: 'development' };
  const pending = { isEmailVerified: false, emailVerifyToken: 'abc', emailVerifyExpires: 1 };

  assert.equal(emailVerificationRequired(prod), true, 'production enforces proof of address');
  assert.equal(emailVerificationRequired(dev), false, 'development keeps the old behaviour');
  assert.equal(emailVerificationRequired({}), false, 'an unset NODE_ENV is not production');

  assert.equal(isUnverifiedLogin(pending, prod), true,
    'production: an account with a pending verification record cannot sign in');
  assert.equal(isUnverifiedLogin({ isEmailVerified: true, emailVerifyToken: 'abc' }, prod), false,
    'production: a verified account signs in normally');
  assert.equal(isUnverifiedLogin(pending, dev), false,
    'development: the gate never blocks (local fixtures + seeded accounts)');

  // Grandfathering: legacy accounts have the schema default (false) and no
  // verification record. They must keep signing in rather than be migrated by
  // an outage.
  assert.equal(isUnverifiedLogin({ isEmailVerified: false }, prod), false,
    'production: a pre-verification account with no token is grandfathered');
  assert.equal(isUnverifiedLogin({}, prod), false, 'production: an empty user is not the gate\'s call');

  // The login page keys off this phrase to show its Resend button.
  assert.match(UNVERIFIED_LOGIN_ERROR.toLowerCase(), /verify your email/,
    'the error copy must contain the phrase Login.html matches');
  // ...and must stay account-agnostic (no address, no enumeration surface).
  assert.doesNotMatch(UNVERIFIED_LOGIN_ERROR, /@/,
    'the error never echoes an email address');

  console.log('email-verification.tests.js: all assertions passed');
})().catch((error) => {
  console.error('email-verification.tests.js FAILED:', error);
  process.exitCode = 1;
});
