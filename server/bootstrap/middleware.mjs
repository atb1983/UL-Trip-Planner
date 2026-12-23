import express from 'express';
import compression from 'compression';
import session from 'express-session';
import { MongoStore } from 'connect-mongo';
import path from 'path';
import { fileURLToPath } from 'url';
import { createRequire } from 'module';
// The root-level ESM entry points are served from source by the Vite branch and
// from the built mirror here, so both read ONE mode predicate (see the mount).
import { isViteDevMode } from './vite.mjs';
// Passport's session (de)serializer: mounted with passport.session() below, so
// a request landing mid-boot can never meet an empty deserializer stack.
import { registerSessionSerialization } from '../auth/passport.mjs';
import { normalizeEmail } from '../auth/identity.mjs';
// A stopped database must answer 503 BEFORE the session store is asked for a
// session, and a store failure must answer 503 rather than Express's default
// 500. Both live at the session boundary; see the module for the measurement.
import { createDatabaseOutageGate, createSessionStoreErrorHandler } from '../db-outage-middleware.mjs';

const require = createRequire(import.meta.url);
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const {
  SESSION_MAX_AGE_MS,
  applyPrivateCacheHeaders,
  applySecurityHeaders,
  applyCspHeaders,
  getSessionCookieOptions,
} = require('../security-baseline');
const { createRequestIdMiddleware } = require('../request-context');
const { createCsrfProtection } = require('../csrf');
const { createPublicFixtureHandler } = require('../public-fixtures');
const { createRateLimiter: baseCreateRateLimiter, defaultKeyFn: keyByIp, keyByUserFn: keyByUser } = require('../rate-limit');
const { createRateLimitStore } = require('../rate-limit-store');

export function setupRateLimits(env = process.env) {
  // Shared fixed-window counters when RATE_LIMIT_STORE=mongo; otherwise
  // per-process memory. A store failure falls back to memory in rate-limit.js.
  const sharedStore = createRateLimitStore(env);
  const createRateLimiter = (options) => baseCreateRateLimiter({ ...options, store: sharedStore });
  return {
    register: createRateLimiter({ name: 'auth:register', windowMs: 60 * 60 * 1000, max: 10, keyFn: keyByIp }),
    login: createRateLimiter({ name: 'auth:login', windowMs: 15 * 60 * 1000, max: 10, keyFn: keyByIp }),
    // Per-ACCOUNT login throttle, layered on the per-IP one above. An attacker
    // holding a pool of addresses is never slowed by an IP-keyed bucket, so the
    // ACCOUNT needs its own: 10 attempts per 15 minutes against one address.
    // Keyed on the normalized spelling so `Sam@Example.com` and `sam@example.com`
    // share a bucket; a request with no usable email falls back to the IP key
    // (that request cannot authenticate anyway, so it must not consume the
    // budget of a real account).
    loginAccount: createRateLimiter({
      name: 'auth:login-account',
      windowMs: 15 * 60 * 1000,
      max: 10,
      keyFn: (req) => {
        const email = normalizeEmail(req.body && req.body.email);
        return email ? 'email:' + email : keyByIp(req);
      },
    }),
    oauth: createRateLimiter({ name: 'auth:oauth', windowMs: 15 * 60 * 1000, max: 30, keyFn: keyByIp }),
    verifyEmail: createRateLimiter({ name: 'auth:verify-email', windowMs: 60 * 60 * 1000, max: 30, keyFn: keyByIp }),
    forgotPassword: createRateLimiter({ name: 'auth:forgot-password', windowMs: 60 * 60 * 1000, max: 5, keyFn: keyByIp }),
    resetPassword: createRateLimiter({ name: 'auth:reset-password', windowMs: 60 * 60 * 1000, max: 10, keyFn: keyByIp }),
    resendVerification: createRateLimiter({ name: 'auth:resend-verification', windowMs: 60 * 60 * 1000, max: 5, keyFn: keyByIp }),
    apiKeys: createRateLimiter({ name: 'auth:api-keys', windowMs: 60 * 60 * 1000, max: 60, keyFn: keyByUser }),
    logout: createRateLimiter({ name: 'auth:logout', windowMs: 15 * 60 * 1000, max: 20, keyFn: keyByUser }),
    preferences: createRateLimiter({ name: 'auth:preferences', windowMs: 60 * 60 * 1000, max: 120, keyFn: keyByUser }),
    changePassword: createRateLimiter({ name: 'auth:change-password', windowMs: 60 * 60 * 1000, max: 10, keyFn: keyByUser }),
    profile: createRateLimiter({ name: 'auth:profile', windowMs: 60 * 60 * 1000, max: 60, keyFn: keyByUser }),
    deleteAccount: createRateLimiter({ name: 'auth:delete-account', windowMs: 60 * 24 * 60 * 60 * 1000, max: 3, keyFn: keyByUser }),
    factoryReset: createRateLimiter({ name: 'auth:factory-reset', windowMs: 60 * 60 * 1000, max: 3, keyFn: keyByUser }),
    feedback: createRateLimiter({ name: 'feedback', windowMs: 60 * 60 * 1000, max: 10, keyFn: keyByUser }),
    rpc: createRateLimiter({ name: 'rpc', windowMs: 60 * 1000, max: 300, keyFn: keyByUser }),
    trips: createRateLimiter({ name: 'trips', windowMs: 60 * 60 * 1000, max: 120, keyFn: keyByUser }),
    providers: createRateLimiter({ name: 'providers', windowMs: 60 * 1000, max: 60, keyFn: keyByUser }),
    // PR-TF.22 — data export downloads (per-user; archives can be large).
    export: createRateLimiter({ name: 'export', windowMs: 60 * 60 * 1000, max: 20, keyFn: keyByUser }),
    // PR-TF.18 — live location sharing / safety beacon. Owner mutations are
    // per-user; the public viewer GET is per-IP (a recipient polls it).
    locationSharesCreate: createRateLimiter({ name: 'location-shares:create', windowMs: 60 * 60 * 1000, max: 10, keyFn: keyByUser }),
    locationShareUpdate: createRateLimiter({ name: 'location-shares:update', windowMs: 5 * 60 * 1000, max: 240, keyFn: keyByUser }),
    locationShareView: createRateLimiter({ name: 'location-shares:view', windowMs: 60 * 1000, max: 240, keyFn: keyByIp }),
    // Push notifications — token registration and test sends are authenticated and bounded.
    pushTokens: createRateLimiter({ name: 'push:tokens', windowMs: 60 * 60 * 1000, max: 30, keyFn: keyByUser }),
    pushTest: createRateLimiter({ name: 'push:test', windowMs: 60 * 60 * 1000, max: 10, keyFn: keyByUser }),
  };
}

