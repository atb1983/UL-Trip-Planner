'use strict';

/**
 * The session deserializer must exist BEFORE passport.session() can be reached.
 *
 * Reported failure (repeated in the dev server log):
 *
 *   🗄️ [DB] Session store client bound to the single mongoose pool
 *   Error: Failed to deserialize user out of session
 *       at pass (node_modules/passport/lib/authenticator.js:341:19)
 *       at Authenticator.deserializeUser (...)
 *       at SessionStrategy.authenticate (...)
 *
 * Sequence that produced it: the listener is bound before Mongo connects
 * (deliberately, so liveness probes work mid-boot), the session store comes
 * alive as soon as the pool connects, `await ensureIndexesForConnection(db)`
 * runs after that, and only then does startServer() call setupAuthentication()
 * — which was the only place a deserializer was registered. A request carrying
 * a session cookie that landed in that window ran passport.session() against an
 * empty deserializer stack, and passport throws for it (500 for a request that
 * is really "signed in, still starting").
 *
 * This file reproduces that window exactly — a session cookie with passport.user
 * and nothing registered — asserts the failure it caused, then asserts the fix
 * (registerSessionSerialization) resolves the SAME session normally.
 */

const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const express = require('express');
const session = require('express-session');
const passportLib = require('passport');
const mongoose = require('mongoose');

const KNOWN_ID = '507f1f77bcf86cd799439011';
const UNKNOWN_ID = '507f1f77bcf86cd799439099';

function listen(app) {
  return new Promise((resolve) => {
    const server = app.listen(0, '127.0.0.1', () => resolve(server));
  });
}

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
  const { registerSessionSerialization } = await import('./passport.mjs');

  // The User model the deserializer resolves per request. Stubbed so this file
  // needs no database: `findById` is the seam that would query Mongo.
  const User = mongoose.model('User', new mongoose.Schema({ email: String }));
  User.findById = (id) => Promise.resolve(id === KNOWN_ID
    ? { _id: id, id: id, email: 'someone@example.test' }
    : null);

  const passport = passportLib;
  const errors = [];
  const app = express();
  app.use(session({ secret: 'boot-window-test', resave: false, saveUninitialized: true }));
  app.use(passport.initialize());
  app.use(passport.session());
  // Seed a session that references a user — the state a real browser sends.
  app.get('/seed', (req, res) => {
    req.session.passport = { user: req.query.id || UNKNOWN_ID };
    res.json({ ok: true });
  });
  app.get('/whoami', (req, res) => res.json({ authed: !!req.user }));
  // What the app's own error handler does with a thrown strategy error: 500.
  app.use((err, req, res, next) => {
    void next;
    errors.push(err && err.message);
    res.status(500).json({ error: err && err.message });
  });

  const server = await listen(app);
  const port = server.address().port;

  try {
    // ── 1. The reported failure: a session cookie while nothing is registered.
    const seed = await makeRequest(port, { path: '/seed' });
    const cookie = cookieHeader(seed);
    assert.ok(cookie, 'precondition: the seed response sets a session cookie');

    const before = await makeRequest(port, { path: '/whoami', headers: { cookie } });
    assert.equal(before.status, 500,
      'an empty deserializer stack fails the request (this is the reported 500)');
    assert.equal(before.body && before.body.error, 'Failed to deserialize user out of session',
      'and the error is passport\'s own "Failed to deserialize user out of session" (got '
        + JSON.stringify(before.body) + ')');

    // ── 2. The fix: registering the session (de)serializer — what the boot path
    //      now does when it mounts passport.session().
    assert.equal(registerSessionSerialization(passport), true,
      'registerSessionSerialization registers on first call');

    const after = await makeRequest(port, { path: '/whoami', headers: { cookie } });
    assert.equal(after.status, 200,
      'with the deserializer registered the SAME session no longer errors (got ' + after.status + ')');
    assert.deepEqual(after.body, { authed: false },
      'a session for a user that no longer exists degrades to unauthenticated');
    assert.equal(errors.length, 1,
      'and no new strategy error was recorded (got ' + JSON.stringify(errors) + ')');

    // ── 3. Control: a session whose user resolves is still restored normally.
    const seedKnown = await makeRequest(port, { path: '/seed?id=' + KNOWN_ID });
    const knownCookie = cookieHeader(seedKnown);
    const known = await makeRequest(port, { path: '/whoami', headers: { cookie: knownCookie } });
    assert.equal(known.status, 200, 'a resolvable session is restored');
    assert.deepEqual(known.body, { authed: true },
      'and the request is authenticated (got ' + JSON.stringify(known.body) + ')');

    // ── 4. Idempotent: the boot path and setupPassport both call it, and a
    //      second deserializer must never stack up behind the first.
    assert.equal(registerSessionSerialization(passport), false,
      'a second registration is a no-op');
    const knownAgain = await makeRequest(port, { path: '/whoami', headers: { cookie: knownCookie } });
    assert.deepEqual(knownAgain.body, { authed: true },
      'and the session still restores through the single deserializer');

    // ── 5. Wiring: it is registered where passport.session() is mounted, which
    //      is what makes the window unreachable. (server.js loads the middleware
    //      before it compiles the User model, so the model is resolved per
    //      request inside the deserializer — asserted by the stub above working.)
    const middlewareSrc = fs.readFileSync(
      path.join(__dirname, '..', 'bootstrap', 'middleware.mjs'), 'utf8');
    const registerAt = middlewareSrc.indexOf('registerSessionSerialization(passport)');
    const mountAt = middlewareSrc.indexOf('app.use(passport.session())');
    assert.ok(registerAt !== -1 && mountAt !== -1 && registerAt < mountAt,
      'bootstrap/middleware.mjs registers the session deserializer before mounting passport.session()');
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }

  console.log('passport session boot window: all assertions passed');
})().catch((err) => {
  console.error(err && err.stack ? err.stack : err);
  process.exit(1);
});
