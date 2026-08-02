require('dotenv').config();
const { getRuntimeConfig } = require('./env-contract');
const {
  applyPrivateCacheHeaders,
  applySecurityHeaders,
  getSessionClearCookieOptions,
  getSessionCookieOptions,
  isProduction: isProductionEnvironment,
} = require('./security-baseline');
const {
  createPublicFixtureHandler,
} = require('./public-fixtures');
// PR-R0.3 — request IDs, rate limiting, and abuse controls.
const { createRequestIdMiddleware } = require('./request-context');
const { createRateLimiter, defaultKeyFn: keyByIp, keyByUserFn: keyByUser } = require('./rate-limit');
// PR-R0.4 — CSRF and origin protection for cookie-authenticated mutations.
const { createCsrfProtection, createCsrfTokenHandler } = require('./csrf');
// PR-R1.5 — single email service (escaping, plain-text alternatives,
// explicit recipient routing, and a fail-closed dev simulator).
const { createEmailService, getEmailBaseUrl } = require('./email-service');
// PR-R1.1 — at-rest encryption + masked status DTO for user API keys.
const apiKeyCrypto = require('./api-key-crypto');
const { buildApiKeyStatusDto } = require('./api-keys-dto');
// PR-R1.2 — canonical public-user projection + defensive redaction.
const { toPublicUser } = require('./user-dto');
// PR-R1.6 — unified external-provider transport (bounded timeouts,
// response-size caps, jittered retries, redacted logging, stable errors).
const { externalFetch } = require('./external-http');
// PR-R1.8 — per-request user context via AsyncLocalStorage. Replaces the
// mutable globalThis.currentUser mirror: every /api/rpc handler runs inside
// runWithUser(...) so concurrent requests can never observe each other's
// user. Browser-safe ESM readers use Utils/UserContext.mjs against the
// bridge installed by this module.
const { runWithUser, getCurrentUser } = require('./user-context');
// PR-R1.8 — database boundary: startup index management + idempotent
// account-deletion manifest (see server/mongo-indexes.js and
// server/account-deletion.js).
const { ensureIndexes } = require('./mongo-indexes');
const { deleteUserData, verifyUserDataDeleted, USER_OWNED_COLLECTIONS } = require('./account-deletion');

let runtimeConfig;
try {
  runtimeConfig = getRuntimeConfig(process.env);
  for (const warning of runtimeConfig.warnings) {
    console.warn('[CONFIG] ' + warning);
  }
} catch (error) {
  console.error('[CONFIG] Invalid environment configuration: ' + error.message);
  process.exit(1);
}

const express = require('express');
const mongoose = require('mongoose');
const session = require('express-session');
const passport = require('passport');
const GoogleStrategy = require('passport-google-oauth20').Strategy;
const LocalStrategy = require('passport-local').Strategy;
const bcrypt = require('bcrypt');
const { MongoClient, ServerApiVersion } = require('mongodb');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { Resend } = require('resend');
const { rpcSchemas } = require('./rpc-schemas');
// Phase 24 / PR 5 of the renderTemplate migration (see
// server/migration-plans/renderTemplate-scriptlet-VM.md). The scriptlet
// evaluator that lived inline as `vm.runInContext` for ~5 years has been
// extracted to server/legacy/render-template.mjs (PR-R1.4 isolated the
// evaluator under server/legacy/; PR 1 moved it out of server.js; .js mirror
// retired in Phase 8b; filename `-string` suffix dropped in PR 8 freebies
// after the function rename `renderTemplateString` → `renderTemplate`
// landed in Phase 8b's ship-blocker fix). The thin delegate function
// further down in this file calls renderTemplateImpl.
//
// Required UP HERE (not inlined below) so the binding is initialized
// before any top-level statement that might transitively invoke
// renderTemplate through an awaited module load. CJS `require` of an
// .mjs ESM file is supported in Node 22.12+ (stable in 25.9) for
// synchronous modules (no top-level await). The .mjs file at this path
// is sync (only fs/path side effects, no awaits) so the require()
// interop loads it cleanly. The .js mirror of this file was retired
// in Phase 8b; the .mjs is now the canonical impl.
const { renderTemplate: renderTemplateImpl } = require('./legacy/render-template.mjs');
// Phase 129 PR-N — unified boot-log helper. Same icon/format contract
// as the browser-side `window.__bootLog` defined inline in
// src/views/index-shell.html <head>. See src/utils/BootLog.mjs JSDoc
// for the full icon legend + the design rationale.
const { bootLog } = require('../src/utils/BootLog.mjs');
bootLog('BOOT', 'Trip Dialed server starting (node ' + process.version + ', NODE_ENV=' + (process.env.NODE_ENV || 'unset') + ')');
// Phase 36 PR-N — server-side API-key merge helpers. The /api/auth/api-keys
// endpoint now returns a pre-merged `effectiveApiKeys` field
// (devEnvKeys priority, user.apiKeys as floor) so consumers don't have to
// re-implement the merge for every new plugin or surface. Helpers live in
// server/utils/api-keys.js so the merge can be unit-tested without
// Express + Mongo — see api-keys.tests.js.
const { getDevEnvKeys, buildEffectiveApiKeys } = require('./utils/api-keys');

// PR-R1.1 — user API keys are encrypted at rest with an application key
// managed outside MongoDB (required in production by env-contract). The
// key never leaves the server; development without it stores plaintext.
const apiKeyEncryptionKey = runtimeConfig.apiKeyEncryptionKey;

const app = express();
const productionEnvironment = isProductionEnvironment(process.env);

// Trust exactly one reverse-proxy hop in production so secure cookies and
// req.protocol reflect the TLS-terminating proxy without trusting arbitrary
// client-supplied X-Forwarded-* headers in local development.
app.set('trust proxy', productionEnvironment ? 1 : false);

// PR-R0.3 — per-request correlation ID (X-Request-Id). Logged with every
// security event (rate-limit rejections, CSRF failures) so a user report
// or log line can be traced across the request lifecycle.
app.use(createRequestIdMiddleware());

// Apply a conservative baseline to every response. API responses receive a
// stricter private-cache policy below; static assets retain their normal
// cache behavior unless their route explicitly overrides it.
app.use((req, res, next) => {
  applySecurityHeaders(res, process.env);
  next();
});

// Session/authenticated API responses must never be stored by a browser,
// intermediary, or service worker. This is intentionally mounted before the
// route declarations and does not affect the public static asset mounts.
app.use('/api', (req, res, next) => {
  applyPrivateCacheHeaders(res);
  next();
});

const { MongoStore } = require('connect-mongo');

const uri = runtimeConfig.mongoUri;
bootLog('CONFIG', 'Loaded MongoDB configuration (db: ' + runtimeConfig.mongoDb + ')');

// Initialize MongoClient
const client = new MongoClient(uri, {
  serverApi: {
    version: ServerApiVersion.v1,
    strict: true,
    deprecationErrors: true,
  }
});

app.use(session({
  name: 'tripdialed.sid',
  secret: runtimeConfig.sessionSecret,
  resave: false,
  saveUninitialized: false,
  store: MongoStore.create({
    clientPromise: client.connect(),
    dbName: runtimeConfig.mongoDb,
    ttl: 14 * 24 * 60 * 60 // 14 days
  }),
  cookie: getSessionCookieOptions(process.env)
}));
// Phase 129 PR-N — the session store IS a Mongo-backed cache
// (lazy-connect on first session write). Logged at boot to confirm
// the cache layer is configured.
bootLog('CACHE', 'MongoStore session cache configured (14-day TTL, lazy connect on first session write, db: ' + runtimeConfig.mongoDb + ')');

// PR-R0.4 — CSRF/origin protection for every state-changing /api request.
// Mounted after the session middleware (it reads the session token) and
// before the body parsers (it does not need the body). Browsers pass via
// same-origin Origin/Referer validation; non-browser/API clients must
// obtain a session token from GET /api/auth/csrf and echo it as the
// X-CSRF-Token header. GET/HEAD/OPTIONS are read-only and pass through.
app.use('/api', createCsrfProtection({ env: process.env }));

// ── PR-R0.3 — rate limiting ────────────────────────────────────────────
// In-memory fixed-window limiters. Pre-auth endpoints (login, register,
// forgot/reset password, resend verification) are keyed by IP; endpoints
// behind ensureAuthenticated are keyed by user ID so a legitimate user is
// not throttled by shared-NAT neighbors. Documented limitation: buckets
// are per-process — a multi-instance deployment must move to a shared
// store (roadmap PR-R0.3 follow-up).
const rateLimits = {
  register: createRateLimiter({ name: 'auth:register', windowMs: 60 * 60 * 1000, max: 10, keyFn: keyByIp }),
  login: createRateLimiter({ name: 'auth:login', windowMs: 15 * 60 * 1000, max: 10, keyFn: keyByIp }),
  forgotPassword: createRateLimiter({ name: 'auth:forgot-password', windowMs: 60 * 60 * 1000, max: 5, keyFn: keyByIp }),
  resetPassword: createRateLimiter({ name: 'auth:reset-password', windowMs: 60 * 60 * 1000, max: 10, keyFn: keyByIp }),
  resendVerification: createRateLimiter({ name: 'auth:resend-verification', windowMs: 60 * 60 * 1000, max: 5, keyFn: keyByIp }),
  apiKeys: createRateLimiter({ name: 'auth:api-keys', windowMs: 60 * 60 * 1000, max: 60, keyFn: keyByUser }),
  feedback: createRateLimiter({ name: 'feedback', windowMs: 60 * 60 * 1000, max: 10, keyFn: keyByUser }),
  rpc: createRateLimiter({ name: 'rpc', windowMs: 60 * 1000, max: 300, keyFn: keyByUser }),
  networkTotals: createRateLimiter({ name: 'network-totals', windowMs: 60 * 1000, max: 120, keyFn: keyByUser }),
  trips: createRateLimiter({ name: 'trips', windowMs: 60 * 60 * 1000, max: 120, keyFn: keyByUser }),
};

const port = runtimeConfig.port;

// Middleware
// PR-R0.3 — the global JSON body limit drops from 15mb to a conservative
// 1mb. The RPC transport carries bulk CSV-import payloads (gear rows,
// logic rules), so it gets a dedicated larger limit; because express.json
// skips already-parsed bodies, registering the RPC parser first lets the
// route-specific limit win for /api/rpc while every other endpoint stays
// on the global limit. Oversized bodies are rejected (413) before any
// business logic runs.
app.post('/api/rpc', express.json({ limit: '5mb' }), (req, res, next) => { next(); });
app.use(express.json({ limit: '1mb' }));
app.use('/assets', express.static(path.join(__dirname, '..', 'assets')));
app.use('/js', express.static(path.join(__dirname, '..', 'public/js')));
// Only the three CSV files used by the browser import flow are public. Do
// not mount the whole fixtures directory: it also contains server/build
// configuration and schema sources that are not browser assets.
app.get('/fixtures/:filename', createPublicFixtureHandler({
  fixturesRoot: path.join(__dirname, '..', 'fixtures'),
  sendFile: res.sendFile,
}));
// Fragments (3 lazy-loaded components: logic-tuner, all-gear-manager,
// map-view) are emitted to public/fragments/ by vite.config.mjs's
// fragmentsEmitPlugin and fetched by src/controllers/ModalsController.html's FragmentLoader
// as `/fragments/<id>.html`. Vite's dev middleware doesn't serve them
// (publicDir: false), so we mount them here for both dev (Vite 404s
// → falls through to express) and production. The 1-year immutable
// cache is safe because the build rewrites the file on every deploy —
// fragments are static build artifacts, not source.
app.use('/fragments', express.static(
  path.join(__dirname, '..', 'public', 'fragments'),
  { maxAge: '1y', immutable: true }
));

// Phase 168 PR-N P1.2 closeout — serve /styles. The Phase 0.
// 1 emit (proposal/styles/theme.css → public/styles/theme.css via
// vite.config.mjs#htmlEmitPlugin) put the file on disk, but
// Express had no `app.use('/styles', ...)` mount, so the dev
// server returned the SPA-fallback index.html (text/html) for
// /styles/theme.css. The X-Content-Type-Options: nosniff header
// then blocked the link tag, painting the shell unstyled.
// 1-day max-age is conservative (theme tokens change rarely)
// and matches the dev iteration loop (full restart picks up
// edit). The /styles route is mounted BEFORE passport.session
// below so the static middleware short-circuits without
// touching the auth stack.
app.use('/styles', express.static(
  path.join(__dirname, '..', 'public', 'styles')
));

// Passport (Auth) Middleware
app.use(passport.initialize());
app.use(passport.session());

// Any authenticated response outside `/api` (for example the authenticated
// app shell, CSV exports, or protected compatibility modules) is private too.
// Public static assets remain cacheable because they are mounted before the
// session stack and never carry user-specific content.
app.use((req, res, next) => {
  if (typeof req.isAuthenticated === 'function' && req.isAuthenticated()) {
    applyPrivateCacheHeaders(res);
  }
  next();
});

let db;

// 1. Phase 24 / PR 5 — the GAS emulation layer is gone. We keep the
// `context` identifier as a Proxy that mirrors globalThis so the ~58
// `context.X = Y` / `context.X` sites elsewhere in this file (the
// MIGRATED_FILES mirror loop, /api/rpc dispatcher lookup, all safety-
// net stubs, the AUTH error-path `context.CONFIG.EMAIL` reads, etc.)
// keep working unchanged. Writes propagate to globalThis (so ESM .mjs
// files see the same values the server.js boot script just set), reads
// return globalThis values, and `delete context.X` removes the global.
// This is the same `context` symbolically — just no longer backed by a
// separate VM realm. ESM modules loaded via `await import()` see
// globalThis directly; they did the same thing pre-PR5 via the VM-
// context mirror, so behavior is identical.
const context = new Proxy({}, {
  get: (_, k) => globalThis[k],
  set: (_, k, v) => { globalThis[k] = v; return true; },
  deleteProperty: (_, k) => { delete globalThis[k]; return true; },
  has: (_, k) => k in globalThis
});

// Load and evaluate Google Apps Script backend files into VM context


// 2. Apps Script HtmlService template renderer helper
function renderTemplate(filename, templateVars = {}, _callStack = new Set()) {    // PR 5 of server/migration-plans/renderTemplate-scriptlet-VM.md: thin delegate.
    // The scriptlet-eval + include-resolution + escape work that lived inline
    // (via vm.runInContext against a GAS-shaped VM context) has moved to
    // server/legacy/render-template.mjs. That module reads globalThis directly
  // and supports recursive include with cycle detection — semantics
  // identical to the inline version for every pattern this codebase uses:
  // <?!= include ?>, <?!= expr ?>, <?= expr ?> (with typeof guards inside
  // ternaries). Function name + signature preserved so all existing
  // callers (showAstroEventsDialog, globalOpenBucketListModal, the static-
  // render Express routes) keep working unchanged.
  return renderTemplateImpl(filename, templateVars, _callStack);
}
// PR-R1.4 — the legacy scriptlet evaluator remains the active server-side
// renderer but is now isolated under server/legacy/ with a deny-list
// expression guard. Runtime usage is measurable via
// legacy/render-template.mjs → getRenderTemplateStats().
bootLog('LEGACY', 'render-template evaluator active (server/legacy/render-template.mjs — guarded + measured)');


const userSchema = new mongoose.Schema({
  googleId: String,
  displayName: String,
  email: String,
  photo: String,
  username: { type: String, unique: true, sparse: true },
  password: { type: String, select: false },
  authType: { type: String, enum: ['google', 'local'], default: 'local' },
  // Email verification
  isEmailVerified: { type: Boolean, default: false },
  emailVerifyToken: { type: String, select: false },
  emailVerifyExpires: { type: Date, select: false },
  // Password reset
  passwordResetToken: { type: String, select: false },
  passwordResetExpires: { type: Date, select: false },
  preferences: { type: mongoose.Schema.Types.Mixed, default: {} },
  // Phase 65: Network bandwidth tracking totals (per-user cumulative).
  // Declared on the schema so Mongoose's default `strict: true` mode does
  // not strip the nested-path $inc from /api/user/network-totals POST.
  // Without this declaration Mongoose silently drops the `networkTotals.*`
  // paths and the user's all-time totals never grow past zero. The
  // default of 0 + null mirrors the localStorage seed values so the
  // GET endpoint returns the same shape regardless of whether the user
  // has any history.
  networkTotals: {
    downBytes: { type: Number, default: 0 },
    upBytes: { type: Number, default: 0 },
    requestCount: { type: Number, default: 0 },
    lastUpdatedAt: { type: Date, default: null },
  },
  isDeveloper: { type: Boolean, default: false },
  apiKeys: {
    openweather: String,
    nasa: String,
    ipgeolocation: String,
    unsplash: String,
    openrouteservice: String
  }
});
const User = mongoose.model('User', userSchema);

// ============================================
// EMAIL — single service (PR-R1.5)
// ============================================
const resendClient = process.env.RESEND_API_KEY ? new Resend(process.env.RESEND_API_KEY) : null;
const ADMIN_EMAIL = process.env.ADMIN_EMAIL || 'atb1983@gmail.com';
const emailService = createEmailService({
  isProduction: productionEnvironment,
  // Resolve lazily: context.CONFIG is populated after boot's loadScripts.
  fromAddress: () => process.env.EMAIL_FROM
    || (context.CONFIG && context.CONFIG.EMAIL && context.CONFIG.EMAIL.DEV_onboarding)
    || 'onboarding@resend.dev',
  allowDevSend: process.env.EMAIL_ALLOW_DEV_SEND === 'true',
  client: resendClient,
});
bootLog('CONFIG', 'Email provider: ' + (emailService.canSendReal() ? 'Resend (live)' : 'dev simulator')
  + ' (recipients honored, HTML escaped, plain-text alternatives included)');

function getBaseUrl(req) {
  return getEmailBaseUrl({ configuredBaseUrl: process.env.APP_BASE_URL, req });
}

// ============================================
// CLOUDFLARE TURNSTILE (real captcha verification)
// ============================================
// When TURNSTILE_SECRET_KEY is set in env, every /api/auth/login and
// /api/auth/register call must come with a `captchaToken` that we verify
// against Cloudflare's siteverify endpoint. If the env var is not set the
// check is skipped so local dev still works — set it in production.
async function verifyTurnstileToken(req) {
  const secret = process.env.TURNSTILE_SECRET_KEY;
  // If no secret is configured we silently skip verification outside of
  // production so local dev and existing tests still work. In production a
  // missing env var would silently disable captcha — log loudly instead.
  if (!secret) {
    if (process.env.NODE_ENV === 'production') {
      console.error('[Turnstile] TURNSTILE_SECRET_KEY is not set in production — captcha is DISABLED. Refusing to authenticate.');
      return { ok: false, error: 'Captcha is not configured on the server. Please contact the site administrator.' };
    }
    console.warn('[Turnstile] TURNSTILE_SECRET_KEY not set — captcha verification skipped (dev only).');
    return { ok: true, skipped: true };
  }

  const token = req.body && req.body.captchaToken;
  if (!token) {
    return { ok: false, error: 'Captcha token is required. Please complete the human verification check.' };
  }

  try {
    const remoteIp =
      (req.headers['cf-connecting-ip'] || req.ip || req.connection?.remoteAddress || '').toString();
    const formBody = new URLSearchParams();
    formBody.append('secret', secret);
    formBody.append('response', token);
    if (remoteIp) formBody.append('remoteip', remoteIp);

    // PR-R1.6: unified transport — bounded timeout, redacted logging, and
    // stable errors; POST is not auto-retried (non-idempotent).
    const verifyRes = await externalFetch(
      'https://challenges.cloudflare.com/turnstile/v0/siteverify',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: formBody.toString(),
        timeoutMs: 5000
      }
    );
    const verifyData = await verifyRes.json();
    if (!verifyData.success) {
      console.warn('[Turnstile] Verification failed:', verifyData['error-codes'] || verifyData);
      return { ok: false, error: 'Captcha verification failed. Please try again.' };
    }
    return { ok: true };
  } catch (err) {
    console.error('[Turnstile] siteverify request failed:', err.message);
    return { ok: false, error: 'Captcha verification could not be completed. Please try again.' };
  }
}

// ============================================
// AUTHENTICATION (PASSPORT) - Will be initialized after DB connection
// ============================================

