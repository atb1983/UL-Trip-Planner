'use strict';

/**
 * PR-R2.2 mounted auth-route contract test.
 * Uses Express's in-memory session store and native http only; no Mongo,
 * OAuth provider, email provider, or external test dependency is required.
 */

const assert = require('node:assert/strict');
const http = require('node:http');
const express = require('express');
const session = require('express-session');
const mongoose = require('mongoose');
const { createAuthRouter } = require('./auth.routes.mjs');
const { setupRateLimits } = require('../bootstrap/middleware.mjs');
const { createCsrfProtection } = require('../csrf');
const { createCsrfTokenHandler } = require('../csrf');
const { getSessionClearCookieOptions } = require('../security-baseline');

if (!mongoose.models.User) {
  mongoose.model('User', new mongoose.Schema({}));
}

function makeRequest(port, options = {}, body) {
  return new Promise((resolve, reject) => {
    const req = http.request({
      host: '127.0.0.1',
      port,
      method: options.method || 'GET',
      path: options.path || '/',
      headers: {
        ...(body ? { 'Content-Type': 'application/json' } : {}),
        ...(options.headers || {}),
      },
    }, (res) => {
      let text = '';
      res.setEncoding('utf8');
      res.on('data', (chunk) => { text += chunk; });
      res.on('end', () => {
        let parsed = null;
        try { parsed = text ? JSON.parse(text) : null; } catch (_) { /* HTML redirect */ }
        resolve({ status: res.statusCode, headers: res.headers, body: parsed, text });
      });
    });
    req.on('error', reject);
    if (body) req.write(JSON.stringify(body));
    req.end();
  });
}

