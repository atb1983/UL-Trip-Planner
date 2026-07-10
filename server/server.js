require('dotenv').config();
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
const vm = require('vm');
const { execFileSync } = require('child_process');
const crypto = require('crypto');
const { Resend } = require('resend');
const { rpcSchemas } = require('./rpc-schemas');

// Phase 1D: GAS-to-Express migration. The legacy code built a GAS
// emulation environment via `vm.createContext({...})` with 8 hard-coded
// GAS globals (PropertiesService, CacheService, etc.). That block has
// been extracted into `server/gas-shim.js`, which attaches the same 8
// globals to BOTH `globalThis` (so ESM modules loaded via
// `await import()` can find them) AND a returned `context` object
// (so classic scripts loaded via `vm.runInContext()` can find them).
// We still need `vm` for the `renderTemplate()` function below, which
// evaluates `<?!= expr ?>` scriptlet tags via the VM (Phase 1E/1F
// will replace that with a client-side state-injection pattern).
const { context: shimContext, installHtmlServiceBackend } = require('./gas-shim');

const app = express();

const { MongoStore } = require('connect-mongo');

const uri = process.env.MONGO_URI;
if (!uri) {
  console.error("Error: MONGO_URI is not defined in the environment variables.");
  process.exit(1);
}

// Initialize MongoClient
const client = new MongoClient(uri, {
  serverApi: {
    version: ServerApiVersion.v1,
    strict: true,
    deprecationErrors: true,
  }
});

app.use(session({
  secret: process.env.SESSION_SECRET || 'a-secure-secret-for-development',
  resave: false,
  saveUninitialized: false,
  store: MongoStore.create({
    clientPromise: client.connect(),
    dbName: process.env.MONGO_DB || 'trip-planner',
    ttl: 14 * 24 * 60 * 60 // 14 days
  }),
  cookie: {
    maxAge: 30 * 24 * 60 * 60 * 1000 // 30 days
  }
}));

const port = process.env.PORT || 3000;

// Middleware
app.use(express.json({ limit: '15mb' }));
app.use('/assets', express.static(path.join(__dirname, '..', 'assets')));
app.use('/js', express.static(path.join(__dirname, '..', 'public/js')));
app.use('/fixtures', express.static(path.join(__dirname, '..', 'fixtures')));
// Fragments (3 lazy-loaded components: logic-tuner, all-gear-manager,
// map-view) are emitted to public/fragments/ by vite.config.mjs's
// fragmentsEmitPlugin and fetched by Client_Modals.html's FragmentLoader
// as `/fragments/<id>.html`. Vite's dev middleware doesn't serve them
// (publicDir: false), so we mount them here for both dev (Vite 404s
// → falls through to express) and production. The 1-year immutable
// cache is safe because the build rewrites the file on every deploy —
// fragments are static build artifacts, not source.
app.use('/fragments', express.static(
  path.join(__dirname, '..', 'public', 'fragments'),
  { maxAge: '1y', immutable: true }
));

// Passport (Auth) Middleware
app.use(passport.initialize());
app.use(passport.session());

let db;

// 1. Google Apps Script emulation environment (VM Context)
// Phase 1D: the GAS globals (PropertiesService, CacheService, etc.)
// are no longer inlined here. They're attached by `server/gas-shim.js`
// (required at the top of this file), which provides:
//   - globalThis.X → for ESM modules loaded via `await import()`
//   - shimContext.X → for classic scripts loaded via `vm.runInContext()`
// We wrap shimContext in `vm.createContext()` so the remaining ~35
// classic-script root files (AppGlobals.js, MissionPlanner.js, etc.)
// can still be evaluated with the same semantics as before.
const context = vm.createContext(shimContext);

