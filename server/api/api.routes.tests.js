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
const { createExportRouter, buildExportBundle, DEFAULT_MAX_BYTES } = require('./export.routes.mjs');
const { toPublicUser } = require('../user-dto.js');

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
  assert.equal((serverSource.match(/app\.use\('\/api\/export'/g) || []).length, 1);
  assert.match(serverSource, /createExportRouter\(\{[\s\S]*rateLimit: rateLimits\.export/);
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

  // PR-TF.22 export — in-memory db returning one doc per owned collection,
  // deliberately including a secret-bearing doc to prove redaction.
  const exportCollections = new Map();
  exportCollections.set('gear_items', [
    { _id: 'g1', userId: 'user-1', name: 'Ultralight Tarp', weightG: 320 },
  ]);
  exportCollections.set('crew_members', [
    { _id: 'c1', userId: 'user-1', name: 'Alex', role: 'lead' },
  ]);
  exportCollections.set('trips', [
    { _id: 't1', userId: 'user-1', name: 'Sierra Loop' },
  ]);
  exportCollections.set('feedbacks', [
    { userId: 'user-1', text: 'loved it' },
  ]);
  exportCollections.set('users', [
    {
      _id: { toString: () => 'user-1' },
      username: 'hiker',
      email: 'hiker@example.com',
      password: 'should-never-leak',
      apiKeys: { encrypted: 'secret-encrypted-blob' },
    },
  ]);
  const exportDb = {
    collection(name) {
      // The bundle exports the user profile from req.user, not a DB read, but
      // redactUserObject still runs on every collection doc — return a mock
      // 'users' collection to prove the redaction path is exercised.
      const docs = exportCollections.get(name) || [];
      return { find: () => ({ toArray: async () => docs.map((d) => ({ ...d })) }) };
    },
  };
  const exportEnsureAuth = (req, res, next) => {
    req.user = { _id: { toString: () => 'user-1' }, email: 'hiker@example.com', username: 'Hiker' };
    next();
  };
  app.use('/api/export', createExportRouter({
    getDb: () => exportDb,
    ensureAuthenticated: exportEnsureAuth,
    rateLimit,
  }));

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
    // Diagnostics: stored, escaped in the admin email, oversized rejected.
    const sentBefore = sent.length;
    const feedbackDiag = await request(server, 'POST', '/api/feedback', {
      text: 'crash on deploy, see attached',
      type: 'bug',
      diagnostics: {
        buildVersion: '1794175268127',
        buildMode: 'production',
        osPlatform: 'MacIntel',
        userAgent: 'Mozilla/5.0 <img onerror=x>',
        timezone: 'Europe/Madrid',
        page: '/index.html',
        evil: 'drop me',
      },
    });
    assert.equal(feedbackDiag.status, 200, 'feedback with diagnostics accepted');
    assert.equal(inserted[1].diagnostics.buildVersion, '1794175268127', 'diagnostics stored on the feedback doc');
    assert.equal(inserted[1].diagnostics.evil, undefined, 'unknown diagnostics keys dropped');
    assert.equal(sent.length, sentBefore + 2, 'admin + user emails attempted with diagnostics');
    assert.match(sent[sent.length - 1].html, /1794175268127/, 'admin email carries the build version');
    assert.match(sent[sent.length - 1].html, /MacIntel/, 'admin email carries the OS platform');
    assert.doesNotMatch(sent[sent.length - 1].html, /<img onerror=/, 'diagnostics escaped in admin email');
    const oversizedDiag = await request(server, 'POST', '/api/feedback', {
      text: 'oversized ua',
      diagnostics: { userAgent: 'x'.repeat(501) },
    });
    assert.equal(oversizedDiag.status, 400, 'oversized diagnostics rejected');
    assert.equal(oversizedDiag.body.code, 'VALIDATION_ERROR');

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
    assert.equal(inserted[2].userId, 'user-1');

    // ── PR-TF.22 full data export / backup ──────────────────────────
    // The route returns the JSON bundle as an attachment download.
    const exportRes = await request(server, 'GET', '/api/export');
    assert.equal(exportRes.status, 200, 'export returns 200');
    const exportBody = exportRes.body;
    assert.equal(exportBody.format, 'ul-trip-planner-export-v1');
    assert.ok(exportBody.exportedAt, 'export carries a timestamp');
    assert.equal(exportBody.profile.email, 'hiker@example.com', 'profile manifest from the authenticated user');
    assert.deepEqual(
      (exportBody.collections.gear_items || []).map((g) => g.name),
      ['Ultralight Tarp'],
      'gear exported'
    );
    assert.deepEqual(
      (exportBody.collections.crew_members || []).map((c) => c.name),
      ['Alex'],
      'crew exported'
    );
    assert.ok(Array.isArray(exportBody.collections.trips), 'trips key present');

    // Redaction: a secret-bearing users doc must never reach the bundle via
    // buildExportBundle, and the route-level profile never carries secrets.
    const userSecret = JSON.stringify(exportBody);
    assert.ok(!userSecret.includes('should-never-leak'), 'password hash never exported');
    assert.ok(!userSecret.includes('secret-encrypted-blob'), 'encrypted api key never exported');
    assert.ok(!userSecret.includes('apiKeys'), 'apiKeys object never exported');

    // Sanitization boundary: toPublicUser is what the route runs on req.user
    // before embedding the profile manifest — prove it strips secrets so the
    // exported JSON can never carry password hashes, tokens, or API keys.
    const secretUser = {
      _id: 'user-1',
      username: 'hiker',
      email: 'hiker@example.com',
      password: 'should-never-leak',
      apiKeys: { encrypted: 'secret-encrypted-blob' },
    };
    const publicUser = toPublicUser(secretUser);
    const publicText = JSON.stringify(publicUser);
    assert.ok(!publicText.includes('should-never-leak'), 'password never in toPublicUser output');
    assert.ok(!publicText.includes('secret-encrypted-blob'), 'apiKeys never in toPublicUser output');
    assert.equal(publicUser.username, 'hiker', 'non-secret fields preserved');

    // buildExportBundle embeds collections and honors its profile option.
    const built = await buildExportBundle(exportDb, 'user-1', { profile: publicUser });
    assert.ok(built.ok, 'buildExportBundle succeeds');
    assert.equal(built.bundle.collections.gear_items[0].name, 'Ultralight Tarp', 'collections still populated');
    assert.equal(built.bundle.profile.username, 'hiker', 'profile option embedded');

    // Size bound fails closed above the ceiling.
    const tinyBundle = await buildExportBundle(exportDb, 'user-1', { maxBytes: 1 }).then(
      () => null,
      (err) => err
    );
    assert.ok(tinyBundle && tinyBundle.status === 413, 'oversized export rejects with 413');

    assert.equal(typeof DEFAULT_MAX_BYTES, 'number', 'default bundle ceiling is a number');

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
  // /api/export — auth guard denies → 401. A sibling path with pass-through
  // auth isolates the rate limiter so we can assert 429 without the auth
  // guard short-circuiting it first.
  policyApp.use('/api/export', createExportRouter({
    getDb: () => exportDb,
    ensureAuthenticated: denyAuthentication,
    rateLimit: rejectRateLimit,
  }));
  policyApp.use('/api/export-limited', createExportRouter({
    getDb: () => exportDb,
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
    const unauthorizedExport = await request(policyServer, 'GET', '/api/export');
    assert.equal(unauthorizedExport.status, 401, 'export rejects unauthenticated');
    const limitedExport = await request(policyServer, 'GET', '/api/export-limited');
    assert.equal(limitedExport.status, 429, 'export rejects once rate-limited');
  } finally {
    await new Promise((resolve) => policyServer.close(resolve));
  }

  console.log('api.routes.tests.js: all assertions passed');
})().catch((error) => {
  console.error('api.routes.tests.js FAILED:', error);
  process.exitCode = 1;
});
