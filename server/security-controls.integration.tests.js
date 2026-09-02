'use strict';

/**
 * server/security-controls.integration.tests.js — PR-R0.3/R0.4 wiring test.
 *
 * Composes the real middleware chain (request ID → session → CSRF → body
 * parser → route-level rate limiter) the way server/server.js does, but
 * without MongoDB, and drives it over HTTP with a cookie jar. This is the
 * layer that unit tests cannot cover: middleware ordering, req.session
 * availability at CSRF time, cookie naming, and the login-style same-origin
 * flow that production clients depend on.
 */

const assert = require('node:assert/strict');
const http = require('node:http');
const express = require('express');
const session = require('express-session');
const { createRequestIdMiddleware } = require('./request-context');
const { createCsrfProtection, createCsrfTokenHandler } = require('./csrf');
const { createRateLimiter, defaultKeyFn } = require('./rate-limit');

const TEST_ENV = { NODE_ENV: 'test' };

function request(server, { method = 'GET', path, headers = {}, body } = {}) {
  return new Promise((resolve, reject) => {
    const address = server.address();
    const payload = body ? JSON.stringify(body) : null;
    const req = http.request({
      host: address.address,
      port: address.port,
      method,
      path,
      headers: {
        Host: `127.0.0.1:${address.port}`,
        ...(payload ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload) } : {}),
        ...headers,
      },
    }, (res) => {
      const chunks = [];
      res.on('data', (chunk) => chunks.push(chunk));
      res.on('end', () => resolve({
        body: Buffer.concat(chunks).toString('utf8'),
        headers: res.headers,
        statusCode: res.statusCode,
      }));
    });
    req.on('error', reject);
    if (payload) req.write(payload);
    req.end();
  });
}

async function listen(app) {
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  return server;
}

function makeCookieJar() {
  let cookies = [];
  return {
    capture(res) {
      for (const setCookie of res.headers['set-cookie'] || []) {
        const nameValue = setCookie.split(';')[0];
        const name = nameValue.split('=')[0];
        cookies = cookies.filter((c) => !c.startsWith(`${name}=`));
        cookies.push(nameValue);
      }
    },
    header() {
      return cookies.join('; ');
    },
    headerWithout(name) {
      return cookies.filter((c) => !c.startsWith(`${name}=`)).join('; ');
    },
    get(name) {
      const entry = cookies.find((c) => c.startsWith(`${name}=`));
      return entry ? decodeURIComponent(entry.split('=').slice(1).join('=')) : undefined;
    },
  };
}

