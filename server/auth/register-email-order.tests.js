'use strict';

/**
 * Registration must survive a mail outage.
 *
 * Production answered "Registration failed" and created no account when the
 * verification email could not be sent, because the send ran BEFORE the save.
 * This pins the order and the reported outcome so it cannot regress.
 */

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const source = fs.readFileSync(path.join(__dirname, 'auth.service.mjs'), 'utf8');

const registerStart = source.indexOf('async function register(req)');
assert.ok(registerStart !== -1, 'register() exists');

const saveAt = source.indexOf('await newUser.save()', registerStart);
const sendAt = source.indexOf('await emailService.send(', registerStart);

assert.ok(saveAt !== -1, 'register saves the account');
assert.ok(sendAt !== -1, 'register sends the verification email');
assert.ok(saveAt < sendAt, 'the account is saved BEFORE the email is attempted');

assert.ok(/verificationEmailSent = false/.test(source), 'a failed send is recorded');
assert.ok(/return \{ user: newUser, verificationEmailSent \}/.test(source), 'the outcome is reported to the route');

const routes = fs.readFileSync(path.join(__dirname, 'auth.routes.mjs'), 'utf8');
assert.ok(/verificationEmailSent !== false/.test(routes), 'the register route distinguishes a failed email');
assert.ok(/could not send the verification email/.test(routes), 'and tells the user what to do next');

console.log('register-email-order.tests.js: all assertions passed');

// Resend is the recovery path after a failed verification email; it must name
// the operator problem instead of answering a generic 500.
const emailServiceSource = fs.readFileSync(path.join(__dirname, '..', 'email-service.js'), 'utf8');
assert.ok(/notConfigured\.code = 'EMAIL_NOT_CONFIGURED'/.test(emailServiceSource), 'missing mail client gets a typed code');
assert.ok(/EMAIL_NOT_CONFIGURED/.test(routes), 'resend maps the unconfigured provider to a clear 503');
assert.ok(/Email delivery is not configured/.test(routes), 'with copy the user can act on');
console.log('register-email-order.tests.js: resend path assertions passed');
