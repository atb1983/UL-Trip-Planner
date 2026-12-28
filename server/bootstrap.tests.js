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
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const express = require('express');
const { setupMiddleware, setupRateLimits } = require('./bootstrap/middleware.mjs');
const { setupViteDevMiddleware, isViteDevMode } = require('./bootstrap/vite.mjs');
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
  'loginAccount', // per-account login bucket beside the per-IP one
  'logout',
  'oauth',
  'preferences',
  'profile',
  'providers',
  'pushTest',   // push notification test send (owner-scoped, rate limited)
  'pushTokens', // push token register/unregister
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
// The shell loads `<script type="module" src="src/utils/Config.mjs">` BY PATH,
// so `/src/utils/*.mjs` has to be answerable outside dev too — served from the
// build's mirror (public/src), not from the project root. Without this mount the
// request falls through to the HTML 404 and the browser refuses the module
// (Firefox: NS_ERROR_CORRUPTED_CONTENT), taking window.MAP_CONFIG with it.
assert.ok(usePaths.includes('/src/utils'), 'the built root-level ESM mirror is mounted outside dev');

// A root-level ESM entry point is requested BY PATH (the shell module block
// does `import '/src/utils/WeatherGrades.mjs'`; GlobalCore.html emits
// `<script type="module" src="src/utils/Config.mjs">`), and such a request has
// THREE independent answers to keep in step: the build mirror + mount outside
// dev, and — in dev — Vite's `server.fs.allow` plus the `ul-dev-url-resolve`
// mapping, plus the `sendRootFile` route in bootstrap/vite.mjs. Missing the
// dev side does not degrade: Vite's fs allow-list answers the read with 403 and
// the importing module never evaluates, so the whole file it sets up silently
// disappears (window.WeatherGrades undefined, every consumer falling back to a
// private mirror). That is exactly how WeatherGrades.mjs shipped 403 in dev
// while working in production.
//
// The build mirror list in vite.config.mjs is the source of truth for WHICH
// modules are root-level entries, so drive the dev-side assertions from it
// rather than restating a list here that could drift.
const viteConfigSrc = fs.readFileSync(path.join(__dirname, '..', 'vite.config.mjs'), 'utf8');
const viteBootstrapSrc = fs.readFileSync(path.join(__dirname, 'bootstrap', 'vite.mjs'), 'utf8');
// Pick the ONE array literal that mirrors root-level ESM entries, out of the
// several `[...].forEach(file =>` lists the build plugin contains.
const rootEsmEntries = Array.from(
  viteConfigSrc.matchAll(/\[((?:\s*'[^']+'\s*,?)+)\]\.forEach\(file =>/g)
).map((m) => Array.from(m[1].matchAll(/'([^']+)'/g)).map((e) => e[1]))
  .find((list) => list.includes('src/utils/Config.mjs'));
assert.ok(rootEsmEntries, 'the build mirror declares its root-level ESM entry list');

for (const entry of rootEsmEntries) {
  const url = '/' + entry;
  const isPresenter = entry.startsWith('src/presenters/');
  assert.ok(viteBootstrapSrc.includes("sendRootFile('" + url + "'"),
    'dev serves ' + url + ' from live source (bootstrap/vite.mjs sendRootFile)');
  if (!isPresenter) {
    // PluginsPresenter.js is deliberately NOT here: it is an AUTHENTICATED
    // route registered later in server.js, and putting it in the dev allow-list
    // would serve it anonymously.
    assert.ok(viteConfigSrc.includes("path.resolve(projectRoot, '" + entry + "')"),
      'dev fs.allow permits reading ' + entry + ' (Vite answers 403 without it)');
    // Scoped to the resolver's own source, comments stripped: a whole-file
    // match would be satisfied by the prose that NAMES each URL, so deleting
    // the branch while leaving the comment behind would still pass.
    const resolverAt = viteConfigSrc.indexOf("name: 'ul-dev-url-resolve'");
    assert.ok(resolverAt > 0, 'the dev URL resolver plugin exists');
    const resolverBody = viteConfigSrc.slice(resolverAt, resolverAt + 3000)
      .replace(/\/\*[\s\S]*?\*\//g, ' ')
      .replace(/^\s*\/\/.*$/gm, ' ');
    assert.ok(resolverBody.includes("'" + url + "'"),
      'ul-dev-url-resolve maps the ' + url + ' request to a real path');
  }
}

/** A real request against a real Express app (the `http` module sends the path
 *  verbatim, so a traversal attempt cannot be normalized away by the client). */
function httpGet(server, reqPath) {
  return new Promise((resolve, reject) => {
    const address = server.address();
    // `agent: false` (no keep-alive pool): a pooled socket would keep the test
    // process alive after the assertions.
    const req = http.request({ host: address.address, port: address.port, method: 'GET', path: reqPath, agent: false }, (res) => {
      const chunks = [];
      res.on('data', (chunk) => chunks.push(chunk));
      res.on('end', () => resolve({
        status: res.statusCode,
        type: String(res.headers['content-type'] || ''),
        body: Buffer.concat(chunks).toString('utf8'),
      }));
    });
    req.on('error', reject);
    req.end();
  });
}

const listenOn = (app) => new Promise((resolve) => {
  const server = app.listen(0, '127.0.0.1', () => resolve(server));
});

/** Compose the real middleware stack against a fake Mongo/passport seam.
 *  NOTE: the shared `fakePassport` above is deliberately inert (it is only
 *  handed to a `use()`-recording stub), but a passport whose middleware never
 *  calls `next()` swallows EVERY request that reaches it — which would make a
 *  missing-URL check hang instead of 404. These fakes pass through. */
const nextingPassport = {
  initialize() { return function (_req, _res, next) { next(); }; },
  session() { return function (_req, _res, next) { next(); }; },
};

function composeApp(nodeEnv) {
  const app = express();
  setupMiddleware(
    app,
    { production: false, sessionSecret: 'bootstrap-test-session-secret', mongoDb: 'trip-planner-test' },
    Promise.resolve({}),
    nextingPassport,
    {
      env: { NODE_ENV: nodeEnv },
      sessionFactory() { return function fakeSession(_req, _res, next) { next(); }; },
      mongoStoreFactory(options) { return { kind: 'fake-mongo-store', options }; },
    },
  );
  return app;
}
assert.ok(
  registrations.some((entry) => entry.type === 'post' && entry.args[0] === '/api/rpc'),
  'RPC receives its dedicated body-parser registration',
);

// 3. Development Vite integration is an explicit branch and production is a
// no-op. Preserve the caller's environment while checking the branch.
const previousNodeEnv = process.env.NODE_ENV;
process.env.NODE_ENV = 'test';
setupViteDevMiddleware({}).then(async (vite) => {
  assert.equal(vite, null, 'non-development bootstrap does not create Vite');

  // The two halves of the root-level-ESM contract are COMPLEMENTARY: dev serves
  // live source (so the dev server never reads a stale build), every other mode
  // serves the mirror. Driving both through the injected env proves neither side
  // silently stops covering the URL.
  assert.equal(isViteDevMode({ NODE_ENV: 'development' }), true, 'development selects the source branch');
  assert.equal(isViteDevMode({ NODE_ENV: 'production' }), false, 'production selects the mirror');
  assert.equal(isViteDevMode({ NODE_ENV: 'test' }), false, 'so does an unset/odd NODE_ENV');
  assert.equal(isViteDevMode(undefined), false, 'a missing env object is not dev');
  const modes = {};
  const modeApp = {
    set() {},
    use(...args) { modes[String(args[0])] = true; },
    post() {},
    get() {},
  };
  setupMiddleware(modeApp, { production: false, sessionSecret: 'bootstrap-test-session-secret', mongoDb: 'trip-planner-test' },
    Promise.resolve({}), fakePassport, {
      env: { NODE_ENV: 'development' },
      sessionFactory() { return function fakeSession(_req, _res, next) { next(); }; },
      mongoStoreFactory(options) { return { kind: 'fake-mongo-store', options }; },
    });
  assert.equal(modes['/src'], undefined,
    'in DEVELOPMENT the Vite branch owns /src from live source (no mirror mount to shadow it)');

  // ...and the URL that URL asks for must actually ANSWER outside dev. This is
  // the reported failure: the response was Express's HTML 404, and a module
  // script fed `text/html` is refused outright under nosniff (Firefox reports
  // NS_ERROR_CORRUPTED_CONTENT), taking window.MAP_CONFIG down with it.
  const prodApp = composeApp('test');    const prodServer = await listenOn(prodApp);
  try {
    // A miss must still ANSWER (with a 404), or a blocked module would look
    // like a hang instead of a failure.
    const miss = await httpGet(prodServer, '/src/utils/does-not-exist.mjs');
    assert.equal(miss.status, 404, 'an unknown module URL answers 404, not silence');
    const config = await httpGet(prodServer, '/src/utils/Config.mjs');
    assert.equal(config.status, 200, "outside dev the shell's module URL is served");
    assert.match(config.type, /^application\/javascript/, '...as JavaScript, never HTML');
    assert.ok(config.body.includes('MAP_CONFIG'), '...with the module body, not an error page');
    const theme = await httpGet(prodServer, '/src/utils/Theme.mjs');
    assert.equal(theme.status, 200, "...and Config.mjs's relative import resolves");
    assert.match(theme.type, /^application\/javascript/, '...as JavaScript too');
    // Bounded: build output only, and it cannot walk out of it.
    for (const attempt of ['/src/../.env', '/src/utils/../../package.json', '/src/../../server/server.js']) {
      const escaped = await httpGet(prodServer, attempt);
      assert.notEqual(escaped.status, 200, `the mirror mount cannot escape public/src/utils: ${attempt}`);
    }
    // ...and it must NOT take over the authenticated presenter route: that URL
    // is served (with the auth guard) by a route registered later in server.js,
    // so exposing the whole `public/src` tree here would serve it anonymously.
    const presenter = await httpGet(prodServer, '/src/presenters/PluginsPresenter.js');
    assert.equal(presenter.status, 404,
      'the mirror mount does not serve the authenticated presenter path');

    // robots.txt — the crawler policy AI Labyrinth and search engines read.
    // Must answer with text/plain (not HTML 404) so crawlers can parse the
    // Disallow rules; production must never serve it as HTML (nosniff would
    // still parse it as text, but a 404 means no policy at all).
    const robots = await httpGet(prodServer, '/robots.txt');
    assert.equal(robots.status, 200, 'GET /robots.txt answers 200');
    assert.match(robots.type, /^text\/plain/, '…as text/plain');
    assert.match(robots.body, /User-agent: \*/, '…with a wildcard user-agent');
    assert.match(robots.body, /Disallow: \/api\//, '…disallowing the API surface');
    assert.match(robots.body, /User-agent: GPTBot[\s\S]*Disallow: \//,
      '…disallowing AI training crawlers (GPTBot)');
    assert.match(robots.body, /User-agent: ClaudeBot[\s\S]*Disallow: \//,
      '…disallowing AI training crawlers (ClaudeBot)');
    assert.match(robots.body, /User-agent: Googlebot[\s\S]*Allow: \//,
      '…while allowing legitimate search crawlers (Googlebot)');
  } finally {
    prodServer.close();
    if (typeof prodServer.closeAllConnections === 'function') prodServer.closeAllConnections();
  }
  // ...while dev keeps its source branch: no mirror mount exists to shadow it
  // with a stale build.
  const devApp = composeApp('development');
  const devServer = await listenOn(devApp);
  try {
    const devEntry = await httpGet(devServer, '/src/utils/Config.mjs');
    assert.equal(devEntry.status, 404,
      'in development /src is left to the Vite branch alone (a mirror would serve a stale build)');
  } finally {
    devServer.close();
    if (typeof devServer.closeAllConnections === 'function') devServer.closeAllConnections();
  }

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
    TURNSTILE_SITE_KEY: '0x4AAAAAAAproductionSiteKey',
    TURNSTILE_HOSTNAMES: 'tripdialed.example',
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
