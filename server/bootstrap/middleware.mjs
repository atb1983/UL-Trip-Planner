import express from 'express';
import session from 'express-session';
import { MongoStore } from 'connect-mongo';
import path from 'path';
import { fileURLToPath } from 'url';
import { createRequire } from 'module';

const require = createRequire(import.meta.url);
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const {
  applyPrivateCacheHeaders,
  applySecurityHeaders,
  getSessionCookieOptions,
} = require('../security-baseline');
const { createRequestIdMiddleware } = require('../request-context');
const { createCsrfProtection } = require('../csrf');
const { createPublicFixtureHandler } = require('../public-fixtures');
const { createRateLimiter, defaultKeyFn: keyByIp, keyByUserFn: keyByUser } = require('../rate-limit');

export function setupRateLimits() {
  return {
    register: createRateLimiter({ name: 'auth:register', windowMs: 60 * 60 * 1000, max: 10, keyFn: keyByIp }),
    login: createRateLimiter({ name: 'auth:login', windowMs: 15 * 60 * 1000, max: 10, keyFn: keyByIp }),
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

  // Session configuration
  app.use(sessionFactory({
    name: 'tripdialed.sid',
    secret: runtimeConfig.sessionSecret,
    resave: false,
    saveUninitialized: false,
    store: mongoStoreFactory({
      clientPromise: mongoClientPromise,
      dbName: runtimeConfig.mongoDb,
      ttl: 14 * 24 * 60 * 60 // 14 days
    }),
    cookie: getSessionCookieOptions(env)
  }));

  // CSRF protection — excludes pre-authentication auth routes per
  // AGENTS.md §3.3. Login, register, OAuth, password reset, and
  // email verification are pre-auth flows. Authenticated routes
  // (/api/auth/api-keys, /api/auth/delete-account) remain protected.
  app.use('/api', createCsrfProtection({
    env,
    skip: (req) => {
      const p = req.path;
      if (p === '/api/auth/login') return true;
      if (p === '/api/auth/register') return true;
      if (p === '/api/auth/forgot-password') return true;
      if (p === '/api/auth/reset-password') return true;
      if (p === '/api/auth/resend-verification') return true;
      if (p.startsWith('/api/auth/oauth/')) return true;
      if (p === '/api/auth/check') return true;
      // CSRF token endpoint — browser fetches this before mutations
      if (p === '/api/auth/csrf') return true;
      return false;
    }
  }));

  // Body parsers
  app.post('/api/rpc', express.json({ limit: '5mb' }), (req, res, next) => { next(); });
  app.use(express.json({ limit: '1mb' }));

  // Static directories
  app.use('/assets', express.static(path.join(__dirname, '..', '..', 'public', 'assets')));
  app.use('/assets', express.static(path.join(__dirname, '..', '..', 'src', 'assets')));
  app.use('/assets', express.static(path.join(__dirname, '..', '..', 'assets')));
  app.use('/js', express.static(path.join(__dirname, '..', '..', 'public/js')));

  // PR-TF.27: vendored third-party client builds (e.g. the Open-Meteo
  // weather-map-layer UMD at public/vendor/om-weather-map-layer.js,
  // generated by scripts/build-om-vendor.mjs).
  app.use('/vendor', express.static(path.join(__dirname, '..', '..', 'public', 'vendor')));

  // PR-TF.2 (slice 1): offline service worker — served from public root
  // (mirrored from src/sw.js by vite.config.mjs; module worker that imports
  // the tested classifier at /js/offline-cache.mjs). No-cache headers: the
  // worker must always revalidate so version bumps take effect promptly.
  app.get('/sw.js', (req, res) => {
    res.set('Cache-Control', 'no-cache, no-store, must-revalidate');
    res.sendFile(path.join(__dirname, '..', '..', 'public', 'sw.js'), (err) => {
      if (err) res.status(err.status || 404).end();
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

  // Passport initialization
  app.use(passport.initialize());
  app.use(passport.session());

  // Post-session cache headers
  app.use((req, res, next) => {
    if (typeof req.isAuthenticated === 'function' && req.isAuthenticated()) {
      applyPrivateCacheHeaders(res);
    }
    next();
  });
}