// Load and evaluate Google Apps Script backend files into VM context
function loadScripts() {
  const files = fs.readdirSync(path.join(__dirname, '..'));

  // Sort files to make sure dependency config/theme files load first.
  //
  // The exclusion list holds files that must NOT be evaluated in the GAS
  // VM context. Categories:
  //   1. Server-only files (server.js itself, anything in server/).
  //   2. Browser-only files that reference window/document/fetch — they
  //      would throw ReferenceError if loaded server-side.
  //      (login.js / forgot.js / reset.js are leftover client-side
  //      scripts that predate the inline JS in the corresponding
  //      *Password.html / Login.html pages; the HTML files no longer
  //      reference them, but we keep them on disk and just skip them
  //      here so a future refactor doesn't accidentally re-introduce
  //      the ReferenceError.)
  //   3. Unit-test files are excluded at the filter stage below by a
  //      wildcard regex. Both naming conventions present in the repo
  //      are matched: `*.tests.js` (dot-separated, case-insensitive)
  //      AND `*Tests.js` (PascalCase suffix — e.g.
  //      MissionWindowServiceTests.js, which has no preceding dot
  //      before the test suffix). They are standalone Node runnables
  //      invoked by `npm test`: they call CJS `require('fs')` /
  //      `require('vm')` at top level and reference test-only globals
  //      like `SimpleTester`. The try/catch in the VM loop below logs
  //      `console.warn` per failed file and continues with the next,
  //      leaving a partially-evaluated VM context if a downstream
  //      script depends on the failed file's helpers. Safer to skip
  //      the whole family than to maintain an explicit allowlist —
  //      `npm test` is the canonical entry point.
  // Phase 1D: the first 3 entries in `order` have been migrated to
  // ESM and are now loaded via `await import()` in startServer()
  // (see the ESM_LOADED_VIA_DYNAMIC_IMPORT set below). They are
  // excluded from the classic-script VM loop so the VM doesn't try
  // to redeclare THEME / TYPOGRAPHY / EnvironmentUtils. Config.js is
  // still loaded as a classic script (it references THEME via the
  // VM context, which is populated by the ESM import above).
  //
  // Phase 4: GearRepository.js is excluded too — it migrated to
  // GearRepository.mjs (native MongoDB driver, async). It now lives
  // on `context.GearRepositoryInstance` (set in startServer()), and
  // AppGlobals.js's `ServiceRegistry.getGearRepository()` returns
  // that instance instead of constructing one locally. The legacy
  // `UrlFetchApp.fetch('/action/findOne')` chain (and the
  // `scripts/query-db.js` child-process proxy in gas-shim.js) is
  // therefore no longer reachable from the VM.
  const order = ['Theme.js', 'Config.js', 'EnvironmentUtils.js', 'Typography.js'];
  // Phase 1D: the old classic-script versions of these 3 files are
  // kept around for the BROWSER (which still loads them as
  // `<script src="Theme.js">` etc.) but must NOT be evaluated in the
  // VM — the ESM versions are loaded via `await import()` in
  // startServer() and assigned to the VM context. Loading both
  // would throw `Identifier 'THEME' has already been declared`.
  const excluded = new Set([
    'server.js',
    'LiveEditor.js',
    'ApiKeyManager.js',
    'PluginsPresenter.js',
    'UIController.js',
    'Theme.js',          // Phase 1D: migrated to Theme.mjs
    'Typography.js',     // Phase 1D: migrated to Typography.mjs
    'EnvironmentUtils.js', // Phase 1D: migrated to EnvironmentUtils.mjs
    'Config.js',         // Phase 2: migrated to Config.mjs (server-side)
    'GearRepository.js', // Phase 4: migrated to GearRepository.mjs (server-side)
    // Phase 5: classic-script files migrated to .mjs (Full Sweep batch 1).
    // Server.js's startServer() now imports each .mjs and mirrors its top-
    // level exports onto both the VM's `context` and `globalThis`, so the
    // remaining classic scripts (AppGlobals.js, MissionPlanner.js, etc.)
    // keep reading the same bare identifiers. The classic .js copies stay
    // on disk for now (so `node -c` on the old files still parses if
    // someone wants to read them) but the VM no longer evaluates them.
    'SavedLocationsPresenter.js',     // → SavedLocationsPresenter.mjs
    'LogisticsEvaluator.js',          // → LogisticsEvaluator.mjs
    'loader-tips-content.js',         // → loader-tips-content.mjs
    'PayloadOptimizationService.js',  // → PayloadOptimizationService.mjs
    'FavoritePlacesRepository.js',    // → FavoritePlacesRepository.mjs
    'TripLogsRepository.js',          // → TripLogsRepository.mjs
    'AstroEventsService.js',          // → AstroEventsService.mjs
    'Component_Inspiration.js',      // → Component_Inspiration.mjs
    'NutritionService.js',            // → NutritionService.mjs
    'MissionWindowService.js',        // → MissionWindowService.mjs
    'VisualizationService.js',        // → VisualizationService.mjs
    // Phase 6: classic-script files migrated to .mjs (Full Sweep batch 2).
    // Same bridge pattern as batch 1: each .mjs is imported in startServer()
    // and its top-level exports are mirrored onto context + globalThis so the
    // remaining classic scripts (MissionPlanner.js, GearLogicService.js, etc.)
    // keep reading the same bare identifiers.
    'TacticalWindowEvaluator.js',     // → TacticalWindowEvaluator.mjs
    'AstroEventsPresenter.js',        // → AstroEventsPresenter.mjs      'LunarPhasePresenter.js',         // → LunarPhasePresenter.mjs
      // Phase 20: GearLogicService.js deleted (zero browser consumers — it
      // was pure server-side). Re-added to the VM `excluded` set
      // defensively: a stale branch restore of the classic .js would
      // re-introduce the top-level `const GearLogicService = {...}` and
      // throw "Identifier 'GearLogicService' has already been declared"
      // at boot since the MIGRATED_FILES loop below mirrors the .mjs
      // version onto context first.
      'GearLogicService.js',
      // Phase 21a: Global_PDF_Service classic .js → .mjs. The .js stays
      // on disk in "defensive-excluded" state (no filesystem readers
      // today, but the pattern is byte-identical to the other Phase
      // 5/6 migrations: classic .js preserved for byte-comparability,
      // VM no longer evaluates it because the .mjs is the canonical).
      'Global_PDF_Service.js',      // → Global_PDF_Service.mjs
      // Phase 21b: AdviceEngine classic .js → .mjs. Contains 3 named
      // exports (WarningService, AdviceModules, getTripAdvice) +
      // 2 module-scoped helpers (resolveColorKey, getRandomULTip kept
      // private to avoid polluting globalThis — they're only used
      // internally by WarningService.getTripInsights / getRandomULTip).
      // The advice-content.tests.js file consumes AdviceEngine.js via
      // `fs.readFileSync(path.join(PROJECT_ROOT, 'AdviceEngine.js'))`
      // (line 35 of advice-content.tests.js — same path-join
      // regression class as Component_Inspiration.tests.js was for
      // Phase 5). Keeping the .js on disk preserves the test fixture;
      // the .mjs is the new canonical for the VM loop.
      'AdviceEngine.js',            // → AdviceEngine.mjs
      // Phase 21c: JournalService classic .js → .mjs. Bare-identifier
      // consumer set: `TripLogsRepository` (Phase 5 .mjs, mirrored
      // via MIGRATED_FILES), `globalThis.db` (set in startServer),
      // `UrlFetchApp` + `PropertiesService` + `HtmlService` (gas-shim).
      // All resolved at CALL-time inside method bodies, so module
      // evaluation is safe even though the gas-shim globals aren't
      // "themselves" attached until just before loadScripts().
      'JournalService.js',          // → JournalService.mjs
      // Phase 21d: AstroEvaluator classic .js → .mjs. Bare-identifier
      // consumer set: `SkyTimelineUI` (classic script, populated on
      // globalThis by loadScripts AFTER the MIGRATED_FILES loop), and
      // `globalGetWeatherEmoji` (auto-injected by serve-build.html's
      // ResolvedConfig bridge — see vite.config.mjs's globalsPlugin).
      // Both reads are inside AstroEvaluator.prepare()'s method body,
      // so resolution happens at CALL time (after loadScripts has
      // populated globalThis.SkyTimelineUI) rather than at module-
      // evaluation time (when SkyTimelineUI would still be undefined).
      'AstroEvaluator.js',          // → AstroEvaluator.mjs
      // Phase 22: Server-side service modules migrated classic .js ➔ .mjs
      // (single atomic phase covering all remaining root-level classic-
      // script server-side modules — the final sweep). Pattern: same
      // as Phases 5/6/20/21: .mjs is the canonical; classic .js is kept
      // on disk in defensive-excluded state. The MIGRATED_FILES loop
      // below mirrors each .mjs's named export(s) onto context +
      // globalThis so any other .mjs file can use them via bare
      // globalThis reads AND any future undiscovered classic-script
      // caller would still find them on context (defensive against
      // the Phase-17 audit-miss class). Bare-identifier consumers for
      // each: AllGearManagerComponent→none (pure render fn),
      // ApiKeyManager→window.ApiKeyManager (browser-only — already
      // excluded pre-Phase-22), GearLogicManagerComponent→APP_CONSTANTS,
      // MissionPlanner→MissionWindowService (Phase 5 .mjs),
      // ServiceRegistry (Phase 18 bridge), CommonUtils (Phase 18.2
      // bridge), WarningService (Phase 21b .mjs, mirrored as
      // globalThis.WarningService via the same loop), AstroEventsService,
      // WeatherInteractor, EnvironmentUtils, etc. — all resolved at
      // CALL time inside method bodies (not at module evaluation time),
      // so the order in which loadScripts() runs vs the MIGRATED_FILES
      // loop completes is irrelevant.
      //
      // ApiKeyManager.js + PluginsPresenter.js were ALREADY in the
      // excluded Set before Phase 22 (they reference `window.*` for
      // browser exposure, were excluded pre-GAS-removal so the VM
      // didn't try to evaluate them). Phase 22 adds the .mjs as the
      // canonical and leaves the old excluded entries in place —
      // they're harmless duplicates of the new commented entries
      // below (Set dedup makes them a single skip-rule either way).
      'AllGearManagerComponent.js',
      'GearLogicManagerComponent.js',
      'MissionPlanner.js',
      'SituationReportPresenter.js',
      'SituationReportView.js',
      'SkyTimelineUI.js',
      'WeatherCoordinator.js',
      'WeatherProcessingService.js',
      'WeatherService.js',
    // Browser-only client config — uses `window` to expose UNIFIED_ACTIVITIES
    // / UNIFIED_TEMP_RANGES / MAP_CONFIG / getTempStyles to the client. The
    // file MIRRORS the MAP_CONFIG block in Config.js (see its header
    // comment), so loading both into the server VM context throws
    // "Identifier 'MAP_CONFIG' has already been declared" at server start.
    // The server uses Config.js (it has the GAS-only PropertiesService bits
    // the client doesn't need); the client loads Config_App.js in the
    // browser. They share a name by design, NOT by collision.
    'Config_App.js'
  ]);
  const sortedFiles = files.filter(f =>
      f.endsWith('.js') &&
      !excluded.has(f) &&
      // Category 3 from the exclusion-comment above: skip standalone
      // Node test files (npm test invokes them directly). They use
      // CJS `require()` + bare test-only globals that don't exist in
      // the VM sandbox. Two naming conventions in the repo:
      //   - `*.tests.js` (dot-separated, case-insensitive)
      //   - `*Tests.js` (PascalCase suffix — case-sensitive to avoid
      //     false positives on filenames like `Contests.js` that
      //     legitimately don't carry a test suffix)
      !/\.tests?\.js$/i.test(f) || /Tests\.js$/.test(f)
    )
    .sort((a, b) => {
      const idxA = order.indexOf(a);
      const idxB = order.indexOf(b);
      if (idxA !== -1 && idxB !== -1) return idxA - idxB;
      if (idxA !== -1) return -1;
      if (idxB !== -1) return 1;
      return a.localeCompare(b);
    });

  sortedFiles.forEach(file => {
    const code = fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
    try {
      vm.runInContext(code, context, { filename: file });
    } catch (err) {
      console.warn(`Error loading script file ${file}:`, err.stack || err.message);
      if (err.message.includes('getLastUpdatedTimestamp is not defined')) {
        context.getLastUpdatedTimestamp = () => 'Sync pending...';
      }
    }
  });
  console.log("Evaluated Google Apps Script codebase in local VM context.");
}

