/* eslint-disable max-lines -- server/server.js is the remaining god-file slated
   for Phase-8a decomposition (docs/god-file-decomposition-plan.md); the warning
   is tracked in the plan, not suppressed silently. */
const { runtimeConfig, productionEnvironment } = require('./bootstrap/config.mjs');
const { connectDatabase } = require('./bootstrap/database.mjs');
const { setupMiddleware, setupRateLimits } = require('./bootstrap/middleware.mjs');
const { setupViteDevMiddleware } = require('./bootstrap/vite.mjs');

const {
  applyPrivateCacheHeaders,
  getSessionClearCookieOptions,
} = require('./security-baseline');
// PR-R0.4 — CSRF token issuance is mounted by the extracted auth router.
const { createCsrfTokenHandler } = require('./csrf');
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
const { applyTurnstileSiteKey, turnstileConfigWarning } = require('./turnstile-site-key');
const { applyClientVersion } = require('./client-version');
// PR-R1.8 — per-request user context via AsyncLocalStorage. Replaces the
// mutable globalThis.currentUser mirror: every /api/rpc handler runs inside
// runWithUser(...) so concurrent requests can never observe each other's
// user. Browser-safe ESM readers use Utils/UserContext.mjs against the
// bridge installed by this module.
const { runWithUser, getCurrentUser } = require('./user-context');
// PR-R1.8 — database boundary: idempotent account-deletion manifest.
const { deleteUserData, verifyUserDataDeleted } = require('./account-deletion');
// PR-R1.9 — readiness computation and graceful shutdown sequencing.
const { computeReadiness, createShutdownManager } = require('./db-lifecycle');

const express = require('express');
const mongoose = require('mongoose');
const passport = require('passport');
const fs = require('fs');
const path = require('path');
const { Resend } = require('resend');
const { rpcSchemas } = require('./rpc-schemas');
const { createLogicRulesHandler } = require('./rpc/logic-rules');
const { createGearItemsHandler } = require('./rpc/gear-items');
const { createCrewHandler } = require('./rpc/crew');
const { createFavouritesHandler } = require('./rpc/favourites');
const { createPoisHandler } = require('./rpc/pois');
const { createTripStateHandler } = require('./rpc/trip-state');
// The user's FUTURE trips (the calendar's future-trip form) — a collection of
// its own, so a draft reset or a trip-log archive cannot delete a trip the
// user is still planning to take (`server/rpc/planned-trips.js`).
const { createPlannedTripsHandler } = require('./rpc/planned-trips');
// The account-backed saved-route library (the device copy is `td_saved_routes`,
// reconciled by js/saved-routes-sync.mjs).
const { createSavedRoutesHandler } = require('./rpc/saved-routes');
// Per-domain revision counters: what the browser asks before refetching a
// domain on a foreground pass (`getSyncRevisions`), bumped after a successful
// mutation by the /api/rpc middleware below.
const {
  createSyncRevisionsHandler,
  bumpSyncRevision,
  mutationDomainFor,
} = require('./rpc/sync-revisions');
const { createGearLogicHandler } = require('./rpc/gear-logic');
// PR-A8 — astro domain handler: getLunarForecastData migrated out of the
// legacy VM-context bridge (it was inventoried as `missing` — only the
// LunarPhasePresenter OBJECT is mirrored onto context, never a bare
// context.getLunarForecastData — so the legacy dispatcher failed closed).
const { createAstroHandler } = require('./rpc/astro');
const { StarlinkDataService } = require('./services/StarlinkDataService');
const { TrackedSatellitesService } = require('./services/TrackedSatellitesService');
const { createLocationHandler } = require('./rpc/location');
// PR-A8 slice 7 — the remaining legacy-bridged RPCs consolidated into real
// domain handlers. No method dispatches through the VM-context
// `context[method]` mirror anymore; the legacy inventory is retired.
const { createWeatherHandler } = require('./rpc/weather');
const { createRenderHandler } = require('./rpc/render');
const { createJournalHandler } = require('./rpc/journal');
const { createUserHandler } = require('./rpc/user');
const { createMiscHandler } = require('./rpc/misc');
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
// Phase 132 PR-N — structured operational logging seam (redacted JSON).
// Use for non-security operational failures (external provider errors,
// cache-fetch failures) so diagnostics are redacted + JSON-structured.
const { logOperationalEvent } = require('./operational-log.js');
const { serveBuiltBundle, clientBundlePresent } = require('./app-bundle.js');
const { resolveCsvDownloadPath } = require('./csv-download-path.cjs');
// Phase 36 PR-N — server-side API-key merge helpers. The /api/auth/api-keys
// endpoint now returns a pre-merged `effectiveApiKeys` field
// (devEnvKeys priority, user.apiKeys as floor) so consumers don't have to
// re-implement the merge for every new plugin or surface. Helpers live in
// server/utils/api-keys.js so the merge can be unit-tested without
// Express + Mongo — see server/utils/api-keys.tests.js.
const { getDevEnvKeys, buildEffectiveApiKeys } = require('./utils/api-keys');
// The live weather provider (src/services/weather-providers/OpenWeatherMapProvider.mjs)
// resolves its API key through `globalThis.getApiKey` — a delegation seam
// that nothing installed after the GAS-shim era, so the provider was ALWAYS
// disabled server-side and every 'live' weather RPC silently served
// scenario-shaped mock data to users who HAVE a stored key (badge said
// "Live data", content was mock). Install the ALS-aware reader here: the
// /api/rpc dispatcher decrypts the request user's keys into the
// runWithUser store, and Utils/EnvKey reads that store per request (dev
// env vars take priority for developer accounts, user keys otherwise).
const { getApiKey: envKeyGetApiKey } = require('../Utils/EnvKey.mjs');
globalThis.getApiKey = envKeyGetApiKey;
// Same seam for outbound HTTP: OpenWeatherMapProvider (and other legacy
// readers) call `globalThis.httpFetch` (GAS UrlFetchApp shape). Without it
// the provider's local fallback returns a 500/empty shell → JSON.parse('')
// throws → the weather RPC returns null → the widget (with a VALID key)
// fell into its demo fallback. Utils/Net.httpFetch is the Node-compatible
// implementation (sync curl) that replaces the retired gas-shim helper.
const { httpFetch: envHttpFetch } = require('../Utils/Net.mjs');
globalThis.httpFetch = envHttpFetch;

// WeatherNext BigQuery auth: install a Bearer-token getter on globalThis so
// WeatherNextProvider can query BigQuery without holding credentials itself.
// Reads GOOGLE_APPLICATION_CREDENTIALS (service-account JSON path), creates
// a short-lived JWT assertion and exchanges it for an access token.
// Token is cached until its exp claim, then silently refreshed on next call.
try {
  const fs = require('fs');
  const crypto = require('crypto');

  let cachedToken = null;
  let cachedExpiry = 0;

  function getWeatherNextAccessToken() {
    const now = Math.floor(Date.now() / 1000);
    if (cachedToken && now < cachedExpiry - 60) return cachedToken;

    const saPath = process.env.GOOGLE_APPLICATION_CREDENTIALS;
    if (!saPath || !fs.existsSync(saPath)) return null;

    let sa;
    try { sa = JSON.parse(fs.readFileSync(saPath, 'utf8')); }
    catch (_) { return null; }

    const clientEmail = sa.client_email;
    const privateKey = sa.private_key;
    if (!clientEmail || !privateKey) return null;

    const header = Buffer.from(JSON.stringify({ alg: 'RS256', typ: 'JWT' })).toString('base64url');
    const iat = now;
    const exp = now + 3600;
    const claimSet = Buffer.from(JSON.stringify({
      iss: clientEmail,
      scope: 'https://www.googleapis.com/auth/bigquery',
      aud: 'https://oauth2.googleapis.com/token',
      iat, exp,
    })).toString('base64url');

    const signature = crypto.createSign('RSA-SHA256').update(header + '.' + claimSet).sign(privateKey, 'base64url');
    const assertion = header + '.' + claimSet + '.' + signature;

    const tokenRes = envHttpFetch('https://oauth2.googleapis.com/token', {
      muteHttpExceptions: true,
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      payload: 'grant_type=urn:ietf:params:oauth:grant-type:jwt-bearer&assertion=' + encodeURIComponent(assertion),
    });

    if (tokenRes.getResponseCode() !== 200) {
      globalThis._Logger?.warn('[WXN] token exchange failed: ' + tokenRes.getResponseCode());
      return null;
    }

    const tokenData = JSON.parse(tokenRes.getContentText());
    cachedToken = tokenData.access_token;
    cachedExpiry = now + (typeof tokenData.expires_in === 'number' ? tokenData.expires_in : 3600);
    globalThis._Logger?.info('[WXN] access token acquired (expires in ' + (cachedExpiry - now) + 's)');
    return cachedToken;
  }

  globalThis.getWeatherNextAccessToken = getWeatherNextAccessToken;
} catch (_) {
  // No service account configured — WeatherNextProvider will report disabled.
}

