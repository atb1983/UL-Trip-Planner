'use strict';

const assert = require('node:assert/strict');
const express = require('express');
const http = require('node:http');
const { createProvidersRouter } = require('./providers.routes.mjs');

function request(port, options, body) {
  return new Promise((resolve, reject) => {
    const req = http.request({
      host: '127.0.0.1',
      port,
      method: options.method || 'POST',
      path: options.path,
      headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
    }, (res) => {
      let text = '';
      res.setEncoding('utf8');
      res.on('data', (chunk) => { text += chunk; });
      res.on('end', () => resolve({ status: res.statusCode, body: text ? JSON.parse(text) : null }));
    });
    req.on('error', reject);
    req.end(JSON.stringify(body));
  });
}

(async () => {
  const app = express();
  app.use(express.json());
  let authenticated = true;
  const calls = [];
  const router = createProvidersRouter({
    ensureAuthenticated: (req, res, next) => {
      if (!authenticated) return res.status(401).json({ error: 'Authentication required.' });
      req.user = { id: 'user-1', isDeveloper: false };
      return next();
    },
    rateLimit: (_req, _res, next) => next(),
    getUser: async () => ({
      id: 'user-1',
      isDeveloper: false,
      apiKeys: { openrouteservice: 'encrypted-placeholder' },
    }),
    apiKeyCrypto: { decryptApiKeys: () => ({ openrouteservice: 'user-secret-route-key' }) },
    apiKeyEncryptionKey: 'test-key',
    getDevEnvKeys: () => ({ openrouteservice: 'developer-secret-route-key' }),
    buildEffectiveApiKeys: (userKeys, devKeys) => ({ openrouteservice: devKeys.openrouteservice || userKeys.openrouteservice }),
    externalFetch: async (url, options) => {
      calls.push({ url, options });
      return {
        status: 200,
        json: () => ({ type: 'FeatureCollection', features: [{ type: 'Feature' }] }),
      };
    },
  });
  app.use('/api/providers', router);

  const server = await new Promise((resolve) => {
    const listener = app.listen(0, '127.0.0.1', () => resolve(listener));
  });
  const port = server.address().port;
  try {
    const invalid = await request(port, { path: '/api/providers/openrouteservice/route' }, { profile: 'bad', coordinates: [[1, 2]] });
    assert.equal(invalid.status, 400);
    assert.equal(calls.length, 0);

    const verification = await request(port, { path: '/api/providers/openrouteservice/verify' }, { key: 'user-secret-route-key' });
    assert.equal(verification.status, 200);
    assert.equal(verification.body.valid, true);
    assert.equal(calls.length, 1);
    assert.equal(calls[0].options.headers.Authorization, 'user-secret-route-key');

    const valid = await request(port, { path: '/api/providers/openrouteservice/route' }, {
      profile: 'foot-hiking',
      coordinates: [[8.68, 49.41], [8.69, 49.42]],
    });
    assert.equal(valid.status, 200);
    assert.equal(valid.body.route.type, 'FeatureCollection');
    assert.equal(calls.length, 2);
    assert.equal(calls[1].options.headers.Authorization, 'user-secret-route-key');
    assert.ok(!JSON.stringify(valid.body).includes('user-secret-route-key'));
    assert.ok(!JSON.stringify(verification.body).includes('user-secret-route-key'));

    const invalidVerification = await request(port, { path: '/api/providers/openrouteservice/verify' }, { key: '' });
    assert.equal(invalidVerification.status, 400);
    assert.equal(calls.length, 2);

    authenticated = false;
    const unauthorized = await request(port, { path: '/api/providers/openrouteservice/route' }, {
      coordinates: [[8.68, 49.41], [8.69, 49.42]],
    });
    assert.equal(unauthorized.status, 401);

    console.log('providers.routes.tests.js: all assertions passed');
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
})().catch((error) => {
  console.error('providers.routes.tests.js FAILED:', error);
  process.exitCode = 1;
});
