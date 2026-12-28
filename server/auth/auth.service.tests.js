'use strict';

/**
 * server/auth/auth.service.tests.js — PR-R5.2 dedicated auth-service suite.
 *
 * auth.service.mjs is dependency-injected via createAuthService({...}), so
 * every path is exercised with controlled mocks — no database or network.
 * The mongoose 'User' model is registered with a minimal schema and its
 * statics are stubbed per scenario; bcrypt runs real hashes so the suite
 * proves passwords are stored hashed (not plaintext) and compare correctly.
 *
 * Covered paths:
 *   - verifyTurnstileToken: dev skip, production fail-closed, missing token,
 *     siteverify success/failure, fetch exception.
 *   - register: captcha gating, missing fields, short password, duplicate
 *     user, success (hashed password, sha256-verification token, email sent).
 *   - verifyEmail: valid token, invalid/expired token.
 *   - forgotPassword: existing user (token + email), unknown email (generic
 *     success, no enumeration).
 *   - resetPassword: valid token (re-hashed), invalid token.
 *   - changePassword: missing/short inputs, wrong old password, success,
 *     user not found.
 *   - deleteAccount: missing/wrong password, success summary, incomplete
 *     deletion failure, per-collection error flagging.
 *   - resendVerification: authenticated unverified user, verified/unknown
 *     (generic success, no email).
 */

const assert = require('node:assert');
const crypto = require('node:crypto');
const bcrypt = require('bcrypt');
const mongoose = require('mongoose');

const { createAuthService } = require('./auth.service.mjs');

// Register a minimal User model once (this test file runs in its own
// process, so the model registry is isolated).
try { mongoose.deleteModel('User'); } catch (_) { /* not registered yet */ }
mongoose.model('User', new mongoose.Schema({
  username: String, email: String, password: String, authType: String,
  displayName: String, isEmailVerified: Boolean,
  emailVerifyToken: String, emailVerifyExpires: Number,
  passwordResetToken: String, passwordResetExpires: Number,
}));
const User = mongoose.model('User');

const sha256 = (s) => crypto.createHash('sha256').update(String(s)).digest('hex');

let passed = 0;
let failed = 0;
function ok(cond, label) {
  if (cond) { passed++; return; }
  failed++;
  console.error('  ✗ ' + label);
}
async function expectThrows(promise, label, expectedStatus) {
  try {
    await promise;
    ok(false, label + ' (expected a throw, got success)');
  } catch (err) {
    ok(true, label);
    if (expectedStatus !== undefined) {
      ok(err && err.status === expectedStatus, label + ' → status ' + expectedStatus);
    }
  }
}

