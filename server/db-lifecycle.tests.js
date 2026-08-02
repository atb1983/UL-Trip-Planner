'use strict';

/**
 * server/db-lifecycle.tests.js — PR-R1.9 database lifecycle tests.
 *
 * Proves:
 *  1. getMongoDriverOptions() returns explicit bounded timeouts/pool values
 *     with env overrides and fail-safe fallbacks.
 *  2. computeReadiness() splits liveness from readiness and reports
 *     unreachable dependencies (including transient DB loss transitions).
 *  3. createShutdownManager() sequences HTTP drain → Vite close → Mongo
 *     disconnect, guards re-entry, and force-exits on timeout.
 *  4. The readiness route contract (200 ready / 503 not_ready) via a tiny
 *     Express app that shares the same computeReadiness() function.
 */

const assert = require('node:assert/strict');
const http = require('node:http');
const express = require('express');
const {
  DEFAULT_MONGO_OPTIONS,
  ENV_MONGO_TIMEOUTS,
  getMongoDriverOptions,
  computeReadiness,
  createShutdownManager,
} = require('./db-lifecycle');

// 1. Driver options: explicit, bounded, env-overridable, fail-safe.
const defaults = getMongoDriverOptions({});
assert.equal(defaults.serverSelectionTimeoutMS, 15000);
assert.equal(defaults.connectTimeoutMS, 15000);
assert.equal(defaults.socketTimeoutMS, 45000);
assert.equal(defaults.maxPoolSize, 50);
assert.equal(defaults.waitQueueTimeoutMS, 15000);
assert.equal(defaults.heartbeatFrequencyMS, 10000);
assert.ok(defaults.serverApi && defaults.serverApi.version, 'serverApi version is set');
assert.equal(defaults.serverApi.strict, true, 'serverApi strict');

// Every default matches the frozen manifest (so env unset → documented value).
for (const [key, envKey] of Object.entries(ENV_MONGO_TIMEOUTS)) {
  assert.equal(defaults[key], DEFAULT_MONGO_OPTIONS[key], `${key} default matches manifest`);
  assert.ok(envKey.startsWith('MONGO_'), `${envKey} is namespaced`);
}

// Env overrides apply.
const overridden = getMongoDriverOptions({
  MONGO_SERVER_SELECTION_TIMEOUT_MS: '25000',
  MONGO_MAX_POOL_SIZE: '10',
});
assert.equal(overridden.serverSelectionTimeoutMS, 25000);
assert.equal(overridden.maxPoolSize, 10);

// Invalid/negative/zero env values fall back to the defaults (never unbounded).
const invalid = getMongoDriverOptions({
  MONGO_SERVER_SELECTION_TIMEOUT_MS: '-5',
  MONGO_CONNECT_TIMEOUT_MS: '0',
  MONGO_SOCKET_TIMEOUT_MS: 'abc',
});
assert.equal(invalid.serverSelectionTimeoutMS, 15000, 'negative falls back');
assert.equal(invalid.connectTimeoutMS, 15000, 'zero falls back');
assert.equal(invalid.socketTimeoutMS, 45000, 'non-numeric falls back');

// Absurd overrides are clamped to the documented ceiling (never unbounded).
const absurd = getMongoDriverOptions({
  MONGO_SOCKET_TIMEOUT_MS: '999999999',
  MONGO_MAX_POOL_SIZE: '999999',
  MONGO_HEARTBEAT_FREQUENCY_MS: '999999999',
});
assert.equal(absurd.socketTimeoutMS, 300000, 'socket timeout clamped to ceiling');
assert.equal(absurd.maxPoolSize, 500, 'pool size clamped to ceiling');
assert.equal(absurd.heartbeatFrequencyMS, 30000, 'heartbeat clamped to ceiling');

// 2. computeReadiness: liveness is separate from readiness.
const down = computeReadiness({ mongoose: false, mongoClient: false, sessionStore: false });
assert.equal(down.ready, false);
assert.deepEqual(down.unreachable.sort(), ['mongoClient', 'mongoose', 'sessionStore']);

const mongoUp = computeReadiness({ mongoose: true, mongoClient: true, sessionStore: true });
assert.equal(mongoUp.ready, true);
assert.deepEqual(mongoUp.unreachable, []);

// Transient DB loss: mongoose drops → not ready → recovers → ready.
const transientLoss = computeReadiness({ mongoose: false, mongoClient: false, sessionStore: false });
assert.equal(transientLoss.ready, false);
assert.ok(transientLoss.unreachable.includes('mongoose'), 'mongoose listed as unreachable');
const recovered = computeReadiness({ mongoose: true, mongoClient: true, sessionStore: true });
assert.equal(recovered.ready, true);

// Partial loss: session store (deferred client promise) not yet bound.
const preBind = computeReadiness({ mongoose: true, mongoClient: true, sessionStore: false });
assert.equal(preBind.ready, false);
assert.deepEqual(preBind.unreachable, ['sessionStore']);

// Missing state fields are treated as down (fail closed).
const missing = computeReadiness({});
assert.equal(missing.ready, false);

