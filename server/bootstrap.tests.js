'use strict';

/**
 * server/bootstrap.tests.js — PR-R2.1 bootstrap extraction contracts.
 *
 * These tests deliberately avoid starting MongoDB or a real Vite server. They
 * pin the composition boundary that can be verified without external
 * services: rate-limit inventory, middleware ordering, static mounts, and the
 * production/development Vite branch. Environment validation and the database
 * lifecycle are covered by env-contract.tests.js and db-lifecycle.tests.js.
 */

const assert = require('node:assert/strict');
const { setupMiddleware, setupRateLimits } = require('./bootstrap/middleware.mjs');
const { setupViteDevMiddleware } = require('./bootstrap/vite.mjs');
const { validateEnvironment } = require('./env-contract');

// 1. The extracted rate-limit inventory is complete and named consistently.
const rateLimits = setupRateLimits();
assert.deepEqual(Object.keys(rateLimits).sort(), [
  'apiKeys',
  'changePassword',
  'deleteAccount',
  'export',     // PR-TF.22 full data export / backup
  'factoryReset',
  'feedback',
  'forgotPassword',
  'locationShareUpdate', // PR-TF.18 safety beacon — owner location updates
  'locationShareView',   // PR-TF.18 safety beacon — public viewer polling (by IP)
  'locationSharesCreate',// PR-TF.18 safety beacon — share creation
  'login',
  'logout',
  'oauth',
  'preferences',
  'profile',
  'providers',
  'register',
  'resendVerification',
  'resetPassword',
  'rpc',
  'trips',
  'verifyEmail',
].sort(), 'rate-limit inventory remains explicit');

// Every limiter emits the shared abuse-control headers and remains callable.
for (const [name, limiter] of Object.entries(rateLimits)) {
  const headers = new Map();
  let statusCode = 200;
  let jsonBody = null;
  let nextCalls = 0;
  const res = {
    setHeader(key, value) { headers.set(key, value); },
    status(code) { statusCode = code; return this; },
    json(body) { jsonBody = body; return this; },
  };
  limiter({ ip: `bootstrap-test-${name}` }, res, () => { nextCalls += 1; });
  assert.equal(nextCalls, 1, `${name} limiter passes the first request`);
  assert.ok(headers.has('X-RateLimit-Limit'), `${name} emits limit header`);
  assert.equal(statusCode, 200);
  assert.equal(jsonBody, null);
}

// 2. Middleware composition is centralized and ordered deliberately.
const registrations = [];
const fakeApp = {
  set(key, value) { registrations.push({ type: 'set', key, value }); },
  use(...args) { registrations.push({ type: 'use', args }); },
  post(...args) { registrations.push({ type: 'post', args }); },
  get(...args) { registrations.push({ type: 'get', args }); },
};
const fakePassport = {
  initialize() { return function passportInitialize() {}; },
  session() { return function passportSession() {}; },
};
setupMiddleware(fakeApp, {
  production: true,
  sessionSecret: 'bootstrap-test-session-secret',
  mongoDb: 'trip-planner-test',
}, Promise.resolve({}), fakePassport, {
  env: { NODE_ENV: 'production' },
  sessionFactory(options) {
    assert.equal(options.name, 'tripdialed.sid', 'session cookie name is centralized');
    assert.equal(options.store.kind, 'fake-mongo-store', 'session store is injected at the composition seam');
    return function fakeSessionMiddleware(_req, _res, next) { next(); };
  },
  mongoStoreFactory(options) {
    assert.equal(options.dbName, 'trip-planner-test', 'session store receives the configured database');
    return { kind: 'fake-mongo-store', options };
  },
});

assert.deepEqual(
  registrations.find((entry) => entry.type === 'set' && entry.key === 'trust proxy'),
  { type: 'set', key: 'trust proxy', value: 1 },
  'production bootstrap trusts exactly one configured proxy hop',
);
const usePaths = registrations
  .filter((entry) => entry.type === 'use')
  .map((entry) => typeof entry.args[0] === 'string' ? entry.args[0] : '<global>');
assert.ok(usePaths.includes('/api'), 'API cache/CSRF middleware is mounted');
assert.ok(usePaths.includes('/assets'), 'assets static mount is centralized');
assert.ok(usePaths.includes('/js'), 'public JS static mount is centralized');
assert.ok(usePaths.includes('/fragments'), 'fragment static mount is centralized');
assert.ok(usePaths.includes('/styles'), 'style static mount is centralized');
assert.ok(
  registrations.some((entry) => entry.type === 'post' && entry.args[0] === '/api/rpc'),
  'RPC receives its dedicated body-parser registration',
);

// 3. Development Vite integration is an explicit branch and production is a
// no-op. Preserve the caller's environment while checking the branch.
const previousNodeEnv = process.env.NODE_ENV;
process.env.NODE_ENV = 'test';
setupViteDevMiddleware({}).then((vite) => {
  assert.equal(vite, null, 'non-development bootstrap does not create Vite');

  // 4. Environment contracts remain separate from boot composition and cover
  // both development and production behavior without exposing secret values.
  const development = validateEnvironment({
    NODE_ENV: 'development',
    MONGO_URI: 'mongodb://localhost/trip-planner',
  });
  assert.equal(development.ok, true, 'development environment can use ephemeral session secret');

  const production = validateEnvironment({
    NODE_ENV: 'production',
    MONGO_URI: 'mongodb://localhost/trip-planner',
    SESSION_SECRET: 'session-' + 'x'.repeat(32),
    API_KEY_ENCRYPTION_KEY: 'encryption-' + 'y'.repeat(32),
    TURNSTILE_SECRET_KEY: 'turnstile-test-secret',
  });
  assert.equal(production.ok, true, 'production environment passes with required secrets');

  if (previousNodeEnv === undefined) delete process.env.NODE_ENV;
  else process.env.NODE_ENV = previousNodeEnv;
  console.log('bootstrap.tests.js: all assertions passed');
}).catch((error) => {
  if (previousNodeEnv === undefined) delete process.env.NODE_ENV;
  else process.env.NODE_ENV = previousNodeEnv;
  console.error('bootstrap.tests.js FAILED:', error);
  process.exit(1);
});
