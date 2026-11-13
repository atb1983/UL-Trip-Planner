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
  assert.equal(
    getGoogleCallbackUrl({ appBaseUrl: 'https://tripdialed.app///' }),
    'https://tripdialed.app/api/auth/google/callback',
    'every trailing slash is stripped before the callback path is appended',
  );
  // No APP_BASE_URL configured: the request origin wins. `req.protocol` is
  // https behind Render's proxy only because `trust proxy` is set; this is
  // what stops the authorize leg from sending http://….onrender.com.
  assert.equal(
    getGoogleCallbackUrl({
      req: { protocol: 'https', get: (name) => (name === 'host' ? 'trip-dialed-app.onrender.com' : '') },
    }),
    'https://trip-dialed-app.onrender.com/api/auth/google/callback',
    'request-derived callback follows the trusted proxy https origin',
  );
  assert.equal(
    getGoogleCallbackUrl({ appBaseUrl: 'https://tripdialed.app', production: true }),
    'https://tripdialed.app/api/auth/google/callback',
    'production accepts an https callback base',
  );
  assert.throws(
    () => getGoogleCallbackUrl({ appBaseUrl: 'http://tripdialed.app', production: true }),
    /https/,
    'production refuses an http callback base instead of sending Google a mismatched redirect_uri',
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

  const buildApp = async (sessionUser = '507f1f77bcf86cd799439011') => {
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
      req.session.passport = { user: sessionUser };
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

  const runScenario = async ({ findById, sessionUser = '507f1f77bcf86cd799439011' }) => {
    User.findById = findById;
    const { port, server, store } = await buildApp(sessionUser);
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

  // ── Session epoch: a password change ends every other session ─────────
  // The session carries the account's epoch; the deserializer rejects a
  // session whose epoch is older than the account's. This is the contract
  // that makes a password change or reset (which bump the counter) actually
  // revoke sessions that were minted before it.
  const epochDoc = {
    _id: '507f1f77bcf86cd799439011',
    id: '507f1f77bcf86cd799439011',
    sessionEpoch: 2,
  };

  // 6) A session minted before epoch tracking (bare id, read as epoch 0)
  //    still restores an account that has never bumped its epoch. Existing
  //    sign-ins must survive the deploy that introduced this.
  result = await runScenario({ findById: async () => ({ ...epochDoc, sessionEpoch: 0 }) });
  assert.deepEqual(result.whoami.body, { authed: true },
    'legacy bare-id session restores an account still at epoch 0');

  // 7) Same bare-id session once the account has bumped → revoked.
  result = await runScenario({ findById: async () => epochDoc });
  assert.deepEqual(result.whoami.body, { authed: false },
    'a session older than the last password change is rejected');

  // 8) A session stamped with the current epoch → restored.
  result = await runScenario({
    findById: async () => epochDoc,
    sessionUser: { id: epochDoc.id, epoch: 2 },
  });
  assert.deepEqual(result.whoami.body, { authed: true },
    'a session stamped with the account current epoch restores');

  // 9) Stale epoch → rejected (the case a stolen cookie hits).
  result = await runScenario({
    findById: async () => epochDoc,
    sessionUser: { id: epochDoc.id, epoch: 1 },
  });
  assert.deepEqual(result.whoami.body, { authed: false },
    'a session one epoch behind the account is rejected');

  // 10) What gets serialized is the source of all of the above: the session
  //     must carry { id, epoch }, not the bare id.
  {
    const app = express();
    const store = new session.MemoryStore();
    app.use(session({ secret: 'epoch-secret', resave: false, saveUninitialized: false, store }));
    app.use(passportLib.initialize());
    app.use(passportLib.session());
    app.get('/login', (req, res) => {
      req.login(epochDoc, (err) => res.status(err ? 500 : 200).end(err ? 'fail' : 'ok'));
    });
    const server = await new Promise((resolve) => {
      const listener = app.listen(0, '127.0.0.1', () => resolve(listener));
    });
    try {
      await makeRequest(server.address().port, { path: '/login' });
      const sessions = await new Promise((resolve) => {
        store.all((_err, all) => resolve(Object.values(all || {})));
      });
      const payload = sessions.map((s) => s && s.passport && s.passport.user).find(Boolean);
      assert.deepEqual(payload, { id: epochDoc.id, epoch: 2 },
        'the serialized session carries the account epoch alongside its id');
    } finally {
      await new Promise((resolve) => server.close(resolve));
    }
  }

  User.findById = realFindById;

  // ── Login must not enumerate by TIMING ──────────────────────────────
  // The generic "Invalid email or password" message is only half the
  // defence. If the no-such-account branch returns without running bcrypt,
  // that branch is faster, and the timing gap answers the same question the
  // message refuses to — which accounts are registered.
  //
  // These assertions are on the WORK DONE, not on wall-clock: a timing test
  // asserts on elapsed milliseconds, that is inherently flaky and it passes
  // for the wrong reason on a loaded CI box. Counting the bcrypt compares
  // proves both branches pay the same deliberate cost, deterministically.
  User.findById = realFindById;
  const bcrypt = require('bcrypt');
  const realCompare = bcrypt.compare;
  const realFindOne = User.findOne;

  const buildLoginApp = async () => {
    const app = express();
    app.use(express.json());
    app.use(session({
      secret: 'login-timing-secret',
      resave: false,
      saveUninitialized: false,
      store: new session.MemoryStore(),
    }));
    app.use(passportLib.initialize());
    app.use(passportLib.session());
    setupPassport(passportLib, { port: 0, appBaseUrl: '' });
    app.post('/login', (req, res, next) => {
      passportLib.authenticate('local', (err, user) => {
        if (err) return next(err);
        return res.status(user ? 200 : 401).json({ ok: !!user });
      })(req, res, next);
    });
    app.use((err, req, res, next) => res.status(500).json({ error: err && err.message }));
    return new Promise((resolve) => {
      const server = app.listen(0, '127.0.0.1', () => resolve(server));
    });
  };

  const attemptLogin = async (server, email, password) => {
    const port = server.address().port;
    const res = await fetch(`http://127.0.0.1:${port}/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password }),
    });
    return { status: res.status, body: await res.json() };
  };

  let compareCalls = [];
  bcrypt.compare = (...args) => { compareCalls.push(args); return realCompare(...args); };

  // A) No such account — must still burn a bcrypt compare.
  compareCalls = [];
  User.findOne = () => ({ select: async () => null });
  let srv = await buildLoginApp();
  let out = await attemptLogin(srv, 'nobody@example.com', 'guess-password');
  await new Promise((r) => srv.close(r));

  assert.equal(out.status, 401, 'unknown account still fails closed with 401');
  assert.equal(
    compareCalls.length, 1,
    'unknown account still pays exactly one bcrypt compare — otherwise the '
    + 'faster response enumerates registered emails',
  );
  assert.match(
    String(compareCalls[0] && compareCalls[0][1]),
    /^\$2[aby]\$\d{2}\$/,
    'the equaliser argument is a real bcrypt hash, so the cost is real work '
    + 'rather than a skipped await',
  );

  // B) Existing account, wrong password — the same single compare.
  compareCalls = [];
  User.findOne = () => ({
    select: async () => ({ _id: '507f1f77bcf86cd799439011', password: await realCompare ? undefined : undefined }),
  });
  // Use a genuine hash so the branch does real work too.
  const realHash = await new Promise((resolve, reject) => {
    require('bcrypt').hash('correct-horse-battery-staple', 10, (e, h) => (e ? reject(e) : resolve(h)));
  });
  User.findOne = () => ({ select: async () => ({ _id: '507f1f77bcf86cd799439011', password: realHash }) });
  srv = await buildLoginApp();
  out = await attemptLogin(srv, 'member@example.com', 'wrong-password');
  await new Promise((r) => srv.close(r));

  assert.equal(out.status, 401, 'wrong password fails closed with 401');
  assert.equal(compareCalls.length, 1, 'wrong password pays exactly one bcrypt compare');
  assert.equal(
    compareCalls[0][1], realHash,
    'the real account hash is what gets compared — the equaliser is scoped to '
    + 'the missing-account branch and does not mask a genuine verify',
  );

  // C) The cost FACTOR must match, or the signal just moves rather than goes.
  // auth.service.mjs hashes records at cost 10; a cost-12 equaliser would make
  // the unknown-account branch SLOWER than a real verify — still enumerable,
  // now inverted.
  const costOf = (hash) => hash.split('$')[2];
  assert.equal(
    costOf(compareCalls[0][1]), '10',
    'the equaliser hash uses the same cost factor as stored password hashes',
  );

  bcrypt.compare = realCompare;
  User.findOne = realFindOne;

  console.log('passport.tests.js: all assertions passed');
})().catch((error) => {
  console.error('passport.tests.js FAILED:', error);
  process.exitCode = 1;
});