(async () => {
  const app = express();
  app.use(createRequestIdMiddleware());
  app.use(session({
    name: 'tripdialed.sid',
    secret: 'a'.repeat(64),
    resave: false,
    saveUninitialized: false,
    cookie: { httpOnly: true, sameSite: 'lax', secure: false },
  }));
  // Mirror the production mount: CSRF on all state-changing /api requests.
  app.use('/api', createCsrfProtection({ env: TEST_ENV, log: () => {} }));
  app.use(express.json());

  const loginLimiter = createRateLimiter({
    name: 'test:login',
    windowMs: 60_000,
    max: 3,
    keyFn: defaultKeyFn,
    log: () => {},
  });

  app.get('/api/csrf', createCsrfTokenHandler(TEST_ENV));
  app.post('/api/login-echo', loginLimiter, (_req, res) => res.json({ ok: true }));
  app.post('/api/protected', (_req, res) => res.json({ ok: true }));
  // Pre-auth-shaped route (login/register): the hardened contract keeps
  // these behind the SAME origin-or-token boundary as every other /api
  // mutation — there is no CSRF exemption for pre-auth POSTs.
  app.post('/api/auth/login', (_req, res) => res.json({ ok: true }));

  const server = await listen(app);
  const jar = makeCookieJar();
  const origin = 'http://127.0.0.1:' + server.address().port;

  try {
    // 1. GET /api/csrf issues a session cookie + token cookie + JSON token.
    const csrfRes = await request(server, { path: '/api/csrf' });
    assert.equal(csrfRes.statusCode, 200, 'csrf endpoint returns 200');
    jar.capture(csrfRes);
    const token = JSON.parse(csrfRes.body).token;
    assert.equal(typeof token, 'string');
    assert.equal(token.length, 64);
    assert.ok(jar.get('tripdialed.sid'), 'csrf GET creates the session cookie');
    assert.equal(jar.get('td_csrf_token'), token, 'cookie mirrors the session token');
    assert.match(csrfRes.headers['x-request-id'] || '', /^[0-9a-f-]{36}$/, 'X-Request-Id header is a UUID');

    // 2. Same-origin browser-style POST (Origin header + cookies) passes.
    const sameOrigin = await request(server, {
      method: 'POST',
      path: '/api/protected',
      headers: { Origin: origin, Cookie: jar.header() },
    });
    assert.equal(sameOrigin.statusCode, 200, 'same-origin POST passes');

    // 3. Cross-origin browser-style POST is rejected.
    const crossOrigin = await request(server, {
      method: 'POST',
      path: '/api/protected',
      headers: { Origin: 'https://evil.example', Cookie: jar.header() },
    });
    assert.equal(crossOrigin.statusCode, 403);
    assert.equal(JSON.parse(crossOrigin.body).code, 'CSRF_ORIGIN_MISMATCH');

    // 4. No Origin/Referer and no token → fail closed (session cookie only).
    const noToken = await request(server, {
      method: 'POST',
      path: '/api/protected',
      headers: { Cookie: jar.headerWithout('td_csrf_token') },
    });
    assert.equal(noToken.statusCode, 403);
    assert.equal(JSON.parse(noToken.body).code, 'CSRF_TOKEN_INVALID');

    // 5. Non-browser contract: session + X-CSRF-Token header passes.
    const withToken = await request(server, {
      method: 'POST',
      path: '/api/protected',
      headers: { Cookie: jar.header(), 'X-CSRF-Token': token },
    });
    assert.equal(withToken.statusCode, 200, 'valid token header passes the non-browser path');

    // 6. Cookie-only path (sendBeacon compatibility) passes without headers.
    const cookieOnly = await request(server, {
      method: 'POST',
      path: '/api/protected',
      headers: { Cookie: jar.header() },
    });
    assert.equal(cookieOnly.statusCode, 200, 'mirrored cookie alone satisfies the token check');

    // 7. Pre-auth routes are NOT exempt: login-shaped POST without
    //    Origin/Referer/token fails closed, same-origin passes, and a
    //    foreign origin is rejected exactly like any other mutation.
    const loginNoToken = await request(server, {
      method: 'POST',
      path: '/api/auth/login',
      headers: { Cookie: jar.headerWithout('td_csrf_token') },
    });
    assert.equal(loginNoToken.statusCode, 403, 'pre-auth POST without origin/token fails closed');
    assert.equal(JSON.parse(loginNoToken.body).code, 'CSRF_TOKEN_INVALID');

    const loginSameOrigin = await request(server, {
      method: 'POST',
      path: '/api/auth/login',
      headers: { Origin: origin, Cookie: jar.header() },
    });
    assert.equal(loginSameOrigin.statusCode, 200, 'pre-auth POST passes the same-origin check');

    const loginCrossOrigin = await request(server, {
      method: 'POST',
      path: '/api/auth/login',
      headers: { Origin: 'https://evil.example', Cookie: jar.header() },
    });
    assert.equal(loginCrossOrigin.statusCode, 403, 'pre-auth POST rejects a foreign origin');
    assert.equal(JSON.parse(loginCrossOrigin.body).code, 'CSRF_ORIGIN_MISMATCH');

    // 8. Rate limiter: 3 allowed, 4th rejected with Retry-After.
    let last = null;
    for (let i = 0; i < 4; i += 1) {
      last = await request(server, {
        method: 'POST',
        path: '/api/login-echo',
        headers: { Origin: origin, Cookie: jar.header() },
      });
    }
    assert.equal(last.statusCode, 429, '4th login-style request is rate-limited');
    assert.equal(JSON.parse(last.body).code, 'RATE_LIMITED');
    assert.equal(last.headers['retry-after'], '60');
  } finally {
    await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  }

  console.log('security-controls.integration.tests.js: all assertions passed');
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