// 2. Apps Script HtmlService template renderer helper
function renderTemplate(filename, templateVars = {}, _callStack = new Set()) {
  // Phase 12 fix: include-cycle detection. The include-matching regex
  // below is NOT <script>/<style>-aware, so a literal `<?!= include(...)`
  // substring anywhere in the file (e.g. inside a JS comment, the way
  // the Phase-12 "let" fix comments in Component_AllGearManager.html
  // / Component_LogicTuner.html / their public/fragments/* built
  // bundles mention the directive) gets matched and triggers a recursive
  // renderTemplate call. Without cycle tracking, that recursion bottoms
  // out as `Maximum call stack size exceeded`, masking the real cause.
  // We track the current ancestor chain via a Set (add on entry, delete
  // on exit) and short-circuit re-entry with a clear cycle error.
  // Legitimate SIBLING includes of the same fragment in different
  // positions still work — we only fail when the SAME filename appears
  // more than once in the *current* ancestor stack (e.g. A → B → A).
  // The pattern mirrors `server/build-html.js → resolveIncludes` (which
  // is iterative with a `safetyLimit = 8` cycle guard), just adapted
  // to renderTemplate's recursive shape (it carries per-include
  // VM-context templateVars that an iterative loop can't safely
  // thread without re-entering the same VM context repeatedly).
  if (_callStack.has(filename)) {
    throw new Error(`Include cycle detected: ${[..._callStack, filename].join(' → ')}`);
  }
  _callStack.add(filename);

  try {
    // If filename already has an extension (e.g., .js), use it as-is; otherwise append .html
    const filePath = filename.includes('.')
      ? path.join(__dirname, '..', filename)
      : path.join(__dirname, '..', `${filename}.html`);
    let content = fs.readFileSync(filePath, 'utf8');

    // Temporarily inject template variables into the VM context. The
    // restore loop is now in a `finally` block (was previously a
    // sequential statement after the scriptlet replace calls) so the VM
    // context is properly cleaned up even when an exception is thrown
    // by a regex callback — e.g. the include-cycle throw above, a
    // recursive renderTemplate further down the chain, or vm.runInContext
    // firing on a malformed `<?!= expression ?>` scriptlet. Otherwise
    // the injected templateVars would persist on `context` for the
    // NEXT request's render, silently mis-polluting per-template state.
    const prevVars = {};
    for (const [k, v] of Object.entries(templateVars)) {
      prevVars[k] = context[k];
      context[k] = v;
    }
    try {
      // Replace <?!= include('Filename'); ?> or <?!= include("Filename"); ?>
      content = content.replace(/<\?!=\s*include\(['"]([^'"]+)['"]\);?\s*\?>/g, (match, includeFile) => {
        return renderTemplate(includeFile, templateVars, _callStack);
      });

      // Evaluate force-print scriptlet tags <?!= expression ?>
      content = content.replace(/<\?!=\s*([\s\S]+?)\s*\?>/g, (match, code) => {
        try {
          const result = vm.runInContext(code, context);
          return result !== undefined && result !== null ? String(result) : '';
        } catch (e) {
          console.warn(`Template evaluation failed for "${code}":`, e.message);
          return `<!-- Error evaluating "${code}": ${e.message} -->`;
        }
      });

      // Evaluate auto-escape scriptlet tags <?= expression ?>
      content = content.replace(/<\?=\s*([\s\S]+?)\s*\?>/g, (match, code) => {
        try {
          const result = vm.runInContext(code, context);
          if (result === undefined || result === null) return '';
          // HTML-escape the result (auto-escape behaviour)
          return String(result)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');
        } catch (e) {
          console.warn(`Template evaluation failed for "${code}":`, e.message);
          return `<!-- Error evaluating "${code}": ${e.message} -->`;
        }
      });

      return content;
    } finally {
      // Restore VM context (moved into finally to fix the latent
      // templateVars leak that was previously skipped on exception paths).
      for (const [k] of Object.entries(templateVars)) {
        if (prevVars[k] === undefined) delete context[k];
        else context[k] = prevVars[k];
      }
    }
  } catch (e) {
    console.warn(`Include failed for ${filename}:`, e.message);
    return `<!-- Error including ${filename}: ${e.message} -->`;
  } finally {
    _callStack.delete(filename);
  }
}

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
  isDeveloper: { type: Boolean, default: false },
  apiKeys: {
    openweather: String,
    nasa: String,
    ipgeolocation: String
  }
});
const User = mongoose.model('User', userSchema);

// ============================================
// EMAIL — Resend SDK
// ============================================
const _resend = process.env.RESEND_API_KEY ? new Resend(process.env.RESEND_API_KEY) : null;
const ADMIN_EMAIL = process.env.ADMIN_EMAIL || 'atb1983@gmail.com';

