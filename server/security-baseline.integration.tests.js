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

  console.log('security-baseline.integration.tests.js: all assertions passed');
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
