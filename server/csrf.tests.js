'use strict';

const assert = require('node:assert/strict');
const {
  CSRF_COOKIE_NAME,
  createCsrfProtection,
  createCsrfTokenHandler,
  getExpectedOrigin,
  getOrCreateCsrfToken,
  sameOrigin,
} = require('./csrf');

function makeReq(overrides = {}) {
  const headers = {
    host: 'localhost:3000',
    ...(overrides.headers || {}),
  };
  const req = {
    method: 'POST',
    protocol: 'http',
    path: '/api/test',
    headers,
    session: overrides.session !== undefined ? overrides.session : { csrfToken: 's'.repeat(32) },
    requestId: 'req-csrf-1',
    get(name) {
      const lower = String(name).toLowerCase();
      return headers[lower] || headers[name];
    },
    ...overrides,
  };
  if (overrides.headers) req.headers = headers;
  return req;
}

function makeRes() {
  const state = { statusCode: 200, cookies: [], body: null };
  return {
    _state: state,
    cookie(name, value, options) { state.cookies.push({ name, value, options }); },
    status(code) { state.statusCode = code; return this; },
    json(body) { state.body = body; return this; },
  };
}

function run(middleware, req) {
  const res = makeRes();
  let nextCalls = 0;
  return new Promise((resolve) => {
    middleware(req, res, () => { nextCalls += 1; resolve({ res, nextCalls }); });
    setImmediate(() => resolve({ res, nextCalls }));
  });
}

const env = { NODE_ENV: 'production', APP_BASE_URL: 'https://app.tripdialed.test' };

// Keep the structured security logger quiet during tests.
function makeMiddleware(extra) {
  return createCsrfProtection({ env, log: () => {}, ...extra });
}