async function sendEmail({ to, subject, html }) {
  // Determine FROM address dynamically to use loaded config, falling back to the Resend dev address.
  const fromEmail = (context.CONFIG && context.CONFIG.EMAIL) ? context.CONFIG.EMAIL.DEV_onboarding :   'onboarding@resend.dev';
  const toEmail = (context.CONFIG && context.CONFIG.EMAIL) ? context.CONFIG.EMAIL.DEV_to_email : 'onboarding@resend.dev';

  const FROM_ADDRESS = `Trip Dialed <${fromEmail}>`;
  const TO_ADDRESS = `Trip Dialed <${toEmail}>`; // TODO Remove this once we have the domain verirfied !

  if (!_resend) {
    // Dev mode: print to console
    console.log('\n\n\x1b[33m📧 ========== DEV EMAIL SIMULATION ========== 📧\x1b[0m');
    console.log(`\x1b[36mTo:\x1b[0m      ${TO_ADDRESS}`);
    console.log(`\x1b[36mFrom:\x1b[0m    ${FROM_ADDRESS}`);
    console.log(`\x1b[36mSubject:\x1b[0m ${subject}`);
    const links = [...html.matchAll(/href="([^"]+)"/g)].map(m => m[1]);
    if (links.length > 0) {
      console.log('\x1b[32mAction Link:\x1b[0m \x1b[4m' + links[0] + '\x1b[0m');
    }
    console.log('\x1b[33m==============================================\x1b[0m\n\n');
    return { devMode: true };
  }
  const { data, error } = await _resend.emails.send({
    from: FROM_ADDRESS, to: TO_ADDRESS, subject, html });
  if (error) {
    console.error(`📧 Resend error sending to ${TO_ADDRESS}:`, error);
    throw new Error(error.message || 'Email send failed');
  }
  console.log(`📧 Email sent to ${to} via Resend: ${data?.id}`);
  return data;
}