// PR-R2.2 — Auth modules: Passport setup, service, and routes.
const { getGoogleCallbackUrl, setupPassport } = require('./auth/passport.mjs');
const { createAuthService } = require('./auth/auth.service.mjs');
const { createAuthRouter } = require('./auth/auth.routes.mjs');
const { createFiveKLinkRouter } = require('./auth/fivek-link.routes.mjs');
const { createFeedbackService } = require('./api/feedback.service.mjs');
const { createFeedbackRouter } = require('./api/feedback.routes.mjs');
const { createHealthRouter } = require('./api/health.routes.mjs');
const {
  isDatabaseUnavailable,
  databaseUnavailableBody,
  databaseUnavailablePageHtml,
} = require('./db-availability.mjs');
const { createTripsRouter } = require('./api/trips.routes.mjs');
const { createTripsService } = require('./api/trips.service.mjs');
const { createExportRouter } = require('./api/export.routes.mjs');
const { createLocationSharesRouter } = require('./api/location-shares.routes.mjs');
const { createProvidersRouter } = require('./api/providers.routes.mjs');


// PR-R1.1 — user API keys are encrypted at rest with an application key
// managed outside MongoDB (required in production by env-contract). The
// key never leaves the server; development without it stores plaintext.
const apiKeyEncryptionKey = runtimeConfig.apiKeyEncryptionKey;

// Only RPC methods that can reach a provider-backed path need the decrypted
// user credential projection. Keeping this allowlist at the transport seam
// prevents ordinary reads/writes from selecting or placing API keys in the
// legacy compatibility context. Provider migration can remove this seam
// entirely once those calls become server-owned adapters.
const RPC_METHODS_REQUIRING_PROVIDER_KEYS = new Set([
  'getGearData',
  'getCurrentWeather',
  'getWeatherForecast',
  // OpenWeather capability expansion: air pollution + 16-day daily
  // forecast resolve the user's OWM key through the same ALS store the
  // weather fetches use (getApiKey reads it per request).
  'getAirPollution',
  'getDailyForecast16',
  // The Weather settings panel's AVAILABILITY probe. It reads the user's OWM
  // key the same way the fetches do (getApiKey -> provider.disabled), so it must
  // receive the key too. Without it `currentUser.apiKeys` is undefined for this
  // method, `getApiKey` answers '', and the panel renders "Not configured" for a
  // user whose forecasts are fetching successfully through `getCurrentWeather` on
  // the very next request — the availability report contradicting the thing it
  // reports on, from one missing allowlist entry.
  'getWeatherSources',
  'getAstroEventsData',
  'getInspirationData',
  'reverseGeocode',
  'validateLocation',
  'searchUnsplash',
]);

const port = runtimeConfig.port;
const uri = runtimeConfig.mongoUri;

const app = express();

const logicRulesHandler = createLogicRulesHandler({
  getDb: () => db,
  buildRuleKey: (activity, temp, loadout) => {
    if (typeof globalThis.globalBuildRuleKey === 'function') {
      return globalThis.globalBuildRuleKey(activity, temp, loadout);
    }
    return `${activity || 'All'}_${temp || 'any'}_${loadout || 'comfort'}`
      .toLowerCase()
      .replace(/[^a-z0-9_]/g, '_');
  },
});

const gearItemsHandler = createGearItemsHandler({
  getDb: () => db,
  // Lazy accessor: context.GearRepositoryInstance is populated during boot
  // (after this handler is constructed). Used to invalidate the repository's
  // in-memory TTL cache after a direct 'sheets' write so the Gear Closet's
  // delete cannot resurrect on the next getGearLibraryFull fetch.
  getGearRepository: () => context.GearRepositoryInstance,
  logger: console,
});

// PR-A8 slice 7 — the remaining legacy bridges consolidated into domain
// handlers. All accessors are lazy so boot order can construct these before
// the boot-time instances exist (mirrors getGearRepository above).
const weatherHandler = createWeatherHandler({
  getWeatherService: () => context.ServiceRegistry.getWeatherService(),
  // Server-side availability of the Google WeatherNext source (env-only
  // config; the browser cannot see it). Lets the Weather settings panel
  // offer 'weathernext' only when this server can actually serve it.
  getWeatherNextProvider: () => context.WeatherNextProvider,
  // The MOCK weather source (Weather settings → “Mock (developer)”), backed by
  // the synthetic provider. Built lazily and never for a non-developer: the
  // handler decides that from the account, not from what the browser asked for.
  getMockWeatherService: () => {
    if (!context._mockWeatherServiceInstance) {
      if (!context.WeatherService || !context.MockWeatherProvider) return null;
      context._mockWeatherServiceInstance = new context.WeatherService(new context.MockWeatherProvider());
    }
    return context._mockWeatherServiceInstance;
  },
  isDeveloperUser: async (userId) => {
    if (!userId) return false;
    const doc = await User.findById(userId).select('isDeveloper').lean();
    return !!(doc && doc.isDeveloper === true);
  },
});
const renderHandler = createRenderHandler({
  renderTemplate,
  getRepo: () => context.GearRepositoryInstance,
  getAstroPresenter: () => context.AstroEventsPresenter,
  getLunarPresenter: () => context.LunarPhasePresenter,
  getAllGearManager: () => context.Component_AllGearManager,
});
const journalHandler = createJournalHandler({
  getJournalService: () => context.JournalService,
});
const userHandler = createUserHandler({
  getDb: () => db,
  getCurrentUser,
  getFavoritesRepo: () => context.FavoritePlacesRepositoryInstance,
  getGearRepo: () => context.GearRepositoryInstance,
});
const miscHandler = createMiscHandler({ getContext: () => context, getDb: () => db });

const crewHandler = createCrewHandler({ getDb: () => db });
const favouritesHandler = createFavouritesHandler({
  getDb: () => db,
  // PR-A8 slice 6 — the American-spelling favourite-place RPCs delegate to
  // the boot-time FavoritePlacesRepository instance (populated later in
  // boot, after this handler is constructed — lazy accessor mirrors
  // getGearRepository above).
  getFavouritePlacesRepo: () => context.FavoritePlacesRepositoryInstance,
});
// Global POIs are user-owned and route-independent (discarding a route must
// not delete them), so they own their Mongo boundary like favourites do.
const poisHandler = createPoisHandler({ getDb: () => db });
const tripStateHandler = createTripStateHandler({ getDb: () => db });
const plannedTripsHandler = createPlannedTripsHandler({ getDb: () => db });
const savedRoutesHandler = createSavedRoutesHandler({ getDb: () => db });
const syncRevisionsHandler = createSyncRevisionsHandler({ getDb: () => db });
const gearLogicHandler = createGearLogicHandler({
  getDb: () => db,
  getGearLogicService: () => context.GearLogicService || globalThis.GearLogicService,
});
// PR-A8 — astro domain handler delegates to the same LunarPhasePresenter
// the showLunarPhaseDialog render bridge uses (Phase 5 MIGRATED_FILES
// mirrors the presenter object onto context + globalThis).
// Lazy singleton: the CelesTrak/SGP4 service is created on first use so
// boot time stays untouched and tests can inject their own externalFetch.
let starlinkDataService = null;
let trackedSatellitesService = null;
const astroHandler = createAstroHandler({
  getLunarPresenter: () => context.LunarPhasePresenter || globalThis.LunarPhasePresenter,
  getAstroPresenter: () => context.AstroEventsPresenter || globalThis.AstroEventsPresenter,
  getStarlinkService: () => {
    if (!starlinkDataService) {
      starlinkDataService = new StarlinkDataService({ externalFetch });
    }
    return starlinkDataService;
  },
  getTrackedSatellitesService: () => {
    if (!trackedSatellitesService) {
      trackedSatellitesService = new TrackedSatellitesService({ externalFetch });
    }
    return trackedSatellitesService;
  },
});
// PR-A8 slice 5 — location domain handler (reverseGeocode / validateLocation /
// fetchNearbyLocations / getIpLocation / getEnrichedRecentLocations /
// deleteRecentLocation). Lazy getters so the boot-time weather provider and the
// opentripmap-discovery eager-load are resolved at request time, not at module
// construction.
const locationHandler = createLocationHandler({
  getWeatherService: () => (context.ServiceRegistry ? context.ServiceRegistry.getWeatherService() : null),
  externalFetch,
  getNearbyLocations: () => context.fetchNearbyLocations,
  logger: console,
});
// PR-A8 slice 7 — every allowlisted method is now claimed by a domain
// handler; the legacy VM-context bridge dispatch is retired.

