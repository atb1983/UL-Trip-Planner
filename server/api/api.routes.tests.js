'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const express = require('express');
const http = require('node:http');
const { createFeedbackRouter } = require('./feedback.routes.mjs');
const { createFeedbackService } = require('./feedback.service.mjs');
const { createHealthRouter } = require('./health.routes.mjs');
const { createTripsRouter, tripPayloadSchema } = require('./trips.routes.mjs');
const { createTripsService } = require('./trips.service.mjs');

function request(server, method, path, body) {
  return new Promise((resolve, reject) => {
    const port = server.address().port;
    const req = http.request({
      host: '127.0.0.1',
      port,
      method,
      path,
      headers: body ? { 'Content-Type': 'application/json' } : {},
    }, (res) => {
      let text = '';
      res.setEncoding('utf8');
      res.on('data', (chunk) => { text += chunk; });
      res.on('end', () => {
        let parsed = null;
        try { parsed = text ? JSON.parse(text) : null; } catch (_) { /* no JSON */ }
        resolve({ status: res.statusCode, body: parsed });
      });
    });
    req.on('error', reject);
    if (body) req.write(JSON.stringify(body));
    req.end();
  });
}

(async () => {
  const serverSource = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
  assert.equal((serverSource.match(/app\.use\('\/api\/feedback'/g) || []).length, 1);
  assert.equal((serverSource.match(/app\.use\('\/api\/health'/g) || []).length, 1);
  assert.equal((serverSource.match(/app\.use\('\/api\/trips'/g) || []).length, 1);
  assert.equal((serverSource.match(/app\.use\('\/api\/providers'/g) || []).length, 1);
  assert.doesNotMatch(serverSource, /app\.post\('\/api\/trips'/);
  assert.match(serverSource, /createProvidersRouter\(\{[\s\S]*rateLimit: rateLimits\.providers/);
  assert.ok(serverSource.indexOf("app.use('/api/health'") < serverSource.indexOf('const { db: connectedDb'), 'health mounts before database connection');
  assert.ok(serverSource.indexOf('const httpServer = app.listen') < serverSource.indexOf('const { db: connectedDb'), 'listener binds before database connection');

  const inserted = [];
  const sent = [];
  const db = {
    collection() {
      return { insertOne: async (doc) => { inserted.push(doc); return { insertedId: 'trip-1' }; } };
    },
  };
  const emailService = {
    canSendReal: () => false,
    escapeHtml: (value) => String(value).replace(/</g, '&lt;'),
    send: async (message) => { sent.push(message); },
  };
  const feedbackService = createFeedbackService({
    getDb: () => db,
    emailService,
    adminEmail: 'admin@example.com',
    getDevAdminEmail: () => 'dev@example.com',
  });
  const tripsService = createTripsService({ getDb: () => db });

  let readiness = {
    ready: false,
    dependencies: { mongoose: false, mongoClient: false, sessionStore: false },
    unreachable: ['mongoose', 'mongoClient', 'sessionStore'],
  };
  const app = express();
  app.use(express.json());
  const ensureAuthenticated = (req, res, next) => {
    req.user = { _id: { toString: () => 'user-1' }, email: 'hiker@example.com', username: 'Hiker' };
    next();
  };
  const rateLimit = (_req, _res, next) => next();
  app.use('/api/feedback', createFeedbackRouter({ feedbackService, ensureAuthenticated, rateLimit }));
  app.use('/api/health', createHealthRouter({ getReadinessState: () => readiness }));
  app.use('/api/trips', createTripsRouter({ tripsService, ensureAuthenticated, rateLimit }));

  const server = await new Promise((resolve) => {
    const listener = app.listen(0, '127.0.0.1', () => resolve(listener));
  });
  try {
    const invalidFeedback = await request(server, 'POST', '/api/feedback', { text: '' });
    assert.equal(invalidFeedback.status, 400);
    assert.equal(invalidFeedback.body.code, 'VALIDATION_ERROR');

    const feedback = await request(server, 'POST', '/api/feedback', {
      text: '<script>alert(1)</script>',
      type: 'idea',
    });
    assert.equal(feedback.status, 200);
    assert.equal(inserted[0].userId.toString(), 'user-1');
    assert.equal(sent.length, 2, 'user and admin notifications are attempted');
    assert.match(sent[0].html, /&lt;script>/);

    const notReady = await request(server, 'GET', '/api/health/ready');
    assert.equal(notReady.status, 503);
    readiness = { ready: true, dependencies: { mongoose: true, mongoClient: true, sessionStore: true }, unreachable: [] };
    const ready = await request(server, 'GET', '/api/health/ready');
    assert.equal(ready.status, 200);
    const health = await request(server, 'GET', '/api/health');
    assert.deepEqual(health.body, { ok: true, db: true, ready: true });
    const live = await request(server, 'GET', '/api/health/live');
    assert.deepEqual(live.body, { status: 'ok' });

    assert.equal(tripPayloadSchema.safeParse({}).success, false);
    assert.equal(tripPayloadSchema.safeParse({ title: 'Weekend hike' }).success, true);
    const trip = await request(server, 'POST', '/api/trips', { title: 'Weekend hike' });
    assert.equal(trip.status, 201);
    assert.equal(trip.body.success, true);
    assert.equal(inserted[1].userId, 'user-1');

  } finally {
    await new Promise((resolve) => server.close(resolve));
  }

  // Composition-level policy checks: authentication runs before the limiter,
  // and both policies are actually mounted by the extracted routers.
  const policyApp = express();
  policyApp.use(express.json());
  const denyAuthentication = (_req, res) => res.status(401).json({ error: 'Authentication required.' });
  const rejectRateLimit = (_req, res) => res.status(429).json({ error: 'Too many requests.' });
  policyApp.use('/api/feedback', createFeedbackRouter({
    feedbackService,
    ensureAuthenticated: denyAuthentication,
    rateLimit: rejectRateLimit,
  }));
  policyApp.use('/api/trips', createTripsRouter({
    tripsService,
    ensureAuthenticated: (_req, _res, next) => next(),
    rateLimit: rejectRateLimit,
  }));
  const policyServer = await new Promise((resolve) => {
    const listener = policyApp.listen(0, '127.0.0.1', () => resolve(listener));
  });
  try {
    const unauthorizedFeedback = await request(policyServer, 'POST', '/api/feedback', { text: 'hello' });
    assert.equal(unauthorizedFeedback.status, 401);
    const limitedTrip = await request(policyServer, 'POST', '/api/trips', { title: 'Weekend hike' });
    assert.equal(limitedTrip.status, 429);
  } finally {
    await new Promise((resolve) => policyServer.close(resolve));
  }

  console.log('api.routes.tests.js: all assertions passed');
})().catch((error) => {
  console.error('api.routes.tests.js FAILED:', error);
  process.exitCode = 1;
});