(async () => {
  const app = express();
  const rateLimits = setupRateLimits();
  app.use(session({
    secret: 'auth-integration-test-secret',
    resave: false,
    saveUninitialized: true,
  }));
  app.use(express.json({ limit: '1mb' }));
  app.use('/api', createCsrfProtection({
    env: { NODE_ENV: 'test' },
    log: () => {},
  }));

  const router = createAuthRouter({
    authService: {
      register: async () => { throw new Error('must not reach service for invalid input'); },
      verifyTurnstileToken: async () => ({ ok: true }),
      verifyEmail: async () => ({ verified: true }),
      forgotPassword: async () => ({ success: true }),
      resetPassword: async () => ({ success: true }),
      changePassword: async () => ({ success: true }),
      updateProfile: async () => ({ user: { id: 'u1', _id: 'u1', displayName: 'Alex' } }),
      deleteAccount: async () => ({ deletion: { collections: {}, sessions: 0 }, hadErrors: false, pending: [] }),
      resendVerification: async () => ({ success: true }),
    },
    rateLimits,
    getSessionClearCookieOptions,
    createCsrfTokenHandler,
    toPublicUser: (user) => ({ id: String(user._id || user.id || '') }),
    apiKeyCrypto: { decryptApiKeys: (keys) => keys, encryptApiKeys: (keys) => keys },
    apiKeyEncryptionKey: '',
    buildApiKeyStatusDto: () => ({}),
    getDevEnvKeys: () => ({}),
    buildEffectiveApiKeys: (userKeys) => userKeys,
    deleteUserData: async () => ({ collections: {}, sessions: 0 }),
    verifyUserDataDeleted: async () => ({}),
    db: { collection: () => ({}) },
  });
  // Test seam: let the /api/auth/profile contract exercise the AUTHENTICATED
  // path (requireAuth + service) without a real passport session.
  app.use('/api/auth', (req, res, next) => {
    if (req.get('x-test-auth') === '1') {
      req.isAuthenticated = () => true;
      req.user = { id: 'u1', _id: 'u1' };
    } else {
      // No passport in this harness — define the seam so requireAuth's
      // unauthenticated path is exercised instead of throwing.
      req.isAuthenticated = () => false;
    }
    next();
  });
  app.use('/api/auth', router);

  const server = await new Promise((resolve) => {
    const listener = app.listen(0, '127.0.0.1', () => resolve(listener));
  });
  const port = server.address().port;
  try {
    // Invalid input is rejected by the route schema before the service runs.
    const invalid = await makeRequest(port, {
      method: 'POST',
      path: '/api/auth/register',
      headers: { Origin: 'http://127.0.0.1:' + port },
    }, { username: '', email: 'bad', password: 'x' });
    assert.equal(invalid.status, 400);
    assert.equal(invalid.body.code, 'AUTH_VALIDATION_ERROR');

    // A foreign origin is rejected by the mounted global CSRF middleware.
    const crossOrigin = await makeRequest(port, {
      method: 'POST',
      path: '/api/auth/register',
      headers: { Origin: 'https://evil.example' },
    }, { username: 'hiker', email: 'hiker@example.com', password: 'long-enough' });
    assert.equal(crossOrigin.status, 403);
    assert.equal(crossOrigin.body.code, 'CSRF_ORIGIN_MISMATCH');

    // GET logout is retained only as a compatibility redirect and cannot
    // destroy the session or invoke logout side effects.
    const getLogout = await makeRequest(port, { method: 'GET', path: '/api/auth/logout' });
    assert.equal(getLogout.status, 302);
    assert.equal(getLogout.headers.location, '/login.html');

    // ── POST /api/auth/profile (single name concept) ───────────────
    // Unauthenticated: requireAuth rejects before the service runs.
    const profileUnauth = await makeRequest(port, {
      method: 'POST',
      path: '/api/auth/profile',
      headers: { Origin: 'http://127.0.0.1:' + port },
    }, { name: 'Alex' });
    assert.equal(profileUnauth.status, 401);
    assert.equal(profileUnauth.body.error, 'Authentication required.');

    // Invalid body: the route schema rejects before the service runs.
    const profileInvalid = await makeRequest(port, {
      method: 'POST',
      path: '/api/auth/profile',
      headers: { Origin: 'http://127.0.0.1:' + port, 'x-test-auth': '1' },
    }, { name: '   ' });
    assert.equal(profileInvalid.status, 400);
    assert.equal(profileInvalid.body.code, 'AUTH_VALIDATION_ERROR');

    // Authenticated + valid: service runs and the public user DTO returns.
    const profileOk = await makeRequest(port, {
      method: 'POST',
      path: '/api/auth/profile',
      headers: { Origin: 'http://127.0.0.1:' + port, 'x-test-auth': '1' },
    }, { name: 'Alex' });
    assert.equal(profileOk.status, 200);
    assert.equal(profileOk.body.success, true);
    assert.equal(profileOk.body.user.id, 'u1');

    // Foreign origin: rejected by the mounted global CSRF middleware.
    const profileCrossOrigin = await makeRequest(port, {
      method: 'POST',
      path: '/api/auth/profile',
      headers: { Origin: 'https://evil.example', 'x-test-auth': '1' },
    }, { name: 'Alex' });
    assert.equal(profileCrossOrigin.status, 403);
    assert.equal(profileCrossOrigin.body.code, 'CSRF_ORIGIN_MISMATCH');

    // The mounted OAuth limiter must reject abuse before provider setup. The
    // test uses the deliberately unconfigured provider branch, so no OAuth
    // network call or secret is needed.
    let oauthLast;
    for (let i = 0; i < 31; i += 1) {
      oauthLast = await makeRequest(port, { method: 'GET', path: '/api/auth/google' });
    }
    assert.equal(oauthLast.status, 429);
    assert.equal(oauthLast.body.code, 'RATE_LIMITED');

    // Email verification is a token-link GET exception to CSRF, so its own
    // IP limiter must be exercised at the mounted route boundary.
    let verificationLast;
    for (let i = 0; i < 31; i += 1) {
      verificationLast = await makeRequest(port, {
        method: 'GET',
        path: '/api/auth/verify-email/test-token-' + i,
      });
    }
    assert.equal(verificationLast.status, 429);
    assert.equal(verificationLast.body.code, 'RATE_LIMITED');

    console.log('auth.integration.tests.js: all assertions passed');
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
})().catch((error) => {
  console.error('auth.integration.tests.js FAILED:', error);
  process.exitCode = 1;
});