(async () => {

  // 1. Safe methods pass through.
  {
    const middleware = makeMiddleware();
    const req = makeReq({ method: 'GET', headers: { host: 'app.tripdialed.test', origin: 'https://evil.example' } });
    const result = await run(middleware, req);
    assert.equal(result.nextCalls, 1, 'GET passes even with a foreign Origin header');
  }

  // 2. Same-origin Origin passes.
  {
    const middleware = makeMiddleware();
    const req = makeReq({ protocol: 'https', headers: { host: 'app.tripdialed.test', origin: 'https://app.tripdialed.test' } });
    const result = await run(middleware, req);
    assert.equal(result.nextCalls, 1, 'same-origin POST passes');
  }

  // 3. Cross-origin Origin is rejected with a stable code.
  {
    const middleware = makeMiddleware();
    const req = makeReq({ protocol: 'https', headers: { host: 'app.tripdialed.test', origin: 'https://evil.example' } });
    const result = await run(middleware, req);
    assert.equal(result.nextCalls, 0);
    assert.equal(result.res._state.statusCode, 403);
    assert.equal(result.res._state.body.code, 'CSRF_ORIGIN_MISMATCH');
  }

  // 4. No Origin/Referer and no token → fail closed.
  {
    const middleware = makeMiddleware();
    const req = makeReq({ headers: { host: 'app.tripdialed.test' } });
    const result = await run(middleware, req);
    assert.equal(result.nextCalls, 0);
    assert.equal(result.res._state.statusCode, 403);
    assert.equal(result.res._state.body.code, 'CSRF_TOKEN_INVALID');
  }

  // 5. Valid X-CSRF-Token header passes the non-browser path.
  {
    const middleware = makeMiddleware();
    const session = { csrfToken: 'a'.repeat(32) };
    const req = makeReq({ headers: { host: 'app.tripdialed.test', 'x-csrf-token': 'a'.repeat(32) }, session });
    const result = await run(middleware, req);
    assert.equal(result.nextCalls, 1, 'token header matches the session token');
  }

  // 6. Wrong token is rejected.
  {
    const middleware = makeMiddleware();
    const session = { csrfToken: 'a'.repeat(32) };
    const req = makeReq({ headers: { host: 'app.tripdialed.test', 'x-csrf-token': 'b'.repeat(32) }, session });
    const result = await run(middleware, req);
    assert.equal(result.nextCalls, 0);
    assert.equal(result.res._state.statusCode, 403);
    assert.equal(result.res._state.body.code, 'CSRF_TOKEN_INVALID');
  }

  // 7. No session at all → fail closed (never silently accept).
  {
    const middleware = makeMiddleware();
    const req = makeReq({ session: undefined, headers: { host: 'app.tripdialed.test' } });
    const result = await run(middleware, req);
    assert.equal(result.nextCalls, 0);
    assert.equal(result.res._state.statusCode, 403);
  }

  // 8. Referer fallback: same-origin Referer passes, foreign Referer fails.
  {
    const middleware = makeMiddleware();
    const same = await run(middleware, makeReq({
      protocol: 'https',
      headers: { host: 'app.tripdialed.test', referer: 'https://app.tripdialed.test/settings' },
    }));
    assert.equal(same.nextCalls, 1, 'same-origin Referer passes');

    const foreign = await run(middleware, makeReq({
      protocol: 'https',
      headers: { host: 'app.tripdialed.test', referer: 'https://evil.example/login' },
    }));
    assert.equal(foreign.nextCalls, 0);
    assert.equal(foreign.res._state.body.code, 'CSRF_ORIGIN_MISMATCH');
  }

  // 9. Cookie path (beacon compatibility): no Origin/Referer but the
  //    mirrored td_csrf_token cookie matches the session token.
  {
    const middleware = makeMiddleware();
    const session = { csrfToken: 'c'.repeat(32) };
    const req = makeReq({
      headers: {
        host: 'app.tripdialed.test',
        cookie: `tripdialed.sid=abc; ${CSRF_COOKIE_NAME}=${'c'.repeat(32)}`,
      },
      session,
    });
    const result = await run(middleware, req);
    assert.equal(result.nextCalls, 1, 'cookie token matches the session token (sendBeacon path)');
  }

  // 10. Cookie path with a mismatched cookie is rejected.
  {
    const middleware = makeMiddleware();
    const session = { csrfToken: 'c'.repeat(32) };
    const req = makeReq({
      headers: { host: 'app.tripdialed.test', cookie: `${CSRF_COOKIE_NAME}=${'d'.repeat(32)}` },
      session,
    });
    const result = await run(middleware, req);
    assert.equal(result.nextCalls, 0);
    assert.equal(result.res._state.body.code, 'CSRF_TOKEN_INVALID');
  }

  // 11. Token handler: generates once, mirrors into a cookie, returns token.
  {
    const handler = createCsrfTokenHandler(env);
    const session = {};
    const req = makeReq({ method: 'GET', session, headers: { host: 'app.tripdialed.test' } });
    const res = makeRes();
    handler(req, res);
    assert.equal(typeof res._state.body.token, 'string');
    assert.equal(res._state.body.token.length, 64, 'token is 32 random bytes as hex');
    assert.equal(session.csrfToken, res._state.body.token, 'token is stored on the session');
    const cookie = res._state.cookies.find((c) => c.name === CSRF_COOKIE_NAME);
    assert.ok(cookie, 'token is mirrored into the td_csrf_token cookie');
    assert.equal(cookie.value, res._state.body.token);
    assert.equal(cookie.options.httpOnly, false, 'cookie is readable by JS so fetch() can echo it');
    assert.equal(cookie.options.secure, true, 'cookie is Secure in production');
    assert.equal(cookie.options.sameSite, 'lax');

    // Second call returns the same token (idempotent).
    const session2 = { ...session };
    const res2 = makeRes();
    handler(makeReq({ method: 'GET', session: session2, headers: { host: 'app.tripdialed.test' } }), res2);
    assert.equal(res2._state.body.token, session.csrfToken, 'token is stable across calls');
  }

  // 12. getOrCreateCsrfToken reuses an existing valid token.
  {
    const session = { csrfToken: 'e'.repeat(32) };
    assert.equal(getOrCreateCsrfToken({ session }), session.csrfToken);
    const created = getOrCreateCsrfToken({ session: {} });
    assert.equal(created.length, 64);
  }

  // 13. sameOrigin / getExpectedOrigin helpers.
  assert.equal(sameOrigin('https://app.tripdialed.test', 'https://app.tripdialed.test'), true);
  assert.equal(sameOrigin('https://app.tripdialed.test:443', 'https://app.tripdialed.test'), true);
  assert.equal(sameOrigin('https://evil.example', 'https://app.tripdialed.test'), false);
  assert.equal(sameOrigin('not a url', 'https://app.tripdialed.test'), false);
  assert.equal(
    getExpectedOrigin(makeReq({ protocol: 'https', headers: { host: 'app.tripdialed.test' } }), env),
    'https://app.tripdialed.test'
  );

  console.log('csrf.tests.js: all assertions passed');
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