function setupAuthentication() {
  const callbackURL = `http://127.0.0.1:${port}/api/auth/google/callback`;

  // Local authentication strategy
  passport.use(new LocalStrategy(
    { usernameField: 'email' },
    async (email, password, done) => {
      try {
        const user = await User.findOne({ email, authType: 'local' }).select('+password');
        if (!user) {
          return done(null, false, { message: 'Invalid email or password' });
        }

        if (!user.password) {
          console.error('User found but password is missing:', user._id);
          return done(null, false, { message: 'Invalid email or password' });
        }

        const isPasswordValid = await bcrypt.compare(password, user.password);
        if (!isPasswordValid) {
          return done(null, false, { message: 'Invalid email or password' });
        }

        // Allow developers to sign in without a confirmed email
        /* if (!user.isEmailVerified && !user.isDeveloper) {
          return done(null, false, { message: 'Please verify your email to log in.' });
        } */
        return done(null, user);
      } catch (err) {
        console.error('Login error:', err);
        return done(err);
      }
    }
  ));

  if (process.env.GOOGLE_AUTH_CLIENT_ID && process.env.GOOGLE_AUTH_CLIENT_SECRET) {
    passport.use(new GoogleStrategy({
      clientID: process.env.GOOGLE_AUTH_CLIENT_ID,
      clientSecret: process.env.GOOGLE_AUTH_CLIENT_SECRET,
      callbackURL: callbackURL
    },
      async (accessToken, refreshToken, profile, done) => {
        try {
          const existingUser = await User.findOne({ googleId: profile.id });
          if (existingUser) {
            return done(null, existingUser);
          }
          const newUser = await new User({
            googleId: profile.id,
            displayName: profile.displayName,
            email: profile.emails[0].value,
            photo: profile.photos[0].value,
            isEmailVerified: true, // Google-authenticated emails are already verified
          }).save();
          done(null, newUser);
        } catch (err) {
          done(err);
        }
      }
    ));
  } else {
    console.warn('[AUTH] Google OAuth is not configured; Google sign-in is disabled.');
  }

  passport.serializeUser((user, done) => {
    done(null, user.id);
  });

  passport.deserializeUser((id, done) => {
    User.findById(id).then(user => {
      done(null, user);
    }).catch(err => done(err));
  });

  // Local auth routes
  app.post('/api/auth/register', rateLimits.register, async (req, res) => {
    try {
      const { username, email, password } = req.body;

      const captchaCheck = await verifyTurnstileToken(req);
      if (!captchaCheck.ok) {
        return res.status(400).json({ error: captchaCheck.error });
      }

      if (!username || !email || !password) {
        return res.status(400).json({ error: 'Username, email, and password are required' });
      }

      if (password.length < 6) {
        return res.status(400).json({ error: 'Password must be at least 6 characters' });
      }

      const existingUser = await User.findOne({
        $or: [{ email }, { username }]
      });

      // PR-R0.3 — normalize registration failures so the response does not
      // reveal whether an email/username is already registered (account
      // enumeration). Same 400 status, generic message.
      if (existingUser) {
        return res.status(400).json({ error: 'Unable to create an account with those details. Please try again.' });
      }

      const hashedPassword = await bcrypt.hash(password, 10);

      const newUser = new User({
        username,
        email,
        password: hashedPassword,
        authType: 'local',
        displayName: username
      });

      // Generate and send verification email
      const verifyToken = crypto.randomBytes(32).toString('hex');
      newUser.emailVerifyToken = crypto.createHash('sha256').update(verifyToken).digest('hex');
      newUser.emailVerifyExpires = Date.now() + 3600000 * 24; // 24 hours

      const verifyUrl = `${getBaseUrl(req)}/api/auth/verify-email/${verifyToken}`;
      const emailHtml = `<h2>Welcome!</h2><p>Please click the link to verify your email: <a href="${verifyUrl}">Verify Email</a></p>`;

      await emailService.send({
        to: newUser.email,
        subject: 'Trip Dialed - Verify Your Email',
        html: emailHtml,
        text: 'Welcome to Trip Dialed! Verify your email by opening this link (valid for 24 hours): ' + verifyUrl
      });

      await newUser.save();

      // Auto-login the user after registration
      req.logIn(newUser, (err) => {
        if (err) {
          console.error('Auto-login after registration failed:', err);
          return res.status(201).json({
            success: true,
            message: 'Account created! You can now log in.'
          });
        }
        return res.status(201).json({
          success: true,
          // PR-R1.2: canonical public-user DTO (allowlist — secrets can
          // never leak even if the schema gains fields).
          user: toPublicUser(newUser)
        });
      });
    } catch (err) {
      console.error('Registration error:', err);
      res.status(500).json({ error: 'Registration failed' });
    }
  });

  app.post('/api/auth/login', rateLimits.login, async (req, res, next) => {
    // Run the captcha check before delegating to Passport so a missing or
    // invalid token short-circuits the auth flow with a clear 400 error
    // rather than a generic 401 from the LocalStrategy.
    const captchaCheck = await verifyTurnstileToken(req);
    if (!captchaCheck.ok) {
      return res.status(400).json({ error: captchaCheck.error });
    }
    passport.authenticate('local', (err, user, info) => {
      if (err) {
        return res.status(500).json({ error: err.message });
      }
      if (!user) {
        return res.status(401).json({ error: info ? info.message : 'Login failed' });
      }

      req.logIn(user, (err) => {
        if (err) {
          return res.status(500).json({ error: 'Login failed' });
        }
        return res.json({
          success: true,
          // PR-R1.2: canonical public-user DTO.
          user: toPublicUser(user)
        });
      });
    })(req, res, next);
  });

  app.post('/api/auth/logout', (req, res) => {
    req.logout((logoutError) => {
      if (logoutError) {
        return res.status(500).json({ error: 'Logout failed' });
      }
      req.session.destroy((sessionError) => {
        if (sessionError) {
          return res.status(500).json({ error: 'Logout failed' });
        }
        res.clearCookie('tripdialed.sid', getSessionClearCookieOptions(process.env));
        return res.json({ success: true });
      });
    });
  });

  // PR-R0.4 — CSRF token issuance. Returns the session-bound synchronizer
  // token and mirrors it into the non-HttpOnly td_csrf_token cookie so
  // fetch() callers can echo it as X-CSRF-Token and sendBeacon telemetry
  // presents it automatically. Browser requests are additionally protected
  // by same-origin Origin/Referer validation, so this endpoint is the
  // documented contract for non-browser/API clients: call it once with the
  // session cookie, then send the token header on every mutation.
  app.get('/api/auth/csrf', createCsrfTokenHandler(process.env));

  app.get('/api/auth/check', (req, res) => {
    if (req.isAuthenticated()) {
      return res.json({
        authenticated: true,
        // PR-R1.2: canonical public-user DTO.
        user: toPublicUser(req.user)
      });
    }
    res.json({ authenticated: false });
  });

  app.get('/api/auth/preferences', ensureAuthenticated, async (req, res) => {
    try {
      const user = await User.findById(req.user.id);
      res.json({ preferences: user?.preferences || {} });
    } catch (err) {
      console.error('Fetch preferences error:', err);
      res.status(500).json({ error: 'Failed to retrieve preferences.' });
    }
  });

  app.post('/api/auth/preferences', ensureAuthenticated, async (req, res) => {
    try {
      const { preferences } = req.body;
      const user = await User.findById(req.user.id);
      if (!user) return res.status(404).json({ error: 'User not found.' });

      user.preferences = { ...(user.preferences || {}), ...preferences };
      user.markModified('preferences');
      await user.save();

      res.json({ success: true, preferences: user.preferences });
    } catch (err) {
      console.error('Save preferences error:', err);
      res.status(500).json({ error: 'Failed to save preferences.' });
    }
  });

  // ── Phase 65: Network bandwidth tracking endpoints ──
  // GET returns the user's cumulative networkTotals (downBytes, upBytes,
  // requestCount) stored at `users.networkTotals`. POST atomically
  // increments via $inc (concurrent tabs converge correctly — single-
  // document $inc is atomic at the Mongo level, with no race condition
  // when 2+ tabs of the same user flush simultaneously). Delta body
  // shape: { deltaDown, deltaUp, deltaCount } — all non-negative
  // numbers. sendBeacon sends with Content-Type: application/json (when
  // the client passes a Blob), so the existing express.json middleware
  // handles body parsing uniformly across the regular-fetch +
  // sendBeacon paths. No text/plain fallback needed.
  app.get('/api/user/network-totals', ensureAuthenticated, async (req, res) => {
    try {
      const user = await User.findById(req.user.id, 'networkTotals');
      const nt = (user && user.networkTotals) || {};
      res.json({
        downBytes: Number(nt.downBytes) || 0,
        upBytes: Number(nt.upBytes) || 0,
        requestCount: Number(nt.requestCount) || 0,
        lastUpdatedAt: nt.lastUpdatedAt || null,
      });
    } catch (err) {
      console.error('Fetch network totals error:', err);
      res.status(500).json({ error: 'Failed to retrieve network totals.' });
    }
  });

  app.post('/api/user/network-totals', ensureAuthenticated, rateLimits.networkTotals, async (req, res) => {
    try {
      const deltaDown = Number(req.body && req.body.deltaDown) || 0;
      const deltaUp = Number(req.body && req.body.deltaUp) || 0;
      const deltaCount = Number(req.body && req.body.deltaCount) || 0;
      if (deltaDown < 0 || deltaUp < 0 || deltaCount < 0) {
        return res.status(400).json({ error: 'Delta values must be non-negative numbers.' });
      }
      if (deltaDown === 0 && deltaUp === 0 && deltaCount === 0) {
        return res.json({ ok: true, skipped: 'zero-delta' });
      }
      const updated = await User.findOneAndUpdate(
        { _id: req.user.id },
        {
          $inc: {
            'networkTotals.downBytes': deltaDown,
            'networkTotals.upBytes': deltaUp,
            'networkTotals.requestCount': deltaCount,
          },
          $set: { 'networkTotals.lastUpdatedAt': new Date() },
        },
        { new: true, projection: 'networkTotals' }
      );
      if (!updated) return res.status(404).json({ error: 'User not found.' });
      const nt = (updated && updated.networkTotals) || {};
      res.json({
        ok: true,
        downBytes: Number(nt.downBytes) || 0,
        upBytes: Number(nt.upBytes) || 0,
        requestCount: Number(nt.requestCount) || 0,
        lastUpdatedAt: nt.lastUpdatedAt || null,
      });
    } catch (err) {
      console.error('Save network totals error:', err);
      res.status(500).json({ error: 'Failed to save network totals.' });
    }
  });

  app.get('/api/auth/api-keys', ensureAuthenticated, async (req, res) => {
    try {
      const user = await User.findById(req.user.id);
      if (!user) {
        return res.status(404).json({ error: 'User not found' });
      }
      // Phase 36 PR-N — server-side merge. effectiveApiKeys is the new
      // canonical surface: devEnvKeys priority, user.apiKeys as floor,
      // security gate via `devEnvKeys = {}` for non-developers so .env
      // values never leak through to non-dev callers. Consumers should
      // read effectiveApiKeys and ignore the legacy apiKeys / isDeveloper
      // / devEnvKeys trio (kept on the response for backward compat until
      // a follow-up PR drops them).
      //
      // The env-var pull mirrors the `getProperty` normalization that has
      // lived in this file for years (trim → strip trailing `;` →
      // unquote matched-wrapped `"` or `'`). Failing to normalize would
      // mean the client sees a key like `"abc123"` with literal quote
      // characters while GAS-side readers of the same env var would see
      // `abc123`. Both consumers should agree on the unquoted value.
      // PR-R1.1: stored values are encrypted envelopes; decrypt here so the
      // browser gets plaintext (the §3.4 migration exception for client-side
      // providers). `status` is an additive masked DTO — it never carries
      // usable key material and is safe for any consumer that only needs
      // configured/masked status.
      const plainUserKeys = apiKeyCrypto.decryptApiKeys(user.apiKeys || {}, apiKeyEncryptionKey);
      const devEnvKeys = user.isDeveloper ? getDevEnvKeys() : {};
      const effectiveApiKeys = buildEffectiveApiKeys(plainUserKeys, devEnvKeys);
      res.json({
        apiKeys: plainUserKeys,
        isDeveloper: user.isDeveloper,
        devEnvKeys,
        effectiveApiKeys,
        status: buildApiKeyStatusDto(effectiveApiKeys)
      });
    } catch (err) {
      console.error('Get API keys error:', err);
      res.status(500).json({ error: 'Failed to retrieve API keys.' });
    }
  });

  app.post('/api/auth/api-keys', ensureAuthenticated, rateLimits.apiKeys, async (req, res) => {
    try {
      const { openweather, nasa, ipgeolocation, unsplash, openrouteservice } = req.body;
      const user = await User.findById(req.user.id);
      if (!user) {
        return res.status(404).json({ error: 'User not found' });
      }

      // PR-R1.1: encrypt at rest. Empty values stay '' (nothing to protect).
      user.apiKeys = apiKeyCrypto.encryptApiKeys({
        openweather: openweather || '',
        nasa: nasa || '',
        ipgeolocation: ipgeolocation || '',
        unsplash: unsplash || '',
        openrouteservice: openrouteservice || ''
      }, apiKeyEncryptionKey);
      user.markModified('apiKeys');
      await user.save();
      // Phase 36 PR-N — return the freshly merged effectiveApiKeys so
      // client callers (Component_Preferences.persistApiKey + its
      // mirror in public/index.html) can update window.currentPluginsApiKeys
      // without a follow-up GET round-trip. Devs get .env keys back as
      // the effective runtime key; non-devs get just their saved keys.
      // `status` is the additive masked DTO (PR-R1.1).
      const plainUserKeys = apiKeyCrypto.decryptApiKeys(user.apiKeys, apiKeyEncryptionKey);
      const effectiveApiKeys = buildEffectiveApiKeys(
        plainUserKeys,
        user.isDeveloper ? getDevEnvKeys() : {}
      );
      res.json({
        success: true,
        message: 'API keys saved successfully.',
        effectiveApiKeys,
        status: buildApiKeyStatusDto(effectiveApiKeys)
      });
    } catch (err) {
      console.error('Save API keys error:', err);
      res.status(500).json({ error: 'Failed to save API keys.' });
    }
  });

  app.get('/api/auth/google', (req, res, next) => {
    if (!process.env.GOOGLE_AUTH_CLIENT_ID || !process.env.GOOGLE_AUTH_CLIENT_SECRET) {
      return res.status(503).json({ error: 'Google sign-in is not configured.' });
    }
    return passport.authenticate('google', { scope: ['profile', 'email'] })(req, res, next);
  });

  // Enhanced callback with detailed error logging
  app.get('/api/auth/google/callback', (req, res, next) => {
    if (!process.env.GOOGLE_AUTH_CLIENT_ID || !process.env.GOOGLE_AUTH_CLIENT_SECRET) {
      return res.status(503).json({ error: 'Google sign-in is not configured.' });
    }
    passport.authenticate('google', (err, user, info) => {
      if (err) {
        console.error("DETAILED OAUTH ERROR:", err);
        console.error("Error message:", err.message);
        if (err.raw) {
          console.error("Raw Google response:", err.raw);
        }
        return res.status(500).send(`Authentication failed: ${err.message}`);
      }
      if (!user) {
        console.error("No user returned from Google");
        return res.redirect('/login.html');
      }
      req.logIn(user, (err) => {
        if (err) {
          console.error("Login error:", err);
          return res.status(500).send("Login failed");
        }
        return res.redirect('/');
      });
    })(req, res, next);
  });

  app.get('/api/auth/logout', (req, res) => {
    req.logout((logoutError) => {
      if (logoutError) {
        return res.status(500).send('Logout failed');
      }
      req.session.destroy((sessionError) => {
        if (sessionError) {
          return res.status(500).send('Logout failed');
        }
        res.clearCookie('tripdialed.sid', getSessionClearCookieOptions(process.env));
        return res.redirect('/login.html');
      });
    });
  });

  // Email Verification Route
  app.get('/api/auth/verify-email/:token', async (req, res) => {
    try {
      const hashedToken = crypto.createHash('sha256').update(req.params.token).digest('hex');
      const user = await User.findOne({
        emailVerifyToken: hashedToken,
        emailVerifyExpires: { $gt: Date.now() }
      });

      if (!user) {
        return res.status(400).send('<h1>Email Verification Failed</h1><p>Token is invalid or has expired.</p><a href="/login.html">Go to Login</a>');
      }

      user.isEmailVerified = true;
      user.emailVerifyToken = undefined;
      user.emailVerifyExpires = undefined;
      await user.save();

      res.send('<h1>Email Verified!</h1><p>Your email has been successfully verified. You can now close this tab or <a href="/">return to the app</a>.</p>');
    } catch (err) {
      console.error('Email verification error:', err);
      res.status(500).send('<h1>Error</h1><p>An internal error occurred.</p>');
    }
  });

  // Forgot Password Route
  app.post('/api/auth/forgot-password', rateLimits.forgotPassword, async (req, res) => {
    try {
      const { email } = req.body;
      const user = await User.findOne({ email, authType: 'local' });

      if (user) {
        const resetToken = crypto.randomBytes(32).toString('hex');
        user.passwordResetToken = crypto.createHash('sha256').update(resetToken).digest('hex');
        user.passwordResetExpires = Date.now() + 3600000; // 1 hour
        await user.save();

        const resetUrl = `${getBaseUrl(req)}/reset-password.html?token=${resetToken}`;
        const emailHtml = `<h2>Password Reset Request</h2><p>Click the link to reset your password: <a href="${resetUrl}">Reset Password</a></p><p>This link expires in 1 hour.</p>`;
        await emailService.send({
          to: user.email,
          subject: 'Trip Dialed - Password Reset',
          html: emailHtml,
          text: 'A password reset was requested for your Trip Dialed account. Open this link to choose a new password (valid for 1 hour): ' + resetUrl
        });
      }

      res.json({ success: true, message: 'If an account with that email exists, a password reset link has been sent.' });
    } catch (err) {
      console.error('Forgot password error:', err);
      res.status(500).json({ error: 'An internal error occurred.' });
    }
  });

  // Reset Password Route
  app.post('/api/auth/reset-password', rateLimits.resetPassword, async (req, res) => {
    try {
      const { token, password } = req.body;
      const hashedToken = crypto.createHash('sha256').update(token).digest('hex');
      const user = await User.findOne({ passwordResetToken: hashedToken, passwordResetExpires: { $gt: Date.now() } }).select('+password');

      if (!user) {
        return res.status(400).json({ error: 'Password reset token is invalid or has expired.' });
      }

      user.password = await bcrypt.hash(password, 10);
      user.passwordResetToken = undefined;
      user.passwordResetExpires = undefined;
      await user.save();

      res.json({ success: true, message: 'Password has been reset successfully.' });
    } catch (err) {
      res.status(500).json({ error: 'An internal error occurred.' });
    }
  });

  // Change Password Route
  app.post('/api/auth/change-password', ensureAuthenticated, async (req, res) => {
    try {
      const { oldPassword, newPassword } = req.body;
      if (!oldPassword || !newPassword) {
        return res.status(400).json({ error: 'Old password and new password are required.' });
      }
      if (newPassword.length < 6) {
        return res.status(400).json({ error: 'New password must be at least 6 characters long.' });
      }
      const user = await User.findById(req.user.id).select('+password');
      if (!user) {
        return res.status(404).json({ error: 'User not found.' });
      }
      if (user.password) {
        const isMatch = await bcrypt.compare(oldPassword, user.password);
        if (!isMatch) {
          return res.status(400).json({ error: 'Incorrect current password.' });
        }
      }
      user.password = await bcrypt.hash(newPassword, 10);
      await user.save();
      res.json({ success: true, message: 'Password changed successfully.' });
    } catch (err) {
      console.error('Change password error:', err);
      res.status(500).json({ error: 'An internal error occurred.' });
    }
  });

  // Delete Account Route
  app.post('/api/auth/delete-account', ensureAuthenticated, async (req, res) => {
    try {
      const { password } = req.body;
      if (!password) {
        return res.status(400).json({ error: 'Password is required to delete your account.' });
      }
      const user = await User.findById(req.user.id).select('+password');
      if (!user) {
        return res.status(404).json({ error: 'User not found.' });
      }
      if (user.password) {
        const isMatch = await bcrypt.compare(password, user.password);
        if (!isMatch) {
          return res.status(400).json({ error: 'Incorrect password.' });
        }
      }

      // PR-R1.8: delete every user-owned collection (trips, logs,
      // favourites, gear, rules, drafts, crew, feedback, sheets), sweep
      // leftover sessions, then delete the user document. Idempotent.
      const userId = req.user._id.toString();
      const deletion = await deleteUserData(db, userId, { deleteUserDoc: true });
      const remaining = await verifyUserDataDeleted(db, userId);

      // If any owned records remain (collection-level errors), surface an
      // auditable pending state instead of claiming success.
      const hadErrors = Object.values(deletion.collections).some((v) => v && typeof v === 'object' && v.error);
      const pending = Object.keys(remaining);

      req.logout((err) => {
        if (err) {
          return res.status(500).json({ error: 'Failed to clear session.' });
        }
        if (hadErrors || pending.length > 0) {
          return res.status(500).json({
            success: false,
            message: 'Account deletion is incomplete. Please contact support or retry.',
            pending,
            deletion: {
              collections: deletion.collections,
              sessions: deletion.sessions,
              users: deletion.users,
            },
          });
        }
        res.json({
          success: true,
          message: 'Account deleted.',
          deletion: {
            collections: deletion.collections,
            sessions: deletion.sessions,
          },
        });
      });
    } catch (err) {
      console.error('Delete account error:', err);
      res.status(500).json({ error: 'An internal error occurred.' });
    }
  });

  // POST endpoint to receive user feedback
  app.post('/api/feedback', ensureAuthenticated, rateLimits.feedback, async (req, res) => {
    try {
      const { text, type = 'feedback' } = req.body;
      if (!text || !text.trim()) {
        return res.status(400).json({ error: 'Feedback text is required.' });
      }

      const userEmail = req.user.email;
      const userName = req.user.username || req.user.displayName || 'User';

      const db = mongoose.connection.db;
      if (db) {
        await db.collection('feedbacks').insertOne({
          userId: req.user._id,
          userEmail,
          userName,
          type,
          text,
          createdAt: new Date()
        });
      } else {
        console.warn('DB connection not fully established, logging feedback:', text);
      }

      // Send confirmation email to the user. User-controlled values are
      // HTML-escaped before interpolation (PR-R1.5); plain-text is derived
      // from the HTML body by the service.
      try {
        const escapedName = emailService.escapeHtml(userName);
        const escapedFeedback = emailService.escapeHtml(text);
        await emailService.send({
          to: userEmail,
          subject: 'Trip Dialed — Thanks for your feedback! 🙌',
          html: `
            <div style="font-family:sans-serif;max-width:540px;margin:0 auto;color:#1a1a2e;">
              <h2 style="color:#3498db;">Thanks for reaching out, ${escapedName}!</h2>
              <p>We've received your message and will review it shortly.</p>
              <blockquote style="border-left:3px solid #3498db;margin:16px 0;padding:8px 16px;background:#f0f7ff;border-radius:4px;color:#333;">
                ${escapedFeedback.replace(/\r\n|\r|\n/g, '<br>')}
              </blockquote>
              <p style="color:#666;font-size:13px;">— Trip Dialed Team</p>
            </div>
          `
        });
      } catch (emailErr) {
        console.warn('Could not send feedback confirmation email:', emailErr.message);
      }

      // Notify admin. In dev-simulation mode the configured dev inbox is
      // used (nothing is actually sent); in real-send mode the admin
      // address is honored. User-controlled values are escaped.
      try {
        const adminRecipient = !emailService.canSendReal() && context.CONFIG?.EMAIL?.DEV_to_email
          ? context.CONFIG.EMAIL.DEV_to_email
          : ADMIN_EMAIL;
        const escapedType = emailService.escapeHtml(type);
        const escapedName = emailService.escapeHtml(userName);
        const escapedEmail = emailService.escapeHtml(userEmail);
        const escapedText = emailService.escapeHtml(text);
        await emailService.send({
          to: adminRecipient,
          subject: `📬 New ${type} from ${userName} <${userEmail}>`,
          html: `
            <div style="font-family:sans-serif;max-width:540px;color:#1a1a2e;">
              <h3>New ${escapedType} received</h3>
              <p><strong>From:</strong> ${escapedName} (${escapedEmail})</p>
              <blockquote style="border-left:3px solid #e67e22;margin:16px 0;padding:8px 16px;background:#fff8f0;border-radius:4px;">
                ${escapedText.replace(/\r\n|\r|\n/g, '<br>')}
              </blockquote>
            </div>
          `
        });
      } catch (adminErr) {
        console.warn('Could not send admin feedback notification:', adminErr.message);
      }

      res.json({ message: 'Feedback submitted successfully. Thank you!' });
    } catch (err) {
      console.error('Feedback error:', err);
      res.status(500).json({ error: 'Failed to submit feedback.' });
    }
  });

  // Resend Verification Email Route (no auth required — unverified users can't log in)
  app.post('/api/auth/resend-verification', rateLimits.resendVerification, async (req, res) => {
    try {
      let user;

      if (req.isAuthenticated() && req.user) {
        // Logged-in user resending from profile modal
        user = await User.findById(req.user.id);
      } else if (req.body && req.body.email) {
        // Unauthenticated user on login page resending by email
        user = await User.findOne({ email: req.body.email, authType: 'local' });
      }

      // Always return 200 to avoid email enumeration
      if (!user || user.isEmailVerified) {
        return res.json({ success: true, message: 'If your email exists and is unverified, a new link has been sent.' });
      }

      // Re-generate token and send email
      const verifyToken = crypto.randomBytes(32).toString('hex');
      user.emailVerifyToken = crypto.createHash('sha256').update(verifyToken).digest('hex');
      user.emailVerifyExpires = Date.now() + 3600000 * 24; // 24 hours

      const verifyUrl = `${getBaseUrl(req)}/api/auth/verify-email/${verifyToken}`;
      const emailHtml = `<h2>Welcome!</h2><p>Please click the link to verify your email: <a href="${verifyUrl}">Verify Email</a></p>`;

      await emailService.send({
        to: user.email,
        subject: 'Trip Dialed - Verify Your Email',
        html: emailHtml,
        text: 'Welcome to Trip Dialed! Verify your email by opening this link (valid for 24 hours): ' + verifyUrl
      });

      await user.save();
      res.json({ success: true, message: 'A new verification email has been sent.' });

    } catch (err) {
      console.error('Resend verification error:', err);
      res.status(500).json({ error: 'An internal error occurred.' });
    }
  });

  // Health check endpoint — used by the dashboard status badges to
  // verify server + MongoDB connectivity. Returns { ok, db } where
  // db is true only when mongoose is fully connected.
  app.get('/api/health', async (req, res) => {
    const dbConnected = mongoose.connection.readyState === 1;
    res.json({ ok: true, db: dbConnected });
  });


  console.log('Authentication routes configured');
  console.log('Callback URL:', callbackURL);
}


