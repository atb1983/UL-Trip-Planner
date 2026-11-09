import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import express from 'express';
import { createPushNotificationsRouter } from './push-notifications.routes.mjs';

async function requestJson(app, method, path, body) {
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  try {
    const res = await fetch(`http://127.0.0.1:${port}${path}`, {
      method,
      headers: { 'content-type': 'application/json' },
      body: body == null ? undefined : JSON.stringify(body),
    });
    const text = await res.text();
    let json = null;
    try { json = text ? JSON.parse(text) : null; } catch (_e) {}
    return { status: res.status, json, text };
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

function appWith(pushService, user = { _id: 'u1' }) {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => { req.user = user; next(); });
  app.use('/api/push', createPushNotificationsRouter({
    pushService,
    ensureAuthenticated: (_req, _res, next) => next(),
    rateLimit: (_req, _res, next) => next(),
  }));
  return app;
}

test('push register validates token', async () => {
  const app = appWith({ registerToken: async () => ({ ok: true }) });
  const res = await requestJson(app, 'POST', '/api/push/register', {});
  assert.equal(res.status, 400);
});

test('push register stores user token', async () => {
  let seen;
  const app = appWith({ registerToken: async (args) => { seen = args; return { ok: true }; } });
  const res = await requestJson(app, 'POST', '/api/push/register', { token: 'abc', platform: 'android', deviceId: 'd1' });
  assert.equal(res.status, 200);
  assert.equal(res.json.ok, true);
  assert.deepEqual(seen, { userId: 'u1', token: 'abc', platform: 'android', deviceId: 'd1' });
});

test('push unregister requires authentication', async () => {
  const app = express();
  app.use(express.json());
  app.use('/api/push', createPushNotificationsRouter({
    pushService: { unregisterToken: async () => ({ ok: true }) },
    // The mounted router in server.js uses the real guard; this pins that the
    // route is actually BEHIND it rather than validating first.
    ensureAuthenticated: (_req, res) => res.status(401).json({ error: 'Authentication required.' }),
    rateLimit: (_req, _res, next) => next(),
  }));
  const res = await requestJson(app, 'POST', '/api/push/unregister', { token: 'abc' });
  assert.equal(res.status, 401);
  assert.equal(res.json.ok, undefined);
});

test('push unregister validates token or deviceId', async () => {
  const app = appWith({ unregisterToken: async () => ({ ok: true }) });
  const res = await requestJson(app, 'POST', '/api/push/unregister', {});
  assert.equal(res.status, 400);
});

test('push unregister scopes the delete to the authenticated user', async () => {
  let seen;
  const app = appWith({ unregisterToken: async (args) => { seen = args; return { ok: true }; } }, { _id: 'u1' });
  // A userId in the body must not retarget another account: the schema strips
  // it and the route passes the SESSION user, which is what the service turns
  // into `{ userId, token }` — the filter that keeps this deletion the owner's.
  const res = await requestJson(app, 'POST', '/api/push/unregister', { token: 'tok-1', deviceId: 'd1', userId: 'u2' });
  assert.equal(res.status, 200);
  assert.equal(seen.userId, 'u1');
  assert.equal(seen.token, 'tok-1');
  assert.equal(seen.deviceId, 'd1');
});

test('push test send routes to current user', async () => {
  let seen;
  const app = appWith({ sendToUser: async (args) => { seen = args; return { ok: true, sent: 1, failed: 0 }; } });
  const res = await requestJson(app, 'POST', '/api/push/test', { body: 'hi', dryRun: true });
  assert.equal(res.status, 200);
  assert.equal(seen.userId, 'u1');
  assert.equal(seen.body, 'hi');
  assert.equal(seen.dryRun, true);
});