function getBaseUrl(req) {
  return process.env.APP_BASE_URL || `${req.protocol}://${req.get('host')}`;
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

    const verifyRes = await fetch(
      'https://challenges.cloudflare.com/turnstile/v0/siteverify',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: formBody.toString()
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

  passport.serializeUser((user, done) => {
    done(null, user.id);
  });

  passport.deserializeUser((id, done) => {
    User.findById(id).then(user => {
      done(null, user);
    }).catch(err => done(err));
  });

  // Local auth routes
  app.post('/api/auth/register', async (req, res) => {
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

      if (existingUser) {
        return res.status(400).json({ error: 'User with this email or username already exists' });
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

      await sendEmail({
        to: newUser.email,
        subject: 'Trip Dialed - Verify Your Email',
        html: emailHtml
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
          user: {
            id: newUser._id,
            username: newUser.username,
            email: newUser.email,
            displayName: newUser.displayName,
            isEmailVerified: newUser.isEmailVerified
          }
        });
      });
    } catch (err) {
      console.error('Registration error:', err);
      res.status(500).json({ error: 'Registration failed' });
    }
  });

  app.post('/api/auth/login', async (req, res, next) => {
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
          user: {
            id: user._id,
            username: user.username,
            email: user.email,
            displayName: user.displayName,
            isEmailVerified: user.isEmailVerified
          }
        });
      });
    })(req, res, next);
  });

  app.post('/api/auth/logout', (req, res) => {
    req.logout((err) => {
      if (err) {
        return res.status(500).json({ error: 'Logout failed' });
      }
      res.json({ success: true });
    });
  });

  app.get('/api/auth/check', (req, res) => {
    if (req.isAuthenticated()) {
      return res.json({
        authenticated: true,
        user: {
          id: req.user._id,
          username: req.user.username,
          email: req.user.email,
          displayName: req.user.displayName,
          photo: req.user.photo,
          authType: req.user.authType,
          isEmailVerified: req.user.isEmailVerified,
          isDeveloper: req.user.isDeveloper
        }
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

  app.get('/api/auth/api-keys', ensureAuthenticated, async (req, res) => {
    try {
      const user = await User.findById(req.user.id);
      if (!user) {
        return res.status(404).json({ error: 'User not found' });
      }
      // No need to select apiKeys as it's not default false in the schema
      //
      // devEnvKeys: opt-in developer-only override sourced from the server
      // environment (currently `OPEN_ROUTE_KEY` → `openrouteservice`). The
      // client in-app map reads `data.devEnvKeys.openrouteservice` on boot
      // (cache: `window.__developerEnvApiKeys`) and uses it as a fallback
      // for the OpenRouteService API key when no localStorage key is set
      // for the dev session. We deliberately leave this empty for
      // non-developers — a non-dev user shouldn't be able to sniff whether
      // the server has an `OPEN_ROUTE_KEY` configured at all.
      //
      // The env-var pull mirrors the `getProperty` normalization just above
      // (trim → strip trailing `;` → unquote matched-wrapped `"` or `'`).
      // Failing to normalize here would mean the client sees a key like
      // `"abc123"` with literal quote characters while GAS-side readers of
      // the same env var would see `abc123`. Both consumers should agree on
      // the unquoted value.
      const devEnvKeys = (() => {
        // Phase 10 — expose the same env-key set that getProperty() can
        // resolve for dev sessions. Previously this slot only contained
        // `openrouteservice` (the only client-side consumer was
        // Component_MapView.html). Adding openweather / nasa / ipgeolocation
        // here gives Client_MissionSetup.html a client-side truth source
        // for the "do I have a key available?" gate, so the warning toast
        // no longer lies when a dev's .env OPENWEATHER_KEY is in play.
        // Empty strings are still emitted for unset keys so the slot
        // shape stays stable for client consumers (Component_MapView
        // reads devEnvKeys.openrouteservice and expects '' not undefined).
        if (!user.isDeveloper) return {};
        const unquoteEnv = (envKey) => {
          let val = process.env[envKey] || '';
          val = val.trim();
          if (val.endsWith(';')) val = val.slice(0, -1).trim();
          if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
            val = val.slice(1, -1);
          }
          return val;
        };
        return {
          openrouteservice: unquoteEnv('OPEN_ROUTE_KEY'),
          openweather: unquoteEnv('OPENWEATHER_KEY'),
          nasa: unquoteEnv('NASA_API_KEY'),
          ipgeolocation: unquoteEnv('IPGEOLOCATION_KEY')
        };
      })();
      res.json({ apiKeys: user.apiKeys || {}, isDeveloper: user.isDeveloper, devEnvKeys });
    } catch (err) {
      console.error('Get API keys error:', err);
      res.status(500).json({ error: 'Failed to retrieve API keys.' });
    }
  });

  app.post('/api/auth/api-keys', ensureAuthenticated, async (req, res) => {
    try {
      const { openweather, nasa, ipgeolocation } = req.body;
      const user = await User.findById(req.user.id);
      if (!user) {
        return res.status(404).json({ error: 'User not found' });
      }

      user.apiKeys = {
        openweather: openweather || '',
        nasa: nasa || '',
        ipgeolocation: ipgeolocation || ''
      };
      user.markModified('apiKeys');
      await user.save();
      res.json({ success: true, message: 'API keys saved successfully.' });
    } catch (err) {
      console.error('Save API keys error:', err);
      res.status(500).json({ error: 'Failed to save API keys.' });
    }
  });

  app.get('/api/auth/google', passport.authenticate('google', { scope: ['profile', 'email'] }));

  // Enhanced callback with detailed error logging
  app.get('/api/auth/google/callback', (req, res, next) => {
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
    req.logout(() => res.redirect('/login.html'));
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
  app.post('/api/auth/forgot-password', async (req, res) => {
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
        await sendEmail({ to: user.email, subject: 'Trip Dialed - Password Reset', html: emailHtml });
      }

      res.json({ success: true, message: 'If an account with that email exists, a password reset link has been sent.' });
    } catch (err) {
      console.error('Forgot password error:', err);
      res.status(500).json({ error: 'An internal error occurred.' });
    }
  });

  // Reset Password Route
  app.post('/api/auth/reset-password', async (req, res) => {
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

      // Delete the user from DB
      await User.findByIdAndDelete(req.user.id);

      req.logout((err) => {
        if (err) {
          return res.status(500).json({ error: 'Failed to clear session.' });
        }
        res.json({ success: true, message: 'Account deleted.' });
      });
    } catch (err) {
      console.error('Delete account error:', err);
      res.status(500).json({ error: 'An internal error occurred.' });
    }
  });

  // POST endpoint to receive user feedback
  app.post('/api/feedback', ensureAuthenticated, async (req, res) => {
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

      // Send confirmation email to the user
      try {
        await sendEmail({
          to: userEmail,
          subject: 'Trip Dialed — Thanks for your feedback! 🙌',
          html: `
            <div style="font-family:sans-serif;max-width:540px;margin:0 auto;color:#1a1a2e;">
              <h2 style="color:#3498db;">Thanks for reaching out, ${userName}!</h2>
              <p>We've received your message and will review it shortly.</p>
              <blockquote style="border-left:3px solid #3498db;margin:16px 0;padding:8px 16px;background:#f0f7ff;border-radius:4px;color:#333;">
                ${text.replace(/\n/g, '<br>')}
              </blockquote>
              <p style="color:#666;font-size:13px;">— Trip Dialed Team</p>
            </div>
          `
        });
      } catch (emailErr) {
        console.warn('Could not send feedback confirmation email:', emailErr.message);
      }

      // Notify admin
      try {
        const adminRecipient = !_resend && context.CONFIG?.EMAIL?.DEV_to_email
          ? context.CONFIG.EMAIL.DEV_to_email
          : ADMIN_EMAIL;
        await sendEmail({
          to: adminRecipient,
          subject: `📬 New ${type} from ${userName} <${userEmail}>`,
          html: `
            <div style="font-family:sans-serif;max-width:540px;color:#1a1a2e;">
              <h3>New ${type} received</h3>
              <p><strong>From:</strong> ${userName} (${userEmail})</p>
              <blockquote style="border-left:3px solid #e67e22;margin:16px 0;padding:8px 16px;background:#fff8f0;border-radius:4px;">
                ${text.replace(/\n/g, '<br>')}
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
  app.post('/api/auth/resend-verification', async (req, res) => {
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

      await sendEmail({
        to: user.email,
        subject: 'Trip Dialed - Verify Your Email',
        html: emailHtml
      });

      await user.save();
      res.json({ success: true, message: 'A new verification email has been sent.' });

    } catch (err) {
      console.error('Resend verification error:', err);
      res.status(500).json({ error: 'An internal error occurred.' });
    }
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
    console.log('Connecting to MongoDB...');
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

    console.log('Mongoose connected to MongoDB');

    await client.connect();
    await client.db("admin").command({ ping: 1 });
    console.log("Pinged your deployment. You successfully connected to MongoDB!");

    console.log(`Using database: "${dbName}"`);
    db = client.db(dbName);

    context.db = db; // Pass the db object to the VM context

    // Setup authentication after DB is connected
    setupAuthentication();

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
  // (Config.mjs) so the server doesn't depend on the legacy
  // Config.js classic-script (which would otherwise re-declare
  // CONFIG). The classic Config.js is still on disk for the
  // BROWSER (which loads it as `<script src="Config.js">`), but
  // is excluded from the VM loop below. The browser copy doesn't
  // read process.env (its PropertiesService getter never fires in
  // the browser because the browser never reads CONFIG.API_CONFIG).
  const { THEME } = await import('../Theme.mjs');
  const { TYPOGRAPHY } = await import('../Typography.mjs');
  const { EnvironmentUtils } = await import('../EnvironmentUtils.mjs');
  const configModule = await import('../Config.mjs');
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
  // The new .mjs files (LogisticsEvaluator.mjs, MissionWindowService.mjs,
  // NutritionService.mjs, etc.) are loaded OUTSIDE the VM via
  // `await import(...)`. Their bare-identifier reads (e.g.
  // `THEME.PALETTE.GOLD` inside MissionWindowService.mjs) resolve via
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
  console.log('[Phase 2] Loaded 4 ESM modules (Theme.mjs, Typography.mjs, EnvironmentUtils.mjs, Config.mjs) into VM context + globalThis');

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
  const { default: GearRepositoryESM } = await import('../GearRepository.mjs');
  const gearRepository = new GearRepositoryESM(db, '');
  context.GearRepositoryInstance = gearRepository;      globalThis.GearRepositoryInstance = gearRepository;
      context.dao = { gear: gearRepository };
    console.log('[Phase 4] GearRepository.mjs loaded: native MongoDB driver, async surface, GearRepository.js removed from VM loop');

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
    // returns the live Phase-4 GearRepository.mjs instance (already on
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
      getMissionPlanner: (_opts) => context.MissionPlanner || { _getEstimatedWeight: (_name, _estimates) => ({ weight: 0 }) }
    };
    context.ServiceRegistry = ServiceRegistry;
    globalThis.ServiceRegistry = ServiceRegistry;
    console.log('[Phase 18] ServiceRegistry bridge wired: getGearRepository → context.GearRepositoryInstance, getMissionPlanner → context.MissionPlanner || stub — unblocks GearLogicService.js / MissionPlanner.js / SituationReportPresenter.js classic-script consumers');

    // Phase 18.1: extend the ServiceRegistry bridge so MissionPlanner.js's
    // bare `ServiceRegistry.getAstroEventsService()` read (line ~61) resolves.
    // AstroEventsService.mjs (loaded via MIGRATED_FILES loop below) is the
    // canonical replacement. No-op stub fallback preserves MissionPlanner's
    // existing null-safety (`astroData.events || { events: [] }`) so a
    // future regression that lands AstroEventsService elsewhere won't
    // crash the planner — it just yields an empty events array.
    context.ServiceRegistry.getAstroEventsService = () => context.AstroEventsService || { fetchEvents: () => ({ events: [] }) };
    globalThis.ServiceRegistry.getAstroEventsService = context.ServiceRegistry.getAstroEventsService;
    console.log('[Phase 18.1] ServiceRegistry.getAstroEventsService wired → context.AstroEventsService || no-op stub — unblocks MissionPlanner.js line 61 astroData load');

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
        //     Client_MissionSetup.html .catch handler at ~754)
        //   * `r.error` displayed inline (Client_MissionSetup.html globalDraw
        //     directly prints the string)
        return { error: message, message };
      }
    };
    context.ErrorHandler = ErrorHandler;
    globalThis.ErrorHandler = ErrorHandler;
    console.log('[Phase 18.2] AppGlobals.js bare-identifier bridges installed: CommonUtils.normalizeGearName (MissionPlanner.js + SituationReportPresenter.js), ErrorHandler.format (WeatherCoordinator.js + classic catch paths)');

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
    // `import('../FavoritePlacesRepository.mjs')` gets the same module
    // instance, so there's no double-eval.
    const { FavoritePlacesRepository } = await import('../FavoritePlacesRepository.mjs');
    const favoritePlacesRepository = new FavoritePlacesRepository(db);
    context.FavoritePlacesRepositoryInstance = favoritePlacesRepository;
    globalThis.FavoritePlacesRepositoryInstance = favoritePlacesRepository;

    // Phase 6: load `fixtures/nutrition-config.json5` server-side and
    // mirror onto globalThis + context so `NutritionService.mjs` (loaded
    // via the MIGRATED_FILES loop below) reads the real config instead
    // of falling back to its hard-coded FALLBACK_CONFIG. The browser
    // gets the same fixture via `server/build-html.js →
    // inlineNutritionConfig` injecting `<script>window.NUTRITION_CONFIG
    // = {...};</script>`. This is the server-side equivalent.
    //
    // We load here (before the MIGRATED_FILES loop) because
    // `NutritionService.mjs` evaluates its `_hasRealConfig` check and
    // logs the `⚠️ globalThis.NUTRITION_CONFIG is missing` warning AT
    // MODULE-LOAD time — not at first call — so the global has to be
    // set before the `await import('../NutritionService.mjs')` runs.
    try {
      const { getNutritionConfig } = require('./json5-loader');
      const NUTRITION_CONFIG = getNutritionConfig();
      globalThis.NUTRITION_CONFIG = NUTRITION_CONFIG;
      context.NUTRITION_CONFIG = NUTRITION_CONFIG;
      console.log(`[Phase 6] NUTRITION_CONFIG loaded from fixtures/nutrition-config.json5 (${Object.keys(NUTRITION_CONFIG).length} top-level keys)`);
    } catch (e) {
      // Loader failure is non-fatal: NutritionService.mjs will fall back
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
    // GearRepository.mjs is loaded, and the mirror below propagates
    // them to globalThis).
    const MIGRATED_FILES = [
      'SavedLocationsPresenter',
      'LogisticsEvaluator',
      'loader-tips-content',
      'PayloadOptimizationService',
      'FavoritePlacesRepository',
      'TripLogsRepository',
      'AstroEventsService',
      'Component_Inspiration',
      'NutritionService',
      'MissionWindowService',
      'VisualizationService',
      'TacticalWindowEvaluator',
      'AstroEventsPresenter',
      'LunarPhasePresenter',
      // Phase 20: GearLogicService migrated from classic .js to .mjs.
      // The .mjs named export `GearLogicService` lands on context +
      // globalThis via the mirror loop below, and replaces the
      // previous VM-loaded classic .js version (which read
      // ServiceRegistry, APP_CONSTANTS, SLEEP_MODE_COMFORT,
      // GearLogicManagerComponent, ErrorHandler as bare identifiers —
      // most of those globals are no longer needed by the migrated
      // code; see GearLogicService.mjs header for the full rationale).
      'GearLogicService',
      // Phase 21a: Global_PDF_Service — single named export, mirrored
      // onto `context` + `globalThis` by the loop below.
      'Global_PDF_Service',
      // Phase 21b: AdviceEngine — 3 named exports (WarningService,
      // AdviceModules, getTripAdvice) mirrored individually by the
      // loop below. The 2 module-scoped helpers (resolveColorKey,
      // getRandomULTip) stay private — they're only used by
      // WarningService.getTripInsights / getRandomULTip internally.
      'AdviceEngine',
      // Phase 21c: JournalService — single named export.
      'JournalService',
      // Phase 21d: AstroEvaluator — single named export.
      'AstroEvaluator',
      // Phase 22: Server-side service modules (the final sweep).
      // Each library below contributes 1+ named exports that the
      // mirror loop mirrors onto context + globalThis.
      //   AllGearManagerComponent → exports `var Component_AllGearManager`
      //     (legacy identifier kept for AppGlobals.js's pre-GAS refs;
      //     read as `context.Component_AllGearManager.render(...)`).
      //   ApiKeyManager → exports `const ApiKeyManager` (browser
      //     shim, exposed via window.ApiKeyManager at runtime via
      //     consumers; the .mjs export is what the MIGRATED_FILES
      //     loop carries).
      //   GearLogicManagerComponent → exports `var GearLogicManagerComponent`
      //   MissionPlanner → exports `var MissionPlanner` (class) +
      //     `function calculateMissionScore` (top-level fn).
      //   PluginsPresenter → exports `const PluginsPresenter`.
      //   SituationReportPresenter → exports `const SituationReportPresenter`.
      //   SituationReportView → exports `const SituationReportView`.
      //   SkyTimelineUI → exports `const SkyTimelineUI`.
      //   WeatherCoordinator → exports `const WeatherCoordinator`.
      //   WeatherProcessingService → exports
      //     `const FALLBACK_WEATHER_GEAR_CONFIG` (data) +
      //     `const WeatherProcessingService` (3 helpers
      //     _wgearResolveThreshold/_wgearResolveKeywords/_wgearPathToMetric
      //     stay module-scoped private to the .mjs).
      //   WeatherService → exports 3 classes
      //     (BaseWeatherProvider / OpenWeatherMapProvider /
      //     MockWeatherProvider) + 2 consts (MANUAL_TEMP_BUCKETS,
      //     WeatherInteractor).
      'AllGearManagerComponent',
      'ApiKeyManager',
      'GearLogicManagerComponent',
      'MissionPlanner',
      'PluginsPresenter',
      'SituationReportPresenter',
      'SituationReportView',
      'SkyTimelineUI',
      'WeatherCoordinator',
      'WeatherProcessingService',
      'WeatherService',
    ];
    for (const name of MIGRATED_FILES) {
      const mod = await import(`../${name}.mjs`);
      for (const [exp, val] of Object.entries(mod)) {
        context[exp] = val;     // visible to the VM (classic scripts)
        globalThis[exp] = val;  // visible to any other .mjs file
      }
    }
    console.log(`[Phase 5] Loaded ${MIGRATED_FILES.length} ESM modules into VM context (Full Sweep batch 1): ${MIGRATED_FILES.join(', ')}`);

    // Wire the HtmlService shim to this server.js's renderTemplate().
    // Must be called AFTER renderTemplate is defined (function
    // declarations are hoisted, so this works even though the call
    // is in the middle of the file).
    installHtmlServiceBackend(renderTemplate);

    // Load remaining backend codebase (classic scripts via VM)
    loadScripts();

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
      console.log('[Phase 6] Safety-net stub installed: getLastUpdatedTimestamp');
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
    //    Dialog_SavedLocation.html template (the canonical "favourite
    //    locations" dialog shell — 3,196 lines with 2 include directives).
    //
    //    Allowlisted in server/rpc-schemas.js line ~158 as `permissive`.
    //    Called from 3 client sites (all 0-arg today):
    //      • global_menu 'bucketList' case (Client_Modals.html + public/modals.html)
    //      • Step_Dashboard "Favourite Locations" mgmt-card onclick
    //      • Step_Environment saved-locations shortcut button
    //    Permissive schema accepts any args; we use (...args) so future
    //    callers can forward a location-filter / sort-mode hint through
    //    renderVars and the dialog template's <?!= … ?> scriptlets can
    //    pick them up.
    //
    //    Arc (real impl):
    //      a) renderTemplate('Dialog_SavedLocation', { isSelectionDisabled:
    //         false }) — renderTemplate is hoisted at the top of server.js
    //         so we close over it. The dialog reads `isSelectionDisabled`
    //         via the <?= … ?> auto-escape scriptlet that wraps a hidden
    //         input. Passing `false` matches the menu's selection-enabled
    //         normal-mode intent.
    //      b) The template recurses into <?!= include('Global_Core') ?>
    //         and <?!= include('Component_LocationInput') ?> (around line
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
          return renderTemplate('Dialog_SavedLocation', renderVars);
        } catch (e) {
          console.warn('[Phase 16] globalOpenBucketListModal render failed:', e.message);
          // Generic message — include-resolution failures can leak
          // absolute paths. Detail is in the console.warn above.
          return renderErrorHtml('Could not load favourite locations. Please try again.');
        }
      };
      context.globalOpenBucketListModal = globalOpenBucketListModal;
      globalThis.globalOpenBucketListModal = globalOpenBucketListModal;
      console.log('[Phase 16] globalOpenBucketListModal: real server-side impl wired (Dialog_SavedLocation.html + renderTemplate)');
    }

    // 5) getGearLogicHtml — allowlisted in server/rpc-schemas.js since
    //    Phase 11 (widened from z.tuple([]) to permissive after the
    //    Logic Tuner fired `Validation failed for 'getGearLogicHtml':
    //    Too big: expected array to have <=0 items` when the client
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
          return context.GearLogicManagerComponent.render(clothingRules, sleepRules, dog);
        } catch (e) {
          console.warn('[Phase 17] getGearLogicHtml render failed:', e.message);
          // Generic message — internal errors can leak file paths /
          // Mongo hostnames. Detail is in the console.warn above.
          return renderErrorHtml('Could not load the pack list optimizer. Please try again.');
        }
      };
      context.getGearLogicHtml = getGearLogicHtml;
      globalThis.getGearLogicHtml = getGearLogicHtml;
      console.log('[Phase 17] getGearLogicHtml: real server-side impl wired (GearLogicService + GearLogicManagerComponent.render)');
    }

    // 6) showAstroEventsDialog — Phase 15: converted from the Phase 14
    //    safety-net stub to a real server-side implementation. Still
    //    guarded by `typeof context.showAstroEventsDialog !== 'function'`
    //    so a future contributor can override it via a real `.js` classic
    //    script (matching the pattern the other safety-net stubs use to
    //    yield to a real implementation when one lands).
    //
    //    Allowlisted in server/rpc-schemas.js line ~117 as `permissive`.
    //    Called from the global_menu 'astro' case (Client_Modals.html:34-39 +
    //    public/modals.html:54-59) and from Client_Environment_UI.html:104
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
    //         AstroEventsPresenter.mjs and mirrored it onto context. The
    //         presenter internally reads its location from
    //         getLastMissionState(), which today is a Phase-6 stub
    //         returning empty defaults. So `forecast.location` falls back
    //         to "Current Location" and `forecast.coords` falls back to
    //         Madrid coords (lat:40.41, lon:-3.70) — same fallback path
    //         the client-side presenter already exercises when no
    //         mission is loaded.
    //      b) renderTemplate('AstroEventsDialog', { initialLocation,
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
          // getForecast is a sync function in AstroEventsPresenter.mjs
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
          return renderTemplate('AstroEventsDialog', {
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
      console.log('[Phase 15] showAstroEventsDialog: real server-side impl wired (AstroEventsPresenter.mjs + renderTemplate)');
    }

    // 7) showLunarPhaseDialog — Phase 16: converted from the Phase-14
    //    safety-net stub to a real server-side implementation, mirroring
    //    the Phase-15 showAstroEventsDialog pattern.
    //
    //    Allowlisted in server/rpc-schemas.js line ~118 as `permissive`.
    //    Called from the global_menu 'lunar' case (Client_Modals.html:42-48 +
    //    public/modals.html), the Environment step's lunar-forecast
    //    shortcut, and the location-button row. All observed callers pass
    //    0 args today; the 1-arg variant (a location string) is reserved
    //    for the Environment shortcut. Permissive schema accepts any args;
    //    we forward (locationInfo, mode) through to the presenter for
    //    future callers that want to override location (none today).
    //
    //    Arc (real impl):
    //      a) LunarPhasePresenter.getLunarForecastData(locationInfo, mode)
    //         — Phase 5 MIGRATED_FILES loaded LunarPhasePresenter.mjs and
    //         mirrored it onto context. The presenter takes 2 args
    //         (no forceRefresh — lunar data shifts slowly so the explicit
    //         invalidation point is the 10-minute TTL memo cache, keyed on
    //         UTC day). Cold calls always produce a 60-entry array.
    //      b) renderTemplate('LunarPhaseDialog', { initialLocation,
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
          return renderTemplate('LunarPhaseDialog', {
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
      console.log('[Phase 16] showLunarPhaseDialog: real server-side impl wired (LunarPhasePresenter.mjs + renderTemplate)');
    }

    // 8) getAllGearHtml — allowlisted in server/rpc-schemas.js line ~77
    //    as `z.tuple([z.string(), z.string()])` — i.e. exactly 2 string
    //    args. Called by Component_AllGearManager.html /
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
          // GearRepository.mjs instance constructed at boot (mirror of
          // the Phase-4 pattern). The repo's getGearLibraryFull()
          // respects globalThis.currentUser.id via _scopeFilter-style
          // filtering on the userId column.
          const items = await context.GearRepositoryInstance.getGearLibraryFull();
          // AllGearManagerComponent.js (the classic-script file)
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
      console.log('[Phase 17] getAllGearHtml: real server-side impl wired (GearRepositoryInstance.getGearLibraryFull + Component_AllGearManager.render [legacy identifier, see comment])');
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
      console.log('[Phase 16] getFavoritePlaces: real server-side impl wired (FavoritePlacesRepository.mjs.getAll — user-scoped via globalThis.currentUser)');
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
    //          .countDocuments({ userId })`. TripLogsRepository.mjs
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
          const userId = globalThis.currentUser ? globalThis.currentUser.id : null;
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
            engineRulesCount: typeof rules === 'number' ? rules : 0,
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
      console.log('[Phase 19] getUserProfileStats: real server-side impl wired (4 parallel counts: engineRulesCount via gear_logic_rules.countDocuments({section: $in: clothing/sleep}), tripsCount via trip_logs.countDocuments, favoritesCount via FavoritePlacesRepositoryInstance.getAll().length, gearCount via GearRepositoryInstance.getGearLibraryFull().length)');
    // 11) getGearData — Phase 21 backfill: convert
    //     `RPC Method 'getGearData' not available on the server runtime`
    //     into a real server-side impl. Allowlisted in
    //     server/rpc-schemas.js line ~231 as `permissive` and flagged
    //     by the inline TODO as "the single most-called legacy
    //     endpoint". Real impl (NOT a stub) — the response shape is a
    //     structured JSON object that `Client_MissionSetup.html →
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
          const planner = new context.MissionPlanner(context.GearRepositoryInstance, {});
          const result = await planner.plan(safeParams, !!safeParams.forceRefresh);
          return result;
        } catch (e) {
          console.warn('[Phase 21] getGearData failed:', (e && e.message) || String(e));
          return context.ErrorHandler.format(e);
        }
      };
      context.getGearData = getGearData;
      globalThis.getGearData = getGearData;
      console.log('[Phase 21] getGearData: real server-side impl wired (MissionPlanner.plan + GearRepositoryInstance + ErrorHandler envelope; relies on Phase 18.1 ServiceRegistry.getAstroEventsService + Phase 18.2 CommonUtils.normalizeGearName + ErrorHandler.format bridges)');
    }

    }

    console.log(`[Phase 6/13/14/15/16/17/19/20/21] Installed 3 safety-net stubs (getLastUpdatedTimestamp, hasUserGearData, getLastMissionState); real server-side impls: showAstroEventsDialog (Phase 15: AstroEventsPresenter + renderTemplate); showLunarPhaseDialog + globalOpenBucketListModal + getFavoritePlaces (Phase 16: LunarPhasePresenter / Dialog_SavedLocation + renderTemplate / FavoritePlacesRepository.getAll); getGearLogicHtml + getAllGearHtml (Phase 17/18/20: GearLogicService.mjs + GearLogicManagerComponent.render / GearRepositoryInstance.getGearLibraryFull + Component_AllGearManager.render [legacy identifier]); getUserProfileStats (Phase 19: 4 parallel counts)); GearLogicService migrated classic.js → .mjs (Phase 20: SLEEP_MODE_COMFORT imported from Config.mjs, getAlternatives + getLogicManagerHtml dropped as dead code); getGearData (Phase 21: MissionPlanner.plan + GearRepositoryInstance + ErrorHandler envelope + Phase 18.1/18.2 bridges for ServiceRegistry.getAstroEventsService / CommonUtils.normalizeGearName / ErrorHandler.format) — 3 stubs + 8 real impls total`);

    app.listen(port, () => {
      console.log(`Server is running at http://localhost:${port}`);
    });
  } catch (error) {
    console.error("Failed to start server:", error);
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
    let html = req.isAuthenticated() ? renderTemplate('Dialog') : renderTemplate('Landing');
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
    let html = fs.readFileSync(path.join(__dirname, '..', 'Login.html'), 'utf8');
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
    let html = fs.readFileSync(path.join(__dirname, '..', 'ForgotPassword.html'), 'utf8');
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
    let html = fs.readFileSync(path.join(__dirname, '..', 'ResetPassword.html'), 'utf8');
    if (global.__viteDevServer) html = await global.__viteDevServer.transformIndexHtml(req.originalUrl, html);
    res.status(200).set({ 'Content-Type': 'text/html' }).end(html);
  } catch (err) {
    res.status(500).send("Failed to render reset password page: " + err.message);
  }
});

