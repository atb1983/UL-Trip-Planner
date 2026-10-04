'use strict';

const assert = require('node:assert/strict');
const http = require('node:http');
const express = require('express');
const session = require('express-session');
const {
  applyPrivateCacheHeaders,
  applySecurityHeaders,
  getSessionClearCookieOptions,
  getSessionCookieOptions,
} = require('./security-baseline');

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

(async () => {
  const app = express();
  app.use((req, res, next) => {
    applySecurityHeaders(res, { NODE_ENV: 'production' });
    next();
  });
  app.use('/api', (req, res, next) => {
    applyPrivateCacheHeaders(res);
    next();
  });
  app.get('/api/auth/check', (_req, res) => res.json({ authenticated: false }));
  app.get('/assets/app.js', (_req, res) => res.type('js').send('ok'));

  // Mirror the post-session middleware path used by server.js for a
  // user-specific non-API response (app shell/export compatibility routes).
  app.use((req, res, next) => {
    req.isAuthenticated = () => true;
    next();
  });
  app.use((req, res, next) => {
    if (req.isAuthenticated()) applyPrivateCacheHeaders(res);
    next();
  });
  app.get('/protected/app.js', (_req, res) => res.type('js').send('private'));

  const server = await listen(app);
  try {
    const apiResponse = await request(server, { path: '/api/auth/check' });
    assert.equal(apiResponse.statusCode, 200);
    assert.match(apiResponse.headers['cache-control'], /no-store/);
    assert.equal(apiResponse.headers.pragma, 'no-cache');
    assert.equal(apiResponse.headers['x-content-type-options'], 'nosniff');
    assert.equal(apiResponse.headers['x-frame-options'], 'SAMEORIGIN');
    assert.equal(apiResponse.headers['strict-transport-security'], 'max-age=31536000; includeSubDomains');

    const assetResponse = await request(server, { path: '/assets/app.js' });
    assert.equal(assetResponse.statusCode, 200);
    assert.equal(assetResponse.headers['cache-control'], undefined);
    assert.equal(assetResponse.headers['x-content-type-options'], 'nosniff');

    const privateAssetResponse = await request(server, { path: '/protected/app.js' });
    assert.equal(privateAssetResponse.statusCode, 200);
    assert.match(privateAssetResponse.headers['cache-control'], /no-store/);

    // ── The CSP as it actually arrives over the wire ──────────────────────────
    // The unit test reads the policy off a response STUB. This asserts the
    // header survives the real Express/http path, and — the regression that
    // broke the app — that the nonce is gone.
    const prodCsp = apiResponse.headers['content-security-policy'];
    assert.ok(prodCsp, 'the CSP header reaches the client');
    assert.equal(prodCsp.includes('nonce-'), false,
      'no nonce in the served policy: nothing stamps one onto an element, and a '
        + "nonce makes the browser IGNORE 'unsafe-inline' in that directive — which "
        + 'is what blocked every one of the 93 inline scripts in the built app');
    assert.match(prodCsp, /script-src [^;]*'unsafe-inline'/,
      'inline scripts are permitted again');
    assert.ok(!/script-src [^;]*'unsafe-eval'/.test(prodCsp)
      && /style-src [^;]*'unsafe-inline'/.test(prodCsp)
      && /style-src-attr 'unsafe-inline'/.test(prodCsp),
    'production policy: no unsafe-eval, inline styles allowed, style attributes stated');
    assert.match(prodCsp, /object-src 'none'/);
    assert.match(prodCsp, /frame-ancestors 'none'/);
    assert.match(prodCsp, /upgrade-insecure-requests/);
  } finally {
    await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  }

  const cookieApp = express();
  cookieApp.set('trust proxy', 1);
  cookieApp.use(session({
    name: 'tripdialed.sid',
    secret: 'a'.repeat(64),
    resave: false,
    saveUninitialized: true,
    cookie: getSessionCookieOptions({ NODE_ENV: 'production' }),
  }));
  cookieApp.get('/login', (req, res) => {
    req.session.userId = 'user-1';
    res.json({ ok: true });
  });
  cookieApp.get('/logout', (req, res) => {
    req.session.destroy((error) => {
      if (error) return res.status(500).json({ error: 'Logout failed' });
      res.clearCookie('tripdialed.sid', getSessionClearCookieOptions({ NODE_ENV: 'production' }));
      return res.json({ ok: true });
    });
  });

  const cookieServer = await listen(cookieApp);
  try {
    const loginResponse = await request(cookieServer, {
      path: '/login',
      headers: { 'X-Forwarded-Proto': 'https' },
    });
    const setCookie = loginResponse.headers['set-cookie']?.[0] || '';
    assert.match(setCookie, /^tripdialed\.sid=/);
    assert.match(setCookie, /HttpOnly/i);
    assert.match(setCookie, /Secure/i);
    assert.match(setCookie, /SameSite=Lax/i);
    // Express serializes `maxAge` as an Expires date in this version; the
    // helper unit test pins the exact millisecond value while this HTTP test
    // verifies that an expiration attribute is emitted.
    assert.match(setCookie, /Expires=/i);

    const logoutResponse = await request(cookieServer, {
      path: '/logout',
      headers: { Cookie: setCookie.split(';')[0] },
    });
    assert.equal(logoutResponse.statusCode, 200);
    assert.match(logoutResponse.headers['set-cookie']?.[0] || '', /^tripdialed\.sid=;/);
  } finally {
    await new Promise((resolve, reject) => cookieServer.close((error) => error ? reject(error) : resolve()));
  }

  // ── The environment reaches the header over real HTTP ──────────────────────
  // The duplicate-declaration regression meant the trailing copies of every
  // helper read `process.env` and ignored the argument they were handed. Proved
  // here the way it actually bit: two servers, same process, same NODE_ENV, one
  // asked for production and one for development — and they must differ.
  const envApp = express();
  envApp.get('/as-prod', (req, res) => {
    applySecurityHeaders(res, { NODE_ENV: 'production' });
    res.json({ ok: true });
  });
  envApp.get('/as-dev', (req, res) => {
    applySecurityHeaders(res, { NODE_ENV: 'development' });
    res.json({ ok: true });
  });
  const envServer = await listen(envApp);
  try {
    const prodOverHttp = await request(envServer, { path: '/as-prod' });
    const devOverHttp = await request(envServer, { path: '/as-dev' });

    assert.notEqual(prodOverHttp.headers['content-security-policy'], devOverHttp.headers['content-security-policy'],
      'the env ARGUMENT selects the policy over the wire (these run in one process)');
    assert.equal(prodOverHttp.headers['strict-transport-security'], 'max-age=31536000; includeSubDomains',
      'HSTS is emitted for the production route');
    assert.equal(devOverHttp.headers['strict-transport-security'], undefined,
      'and NOT for the development route — the regression under test');
    assert.match(devOverHttp.headers['content-security-policy'], /'unsafe-eval'/,
      "development keeps 'unsafe-eval' for the dev server");
    assert.match(devOverHttp.headers['content-security-policy'], /http:\/\/localhost:\*/,
      'and reaches the loopback dev server');
  } finally {
    await new Promise((resolve, reject) => envServer.close((error) => error ? reject(error) : resolve()));
  }

  console.log('security-baseline.integration.tests.js: all assertions passed');
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