export function setupMiddleware(app, runtimeConfig, mongoClientPromise, passport, dependencies = {}) {
  const productionEnvironment = runtimeConfig.production;
  const env = dependencies.env || process.env;
  // Injectable seams keep the composition contract testable without opening
  // a Mongo connection. Production uses the real Express session and
  // connect-mongo implementations; tests provide inert fakes.
  const sessionFactory = dependencies.sessionFactory || session;
  const mongoStoreFactory = dependencies.mongoStoreFactory || ((options) => MongoStore.create(options));

  // Trust exactly one reverse-proxy hop in production.
  app.set('trust proxy', productionEnvironment ? 1 : false);

  // Request correlation ID
  app.use(createRequestIdMiddleware());

  // Response compression, mounted first so it also wraps the static mounts
  // below. Without it the authenticated shell — one document after the legacy
  // include pipeline inlines every panel — shipped raw on every cold load
  // (measured 11.73 MB raw / 3.03 MB gzip / 2.61 MB brotli). `compression`
  // appends `Accept-Encoding` to an existing `Vary` rather than replacing it,
  // so it composes with the private `Vary: Cookie` set below.
  app.use(compression());

  // Security headers baseline
  app.use((req, res, next) => {
    applySecurityHeaders(res, env);
    next();
  });

  // API cache headers
  app.use('/api', (req, res, next) => {
    applyPrivateCacheHeaders(res);
    next();
  });

  // Database outage gate — mounted BEFORE the session middleware because that
  // middleware is the expensive part: it asks connect-mongo for the session and
  // waits out `serverSelectionTimeoutMS` (15s) when the store is down. Health
  // probes and static assets still pass, so the shell can boot and the
  // reconnect banner can keep polling.
  app.use(createDatabaseOutageGate());

  // Session configuration
  app.use(sessionFactory({
    name: 'tripdialed.sid',
    secret: runtimeConfig.sessionSecret,
    resave: false,
    saveUninitialized: false,
    store: mongoStoreFactory({
      clientPromise: mongoClientPromise,
      dbName: runtimeConfig.mongoDb,
      // ONE lifetime for the session, taken from the cookie's own maxAge.
      // These were two independent numbers (store 14 days, cookie 30), so
      // between day 14 and day 30 the browser presented a cookie for a session
      // the store had already forgotten: the user was treated as anonymous
      // mid-flow instead of being asked to sign in. connect-mongo wants
      // SECONDS, the cookie carries MILLISECONDS.
      ttl: Math.floor(SESSION_MAX_AGE_MS / 1000)
    }),
    cookie: getSessionCookieOptions(env)
  }));

  // The FIRST request after the loss still reaches the store (the flag is not
  // set yet), and express-session hands its `MongoServerSelectionError` to the
  // error pipeline. Map it to the retryable 503 contract and record the flag so
  // the next request takes the gate above. Any other error keeps its 500.
  app.use(createSessionStoreErrorHandler());

  // CSRF protection — a single boundary for EVERY state-changing /api
  // request, including pre-auth POSTs (login, register, forgot/reset
  // password, resend verification). There is deliberately NO skip list:
  //   - This middleware is mounted at '/api', so req.path inside is
  //     relative to the mount ('/auth/login'). The skip entries that used
  //     to sit here compared against '/api/auth/...' and NEVER matched —
  //     dead code that made the comment lie: every /api POST was already
  //     origin-or-token protected. That protection is kept on purpose
  //     (AGENTS.md §3.3: every mutation is POST/DELETE with CSRF/origin
  //     protection — login-CSRF / session-fixation included).
  //   - Browsers pass pre-auth flows through the same-origin Origin check
  //     (they send Origin on same-origin POSTs), so no UX is lost.
  //   - Non-browser pre-auth clients (curl, native, server-to-server)
  //     follow the documented token flow: GET /api/auth/csrf first
  //     (issues a session + X-CSRF-Token), then echo the token on the
  //     mutation — see server/csrf.js.
  //   - Pre-auth GET flows (OAuth initiation/callback, verify-email links,
  //     /api/auth/check, /api/auth/csrf) pass through SAFE_METHODS inside
  //     csrf.js and need no skip entry here.
  app.use('/api', createCsrfProtection({
    env
  }));

  // Body parsers live at the END of this function, after passport.session().
  // See the note there: reading a body costs memory in proportion to what the
  // caller sends, so it must not happen before the server knows who is calling.

  // Static directories
  app.use('/assets', express.static(path.join(__dirname, '..', '..', 'public', 'assets')));
  app.use('/assets', express.static(path.join(__dirname, '..', '..', 'src', 'assets')));
  app.use('/assets', express.static(path.join(__dirname, '..', '..', 'assets')));
  app.use('/js', express.static(path.join(__dirname, '..', '..', 'public/js')));

  // `/favicon.ico` is requested by the browser BY CONVENTION whenever a page
  // carries no icon link — including pages that are not ours at all (a proxy's
  // error page) and any surface that forgets the hint. Answering 404 made a
  // healthy app look like it was missing an asset; serve the icon it actually
  // ships, typed so the SVG is used rather than sniffed.
  app.get('/favicon.ico', (req, res) => {
    res.sendFile(
      path.join(__dirname, '..', '..', 'public', 'assets', 'favicon.svg'),
      { headers: { 'Content-Type': 'image/svg+xml' }, maxAge: '1d' },
      (fileErr) => { if (fileErr && !res.headersSent) res.status(204).end(); }
    );
  });

  // Root-level ESM entry points the app shell asks for BY PATH.
  //
  // The shell's include emits `<script type="module" src="src/utils/Config.mjs">`
  // verbatim (src/utils/GlobalCore.html), so the browser resolves
  // `/src/utils/Config.mjs` against the document — and Config.mjs's only static
  // import (`./Theme.mjs`) resolves to `/src/utils/Theme.mjs`. In development
  // server/bootstrap/vite.mjs serves them from LIVE source. In every other mode
  // NOTHING answered them: the request fell through to Express's HTML 404, and a
  // module script whose response is `text/html` is refused outright (every
  // response carries `X-Content-Type-Options: nosniff`) — Firefox reports
  // NS_ERROR_CORRUPTED_CONTENT, Chrome "Expected a JavaScript module script",
  // and the page silently lost window.MAP_CONFIG / window.APP_CONSTANTS and the
  // whole theme (src/utils/GlobalCore.html's own comment already promises these
  // URLs "resolve cleanly in both modes").
  //
  // The build mirrors them into public/src/** (vite.config.mjs's
  // staticFilesPlugin, byte-identical copies); this mounts that mirror. Three
  // deliberate bounds. It is scoped to `public/src/utils` — the exact directory
  // the shell loads — so AGENTS.md §4.6 is respected twice over: nothing outside
  // build output is reachable, and `presenters/PluginsPresenter.js` (the fourth
  // mirror) is NOT exposed here, because that URL is an AUTHENTICATED route
  // registered later in server.js and this mount would otherwise win the match
  // and serve it anonymously. It is SKIPPED in dev, where the Vite branch owns
  // these URLs from source. And it pins the JavaScript content type (below).
  if (!isViteDevMode(env)) {
    app.use('/src/utils', express.static(path.join(__dirname, '..', '..', 'public', 'src', 'utils'), {
      setHeaders(res, filePath) {
        // The failure mode here is silent and total, so the one thing that
        // matters is pinned rather than left to the mime database: an .mjs
        // served as anything but JavaScript is a blocked module under nosniff.
        if (/\.m?js$/.test(filePath)) {
          res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
        }
      },
    }));
  }

  // PR-TF.27: vendored third-party client builds (e.g. the Open-Meteo
  // weather-map-layer UMD at public/vendor/om-weather-map-layer.js,
  // generated by scripts/build-om-vendor.mjs).
  app.use('/vendor', express.static(path.join(__dirname, '..', '..', 'public', 'vendor')));

  // PR-TF.2 (slice 1): offline service worker — served from public root
  // (mirrored from src/sw.js by vite.config.mjs; module worker that imports
  // the tested classifier at /js/offline-cache.mjs). No-cache headers: the
  // worker must always revalidate so version bumps take effect promptly.
  //
  // The CSP is the WORKER-SCOPED variant: a worker inherits the policy of its own
  // script response, so the product-photo cache's cross-origin fetch is governed
  // here rather than by the page's `img-src https:`. Without `https:` in this
  // response's `connect-src` every retailer photo came back `504 Offline (photo
  // not cached)` in 0 ms while online (user report 2026-12-09).
  app.get('/sw.js', (req, res) => {
    res.set('Cache-Control', 'no-cache, no-store, must-revalidate');
    applyCspHeaders(res, env, { workerPhotoFetch: true });
    res.sendFile(path.join(__dirname, '..', '..', 'public', 'sw.js'), (err) => {
      if (err) res.status(err.status || 404).end();
    });
  });

  // robots.txt — crawler policy for search engines and AI scrapers. Served
  // from the project-root source (not public/) so the file is available even
  // before a build; Cloudflare AI Labyrinth enforces the Disallow rules for
  // bots that ignore them. text/plain + charset keeps the response nosniff-safe.
  app.get('/robots.txt', (req, res) => {
    res.type('text/plain').set('Cache-Control', 'public, max-age=3600');
    res.sendFile(path.join(__dirname, '..', '..', 'robots.txt'), (err) => {
      if (err) res.status(err.status || 404).type('text/plain').end();
    });
  });

  // Public CSV fixtures route (fixing res.sendFile ReferenceError)
  app.get('/fixtures/:filename', createPublicFixtureHandler({
    fixturesRoot: path.join(__dirname, '..', '..', 'fixtures'),
    sendFile: function (filePath, callback) {
      return this.sendFile(filePath, callback);
    },
  }));

  // Fragments & styles
  app.use('/fragments', express.static(
    path.join(__dirname, '..', '..', 'public', 'fragments'),
    { maxAge: '1y', immutable: true }
  ));

  app.use('/styles', express.static(
    path.join(__dirname, '..', '..', 'public', 'styles')
  ));

  // Passport initialization.
  //
  // The session (de)serializer is registered FIRST, here, rather than with the
  // strategies after the database connects: the listener is bound before Mongo
  // is up and the session store comes alive mid-boot, so a request carrying a
  // session cookie can reach passport.session() while an empty deserializer
  // stack still throws "Failed to deserialize user out of session" (500). This
  // is where passport.session() is mounted, so it is where the deserializer
  // must exist — see registerSessionSerialization for the full sequence.
  registerSessionSerialization(passport);
  app.use(passport.initialize());
  app.use(passport.session());

  // ── Body parsers ──────────────────────────────────────────────────────────
  // Deliberately mounted AFTER the session stack. Parsing is the only step
  // whose cost an anonymous caller controls directly, so it must run after the
  // server can tell an anonymous caller from a signed-in one. The previous
  // order had it before the session middleware, which meant any client could
  // make the process buffer a 5 MB JSON body per connection and only then be
  // told it was unauthenticated.
  //
  // /api/rpc keeps its larger limit (trip drafts and gear libraries travel
  // through it) but only for an authenticated session; an unauthenticated
  // request reaches NO JSON parser and is answered 401 by the route's own
  // guard. Every other route stays on the global 1 MB bound (AGENTS.md §3.3:
  // keep the global limit small, widen only the specific import routes).
  const rpcJson = express.json({ limit: '5mb' });
  const globalJson = express.json({ limit: '1mb' });
  const isSignedIn = (req) => typeof req.isAuthenticated === 'function' && req.isAuthenticated();

  app.post('/api/rpc', (req, res, next) => {
    if (!isSignedIn(req)) return next();
    return rpcJson(req, res, next);
  });

  app.use((req, res, next) => {
    if (req.method === 'POST' && req.path === '/api/rpc' && !isSignedIn(req)) {
      // Nothing downstream reads a body on the rejecting path; skipping the
      // parse is what keeps the cost off an anonymous caller's tab.
      return next();
    }
    return globalJson(req, res, next);
  });

  // Post-session cache headers
  app.use((req, res, next) => {
    if (typeof req.isAuthenticated === 'function' && req.isAuthenticated()) {
      applyPrivateCacheHeaders(res);
    }
    next();
  });
}