async function main() {
  // ── Harness: controlled mocks for every injected dependency ──────
  function makeHarness(opts = {}) {
    const sentEmails = [];
    const savedDocs = [];
    const calls = { deleteUserData: 0, verifyUserDataDeleted: 0 };

    const emailService = { send: async (m) => { sentEmails.push(m); } };
    const getBaseUrl = () => 'http://localhost:3000';
    const deleteUserData = async () => { calls.deleteUserData++; return opts.deletion || { users: 1, collections: {} }; };
    const verifyUserDataDeleted = async () => { calls.verifyUserDataDeleted++; return opts.remaining || {}; };
    const externalFetch = opts.externalFetch || (async () => ({ ok: true, json: async () => ({ success: true, action: 'login', hostname: 'localhost' }) }));
    const toPublicUser = (u) => ({ id: String(u._id || u.id), username: u.username, email: u.email });
    const db = {};

    // Default model stubs — overridden per scenario via opts.
    User.findOne = opts.findOne || (async () => null);
    User.findById = opts.findById || (async () => null);
    User.prototype.save = async function () { savedDocs.push(this); return this; };

    const service = createAuthService({
      emailService, getBaseUrl, deleteUserData, verifyUserDataDeleted,
      externalFetch, toPublicUser, db,
      apiKeyCrypto: opts.apiKeyCrypto,
      apiKeyEncryptionKey: opts.apiKeyEncryptionKey,
    });
    return { service, sentEmails, savedDocs, calls };
  }

  /** Plain user-doc stand-in with a recording save(). */
  function userDoc(props) {
    return Object.assign({
      save: async function () { this._saved = true; return this; },
      isEmailVerified: false,
    }, props);
  }
  /** findById-style chainable result: { select: () => doc } */
  const chain = (doc) => ({ select: () => doc });

  const req = (over) => Object.assign({
    body: {}, headers: {}, ip: '127.0.0.1',
    user: { id: 'u123', _id: { toString: () => 'u123' } },
    isAuthenticated: () => false,
  }, over);

  // ── verifyTurnstileToken ─────────────────────────────────────────
  {
    const { service } = makeHarness();
    delete process.env.TURNSTILE_SECRET_KEY;
    const skipped = await service.verifyTurnstileToken(req({}), 'login');
    ok(skipped.ok === true && skipped.skipped === true, 'turnstile: dev without secret is skipped');

    process.env.TURNSTILE_SECRET_KEY = 'test-secret';
    const missing = await service.verifyTurnstileToken(req({}), 'login');
    ok(missing.ok === false && /token is required/i.test(missing.error), 'turnstile: missing token rejected');

    const okRes = await service.verifyTurnstileToken(req({ body: { captchaToken: 't1' } }), 'login');
    ok(okRes.ok === true, 'turnstile: siteverify success passes');

    const failH = makeHarness({
      externalFetch: async () => ({ ok: true, json: async () => ({ success: false, 'error-codes': ['bad'] }) }),
    });
    const failRes = await failH.service.verifyTurnstileToken(req({ body: { captchaToken: 't1' } }), 'login');
    ok(failRes.ok === false, 'turnstile: siteverify failure rejected');

    const wrongActionH = makeHarness({
      externalFetch: async () => ({ ok: true, json: async () => ({ success: true, action: 'register', hostname: 'localhost' }) }),
    });
    const wrongAction = await wrongActionH.service.verifyTurnstileToken(req({ body: { captchaToken: 't1' } }), 'login');
    ok(wrongAction.ok === false, 'turnstile: action mismatch rejected');

    const wrongHostH = makeHarness({
      externalFetch: async () => ({ ok: true, json: async () => ({ success: true, action: 'login', hostname: 'evil.example' }) }),
    });
    const wrongHost = await wrongHostH.service.verifyTurnstileToken(req({ body: { captchaToken: 't1' } }), 'login');
    ok(wrongHost.ok === false, 'turnstile: hostname mismatch rejected');

    const regRes = await makeHarness({
      externalFetch: async () => ({ ok: true, json: async () => ({ success: true, action: 'register', hostname: 'localhost' }) }),
    }).service.verifyTurnstileToken(req({ body: { captchaToken: 't1' } }), 'register');
    ok(regRes.ok === true, 'turnstile: register action passes with matching action');

    const longToken = await makeHarness().service.verifyTurnstileToken(req({ body: { captchaToken: 'a'.repeat(2049) } }), 'login');
    ok(longToken.ok === false, 'turnstile: oversized token rejected');

    const throwRes = await makeHarness({
      externalFetch: async () => { throw new Error('net down'); },
    }).service.verifyTurnstileToken(req({ body: { captchaToken: 't1' } }), 'login');
    ok(throwRes.ok === false, 'turnstile: fetch exception degrades to rejection');

    process.env.NODE_ENV = 'production';
    process.env.TURNSTILE_HOSTNAMES = 'trip-dialed-app.onrender.com';
    const prodLocalHostH = makeHarness({
      externalFetch: async () => ({ ok: true, json: async () => ({ success: true, action: 'login', hostname: 'localhost' }) }),
    });
    const prodLocalHost = await prodLocalHostH.service.verifyTurnstileToken(req({ body: { captchaToken: 't1' } }), 'login');
    ok(prodLocalHost.ok === false, 'turnstile: production rejects localhost hostname');
    const prodHostOkH = makeHarness({
      externalFetch: async () => ({ ok: true, json: async () => ({ success: true, action: 'login', hostname: 'trip-dialed-app.onrender.com' }) }),
    });
    const prodHostOk = await prodHostOkH.service.verifyTurnstileToken(req({ body: { captchaToken: 't1' } }), 'login');
    ok(prodHostOk.ok === true, 'turnstile: production accepts configured hostname');
    delete process.env.TURNSTILE_HOSTNAMES;
    delete process.env.TURNSTILE_SECRET_KEY;
    const prodNoSecret = await makeHarness().service.verifyTurnstileToken(req({}), 'login');
    ok(prodNoSecret.ok === false, 'turnstile: production without secret fails closed');
    delete process.env.NODE_ENV;
    process.env.TURNSTILE_SECRET_KEY = 'test-secret';
  }

  // ── register ─────────────────────────────────────────────────────
  {
    delete process.env.TURNSTILE_SECRET_KEY; // dev-skip captcha path
    const h = makeHarness();
    await expectThrows(h.service.register(req({ body: { username: 'a', email: 'b@c.d' } })),
      'register: missing password rejected', 400);
    await expectThrows(h.service.register(req({ body: { username: 'a', email: 'b@c.d', password: 'short' } })),
      'register: short password rejected', 400);

    // A taken EMAIL and a taken NAME are different answers: the first one has
    // an account to sign in to, the second one only needs a new name. The old
    // generic message sent both users back to a form that could never succeed.
    const dup = makeHarness({ findOne: async () => userDoc({ email: 'b@c.d' }) });
    try {
      await dup.service.register(req({ body: { username: 'a', email: 'b@c.d', password: 'secret123' } }));
      ok(false, 'register: duplicate email rejected (expected a throw, got success)');
    } catch (err) {
      ok(err && err.status === 409, 'register: duplicate email rejected with 409');
      ok(/already exists/i.test(err.message) && /sign in|forgot password/i.test(err.message),
        'register: duplicate email names sign-in / password reset');
    }

    let nameCalls = 0;
    const nameDup = makeHarness({
      findOne: async () => (++nameCalls === 1 ? null : userDoc({ username: 'a' })),
    });
    try {
      await nameDup.service.register(req({ body: { username: 'a', email: 'new@example.com', password: 'secret123' } }));
      ok(false, 'register: duplicate name rejected (expected a throw, got success)');
    } catch (err) {
      ok(err && err.status === 400, 'register: duplicate name rejected with 400');
      ok(/name is already in use/i.test(err.message) && /pick another/i.test(err.message),
        'register: duplicate name asks for another name');
    }

    // ONE spelling per identity: whitespace is trimmed and the email is
    // lowercased before the uniqueness lookup AND before storage. Without this,
    // ` Sam@… ` misses the lowercase pre-check and the unique index turns the
    // save into a raw 11000 → "Registration failed".
    const lookups = [];
    const norm = makeHarness({
      findOne: async (q) => { lookups.push(q); return null; },
    });
    await norm.service.register(req({
      body: { username: '  Alex  ', email: '  Alex@Example.COM ', password: 'secret123' },
    }));
    ok(lookups[0] && lookups[0].email
      && lookups[0].email.$options === 'i'
      && lookups[0].email.$regex === '^alex@example\\.com$',
      'register: email lookup is the escaped, case-insensitive trimmed spelling');
    ok(lookups[1] && lookups[1].username === 'Alex',
      'register: name lookup uses the trimmed spelling');
    ok(norm.savedDocs[0].email === 'alex@example.com' && norm.savedDocs[0].username === 'Alex',
      'register: stored identity uses the same spelling that was checked');

    const okH = makeHarness();
    const out = await okH.service.register(req({ body: { username: 'alex', email: 'alex@example.com', password: 'secret123' } }));
    ok(!!out.user, 'register: returns the created user');
    ok(okH.savedDocs.length === 1, 'register: user persisted once');
    const stored = okH.savedDocs[0];
    ok(stored.password !== 'secret123', 'register: password stored hashed, not plaintext');
    ok(await bcrypt.compare('secret123', stored.password), 'register: stored hash matches the password');
    ok(/^[0-9a-f]{64}$/.test(stored.emailVerifyToken), 'register: email-verify token stored as sha256 hex');
    ok(stored.apiKeys && stored.apiKeys.nasa === 'DEMO_KEY',
      'register: new account is pre-seeded with NASA\'s public DEMO_KEY');
    ok(okH.sentEmails.length === 1, 'register: verification email sent');

    // Encryption seam present → the DEMO_KEY is stored through the same
    // api-key-crypto path as POST /api/auth/api-keys (encrypted envelope).
    const encH = makeHarness({
      apiKeyCrypto: { encryptApiKeys: (obj, secret) => ({ nasa: 'enc:' + obj.nasa + ':' + secret }) },
      apiKeyEncryptionKey: 'test-key',
    });
    const encOut = await encH.service.register(req({ body: { username: 'enc', email: 'enc@example.com', password: 'secret123' } }));
    ok(encOut.user && encOut.user.apiKeys && encOut.user.apiKeys.nasa === 'enc:DEMO_KEY:test-key',
      'register: DEMO_KEY stored via the encryption seam when available');
    const rawToken = /verify-email\/([0-9a-f]{64})/.exec(okH.sentEmails[0].html)[1];
    ok(sha256(rawToken) === stored.emailVerifyToken, 'register: email link carries the raw token whose hash is stored');

    process.env.TURNSTILE_SECRET_KEY = 'test-secret';
    const captchaBlocked = makeHarness({
      externalFetch: async () => ({ ok: true, json: async () => ({ success: false }) }),
    });
    await expectThrows(captchaBlocked.service.register(req({ body: { username: 'a', email: 'b@c.d', password: 'secret123' } })),
      'register: captcha failure blocks registration', 400);
    ok(captchaBlocked.savedDocs.length === 0, 'register: captcha failure creates no user');
    delete process.env.TURNSTILE_SECRET_KEY;
  }

  // ── verifyEmail ──────────────────────────────────────────────────
  {
    const doc = userDoc({ email: 'a@b.c', isEmailVerified: false, save: async function () { this._saved = true; return this; } });
    const h = makeHarness({ findOne: async () => doc });
    const out = await h.service.verifyEmail('raw-token');
    ok(out.verified === true, 'verifyEmail: valid token verifies');
    ok(doc.isEmailVerified === true, 'verifyEmail: marks the user verified');
    ok(doc.emailVerifyToken === undefined && doc.emailVerifyExpires === undefined, 'verifyEmail: clears token fields');
    ok(doc._saved === true, 'verifyEmail: persists the user');

    await expectThrows(makeHarness().service.verifyEmail('bad-token'),
      'verifyEmail: invalid/expired token rejected', 400);
  }

  // ── forgotPassword ───────────────────────────────────────────────
  {
    const doc = userDoc({ email: 'a@b.c', authType: 'local' });
    const h = makeHarness({ findOne: async () => doc });
    const out = await h.service.forgotPassword(req({ body: { email: 'a@b.c' } }));
    ok(out.success === true, 'forgotPassword: existing user returns success');
    ok(/^[0-9a-f]{64}$/.test(doc.passwordResetToken), 'forgotPassword: reset token stored as sha256 hex');
    ok(typeof doc.passwordResetExpires === 'number', 'forgotPassword: expiry set');
    ok(h.sentEmails.length === 1, 'forgotPassword: reset email sent');
    const rawToken = /token=([0-9a-f]{64})/.exec(h.sentEmails[0].html)[1];
    ok(sha256(rawToken) === doc.passwordResetToken, 'forgotPassword: email link token hashes to stored value');

    const unknown = makeHarness();
    const out2 = await unknown.service.forgotPassword(req({ body: { email: 'ghost@nowhere.invalid' } }));
    ok(out2.success === true, 'forgotPassword: unknown email returns generic success (no enumeration)');
    ok(unknown.sentEmails.length === 0, 'forgotPassword: unknown email sends no mail');
  }

  // ── resetPassword ────────────────────────────────────────────────
  {
    const doc = userDoc({ password: await bcrypt.hash('old-pass', 4) });
    // findOne must return the chainable synchronously (mongoose returns a
    // Query object; an async wrapper returns a Promise and breaks .select).
    const h = makeHarness({ findOne: () => chain(doc) });
    const out = await h.service.resetPassword(req({ body: { token: 'tok', password: 'new-pass-123' } }));
    ok(out.success === true, 'resetPassword: valid token succeeds');
    ok(doc.password !== 'new-pass-123', 'resetPassword: new password stored hashed');
    ok(await bcrypt.compare('new-pass-123', doc.password), 'resetPassword: stored hash matches the new password');
    ok(doc.passwordResetToken === undefined && doc.passwordResetExpires === undefined, 'resetPassword: clears token fields');

    await expectThrows(makeHarness({ findOne: () => chain(null) }).service.resetPassword(req({ body: { token: 'bad', password: 'new-pass-123' } })),
      'resetPassword: invalid token rejected', 400);
  }

  // ── changePassword ───────────────────────────────────────────────
  {
    await expectThrows(makeHarness().service.changePassword(req({ body: { newPassword: 'x' } })),
      'changePassword: missing old password rejected', 400);
    await expectThrows(makeHarness().service.changePassword(req({ body: { oldPassword: 'a', newPassword: 'tiny' } })),
      'changePassword: short new password rejected', 400);

    const doc = userDoc({ password: await bcrypt.hash('old-pass', 4) });
    const wrong = makeHarness({ findById: () => chain(doc) });
    await expectThrows(wrong.service.changePassword(req({ body: { oldPassword: 'nope', newPassword: 'new-pass-123' } })),
      'changePassword: wrong current password rejected', 400);

    const good = makeHarness({ findById: () => chain(doc) });
    const out = await good.service.changePassword(req({ body: { oldPassword: 'old-pass', newPassword: 'new-pass-123' } }));
    ok(out.success === true, 'changePassword: correct password updates it');
    ok(await bcrypt.compare('new-pass-123', doc.password), 'changePassword: stored hash matches the new password');

    await expectThrows(makeHarness({ findById: () => chain(null) }).service.changePassword(req({ body: { oldPassword: 'a', newPassword: 'new-pass-123' } })),
      'changePassword: missing user rejected', 404);
  }

  // ── updateProfile (single name concept) ─────────────────────────
  {
    await expectThrows(makeHarness().service.updateProfile(req({})),
      'updateProfile: missing name rejected', 400);
    await expectThrows(makeHarness().service.updateProfile(req({ body: { name: '   ' } })),
      'updateProfile: blank name rejected', 400);
    await expectThrows(makeHarness().service.updateProfile(req({ body: { name: 'x'.repeat(81) } })),
      'updateProfile: over-long name rejected', 400);
    await expectThrows(makeHarness({ findById: async () => null }).service.updateProfile(req({ body: { name: 'Alex' } })),
      'updateProfile: missing user rejected', 404);

    const doc = userDoc({ displayName: 'old', username: 'old', save: async function () { this._saved = true; return this; } });
    const clash = makeHarness({ findById: async () => doc, findOne: async () => userDoc({ username: 'Alex' }) });
    await expectThrows(clash.service.updateProfile(req({ body: { name: 'Alex' } })),
      'updateProfile: duplicate name rejected', 400);

    const okH = makeHarness({ findById: async () => doc, findOne: async () => null });
    const out = await okH.service.updateProfile(req({ body: { name: '  Alex  ' } }));
    ok(!!out.user, 'updateProfile: returns the updated user');
    ok(doc.displayName === 'Alex' && doc.username === 'Alex',
      'updateProfile: name written to BOTH displayName and username (single concept stays in sync)');
    ok(doc._saved === true, 'updateProfile: persists the user');
  }

  // ── deleteAccount ────────────────────────────────────────────────
  {
    await expectThrows(makeHarness().service.deleteAccount(req({})),
      'deleteAccount: missing password rejected', 400);

    const doc = userDoc({ password: await bcrypt.hash('secret123', 4) });
    const wrong = makeHarness({ findById: () => chain(doc) });
    await expectThrows(wrong.service.deleteAccount(req({ body: { password: 'nope' } })),
      'deleteAccount: wrong password rejected', 400);

    const okH = makeHarness({
      findById: () => chain(doc),
      deletion: { users: 1, collections: { trips: 2, gear_items: 5 } },
      remaining: { feedbacks: 1 },
    });
    const out = await okH.service.deleteAccount(req({ body: { password: 'secret123' } }));
    ok(okH.calls.deleteUserData === 1 && okH.calls.verifyUserDataDeleted === 1, 'deleteAccount: deletion + verification invoked');
    ok(out.deletion.users === 1, 'deleteAccount: returns the deletion summary');
    ok(out.hadErrors === false, 'deleteAccount: no per-collection errors');
    ok(Array.isArray(out.pending) && out.pending.indexOf('feedbacks') >= 0, 'deleteAccount: reports pending records');

    const errH = makeHarness({
      findById: () => chain(doc),
      deletion: { users: 1, collections: { trips: { error: 'timeout' } } },
    });
    const errOut = await errH.service.deleteAccount(req({ body: { password: 'secret123' } }));
    ok(errOut.hadErrors === true, 'deleteAccount: per-collection error surfaced');

    await expectThrows(makeHarness({
      findById: () => chain(doc),
      deletion: { users: 0, collections: {} },
    }).service.deleteAccount(req({ body: { password: 'secret123' } })),
      'deleteAccount: incomplete deletion rejected', 500);
  }

  // ── resendVerification ───────────────────────────────────────────
  {
    const unverified = userDoc({ email: 'a@b.c', isEmailVerified: false });
    const h = makeHarness({ findById: async () => unverified });
    const out = await h.service.resendVerification(req({ isAuthenticated: () => true }));
    ok(out.success === true, 'resendVerification: authenticated unverified user gets a link');
    ok(h.sentEmails.length === 1, 'resendVerification: email sent for unverified user');
    ok(/^[0-9a-f]{64}$/.test(unverified.emailVerifyToken), 'resendVerification: new token hashed for storage');

    const verified = makeHarness({ findOne: async () => userDoc({ email: 'a@b.c', isEmailVerified: true }) });
    const out2 = await verified.service.resendVerification(req({ body: { email: 'a@b.c' } }));
    ok(out2.success === true && verified.sentEmails.length === 0, 'resendVerification: verified user gets generic success, no email');

    const unknown = makeHarness();
    const out3 = await unknown.service.resendVerification(req({ body: { email: 'ghost@nowhere.invalid' } }));
    ok(out3.success === true && unknown.sentEmails.length === 0, 'resendVerification: unknown email gets generic success, no email');
  }

  console.log(`auth.service.tests.js: ${passed} passed, ${failed} failed`);
  process.exit(failed === 0 ? 0 : 1);
}

main().catch((err) => {
  console.error('auth.service.tests.js: unexpected failure:', err);
  process.exit(1);
});
