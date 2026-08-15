'use strict';

const assert = require('node:assert/strict');
const http = require('node:http');
const express = require('express');
const session = require('express-session');
const passportLib = require('passport');
const mongoose = require('mongoose');

function makeRequest(port, options = {}, body) {
  return new Promise((resolve, reject) => {
    const req = http.request({
      host: '127.0.0.1',
      port,
      method: options.method || 'GET',
      path: options.path || '/',
      headers: options.headers || {},
    }, (res) => {
      let text = '';
      res.setEncoding('utf8');
      res.on('data', (chunk) => { text += chunk; });
      res.on('end', () => {
        let parsed = null;
        try { parsed = text ? JSON.parse(text) : null; } catch (_) { /* non-JSON */ }
        resolve({ status: res.statusCode, headers: res.headers, body: parsed, text });
      });
    });
    req.on('error', reject);
    if (body) req.write(JSON.stringify(body));
    req.end();
  });
}

function cookieHeader(res) {
  const setCookie = res.headers['set-cookie'];
  return (setCookie && setCookie[0] ? setCookie[0].split(';')[0] : '');
}

(async () => {
  const { setupPassport, getGoogleCallbackUrl } = await import('./passport.mjs');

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

  // ── Stale-session deserialization harness ─────────────────────────
  // A session whose passport.user no longer resolves to a user document
  // (deleted account, wiped DB, corrupt session) must degrade to an
  // unauthenticated request — NOT throw "Failed to deserialize user out
  // of session" (a 500). Passport clears the session user on `false`,
  // so the leftover session can never authenticate again.
  if (!mongoose.models.User) {
    mongoose.model('User', new mongoose.Schema({}));
  }
  const User = mongoose.model('User');
  const realFindById = User.findById;

  const buildApp = async () => {
    const app = express();
    const store = new session.MemoryStore();
    app.use(session({
      secret: 'passport-test-secret',
      resave: false,
      saveUninitialized: false,
      store,
    }));
    app.use(passportLib.initialize());
    app.use(passportLib.session());
    setupPassport(passportLib, { port: 0, appBaseUrl: '' });

    // Seed a session that references a user id, then check who we are.
    app.get('/seed', (req, res) => {
      req.session.passport = { user: '507f1f77bcf86cd799439011' };
      res.status(200).end('ok');
    });
    app.get('/whoami', (req, res) => {
      res.status(200).json({ authed: !!req.user });
    });
    // Express default error handler: any thrown/errored deserialization
    // would surface here as a 500 — exactly the regression we guard.
    app.use((err, req, res, next) => {
      res.status(500).json({ error: err && err.message });
    });

    const server = await new Promise((resolve) => {
      const listener = app.listen(0, '127.0.0.1', () => resolve(listener));
    });
    return { port: server.address().port, server, store };
  };

  const runScenario = async ({ findById }) => {
    User.findById = findById;
    const { port, server, store } = await buildApp();
    try {
      const seeded = await makeRequest(port, { path: '/seed' });
      assert.equal(seeded.status, 200, 'seed request succeeds');
      const cookie = cookieHeader(seeded);
      assert.ok(cookie, 'seed response sets a session cookie');

      const whoami = await makeRequest(port, { path: '/whoami', headers: { Cookie: cookie } });
      return { whoami, sid: cookie.replace('sid=', '') };
    } finally {
      await new Promise((resolve) => server.close(resolve));
    }
  };

  // 1) Stale but well-formed ObjectId → resolves null → authed:false, no 500.
  let result = await runScenario({ findById: async () => null });
  assert.equal(result.whoami.status, 200, 'stale user id: request succeeds (no 500)');
  assert.deepEqual(result.whoami.body, { authed: false }, 'stale user id: session user is not restored');

  // 2) The exact crash shape — findById resolves undefined instead of null.
  result = await runScenario({ findById: async () => undefined });
  assert.equal(result.whoami.status, 200, 'undefined resolution: request succeeds (no "Failed to deserialize")');
  assert.deepEqual(result.whoami.body, { authed: false }, 'undefined resolution: session user is not restored');

  // 3) Malformed ObjectId (mongoose CastError) → treated as no such user.
  result = await runScenario({
    findById: async () => { const e = new Error('Cast to ObjectId failed'); e.name = 'CastError'; throw e; },
  });
  assert.equal(result.whoami.status, 200, 'CastError: request succeeds (no 500)');
  assert.deepEqual(result.whoami.body, { authed: false }, 'CastError: session user is not restored');

  // 4) Control: a resolvable user doc restores the session normally.
  const doc = { _id: '507f1f77bcf86cd799439011', id: '507f1f77bcf86cd799439011', displayName: 'Hiker' };
  result = await runScenario({ findById: async () => doc });
  assert.equal(result.whoami.status, 200, 'valid user: request succeeds');
  assert.deepEqual(result.whoami.body, { authed: true }, 'valid user: session is restored');

  // 5) Genuine DB error (non-Cast) must NOT clear the session silently —
  //    it surfaces as an error so the session survives the outage.
  result = await runScenario({ findById: async () => { throw new Error('database connection lost'); } });
  assert.equal(result.whoami.status, 500, 'DB outage: surfaces as an error, not silent logout');
  assert.match(result.whoami.body.error, /database connection lost/, 'DB outage: error message preserved');

  User.findById = realFindById;

  console.log('passport.tests.js: all assertions passed');
})().catch((error) => {
  console.error('passport.tests.js FAILED:', error);
  process.exitCode = 1;
});