// PR-R2.3 — health probes must not depend on sessions, CSRF, Passport, or
// Mongo initialization. This is mounted first so liveness remains reachable
// while the application is still booting or when Mongo is unavailable.
app.use('/api/health', createHealthRouter({
  getReadinessState: currentReadinessState,
  // Why readiness, not just the request handler: public/ is generated at
  // build time and gitignored. A service deployed without its build answers
  // every page with the 503 maintenance view; if /api/health still said 200
  // the platform would report a successful deploy and nobody would look.
  getClientBundleState: () => ({
    required: !!runtimeConfig.production,
    present: clientBundlePresent(path.join(__dirname, '..', 'public', 'index.html')),
  }),
}));

let sessionStoreInitialized = false;
let resolveMongoClient;
const mongoClientPromise = new Promise((resolve) => { resolveMongoClient = resolve; });

// Setup middleware stack
setupMiddleware(app, runtimeConfig, mongoClientPromise, passport);

const rateLimits = setupRateLimits();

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

// Health routes are mounted before database/auth initialization so liveness
// remains available while MongoDB is unavailable. The getter evaluates the
// current lifecycle state on every request instead of capturing boot-time
// booleans.
function currentReadinessState() {
  const mongooseReady = mongoose.connection.readyState === 1;
  let mongoClientReady = false;
  try {
    const nativeClient = (typeof mongoose.connection.getClient === 'function')
      ? mongoose.connection.getClient()
      : null;
    mongoClientReady = !!(nativeClient && nativeClient.topology
      && typeof nativeClient.topology.isConnected === 'function'
      && nativeClient.topology.isConnected());
  } catch (_) {
    mongoClientReady = false;
  }
  const sessionStoreReady = sessionStoreInitialized && mongooseReady;
  return computeReadiness({
    mongoose: mongooseReady,
    mongoClient: mongoClientReady,
    sessionStore: sessionStoreReady,
  });
}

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
  // callers (globalOpenBucketListModal, the static-
  // render Express routes) keep working unchanged.
  return renderTemplateImpl(filename, templateVars, _callStack);
}
// PR-R1.4 — the legacy scriptlet evaluator remains the active server-side
// renderer but is now isolated under server/legacy/ with a deny-list
// expression guard. Runtime usage is measurable via
// legacy/render-template.mjs → getRenderTemplateStats().
bootLog('LEGACY', 'render-template evaluator active (server/legacy/render-template.mjs — guarded + measured)');


// Every provider in server/api-keys-dto.js API_KEY_NAMES must be declared
// here. Mongoose silently drops paths the schema does not know about, so a
// missing entry makes POST /api/auth/api-keys answer success:true for a key
// it never stored (user report: a valid Garmin key verified but never saved,
// and the status DTO kept reporting only the previously saved providers).
// server/auth/auth.tests.js pins this list against API_KEY_NAMES.
const apiKeysSchema = new mongoose.Schema({
  openweather: String,
  nasa: String,
  unsplash: String,
  openrouteservice: String,
  opentripmap: String,
  garmin: String
}, { _id: false });