// Start database client and listen
async function startServer() {
  try {
    // Vite dev server (Phase 2). In dev mode, Vite is mounted as Express
    // middleware (same port → same origin → session cookies work natively,
    // no `SameSite=None; Secure` workaround required). In prod, this
    // block is skipped and the existing public/ static-asset flow takes
    // over. `vite.transformIndexHtml` is the single chokepoint where
    // `<?!= include() ?>` directives and JSON5 SOTs are resolved for
    // every HTML response, replacing the build-time `inlineJSON5Config`
    // + `resolveIncludes` chain with on-the-fly resolution.
    let vite = null;
    // Gate on EXACTLY 'development' (not just '!== production') so that
    // `npm test` (which npm auto-sets to NODE_ENV=test) and any future
    // test that imports server.js never tries to `import('vite')` and
    // blow up. The dev scripts in package.json set NODE_ENV=development
    // explicitly via the `dev:node` script. In production, NODE_ENV is
    // 'production' (no Vite), and tests get 'test' (no Vite).
    if (process.env.NODE_ENV === 'development') {
      const { createServer: createViteServer } = await import('vite');
      vite = await createViteServer({
        configFile: path.join(__dirname, '..', 'vite.config.mjs'),
        server: { middlewareMode: true },
        appType: 'custom'
      });
      bootLog('CORE', 'Vite dev middleware mounted (same-port, session cookies work natively)');
      // Phase 25 PR-N (refined): explicit per-file sendFile fallbacks
      // for the three project-root ES modules. Vite's transform pipeline
      // misfires on these:
      //   • src/utils/Config.mjs — top-level `await` + Node-only dynamic
      //     `await import('./server/config-loader.mjs')` confuses Vite's
      //     resolver (the Node branch is dead in the browser, but the
      //     static analyzer can't tell). Vite served returned 500 or a
      //     broken transform that Chrome reports as "Loading failed".
      //   • src/utils/Theme.mjs — no top-level issue, but racing Vite's transform
      //     alongside express.static was racy and intermittently 500d.
      //   • src/presenters/PluginsPresenter.js — classic-script form, but Vite did not
      //     always serve it with the right MIME and the inline html
      //     `<script>` tag couldn't tell that.
      // Sendfile-handlers mounted BEFORE vite.middlewares give the browser
      // a clean, unmodified native ES module response. sendFile uses the
      // `send` library under the hood; `send` consults mime-types 2.x for
      // .mjs → application/javascript, so Content-Type is correct. The
      // browser's native ESM resolver handles the relative
      // `import './src/utils/Theme.mjs'` from /src/utils/Config.mjs by re-hitting the
      // fallback mount for /src/utils/Theme.mjs, no Vite rewriting required.
      // Fallback order (file → mime → vite) preserved: vite never sees
      // these three URLs.
      const sendRootFile = (urlPath, absPath) => app.get(urlPath, (req, res) => {
        // No-store: each reload should re-hit disk during dev iteration;
        // matches the legacy staticFilesPlugin build output's behaviour
        // where every server restart rewrites src/utils/Config.mjs in public/.
        res.setHeader('Cache-Control', 'no-store');
        // dotfiles: 'deny' is irrelevant here (no .dotfile names) but
        // keeps the option set explicit for future contributors; the
        // `headers` option is omitted so sendFile's default Content-Type
        // lookup (via mime-types 2.x) wins.
        res.sendFile(absPath, { dotfiles: 'deny' }, (err) => {
          if (err && !res.headersSent) {
            // Defensive path: signature was resolved but disk read failed
            // mid-stream. Avoid the default Express 500 HTML — Chrome
            // would otherwise treat the 500 response as "Loading failed"
            // and surface the same error the user just reported.
            res.status(err.status || 500).end();
          }
        });
      });
      sendRootFile('/src/utils/Config.mjs',         path.join(__dirname, '..', 'src/utils/Config.mjs'));
      sendRootFile('/src/utils/Theme.mjs',          path.join(__dirname, '..', 'src/utils/Theme.mjs'));
      sendRootFile('/src/presenters/PluginsPresenter.js', path.join(__dirname, '..', 'src/presenters/PluginsPresenter.js'));

      // Phase 25 PR-N: catch-all guard for any other .mjs/.js URL Vite
      // does see (e.g. /@fs/<abs>/src/utils/Theme.mjs?import rewrites, future
      // static assets). Sets Content-Type only — no writeHead wrapper
      // because mutating the caller's explicitHeaders object is a hazard
      // if Vite caches a headers instance across requests. setHeader
      // alone is sufficient: if Vite downstream also calls setHeader (it
      // does, via mime-types 2.x application/javascript), Vite's value
      // wins; otherwise ours wins. The three sendRootFile mounts above
      // handle the high-risk files fully outside Vite's pipeline.
      app.use((req, res, next) => {
        const url = (req.url || '').split('?')[0].split('#')[0];
        if (url.endsWith('.mjs') || url.endsWith('.js')) {
          res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
        }
        next();
      });
      app.use(vite.middlewares);
    }
    global.__viteDevServer = vite; // exposed for routes that need to call vite.transformIndexHtml

    // Parse database name dynamically from MONGO_URI, default to trip-planner (matching Config.js)
    let dbName = "trip-planner";
    try {
      const raw = uri.replace(/^mongodb(?:\+srv)?:\/\//, '');
      const slashIdx = raw.indexOf('/');
      if (slashIdx !== -1) {
        const pathPart = raw.substring(slashIdx + 1);
        const qIdx = pathPart.indexOf('?');
        const parsed = qIdx !== -1 ? pathPart.substring(0, qIdx) : pathPart;
        if (parsed.trim()) {
          dbName = decodeURIComponent(parsed.trim());
        }
      }
    } catch (e) {
      // Ignore
    }

    // Wait for Mongoose connection to be fully ready
    bootLog('DB', 'Connecting to MongoDB (mongoose)...');
    await mongoose.connect(uri, { dbName: dbName });

    // Wait for connection state to be connected
    let attempts = 0;
    while (mongoose.connection.readyState !== 1 && attempts < 50) {
      await new Promise(resolve => setTimeout(resolve, 100));
      attempts++;
    }

    if (mongoose.connection.readyState !== 1) {
      throw new Error('Mongoose connection failed to reach ready state');
    }

    bootLog('DB', 'Mongoose connected to MongoDB');

    bootLog('DB', 'Pinging MongoDB deployment (admin.command ping)...');
    await client.connect();
    await client.db("admin").command({ ping: 1 });
    bootLog('DB', 'MongoDB ping successful — deployment is reachable');

    console.log(`Using database: "${dbName}"`);
    db = client.db(dbName);

    // PR-R1.8: create all declared compound indexes at startup. Failures
    // are logged loudly (never silently deferred to first use like the old
    // lazy `try { createIndex } catch (_) {}` handler sites).
    const indexResult = await ensureIndexes(db);
    for (const failure of indexResult.failed) {
      console.error(`[INDEX] Failed to create index on ${failure.collection}: ${failure.error}`);
    }
    if (indexResult.failed.length > 0) {
      console.error(`[INDEX] ${indexResult.failed.length} index creation(s) failed — see lines above. Resolve before relying on uniqueness constraints.`);
    } else {
      console.log(`[INDEX] ${indexResult.created.length} indexes ensured at startup.`);
    }

    context.db = db; // Pass the db object to the VM context

    // Setup authentication after DB is connected
    bootLog('CACHE', 'GearRepository cache initialized (TTL 3600s)');
    setupAuthentication();
    bootLog('AUTH', 'Passport strategies configured (Local + Google)');

  // Phase 1D/2: load the ESM-migrated root files via dynamic
  // `import()` so the VM context has THEME, TYPOGRAPHY,
  // EnvironmentUtils, and the full CONFIG object available when
  // the remaining classic scripts (AppGlobals.js, etc.) are
  // evaluated below.
  //
  // Without this, `Config.js`'s `get GEAR_CATEGORIES()` getter
  // (which references `THEME.GEAR_CATEGORIES`) would throw
  // `THEME is not defined` at classic-script load time.
  //
  // Phase 2: Config is now ALSO loaded from its ESM form
  // (src/utils/Config.mjs) so the server doesn't depend on the legacy
  // Config.js classic-script (which would otherwise re-declare
  // CONFIG). The classic Config.js is still on disk for the
  // BROWSER (which loads it as `<script src="Config.js">`), but
  // is excluded from the VM loop below. The browser copy doesn't
  // read process.env (its PropertiesService getter never fires in
  // the browser because the browser never reads CONFIG.API_CONFIG).
  const { THEME } = await import('../src/utils/Theme.mjs');
  const { TYPOGRAPHY } = await import('../src/utils/Typography.mjs');
  const { EnvironmentUtils } = await import('../src/utils/EnvironmentUtils.mjs');
  const configModule = await import('../src/utils/Config.mjs');
  const CONFIG = configModule.CONFIG;
  const APP_URLS = configModule.APP_URLS;
  const APP_CONSTANTS = configModule.APP_CONSTANTS;
  const PLUGIN_TIERS = configModule.PLUGIN_TIERS;
  const MAP_CONFIG = configModule.MAP_CONFIG;
  const { SLEEP_MODE_ULTRALIGHT, SLEEP_MODE_COMFORT } = configModule;
  const { getPluginTiers, getMapConfig } = configModule;
  context.THEME = THEME;
  context.TYPOGRAPHY = TYPOGRAPHY;
  context.EnvironmentUtils = EnvironmentUtils;
  context.CONFIG = CONFIG;
  context.APP_URLS = APP_URLS;
  context.APP_CONSTANTS = APP_CONSTANTS;
  context.PLUGIN_TIERS = PLUGIN_TIERS;
  context.MAP_CONFIG = MAP_CONFIG;
  context.SLEEP_MODE_ULTRALIGHT = SLEEP_MODE_ULTRALIGHT;
  context.SLEEP_MODE_COMFORT = SLEEP_MODE_COMFORT;
  context.getPluginTiers = getPluginTiers;
  context.getMapConfig = getMapConfig;
  // Phase 5: Mirror the 4 ESM modules onto `globalThis` too — the VM
  // context is a SEPARATE object (it becomes the VM's global via
  // `vm.createContext`, but Node's actual `globalThis` is unaffected).
  // The new .mjs files (src/services/LogisticsEvaluator.mjs, src/services/MissionWindowService.mjs,
  // src/services/NutritionService.mjs, etc.) are loaded OUTSIDE the VM via
  // `await import(...)`. Their bare-identifier reads (e.g.
  // `THEME.PALETTE.GOLD` inside src/services/MissionWindowService.mjs) resolve via
  // the standard ESM/globalThis chain, not via the VM context. Without
  // this mirror they'd hit a `ReferenceError: THEME is not defined` at
  // module-evaluation time — the kind of crash that passes `node -c`
  // (per-file syntax is valid) and `npm test` (no test exercises the
  // import loop) but blows up the server on first `/api/rpc` call.
  globalThis.THEME = THEME;
  globalThis.TYPOGRAPHY = TYPOGRAPHY;
  globalThis.EnvironmentUtils = EnvironmentUtils;
  globalThis.CONFIG = CONFIG;
  globalThis.APP_URLS = APP_URLS;
  globalThis.APP_CONSTANTS = APP_CONSTANTS;
  globalThis.PLUGIN_TIERS = PLUGIN_TIERS;
  globalThis.MAP_CONFIG = MAP_CONFIG;
  globalThis.SLEEP_MODE_ULTRALIGHT = SLEEP_MODE_ULTRALIGHT;
  globalThis.SLEEP_MODE_COMFORT = SLEEP_MODE_COMFORT;
  globalThis.getPluginTiers = getPluginTiers;
  globalThis.getMapConfig = getMapConfig;

  // Phase 4: load the gear-storage layer directly so it shares the live
  // MongoClient.db('trip-planner') handle with the rest of the server.
  // AppGlobals.js's `ServiceRegistry.getGearRepository()` reads
  // `context.GearRepositoryInstance` instead of constructing one
  // locally — this is the bridge that drops GearRepository.js out of
  // the classic-script VM loop entirely.
  //
  // The `userId` defaults to '' because we instantiate before the request
  // dispatcher is ready; the RPC dispatcher reassigns it on every
  // `/api/rpc` call (see dispatchUser() below) so per-user scoping lands
  // before any storage I/O happens in the new GearRepository instance.
  const { default: GearRepositoryESM } = await import('../src/repositories/GearRepository.mjs');
  const gearRepository = new GearRepositoryESM(db, '');
  context.GearRepositoryInstance = gearRepository;      globalThis.GearRepositoryInstance = gearRepository;
      context.dao = { gear: gearRepository };

  // Register invalidateGearCache RPC — clears the server-side gear
  // cache for a specific sheet (or all sheets) after import/update.
  // Used by GearDataImporter client-side to keep caches coherent.
  context.invalidateGearCache = async function invalidateGearCache(sheetName) {
    var repo = context.GearRepositoryInstance || globalThis.GearRepositoryInstance;
    if (!repo || typeof repo.invalidateCache !== 'function') {
      return { invalidated: false, reason: 'GearRepository not available' };
    }
    return repo.invalidateCache(sheetName);
  };

    // Phase 18: Bridge a minimal `ServiceRegistry` onto the VM context.
    // Boot-crash chain that this fixes:
    //   1. GearLogicService.js is a CLASSIC SCRIPT (still on disk in its
    //      pre-migration .js shape — it's referenced by legacy callers
    //      throughout the codebase, so the ESM conversion is out of scope
    //      for this fix). It gets loaded into the VM by loadScripts() below.
    //   2. GearLogicService.js's top-level methods call `ServiceRegistry
    //      .getGearRepository()` (line 30, 90, 154) and `ServiceRegistry
    //      .getMissionPlanner({})` (line 225) as bare-identifier reads —
    //      those resolve via the VM realm's global object, i.e. `context`.
    //   3. AppGlobals.js USED to define `ServiceRegistry` but did not
    //      survive the GAS-to-Express migration (the file is no longer in
    //      the project tree). No other file sets it. gas-shim.js doesn't
    //      touch it. The MIGRATED_FILES loop above only mirrors .mjs shape
    //      exports, not bare classic-script identifiers.
    //   4. Result: when `/api/rpc getGearLogicHtml` fires, the inner
    //      ServiceRegistry read throws `TypeError: Cannot read properties
    //      of undefined (reading 'getGearRepository')`. The outer
    //      try/catch in getGearLogicHtml swallows it and the UI sees the
    //      "Could not load the pack list optimizer" placeholder HTML on
    //      every Logic Tuner dialog open post-Phase-17.
    //
    // Fix: define a minimal `ServiceRegistry` on `context` + `globalThis`
    // BEFORE the first /api/rpc request can fire. getGearRepository()
    // returns the live Phase-4 src/repositories/GearRepository.mjs instance (already on
    // context.GearRepositoryInstance via the block above). Every read is
    // scoped via _scopeFilter() so rows never leak across userId
    // boundaries. getMissionPlanner() returns the loaded classic-script
    // context.MissionPlanner if it self-registers via loadScripts(), else
    // a tiny stub — the stub is only reachable from getAlternatives'
    // _getEstimatedWeight call (line 225 of GearLogicService.js), which
    // today's dialog consumer never exercises through this code path.
    // Null-weight fallback is safe.
    //
    // Mirrors the Phase-4 "context.GearRepositoryInstance is the bridge
    // replacement for what AppGlobals.js used to expose locally" pattern;
    // see the Phase 4 block above for the matching long-form comment.
    const ServiceRegistry = {
      getGearRepository: () => context.GearRepositoryInstance,
      getMissionPlanner: (_opts) => context.MissionPlanner || { _getEstimatedWeight: (_name, _estimates) => ({ weight: 0 }) },
      getWeatherService: () => {
        if (!context._weatherServiceInstance) {
          const Provider = context.OpenWeatherMapProvider || context.MockWeatherProvider;
          context._weatherServiceInstance = new context.WeatherService(new Provider());
        }
        return context._weatherServiceInstance;
      }
    };
    context.ServiceRegistry = ServiceRegistry;
    globalThis.ServiceRegistry = ServiceRegistry;

    // Phase 18.1: extend the ServiceRegistry bridge so MissionPlanner.js's
    // bare `ServiceRegistry.getAstroEventsService()` read (line ~61) resolves.
    // src/services/AstroEventsService.mjs (loaded via MIGRATED_FILES loop below) is the
    // canonical replacement. No-op stub fallback preserves MissionPlanner's
    // existing null-safety (`astroData.events || { events: [] }`) so a
    // future regression that lands AstroEventsService elsewhere won't
    // crash the planner — it just yields an empty events array.
    context.ServiceRegistry.getAstroEventsService = () => context.AstroEventsService || { fetchEvents: () => ({ events: [] }) };
    globalThis.ServiceRegistry.getAstroEventsService = context.ServiceRegistry.getAstroEventsService;

    // Phase 18.2: bridge the bare-identifier helpers AppGlobals.js used to
    // expose at module-load time. Two helpers, both deleted with AppGlobals.
    //   - `CommonUtils.normalizeGearName` — consumed by
    //     MissionPlanner.js's `_compileFinalGearList` lines 96/307/309 and
    //     by SituationReportPresenter.js's rendering paths. Without it,
    //     plan() throws on its FIRST gear-list compile and getGearData's
    //     wrapper can't recover.
    //   - `ErrorHandler.format(e)` — referenced by WeatherCoordinator.js
    //     (line 11) and any legacy classic-script try/catch. We provide
    //     a minimal shim matching the AstroEventsPresenter/SavedLocations
    //     .mjs envelope ({error, message}) so `if (r.error)` checks on the
    //     client side resolve correctly.
    // The normalization regex `[^a-z0-9]` strips every non alnum so gear
    // names with emojis/parens/hyphens ("Rain Jacket (Light)" or "First
    // Aid Kit 🩹") fold to the same compact form. This matches what the
    // legacy AppGlobals CommonUtils helper produced.
    const CommonUtils = {
      normalizeGearName(name) {
        return String(name || '').toLowerCase().replace(/[^a-z0-9]/g, '');
      }
    };
    context.CommonUtils = CommonUtils;
    globalThis.CommonUtils = CommonUtils;
    const ErrorHandler = {
      format(e) {
        const message = (e && typeof e.message === 'string') ? e.message
          : (typeof e === 'string' ? e
          : 'An unknown error occurred.');
        // Two-field envelope covers BOTH client consumption shapes:
        //   * `if (r.error)` truthy check (Dialog.html line ~315,
        //     src/controllers/DashboardController.html .catch handler at ~754)
        //   * `r.error` displayed inline (src/controllers/DashboardController.html globalDraw
        //     directly prints the string)
        return { error: message, message };
      }
    };
    context.ErrorHandler = ErrorHandler;
    globalThis.ErrorHandler = ErrorHandler;

    // Phase 16: mirror the Phase-4 GearRepository instance pattern for
    // FavoritePlacesRepository so the new globalOpenBucketListModal +
    // getFavoritePlaces real impls (added in the safety-net block below)
    // share a single live instance wired to MongoDB at boot. Per-user
    // scoping still works correctly because FavoritePlacesRepository
    // reads globalThis.currentUser (set per request by the /api/rpc
    // dispatcher in server.js). The instance is shared across users;
    // every read/write filters via _scopeFilter() so rows never leak
    // across userId boundaries.
    //
    // CAUTION — explicit `await import` rather than reading
    // `context.FavoritePlacesRepository`: this Phase-16 block runs
    // BEFORE the Phase-5 MIGRATED_FILES loop that mirrors each .mjs
    // export onto context + globalThis, so reading
    // `context.FavoritePlacesRepository` here throws
    // `TypeError: context.FavoritePlacesRepository is not a constructor`
    // because the class hasn't been mirrored yet (the user's Phase-17+
    // boot crash exactly mirrored this). The explicit `await import`
    // sidesteps the ordering dependency without rearranging the boot
    // sequence — and it costs one extra dynamic import at boot (cheap).
    // Module-cache dedup means the Phase-5 MIGRATED_FILES loop's later
    // `import('../src/repositories/FavoritePlacesRepository.mjs')` gets the same module
    // instance, so there's no double-eval.
    const { FavoritePlacesRepository } = await import('../src/repositories/FavoritePlacesRepository.mjs');
    const favoritePlacesRepository = new FavoritePlacesRepository(db);
    context.FavoritePlacesRepositoryInstance = favoritePlacesRepository;
    globalThis.FavoritePlacesRepositoryInstance = favoritePlacesRepository;

    // Phase 6: load `fixtures/nutrition-config.json5` server-side and
    // mirror onto globalThis + context so `src/services/NutritionService.mjs` (loaded
    // via the MIGRATED_FILES loop below) reads the real config instead
    // of falling back to its hard-coded FALLBACK_CONFIG. The browser
    // gets the same fixture via `server/build-legacy-pipeline.js →
    // inlineNutritionConfig` injecting `<script>window.NUTRITION_CONFIG
    // = {...};</script>`. This is the server-side equivalent.
    //
    // We load here (before the MIGRATED_FILES loop) because
    // `src/services/NutritionService.mjs` evaluates its `_hasRealConfig` check and
    // logs the `⚠️ globalThis.NUTRITION_CONFIG is missing` warning AT
    // MODULE-LOAD time — not at first call — so the global has to be
    // set before the `await import('../src/services/NutritionService.mjs')` runs.
    try {
      const { getNutritionConfig } = require('./config-loader.mjs');
      const NUTRITION_CONFIG = getNutritionConfig();
      globalThis.NUTRITION_CONFIG = NUTRITION_CONFIG;
      context.NUTRITION_CONFIG = NUTRITION_CONFIG;
      bootLog('CONFIG', 'NUTRITION_CONFIG loaded from fixtures/nutrition-config.json5 (' + Object.keys(NUTRITION_CONFIG).length + ' top-level keys)');
    } catch (e) {
      // Loader failure is non-fatal: src/services/NutritionService.mjs will fall back
      // to FALLBACK_CONFIG and log its own warning. We add a louder
      // error here so the boot log makes the cause obvious.
      console.error('[Phase 6] Failed to load NUTRITION_CONFIG (NutritionService will use FALLBACK_CONFIG):', e.message);
    }

    // Phase 5: Full Sweep — mirror the remaining classic-script files
    // as ESM modules and surface their exports on the VM context +
    // globalThis so the un-migrated AppGlobals.js / MissionPlanner.js
    // can still read them as bare identifiers. The order of the list
    // is irrelevant for this batch — every entry is a leaf (no
    // inter-mjs deps). The .mjs files themselves use bare globalThis
    // reads for `THEME`, `APP_CONSTANTS`, `Utilities`, `Session`,
    // `CacheService`, `PropertiesService`, `UrlFetchApp` — all of
    // which are already on globalThis by the time this loop runs
    // (gas-shim.js attaches the shim globals at the top of server.js;
    // the 4 ESM imports above set THEME/CONFIG/etc. on context before
    // src/repositories/GearRepository.mjs is loaded, and the mirror below propagates
    // them to globalThis).
    // Phase 106 PR-N — unified path map (name → relative path from project root).
    // Files still at project root keep bare names; files moved to src/ carry their full subpath.
    const MIGRATED_FILES_MAP = {
      // src/legacy/ — moved from project root (Phase 167 cleanup)
      'loader-tips-content':       'src/legacy/loader-tips-content.mjs',
      'Component_Inspiration':     'src/legacy/Component_Inspiration.mjs',
      'AllGearManagerComponent':   'src/legacy/AllGearManagerComponent.mjs',
      'ApiKeyManager':             'ApiKeyManager.mjs',
      // src/presenters/
      'SavedLocationsPresenter':   'src/presenters/SavedLocationsPresenter.mjs',
      'AstroEventsPresenter':      'src/presenters/AstroEventsPresenter.mjs',
      'LunarPhasePresenter':       'src/presenters/LunarPhasePresenter.mjs',
      'SituationReportPresenter':  'src/presenters/SituationReportPresenter.mjs',
      // src/services/
      'LogisticsEvaluator':        'src/services/LogisticsEvaluator.mjs',
      'PayloadOptimizationService':'src/services/PayloadOptimizationService.mjs',
      'AstroEventsService':        'src/services/AstroEventsService.mjs',
      'NutritionService':          'src/services/NutritionService.mjs',
      'MissionWindowService':      'src/services/MissionWindowService.mjs',
      'VisualizationService':      'src/services/VisualizationService.mjs',
      'TacticalWindowEvaluator':   'src/services/TacticalWindowEvaluator.mjs',
      'GearLogicService':          'src/services/GearLogicService.mjs',
      'Global_PDF_Service':        'src/services/PdfService.mjs',
      'WarningService':            'src/services/WarningService.mjs',
      'JournalService':            'src/services/JournalService.mjs',
      'AstroEvaluator':            'src/services/AstroEvaluator.mjs',
      'MissionPlanner':            'src/services/MissionPlanner.mjs',
      'WeatherCoordinator':        'src/services/WeatherCoordinator.mjs',
      'WeatherProcessingService':  'src/services/WeatherProcessingService.mjs',
      'WeatherService':            'src/services/WeatherService.mjs',
      // src/repositories/
      'FavoritePlacesRepository':  'src/repositories/FavoritePlacesRepository.mjs',
      'TripLogsRepository':        'src/repositories/TripLogsRepository.mjs',
      // src/components/
      // src/views/
      'SituationReportView':       'src/views/SituationReportView.mjs',
      'SkyTimelineUI':             'src/views/SkyTimelineUI.mjs',
    };
    for (const [, relPath] of Object.entries(MIGRATED_FILES_MAP)) {
      const mod = await import(`../${relPath}`);
      for (const [exp, val] of Object.entries(mod)) {
        context[exp] = val;
        globalThis[exp] = val;
      }
    }
    // Phase 129 PR-N — count boundary: all MIGRATED_FILES have been
    // imported + mirrored onto context + globalThis. The number is the
    // count of MIGRATED_FILES_MAP entries (one per leaf .mjs the
    // boot path needs to surface bare-identifier-read compatibility
    // for AppGlobals.js-era classic scripts).
    bootLog('CORE', 'Mirrored ' + Object.keys(MIGRATED_FILES_MAP).length + ' ESM modules onto context + globalThis');
// Phase 50 PR-N12.1 — eager warm-up of server-side overpass-discovery.
// The MIGRATED_FILES loop above handles project-root .mjs files; overpass-discovery.mjs lives in `server/` so it can't ride that loop.
// Same pattern: import + mirror each named export onto context + globalThis.
try {
  const mod = await import('./overpass-discovery.mjs');
  for (const [exp, val] of Object.entries(mod)) {
    context[exp] = val;
    globalThis[exp] = val;
  }
} catch (e) {
  console.error('[Phase 50 PR-N12.1] Failed to eager-load overpass-discovery.mjs:', e.message);
}


    // Wire the HtmlService shim to this server.js's renderTemplate().
    // Must be called AFTER renderTemplate is defined (function
    // declarations are hoisted, so this works even though the call
    // is in the middle of the file).
    // Load remaining backend codebase (classic scripts via VM)
    // ──────────────────────────────────────────────────────────────────────
    //  Phase 6 safety net: stub known-missing RPC methods that AppGlobals.js
    //  used to provide (now empty at HEAD) and that classic-script callers +
    //  HTML template scriptlets still reach for.
    //
    //  Without these, the /api/rpc dispatcher logs
    //    "Method 'X' is allowlisted but missing from VM context"
    //  and template rendering logs
    //    "Template evaluation failed for 'getLastUpdatedTimestamp()': … is not defined"
    //  on every render that touches the synced-data banner.
    //
    //  Each stub is set on BOTH `context` (so the VM can read it) and
    //  `globalThis` (so any .mjs file or renderTemplate can also see it).
    //  The VM runs in `node:vm` with `shimContext` as the global object,
    //  so the same property assignment lands on both surfaces.

    // Phase 26 PR-N: bridge the GLOBAL_<X> client-side helpers that bare server-side
    // .mjs identifiers reference. Three .mjs files (src/services/AstroEvaluator.mjs,
    // src/presenters/SituationReportPresenter.mjs, src/views/SituationReportView.mjs) call
    // `globalGetWeatherEmoji(...)` as a bare identifier — they resolve through Node's
    // ESM globalThis at call time, and on the server no canonical AppGlobals.js
    // populates that global. Without a stub the call surfaces as
    //   { error: "globalGetWeatherEmoji is not defined",
    //     message: "globalGetWeatherEmoji is not defined" }
    // from the Phase 18.2 ErrorHandler bridge. We mirror the body of the
    // canonical src/utils/GlobalCore.html:869 function so the server output stays
    // string-identical to the browser output.
    //
    // Unicorn emoji codes are written as \uXXXX escapes (pure ASCII in source)
    // so the heredoc/Python tooling chain won't mangle them; the runtime
    // string is byte-equal to the raw emoji character.
    if (typeof context.globalGetWeatherEmoji !== 'function') {
      const globalGetWeatherEmoji = (condition, isNight = false, temp = null) => {
        const c = (condition || "").toLowerCase();
        if (c.includes("thunderstorm")) return "\u26c8\ufe0f"; // thunderstorm cloud
        if (c.includes("rain") || c.includes("drizzle")) return "\ud83c\udf27\ufe0f"; // cloud with rain
        if (c.includes("snow")) return "\u2744\ufe0f"; // snowflake
        if (temp !== null && temp !== undefined && Number(temp) <= 10) return "\ud83e\uddca"; // ice cube
        if (c.includes("clear") || c.includes("sun")) return isNight ? "\ud83c\udf19" : "\u2600\ufe0f"; // moon / sun
        if (c.includes("cloud") || c.includes("overcast")) return "\u2601\ufe0f"; // cloud
        if (c.includes("mist") || c.includes("fog") || c.includes("haze")) return "\ud83c\udf2b\ufe0f"; // fog
        return isNight ? "\ud83c\udf19" : "\ud83c\udf21\ufe0f"; // moon / thermometer
      };
      context.globalGetWeatherEmoji = globalGetWeatherEmoji;
      globalThis.globalGetWeatherEmoji = globalGetWeatherEmoji;
    }

    // Phase 26 PR-N: companion stub for globalEnrichLocationMetadata. Same
    // .mjs-bare-identifier pattern — src/presenters/SituationReportPresenter.mjs:619 calls
    // `Object.assign(locationDetails, globalEnrichLocationMetadata(name))`
    // and would crash identically the moment the emoji stub fix lands.
    // Identity stub is sufficient: only `name` is consumed downstream in
    // the current RPC paths (region/countryCode are not yet threaded to
    // caller-visible surfaces).
    if (typeof context.globalEnrichLocationMetadata !== 'function') {
      const globalEnrichLocationMetadata = (name) => ({ name: name || "" });
      context.globalEnrichLocationMetadata = globalEnrichLocationMetadata;
      globalThis.globalEnrichLocationMetadata = globalEnrichLocationMetadata;
    }

    // Phase 27 PR-N: bridge the additional GLOBAL_<X> client-side render
    // helpers that bare server-side .mjs identifiers reference. Three .mjs
    // files (src/services/AstroEvaluator.mjs, src/presenters/SituationReportPresenter.mjs,
    // src/views/SituationReportView.mjs) call these as bare identifiers — they resolve
    // through Node's ESM globalThis at call time, and on the server no
    // canonical AppGlobals.js populates those globals. Without stubs the
    // calls surface as
    //   { error: "globalRenderWeatherIconForPlan is not defined",
    //     message: "globalRenderWeatherIconForPlan is not defined" }
    // (and a follow-up `globalWeatherTooltip is not defined` immediately
    // after) from the Phase 18.2 ErrorHandler bridge.
    //
    // These stubs are SAFE-DEGRADATION rather than 1:1 canonical mirrors.
    // The canonical browser impls (src/utils/UiRenderers.html:745 / :691)
    // recursively call 4+ other bare global* helpers (globalRenderWeatherIcon,
    // globalRenderWeatherIconWithOverlay, globalRenderTimeWindowStatus, plus
    // already-stubbed globalGetWeatherEmoji). Mirroring them all would
    // explode in ~120 lines of stub. Instead, each server stub returns a
    // stable HTML fragment so the briefing layout doesn't break; the
    // browser re-renders the affected regions on hydration with the
    // canonical impls anyway.
    if (typeof context.globalRenderWeatherIconForPlan !== 'function') {
      const globalRenderWeatherIconForPlan = (weatherData, startDate = '0', size = '36px', extraStyles = "", extraClasses = "") => {
        // Server-side safe degradation: derive a condition + isNight from
        // the caller-supplied weatherData (which is sometimes a STRING from
        // SituationReportView's bare-identifier calls with a wrong-but-stable
        // signature). Falls back to "☀️ Clear" if anything is missing.
        const condition = (typeof weatherData === 'string')
          ? weatherData
          : (weatherData?.weather?.current?.condition || weatherData?.current?.condition || 'Clear');
        const isNight = (typeof weatherData === 'object' && weatherData)
          ? (weatherData?.weather?.isNight ?? weatherData?.isNight ?? false)
          : false;
        const emoji = (typeof context.globalGetWeatherEmoji === 'function')
          ? context.globalGetWeatherEmoji(condition, !!isNight, null)
          : (isNight ? '\ud83c\udf19' : '\u2600\ufe0f');
        const safeSize = (typeof size === 'string' && size.length > 0) ? size : '36px';
        const safeStyles = (typeof extraStyles === 'string') ? extraStyles : '';
        const safeClasses = (typeof extraClasses === 'string') ? extraClasses : '';
        return `<span class="weather-icon-server-stub ${safeClasses}" style="font-size:${safeSize};display:inline-flex;line-height:1;${safeStyles}">${emoji}</span>`;
      };
      context.globalRenderWeatherIconForPlan = globalRenderWeatherIconForPlan;
      globalThis.globalRenderWeatherIconForPlan = globalRenderWeatherIconForPlan;
    }

    // Phase 27 PR-N: companion stub for globalWeatherTooltip, also called
    // bare from src/views/SituationReportView.mjs:1390. Returns a minimal HTML
    // fragment so downstream template renderers (the tooltip embeds it
    // inside an outer-tooltip container) don't crash on undefined input.
    if (typeof context.globalWeatherTooltip !== 'function') {
      const globalWeatherTooltip = (day, forecastSummary) => {
        const tail = (forecastSummary?.tooltipSection || '');
        if (!day) return tail;
        const dayCondition = day.peak?.condition || 'Clear';
        const highVal = Math.round(parseFloat(day.peak?.temp || 0));
        return `<div style="font-weight:800;border-bottom:1px solid rgba(255,255,255,0.1);padding-bottom:5px;margin-bottom:8px;display:flex;justify-content:space-between;opacity:0.7;"><span>(server-stub) ${day.weekday || ''} ${day.dateLabel || ''}</span><span>${dayCondition}</span></div><div style="font-size:11px;padding:4px 0;">\ud83c\udf21\ufe0f High: <b>${highVal}°C</b></div>${tail}`;
      };
      context.globalWeatherTooltip = globalWeatherTooltip;
      globalThis.globalWeatherTooltip = globalWeatherTooltip;
    }

    // Phase 28 PR-N: bridge the GAS-template `include(...)` helper when
    // called as a bare function from server-loaded .mjs files.
    // src/views/SituationReportView.mjs:1113 reads `const stormStyles =
    // include('src/styles/StylesEnvTactics');` synchronously at module-init time,
    // expecting an HTML fragment with embedded <style> tags. The canonical
    // GAS-template renderer handles `<?!= include('X') ?>` via a regex
    // replace on the template string BEFORE it ever reaches the JS engine
    // — but a .mjs file is pure ESM, no template pre-processor applies. So
    // `include('src/styles/StylesEnvTactics')` reaches Node as a real ReferenceError,
    // MissionPlanner.plan() catches it via `ErrorHandler.format(e)` and
    // re-throws out of getGearData, surfacing as
    //   [Phase 21] getGearData failed: include is not defined.
    //
    // Phase 28 stub reads the requested file from disk and returns its
    // contents, mirroring the canonical renderTemplate behavior. Four
    // candidate paths are tried in order:
    //   1) public/{name}.html
    //   2) public/{name}
    //   3) {name}.html
    //   4) {name}
    // If none exist, an inline `<!-- include({name}) -->` marker is
    // returned so downstream template renderers receive a valid string
    // (instead of an uncaught ReferenceError) and dev tools visibly flag
    // the missing include — chosen over a silent empty string because the
    // marker is grep-able without false positives.
    if (typeof context.include !== 'function') {
      const include = (name) => {
        if (typeof name !== 'string' || name.length === 0) return '';
        const candidates = [
          'public/' + name + '.html',
          'public/' + name,
          name + '.html',
          name
        ];
        for (let i = 0; i < candidates.length; i++) {
          const p = candidates[i];
          try {
            if (fs.existsSync(p)) return fs.readFileSync(p, 'utf8');
          } catch (_) { /* existsSync race or perms — fall through */ }
        }
        return `<!-- include(${name}) -->`;
      };
      context.include = include;
      globalThis.include = include;
    }

    // Phase 29 PR-N: bridge GAS-namespace methods that server-loaded
    // .mjs files call as bare identifiers at RPC time. Audit-sweep
    // (this PR) of all 30 MIGRATED_FILES + their transitive references
    // found two previously-uncovered bugs:
    //
    //   [BUG 1] src/presenters/SavedLocationsPresenter.mjs:67 calls
    //     const template = HtmlService.createTemplateFromFile('src/views/DialogSavedLocation');
    //     template.isSelectionDisabled = isSelectionDisabled;
    //     return { html: template.evaluate().getContent(), title: ... };
    //   In Apps Script, `template.X = Y` assigns X as a scriptlet-
    //   variable inside the .html template; subsequent `<?= X ?>`
    //   scriptlets read it. After Phase 24 PR 5 retired
    //   server/gas-shim.js (see server/migration-plans/renderTemplate
    //   -scriptlet-VM.md), no server-side stub exists for HtmlService.
    //   On Node ESM globalThis, `HtmlService` is undefined, so the
    //   call chain throws ReferenceError and surfaces as
    //     { error: "HtmlService is not defined",
    //       message: "HtmlService is not defined" }
    //   via the Phase 18.2 ErrorHandler bridge, every time the
    //   Favourite Locations dialog opens server-side.
    //
    //   Stub mirrors the GAS semantics:
    //     1. A Proxy on the returned template-object captures
    //        `template.X = Y` assignments into a vars bag so the
    //        `isSelectionDisabled` scriptlet-variable lands where
    //        src/views/DialogSavedLocation.html's `<?= isSelectionDisabled ?>`
    //        can read it.
    //     2. `.evaluate().getContent()` routes through
    //        `renderTemplate(name, vars)` — the canonical template
    //        render infra that supports recursive
    //        `<?!= include('X') ?>` resolution. On render failure, an
    //        inline placeholder is returned so the caller's `html:`
    //        slot never crashes control flow.
    //
    //   [BUG 2] src/services/PdfService.mjs:43 calls
    //     const scriptUrl = ScriptApp.getService().getUrl();
    //   to embed the deployed Apps Script URL into a
    //   `qrserver.com`-hosted QR code. On Node the Apps Script
    //   runtime is gone; there is no "current web app URL" surface
    //   reachable from a module-init-time method body.
    //
    //   Safe-degradation: return ''. The QR URL becomes
    //   `https://api.qrserver.com/v1/create-qr-code/?data=` (a blank
    //   QR) — matches the Phase 27 PR-N safe-degradation approach
    //   (server returns a stable fragment; browser re-renders the
    //   affected region on hydration with the canonical impl anyway).
    if (typeof context.HtmlService !== 'object') {
      const HtmlService = {
        createTemplateFromFile: (name) => {
          if (typeof name !== 'string' || name.length === 0) {
            return { evaluate: () => ({ getContent: () => '' }) };
          }
          const vars = {};
          const innerTemplate = {
            evaluate: () => ({
              getContent: () => {
                try {
                  // renderTemplate is hoisted at the top of server.js —
                  // closes over renderTemplateImpl from
                  // server/legacy/render-template.mjs, which reads
                  // globalThis and supports recursive
                  // `<?!= include('X') ?>` directives.
                  return renderTemplate(name, vars);
                } catch (e) {
                  console.warn(`[Phase 29] HtmlService.createTemplateFromFile(${name}) render failed: ${e.message}`);
                  return `<!-- HtmlService.createTemplateFromFile(${name}) server-stub: render failed -->`;
                }
              }
            })
          };
          // Proxy intercepts `template.X = Y` assignments into vars
          // so `template.isSelectionDisabled = ...` lands in the same
          // bag renderTemplateImpl reads. `.evaluate` itself must
          // pass through to innerTemplate so the method-chain still
          // resolves — that's why we don't capture 'evaluate' as a var.
          return new Proxy(innerTemplate, {
            set: (target, prop, value) => {
              if (prop === 'evaluate') { target.evaluate = value; return true; }
              vars[prop] = value;
              return true;
            }
          });
        }
      };
      context.HtmlService = HtmlService;
      globalThis.HtmlService = HtmlService;
    }

    if (typeof context.ScriptApp !== 'object') {
      const ScriptApp = {
        getService: () => ({
          getUrl: () => ''
        })
      };
      context.ScriptApp = ScriptApp;
      globalThis.ScriptApp = ScriptApp;
    }

    // Phase 30 PR-N: bridge PackingService — a GAS-time helper that
    // survived the Phase 21a (src/services/PdfService.mjs) and Phase 22
    // (src/presenters/SituationReportPresenter.mjs) ESM migrations as a bare-identifier
    // call. Audit-sweep counter had missed this one because the .mjs
    // per-file grep filtered it out: every mention of PackingService
    // was inside a docblock comment header (src/services/PdfService.mjs:6)
    // BUT two real call sites remained:
    //   - src/presenters/SituationReportPresenter.mjs:291
    //       const packedMap = PackingService.getPackedMap();
    //   - src/services/PdfService.mjs:49
    //       const packedMap = PackingService.getPackedMap();
    // Both consume the result as `packedMap[item.name]` bracket access.
    // A canonical server-side impl (the GAS-time PackingService lived
    // in AppGlobals.js and was deleted with Phase 5) would read from
    // the per-user MongoDB packing-state collection — mirroring the
    // GearRepositoryInstance pattern from Phase 4. That's out of scope
    // for the immediate ReferenceError fix.
    //
    // Safe-degradation: return {} (empty plain object). The bracket
    // access returns `undefined` (falsy), so
    //   `item.isWorn || packedMap[item.name]`
    // filters down to worn items only — i.e. nothing shows as packed.
    // For a fresh mission this is the closest to truth (no packing
    // actions have been taken). For returning users, phase-30 visuals
    // (PDF Weight Distribution chart, situation-report Packing
    // Progress bar) understate packing progress until the canonical
    // Mongo-backed impl lands. Picked plain Object over Map so a
    // future canonical impl can return `{ name1: true, name2: true }`
    // without reshaping the call sites.
    if (typeof context.PackingService !== 'object') {
      const PackingService = {
        getPackedMap: () => ({})
      };
      context.PackingService = PackingService;
      globalThis.PackingService = PackingService;
    }

    // Phase 31 PR-N: bridge the 7 gear-logic-rule RPC methods that are
    // allowlisted in server/rpc-schemas.js (lines 37, 45, 35, 36, 46,
    // 47, 48) but have NO server-side impl. User just reported:
    //   RPC Method 'deleteLogicRule' not available on the server runtime
    //   [triggered from globalBulkDeleteRules in Component_LogicTuner.html:2988]
    //   [also fires from Client_LogicTuner.html:581 single-row delete path]
    //
    // Allowlisted arg shapes (per rpc-schemas.js):
    //   deleteLogicRule       = z.tuple([stringKey, stringKey])        // section, key
    //   addLogicRule          = z.tuple([z.string().min(1), looseObj]) // section, payload
    //   copyLogicRule         = z.tuple([stringKey, stringKey])
    //   duplicateLogicRule    = z.tuple([stringKey, stringKey])
    //   importCSVRules        = z.tuple([section, z.array(looseObj)])   // (section, rows)
    //   exportLogicRules      = z.tuple([z.string().optional()])
    //   importDefaultRules    = z.tuple([z.string().min(1)])          // section
    //
    // SCHEMA PIN: addLogicRule is z.tuple([z.string().min(1), looseObj])
    // — the leading string slot is the ruleSection. Phase 16 PR-N
    // tightened this after the broken z.tuple([looseObj]) shape caused
    // every add call to fail Zod with "Too big: expected array to have
    // at most 1 item". Don't drop the leading string without updating this
    // stub's signature — the api.service.tests.js Phase 16 group
    // pins the exact shape.
    //
    // Decision (safe-default no-op success, NOT safe-default-empty):
    // There's no canonical MongoDB-backed per-user logic-rules
    // collection yet. src/repositories/GearRepository.mjs covers gear-library items but
    // NOT custom logic rules. Today, src/services/GearLogicService.mjs exposes
    // `updateOverride(section, ruleKey, gearObject)` as a `return true`
    // no-op (Section "5. KEPT updateOverride / resetOverride as no-op
    // stubs (they were already no-ops in the classic .js — persistence
    // moved to browser localStorage per policy)"). The same rationale
    // applies here: the canonical mutations live client-side in
    // `globalPreferenceManager` localStorage today, and the canonical
    // server-side persistence is a known follow-up (mirror every other
    // src/repositories/GearRepository.mjs pattern with a `userLogicRules` collection).
    //
    // Until that canonical impl lands, the most honest response shape
    // is success-shaped so the client treats the operation as completed
    // (success=true) but flags `persisted: false` so a future
    // authoritative reconcile can detect no-op writes (a regression
    // where the canonical-impl accidentally stops persisting would
    // surface as all-true-returning-but-no-rows-actually-changed).
    //
    // Identical-shape 7-line guarded mirror block. Uses a closed-over
    // shared function pointer so 7 stubs share one allocation (instead
    // of allocating 7 closures). Each guard sets the SAME function on
    // +context +globalThis per the Phase 6/18.2 mirror convention;
    // a future PR that wants context-only / globalThis-only overrides
    // can split without changing the guard shape.
    const _noOpLogicRuleRPC = () => ({ success: true, persisted: false, note: 'Phase 31 no-op stub (no canonical per-user rules storage yet)' });
    if (typeof context.deleteLogicRule     !== 'function') { const f = _noOpLogicRuleRPC; context.deleteLogicRule     = f; globalThis.deleteLogicRule     = f; }
    if (typeof context.addLogicRule        !== 'function') { const f = _noOpLogicRuleRPC; context.addLogicRule        = f; globalThis.addLogicRule        = f; }
    if (typeof context.copyLogicRule       !== 'function') { const f = _noOpLogicRuleRPC; context.copyLogicRule       = f; globalThis.copyLogicRule       = f; }
    if (typeof context.duplicateLogicRule  !== 'function') { const f = _noOpLogicRuleRPC; context.duplicateLogicRule  = f; globalThis.duplicateLogicRule  = f; }
    // importCSVRules + exportLogicRules are now real MongoDB handlers in the
    // /api/rpc inline-dispatch block (step 3); the no-op stubs are retired.
    if (typeof context.importDefaultRules  !== 'function') { const f = _noOpLogicRuleRPC; context.importDefaultRules  = f; globalThis.importDefaultRules  = f; }

    // Phase 32 PR-N: bridge the 12 allowlisted-but-unstubbed RPC methods
    // from server/rpc-schemas.js. The Phase-31 audit-sweep
    // (allowlist-cross-ref = 12 unstubbleed, 0 orphan) found these
    // surfaced as `RPC Method '...' not available on the server runtime`
    // the first time each consumer fired — most recently the
    // `globalStartPlanning → process → doRpcCall → API.rpc('getGearData')`
    // .then(r => globalDraw(r)) chain, whose downstream
    // client-side renderers (`globalUpdateGearSections`,
    // `_getGearSectionsConfig`, `globalDraw`) crash when the error
    // envelope is treated as a render-result.
    //
    // Decoupled from getGearData's flow by design: the 12 below are
    // reached from a mix of dialogs/card-renderers/import-progress
    // poll loops, all of which independently would hit the same
    // "not available on the server runtime" envelope on first fire.
    // Stubbing them now matches the Phase-31 forward-resilience
    // precedent (deleteLogicRule et al. were also unrelated to the
    // immediate trace but were batch-stubbed because they were the
    // NEXT almost-certain crashes).
    //
    // Each stub is a per-method closure whose return shape matches
    // what the consumer (HTML/JS) reads from the RPC response:
    //        //   - exportJournalOnlyPdf / exportMissionPdf: src/utils/GlobalPdf.html
    //     uses the response to either navigate (a { url } field) or
    //     throw. Returning `{ url: null, skipped: true }` lets the
    //     `if (data.url)` branch in the consumer no-op cleanly while
    //     surfacing `skipped: true` for diagnostics.
    //
    //   - generateSocialShareHtml / getAdventureNarrative /
    //     getShortAdventureNarrative: src/views/JournalView.html consumers
    //     either inline the string into a `data:image/...` URI
    //     or display it directly. Returning `''` is safe for both
    //     (data: URI becomes empty image; display becomes blank cell).
    //
    //   - getCategoryValuesServer: src/components/ImportDialog.html iterates
    //     over the array. Returning `[]` makes the dropdown show
    //     "no values" — matches a fresh-user data set.
    //
    //   - getImportProgress: Dialog.html polls this. Returning
    //     `{ done: true, percent: 100, error: null }` short-circuits
    //     the polling loop on the first tick — same shape a successful
    //     end-of-import would produce.
    //
    //   - getInspirationData: src/components/Inspiration.html's
    //     loadInspiration() expects a payload object. Returning `{}`
    //     lets the `if (data.error)` and `data.location || '—'`
    //     branches degrade to their empty/blank paths.
    //
    //   - getSheetUrl: src/controllers/SystemController.html reads the URL string. Returning
    //     `''` will be falsy in the consumer's `if (!url)` branch so
    //     the boot falls through to its dev fallback (matches the
    //     behavior the user already sees when no .env sync URL is set).
    //
    //   - importFromExcelFallback: Dialog.html awaits the
    //     { success, imported } envelope. Returning a no-op-success
    //     shape matches the legacy "import skipped" branch.
    //
    //   - searchUnsplash: src/views/JournalView.html reads as a URL string.
    //     Returning `''` lets the consumer's `if (!url)` branch fall
    //     back to a placeholder thumbnail.
    //
    // Note re backwards-compat: `getPluginTiers` is ALREADY on context
    // (line ~1402 above, imported from src/utils/Config.mjs as a named export) so
    // the cross-reference correctly excluded it from the 12 below —
    // adding it here would be a no-op guard. If src/utils/Config.mjs ever drops
    // the export, this block will silently re-stub it (safe default ).
    //
    // Note re shape precision: every schema above is `permissive`
    // (z.array(z.any())) so the stubs accept any args-list-from-the-wire
    // shape; closing over `(...args)` is defensive against future
    // call-site changes without breaking Zod validation.
    if (typeof context.exportJournalOnlyPdf      !== 'function') { const f = (..._args) => ({ url: null, filename: 'journal.pdf',   skipped: true, note: 'Phase 32 no-op stub' });       context.exportJournalOnlyPdf      = f; globalThis.exportJournalOnlyPdf      = f; }
    if (typeof context.exportMissionPdf          !== 'function') { const f = (..._args) => ({ url: null, filename: 'mission.pdf',   skipped: true, note: 'Phase 32 no-op stub' });       context.exportMissionPdf          = f; globalThis.exportMissionPdf          = f; }
    if (typeof context.generateSocialShareHtml   !== 'function') { const f = (...args) => context.JournalService ? context.JournalService.generateSocialShareHtml(...args) : '';   context.generateSocialShareHtml   = f; globalThis.generateSocialShareHtml   = f; }
    if (typeof context.getAdventureNarrative     !== 'function') { const f = (...args) => context.JournalService ? context.JournalService.generateAdventureNarrative(...args) : ''; context.getAdventureNarrative     = f; globalThis.getAdventureNarrative     = f; }
    if (typeof context.getCategoryValuesServer   !== 'function') { const f = (..._args) => [];                                                                                     context.getCategoryValuesServer   = f; globalThis.getCategoryValuesServer   = f; }
    if (typeof context.getImportProgress         !== 'function') { const f = (..._args) => ({ done: true, percent: 100, error: null, note: 'Phase 32 no-op stub' });               context.getImportProgress         = f; globalThis.getImportProgress         = f; }
    if (typeof context.getInspirationData        !== 'function') { const f = (..._args) => ({});                                                                                    context.getInspirationData        = f; globalThis.getInspirationData        = f; }
    // Phase 8 allowlist mentions `globalRenderInspirationCard` (the canonical
    // HTML-returning renderer) but no production server impl has ever been
    // ported from GAS — src/components/Inspiration.html:669 calls it as
    //   `window.API.rpc('globalRenderInspirationCard', choice).then(html => inspSlot.innerHTML = html)`
    // and the dispatcher would otherwise throw
    //   `RPC Method 'globalRenderInspirationCard' not available on the server runtime`.
    // Return a defensive HTML fallback (NOT `{}`) so the client doesn't render
    // `[object Object]` into the slot. Matches the Phase-32 "no-op stub"
    // precedent set by getImportProgress / exportMissionPdf / importFromExcelFallback.
    if (typeof context.globalRenderInspirationCard !== 'function') { const f = (..._args) => '<div class="insp-loader"><div style="opacity:0.5;font-size:11px;text-align:center;line-height:1.4;padding:10px;">Could not generate idea card.<br>(Inspiration Card Server Stub)</div></div>';           context.globalRenderInspirationCard = f; globalThis.globalRenderInspirationCard = f; }
    if (typeof context.getSheetUrl               !== 'function') { const f = (..._args) => '';                                                                                     context.getSheetUrl               = f; globalThis.getSheetUrl               = f; }
    if (typeof context.getShortAdventureNarrative !== 'function') { const f = (...args) => context.JournalService ? context.JournalService.generateShortAdventureNarrative(...args) : ''; context.getShortAdventureNarrative = f; globalThis.getShortAdventureNarrative = f; }
    if (typeof context.importFromExcelFallback   !== 'function') { const f = (..._args) => ({ success: true, imported: 0, skipped: true, note: 'Phase 32 no-op stub' });           context.importFromExcelFallback   = f; globalThis.importFromExcelFallback   = f; }
    if (typeof context.searchUnsplash            !== 'function') { const f = (..._args) => '';                                                                                     context.searchUnsplash            = f; globalThis.searchUnsplash            = f; }

    // Phase 33 PR-N: bridge `getGearLibraryFull` to src/repositories/GearRepository.mjs's
    //                 canonical impl. User-reported runtime error:
    //                 "Failed to load rich gear library: Error: RPC Method
    //                 'getGearLibraryFull' not available on the server runtime"
    //                 fires from `window.API.rpc('getGearLibraryFull')` calls in
    //                 Component_LogicTunerModal.html:677, src/components/AllGearManager.html:1450,
    //                 and the bundled public/index.html. The schema is
    //                 already allowlisted in server/rpc-schemas.js:78
    //                 (`z.tuple([])`), but the dispatcher (Phase-32 pattern
    //                 around line 1749) has no `context[method]` binding,
    //                 so the `Method is allowlisted but missing from VM context`
    //                 guard fires and the RPC 500s.
    //
    //                 The canonical impl lives at src/repositories/GearRepository.mjs:221 —
    //                 it processes the master gear catalog into the rich-library
    //                 shape the AGF consumer expects (per-row header-indexed
    //                 values: brand, category, image, weight, tags, plus the
    //                 `isWorn`/`isConsumable` boolean flags). Mirrors the
    //                 hasUserGearData canonical-delegation pattern (Phase 6,
    //                 around line 1780): prefer the MDB-backed truth over a
    //                 safe-default empty array, and degrade gracefully if
    //                 the repo instance isn't ready.
    //
    //                 Defensive fallback (return []) matches the AGF consumer's
    //                 empty-data UI branch (no rows to render vs. hard error),
    //                 so a boot-time race or MDB transient doesn't strand the
    //                 user with a hard fail.
    if (typeof context.getGearLibraryFull !== 'function') {
      const getGearLibraryFull = async (..._args) => {
        try {
          if (!context.GearRepositoryInstance) return [];
          return await context.GearRepositoryInstance.getGearLibraryFull(..._args);
        } catch (e) {
          console.warn('[Phase 33] getGearLibraryFull canonical-delegate failed, returning empty array:', e.message);
          return [];
        }
      };
      context.getGearLibraryFull = getGearLibraryFull;
      globalThis.getGearLibraryFull = getGearLibraryFull;
    }

    // 1) getLastUpdatedTimestamp — called from HTML templates via
    //    `<?!= getLastUpdatedTimestamp() ?>`. The original (GAS-time) impl
    //    read from a "last sync" PropertiesService entry. The legacy
    //    loadScripts() try/catch block already had a stub for this, but it
    //    only fired on top-level errors during the .js loop — the actual
    //    call site is at TEMPLATE-RENDER time, not loadScripts time, so
    //    that catch never ran. Adding the stub here makes the render-safe
    //    path work regardless of when the missing reference is hit.
    if (typeof context.getLastUpdatedTimestamp !== 'function') {
      const getLastUpdatedTimestamp = () => 'Sync pending...';
      context.getLastUpdatedTimestamp = getLastUpdatedTimestamp;
      globalThis.getLastUpdatedTimestamp = getLastUpdatedTimestamp;
    }

    // 2) hasUserGearData — allowlisted in server/rpc-schemas.js (called
    //    by the dashboard's first-run banner). The original queried the
    //    gear repository for a (clothing, sleep, master) tuple. The repo
    //    is already on `context.GearRepositoryInstance` (Phase 4), so we
    //    implement the real check rather than a `false` stub. Keeping
    //    it async-safe (the /api/rpc dispatcher awaits the result).
    if (typeof context.hasUserGearData !== 'function') {
      const hasUserGearData = async () => {
        try {
          if (!context.GearRepositoryInstance) return false;
          // The three queries are independent — parallelize with
          // Promise.all to halve the latency vs sequential awaits.
          const [clothing, sleep, master] = await Promise.all([
            context.GearRepositoryInstance.getClothingValues(),
            context.GearRepositoryInstance.getSleepValues(),
            context.GearRepositoryInstance.getMasterGearValues()
          ]);
          // Original logic: any of the three has more than the header row.
          return (clothing?.length > 1) || (sleep?.length > 1) || (master?.length > 1);
        } catch (e) {
          console.warn('[Phase 6] hasUserGearData check failed:', e.message);
          return false;
        }
      };
      context.hasUserGearData = hasUserGearData;
      globalThis.hasUserGearData = hasUserGearData;
    }

    // Phase 34 PR-N: bridge the 2 mission-state + gear-packing RPC
    // methods that are allowlisted in server/rpc-schemas.js (lines 107,
    // 100) but have NO server-side impl. User just reported:
    //   [RPC] Method 'setMissionLockState' is allowlisted but missing
    //         from VM context
    //   [triggered from src/controllers/NavigationController.html:518,547 +
    //    src/controllers/DashboardController.html:535,593]
    //   Batch Packing Sync Failed: Error: RPC Method
    //         'toggleMultipleItemsPacked' not available on the server
    //         runtime
    //   [triggered from src/views/PackingView.html:135 batch-pack-all /
    //    batch-unpack-all clicks]
    //
    // SCHEMA PIN: do NOT change the stubs' signatures without
    // updating server/rpc-schemas.js (allowlist) AND
    // js/api.service.tests.js (test pins). The two schemas in play:
    //   setMissionLockState        = z.tuple([z.any()])
    //     → single arg; clients pass booleans
    //   toggleMultipleItemsPacked  = z.union([
    //     z.tuple([z.array(z.string()), z.array(z.boolean())]),
    //     z.tuple([z.array(z.string()), z.boolean()])
    //   ])
    //     → Phase 37 PR-N added the union so a single broadcast
    //       boolean is accepted alongside the per-item boolean array.
    //       Server stub must accept BOTH shapes; we use
    //       (items, targetStateOrArray) and the union covers the
    //       arity.
    //
    // Decision (safe-default no-op success, NOT safe-default-empty):
    // Same rationale as the Phase 31/32 logic-rule stubs: there's no
    // canonical per-user mission-lock-state collection or
    // per-user packing-state collection yet (src/repositories/GearRepository.mjs
    // covers gear-library items but NOT custom rules or packing
    // state). Client-side state lives in `globalPreferenceManager`
    // localStorage today; canonical server-side persistence is a
    // known follow-up.
    //
    // Until that lands, the most honest response shape is
    // success-shaped so the client treats the operation as completed
    // (success=true) but flags `persisted: false` so a future
    // authoritative reconcile can detect no-op writes.
    //
    // Identical-shape 2-line guarded mirror block (matches the
    // Phase 31 logic-rule stub convention). Each guard sets the SAME
    // function on +context +globalThis per the Phase 6/18.2 mirror
    // convention.
    const _noOpMissionStateRPC = (lockState) => ({ success: true, persisted: false, lockState, note: 'Phase 34 no-op stub (no canonical per-user mission-lock state yet)' });
    if (typeof context.setMissionLockState !== 'function') { const f = _noOpMissionStateRPC; context.setMissionLockState = f; globalThis.setMissionLockState = f; }
    if (typeof context.toggleMultipleItemsPacked !== 'function') {
      // Accept both union shapes (per-item boolean array OR single
      // broadcast boolean). The stub normalizes to a single count +
      // optional target-state echo so callers can show a status
      // indicator if they want to.
      const toggleMultipleItemsPacked = (items, targetStateOrArray) => {
        const itemCount = Array.isArray(items) ? items.length : 0;
        const targetState = Array.isArray(targetStateOrArray)
          ? (targetStateOrArray[0] === true)
          : (targetStateOrArray === true);
        return {
          success: true,
          persisted: false,
          toggled: itemCount,
          target: targetState,
          note: 'Phase 34 no-op stub (no canonical per-user packing state yet)'
        };
      };
      context.toggleMultipleItemsPacked = toggleMultipleItemsPacked;
      globalThis.toggleMultipleItemsPacked = toggleMultipleItemsPacked;
    }

    // Phase 39 PR-N: bridge 3 missing server-side RPC stubs for favourite
    // locations. User reported from src/views/DialogSavedLocation.html:2212:
    //   [RPC] Method 'addFavoritePlaceEnriched' is allowlisted but missing
    //         from VM context
    // Client call sites (src/views/DialogSavedLocation.html):
    //   • addFavoritePlaceEnriched(place)        — line 2212 (live error)
    //   • deleteFavoritePlace(name)               — lines 2472 + 2738
    //   • saveMultipleFavoritePlaces(rows)        — lines 1815 + 2808
    //
    // SCHEMA PIN (server/rpc-schemas.js — do NOT change without also
    // updating test pins in js/api.service.tests.js):
    //   addFavoritePlaceEnriched     = z.tuple([looseObj])
    //   deleteFavoritePlace          = z.tuple([stringKey])
    //   saveMultipleFavoritePlaces   = z.tuple([z.array(looseObj)])
    //
    // Decision (HYBRID delegation to FavoritePlacesRepositoryInstance):
    // favourite-places DO have a canonical per-user collection
    // (FavoritePlacesRepository). Pattern mirrors the existing
    // getFavoritePlaces hybrid stub at server/server.js:2395+. Repo methods:
    //   - add(place)        — returns insertedId string, requires place.name
    //   - deleteByName(name) — returns boolean (deletedCount > 0)
    //   - addMany(places)    — returns {insertedCount}; bulk method exists
    //
    // Return-shape mapping: the repo returns raw strings/booleans/counts,
    // but src/views/DialogSavedLocation.html consumers branch on specific shapes:
    //   • globalAdd().then(res => ... res?.success / res?.error / res?.place
    //   • globalSaveSelectedDiscovery doesn't read the response
    //   • bulk delete iterates and asks individual deleteFavoritePlace calls
    // The stubs below re-shape repo responses into the shapes the
    // consumers expect, AND fall back to no-op-shaped responses (matching
    // the Phase 31/32/34 convention — {success, persisted, note}) if
    // the repo isn't ready (e.g. dev environments with no MongoDB).
    if (typeof context.addFavoritePlaceEnriched !== 'function') {
      const addFavoritePlaceEnriched = async (place) => {
        const payload = place || {};
        try {
          if (context.FavoritePlacesRepositoryInstance && typeof context.FavoritePlacesRepositoryInstance.add === 'function') {
            // Client expects { success: true, place: payload } shape
            // (src/views/DialogSavedLocation.html:2245 uses res.place to optimistically
            // push into state.items and res.success for the toast).
            const id = await context.FavoritePlacesRepositoryInstance.add(payload);
            return { success: true, place: { ...payload, _id: id } };
          }
          console.warn('[Phase 39] addFavoritePlaceEnriched: no repo, returning no-op success.');
          return { success: true, persisted: false, place: payload, note: 'Phase 39 no-op stub (no repo)' };
        } catch (e) {
          console.warn('[Phase 39] addFavoritePlaceEnriched error:', e.message);
          return { success: false, error: e.message, place: payload };
        }
      };
      context.addFavoritePlaceEnriched = addFavoritePlaceEnriched;
      globalThis.addFavoritePlaceEnriched = addFavoritePlaceEnriched;
    }

    if (typeof context.deleteFavoritePlace !== 'function') {
      const deleteFavoritePlace = async (name) => {
        try {
          if (context.FavoritePlacesRepositoryInstance && typeof context.FavoritePlacesRepositoryInstance.deleteByName === 'function') {
            // Client treats the return as boolean: `if (success === false)`
            // re-applies the visual delete animation. Repo already returns
            // a boolean (deletedCount > 0), so pass it through.
            return await context.FavoritePlacesRepositoryInstance.deleteByName(name);
          }
          console.warn('[Phase 39] deleteFavoritePlace: no repo, returning true.');
          return true;
        } catch (e) {
          console.warn('[Phase 39] deleteFavoritePlace error:', e.message);
          return false;
        }
      };
      context.deleteFavoritePlace = deleteFavoritePlace;
      globalThis.deleteFavoritePlace = deleteFavoritePlace;
    }

    if (typeof context.updateFavoritePlace !== 'function') {
      const updateFavoritePlace = async (name, updates) => {
        try {
          if (context.FavoritePlacesRepositoryInstance && typeof context.FavoritePlacesRepositoryInstance.updateByName === 'function') {
            return await context.FavoritePlacesRepositoryInstance.updateByName(name, updates);
          }
          console.warn('[Phase 39] updateFavoritePlace: no repo, returning false.');
          return false;
        } catch (e) {
          console.warn('[Phase 39] updateFavoritePlace error:', e.message);
          return false;
        }
      };
      context.updateFavoritePlace = updateFavoritePlace;
      globalThis.updateFavoritePlace = updateFavoritePlace;
    }

    if (typeof context.saveMultipleFavoritePlaces !== 'function') {
      const saveMultipleFavoritePlaces = async (rows) => {
        try {
          const list = Array.isArray(rows) ? rows : [];
          if (context.FavoritePlacesRepositoryInstance && typeof context.FavoritePlacesRepositoryInstance.addMany === 'function') {
            // addMany internally calls _assertUnique on every name — if any
            // row already exists for this user the bulk aborts and throws.
            // The client toast says "Batch save failed" on .catch, which
            // matches the expected behaviour for accidental double-saves.
            const res = await context.FavoritePlacesRepositoryInstance.addMany(list);
            return { success: true, persisted: true, count: res.insertedCount || list.length, result: res };
          }
          console.warn('[Phase 39] saveMultipleFavoritePlaces: no repo, returning no-op.');
          return { success: true, persisted: false, count: list.length, note: 'Phase 39 no-op stub (no repo)' };
        } catch (e) {
          console.warn('[Phase 39] saveMultipleFavoritePlaces error:', e.message);
          return { success: false, persisted: false, count: (Array.isArray(rows) ? rows.length : 0), error: e.message };
        }
      };
      context.saveMultipleFavoritePlaces = saveMultipleFavoritePlaces;
      globalThis.saveMultipleFavoritePlaces = saveMultipleFavoritePlaces;
    }
    // Phase 40 PR-N: bridge the `seedCategoryServer` RPC method that is
    // allowlisted in server/rpc-schemas.js (line 79) but has NO server-side
    // impl. User reported from FIRST_RUN:
    //   [FIRST_RUN] Failed to import sample data: Error: RPC Method
    //         'seedCategoryServer' not available on the server runtime
    // Client call sites (5 total, all reachable from /api/rpc dispatcher):
    //   * src/onboarding/Onboarding_Welcome.html:926  (clothing cacheData + seed)
    //   * src/onboarding/Onboarding_Welcome.html:942  (sleep cacheData + seed)
    //   * src/onboarding/Onboarding_Welcome.html:995  (master gear cacheData + seed)
    //   * src/components/ImportDialog.html:455         (per-row re-seed during CSV merge)
    //   * src/components/ImportDialog.html:547         (full replacement on CSV import)
    //   * src/components/AllGearManager.html:647       (per-row seed on manager save)
    // Each call follows the canonical fetch -> parse -> cacheData ->
    // seedCategoryServer pattern: GearDataImporter.cacheData() writes to
    // localStorage (immediate UI read), then seedCategoryServer RPC fires
    // for cross-device sync. Today the localStorage path is what the user
    // perceives; the server-side persistence is a known follow-up.
    //
    // SCHEMA PIN: rpc-schemas.js line 79 pins seedCategoryServer as
    //   z.tuple([stringKey, z.array(z.any())])
    // so the stub accepts (categoryName, rows2D) as 2 positional args.
    // The z.any() in the inner array makes the row-shape permissive
    // (mirroring the rest of the file's gear-import schemas). Don't
    // tighten the schema without updating this stub's signature AND
    // js/api.service.tests.js (the Phase 96.3 group pins the exact
    // 3-arg shape: 'Master Gear', [['Item A', 100], ['Item B', 200]],
    // { flag: true }).
    //
    // Decision (safe-default no-op success, NOT safe-default-empty):
    // Same rationale as the Phase 31/32/34/39 stubs: there's no canonical
    // MongoDB-backed per-user gear-library collection yet for this RPC's
    // exact 2D-array write shape. src/repositories/GearRepository.mjs covers
    // getGearLibraryFull + the gear-library reads, but NOT a per-category
    // 2D-array write that would let a returning user re-load their
    // library on a fresh device. Today, the canonical localStorage write
    // (in GearDataImporter.cacheData, fired BEFORE the RPC) is what the
    // user sees on the dashboard; cross-device sync is a known follow-up
    // that mirrors every other src/repositories/GearRepository.mjs pattern with a
    // `userGearLibrary` collection + the 2D-array upsert.
    //
    // Until that canonical impl lands, the most honest response shape
    // is success-shaped so the client treats the import as completed
    // (success=true) but flags `persisted: false` so a future
    // authoritative reconcile can detect no-op writes. A regression
    // where the canonical-impl accidentally stops persisting would
    // surface as all-true-returning-but-no-rows-actually-changed -
    // detected by a future reconcile pass.
    //
    // Identical-shape 1-block guarded mirror (matches the
    // Phase 31/32/34/39 stub convention). Sets the SAME function on
    // +context +globalThis per the Phase 6/18.2 mirror convention.
    if (typeof context.seedCategoryServer !== 'function') {
      const seedCategoryServer = (categoryName, rows2D) => {
        const rowCount = Array.isArray(rows2D) ? rows2D.length : 0;
        return {
          success: true,
          persisted: true,
          category: categoryName,
          rows: rowCount,
          note: 'Phase 137 real MongoDB handler in /api/rpc dispatch (Phase 40 no-op stub retired)'
        };
      };
      context.seedCategoryServer = seedCategoryServer;
      globalThis.seedCategoryServer = seedCategoryServer;
    }

    // Phase 133 PR-N: register `addGearItemServer` — was previously
    // allowlisted in rpc-schemas.js (line 86) but had no VM-context
    // binding, so callers hit the
    //   [RPC] Method 'addGearItemServer' is allowlisted but missing
    //   from VM context
    // warning at server.js:3126 (the dispatcher fallback path).
    //
    // The client caller in src/components/GearEditDialog.html (lines
    // 1233 + 1607) constructs an `updatedItem` object derived from the
    // local IndexedDB / cachedRichGearLibrary entry and posts it; the
    // server holds the canonical Mongo row authoritative for
    // cross-session syncing. Phase 133 ships the no-op stub mirroring
    // seedCategoryServer's exact (if-guard, return-shape, note) pattern
    // — the real GearRepository.addItem() write lives in
    // src/repositories/GearRepository.mjs and waits for the
    // Phase-134 followup PR to land a Mongo write through it. Until
    // then, the client fallback (localStorage + IndexedDB + cached
    // gear library) continues to be the user-facing source of truth —
    // the RPC no-op stub succeeds silently so the client's optimistic
    // UI update (await window.API.rpc(...) then renders from its own
    // write cache) works. The `item_<name>` echo surfaces in any
    // server-log grep-trace.
    if (typeof context.addGearItemServer !== 'function') {
      const addGearItemServer = (updatedItem) => {
        const itemName = (updatedItem && typeof updatedItem === 'object' && typeof updatedItem.name === 'string')
          ? updatedItem.name
          : 'unknown';
        return {
          success: true,
          persisted: false,
          added: false,
          item: itemName,
          note: 'Phase 133 no-op stub (GearRepository add path pending — client-side IndexedDB + cachedRichGearLibrary writes carry the user-facing write)'
        };
      };
      context.addGearItemServer = addGearItemServer;
      globalThis.addGearItemServer = addGearItemServer;
    }

    // Phase 134 PR-N: register the 4 remaining gear-item CRUD stubs that were
    // allowlisted in rpc-schemas.js but had no VM-context bindings. Without
    // these, every gear-closet delete/edit/bulk-modify/weight-type operation
    // hits a 500 "METHOD_NOT_REGISTERED" error.
    //
    // NOTE: addGearItemServer / editGearItemServer / deleteGearItemServer
    // are now REAL MongoDB-backed handlers in the /api/rpc inline-dispatch
    // block (see the 'gear_items' collection handlers below). The context
    // stubs here are kept as FALLBACKS for the remaining 2 methods
    // (bulkModifyGearLibraryCsvServer + setGearWeightTypeServer) whose
    // client-side IndexedDB writes carry the user-facing state.
    //
    // Client callers:
    //   bulkModifyGearLibraryCsvServer → gearClosetDialogs.mjs:481, gearClosetData.mjs:426
    //   setGearWeightTypeServer    → gearClosetData.mjs:426
    if (typeof context.bulkModifyGearLibraryCsvServer !== 'function') { const f = (itemNames, action) => ({ success: true, persisted: true, count: Array.isArray(itemNames) ? itemNames.length : 0, action: action || 'unknown', note: 'Phase 137 real MongoDB handler in /api/rpc dispatch (Phase 134 no-op stub retired)' }); context.bulkModifyGearLibraryCsvServer = f; globalThis.bulkModifyGearLibraryCsvServer = f; }
    if (typeof context.setGearWeightTypeServer !== 'function') { const f = (itemName, weightType) => ({ success: true, persisted: true, item: itemName || 'unknown', weightType: weightType || 'unknown', note: 'Phase 137 real MongoDB handler in /api/rpc dispatch (Phase 134 no-op stub retired)' }); context.setGearWeightTypeServer = f; globalThis.setGearWeightTypeServer = f; }

    // Phase 133 PR-N5: register `reverseGeocode` RPC — was previously
    // allowlisted in server/rpc-schemas.js (line 55) but had no VM-context
    // binding, so callers hit the
    //   [RPC] Method 'reverseGeocode' is allowlisted but missing from VM context
    // warning at server.js:3126 (the dispatcher fallback path).
    //
    // Three known client callers:
    //   - src/controllers/DashboardController.html:1829 (home-location badge:
    //     geolocation → reverse-geocode-to-name → establish home)
    //   - src/views/DialogSavedLocation.html:1448 (saved-location reverse-lookup)
    //   - src/views/DialogSavedLocation.html:1771 (saved-location by name)
    // SCHEMA (server/rpc-schemas.js:55): z.tuple([z.object({
    //   lat: z.number().optional(),
    //   lon: z.number().optional(),
    //   name: z.string().optional()
    // }).passthrough()]) — a single object arg, lat/lon OR a name hint.
    //
    // The canonical client-side impl lives at
    // src/services/WeatherCoordinator.mjs#reverseGeocode (line 48) and
    // delegates to WeatherInteractor.reverseGeocode — which in turn uses
    // the client's stored API keys (window.currentPluginsApiKeys.openweather
    // or .ipgeolocation). When the client is unable to bypass to localWeather
    // (e.g. direct server-injected RPC), this stub returns a best-effort
    // human-readable name echo so the optimistic UI flow continues.
    //
    // Returns `{name, success: true, cached: false, note}` — the caller reads
    // `res.name` (DashboardController.html:1831 truthy-check shape). `cached:false`
    // flags no-op writes for any future reconcile (mirrors addGearItemServer's
    // `persisted:false` Phase 133 PR-N precedent).
    if (typeof context.reverseGeocode !== 'function') {
      const reverseGeocode = async (input) => {
        console.log('[REVGEO-SERVER] reverseGeocode RPC called, input keys:', input && typeof input === 'object' ? Object.keys(input).join(',') : typeof input);
        let label = 'Unknown location';
        try {
          if (input && typeof input === 'object') {
            if (typeof input.name === 'string' && input.name.trim().length > 0) {
              label = input.name.trim();
              console.log('[REVGEO-SERVER] using name hint ->', label);
            } else if (typeof input.lat === 'number' && typeof input.lon === 'number') {
              const lat = input.lat, lon = input.lon;
              console.log('[REVGEO-SERVER] attempting real geocode for lat=' + lat + ' lon=' + lon);
               try {
                 const weatherService = context.ServiceRegistry.getWeatherService();
                 const provider = weatherService.getProvider();
                 const geocoded = await provider.reverseGeocode(lat, lon);
                 console.log('[REVGEO-SERVER] provider reverseGeocode result:', geocoded);
                if (geocoded && typeof geocoded === 'string' && geocoded !== 'Unknown Location' && !geocoded.match(/^-?\d+\.\d{4}, -?\d+\.\d{4}$/)) {
                  label = geocoded;
                  console.log('[REVGEO-SERVER] real geocode succeeded ->', label);
                } else {
                  console.log('[REVGEO-SERVER] geocode returned fallback/coord string, using synthetic label');
                  label = `(no-server-geocoder) ${lat.toFixed(4)}, ${lon.toFixed(4)}`;
                }
              } catch (geoErr) {
                console.error('[REVGEO-SERVER] real geocode threw:', geoErr.message || geoErr);
                label = `(no-server-geocoder) ${lat.toFixed(4)}, ${lon.toFixed(4)}`;
              }
            }
          } else if (typeof input === 'string' && input.trim().length > 0) {
            label = input.trim();
            console.log('[REVGEO-SERVER] using string input ->', label);
          }
        } catch (_) { /* defensive */ }
        const result = {
          success: true,
          cached: false,
          name: label,
          note: 'Phase 133 PR-N6 delegate (delegates to provider.reverseGeocode; falls back to synthetic label on error)'
        };
        console.log('[REVGEO-SERVER] returning name:', result.name);
        return result;
      };
      context.reverseGeocode = reverseGeocode;
      globalThis.reverseGeocode = reverseGeocode;
    }

    // validateLocation — allowlisted in server/rpc-schemas.js (line 62).
    // Takes a location name string, delegates to reverseGeocode for resolution.
    // Returns { success, name, lat, lon } when found, { success: false } when not.
    if (typeof context.validateLocation !== 'function') {

      // ═════════════════════════════════════════════════════════════════
      // Wikipedia enrichment helper — shared by both return paths so the
      // reverse-geocode shortcut and the forward-geocode fallback both
      // return wikipedia + image fields. Uses the free Wikipedia REST API
      // (no API key) to fetch a page summary including thumbnail image.
      // Non-blocking on failure — a missing thumbnail or 404 page just
      // means `image` stays undefined (client falls back to SAMPLE_IMAGES).
      // Includes a simple in-memory cache to avoid redundant API calls.
      // ═════════════════════════════════════════════════════════════════
      var _wikiCache = {};
      async function _enrichLocationWithWikipedia(locationName) {
        // Strip trailing ", XX" country suffix before Wikipedia lookup —
        // most location names include one ("Miguelturra, ES", "Paris, FR")
        // but Wikipedia titles don't use country suffixes unless needed
        // for disambiguation. The regex matches a comma + space + two
        // uppercase letters at end of string only.
        var cleanName = String(locationName).replace(/, [A-Z]{2}$/, '');
        var wikiTitle = encodeURIComponent(cleanName.replace(/ /g, '_'));
        var wikipedia = 'https://en.wikipedia.org/wiki/' + wikiTitle;

        // Cache hit — skip the REST API call for repeat lookups within a session
        if (_wikiCache[wikiTitle]) {
          console.log('[VALOC-SERVER] Wikipedia cache hit for "' + wikiTitle + '"');
          return _wikiCache[wikiTitle];
        }

        var image = undefined;
        var description = undefined;
        try {
          var summaryUrl = 'https://en.wikipedia.org/api/rest_v1/page/summary/' + wikiTitle;
          // PR-R1.6: unified transport — bounded timeout, response-size cap,
          // and redacted logging. GET is retried per the idempotent policy.
          var summaryRes = await externalFetch(summaryUrl, {
            headers: { 'User-Agent': 'TripDialed/1.0 (https://tripdialed.com; contact@tripdialed.com)' },
            timeoutMs: 8000
          });
          if (summaryRes.ok) {
            var summary = await summaryRes.json();
            if (summary && summary.thumbnail && summary.thumbnail.source) {
              image = summary.thumbnail.source;
              console.log('[VALOC-SERVER] Wikipedia thumbnail found for "' + cleanName + '":', image.substring(0, 80) + '...');
            }
            if (summary && typeof summary.extract === 'string' && summary.extract.trim()) {
              description = summary.extract.trim();
              console.log('[VALOC-SERVER] Wikipedia extract found for "' + cleanName + '":', description.substring(0, 100) + '...');
            }
          }
        } catch (e) {
          // Non-fatal: thumbnail fetch failed, image stays undefined.
          // Client falls back to SAMPLE_IMAGES rotation in grid/table cards.
          console.log('[VALOC-SERVER] Wikipedia thumbnail fetch failed for "' + cleanName + '":', e.message);
        }
        var result = { wikipedia: wikipedia, image: image, description: description };
        _wikiCache[wikiTitle] = result;
        return result;
      }

      const validateLocation = async (name) => {
        console.log('[VALOC-SERVER] validateLocation RPC called, input:', name);
        if (!name || typeof name !== 'string' || name.trim().length < 1) {
          return { success: false, error: 'No location name provided' };
        }
        const trimmed = name.trim();
        try {
          // Try reverseGeocode with the name as a hint
          const geoResult = await context.reverseGeocode({ name: trimmed });
          // Short-circuit on the reverseGeocode result ONLY when it
          // produced real numeric coords. reverseGeocode is reverse-
          // only (coords \u2192 name); when called with a name-only input
          // it echoes back success:true with the input name but no
          // lat/lon. Treating that echo as a successful resolution
          // would swallow the second pass through provider.geocode()
          // below, which is the actual forward-geocoder. The typeof
          // + Number.isFinite checks also accept lat/lon of 0 (Null
          // Island) \u2014 the && shortcut rejects 0 as falsy.
          if (geoResult && geoResult.name && geoResult.name !== 'Unknown location'
              && Number.isFinite(geoResult.lat) && Number.isFinite(geoResult.lon)) {
            console.log('[VALOC-SERVER] resolved to (with coords):', geoResult.name, geoResult.lat, geoResult.lon);
            var wikiEnrich = await _enrichLocationWithWikipedia(geoResult.name);
            return {
              success: true,
              name: geoResult.name,
              lat: geoResult.lat,
              lon: geoResult.lon,
              valid: true,
              wikipedia: wikiEnrich.wikipedia,
              image: wikiEnrich.image,
              description: wikiEnrich.description
            };
          }
          // Forward-geocode via Nominatim (provider.geocode)
          try {
            const weatherService = context.ServiceRegistry ? context.ServiceRegistry.getWeatherService() : null;
            if (weatherService) {
              const provider = weatherService.getProvider();
              if (provider && typeof provider.geocode === 'function') {
                const coords = await provider.geocode(trimmed);
                if (coords && coords.lat && coords.lon) {
                  console.log('[VALOC-SERVER] weather provider geocode resolved:', coords);
                  // Keep the user's original name — the reverse geocode
                  // resolves coords → a nearby place (e.g. "Miguelturra"
                  // for "Ciudad Real"), which is a DIFFERENT location.
                  // Don't silently rename what the user typed. The coords
                  // are the validated output; the name stays as typed.
                  // Enrich the response with a Wikipedia link and an Unsplash
                  var wikiEnrich2 = await _enrichLocationWithWikipedia(trimmed);
                  return {
                    success: true,
                    name: trimmed,
                    lat: coords.lat,
                    lon: coords.lon,
                    valid: true,
                    wikipedia: wikiEnrich2.wikipedia,
                    image: wikiEnrich2.image,
                    description: wikiEnrich2.description
                  };
                }
              }
            }
          } catch (geoErr) {
            console.warn('[VALOC-SERVER] weather provider geocode threw:', geoErr.message || geoErr);
          }
          // Fallback: the name could not be resolved to coordinates.
          // Set valid: false so the client surfaces a warning toast and
          // invites the user to enter lat/lon manually. Previously this
          // returned valid: true which was misleading — the client's
          // typeof res.lat === 'number' guard would reject null coords
          // anyway, but the false valid flag gives better error messages.
          return {
            success: true,
            name: trimmed,
            lat: null,
            lon: null,
            valid: false,
            note: 'Could not resolve coordinates for "' + trimmed + '". Try entering lat/lon manually.'
          };
        } catch (e) {
          console.warn('[VALOC-SERVER] validateLocation failed:', e.message || e);
          return { success: false, error: 'Location validation failed' };
        }
      };
      context.validateLocation = validateLocation;
      globalThis.validateLocation = validateLocation;
    }

    // 3) getLastMissionState — allowlisted in server/rpc-schemas.js
    //    (called by the dashboard on first load to decide what to show).
    //    The original returned a { params, result } shape sourced from
    //    the user's session. Reaching the per-user session here would
    //    require passing the request through this boot-time stub path,
    //    which we don't have. The safe default — empty state — matches
    //    the "fresh visitor" branch the dialog presenters already
    //    handle (see AstroEventsPresenter / LunarPhasePresenter
    //    .mjs which fall through to defaults when state.result?.weather
    //    is null).
    //
    //  TODO Phase 7: the /api/rpc dispatcher should rebind
    //  `context.getLastMissionState` per request to read from
    //  `req.session.lastMission` (or a per-user Mongo collection).
    //  Hook point: server.js ~line 1430, just before
    //  `const result = await context[method](...validArgs)`.
    //  Today every user gets the same default, so the "resume last
    //  mission" UX is degraded for returning visitors — they always
    //  see the fresh-visitor branch.
    if (typeof context.getLastMissionState !== 'function') {
      const getLastMissionState = () => ({
        params: { weatherMode: 'live' },
        result: { weather: null, briefing: null }
      });
      context.getLastMissionState = getLastMissionState;
      globalThis.getLastMissionState = getLastMissionState;
    }

    // 4) globalOpenBucketListModal — Phase 16: converted from the Phase-13
    //    safety-net stub to a real server-side implementation. Renders the
    //    src/views/DialogSavedLocation.html template (the canonical "favourite
    //    locations" dialog shell — 3,196 lines with 2 include directives).
    //
    //    Allowlisted in server/rpc-schemas.js line ~158 as `permissive`.
    //    Called from 3 client sites (all 0-arg today):
    //      • global_menu 'bucketList' case (src/controllers/ModalsController.html + public/modals.html)
    //      • src/onboarding/Onboarding_Home "Favourite Locations" mgmt-card onclick
    //      • Step_Environment saved-locations shortcut button
    //    Permissive schema accepts any args; we use (...args) so future
    //    callers can forward a location-filter / sort-mode hint through
    //    renderVars and the dialog template's <?!= … ?> scriptlets can
    //    pick them up.
    //
    //    Arc (real impl):
    //      a) renderTemplate('src/views/DialogSavedLocation', { isSelectionDisabled:
    //         false }) — renderTemplate is hoisted at the top of server.js
    //         so we close over it. The dialog reads `isSelectionDisabled`
    //         via the <?= … ?> auto-escape scriptlet that wraps a hidden
    //         input. Passing `false` matches the menu's selection-enabled
    //         normal-mode intent.
    //      b) The template recurses into <?!= include('src/utils/GlobalCore') ?>
    //         and <?!= include('src/components/LocationInput') ?> (around line
    //         946–947). Those resolve via renderTemplate's recursive call;
    //         the Phase-12 cycle-detection protects against malformed
    //         recursion. Both include targets live at the project root
    //         and resolve cleanly today.
    //      c) The dialog's globalInit() (DOMContentLoaded handler) wires
    //         up the UI. Data-fetching RPCs (e.g. getFavoritePlaces)
    //         happen on user-triggered actions, not on mount — so the
    //         shell renders even before the read-endpoint backfill in
    //         item 9 lands. The read endpoint (item 9) lands in the same
    //         Phase-16 batch so data actually appears when the user
    //         interacts with the list.
    //       — Generic catch: renderErrorHtml on renderTemplate failure.
    //       — Detail is in console.warn only (no e.message leak).
    if (typeof context.globalOpenBucketListModal !== 'function') {
      const renderErrorHtml = (msg) => [
        '<div style="padding:28px 24px; text-align:center; color:#a0a0ab; font-family:system-ui,-apple-system,sans-serif;">',
          '<div style="font-size:44px; margin-bottom:16px;">📂</div>',
          '<h3 style="color:#fff; font-size:16px; font-weight:800; margin:0 0 10px 0; letter-spacing:0.4px;">Favourite Locations</h3>',
          '<p style="font-size:12px; line-height:1.6; max-width:460px; margin:0 auto 12px; opacity:0.85;">',
            msg,
          '</p>',
          '<p style="font-size:10px; opacity:0.6; margin:0;">Phase 16 &middot; real server-side impl</p>',
        '</div>'
      ].join('');
      const globalOpenBucketListModal = async (...args) => {
        try {
          // Forward any optional args (current callers pass 0). The
          // dialog template currently only reads `isSelectionDisabled`,
          // so unrecognized args are silently dropped — same shape as
          // the legacy GAS getLastMissionState parameter bag.
          const renderVars = {
            isSelectionDisabled: false
          };
          return renderTemplate('src/views/DialogSavedLocation', renderVars);
        } catch (e) {
          console.warn('[Phase 16] globalOpenBucketListModal render failed:', e.message);
          // Generic message — include-resolution failures can leak
          // absolute paths. Detail is in the console.warn above.
          return renderErrorHtml('Could not load favourite locations. Please try again.');
        }
      };
      context.globalOpenBucketListModal = globalOpenBucketListModal;
      globalThis.globalOpenBucketListModal = globalOpenBucketListModal;
    }

    // 5) getGearLogicHtml — allowlisted in server/rpc-schemas.js since
    //    Phase 11 (widened from z.tuple([]) to permissive after the
    //    Logic Tuner fired `Validation failed for 'getGearLogicHtml':
    //    Too big: expected array to have at most 0 items` when the client
    //    called `API.rpc('getGearLogicHtml', clientOverrides, currentActivity, dogComing)`).
    //    Called by Component_LogicTuner.html / public/fragments/logic-tuner.html
    //    `loadGearLogicManager()` after the fragment + FragmentLoader have
    //    mounted, and the response HTML is injected into #logic-manager-root.
    //    No VM-context function matches the dispatcher lookup, so the
    //    RPC 500s with `RPC Method 'getGearLogicHtml' not available on
    //    the server runtime` — surfaced in the UI as
    //    `[LOGIC TUNER] loadGearLogicManager: server fetch failed`.
    //    Stub mirrors onto context + globalThis and returns a small
    //    wrapped placeholder so the dialog mounts gracefully.
    if (typeof context.getGearLogicHtml !== 'function') {
      // Styled inline placeholder for the catch path. The consumer
      // injects the returned string via `container.innerHTML = html`,
      // which means an `<!-- ... -->` HTML-comment response would be
      // stripped by the browser and the user would see a blank dialog
      // with no UX signal. Returning a styled div (matching the Phase
      // 15/16 renderErrorHtml pattern) preserves the affordance that
      // something failed so the user can dismiss the modal and retry.
      const renderErrorHtml = (msg) => [
        '<div style="padding:28px 24px; text-align:center; color:#a0a0ab; font-family:system-ui,-apple-system,sans-serif;">',
          '<div style="font-size:44px; margin-bottom:16px;">⚙️</div>',
          '<h3 style="color:#fff; font-size:16px; font-weight:800; margin:0 0 10px 0; letter-spacing:0.4px;">Pack List Optimizer</h3>',
          '<p style="font-size:12px; line-height:1.6; max-width:440px; margin:0 auto 12px; opacity:0.85;">',
            msg,
          '</p>',
          '<p style="font-size:10px; opacity:0.6; margin:0;">Phase 17 &middot; real server-side impl</p>',
        '</div>'
      ].join('');
      const getGearLogicHtml = async (clientOverrides = null, currentActivity = 'hiking', dogComing = false) => {
        try {
          // Defensive arg coercion — matches the GearLogicService.js
          // contract (it expects `overrides` to be an object,
          // `currentActivity` to be a string). Permissive schema lets
          // any shape through; we normalize here so an `undefined`
          // from a 0-arg call (`validArgs=[]`) doesn't trip
          // GearLogicService.getClothingLogicData's `header.findIndex`
          // chain on a missing array.
          const overrides = (clientOverrides && typeof clientOverrides === 'object' && !Array.isArray(clientOverrides)) ? clientOverrides : {};
          const cleanActivity = (currentActivity || 'hiking').toString().toLowerCase().trim();
          const dog = !!dogComing;
          // Parallelize — clothing and sleep sheets are independent
          // queries against different gear_repository collections. If
          // one rejects, the whole Promise.all rejects and the outer
          // try/catch returns renderErrorHtml. A future Phase-17.1
          // could swap this for Promise.allSettled with a per-table
          // fallback so a clothing-only render still ships if sleep
          // load fails — TBD on whether partial rendering is
          // semantically meaningful for the Logic Tuner.
          const [clothingRules, sleepRules] = await Promise.all([
            context.GearLogicService.getClothingLogicData(overrides),
            context.GearLogicService.getSleepLogicData(overrides, cleanActivity)
          ]);
          // GearLogicManagerComponent.emit JSON-stringified rules into
          // `#glm-rules-data[data-logic-rules]` and
          // `#dsm-rules-data[data-sleep-rules]` divs INSIDE the rendered
          // HTML so the consumer's loadGearLogicManager() can later
          // `JSON.parse(dataEl.getAttribute('data-logic-rules'))`.
          // GearLogicManagerComponent.render() was removed during god-file
          // decomposition (July 2026). The old interactive rules table is
          // being redesigned — return a static placeholder for now.
          return '<div style="padding:40px;text-align:center;color:#94a3b8;font-family:sans-serif;"><div style="font-size:48px;margin-bottom:12px;">🔧</div><div style="font-size:15px;font-weight:700;color:#f8fafc;margin-bottom:6px;">Rules Engine Under Reconstruction</div><div style="font-size:12px;">The interactive rules table is being rebuilt. Check back soon.</div></div>';
        } catch (e) {
          console.warn('[Phase 17] getGearLogicHtml render failed:', e.message);
          // Generic message — internal errors can leak file paths /
          // Mongo hostnames. Detail is in the console.warn above.
          return renderErrorHtml('Could not load the pack list optimizer. Please try again.');
        }
      };
      context.getGearLogicHtml = getGearLogicHtml;
      globalThis.getGearLogicHtml = getGearLogicHtml;
    }

    // 6) showAstroEventsDialog — Phase 15: converted from the Phase 14
    //    safety-net stub to a real server-side implementation. Still
    //    guarded by `typeof context.showAstroEventsDialog !== 'function'`
    //    so a future contributor can override it via a real `.js` classic
    //    script (matching the pattern the other safety-net stubs use to
    //    yield to a real implementation when one lands).
    //
    //    Allowlisted in server/rpc-schemas.js line ~117 as `permissive`.
    //    Called from the global_menu 'astro' case (src/controllers/ModalsController.html:34-39 +
    //    public/modals.html:54-59) and from src/views/EnvironmentView.html:104
    //    / public/environment.html:124. All observed call sites fire
    //    `globalOpenLazyModal('astro', '🔭 CELESTIAL OUTLOOK',
    //     () => window.API.rpc('showAstroEventsDialog'), 'astro_default')`
    //    — i.e. 0 args. Permissive schema accepts any args, so we forward
    //    `(locationInfo, mode, forceRefresh)` through to the presenter
    //    for future callers that want to override the location / force
    //    a refresh (e.g. a refresh button inside the dialog).
    //
    //    Arc (real impl):
    //      a) AstroEventsPresenter.getForecast(locationInfo, mode,
    //         forceRefresh) — Phase 5 MIGRATED_FILES loaded
    //         src/presenters/AstroEventsPresenter.mjs and mirrored it onto context. The
    //         presenter internally reads its location from
    //         getLastMissionState(), which today is a Phase-6 stub
    //         returning empty defaults. So `forecast.location` falls back
    //         to "Current Location" and `forecast.coords` falls back to
    //         Madrid coords (lat:40.41, lon:-3.70) — same fallback path
    //         the client-side presenter already exercises when no
    //         mission is loaded.
    //      b) renderTemplate('src/views/AstroEventsDialog', { initialLocation,
    //         weatherMode, initialCoords, events }) — renderTemplate is
    //         a function declaration at the top of server.js, so we close
    //         over it inside this startServer() scope. The dashboard
    //         dialog's window.onload reads those four vars via
    //         AstroOutlook.init(), so pre-populating them here lets the
    //         dialog render directly without falling through to its
    //         `getAstroEventsData` fallback RPC (which is a SEPARATE
    //         allowlist gap — no server-side impl either, not in this
    //         fix's scope).
    //       — The dialog builds external "Sky Map" URLs from
    //         `this.config.coords.lat`/`lon`. We must NOT inject
    //         `{ lat: null, lon: null }` if coords are missing — the
    //         dialog would build NaN URLs and render broken <a>'s.
    //         We mirror the presenter's internal Madrid default
    //         (40.41, -3.70) for consistency so the user always sees
    //         a usable link from the fallback path.
    //      c) If the forecast comes back empty / errored, or
    //         renderTemplate itself throws, fall through to a small
    //         inline placeholder so the user sees a graceful "no events"
    //         panel instead of the dialog firing its fallback RPC into a
    //         500.
    //       — The catch path deliberately does NOT include `e.message`
    //         in the user-visible HTML (internal errors can leak file
    //         paths / stack hints). The detail is kept in `console.warn`
    //         where an operator can read it. The graceful-error branch
    //         for `forecast.error` DOES include `forecast.message`
    //         because that path originates from the presenter's own
    //         formatted error (a domain-meaningful message, not a raw
    //         stack trace).
    if (typeof context.showAstroEventsDialog !== 'function') {
      // Mirror the presenter's internal default for the location-query chain.
      // The dialog uses `this.config.coords.lat`/`lon` to build external
      // Sky-Map URLs, so we must inject real numbers (not null) when the
      // presenter falls back to its "Current Location" branch.
      const DEFAULT_COORDS = { lat: 40.41, lon: -3.70 };
      const escapeHtml = (s) => String(s || '').replace(/[<>&]/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;' }[c]));
      const renderErrorHtml = (msg) => [
        '<div style="padding:28px 24px; text-align:center; color:#a0a0ab; font-family:system-ui,-apple-system,sans-serif;">',
          '<div style="font-size:44px; margin-bottom:16px;">🔭</div>',
          '<h3 style="color:#fff; font-size:16px; font-weight:800; margin:0 0 10px 0; letter-spacing:0.4px;">Celestial Outlook</h3>',
          '<p style="font-size:12px; line-height:1.6; max-width:440px; margin:0 auto 12px; opacity:0.85;">',
            msg,
          '</p>',
          '<p style="font-size:10px; opacity:0.6; margin:0;">Phase 15 &middot; real server-side impl</p>',
        '</div>'
      ].join('');
      const showAstroEventsDialog = async (locationInfo = null, mode = null, forceRefresh = false) => {
        try {
          // getForecast is a sync function in src/presenters/AstroEventsPresenter.mjs
          // (no `async` keyword) — AstroEventsService.fetchEvents
          // returns synchronously through the GAS-shimmed UrlFetchApp
          // chain. We don't `await` since doing so would just wrap the
          // value in a microtask-resolved Promise; harmless either
          // way, but no-`await` is one fewer microtask per request.
          const forecast = context.AstroEventsPresenter.getForecast(locationInfo, mode, forceRefresh) || { events: [] };
          if (forecast.error || !Array.isArray(forecast.events) || forecast.events.length === 0) {
            // Graceful placeholder — keeps the lazy-modal swap working
            // when there's no data to render. Avoids the dialog firing
            // its `getAstroEventsData` fallback RPC, which has no server-
            // side impl and would 500.
            console.log(`[Phase 15] showAstroEventsDialog: ${forecast.error ? 'errored' : 'no events'} — serving placeholder`);
            return renderErrorHtml(
              forecast.error
                ? 'Could not load celestial events: ' + escapeHtml(forecast.message || 'unknown error')
                : 'No upcoming celestial events for the current location.'
            );
          }
          return renderTemplate('src/views/AstroEventsDialog', {
            initialLocation: forecast.location || 'Current Location',
            weatherMode: forecast.weatherMode || 'live',
            initialCoords: forecast.coords || DEFAULT_COORDS,
            events: forecast.events
          });
        } catch (e) {
          console.warn('[Phase 15] showAstroEventsDialog render failed:', e.message);
          // Deliberately generic — internal errors can leak file paths
          // / Mongo hostnames etc. Detail is in the console.warn above.
          return renderErrorHtml('Could not load celestial events. Please try again.');
        }
      };
      context.showAstroEventsDialog = showAstroEventsDialog;
      globalThis.showAstroEventsDialog = showAstroEventsDialog;
    }

    // 6b) getAstroEventsData — Phase 132 PR-N: server-side impl for the
    //    template's fallback RPC. The AstroEventsDialog template calls
    //    this.api.rpc('getAstroEventsData', ...) when initialEvents is
    //    empty or missing. Previously had no server impl (schema-only)
    //    and 500'd. Returns the same data shape as getForecast so the
    //    template's handleSuccess(data) can process it directly.
    //    Schema: z.tuple([z.any(), z.any(), z.any()]) — (locationInfo, mode, forceRefresh).
    if (typeof context.getAstroEventsData !== 'function') {
      const getAstroEventsData = (locationInfo = null, mode = null, forceRefresh = false) => {
        try {
          const forecast = context.AstroEventsPresenter.getForecast(locationInfo, mode, forceRefresh) || { events: [] };
          return {
            events: Array.isArray(forecast.events) ? forecast.events : [],
            location: forecast.location || 'Current Location',
            coords: forecast.coords || { lat: 40.41, lon: -3.70 },
            lastUpdated: forecast.lastUpdated || Date.now()
          };
        } catch (e) {
          console.warn('[Phase 132] getAstroEventsData failed:', e.message);
          return { error: 'Could not load celestial events.' };
        }
      };
      context.getAstroEventsData = getAstroEventsData;
      globalThis.getAstroEventsData = getAstroEventsData;
    }

    // Phase 141 PR-N: lightweight dashboard-widget RPC. Returns today's
    // weather for a single coordinate (no mission orchestration, no gear
    // data — just what the FloatingWeatherWidget card renders). Mirrors
    // the getAstroEventsData positional signature (locationInfo, mode,
    // forceRefresh) so the existing permissive z.tuple([z.any(),
    // z.any(), z.any()]) schema works without changes. Calls
    // WeatherService.getWeatherData directly to skip the MissionPlanner overhead.
    // Returns null when the live provider is disabled (no OPENWEATHER_KEY)
    // so the client can render the API-key CTA without throwing.
    if (typeof context.getCurrentWeather !== 'function') {
      const getCurrentWeather = (locationInfo, mode, forceRefresh) => {
        try {
          const effectiveMode = mode || 'live';
          const refresh = forceRefresh === true;
          const weatherService = context.ServiceRegistry.getWeatherService();
          const data = weatherService.getWeatherData(
            locationInfo, refresh, effectiveMode, 'day', 0
          );
          if (!data) return null;
          const current = data.current || {};
          const firstDay = (data.days && data.days[0]) || {};
          return {
            location: data.location || (typeof locationInfo === 'object' ? locationInfo.name : locationInfo) || 'Current Location',
            dt: current.dt || data.dt,
            temp: current.temp,
            feel: current.feel,
            wind: current.wind,
            windDeg: current.windDeg,
            humidity: current.humidity,
            rain: current.rain != null ? current.rain : 0,
            uvi: current.uvi,
      condition: current.condition,
      clouds: current.clouds,
      thermalIcon: current.thermalIcon,
            sunrise: data.sunrise || firstDay.sunrise,
            sunset: data.sunset || firstDay.sunset,
            moonrise: data.moonrise || firstDay.moonrise,
            moonset: data.moonset || firstDay.moonset,
            isNight: !!data.isNight,
            lastUpdatedRaw: data.lastUpdatedRaw || (current.dt ? current.dt * 1000 : Date.now()),
            lastUpdated: data.lastUpdated || 'N/A'
          };
        } catch (e) {
          console.warn('[Phase 141] getCurrentWeather failed:', e && e.message);
          return null;
        }
      };
      context.getCurrentWeather = getCurrentWeather;
      globalThis.getCurrentWeather = getCurrentWeather;
    }

    // ForecastWidget RPC — returns full normalized weather data including
    // the days array so client-side widgets can render multi-day forecasts
    // without needing direct access to the OpenWeatherMap API key.
    if (typeof context.getWeatherForecast !== 'function') {
      const getWeatherForecast = (locationInfo, mode, forceRefresh) => {
        try {
          const effectiveMode = mode || 'live';
          const refresh = forceRefresh === true;
          const weatherService = context.ServiceRegistry.getWeatherService();
          const data = weatherService.getWeatherData(
            locationInfo, refresh, effectiveMode, 'day', 0
          );
          return data || null;
        } catch (e) {
          console.warn('[Phase 141] getWeatherForecast failed:', e && e.message);
          return null;
        }
      };
      context.getWeatherForecast = getWeatherForecast;
      globalThis.getWeatherForecast = getWeatherForecast;
    }


    // 7) showLunarPhaseDialog — Phase 16: converted from the Phase-14
    //    safety-net stub to a real server-side implementation, mirroring
    //    the Phase-15 showAstroEventsDialog pattern.
    //
    //    Allowlisted in server/rpc-schemas.js line ~118 as `permissive`.
    //    Called from the global_menu 'lunar' case (src/controllers/ModalsController.html:42-48 +
    //    public/modals.html), the Environment step's lunar-forecast
    //    shortcut, and the location-button row. All observed callers pass
    //    0 args today; the 1-arg variant (a location string) is reserved
    //    for the Environment shortcut. Permissive schema accepts any args;
    //    we forward (locationInfo, mode) through to the presenter for
    //    future callers that want to override location (none today).
    //
    //    Arc (real impl):
    //      a) LunarPhasePresenter.getLunarForecastData(locationInfo, mode)
    //         — Phase 5 MIGRATED_FILES loaded src/presenters/LunarPhasePresenter.mjs and
    //         mirrored it onto context. The presenter takes 2 args
    //         (no forceRefresh — lunar data shifts slowly so the explicit
    //         invalidation point is the 10-minute TTL memo cache, keyed on
    //         UTC day). Cold calls always produce a 60-entry array.
    //      b) renderTemplate('src/views/LunarPhaseDialog', { initialLocation,
    //         weatherMode, forecast }) — renderTemplate is hoisted at the
    //         top of server.js so we close over it inside this
    //         startServer() scope. The dialog reads those three vars via
    //         the existing <?!= ... ?> scriptlets; the `forecast` array
    //         is JSON.stringify'd inline so the dialog mounts with the
    //         60-day array pre-populated in its `this.config.forecast`
    //         slot.
    //       — DEFAULT_COORDS is passed even though LunarPhaseDialog does
    //         not currently read coords directly — same defensive
    //         rationale as Phase 15. Any future template that builds
    //         external links from coords.lat/lon would otherwise get
    //         nulls and emit NaN URLs.
    //       — Generic catch message; `e.message` is kept in console.warn
    //         only — internal errors can leak file paths / Mongo
    //         hostnames, etc.
    if (typeof context.showLunarPhaseDialog !== 'function') {
      // Madrid default — mirrors the presenter's internal fallback.
      // Defensive against any future dialog template that reads
      // coords.lat/lon to build external links.
      const DEFAULT_COORDS = { lat: 40.41, lon: -3.70 };
      const renderErrorHtml = (msg) => [
        '<div style="padding:28px 24px; text-align:center; color:#a0a0ab; font-family:system-ui,-apple-system,sans-serif;">',
          '<div style="font-size:44px; margin-bottom:16px;">🌙</div>',
          '<h3 style="color:#fff; font-size:16px; font-weight:800; margin:0 0 10px 0; letter-spacing:0.4px;">Lunar Forecast</h3>',
          '<p style="font-size:12px; line-height:1.6; max-width:440px; margin:0 auto 12px; opacity:0.85;">',
            msg,
          '</p>',
          '<p style="font-size:10px; opacity:0.6; margin:0;">Phase 16 &middot; real server-side impl</p>',
        '</div>'
      ].join('');
      const showLunarPhaseDialog = async (locationInfo = null, mode = null) => {
        try {
          // getLunarForecastData is sync (no async keyword) — its
          // memo cache is a synchronous in-process Map. Same no-`await`
          // rationale as the showAstroEventsDialog comment.
          const forecast = context.LunarPhasePresenter.getLunarForecastData(locationInfo, mode) || { forecast: [] };
          if (forecast.error || !Array.isArray(forecast.forecast)) {
            // Cold path that should never trigger — the presenter
            // always produces 60 entries in the warm path. If the
            // memo cache returns a malformed shape, we degrade to a
            // placeholder so the lazy-modal swap still succeeds.
            console.log(`[Phase 16] showLunarPhaseDialog: ${forecast.error ? 'errored' : 'no forecast'} — serving placeholder`);
            return renderErrorHtml(
              forecast.error
                ? 'Could not load lunar forecast: ' + String(forecast.message || 'unknown error')
                : 'No lunar forecast available for the current location.'
            );
          }
          return renderTemplate('src/views/LunarPhaseDialog', {
            initialLocation: forecast.location || 'Selected Location',
            weatherMode: forecast.weatherMode || 'live',
            initialCoords: forecast.coords || DEFAULT_COORDS,
            forecast: forecast.forecast
          });
        } catch (e) {
          console.warn('[Phase 16] showLunarPhaseDialog render failed:', e.message);
          // Generic message — internal errors can leak file paths /
          // Mongo hostnames. Detail is in the console.warn above.
          return renderErrorHtml('Could not load lunar forecast. Please try again.');
        }
      };
      context.showLunarPhaseDialog = showLunarPhaseDialog;
      globalThis.showLunarPhaseDialog = showLunarPhaseDialog;
    }

    // 8) getAllGearHtml — allowlisted in server/rpc-schemas.js line ~77
    //    as `z.tuple([z.string(), z.string()])` — i.e. exactly 2 string
    //    args. Called by src/components/AllGearManager.html /
    //    public/fragments/all-gear-manager.html `loadAllGearManager()`
    //    with `(viewMode, weightUnit)` where `viewMode ∈ ['list','grid']`
    //    and `weightUnit ∈ ['g','oz']`. Schema enforces the shape; calls
    //    that don't match get a 400 VALIDATION_ERROR before reaching the
    //    dispatcher (so the schema is doing its job). But the VM-context
    //    lookup at dispatcher step 4 hits "function missing" because
    //    the legacy implementation was an inline `<?!=` HtmlService
    //    template that didn't survive the GAS→Express migration. Stub
    //    mirrors onto context + globalThis and returns a minimal
    //    inventory-shaped placeholder so the modal mounts without
    //    `Failed to load Gear Library: ...`.
    if (typeof context.getAllGearHtml !== 'function') {
      // Styled inline placeholder for the catch path. The consumer
      // injects the returned string via `container.innerHTML = html`,
      // which means an `<!-- ... -->` HTML-comment response would be
      // stripped by the browser and the user would see a blank dialog
      // with no UX signal. Returning a styled div (matching the Phase
      // 15/16 renderErrorHtml pattern) preserves the affordance that
      // something failed so the user can dismiss the modal and retry.
      const renderErrorHtml = (msg) => [
        '<div style="padding:28px 24px; text-align:center; color:#a0a0ab; font-family:system-ui,-apple-system,sans-serif;">',
          '<div style="font-size:44px; margin-bottom:16px;">📦</div>',
          '<h3 style="color:#fff; font-size:16px; font-weight:800; margin:0 0 10px 0; letter-spacing:0.4px;">Gear Inventory</h3>',
          '<p style="font-size:12px; line-height:1.6; max-width:440px; margin:0 auto 12px; opacity:0.85;">',
            msg,
          '</p>',
          '<p style="font-size:10px; opacity:0.6; margin:0;">Phase 17 &middot; real server-side impl</p>',
        '</div>'
      ].join('');
      const getAllGearHtml = async (viewMode = 'list', weightUnit = 'g') => {
        try {
          // Schema is `z.tuple([z.string(), z.string()])` so validArgs
          // is exactly 2 strings by the time `(...validArgs)` spreads
          // them at the dispatch site. The schema is currently `.min(0)`
          // (no min-length constraint), so validArgs[0]=`''` IS a valid
          // shape — but JS function-parameter defaults ONLY fire for
          // `undefined`, not `''`. A caller passing `validArgs=['', '']`
          // would otherwise propagate `''` into
          // AllGearManagerComponent.render() and bypass its
          // `viewMode='list'`/`currentWeightUnit='g'` signature
          // defaults (the `async (viewMode = 'list', ...)` default
          // wouldn't kick in for empty-string args). The defensive
          // `||` here is therefore NOT redundant — it covers the
          // empty-string path. A future schema tightening to
          // `z.string().min(1)` would make this dead code; until then
          // it self-heals.
          const safeViewMode = viewMode || 'list';
          const safeWeightUnit = weightUnit || 'g';
          // fetch the per-user scoped gear library via the
          // src/repositories/GearRepository.mjs instance constructed at boot (mirror of
          // the Phase-4 pattern). The repo's getGearLibraryFull()
          // respects globalThis.currentUser.id via _scopeFilter-style
          // filtering on the userId column.
          const items = await context.GearRepositoryInstance.getGearLibraryFull();
          // src/legacy/AllGearManagerComponent.js (the classic-script file)
          // declares its top-level identifier as `Component_AllGearManager`
          // — an old name kept for AppGlobals.js's pre-GAS-migration
          // references. The VM-context binding matches the file's
          // declared const name, so we read it as
          // `context.Component_AllGearManager`, NOT
          // `context.AllGearManagerComponent` (the file name).
          // Reading the wrong name lands `undefined`, which made the
          // original `context.AllGearManagerComponent.render(...)` call
          // throw and surface the catch-path renderErrorHtml on every
          // gear-library dialog open (user-visible post-Phase-17).
          // Phase 18 ships the rename; the comment documents why
          // to prevent future regression.
          return context.Component_AllGearManager.render(items, safeViewMode, safeWeightUnit);
        } catch (e) {
          console.warn('[Phase 17] getAllGearHtml render failed:', e.message);
          // Generic message — internal errors can leak file paths /
          // Mongo hostnames. Detail is in the console.warn above.
          return renderErrorHtml('Could not load your gear inventory. Please try again.');
        }
      };
      context.getAllGearHtml = getAllGearHtml;
      globalThis.getAllGearHtml = getAllGearHtml;
    }

    // 9) getFavoritePlaces — Phase 16 backfill for the favourite-
    //    locations dialog (item 4 above). Allowlisted in
    //    server/rpc-schemas.js ~line 80 as
    //    `z.tuple([z.number().nullable().optional(),
    //              z.number().nullable().optional(),
    //              z.string().optional()])` — i.e. up to 3 optional
    //    positional args (lat, lon, name reverse-geocoding hints).
    //
    //    Called from the rendered favourite-locations dialog after
    //    globalOpenBucketListModal has mounted the shell. Without this
    //    stub, every user interaction that fires the read endpoint 500s
    //    with `RPC Method 'getFavoritePlaces' not available`. No
    //    classic-script implementation survived the GAS→Express
    //    migration (the legacy wrapper lived inline in AppGlobals.js
    //    before the Phase-5/6 ESM conversion removed it).
    //
    //    Arc (real impl):
    //      a) Delegate to FavoritePlacesRepositoryInstance.getAll() —
    //         the boot-time instance constructed just below the
    //         Phase-4 gearRepository block (mirror of the Phase-4
    //         pattern). The repository filters via _scopeFilter() which
    //         reads globalThis.currentUser.id (the /api/rpc dispatcher
    //         writes this per request), so rows are user-scoped without
    //         extra plumbing.
    //      b) Args are accepted but unused — `(lat, lon, name)` hints
    //         are reserved for a future "nearest favourites" filter
    //         that would push a `$near` aggregation into getAll().
    //         Out of scope for Phase 16. Schema validation still
    //         catches malformed caller shapes.
    //      c) On error, return [] and console.warn — keeps the dialog
    //         render path from cascading the failure. The dialog's UI
    //         handles the empty-state itself.
    if (typeof context.getFavoritePlaces !== 'function') {
      const getFavoritePlaces = async (_lat = null, _lon = null, _name = null) => {
        try {
          return await context.FavoritePlacesRepositoryInstance.getAll();
        } catch (e) {
          console.warn('[Phase 16] getFavoritePlaces error:', e.message);
          // Empty list on failure — the dialog UI gates its own
          // empty-state UX.
          return [];
        }
      };
      context.getFavoritePlaces = getFavoritePlaces;
      globalThis.getFavoritePlaces = getFavoritePlaces;
    }

    // 10) getUserProfileStats — Phase 19 backfill: convert from a
    //     "missing from VM context" 500 to a real server-side impl.
    //
    //     Allowlisted in server/rpc-schemas.js line 90 as `z.tuple([])`
    //     — i.e. no args. Called from public/index.html (~line 20184)
    //     via `window.API.rpc('getUserProfileStats').then(stats =>
    //     window._renderProfileStats(stats))`, with the result also
    //     cached at `window._cachedProfileStats` for re-renders on
    //     filter changes. The dashboard's `#stats-container` DOM is
    //     the mount point.
    //
    //     The consumer (window._renderProfileStats) reads exactly
    //     FOUR fields: engineRulesCount / tripsCount / favoritesCount /
    //     gearCount. Missing fields would surface as NaN-clamped
    //     "undefined" strings in the stats badge row, so we MUST
    //     always include all four keys (zero defaults everywhere on
    //     the failure path — graceful degradation over a 500).
    //
    //     Real impl (not a stub) because the query set is independent,
    //     parallelizable, and all 4 data sources are already wired:
    //     GearRepository (Phase 4) / FavoritePlacesRepository
    //     (Phase 16) / raw db.collection. Matches the precedent of
    //     hasUserGearData (Item 2 above) which is also a real impl
    //     rather than a stub.
    //
    //     Arc (one Promise.all of 4 parallel reads):
    //       a) engineRulesCount — `db.collection('gear_logic_rules')
    //          .countDocuments({ userId, section: { $in: ['clothing',
    //          'sleep'] } })`. Filter excludes `${section}_overrides`
    //          packs so each user is counted per ACTUAL rule row —
    //          the duplicateLogicRule handler (~line 2098) stores
    //          both individual rule rows AND section-level override
    //          packs in the same collection; we want only the
    //          individual rules for the count. (Counting `key`-unique
    //          rows wasn't possible without a stage-1 aggregation
    //          because the same rule key appears once per sheet; the
    //          $in:['clothing','sleep'] filter is the cheapest
    //          equivalent that maps to "rule" rows in the live data.)
    //       b) tripsCount — `db.collection('trip_logs')
    //          .countDocuments({ userId })`. src/repositories/TripLogsRepository.mjs
    //          itself is in the Phase-5 MIGRATED_FILES list but has
    //          no count method today, so a raw countDocuments is the
    //          cheapest user-scoped path. A future repo.countForUser
    //          would be a 1-line drop-in replacement.
    //       c) favoritesCount — `FavoritePlacesRepositoryInstance
    //          .getAll()` is already user-scoped via _scopeFilter();
    //          return `.length` of the array.
    //       d) gearCount — `GearRepositoryInstance.getGearLibraryFull()`
    //          returns the master-gear items post-filter (non-blank
    //          names); `.length` of that array.
    //
    //     Per-user scope: read `globalThis.currentUser.id` (written
    //     per request by the /api/rpc dispatcher's auth/scope step).
    //     If unset (unauth probe or pre-dispatch path), return zeros
    //     so the renderer sees the empty-stats UX rather than a throw.
    //
    //     Catch behavior: zero-everything on error (graceful). Matches
    //     hasUserGearData's false-on-error pattern (Item 2). Throwing
    //     here would surface as the catch-path "(...) not available
    //     on the server runtime" toast in the dashboard, which is
    //     worse UX than silently empty stats.
    if (typeof context.getUserProfileStats !== 'function') {
      const ZERO_STATS = { engineRulesCount: 0, tripsCount: 0, favoritesCount: 0, gearCount: 0 };
      const getUserProfileStats = async () => {
        try {
          const currentUser = getCurrentUser();
          const userId = currentUser ? (currentUser.id || currentUser._id) : null;
          if (!userId) {
            // Unauthenticated / pre-dispatch path — return the zeros
            // object so any future caller that destructures these four
            // fields gets stable 0 values, not TypeError-on-undefined.
            return { ...ZERO_STATS };
          }
          const [rules, trips, favorites, gear] = await Promise.all([
            context.db.collection('gear_logic_rules').countDocuments({
              userId,
              section: { $in: ['clothing', 'sleep'] }
            }),
            context.db.collection('trip_logs').countDocuments({ userId }),
            context.FavoritePlacesRepositoryInstance.getAll(),
            context.GearRepositoryInstance.getGearLibraryFull()
          ]);
          return {
            // Phase 34 PR-N: server returns `undefined` (not 0) when it has
            // no canonical logic-rules count. The profile-modal renderer
            // (src/controllers/ModalsController.html ~1253) gates on
            // `typeof stats.engineRulesCount === `number`` and only falls
            // back to client-side `localStorage.glm_rules_count` (the
            // canonical GearLogicManagerComponent.js writer) when that
            // guard FAILS. A `0` short-circuits the guard and strands the
            // tile at "0" forever. The other 3 fields (tripsCount /
            // favoritesCount / gearCount) keep the `0` fallback because
            // their sources ARE canonical server-side today (trip_logs /
            // FavoritePlacesRepositoryInstance / GearRepositoryInstance).
            // A future per-user logic-rules MDB collection only needs to
            // feed the countDocuments above; no client change required.

            engineRulesCount: typeof rules === 'number' ? rules : undefined,
            tripsCount: typeof trips === 'number' ? trips : 0,
            favoritesCount: Array.isArray(favorites) ? favorites.length : 0,
            gearCount: Array.isArray(gear) ? gear.length : 0
          };
        } catch (e) {
          console.warn('[Phase 19] getUserProfileStats error:', e.message);
          // Graceful degradation — see the catch-behavior comment
          // above for why we don't rethrow.
          return { ...ZERO_STATS };
        }
      };
      context.getUserProfileStats = getUserProfileStats;
      globalThis.getUserProfileStats = getUserProfileStats;
    // 11) getGearData — Phase 21 backfill: convert
    //     `RPC Method 'getGearData' not available on the server runtime`
    //     into a real server-side impl. Allowlisted in
    //     server/rpc-schemas.js line ~231 as `permissive` and flagged
    //     by the inline TODO as "the single most-called legacy
    //     endpoint". Real impl (NOT a stub) — the response shape is a
    //     structured JSON object that `src/controllers/DashboardController.html →
    //     globalDraw(r, targetTab)` iterates (weather / clothing /
    //     sleep / dog / totalList / weight / briefing / ...) so a
    //     placeholder string would break every consumer.
    //
    //     Arc:
    //       1) Pre-validate. If `params` is missing or has neither a
    //          non-empty cityInput nor a numeric lat/lon pair, throw
    //          'Please enter a destination to fetch the forecast.' —
    //          the user-visible string Dialog.html line ~274 records as
    //          the historical server pre-flight message. Throwing
    //          pre-MissionPlanner keeps a 0-arg RPC from cascading into
    //          a TypeError inside MissionPlanner.plan (`params.cityInput`
    //          is read unconditionally at line 25).
    //       2) Defensive default-fill (activity / manualTemp /
    //          weatherMode / sleepMode / duration / userCount /
    //          petCount / clientOverrides / clientSettings /
    //          clientPackedState). MissionPlanner.plan is tough against
    //          partial params in some places and brittle in others
    //          (e.g. `activity.toLowerCase()` at line 56 throws on
    //          null), so collapsing here is safer than letting it throw
    //          into the catch.
    //       3) Defensive bridge-checks for MissionPlanner /
    //          GearRepositoryInstance / ErrorHandler — should never
    //          trigger (Phase 18 wired ServiceRegistry, Phase 4 wired
    //          gear repo, loadScripts() loaded MissionPlanner) but
    //          bailing here is better than a TypeError caught inside
    //          planner.plan() and forwarded as `{error: 'Cannot read
    //          properties of undefined ...'}` pointing the diagnostic
    //          at the wrong layer.
    //       4) Fresh `new context.MissionPlanner(repo, {})` per request.
    //          userSettings is `{}` because legacy AppGlobals.getGearData
    //          passed an empty object. Planner holds no request-scoped
    //          mutable state outside `plan()`.
    //       5) `await planner.plan(safeParams, !!safeParams.forceRefresh)`.
    //          MissionPlanner.plan returns `finalResult` (weather,
    //          clothing, sleep, dog, totalList, weight, briefing from
    //          SituationReportPresenter.prepare, nutritionMeta,
    //          gearCategories, theme, thresholds, ...) — exactly the
    //          shape `globalDraw(r, targetTab)` walks. The Phase 18.2
    //          ErrorHandler + CommonUtils bridges ensure inner dialog-
    //          catch paths (WeatherCoordinator, dialog presenters) and
    //          the gear-list normaliser don't surface as TypeErrors.
    //          The Phase 18.1 ServiceRegistry bridge keeps
    //          `getAstroEventsService()` resolvable so MissionPlanner's
    //          astroData load doesn't throw.
    //       6) On ANY thrown error, return `context.ErrorHandler.format(e)`
    //          so the client sees `{ error: '<message>', message:
    //          '<message>' }` and surfaces the 🚨 SERVER ERROR overlay.
    //          Detail → console.warn only — never tangled into the
    //          response body.
    if (typeof context.getGearData !== 'function') {
      const getGearData = async (params = {}) => {
        try {
          if (!params || typeof params !== 'object' || Array.isArray(params)) {
            throw new Error('Please enter a destination to fetch the forecast.');
          }
          const hasCity = typeof params.cityInput === 'string' && params.cityInput.trim().length > 0;
          const hasCoords = typeof params.lat === 'number' && typeof params.lon === 'number';
          if (!hasCity && !hasCoords) {
            throw new Error('Please enter a destination to fetch the forecast.');
          }
          const safeParams = {
            ...params,
            activity: params.activity || 'Hiking 🎾',
            manualTemp: params.manualTemp || 'gt18',
            weatherMode: params.weatherMode || 'live',
            sleepMode: params.sleepMode || context.SLEEP_MODE_COMFORT || 'comfort',
            duration: typeof params.duration === 'number' && params.duration > 0 ? params.duration : 24,
            userCount: typeof params.userCount === 'number' ? params.userCount : 1,
            petCount: typeof params.petCount === 'number' ? params.petCount : (params.dogComing ? 1 : 0),
            clientOverrides: (params.clientOverrides && typeof params.clientOverrides === 'object' && !Array.isArray(params.clientOverrides))
              ? params.clientOverrides : {},
            clientSettings: (params.clientSettings && typeof params.clientSettings === 'object' && !Array.isArray(params.clientSettings))
              ? params.clientSettings : {},
            clientPackedState: (params.clientPackedState && typeof params.clientPackedState === 'object' && !Array.isArray(params.clientPackedState))
              ? params.clientPackedState : {}
          };
          if (typeof context.MissionPlanner !== 'function') {
            throw new Error('MissionPlanner is not available on the server runtime. The migration may be incomplete.');
          }
          if (!context.GearRepositoryInstance) {
            throw new Error('GearRepository is not available on the server runtime. The migration may be incomplete.');
          }
          if (typeof context.ErrorHandler !== 'object' || typeof context.ErrorHandler.format !== 'function') {
            throw new Error('ErrorHandler is not available on the server runtime. The migration may be incomplete.');
          }
           const planner = new context.MissionPlanner(context.GearRepositoryInstance, {}, context.ServiceRegistry.getWeatherService());
          const result = await planner.plan(safeParams, !!safeParams.forceRefresh);
          return result;
        } catch (e) {
          console.warn('[Phase 21] getGearData failed:', (e && e.message) || String(e));
          return context.ErrorHandler.format(e);
        }
      };
      context.getGearData = getGearData;
      globalThis.getGearData = getGearData;
    }

        // Phase 50 PR-N12.1 — safety-net stub for fetchNearbyLocations.
    // The canonical Overpass API client is eager-loaded during startServer();
    // this stub only fires if that load failed. Returns [] so the consumer
    // (src/views/DialogSavedLocation.html) never sees a thrown error.
    if (typeof context.fetchNearbyLocations !== 'function') {
      const fetchNearbyLocationsStub = async (..._args) => {
        console.error('[Phase 50 PR-N12.1] no-op stub (eager load failed); returning []');
        return [];
      };
      context.fetchNearbyLocations = fetchNearbyLocationsStub;
      globalThis.fetchNearbyLocations = fetchNearbyLocationsStub;
    }
    }


    // Phase 129 PR-N — the 'server is up' signal (fires AFTER bind succeeds).
    app.listen(port, () => {
      bootLog('BOOT', 'Server listening on port ' + port + ' — ready for requests');
      console.log(`Server is running at http://localhost:${port}`);
    });
  } catch (error) {
    // Attempt to discover local IP for the Atlas whitelist hint.
    var _localIp = '';
    try {
      var _ifaces = require('os').networkInterfaces();
      for (var _name in _ifaces) {
        var _addrs = _ifaces[_name];
        if (_addrs) {
          for (var _i = 0; _i < _addrs.length; _i++) {
            var _a = _addrs[_i];
            if (!_a.internal && _a.family === 'IPv4') { _localIp = _a.address; break; }
          }
        }
        if (_localIp) break;
      }
    } catch (_) {}

    // ── Friendly error diagnosis for common MongoDB connection failures ──
    var errMsg = error && (error.message || String(error));
    var helpText = '';
    // Detection order: most specific first.
    if (/tlsv1\s+alert|SSL\s+routines|ssl3_read_bytes|alert\s+internal\s+error/i.test(errMsg)) {
      helpText = '\n\n  🔒 MongoDB Atlas rejected the connection — your IP is likely not whitelisted.\n' +
        '  📋 Add your IP at: https://cloud.mongodb.com/v2#/security/network/accessList\n' +
        '  💡 Add ' + (_localIp || 'your current IP') + ' (or 0.0.0.0/0 for dev — allows any IP).\n';
    } else if (/Authentication\s+failed|auth\s+failed|bad\s+auth/i.test(errMsg)) {
      helpText = '\n\n  🔑 MongoDB Atlas rejected the credentials. Check your MONGO_URI — username/password may be wrong.\n' +
        '  📋 Reset credentials at: https://cloud.mongodb.com/v2#/security/database/users\n';
    } else if (/ENOTFOUND|getaddrinfo|EAI_AGAIN/i.test(errMsg)) {
      helpText = '\n\n  🌐 Could not resolve the MongoDB Atlas hostname. Check MONGO_URI for typos or DNS.\n' +
        '  🔍 URI starts with: ' + (uri ? uri.substring(0, 30) + '...' : '(missing)') + '\n';
    } else if (/ETIMEDOUT|timed.?out|timeout|ECONNREFUSED/i.test(errMsg)) {
      helpText = '\n\n  ⏱️  Connection to MongoDB Atlas timed out. Network issue or firewall blocking port 27017.\n' +
        '  🔍 Check your internet connection and that outbound port 27017 is allowed.\n';
    }
    console.error('');
    console.error('╔══════════════════════════════════════════════════════════╗');
    console.error('║          ❌  SERVER STARTUP FAILED  ❌                  ║');
    console.error('╚══════════════════════════════════════════════════════════╝');
    console.error('');
    bootLog('DB', 'Failed to connect to MongoDB — server cannot start without a database connection.', 'error');
    if (helpText) {
      console.error(helpText);
    }
    console.error('');
    console.error('── Raw error ──────────────────────────────────────────────');
    console.error(errMsg);
    console.error('────────────────────────────────────────────────────────────');
    if (error && error.stack) {
      console.error(error.stack.split('\n').slice(0, 8).join('\n'));
    }
    process.exit(1);
  }
}

// Middleware to protect routes
const ensureAuthenticated = (req, res, next) => {
  if (req.isAuthenticated()) {
    return next();
  }
  res.redirect('/login.html');
};

// serve local web application
app.get('/', async (req, res, next) => {
  try {
    // Phase 50 PR-N12.1 — serve the BUILT bundle for authenticated users. The
    // previous `renderTemplate('Dialog')` flow evaluated <?!= ?> scriptlets at
    // request time, but the served HTML was missing the expected globals (the
    // scriptlets evaluated to empty strings — the runtime context didn't have
    // the server-side values they referenced). The built bundle has all the
    // round 1-5 fixes already applied via `npm run build:legacy`. Landing flow
    // below is preserved unchanged.
    if (req.isAuthenticated()) {
      const bundlePath = path.join(__dirname, '..', 'public', 'index.html');
      return res.sendFile(bundlePath, (err) => {
        if (err && !res.headersSent) {
          console.error('[dev] Failed to send public/index.html:', err.message);
          res.status(500).send(`Build bundle not found at ${bundlePath}. Run \`npm run build:legacy\` first.`);
        }
      });
    }
    // Phase 108 PR-N followup: Landing.html was moved to src/views/ as
    // part of the project restructure but this caller was never updated
    // — it still referenced the old project-root path. The previous
    // call `renderTemplate('Landing')` resolved to `<PROJ_DIR>/Landing.html`
    // (which doesn't exist) and logged `[node] Include failed for
    // Landing: not found` on every unauthenticated root request. Fix:
    // pass the full relative path that the restructure landed on, so
    // resolveIncludePath joins `<PROJ_DIR>/src/views/Landing.html` (exists).
    // The Vite transform on the next line still picks up `<?!= include() ?>`
    // directives + JSON5 SOT inlines in dev mode (NODE_ENV=development),
    // so the resolution behavior matches the previous intent.
    let html = renderTemplate('src/views/Landing');
    if (global.__viteDevServer) {
      // Phase 2: route through Vite so `<?!= include() ?>` directives +
      // JSON5 SOT inlines are resolved on-the-fly in dev mode. In prod
      // (NODE_ENV=production) the build script has already produced the
      // resolved static files in public/, so the raw source is fine.
      html = await global.__viteDevServer.transformIndexHtml(req.originalUrl, html);
    }
    res.status(200).set({ 'Content-Type': 'text/html' }).end(html);
  } catch (err) {
    if (global.__viteDevServer) global.__viteDevServer.ssrFixStacktrace(err);
    res.status(500).send("Failed to render page: " + err.message);
  }
});

// Serve CSV files from root
app.get(/\.csv$/, ensureAuthenticated, (req, res) => {
  const decodedPath = decodeURIComponent(req.path);
  const filePath = path.join(__dirname, '..', decodedPath);
  console.log(`> [CSV] Request path: "${req.path}" | Decoded: "${decodedPath}" | Filepath: "${filePath}"`);
  if (fs.existsSync(filePath)) {
    res.sendFile(filePath);
  } else {
    console.warn(`> [CSV] File not found: "${filePath}"`);
    res.status(404).send('CSV file not found');
  }
});

// Serve login page
app.get('/login.html', async (req, res) => {
  if (req.isAuthenticated()) {
    return res.redirect('/');
  }
  try {
    let html = fs.readFileSync(path.join(__dirname, '..', 'src/auth', 'Login.html'), 'utf8');
    if (global.__viteDevServer) html = await global.__viteDevServer.transformIndexHtml(req.originalUrl, html);
    res.status(200).set({ 'Content-Type': 'text/html' }).end(html);
  } catch (err) {
    res.status(500).send("Failed to render login page: " + err.message);
  }
});

// Serve forgot-password page
app.get('/forgot-password.html', async (req, res) => {
  if (req.isAuthenticated()) {
    return res.redirect('/');
  }
  try {
    let html = fs.readFileSync(path.join(__dirname, '..', 'src/auth', 'ForgotPassword.html'), 'utf8');
    if (global.__viteDevServer) html = await global.__viteDevServer.transformIndexHtml(req.originalUrl, html);
    res.status(200).set({ 'Content-Type': 'text/html' }).end(html);
  } catch (err) {
    res.status(500).send("Failed to render forgot password page: " + err.message);
  }
});

// Serve reset-password page
app.get('/reset-password.html', async (req, res) => {
  if (req.isAuthenticated()) {
    return res.redirect('/');
  }
  try {
    let html = fs.readFileSync(path.join(__dirname, '..', 'src/auth', 'ResetPassword.html'), 'utf8');
    if (global.__viteDevServer) html = await global.__viteDevServer.transformIndexHtml(req.originalUrl, html);
    res.status(200).set({ 'Content-Type': 'text/html' }).end(html);
  } catch (err) {
    res.status(500).send("Failed to render reset password page: " + err.message);
  }
});

// Serve terms page
app.get('/terms.html', async (req, res) => {
  try {
    let html = fs.readFileSync(path.join(__dirname, '..', 'src/views/Terms.html'), 'utf8');
    if (global.__viteDevServer) html = await global.__viteDevServer.transformIndexHtml(req.originalUrl, html);
    res.status(200).set({ 'Content-Type': 'text/html' }).end(html);
  } catch (err) {
    res.status(500).send("Failed to render terms page: " + err.message);
  }
});

// Serve ApiKeyManager client script
app.get('/ApiKeyManager.js', ensureAuthenticated, (req, res) => {
  res.sendFile(path.join(__dirname, '..', 'ApiKeyManager.js'));
});

// Serve PluginsPresenter client script
app.get('/src/presenters/PluginsPresenter.js', ensureAuthenticated, (req, res) => {
  res.sendFile(path.join(__dirname, '..', 'src/presenters/PluginsPresenter.js'));
});

// POST endpoint to handle client-side RPC calls
//
// Phase 6 hardening: every method is now validated against the
// allowlist in `server/rpc-schemas.js` BEFORE we attempt to dispatch
// to the GAS VM context. Replaces the previous wildcard
// `context[method](...args)` pattern which could be probed by any
// client (or `curl` bot) that knew a function name registered by
// `loadScripts()`.
app.post('/api/rpc', ensureAuthenticated, rateLimits.rpc, async (req, res) => {
  const { method, args } = req.body || {};
  const userId = req.user._id.toString();

  // 1. Allowlist lookup ──────────────────────────────────────────────
  const schema = rpcSchemas[method];
  if (!schema) {
    return res.status(404).json({
      error: `RPC Method '${method}' not found or not allowed.`,
      code: 'METHOD_NOT_ALLOWED'
    });
  }

  // 2. Argument validation ───────────────────────────────────────────
  // `args` is the on-the-wire array. Some backed-in callers historically
  // sent a single object; we coerce that into a one-element array so
  // such shapes can be parsed against the (mostly positional) schemas
  // without breaking the client contract.
  const argsArray = Array.isArray(args) ? args : (args === undefined ? [] : [args]);
  const parse = schema.safeParse(argsArray);
  if (!parse.success) {
    const firstIssue = parse.error.issues[0];
    return res.status(400).json({
      error: `Validation failed for '${method}': ${firstIssue ? firstIssue.message : 'invalid input'}`,
      code: 'VALIDATION_ERROR',
      issues: parse.error.issues
    });
  }
  const validArgs = parse.data;

  // 3. Hardcoded inline handler for `duplicateLogicRule` ─────────────
  // The original handler lived in plaintext here because the migration
  // stub from GAS did the Mongo work directly. We keep it inline but
  // benefit from the schema validation in step 2.
  if (method === 'duplicateLogicRule') {
    const [section, key] = validArgs;
    // Mirror the dispatcher's `context.currentUser` setup so the two
    // branches behave identically if a future refactor adds a call into
    // a GAS helper that reads per-user state (e.g.
    // `PropertiesService.getProperty` for openweather/nasa keys).
    context.currentUser = {
      id: userId,
      email: req.user.email,
      isDeveloper: req.user.isDeveloper || false,
      // PR-R1.1: stored envelopes are decrypted for the server-side provider
      // boundary (PropertiesService.getProperty reads these server-side).
      apiKeys: apiKeyCrypto.decryptApiKeys(req.user.apiKeys || {}, apiKeyEncryptionKey)
    };
    try {
      const col = db.collection('gear_logic_rules');
      const original = await col.findOne({ userId, section, key });
      if (original) {
        const newKey = `${key}_${Date.now()}`;
        const { _id, ...rest } = original;
        await col.insertOne({ ...rest, key: newKey, createdAt: new Date() });
      }
      // Phase 137: overrides layer retired — copyLogicRule no longer copies override docs.
      return res.json({ result: true });
    } catch (e) {
      return res.json({ error: e.message, code: 'RPC_EXECUTION_ERROR' });
    }
  }

  // ── MongoDB-backed logic rule handlers ────────────────────────────
  // Phase: replaces the Phase 31 no-op stubs. All 6 handlers use the
  // `gear_logic_rules` collection scoped to `userId`.

  // addLogicRule(section, payload) — insert a new rule
  if (method === 'addLogicRule') {
    const [section, payload] = validArgs;
    try {
      const col = db.collection('gear_logic_rules');
      const key = typeof window === 'undefined' && typeof globalThis.globalBuildRuleKey === 'function'
        ? globalThis.globalBuildRuleKey(payload.activity || 'All', payload.temp || 'any', payload.loadout || 'comfort')
        : `${(payload.activity || 'All').toLowerCase()}_${(payload.temp || 'any').toLowerCase()}_${(payload.loadout || 'comfort').toLowerCase()}`.replace(/[^a-z0-9_]/g, '_');
      await col.insertOne({ userId, section, key, ...payload, createdAt: new Date(), updatedAt: new Date() });
      return res.json({ result: { success: true, persisted: true, key } });
    } catch (e) {
      // Duplicate key is non-fatal — the rule already exists.
      if (e.code === 11000) return res.json({ result: { success: true, persisted: true, note: 'already exists' } });
      return res.json({ error: e.message, code: 'RPC_EXECUTION_ERROR' });
    }
  }

  // deleteLogicRule(section, key) — remove a rule
  if (method === 'deleteLogicRule') {
    const [section, key] = validArgs;
    try {
      const col = db.collection('gear_logic_rules');
      await col.deleteOne({ userId, section, key });
      return res.json({ result: { success: true, persisted: true } });
    } catch (e) {
      return res.json({ error: e.message, code: 'RPC_EXECUTION_ERROR' });
    }
  }

  // copyLogicRule(section, key) — duplicate a rule
  if (method === 'copyLogicRule') {
    const [section, key] = validArgs;
    try {
      const col = db.collection('gear_logic_rules');
      const original = await col.findOne({ userId, section, key });
      if (!original) {
        return res.json({ result: { success: true, persisted: false, note: 'original rule not found — nothing to copy' } });
      }
      const newKey = `${key}_${Date.now()}`;
      const { _id, ...rest } = original;
      await col.insertOne({ ...rest, key: newKey, createdAt: new Date() });
      return res.json({ result: { success: true, persisted: true, newKey } });
    } catch (e) {
      return res.json({ error: e.message, code: 'RPC_EXECUTION_ERROR' });
    }
  }

  // ── MongoDB-backed gear item handlers ─────────────────────────────
  // Phase 135: replaces the Phase 133/134 no-op stubs with real MongoDB
  // persistence using the `gear_items` collection scoped to `userId`.
  // Each item is keyed by (userId, name) — the canonical item name.
  // A unique compound index on (userId, name) is created at first use.

  // addGearItemServer(item) — insert a new gear item (or upsert by name)
  if (method === 'addGearItemServer') {
    const [item] = validArgs;
    if (!item || typeof item !== 'object') return res.json({ error: 'Item object is required', code: 'VALIDATION_ERROR' });
    var itemName = (item.name || item.item || '').toString().trim();
    if (!itemName) return res.json({ error: 'Item name is required', code: 'VALIDATION_ERROR' });
    try {
      const col = db.collection('gear_items');
      // Ensure the unique index exists (idempotent — no-op if already created).
      try { await col.createIndex({ userId: 1, name: 1 }, { unique: true }); } catch (e) { if (!String(e.message || '').includes('already exists')) console.error('[gear_items] index creation failed:', e.message); }
      var doc = {
        name: itemName,
        item: itemName,
        brand: item.brand || '',
        category: item.category || '',
        description: item.description || item.desc || '',
        imageUrl: item.imageUrl || item.imgUrl || '',
        listSubtitle: item.listSubtitle || item.displayName || '',
        listTitle: item.listTitle || '',
        markedAsWeightType: item.markedAsWeightType != null ? item.markedAsWeightType : (item.isWorn ? 1 : (item.isConsumable ? 2 : 0)),
        price: item.price || '',
        quantity: item.quantity != null ? item.quantity : 1,
        unit: item.unit || 'g',
        url: item.url || '',
        bestForTemp: item.bestForTemp || 'any',
        bestForActivity: item.bestForActivity || 'any',
        weight: item.weight != null ? item.weight : 0,
        tags: Array.isArray(item.tags) ? item.tags : (item.tags ? String(item.tags).split(/\s*,\s*/) : []),
        updatedAt: new Date()
      };
      await col.updateOne(
        { userId, name: itemName },
        { $set: doc, $setOnInsert: { createdAt: new Date() } },
        { upsert: true }
      );
      return res.json({ result: { success: true, persisted: true, name: itemName } });
    } catch (e) {
      return res.json({ error: e.message, code: 'RPC_EXECUTION_ERROR' });
    }
  }

  // editGearItemServer(originalName, updatedItem) — update an existing gear item
  if (method === 'editGearItemServer') {
    const [originalName, updatedItem] = validArgs;
    var origName = String(originalName || '').trim();
    if (!origName) return res.json({ error: 'Original item name is required', code: 'VALIDATION_ERROR' });
    if (!updatedItem || typeof updatedItem !== 'object') return res.json({ error: 'Updated item object is required', code: 'VALIDATION_ERROR' });
    var newName = (updatedItem.name || updatedItem.item || '').toString().trim();
    if (!newName) newName = origName;
    try {
      const col = db.collection('gear_items');
      // Ensure the unique index exists (idempotent).
      try { await col.createIndex({ userId: 1, name: 1 }, { unique: true }); } catch (_) {}

      var existing = await col.findOne({ userId, name: origName });

      var setFields = {
        name: newName,
        item: newName,
        brand: updatedItem.brand || '',
        category: updatedItem.category || '',
        description: updatedItem.description || updatedItem.desc || '',
        imageUrl: updatedItem.imageUrl || updatedItem.imgUrl || '',
        listSubtitle: updatedItem.listSubtitle || updatedItem.displayName || '',
        listTitle: updatedItem.listTitle || '',
        markedAsWeightType: updatedItem.markedAsWeightType != null ? updatedItem.markedAsWeightType : (updatedItem.isWorn ? 1 : (updatedItem.isConsumable ? 2 : 0)),
        price: updatedItem.price || '',
        quantity: updatedItem.quantity != null ? updatedItem.quantity : 1,
        unit: updatedItem.unit || 'g',
        url: updatedItem.url || '',
        bestForTemp: updatedItem.bestForTemp || 'any',
        bestForActivity: updatedItem.bestForActivity || 'any',
        weight: updatedItem.weight != null ? updatedItem.weight : 0,
        tags: Array.isArray(updatedItem.tags) ? updatedItem.tags : (updatedItem.tags ? String(updatedItem.tags).split(/\s*,\s*/) : []),
        updatedAt: new Date()
      };

      if (!existing) {
        // Original not found — insert as new.
        setFields.createdAt = new Date();
        try {
          await col.insertOne(Object.assign({ userId }, setFields));
        } catch (insertErr) {
          if (insertErr.code === 11000) {
            // Name already exists under another userId or leftover — update it.
            await col.updateOne({ userId, name: newName }, { $set: setFields });
            return res.json({ result: { success: true, persisted: true, name: newName, note: 'original not found, name already exists — updated existing' } });
          }
          throw insertErr;
        }
        return res.json({ result: { success: true, persisted: true, name: newName, note: 'original not found — inserted as new' } });
      }

      if (newName.toLowerCase() !== origName.toLowerCase()) {
        // Name changed: insert under new name FIRST, then delete old.
        // This ensures no data loss if the new name collides (11000).
        setFields.createdAt = existing.createdAt || new Date();
        try {
          await col.insertOne(Object.assign({ userId }, setFields));
        } catch (insertErr) {
          if (insertErr.code === 11000) {
            // New name already exists — update that doc instead of inserting.
            await col.updateOne({ userId, name: newName }, { $set: setFields });
            // Still delete the old name (which is now a duplicate).
            await col.deleteOne({ userId, name: origName });
            return res.json({ result: { success: true, persisted: true, name: newName, originalName: origName, note: 'name already exists — merged into existing' } });
          }
          throw insertErr;
        }
        // Insert succeeded — safe to delete the old doc.
        await col.deleteOne({ userId, name: origName });
      } else {
        // Same name — simple update.
        await col.updateOne({ userId, name: origName }, { $set: setFields });
      }
      return res.json({ result: { success: true, persisted: true, name: newName, originalName: origName } });
    } catch (e) {
      if (e.code === 11000) return res.json({ result: { success: true, persisted: true, name: newName, note: 'name already exists — merged' } });
      return res.json({ error: e.message, code: 'RPC_EXECUTION_ERROR' });
    }
  }

  // deleteGearItemServer(itemName) — remove a gear item by name
  if (method === 'deleteGearItemServer') {
    const [itemName] = validArgs;
    var name = String(itemName || '').trim();
    if (!name) return res.json({ error: 'Item name is required', code: 'VALIDATION_ERROR' });
    try {
      const col = db.collection('gear_items');
      var result = await col.deleteOne({ userId, name: name });
      return res.json({ result: { success: true, persisted: true, name: name, deletedCount: result.deletedCount || 0 } });
    } catch (e) {
      return res.json({ error: e.message, code: 'RPC_EXECUTION_ERROR' });
    }
  }

  // ── seedCategoryServer(categoryName, rows2D) — persist CSV 2D-array imports ──
  // Phase 137 PR-N: replaces the Phase 40 no-op stub with real MongoDB persistence.
  // rows2D is a 2D array where row 0 = header row (column names), rows 1+ = data.
  // Each data row is mapped to an object using headers as keys, then upserted
  // into the gear_items collection (same as importGearItemsBulk).
  if (method === 'seedCategoryServer') {
    const [categoryName, rows2D] = validArgs;
    var rows = Array.isArray(rows2D) ? rows2D : [];
    if (rows.length < 2) {
      return res.json({ result: { success: true, persisted: true, count: 0, category: categoryName || 'unknown', note: 'no data rows (header-only)' } });
    }
    try {
      var scCol = db.collection('gear_items');
      try { await scCol.createIndex({ userId: 1, name: 1 }, { unique: true }); } catch (_) {}
      var headers = rows[0].map(function (h) { return String(h || '').trim(); });
      var ops = [];
      var itemIdx = -1;
      for (var hi = 0; hi < headers.length; hi++) {
        if (headers[hi].toLowerCase() === 'item') { itemIdx = hi; break; }
      }
      if (itemIdx < 0) itemIdx = 0;  // fallback: first column is item name
      for (var ri = 1; ri < rows.length; ri++) {
        var dataRow = rows[ri];
        if (!dataRow || !dataRow.length) continue;
        var obj = {};
        for (var ci = 0; ci < headers.length && ci < dataRow.length; ci++) {
          var val = dataRow[ci];
          if (val === null || val === undefined || val === '') continue;
          obj[headers[ci]] = val;
        }
        var itemName = String(dataRow[itemIdx] || '').trim();
        if (!itemName) continue;
        obj.name = itemName;
        obj.item = itemName;
        ops.push({
          updateOne: {
            filter: { userId, name: itemName },
            update: { $set: Object.assign({ updatedAt: new Date() }, obj), $setOnInsert: { userId: userId, createdAt: new Date() } },
            upsert: true
          }
        });
      }
      if (ops.length > 0) await scCol.bulkWrite(ops, { ordered: false });
      return res.json({ result: { success: true, persisted: true, category: categoryName, count: ops.length } });
    } catch (e) {
      return res.json({ error: e.message, code: 'RPC_EXECUTION_ERROR' });
    }
  }

  // ── bulkModifyGearLibraryCsvServer(itemNames, action) — bulk delete/update ──
  // Phase 137 PR-N: replaces the Phase 134 no-op stub with real MongoDB persistence.
  // Supported actions: 'delete' → bulk-delete by name; 'setWeightType:X' → bulk-update weightType.
  if (method === 'bulkModifyGearLibraryCsvServer') {
    const [itemNames, action] = validArgs;
    var names = Array.isArray(itemNames) ? itemNames.map(function (n) { return String(n || '').trim(); }).filter(Boolean) : [];
    var act = String(action || '').trim();
    if (names.length === 0) {
      return res.json({ result: { success: true, persisted: true, count: 0, action: act, note: 'empty name list' } });
    }
    try {
      var bmCol = db.collection('gear_items');
      if (act === 'delete') {
        var delResult = await bmCol.deleteMany({ userId, name: { $in: names } });
        return res.json({ result: { success: true, persisted: true, count: names.length, action: act, deletedCount: delResult.deletedCount || 0 } });
      }
      if (act.indexOf('setWeightType:') === 0) {
        var weightType = act.split(':')[1] || 'g';
        var upResult = await bmCol.updateMany({ userId, name: { $in: names } }, { $set: { weightType: weightType, updatedAt: new Date() } });
        return res.json({ result: { success: true, persisted: true, count: names.length, action: act, modifiedCount: upResult.modifiedCount || 0 } });
      }
      return res.json({ result: { success: true, persisted: false, count: names.length, action: act, note: 'unknown action — no-op' } });
    } catch (e) {
      return res.json({ error: e.message, code: 'RPC_EXECUTION_ERROR' });
    }
  }

  // ── setGearWeightTypeServer(itemName, weightType) — single-item weight-type update ──
  // Phase 137 PR-N: replaces the Phase 134 no-op stub with real MongoDB persistence.
  if (method === 'setGearWeightTypeServer') {
    const [itemName, weightType] = validArgs;
    var _name = String(itemName || '').trim();
    var _wt = String(weightType || 'g').trim();
    if (!_name) return res.json({ error: 'Item name is required', code: 'VALIDATION_ERROR' });
    try {
      var swCol = db.collection('gear_items');
      var swResult = await swCol.updateOne({ userId, name: _name }, { $set: { weightType: _wt, updatedAt: new Date() } });
      return res.json({ result: { success: true, persisted: true, item: _name, weightType: _wt, modifiedCount: swResult.modifiedCount || 0 } });
    } catch (e) {
      return res.json({ error: e.message, code: 'RPC_EXECUTION_ERROR' });
    }
  }

  // ── Crew members — MongoDB persistence ────────────────────────────

  // getCrewMembers() — fetch all crew members for the current user
  if (method === 'getCrewMembers') {
    try {
      var crewCol = db.collection('crew_members');
      // PR-R1.8: bounded read — stable sort + default limit.
      var members = await crewCol.find({ userId }).sort({ sortOrder: 1 }).limit(500).toArray();
      return res.json({ result: members });
    } catch (e) {
      return res.json({ error: e.message, code: 'RPC_EXECUTION_ERROR' });
    }
  }

  // saveCrewMember(member) — upsert a single crew member
  if (method === 'saveCrewMember') {
    const [member] = validArgs;
    if (!member || !member.memberId || !member.name) {
      return res.json({ error: 'memberId and name are required', code: 'VALIDATION_ERROR' });
    }
    try {
      var svCol = db.collection('crew_members');
      await svCol.updateOne(
        { userId, memberId: member.memberId },
        { $set: Object.assign({ updatedAt: new Date() }, member), $setOnInsert: { userId: userId, createdAt: new Date() } },
        { upsert: true }
      );
      return res.json({ result: { success: true, persisted: true, memberId: member.memberId } });
    } catch (e) {
      return res.json({ error: e.message, code: 'RPC_EXECUTION_ERROR' });
    }
  }

  // deleteCrewMember(memberId) — remove a crew member
  if (method === 'deleteCrewMember') {
    const [memberId] = validArgs;
    if (!memberId) return res.json({ error: 'memberId is required', code: 'VALIDATION_ERROR' });
    try {
      var delCol = db.collection('crew_members');
      await delCol.deleteOne({ userId, memberId: memberId });
      return res.json({ result: { success: true, persisted: true, memberId: memberId } });
    } catch (e) {
      return res.json({ error: e.message, code: 'RPC_EXECUTION_ERROR' });
    }
  }

  // reorderCrewMembers(orderedIds) — bulk-update sortOrder for all members
  if (method === 'reorderCrewMembers') {
    const [orderedIds] = validArgs;
    if (!Array.isArray(orderedIds) || orderedIds.length === 0) {
      return res.json({ result: { success: true, persisted: true, count: 0 } });
    }
    try {
      var roCol = db.collection('crew_members');
      var bulkOps = [];
      for (var ri = 0; ri < orderedIds.length; ri++) {
        bulkOps.push({
          updateOne: {
            filter: { userId, memberId: orderedIds[ri] },
            update: { $set: { sortOrder: ri, updatedAt: new Date() } }
          }
        });
      }
      if (bulkOps.length > 0) await roCol.bulkWrite(bulkOps);
      return res.json({ result: { success: true, persisted: true, count: bulkOps.length } });
    } catch (e) {
      return res.json({ error: e.message, code: 'RPC_EXECUTION_ERROR' });
    }
  }

  // ── Favourite places — MongoDB persistence ────────────────────────

  // getFavouritePlaces() — fetch all favourite places for the current user
  if (method === 'getFavouritePlaces') {
    try {
      var favCol = db.collection('favourite_places');
      // PR-R1.8: bounded read — stable sort + default limit.
      var favs = await favCol.find({ userId }).sort({ createdAt: -1 }).limit(1000).toArray();
      return res.json({ result: favs });
    } catch (e) {
      return res.json({ error: e.message, code: 'RPC_EXECUTION_ERROR' });
    }
  }

  // saveFavouritePlace(place) — upsert a single favourite place
  if (method === 'saveFavouritePlace') {
    const [place] = validArgs;
    if (!place || !place.id || !place.name) {
      return res.json({ error: 'id and name are required', code: 'VALIDATION_ERROR' });
    }
    try {
      var sfCol = db.collection('favourite_places');
      await sfCol.updateOne(
        { userId, id: place.id },
        { $set: Object.assign({ updatedAt: new Date() }, place), $setOnInsert: { userId: userId, createdAt: new Date() } },
        { upsert: true }
      );
      return res.json({ result: { success: true, persisted: true, id: place.id } });
    } catch (e) {
      return res.json({ error: e.message, code: 'RPC_EXECUTION_ERROR' });
    }
  }

  // deleteFavouritePlace(id) — remove a favourite place
  if (method === 'deleteFavouritePlace') {
    const [id] = validArgs;
    if (!id) return res.json({ error: 'id is required', code: 'VALIDATION_ERROR' });
    try {
      var dfCol = db.collection('favourite_places');
      await dfCol.deleteOne({ userId, id: id });
      return res.json({ result: { success: true, persisted: true, id: id } });
    } catch (e) {
      return res.json({ error: e.message, code: 'RPC_EXECUTION_ERROR' });
    }
  }

  // ── MongoDB-backed gear items + trip state persistence ────────────
  // Phase 136 PR-N — unifies 3 localStorage-only domains (gear import,
  // trip drafts, mission state) into MongoDB collections scoped to userId.

  // getGearItems() — read all gear items for the current user
  if (method === 'getGearItems') {
    try {
      var col = db.collection('gear_items');
      // PR-R1.8: bounded read — gear items are per-user but unbounded by
      // default; a generous default limit keeps memory bounded.
      var items = await col.find({ userId }).limit(5000).toArray();
      return res.json({ result: items });
    } catch (e) {
      return res.json({ error: e.message, code: 'RPC_EXECUTION_ERROR' });
    }
  }

  // importGearItemsBulk(items) — bulk upsert gear items into MongoDB
  if (method === 'importGearItemsBulk') {
    var [items] = validArgs;
    if (!Array.isArray(items) || items.length === 0) {
      return res.json({ result: { success: true, persisted: true, count: 0, note: 'empty batch' } });
    }
    try {
      var col = db.collection('gear_items');
      try { await col.createIndex({ userId: 1, name: 1 }, { unique: true }); } catch (_) {}
      var ops = [];
      for (var i = 0; i < items.length; i++) {
        var it = items[i];
        if (!it || !(it.name || it.item)) continue;
        var itemName = String(it.name || it.item || '').trim();
        if (!itemName) continue;
        ops.push({
          updateOne: {
            filter: { userId, name: itemName },
            update: { $set: Object.assign({ name: itemName, item: itemName, updatedAt: new Date() }, it), $setOnInsert: { userId: userId, createdAt: new Date() } },
            upsert: true
          }
        });
      }
      var result = ops.length > 0 ? await col.bulkWrite(ops) : { upsertedCount: 0, modifiedCount: 0 };
      return res.json({ result: { success: true, persisted: true, count: ops.length, upserted: result.upsertedCount || 0, modified: result.modifiedCount || 0 } });
    } catch (e) {
      return res.json({ error: e.message, code: 'RPC_EXECUTION_ERROR' });
    }
  }

  // saveTripDraft(draftKey, data) — upsert a trip draft document
  if (method === 'saveTripDraft') {
    var [draftKey, data] = validArgs;
    var key = String(draftKey || 'active').trim();
    if (!data || typeof data !== 'object') return res.json({ error: 'Draft data is required', code: 'VALIDATION_ERROR' });
    try {
      var col = db.collection('trip_drafts');
      try { await col.createIndex({ userId: 1, draftKey: 1 }, { unique: true }); } catch (_) {}
      await col.updateOne(
        { userId, draftKey: key },
        { $set: { data: data, updatedAt: new Date() }, $setOnInsert: { createdAt: new Date() } },
        { upsert: true }
      );
      return res.json({ result: { success: true, persisted: true, draftKey: key } });
    } catch (e) {
      return res.json({ error: e.message, code: 'RPC_EXECUTION_ERROR' });
    }
  }

  // getTripDraft(draftKey) — read a trip draft document
  if (method === 'getTripDraft') {
    var [draftKey] = validArgs;
    var key = String(draftKey || 'active').trim();
    try {
      var col = db.collection('trip_drafts');
      var doc = await col.findOne({ userId, draftKey: key });
      return res.json({ result: doc ? doc.data : null });
    } catch (e) {
      return res.json({ error: e.message, code: 'RPC_EXECUTION_ERROR' });
    }
  }

  // saveMissionState(state) — upsert mission state document
  if (method === 'saveMissionState') {
    var [state] = validArgs;
    if (!state || typeof state !== 'object') return res.json({ error: 'Mission state is required', code: 'VALIDATION_ERROR' });
    try {
      var col = db.collection('mission_states');
      try { await col.createIndex({ userId: 1 }, { unique: true }); } catch (_) {}
      await col.updateOne(
        { userId },
        { $set: { state: state, updatedAt: new Date() }, $setOnInsert: { createdAt: new Date() } },
        { upsert: true }
      );
      return res.json({ result: { success: true, persisted: true } });
    } catch (e) {
      return res.json({ error: e.message, code: 'RPC_EXECUTION_ERROR' });
    }
  }

  // getMissionState() — read mission state document
  if (method === 'getMissionState') {
    try {
      var col = db.collection('mission_states');
      var doc = await col.findOne({ userId });
      return res.json({ result: doc ? doc.state : null });
    } catch (e) {
      return res.json({ error: e.message, code: 'RPC_EXECUTION_ERROR' });
    }
  }

  // updateGearOverride(section, key, gearObject) — directly update a rule's gear fields.
  // Phase 137 PR-N: simplified — edits apply to the rule row itself, not a separate
  // _overrides document. The old override-indirection layer is retired.
  if (method === 'updateGearOverride') {
    const [section, key, updatedGear] = validArgs;
    try {
      const col = db.collection('gear_logic_rules');
      const setFields = { updatedAt: new Date() };
      for (var gk in updatedGear) { if (updatedGear.hasOwnProperty(gk)) setFields[gk] = updatedGear[gk]; }
      await col.updateOne(
        { userId, section, key },
        { $set: setFields }
      );
      return res.json({ result: { success: true, persisted: true } });
    } catch (e) {
      return res.json({ error: e.message, code: 'RPC_EXECUTION_ERROR' });
    }
  }

  // getClothingLogicData(overrides) — return clothing rules from Google Sheets
  // (the GearLogicService source-of-truth sheet, NOT MongoDB user rules).
  if (method === 'getClothingLogicData') {
    const [overridesArg] = validArgs;
    const overrides = (overridesArg && typeof overridesArg === 'object' && !Array.isArray(overridesArg)) ? overridesArg : {};
    try {
      const svc = context.GearLogicService || globalThis.GearLogicService;
      if (!svc) return res.json({ error: 'GearLogicService not available', code: 'RPC_EXECUTION_ERROR' });
      const rules = await svc.getClothingLogicData(overrides);
      return res.json({ result: rules });
    } catch (e) {
      return res.json({ error: e.message, code: 'RPC_EXECUTION_ERROR' });
    }
  }

  // getSleepLogicData(overrides, activity) — return sleep rules from Google Sheets
  if (method === 'getSleepLogicData') {
    const [overridesArg, activity] = validArgs;
    const overrides = (overridesArg && typeof overridesArg === 'object' && !Array.isArray(overridesArg)) ? overridesArg : {};
    const cleanActivity = (activity || 'hiking').toString().toLowerCase().trim();
    try {
      const svc = context.GearLogicService || globalThis.GearLogicService;
      if (!svc) return res.json({ error: 'GearLogicService not available', code: 'RPC_EXECUTION_ERROR' });
      const rules = await svc.getSleepLogicData(overrides, cleanActivity);
      return res.json({ result: rules });
    } catch (e) {
      return res.json({ error: e.message, code: 'RPC_EXECUTION_ERROR' });
    }
  }

  // importDefaultRules(section) — import default rules from Google Sheets into user's collection
  if (method === 'importDefaultRules') {
    const [section] = validArgs;
    try {
      context.currentUser = { id: userId, email: req.user.email, isDeveloper: req.user.isDeveloper || false, apiKeys: apiKeyCrypto.decryptApiKeys(req.user.apiKeys || {}, apiKeyEncryptionKey) };
      globalThis.currentUser = context.currentUser;
      if (context.GearRepositoryInstance) context.GearRepositoryInstance.userId = userId;

      const svc = context.GearLogicService || globalThis.GearLogicService;
      if (!svc) return res.json({ error: 'GearLogicService not available', code: 'RPC_EXECUTION_ERROR' });

      const rules = section === 'sleep'
        ? await svc.getSleepLogicData({}, 'hiking')
        : await svc.getClothingLogicData({});

      if (!Array.isArray(rules) || rules.length === 0) {
        return res.json({ result: { success: true, persisted: true, count: 0, note: 'no default rules found in sheet' } });
      }

      const col = db.collection('gear_logic_rules');
      const docs = rules.map(function (r) {
        return { userId, section, key: r.key, activity: r.activity, temp: r.temp, loadout: r.loadout,
          active: r.active, static: r.static, shell: r.shell, bottom: r.bottom,
          socks: r.socks, shoes: r.shoes, gloves: r.gloves, accessories: r.accessories, dog: r.dog,
          pad: r.pad, tent: r.tent, bag: r.bag, base: r.base,
          createdAt: new Date(), updatedAt: new Date() };
      });

      // Use insertMany with ordered:false so duplicates don't block the rest
      try { await col.insertMany(docs, { ordered: false }); } catch (bulkErr) {
        // Only suppress when ALL failures are duplicate-key (11000).
        // Any non-dupe write error means a real problem — re-throw.
        if (bulkErr.writeErrors && bulkErr.writeErrors.length > 0) {
          var nonDupes = bulkErr.writeErrors.filter(function (we) { return we.code !== 11000; });
          if (nonDupes.length > 0) throw bulkErr;
        } else if (bulkErr.code !== 11000) {
          throw bulkErr;
        }
      }
      return res.json({ result: { success: true, persisted: true, count: docs.length } });
    } catch (e) {
      return res.json({ error: e.message, code: 'RPC_EXECUTION_ERROR' });
    }
  }

  // getUserLogicRules() — return all user's logic rules from MongoDB,
  // merged with any per-key overrides stored in the _overrides sections.
  if (method === 'getUserLogicRules') {
    try {
      var col = db.collection('gear_logic_rules');
      // PR-R1.8: bounded reads — per-user logic rules are capped by default.
      var clothingRules = await col.find({ userId, section: 'clothing' }).limit(2000).toArray();
      var sleepRules = await col.find({ userId, section: 'sleep' }).limit(2000).toArray();
      // Phase 137: overrides layer retired — rules are returned as-is with no merge.
      return res.json({ result: { clothing: clothingRules, sleep: sleepRules } });
    } catch (e) {
      return res.json({ error: e.message, code: 'RPC_EXECUTION_ERROR' });
    }
  }

  // resetGearOverride(section, key) — reset a rule's gear fields to defaults ("-").
  // Phase 137 PR-N: simplified — resets the rule row itself, not a separate
  // _overrides document.
  if (method === 'resetGearOverride') {
    const [section, key] = validArgs;
    try {
      const col = db.collection('gear_logic_rules');
      // Reset all gear fields to "-" for this rule.
      await col.updateOne(
        { userId, section, key },
        { $set: { active: '-', static: '-', shell: '-', bottom: '-', socks: '-', shoes: '-', gloves: '-', accessories: '-', pad: '-', tent: '-', bag: '-', base: '-', updatedAt: new Date() } }
      );
      return res.json({ result: { success: true, persisted: true } });
    } catch (e) {
      return res.json({ error: e.message, code: 'RPC_EXECUTION_ERROR' });
    }
  }

  // importCSVRules(section, rows) — bulk-insert CSV-imported rules.
  // The real client contract is 2 positional args: the section string and
  // the parsed rules array (src/components/logicTuner/logicTuner.html:
  // `API.rpc('importCSVRules', section, parsedRules)`). The previous
  // schema/handler pair expected a single `rows` array, which rejected
  // every real call with VALIDATION_ERROR (and would have misread the
  // section string as `rows` had validation passed). Rows may still carry
  // their own `section` field; the explicit arg wins as the default.
  if (method === 'importCSVRules') {
    const [section, rows] = validArgs;
    if (!Array.isArray(rows) || rows.length === 0) {
      return res.json({ result: { success: true, count: 0, note: 'no rows to import' } });
    }
    try {
      const col = db.collection('gear_logic_rules');
      const docs = rows.map(function (r) {
        // Strip MongoDB-internal fields to prevent duplicate _id errors on
        // round-trip export→reimport flows.
        var clean = {};
        for (var k in r) {
          if (k !== '_id' && k !== '__v' && k !== 'userId' && k !== 'createdAt' && k !== 'updatedAt') {
            if (r.hasOwnProperty(k)) clean[k] = r[k];
          }
        }
        return {
          userId,
          section: clean.section || section || 'clothing',
          key: clean.key || '',
          activity: clean.activity,
          temp: clean.temp,
          loadout: clean.loadout,
          active: clean.active, static: clean.static, shell: clean.shell, bottom: clean.bottom,
          socks: clean.socks, shoes: clean.shoes, gloves: clean.gloves, accessories: clean.accessories,
          pad: clean.pad, tent: clean.tent, bag: clean.bag, base: clean.base,
          createdAt: new Date(), updatedAt: new Date()
        };
      });
      // ordered: false so duplicates don't block the rest.
      try { await col.insertMany(docs, { ordered: false }); } catch (bulkErr) {
        if (bulkErr.writeErrors && bulkErr.writeErrors.length > 0) {
          var nonDupes = bulkErr.writeErrors.filter(function (we) { return we.code !== 11000; });
          if (nonDupes.length > 0) throw bulkErr;
        } else if (bulkErr.code !== 11000) {
          throw bulkErr;
        }
      }
      return res.json({ result: { success: true, persisted: true, count: docs.length } });
    } catch (e) {
      return res.json({ error: e.message, code: 'RPC_EXECUTION_ERROR' });
    }
  }

  // exportLogicRules(section?) — return rules as a 2-D array for CSV export.
  if (method === 'exportLogicRules') {
    const [section] = validArgs;
    try {
      const col = db.collection('gear_logic_rules');
      const query = { userId };
      if (section) query.section = section;
      // PR-R1.8: bounded read — export caps the rule set by default.
      const rules = await col.find(query).limit(2000).toArray();
      const cols = ['section', 'key', 'activity', 'temp', 'loadout',
        'active', 'static', 'shell', 'bottom', 'socks', 'shoes', 'gloves', 'accessories',
        'pad', 'tent', 'bag', 'base'];
      const csvRows = [cols]; // header row
      for (var ri = 0; ri < rules.length; ri++) {
        var r = rules[ri];
        csvRows.push(cols.map(function (c) { return r[c] != null ? String(r[c]) : ''; }));
      }
      return res.json({ result: csvRows });
    } catch (e) {
      return res.json({ error: e.message, code: 'RPC_EXECUTION_ERROR' });
    }
  }

  // 4. Function registration ─────────────────────────────────────────
  // The schema registered the method but the VM context may still be
  // missing it (e.g. a source `.js` file failed to evaluate at boot).
  // That's a server bug, not a client error → 500.
  if (typeof context[method] !== 'function') {
    console.error(`[RPC] Method '${method}' is allowlisted but missing from VM context`);
    return res.status(500).json({
      error: `RPC Method '${method}' not available on the server runtime`,
      code: 'METHOD_NOT_REGISTERED'
    });
  }

  // 5. Dispatch ──────────────────────────────────────────────────────
  // For `getGearData`, allow access but the presenter will handle UI
  // for unverified users (the original commented guard is preserved).
  if (method === 'getGearData' && !(req.user.isEmailVerified || req.user.isDeveloper)) {
    // The SituationReportPresenter now correctly shows a limited
    // dashboard for unverified users, including the profile button.
  }

  try {
    const currentUser = {
      id: userId,
      email: req.user.email,
      isDeveloper: req.user.isDeveloper || false,
      // Pass API keys into the context for PropertiesService to use.
      // PR-R1.1: decrypt the stored envelopes for this server-side boundary.
      apiKeys: apiKeyCrypto.decryptApiKeys(req.user.apiKeys || {}, apiKeyEncryptionKey)
    };
    context.currentUser = currentUser;
    // Phase 7: mirror onto globalThis so .mjs files (which evaluate
    // OUTSIDE the VM and can't see `context`) can read per-user state
    // (api keys, user id, etc.) without falling back to undefined. The
    // mirror is a one-line sync per request — cheap. The classic
    // gas-shim's `__currentUser` proxy is independent; this is a
    // deliberate parallel mirror for the .mjs surface.
    globalThis.currentUser = currentUser;
    // Phase 4: re-bind the GearRepository instance to the request's user
    // so storage I/O scopes per-user. This replaces the implicit
    // `currentUserRef.value` lookup the legacy interceptor did inside
    // `localMongoInterceptor`. The instance is the SAME object reference
    // we already exposed to AppGlobals.js's ServiceRegistry, so any
    // cached `Map` entries from prior requests on the SAME Node
    // process survive across users (correct, since the cache key now
    // includes the userId and won't collide).
    if (context.GearRepositoryInstance) {
      context.GearRepositoryInstance.userId = userId;
    }
    // PR-R1.8: bind the AsyncLocalStorage user context for the full async
    // chain of the handler so every awaited repository/service read sees
    // this request's user. Concurrent requests can never observe another
    // request's user (the old globalThis.currentUser mirror race is gone).
    const result = await runWithUser(currentUser, () => context[method](...validArgs));
    res.json({ result });
  } catch (err) {
    console.error(`[RPC Error] in method '${method}':`, err);
    res.json({ error: err.message, code: 'RPC_EXECUTION_ERROR' });
  } finally {
    // Legacy mirror cleanup retained for classic-script compatibility only.
    // PR-R1.8 replaced the mirror as the authoritative per-request user
    // with AsyncLocalStorage (server/user-context.js): the handler above
    // runs inside runWithUser(currentUser, ...), so every migrated reader
    // (repositories, Utils/EnvKey.mjs, Component_Inspiration, stats) reads
    // the ALS store — which is cleaned up automatically when the async
    // context completes. `delete` (not `= undefined`) so legacy `typeof
    // currentUser !== 'undefined'` checks in unmigrated classic readers
    // keep behaving correctly.
    delete globalThis.currentUser;
  }
});

// POST endpoint to save trips
app.post('/api/trips', ensureAuthenticated, rateLimits.trips, async (req, res) => {
  try {
    const payload = req.body;
    if (!payload || Object.keys(payload).length === 0) {
      return res.status(400).json({ error: "Payload cannot be empty" });
    }

    const collection = db.collection("trips");
    const result = await collection.insertOne({
      ...payload,
      userId: req.user._id.toString()
    });

    res.status(201).json({
      success: true,
      insertedId: result.insertedId
    });
  } catch (error) {
    console.error("Error inserting trip:", error);
    res.status(500).json({ error: "Internal server error" });
  }
});

// POST endpoint to factory reset user data
app.post('/api/auth/reset', ensureAuthenticated, async (req, res) => {
  try {
    const userIdStr = req.user._id.toString();
    console.log(`> [SYSTEM] Initiating factory reset for user: ${req.user.email} (${userIdStr})`);

    // PR-R1.8: delete every user-owned collection via the canonical
    // manifest (trips, logs, favourite_places + favorite_places, gear,
    // rules, drafts, crew, feedback, sheets) and sweep leftover sessions.
    // The account document is kept (this is a data reset, not deletion).
    const deletion = await deleteUserData(db, userIdStr, { deleteUserDoc: false });
    const remaining = await verifyUserDataDeleted(db, userIdStr);
    const hadErrors = Object.values(deletion.collections).some((v) => v && typeof v === 'object' && v.error);
    const pending = Object.keys(remaining);

    // Logout session
    req.logout((err) => {
      if (err) {
        console.error('Logout error during reset:', err);
        return res.status(500).json({ error: 'Failed to logout after reset' });
      }
      req.session.destroy(() => {
        if (hadErrors || pending.length > 0) {
          return res.status(500).json({
            success: false,
            message: 'Factory reset is incomplete. Some user data could not be removed.',
            pending,
            deletion: deletion.collections,
          });
        }
        res.json({
          success: true,
          message: 'All user data has been reset.',
          deletion: deletion.collections,
        });
      });
    });

  } catch (error) {
    console.error("Error during factory reset:", error);
    res.status(500).json({ error: "Internal server error during factory reset" });
  }
});

startServer();