// Serve terms page
app.get('/terms.html', async (req, res) => {
  try {
    let html = fs.readFileSync(path.join(__dirname, '..', 'Terms.html'), 'utf8');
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
app.get('/PluginsPresenter.js', ensureAuthenticated, (req, res) => {
  res.sendFile(path.join(__dirname, '..', 'PluginsPresenter.js'));
});

// POST endpoint to handle client-side RPC calls
//
// Phase 6 hardening: every method is now validated against the
// allowlist in `server/rpc-schemas.js` BEFORE we attempt to dispatch
// to the GAS VM context. Replaces the previous wildcard
// `context[method](...args)` pattern which could be probed by any
// client (or `curl` bot) that knew a function name registered by
// `loadScripts()`.
app.post('/api/rpc', ensureAuthenticated, async (req, res) => {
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
      apiKeys: req.user.apiKeys || {}
    };
    try {
      const col = db.collection('gear_logic_rules');
      const original = await col.findOne({ userId, section, key });
      if (original) {
        const newKey = `${key}_${Date.now()}`;
        const { _id, ...rest } = original;
        await col.insertOne({ ...rest, key: newKey, createdAt: new Date() });
      }
      // Also duplicate the override if one exists
      const overridesDoc = await col.findOne({ userId, section: `${section}_overrides` });
      if (overridesDoc && overridesDoc.overrides && overridesDoc.overrides[key]) {
        const newKey = `${key}_${Date.now()}`;
        await col.updateOne(
          { userId, section: `${section}_overrides` },
          { $set: { [`overrides.${newKey}`]: overridesDoc.overrides[key] } },
          { upsert: true }
        );
      }
      return res.json({ result: true });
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
      // Pass API keys into the context for PropertiesService to use
      apiKeys: req.user.apiKeys || {}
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
    const result = await context[method](...validArgs);
    res.json({ result });
  } catch (err) {
    console.error(`[RPC Error] in method '${method}':`, err);
    res.json({ error: err.message, code: 'RPC_EXECUTION_ERROR' });
  } finally {
    // Phase 7: best-effort cleanup of `globalThis.currentUser`.
    //
    // Today this is benign — the only consumer (AstroEventsService.mjs)
    // reads it from inside a fully-synchronous `fetchEvents`, so the
    // read happens BEFORE the `await` yields the event loop. No
    // interleaving is possible.
    //
    // If a future contributor adds an `await` to a read site (or
    // introduces another globalThis.currentUser reader), this
    // pattern is no longer safe — the cleanup can clobber another
    // in-flight request's mirror. The correct fix in that case is
    // to switch the mirror to `AsyncLocalStorage` (Node 14+, built
    // into `async_hooks`) and drop this finally block.
    //
    // For now, `delete` (not `= undefined`) so `typeof currentUser
    // !== 'undefined'` checks in consumers behave correctly.
    delete globalThis.currentUser;
  }
});

// POST endpoint to save trips
app.post('/api/trips', ensureAuthenticated, async (req, res) => {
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

    // 1. Delete user trips
    await db.collection("trips").deleteMany({ userId: userIdStr });

    // 2. Delete user trip logs
    await db.collection("trip_logs").deleteMany({ userId: userIdStr });

    // 3. Delete user favorite places
    await db.collection("favorite_places").deleteMany({ userId: userIdStr });

    // 4. Logout session
    req.logout((err) => {
      if (err) {
        console.error('Logout error during reset:', err);
        return res.status(500).json({ error: 'Failed to logout after reset' });
      }
      req.session.destroy(() => {
        res.json({ success: true, message: 'User account and all data have been completely deleted.' });
      });
    });

  } catch (error) {
    console.error("Error during factory reset:", error);
    res.status(500).json({ error: "Internal server error during factory reset" });
  }
});

startServer();