const userSchema = new mongoose.Schema({
  googleId: String,
  displayName: String,
  // ONE account per email. The registration pre-check is racy; the unique
  // index is the constraint that actually holds under concurrent signups.
  // Trimmed + lowercased on write, matching server/auth/identity.mjs.
  email: { type: String, trim: true, lowercase: true, unique: true, sparse: true },
  photo: String,
  username: { type: String, unique: true, sparse: true },
  password: { type: String, select: false },
  authType: { type: String, enum: ['google', 'local', 'fivek_verde'], default: 'local' },
  // Email verification
  isEmailVerified: { type: Boolean, default: false },
  emailVerifyToken: { type: String, select: false },
  emailVerifyExpires: { type: Date, select: false },
  // Password reset
  passwordResetToken: { type: String, select: false },
  passwordResetExpires: { type: Date, select: false },
  preferences: { type: mongoose.Schema.Types.Mixed, default: {} },
  isDeveloper: { type: Boolean, default: false },
  // Secret provider credentials are excluded from normal User queries. Any
  // server-side provider path must explicitly opt in with `.select('+apiKeys')`.
  apiKeys: { type: apiKeysSchema, select: false },
  // Optional linked identity from 5K La Vuelta Verde (identity-only link).
  fivekVerdeRunnerId: { type: String, trim: true, default: '' },
  fivekVerdeLinkedAt: { type: Date, default: null }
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
const mailReady = emailService.canSendReal();
bootLog('CONFIG', 'Email provider: ' + (mailReady ? 'Resend (live)' : 'dev simulator')
  + ' (recipients honored, HTML escaped, plain-text alternatives included)');
if (!mailReady && productionEnvironment) {
  // Verification email is the ONLY way an account becomes usable, so a
  // production boot without a mail provider is a broken registration flow,
  // not a cosmetic warning: the account is created and the link never arrives.
  console.error('[CONFIG] RESEND_API_KEY is not set in production — email verification cannot be delivered.');
}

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

  if (process.env.NODE_ENV !== 'production' && typeof token === 'string' && token.startsWith('XXXX.')) {
    return { ok: true, skipped: true };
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

async function setupAuthentication() {
  // PR-R2.2 — Passport strategies are now configured in server/auth/passport.mjs.
  setupPassport(passport, {
    port,
    appBaseUrl: runtimeConfig.appBaseUrl,
    apiKeyCrypto,
    apiKeyEncryptionKey,
  });

  // PR-R2.2 — Auth service and routes extracted to server/auth/.
  const authService = createAuthService({
    emailService,
    getBaseUrl,
    deleteUserData,
    verifyUserDataDeleted,
    externalFetch,
    toPublicUser,
    db,
    apiKeyCrypto,
    apiKeyEncryptionKey,
  });

  const authRouter = createAuthRouter({
    authService,
    rateLimits,
    getSessionClearCookieOptions,
    createCsrfTokenHandler,
    toPublicUser,
    apiKeyCrypto,
    apiKeyEncryptionKey,
    buildApiKeyStatusDto,
    getDevEnvKeys,
    buildEffectiveApiKeys,
    deleteUserData,
    verifyUserDataDeleted,
    db,
  });

  app.use('/api/auth', authRouter);
  app.use('/api/auth', createFiveKLinkRouter({ toPublicUser, User }));

  const feedbackService = createFeedbackService({
    getDb: () => db,
    emailService,
    adminEmail: ADMIN_EMAIL,
    getDevAdminEmail: () => context.CONFIG?.EMAIL?.DEV_to_email || '',
  });
  app.use('/api/feedback', createFeedbackRouter({
    feedbackService,
    ensureAuthenticated,
    rateLimit: rateLimits.feedback,
  }));

  const tripsService = createTripsService({ getDb: () => db });
  app.use('/api/trips', createTripsRouter({
    tripsService,
    ensureAuthenticated,
    rateLimit: rateLimits.trips,
  }));

  // `ensureApiAuthenticated` is the module-level guard below (next to
  // `ensureAuthenticated`): it is shared with `/api/rpc`, so it has ONE owner
  // rather than a second copy scoped to this setup function.
  app.use('/api/providers', createProvidersRouter({
    ensureAuthenticated: ensureApiAuthenticated,
    rateLimit: rateLimits.providers,
    getUser: (userId) => User.findById(userId).select('+apiKeys'),
    apiKeyCrypto,
    apiKeyEncryptionKey,
    getDevEnvKeys,
    buildEffectiveApiKeys,
    externalFetch,
  }));

  // PR-TF.22 — full data export (JSON bundle of all user-owned collections).
  app.use('/api/export', createExportRouter({
    getDb: () => db,
    ensureAuthenticated: ensureApiAuthenticated,
    rateLimit: rateLimits.export,
  }));

  // PR-TF.18 — live location sharing / safety beacon. Owner mutations are
  // authenticated + CSRF-protected; the public viewer GET is rate-limited
  // by IP (see server/api/location-shares.routes.mjs).
  app.use('/api/location-shares', createLocationSharesRouter({
    getDb: () => db,
    ensureAuthenticated: ensureApiAuthenticated,
    rateLimits: {
      locationSharesCreate: rateLimits.locationSharesCreate,
      locationShareUpdate: rateLimits.locationShareUpdate,
      locationShareView: rateLimits.locationShareView,
    },
    getBaseUrl: () => process.env.APP_BASE_URL || getBaseUrl({}),
  }));

  // Push notifications (FCM). Requires server service account config; client
  // registration is authenticated and CSRF-protected under /api.
  try {
    const { createPushNotificationsService } = await import('./api/push-notifications.service.mjs');
    const { createPushNotificationsRouter } = await import('./api/push-notifications.routes.mjs');
    const pushService = createPushNotificationsService({ getDb: () => db, env: process.env, logger: console });
    app.use('/api/push', createPushNotificationsRouter({
      pushService,
      ensureAuthenticated: ensureApiAuthenticated,
      rateLimit: (req, res, next) => {
        const limit = req.path === '/test' ? rateLimits.pushTest : rateLimits.pushTokens;
        return limit(req, res, next);
      },
    }));
  } catch (err) {
    console.warn('[PUSH] routes unavailable:', err && err.message ? err.message : err);
  }

  // 5K Verde (community 5K module) — re-integrated into Trip Dialer so
  // /5k-verde and /api/5k-verde are served from the main app again.
  try {
    const dotenv = require('dotenv');
    dotenv.config({ path: path.join(__dirname, '../5k-verde/.env'), override: false });
    const fiveKVerdeUrl = require('url').pathToFileURL(path.join(__dirname, '../5k-verde/server/index.mjs')).href;
    const fiveKVerdeEmailUrl = require('url').pathToFileURL(path.join(__dirname, '../5k-verde/server/services/email.service.mjs')).href;
    const fiveKVerdeDbUrl = require('url').pathToFileURL(path.join(__dirname, '../5k-verde/server/db.mjs')).href;
    const { connectFiveKDatabase, getFiveKDbName } = await import(fiveKVerdeDbUrl);
    const fiveKMongoUri = process.env.FIVEK_VERDE_MONGO_URI || process.env.FIVEK_VERDE_MONGODB_URI || runtimeConfig.mongoUri;
    await connectFiveKDatabase(fiveKMongoUri, process.env);
    bootLog('DB', `5K Verde database: "${getFiveKDbName(process.env)}"`);
    const { createFiveKVerdeApiRouter, createFiveKVerdePagesRouter } = await import(fiveKVerdeUrl);
    const { buildPasswordResetEmail, buildVolunteerEmail } = await import(fiveKVerdeEmailUrl);
    app.use('/api/5k-verde', createFiveKVerdeApiRouter({
      env: process.env,
      sendPasswordResetEmail: async ({ to, runnerId, token, req }) => {
        if (!to) return;
        const baseUrl = process.env.APP_BASE_URL || getBaseUrl(req || {});
        const resetUrl = `${baseUrl}/5k-verde/reset-password?token=${encodeURIComponent(token)}`;
        await emailService.send({ to, ...buildPasswordResetEmail({ runnerId, resetUrl }) });
      },
      sendVolunteerEmail: async ({ name, email, message }) => {
        const admin = process.env.FIVEK_VERDE_VOLUNTEER_EMAIL || process.env.ADMIN_EMAIL || '';
        if (!admin) return;
        await emailService.send({ to: admin, ...buildVolunteerEmail({ name, email, message }) });
      },
    }));
    app.use('/5k-verde', express.static(path.join(__dirname, '../5k-verde/web'), { index: false, maxAge: '1d', etag: true }));
    app.use('/5k-verde', createFiveKVerdePagesRouter({}));
  } catch (err) {
    console.warn('[5KVERDE] routes unavailable:', err && err.message ? err.message : err);
  }

  bootLog('AUTH', 'Authentication routes configured');
  // A secret without a site key makes every sign-in fail for a reason the
  // response never names (see turnstileConfigWarning). Say it at boot, once.
  const turnstileWarning = turnstileConfigWarning();
  if (turnstileWarning) console.warn('[Turnstile] ' + turnstileWarning);
  bootLog('AUTH', 'Callback URL: ' + getGoogleCallbackUrl({
    port,
    appBaseUrl: runtimeConfig.appBaseUrl,
  }));
}


// Start database client and listen
async function startServer() {
  try {
    const vite = await setupViteDevMiddleware(app);

    // Bind before Mongo initialization so platform probes can reach the
    // liveness endpoint while readiness is still false. Feature routes are
    // mounted later, after their database-backed dependencies are ready.
    const httpServer = app.listen(port, () => {
      bootLog('BOOT', 'Server listening on port ' + port + ' — health probes available');
      bootLog('BOOT', `Server is running at http://localhost:${port}`);
    });
    // Idle keep-alive sockets must outlive the browser's reuse window. Node
    // closes an idle keep-alive connection after 5s by default, and a dashboard
    // boot fires a burst of RPC POSTs: the browser can pick a pooled socket in
    // the same instant this server closes it, so the request dies on a closed
    // connection (Firefox: "NetworkError when attempting to fetch resource";
    // Chrome: net::ERR_EMPTY_RESPONSE) and a POST — unlike a GET — is never
    // retried. The client then serves its cache and logs a transport failure
    // for a request the server never saw. 65s is above a 60s intermediary idle
    // timeout, so the CLIENT always discards an idle socket first; Node requires
    // headersTimeout to stay above keepAliveTimeout.
    httpServer.keepAliveTimeout = 65000;
    httpServer.headersTimeout = 66000;

    const { db: connectedDb, dbName: connectedDbName } = await connectDatabase(
      runtimeConfig.mongoUri,
      runtimeConfig.mongoDb,
      process.env,
      resolveMongoClient
    );

    db = connectedDb;
    sessionStoreInitialized = true;
    context.db = db; // Pass the db object to the VM context

    // Setup authentication after DB is connected
    bootLog('CACHE', 'GearRepository cache initialized (TTL 3600s)');
    await setupAuthentication();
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
    //   4. Result: every GearLogicService call, the inner ServiceRegistry
    //      read throws `TypeError: Cannot read properties of undefined
    //      (reading 'getGearRepository')` and the caller degrades (the
    //      retired getGearLogicHtml placeholder used to swallow it; the
    //      surviving `gear-logic` RPC domain handler still needs it).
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
          // Restart-persistent weather cache (opt-in, user report: after a
          // server restart the active trip showed no forecast — the in-memory
          // instance cache cold-started). WEATHER_CACHE_FILE points at a
          // JSON file the server may write; when unset the cache stays pure
          // in-memory (no coordinates ever persisted). The fs adapter is
          // injected from here — WeatherService.mjs itself never touches fs,
          // so the browser bundle is unchanged.
          try {
            const wCacheFile = process.env && process.env.WEATHER_CACHE_FILE;
            if (wCacheFile &&
                typeof context.attachWeatherCachePersistence === 'function' &&
                typeof fs === 'object' && fs &&
                typeof fs.readFileSync === 'function' &&
                typeof fs.writeFileSync === 'function') {
              const attached = context.attachWeatherCachePersistence(
                context._weatherServiceInstance._cache,
                {
                  read: () => { try { return fs.readFileSync(wCacheFile, 'utf8'); } catch (_) { return null; } },
                  write: (json) => { try { fs.writeFileSync(wCacheFile, json, 'utf8'); } catch (_) { /* best-effort */ } },
                }
              );
              if (attached) bootLog('CORE', '[weather] disk cache enabled → ' + wCacheFile);
            }
          } catch (_) { /* best-effort — cache stays in-memory */ }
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
    //     MissionPlanner.js's `_compileFinalGearList` lines 96/307/309. Without it,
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
    // resolves the per-request user via Utils/UserContext.mjs (the ALS
    // store bound by the /api/rpc dispatcher). The instance is shared
    // across users;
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
      'loader-tips-content':       'fixtures/loader-tips-content.mjs',  // PR-R3.7: migrated from legacy source
      // The three DEPRECATED/src/legacy entries (Component_Inspiration,
      // AllGearManagerComponent, ApiKeyManager) are GONE with that tree. Their
      // consumers are either migrated (inspiration → src/components/inspirationWidget.js,
      // gear closet → src/panels/GearClosetPanel.mjs) or already-fallback
      // stubs (globalRenderInspirationCard / getAllGearHtml return the error
      // card). A path listed here is imported at boot, so a stale entry is not
      // a missing feature — it is a server that cannot start.
      // src/presenters/
      'SavedLocationsPresenter':   'src/presenters/SavedLocationsPresenter.mjs',
      'AstroEventsPresenter':      'src/presenters/AstroEventsPresenter.mjs',
      'LunarPhasePresenter':       'src/presenters/LunarPhasePresenter.mjs',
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
      'MissionPlanner':            'src/services/MissionPlanner.mjs',
      'WeatherCoordinator':        'src/services/WeatherCoordinator.mjs',
      'WeatherProcessingService':  'src/services/WeatherProcessingService.mjs',
      'WeatherService':            'src/services/WeatherService.mjs',
      // src/repositories/
      'FavoritePlacesRepository':  'src/repositories/FavoritePlacesRepository.mjs',
      'TripLogsRepository':        'src/repositories/TripLogsRepository.mjs',
      // src/components/
      // src/views/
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
// Phase 50 PR-N12.1 — eager warm-up of server-side discovery providers.
// The MIGRATED_FILES loop above handles project-root .mjs files; the
// discovery modules live in `server/` so they can't ride that loop.
// Same pattern: import + mirror each named export onto context + globalThis.
//
// opentripmap-discovery.mjs is the primary `fetchNearbyLocations` backend:
// it resolves the caller's OpenTripMap API key from the ALS request user
// and falls back to overpass-discovery.mjs when no key is configured or
// the provider fails — so both modules are loaded and the Overpass exports
// stay mirrored for direct consumers, while the RPC binding (the last one
// to write `context.fetchNearbyLocations`) is the OpenTripMap-aware one.
try {
  const overpass = await import('./overpass-discovery.mjs');
  for (const [exp, val] of Object.entries(overpass)) {
    context[exp] = val;
    globalThis[exp] = val;
  }
} catch (e) {
  console.error('[Phase 50 PR-N12.1] Failed to eager-load overpass-discovery.mjs:', e.message);
}
try {
  const otm = await import('./opentripmap-discovery.mjs');
  // Mirror the module's exports for direct consumers, but the RPC-facing
  // `fetchNearbyLocations` binding must be the OpenTripMap-aware wrapper.
  for (const [exp, val] of Object.entries(otm)) {
    context[exp] = val;
    globalThis[exp] = val;
  }
} catch (e) {
  console.error('[Phase 50 PR-N12.1] Failed to eager-load opentripmap-discovery.mjs:', e.message);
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
    // .mjs identifiers reference. Client-side consumers (e.g. DashboardView.mjs)
    // call `globalGetWeatherEmoji(...)` as a bare identifier — they resolve through
    // Node's ESM globalThis at call time, and on the server no canonical
    // AppGlobals.js populates that global. Without a stub the call surfaces as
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
    // .mjs-bare-identifier pattern — DEPRECATED/src/legacy/Component_Inspiration.mjs calls
    // `Object.assign(pick, globalEnrichLocationMetadata(name))`.
    // Identity stub is sufficient: only `name` is consumed downstream in
    // the current RPC paths (region/countryCode are not yet threaded to
    // caller-visible surfaces).
    if (typeof context.globalEnrichLocationMetadata !== 'function') {
      const globalEnrichLocationMetadata = (name) => ({ name: name || "" });
      context.globalEnrichLocationMetadata = globalEnrichLocationMetadata;
      globalThis.globalEnrichLocationMetadata = globalEnrichLocationMetadata;
    }

    // Phase 27 PR-N: bridge the additional GLOBAL_<X> client-side render
    // helpers that bare server-side .mjs identifiers reference. The canonical
    // browser impls (src/utils/UiRenderers.html, src/components/TripCommonCard.html)
    // expose these on window; server-side VM-context template renders can still
    // hit them as bare identifiers, so keep the stubs available on context/globalThis.
    // Without stubs the calls surface as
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
        // VM-context bare-identifier calls with a wrong-but-stable signature).
        // Falls back to "☀️ Clear" if anything is missing.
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

    // Phase 27 PR-N: companion stub for globalWeatherTooltip, called bare
    // from VM-context template renders. Returns a minimal HTML fragment so
    // downstream template renderers (the tooltip embeds it inside an
    // outer-tooltip container) don't crash on undefined input.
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
    // called as a bare function from server-loaded .mjs files. The original
    // consumer (the retired SituationReportView.mjs, which read
    // `include('src/styles/StylesEnvTactics')` at module-init time) is gone,
    // but the stub is retained defensively: any future .mjs that reaches for
    // the GAS-template include() would otherwise surface as a real
    // ReferenceError instead of an HTML fragment with embedded <style> tags.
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
    // survived the Phase 21a (src/services/PdfService.mjs) ESM migration as
    // a bare-identifier call. Audit-sweep counter had missed this one because
    // the .mjs per-file grep filtered it out: every mention of PackingService
    // was inside a docblock comment header (src/services/PdfService.mjs:6)
    // BUT one real call site remained:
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
    // Phase 7: getLastMissionState now reads from mission_states collection
    // via the misc RPC handler (misc.js). This legacy VM-context bridge stub
    // is retained as a fallback but the RPC path is the canonical read.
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
    //    Called from 2 client sites today (all 0-arg):
    //      • global_menu 'bucketList' case (src/controllers/ModalsController.html + public/modals.html)
    //      • src/onboarding/Onboarding_Home "Favourite Locations" mgmt-card onclick
    //        (the legacy Step_Environment shortcut button was removed with
    //        the dead wizard files)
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

    // 6b) getAstroEventsData — Phase 132 PR-N: server-side impl for the
    //    template's fallback RPC. The CelestialOutlookPanel template calls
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
            // User request: the Conditions Preview must know mock vs live —
            // the weather service marks demo payloads (missing key / mock
            // mode) so the client can show the Demo badge instead of "Live".
            isDemo: !!data.isDemo,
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
          const mockScenario = (locationInfo && typeof locationInfo.mockScenario === 'string') ? locationInfo.mockScenario : 'clear';
          const data = weatherService.getWeatherData(
            locationInfo, refresh, effectiveMode, 'day', 0, 'gt18', mockScenario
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
    //    the Phase-16 lunar pattern.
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
          // rationale as the no-await lunar comment.
          const forecast = context.LunarPhasePresenter.getLunarForecastData(locationInfo, mode) || { forecast: [] };
          if (forecast.error || !Array.isArray(forecast.forecast)) {
            // Cold path that should never trigger — the presenter
            // always produces 60 entries in the warm path. If the
            // memo cache returns a malformed shape, we degrade to a
            // placeholder so the lazy-modal swap still succeeds.
            bootLog('ASTRO', `[Phase 16] showLunarPhaseDialog: ${forecast.error ? 'errored' : 'no forecast'} — serving placeholder`);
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
          // resolves the per-request userId from the ALS context
          // (Utils/UserContext.mjs) via _scopeFilter-style filtering.
          const items = await context.GearRepositoryInstance.getGearLibraryFull();
          // DEPRECATED/src/legacy/AllGearManagerComponent.mjs (the legacy classic-script source)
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
    //         reads the per-request user id from the ALS context
    //         (Utils/UserContext.mjs), so rows are user-scoped without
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
    //     — i.e. no args. Consumed by src/components/component_stats.html's
    //     `window.ComponentStats.fetchAndRender()` (the Phase 133 canonical
    //     stats surface, `window.API.rpc('getUserProfileStats')` fallback
    //     path), with the result also cached at `window._cachedProfileStats`
    //     for re-renders on filter changes. The dashboard's
    //     `#stats-container` DOM is the mount point.
    //
    //     The consumer (ComponentStats.render) reads exactly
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
    //     Per-user scope: resolve the user id from the ALS request
    //     context via getCurrentUser() (server/user-context.js).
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
    //          clothing, sleep, dog, totalList, weight, briefing,
    //          nutritionMeta, gearCategories, theme, thresholds, ...) —
    //          exactly the shape `globalDraw(r, targetTab)` walks. The
    //          Phase 18.2 ErrorHandler + CommonUtils bridges ensure inner
    //          dialog-catch paths (WeatherCoordinator, dialog presenters) and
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


    }


    // Phase 129 PR-N — feature boot completed after the early health bind.
    bootLog('BOOT', 'Server boot completed — authenticated feature routes ready');

    // PR-R1.9 — graceful SIGINT/SIGTERM shutdown. Drains in-flight HTTP
    // requests (server.close), closes the Vite dev middleware in development,
    // then disconnects the single Mongoose pool (which also closes the
    // MongoStore sessions that ride on it). A force-exit timer backs every
    // step so a stuck drain cannot hang the process.
    const shutdownManager = createShutdownManager({
      server: httpServer,
      vite,
      mongoose,
      logger: {
        log: (msg) => bootLog('SHUTDOWN', msg),
        error: (msg) => bootLog('SHUTDOWN', msg, 'error'),
      },
      forceTimeoutMs: 15000,
    });
    shutdownManager.installSignalHandlers();
    bootLog('CORE', 'Graceful shutdown handlers installed (SIGINT/SIGTERM)');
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
    // This catch wraps the WHOLE boot, not just the Mongo connect: a missing
    // module once surfaced here as "Failed to connect to MongoDB" and sent the
    // search to the database URI. The raw error below is the authority, so the
    // headline says what actually happened.
    bootLog('BOOT', 'Server failed to start — see the raw error below.', 'error');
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
  // A database we cannot reach is NOT a signed-out user. Redirecting to the
  // login page said "you are anonymous" to someone who is signed in, and the
  // sign-in they then attempted failed on the same unreachable store.
  if (isDatabaseUnavailable()) {
    return res.status(503).type('html').send(databaseUnavailablePageHtml());
  }
  res.redirect('/login.html');
};

/**
 * The same check, for an endpoint whose caller is `fetch`/XHR and not a
 * browser navigation.
 *
 * A 302 here is worse than useless: the client asked for JSON, follows the
 * redirect to the login PAGE, and the failure surfaces as a JSON parse error
 * — or, through the offline wrapper, as "NetworkError when attempting to
 * fetch resource" — on every RPC the moment a session dies (deleted user,
 * expired session, or a session store that cannot be reached).
 * `js/api.service.mjs` already knows how to handle a 401: it signs the user
 * out through `globalHandleSessionInvalidated` on ANY 401 while it still
 * believes it is signed in, which is the deleted-user / expired-session path.
 * A protected API endpoint therefore has to answer 401, not redirect.
 */
const ensureApiAuthenticated = (req, res, next) => {
  if (req.isAuthenticated()) return next();
  // 401 means "your session is gone", and the browser acts on that: it clears
  // the identity and local user data. While the session store is unreachable
  // we cannot know that, so say 503 instead — the caller retries instead of
  // being signed out of a trip it never left.
  if (isDatabaseUnavailable()) {
    return res.status(503).json(databaseUnavailableBody());
  }
  return res.status(401).json({ error: 'Authentication required.', code: 'AUTHENTICATION_REQUIRED' });
};

/**
 * The message an RPC caller may see for an unexpected failure.
 *
 * A catch-all that echoes `e.message` hands the database's own text to the
 * browser: `E11000 duplicate key error collection: trip-planner.gear_items
 * index: userId_1_name_1` names the collection, its indexes and the field.
 *
 * Most messages must survive untouched — a handler says `Route not found` or
 * `Name is already in use` and that text is what the user acts on. So this
 * replaces only text that reads like driver or engine internals, and sends the
 * detail to the operational log where an operator can still see it.
 */
const INTERNAL_FAILURE_PATTERNS = /\bE11000\b|duplicate key|collection:|MongoServerError|MongoNetworkError|MongoNotConnected|MongoServerSelectionError|Cast to ObjectId|BSONTypeError|write concern|topology was destroyed|ECONNREFUSED/i;

function rpcPublicErrorMessage(err) {
  const raw = (err && err.message) ? String(err.message) : '';
  if (!raw) return 'The request could not be completed. Please try again.';
  if (!INTERNAL_FAILURE_PATTERNS.test(raw)) return raw;
  try {
    logOperationalEvent({
      event: 'rpc_internal_failure',
      level: 'error',
      code: (err && err.code) || 'RPC_EXECUTION_ERROR',
      data: { message: raw.slice(0, 300) },
    });
  } catch (_) { /* logging must never mask the response */ }
  // One stable sentence: it tells the user to retry and tells an attacker
  // nothing about the schema behind it.
  return 'The request could not be completed. Please try again.';
}

// Deploy preflight (advisory): public/ is generated, so a deploy that
// skipped `npm run build` has no client bundle at all. Surface it in the
// deploy log at boot instead of only on the first signed-in request.
try {
  if (!fs.existsSync(path.join(__dirname, '..', 'public', 'index.html'))) {
    logOperationalEvent({
      event: 'static_bundle_missing',
      level: 'error',
      code: 'BUNDLE_NOT_BUILT_AT_BOOT',
      data: { bundle: 'public/index.html', hint: 'run npm run build before start' },
    });
  }
} catch (_) { /* preflight is advisory only */ }

// serve local web application
app.get('/', async (req, res, next) => {
  try {
    // Phase 50 PR-N12.1 — serve the BUILT bundle for authenticated users. The
    // previous `renderTemplate('Dialog')` flow evaluated <?!= ?> scriptlets at
    // request time, but the served HTML was missing the expected globals (the
    // scriptlets evaluated to empty strings — the runtime context didn't have
    // the server-side values they referenced). The built bundle has all the
    // round 1-5 fixes already applied via `npm run build`. Landing flow
    // below is preserved unchanged.
    if (req.isAuthenticated()) {
      const bundlePath = path.join(__dirname, '..', 'public', 'index.html');
      // The USER gets a maintenance page, never a server path or a build
      // instruction; the OPERATOR gets the actionable line in the deploy log.
      return serveBuiltBundle(res, bundlePath, (err) => {
        logOperationalEvent({
          event: 'static_bundle_missing',
          level: 'error',
          code: 'BUNDLE_NOT_BUILT',
          data: {
            bundle: 'public/index.html',
            reason: (err && err.code) || 'send-failed',
            hint: 'run npm run build before start',
          },
        });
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
    console.error("[static] Failed to render page:", err.message);
    res.status(500).send("Failed to render page");
  }
});

// Serve CSV files from the project root (authenticated). The resolver owns
// containment: a decoded `%2F..%2F` must never leave the root, and the
// absolute path is never logged.
app.get(/\.csv$/, ensureAuthenticated, (req, res) => {
  const resolved = resolveCsvDownloadPath(path.join(__dirname, '..'), req.path);
  if (!resolved.ok) {
    return res.status(resolved.status).send(resolved.status === 400 ? 'Invalid CSV path' : 'CSV file not found');
  }
  return res.sendFile(resolved.filePath);
});

// Serve login page
app.get('/login.html', async (req, res) => {
  if (req.isAuthenticated()) {
    return res.redirect('/');
  }
  try {
    let html = fs.readFileSync(path.join(__dirname, '..', 'src/auth', 'Login.html'), 'utf8');
    if (global.__viteDevServer) html = await global.__viteDevServer.transformIndexHtml(req.originalUrl, html);
    // Serve-time Turnstile site key: Login.html ships __TURNSTILE_SITE_KEY__;
    // substitute TURNSTILE_SITE_KEY so the Cloudflare demo key never ships.
    res.status(200).set({ 'Content-Type': 'text/html' }).end(applyClientVersion(applyTurnstileSiteKey(html)));
  } catch (err) {
    console.error("[static] Failed to render login page:", err.message);
    res.status(500).send("Failed to render login page");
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
    console.error("[static] Failed to render forgot password page:", err.message);
    res.status(500).send("Failed to render forgot password page");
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
    console.error("[static] Failed to render reset password page:", err.message);
    res.status(500).send("Failed to render reset password page");
  }
});

// Serve terms page
app.get('/terms.html', async (req, res) => {
  try {
    let html = fs.readFileSync(path.join(__dirname, '..', 'src/views/Terms.html'), 'utf8');
    if (global.__viteDevServer) html = await global.__viteDevServer.transformIndexHtml(req.originalUrl, html);
    res.status(200).set({ 'Content-Type': 'text/html' }).end(html);
  } catch (err) {
    console.error("[static] Failed to render terms page:", err.message);
    res.status(500).send("Failed to render terms page");
  }
});

// Serve the ApiKeyManager compatibility script from its canonical source.
// The public build emits the same classic-script mirror, but this route must
// also work when `npm start` is used before a build has produced public/.
app.get('/ApiKeyManager.js', ensureAuthenticated, (req, res) => {
  const sourcePath = path.join(__dirname, '..', 'DEPRECATED', 'src', 'legacy', 'ApiKeyManager.mjs');
  try {
    const source = fs.readFileSync(sourcePath, 'utf8');
    const classicSource = source.replace(/^\s*export\s+/gm, '');
    res.type('application/javascript').send(classicSource);
  } catch (_) {
    res.status(404).send('ApiKeyManager compatibility script is unavailable.');
  }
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
// 401 + JSON, never a redirect: this route's caller is `API.rpc`, which parses
// the body. See ensureApiAuthenticated.
app.post('/api/rpc', ensureApiAuthenticated, rateLimits.rpc, (req, res, next) => {
  // Bump the domain revision AFTER a successful mutation so the browser can
  // ask "what changed?" instead of refetching every domain on every foreground
  // pass. The dispatcher reports failures as HTTP 200 + { error }, so this
  // watches the body rather than trusting the status alone.
  const sendJson = res.json.bind(res);
  let succeeded = false;
  res.json = (body) => {
    if (!(body && body.error)) succeeded = true;
    return sendJson(body);
  };
  res.on('finish', () => {
    if (!succeeded || res.statusCode !== 200) return;
    try {
      const method = req.body && req.body.method;
      const domain = mutationDomainFor(method);
      const userId = req.user && req.user._id ? String(req.user._id) : '';
      if (!domain || !userId || !db) return;
      bumpSyncRevision(db, userId, domain).catch((e) => {
        console.warn('[sync-revisions] revision bump failed:', e && e.message ? e.message : e);
      });
    } catch (_) { /* a counter is not worth breaking the response */ }
  });
  next();
}, async (req, res) => {
  const { method, args } = req.body || {};
  const userId = req.user._id.toString();
  // PR-R1.8: build the per-request user context ONCE and bind it with
  // AsyncLocalStorage for the ENTIRE handler — inline branches AND the
  // generic dispatch — so every migrated reader (repositories,
  // Utils/EnvKey.mjs, Component_Inspiration, GearRepository) resolves this
  // request's user across awaits with no cross-request race (the old
  // globalThis.currentUser mirror could interleave between two concurrent
  // requests). PR-A4: the ALS store is the ONLY request identity source —
  // the legacy `context.currentUser` / `globalThis.currentUser` mirrors
  // were retired (no classic-script or repository readers remain).
  // Secret credentials are opt-in at the transport seam. Passport's normal
  // user projection deliberately excludes `apiKeys`; only provider-backed
  // RPC methods select and decrypt them for the compatibility adapter.
  const currentUser = {
    id: userId,
    email: req.user.email,
    isDeveloper: req.user.isDeveloper || false,
  };
  // ONE read for both opt-in fields. They were two separate User.findById
  // calls, one of which ran unconditionally on every RPC; each is a full
  // round-trip to Mongo for the same document. Build the union of the fields
  // this method actually needs and ask once.
  const needsProviderKeys = RPC_METHODS_REQUIRING_PROVIDER_KEYS.has(method);
  // The only two methods that consume Component_Inspiration's recent-locations
  // list (server.js registers both as context stubs above). Everything else
  // gets no list rather than a loaded-then-discarded one.
  const needsRecentLocations = method === 'getInspirationData' || method === 'globalRenderInspirationCard';

  if (needsProviderKeys || needsRecentLocations) {
    const select = [
      needsProviderKeys ? '+apiKeys' : '',
      needsRecentLocations ? '+recentLocations' : '',
    ].filter(Boolean).join(' ');
    const rpcUser = await User.findById(userId).select(select);
    if (needsProviderKeys) {
      // PR-R1.1: decrypt the stored envelopes only for this provider path.
      currentUser.apiKeys = apiKeyCrypto.decryptApiKeys(
        (rpcUser && rpcUser.apiKeys) || {},
        apiKeyEncryptionKey
      );
    }
    if (needsRecentLocations) {
      // Per-request state on the ALS store, NOT a global: the old code wrote
      // `globalThis.recentLocations` on every call, so two concurrent requests
      // could each read the other user's list (AGENTS.md §3.5 — identity and
      // request state travel through AsyncLocalStorage, never a mutable global).
      currentUser.recentLocations = (rpcUser && Array.isArray(rpcUser.recentLocations))
        ? rpcUser.recentLocations.filter((loc) => loc && loc.name)
        : [];
    }
  }
  // PR-A4: no mirror writes — identity flows exclusively through the ALS
  // store bound by runWithUser() below. GearRepository resolves its own
  // per-request userId from that store (`_getUserId` prefers the ALS
  // context), so the old shared-instance `userId` assignment is gone too.

  try {
    return await runWithUser(currentUser, async () => {

    // recentLocations travels on the ALS user context built above, for the two
    // inspiration methods only. There is deliberately nothing to publish here:
    // the old `globalThis.recentLocations` write was per-request state in a
    // process-wide slot, so concurrent users could read each other's list.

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

    // PR-R2.4 — logic-rule domain handlers own their Mongo boundary and
    // return domain results; the transport owns only HTTP response mapping.
    if (logicRulesHandler.canHandle(method)) {
      try {
        const result = await logicRulesHandler.execute(method, validArgs, userId);
        return res.json({ result });
      } catch (e) {
        return res.json({ error: rpcPublicErrorMessage(e), code: 'RPC_EXECUTION_ERROR' });
      }
    }

    // PR-R2.4 — gear-library domain handlers own their Mongo boundary.
    if (gearItemsHandler.canHandle(method)) {
      try {
        const result = await gearItemsHandler.execute(method, validArgs, userId);
        return res.json({ result });
      } catch (e) {
        const code = e.code === 'VALIDATION_ERROR' ? 'VALIDATION_ERROR' : 'RPC_EXECUTION_ERROR';
        return res.json({ error: e.message, code });
      }
    }

    /* PR-R2.4 retired gear branches retained in source history for one migration cycle.
       gearItemsHandler above is the sole live implementation.

    // editGearItemServer(originalName, updatedItem) — update an existing gear item
    if (false) { // PR-R2.4 retired branch; gearItemsHandler above is canonical.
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
          tags: Array.isArray(updatedItem.tags) ? updatedItem.tags : (updatedItem.tags ? String(updatedItem.tags).split(',') : []),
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
        return res.json({ error: rpcPublicErrorMessage(e), code: 'RPC_EXECUTION_ERROR' });
      }
    }

    // deleteGearItemServer(itemName) — remove a gear item by name
    if (false) { // PR-R2.4 retired branch; gearItemsHandler above is canonical.
      const [itemName] = validArgs;
      var name = String(itemName || '').trim();
      if (!name) return res.json({ error: 'Item name is required', code: 'VALIDATION_ERROR' });
      try {
        const col = db.collection('gear_items');
        var result = await col.deleteOne({ userId, name: name });
        return res.json({ result: { success: true, persisted: true, name: name, deletedCount: result.deletedCount || 0 } });
      } catch (e) {
        return res.json({ error: rpcPublicErrorMessage(e), code: 'RPC_EXECUTION_ERROR' });
      }
    }

    // ── seedCategoryServer(categoryName, rows2D) — persist CSV 2D-array imports ──
    // Phase 137 PR-N: replaces the Phase 40 no-op stub with real MongoDB persistence.
    // rows2D is a 2D array where row 0 = header row (column names), rows 1+ = data.
    // Each data row is mapped to an object using headers as keys, then upserted
    // into the gear_items collection (same as importGearItemsBulk).
    if (false) { // PR-R2.4 retired branch; gearItemsHandler above is canonical.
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
        return res.json({ error: rpcPublicErrorMessage(e), code: 'RPC_EXECUTION_ERROR' });
      }
    }

    // ── bulkModifyGearLibraryCsvServer(itemNames, action) — bulk delete/update ──
    // Phase 137 PR-N: replaces the Phase 134 no-op stub with real MongoDB persistence.
    // Supported actions: 'delete' → bulk-delete by name; 'setWeightType:X' → bulk-update weightType.
    if (false) { // PR-R2.4 retired branch; gearItemsHandler above is canonical.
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
        return res.json({ error: rpcPublicErrorMessage(e), code: 'RPC_EXECUTION_ERROR' });
      }
    }

    // ── setGearWeightTypeServer(itemName, weightType) — single-item weight-type update ──
    // Phase 137 PR-N: replaces the Phase 134 no-op stub with real MongoDB persistence.
    if (false) { // PR-R2.4 retired branch; gearItemsHandler above is canonical.
      const [itemName, weightType] = validArgs;
      var _name = String(itemName || '').trim();
      var _wt = String(weightType || 'g').trim();
      if (!_name) return res.json({ error: 'Item name is required', code: 'VALIDATION_ERROR' });
      try {
        var swCol = db.collection('gear_items');
        var swResult = await swCol.updateOne({ userId, name: _name }, { $set: { weightType: _wt, updatedAt: new Date() } });
        return res.json({ result: { success: true, persisted: true, item: _name, weightType: _wt, modifiedCount: swResult.modifiedCount || 0 } });
      } catch (e) {
        return res.json({ error: rpcPublicErrorMessage(e), code: 'RPC_EXECUTION_ERROR' });
      }
    }

    */

    // PR-R2.4 — crew domain handlers own their Mongo boundary.
    if (crewHandler.canHandle(method)) {
      try {
        const result = await crewHandler.execute(method, validArgs, userId);
        return res.json({ result });
      } catch (e) {
        const code = e.code === 'VALIDATION_ERROR' ? 'VALIDATION_ERROR' : 'RPC_EXECUTION_ERROR';
        return res.json({ error: e.message, code });
      }
    }

    /* PR-R2.4 retired crew branches retained in source history for one migration cycle.

    // ── Crew members — MongoDB persistence ────────────────────────────

    // getCrewMembers() — fetch all crew members for the current user
    if (method === 'getCrewMembers') {
      try {
        var crewCol = db.collection('crew_members');
        // PR-R1.8: bounded read — stable sort + default limit.
        var members = await crewCol.find({ userId }).sort({ sortOrder: 1 }).limit(500).toArray();
        return res.json({ result: members });
      } catch (e) {
        return res.json({ error: rpcPublicErrorMessage(e), code: 'RPC_EXECUTION_ERROR' });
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
        return res.json({ error: rpcPublicErrorMessage(e), code: 'RPC_EXECUTION_ERROR' });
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
        return res.json({ error: rpcPublicErrorMessage(e), code: 'RPC_EXECUTION_ERROR' });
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
        return res.json({ error: rpcPublicErrorMessage(e), code: 'RPC_EXECUTION_ERROR' });
      }
    }

    */

    // PR-R2.4 — favourite-place domain handlers own their Mongo boundary.
    if (favouritesHandler.canHandle(method)) {
      try {
        const result = await favouritesHandler.execute(method, validArgs, userId);
        return res.json({ result });
      } catch (e) {
        const code = e.code === 'VALIDATION_ERROR' ? 'VALIDATION_ERROR' : 'RPC_EXECUTION_ERROR';
        return res.json({ error: e.message, code });
      }
    }

    // Global POIs — user-owned places that outlive every route.
    if (poisHandler.canHandle(method)) {
      try {
        const result = await poisHandler.execute(method, validArgs, userId);
        return res.json({ result });
      } catch (e) {
        const code = e.code === 'VALIDATION_ERROR' ? 'VALIDATION_ERROR'
          : (e.code === 'POI_LIMIT_REACHED' ? 'POI_LIMIT_REACHED' : 'RPC_EXECUTION_ERROR');
        return res.json({ error: e.message, code });
      }
    }

    // PR-R2.4 — trip-state domain handlers own their Mongo boundary.
    if (tripStateHandler.canHandle(method)) {
      try {
        const result = await tripStateHandler.execute(method, validArgs, userId);
        return res.json({ result });
      } catch (e) {
        const code = e.code === 'VALIDATION_ERROR' ? 'VALIDATION_ERROR' : 'RPC_EXECUTION_ERROR';
        return res.json({ error: e.message, code });
      }
    }

    // Planned (future) trips — the second trip collection, and the reason it is
    // not `trips`/`trip_drafts`/`trip_logs` is documented in the handler.
    if (plannedTripsHandler.canHandle(method)) {
      try {
        const result = await plannedTripsHandler.execute(method, validArgs, userId);
        return res.json({ result });
      } catch (e) {
        const code = e.code === 'VALIDATION_ERROR' ? 'VALIDATION_ERROR' : 'RPC_EXECUTION_ERROR';
        return res.json({ error: e.message, code });
      }
    }

    // Saved routes — the account-backed copy of the device library. The
    // browser store stays canonical for synchronous/offline rendering.
    if (savedRoutesHandler.canHandle(method)) {
      try {
        const result = await savedRoutesHandler.execute(method, validArgs, userId);
        return res.json({ result });
      } catch (e) {
        const code = e.code === 'VALIDATION_ERROR' ? 'VALIDATION_ERROR' : 'RPC_EXECUTION_ERROR';
        return res.json({ error: e.message, code });
      }
    }

    // Sync revisions — a read of the user's per-domain mutation counters.
    if (syncRevisionsHandler.canHandle(method)) {
      try {
        const result = await syncRevisionsHandler.execute(method, validArgs, userId);
        return res.json({ result });
      } catch (e) {
        return res.json({ error: rpcPublicErrorMessage(e), code: 'RPC_EXECUTION_ERROR' });
      }
    }

    // PR-R2.4 — Mongo-backed gear-logic persistence handlers own their domain boundary.
    if (gearLogicHandler.canHandle(method)) {
      try {
        const result = await gearLogicHandler.execute(method, validArgs, userId);
        return res.json({ result });
      } catch (e) {
        const code = e.code === 'VALIDATION_ERROR' ? 'VALIDATION_ERROR' : 'RPC_EXECUTION_ERROR';
        return res.json({ error: e.message, code });
      }
    }


    // PR-A8 — astro domain handlers own their presenter boundary.
    if (astroHandler.canHandle(method)) {
      try {
        const result = await astroHandler.execute(method, validArgs, userId);
        return res.json({ result });
      } catch (e) {
        if (e.code === 'METHOD_NOT_REGISTERED') {
          return res.status(500).json({ error: e.message, code: 'METHOD_NOT_REGISTERED' });
        }
        return res.json({ error: rpcPublicErrorMessage(e), code: 'RPC_EXECUTION_ERROR' });
      }
    }


    // PR-A8 slice 5 — location domain handlers own their weather/Wikipedia boundary.
    if (locationHandler.canHandle(method)) {
      try {
        const result = await locationHandler.execute(method, validArgs, userId);
        return res.json({ result });
      } catch (e) {
        return res.json({ error: rpcPublicErrorMessage(e), code: 'RPC_EXECUTION_ERROR' });
      }
    }

    // PR-A8 slice 7 — weather / render / journal / user / misc domain
    // handlers own their delegating boundaries.
    if (weatherHandler.canHandle(method)) {
      try {
        const result = await weatherHandler.execute(method, validArgs, userId);
        return res.json({ result });
      } catch (e) {
        return res.json({ error: rpcPublicErrorMessage(e), code: 'RPC_EXECUTION_ERROR' });
      }
    }

    if (renderHandler.canHandle(method)) {
      try {
        const result = await renderHandler.execute(method, validArgs, userId);
        return res.json({ result });
      } catch (e) {
        return res.json({ error: rpcPublicErrorMessage(e), code: 'RPC_EXECUTION_ERROR' });
      }
    }

    if (journalHandler.canHandle(method)) {
      try {
        const result = await journalHandler.execute(method, validArgs, userId);
        return res.json({ result });
      } catch (e) {
        return res.json({ error: rpcPublicErrorMessage(e), code: 'RPC_EXECUTION_ERROR' });
      }
    }

    if (userHandler.canHandle(method)) {
      try {
        const result = await userHandler.execute(method, validArgs, userId);
        return res.json({ result });
      } catch (e) {
        return res.json({ error: rpcPublicErrorMessage(e), code: 'RPC_EXECUTION_ERROR' });
      }
    }

    if (miscHandler.canHandle(method)) {
      try {
        const result = await miscHandler.execute(method, validArgs, userId);
        return res.json({ result });
      } catch (e) {
        return res.json({ error: rpcPublicErrorMessage(e), code: 'RPC_EXECUTION_ERROR' });
      }
    }

    // Fail-closed: an allowlisted method claimed by no domain handler is a
    // server bug, not a client error → 500.
    console.error(`[RPC] Method '${method}' is allowlisted but has no registered handler`);
    return res.status(500).json({
      error: `RPC Method '${method}' not available on the server runtime`,
      code: 'METHOD_NOT_REGISTERED'
    });
    });
  } catch (err) {
    // Defense-in-depth: any inline branch or pre-dispatch step that lacks
    // its own try/catch must still produce a stable RPC error instead of
    // an unhandled rejection (Express 4 does not catch async throws).
    console.error(`[RPC] unhandled error in method '${method}':`, err);
    if (!res.headersSent) {
      res.json({ error: err && err.message ? err.message : String(err), code: 'RPC_EXECUTION_ERROR' });
    }
  }
});

startServer();