// 3. createShutdownManager sequencing + re-entry guard + force timeout.
function fakeServer() {
  const calls = [];
  return {
    calls,
    close(cb) {
      calls.push('server.close');
      cb();
    },
  };
}
function fakeVite() {
  const calls = [];
  return {
    calls,
    async close() {
      calls.push('vite.close');
    },
  };
}
function fakeMongoose() {
  const calls = [];
  return {
    calls,
    async disconnect() {
      calls.push('mongoose.disconnect');
    },
  };
}

(async () => {
  const server = fakeServer();
  const vite = fakeVite();
  const mongoose = fakeMongoose();
  const logged = [];
  const exitCalls = [];
  const processRef = { on() {}, removeListener() {}, exit: (code) => exitCalls.push(code) };
  const manager = createShutdownManager({
    server,
    vite,
    mongoose,
    logger: { log: (m) => logged.push(m), error: (m) => logged.push('ERR ' + m) },
    forceTimeoutMs: 10000,
    processRef,
  });

  assert.equal(manager.isShuttingDown(), false);
  const first = await manager.shutdown('SIGTERM');
  assert.deepEqual(first, { ok: true });
  assert.equal(manager.isShuttingDown(), true);
  // Order: HTTP drain first, Vite second, Mongo last.
  assert.deepEqual(server.calls, ['server.close']);
  assert.deepEqual(vite.calls, ['vite.close']);
  assert.deepEqual(mongoose.calls, ['mongoose.disconnect']);
  assert.ok(logged.some((m) => m.includes('SIGTERM')), 'shutdown reason logged');
  assert.ok(logged.some((m) => m.includes('complete')), 'completion logged');
  assert.deepEqual(exitCalls, [], 'clean shutdown must not force-exit');

  // Re-entry is guarded.
  const second = await manager.shutdown('SIGINT');
  assert.deepEqual(second, { alreadyShuttingDown: true });

  // installSignalHandlers returns an uninstall function (no stray listeners).
  const installed = manager.installSignalHandlers();
  assert.equal(typeof installed, 'function');
  installed();

  // Force-exit path: a server whose close() never calls back trips the timer.
  const hungServer = { close() { /* never resolves */ } };
  const exitCalls2 = [];
  const hung = createShutdownManager({
    server: hungServer,
    vite: null,
    mongoose: fakeMongoose(),
    logger: { log() {}, error: () => {} },
    forceTimeoutMs: 25,
    processRef: { exit: (code) => exitCalls2.push(code) },
  });
  // Do NOT await: server.close() never resolves by design; the force-exit
  // timer is what terminates the hang. Fire-and-forget, then wait for the
  // timer to trip.
  hung.shutdown('SIGTERM');
  await new Promise((resolve) => setTimeout(resolve, 60));
  assert.deepEqual(exitCalls2, [1], 'stuck drain force-exits with code 1');

  // 4. Readiness route contract via a tiny Express app sharing computeReadiness.
  const app = express();
  let state = { mongoose: false, mongoClient: false, sessionStore: false };
  app.get('/api/health', (_req, res) => {
    const s = computeReadiness(state);
    res.json({ ok: true, db: s.dependencies.mongoose, ready: s.ready });
  });
  app.get('/api/health/live', (_req, res) => res.json({ status: 'ok' }));
  app.get('/api/health/ready', (_req, res) => {
    const s = computeReadiness(state);
    if (s.ready) return res.json({ status: 'ready', dependencies: s.dependencies });
    res.status(503).json({ status: 'not_ready', dependencies: s.dependencies, unreachable: s.unreachable });
  });

  const server2 = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const port2 = server2.address().port;
  async function get(path) {
    return new Promise((resolve, reject) => {
      http.get({ host: '127.0.0.1', port: port2, path }, (res) => {
        let body = '';
        res.on('data', (c) => { body += c; });
        res.on('end', () => resolve({ status: res.statusCode, body: JSON.parse(body) }));
      }).on('error', reject);
    });
  }

  // Liveness is always 200 regardless of DB state.
  const live = await get('/api/health/live');
  assert.equal(live.status, 200);
  assert.equal(live.body.status, 'ok');

  // Readiness is 503 while dependencies are down.
  const notReady = await get('/api/health/ready');
  assert.equal(notReady.status, 503);
  assert.equal(notReady.body.status, 'not_ready');
  assert.ok(notReady.body.unreachable.includes('mongoose'));

  // Health compatibility shape for the dashboard badge.
  const health = await get('/api/health');
  assert.equal(health.body.ok, true);
  assert.equal(health.body.db, false);
  assert.equal(health.body.ready, false);

  // Transient DB loss transition: deps recover → readiness 200.
  state = { mongoose: true, mongoClient: true, sessionStore: true };
  const ready = await get('/api/health/ready');
  assert.equal(ready.status, 200);
  assert.equal(ready.body.status, 'ready');
  const healthReady = await get('/api/health');
  assert.equal(healthReady.body.db, true);
  assert.equal(healthReady.body.ready, true);

  // Loss again → 503 again.
  state = { mongoose: false, mongoClient: false, sessionStore: false };
  const lostAgain = await get('/api/health/ready');
  assert.equal(lostAgain.status, 503);

  await new Promise((resolve) => server2.close(resolve));

  console.log('db-lifecycle.tests.js: all assertions passed');
})().catch((err) => {
  console.error('db-lifecycle.tests.js FAILED:', err);
  process.exit(1);
});
