/**
 * server/gas-shim.js
 * ─────────────────────────────────────────────────────────────────────────
 * Phase 24 — final GAS-shim trim.
 *
 * History: the legacy server.js (Phases ≤1C) used `vm.createContext({…})`
 * to pin up a Google Apps Script emulation environment. Every root-level
 * `.js` file was loaded into that VM via `vm.runInContext()` because they
 * referenced 8 GAS-only globals: `PropertiesService`, `CacheService`,
 * `Session`, `Utilities`, `DriveApp`, `UrlFetchApp`, `HtmlService`,
 * `SpreadsheetApp`.
 *
 * Phases 1D → 23 progressively migrated those consumers:
 *   • Theme / Configuration / EnvironmentUtils / GearRepository / etc.
 *     were rewritten from classic `.js` into ESM `.mjs` and loaded via
 *     `await import()` from server.js (the `MIGRATED_FILES` loop).
 *   • AstroEventsService / MissionWindowService / LunarPhasePresenter /
 *     NutritionService etc. were ported to a "shim-free" shape: they no
 *     longer read the shim's bare globals; they use `process.env`,
 *     `Intl.DateTimeFormat`, in-process `Map` caches, the shared
 *     `Utils/Cache.mjs#createTtlCache`, etc.
 *   • Phase 22 ran the "Full Sweep" that retrospectively moved the
 *     last production server files into .mjs shape.
 *   • Phase 23 deleted 11 dead-mirror classic .js siblings.
 *
 * This Phase-24 trim closes the remaining gap: three production .mjs
 * holdouts (WeatherService.mjs / WeatherCoordinator.mjs / JournalService.mjs)
 * still had bare-identifier reads of `PropertiesService`,
 * `UrlFetchApp`, and `CacheService`. Those consumers have now ported
 * to:
 *
 *   • PropertiesService → Utils/EnvKey.mjs#getApiKey(name)
 *       Same per-user-key priority logic as the shim's old getProperty
 *       (user.apiKeys[userKeyMap[name]] first, then process.env for
 *       developers, normalize trim + quote-strip after).
 *
 *   • UrlFetchApp → Utils/Net.mjs#httpFetch(url, options)
 *       Synchronous surface preserved by shelling out to the system
 *       `curl` binary via `child_process.execFileSync` — same
 *       behavior as the shim's old curlFetch. Same return shape:
 *       `{ getResponseCode(), getContentText() }`.
 *
 *   • CacheService → module-level createTtlCache() in each .mjs
 *       (Utils/Cache.mjs). Behaviorally identical: the shim's
 *       getScriptCache() returned a single shared instance behind a
 *       closure-captured `_localCache`, so module-level instances
 *       match the same cross-call lifetime scope.
 *
 * After those migrations, only ONE GAS-shaped surface remains
 * attached to globalThis + the VM context: `HtmlService`. It is
 * retained because:
 *
 *   1. server.js's `renderTemplate()` function still uses
 *      `vm.runInContext()` to evaluate `<?!= expr ?>` scriptlets against
 *      the VM context. The context object (below) keeps `HtmlService`
 *      wired so any `<?!= HtmlService.X() ?>` scriptlet still resolves
 *      against the legacy HtmlService facade.
 *
 *   2. JournalService.generateSocialShareHtml() renders the
 *      SocialShareCard.html template at runtime via the shim's
 *      `HtmlService.createTemplateFromFile` API. SocialShareCard.html
 *      contains a `<? for (...) { ?> … <? } ?>` loop block that the
 *      current vm.runInContext evaluator handles inline; restructuring
 *      that template (or rewriting the render path with a loop-aware
 *      helper) is the Phase 1E/1F target described in
 *      server/migration-plans/renderTemplate-scriptlet-VM.md.
 *
 * What's NOT in this shim anymore
 * ───────────────────────────────
 *   • PropertiesService, UrlFetchApp, CacheService, Session, Utilities,
 *     DriveApp, SpreadsheetApp — all retired per the migration table
 *     above. The shim's helpers (curlFetch, makeCacheHandle, _localCache,
 *     normalizeEnv) are gone with them.
 *
 *   • The classic `.js` GAS shims (Theme.js, Config.js, AppGlobals.js,
 *     etc.) that the original LoadScripts() VM loop fed into the
 *     sandbox have been migrated to .mjs long ago. The loop is now
 *     effectively empty — only `MissionWindowServiceTests.js` (a
 *     Phase-22 test fixture) passes the `excluded`-Set + filter regex
 *     and reaches vm.runInContext().
 *
 * IMPORTANT: this file is CJS, not ESM. It's loaded with `require()` at
 * the very top of server.js BEFORE any `await import()` (so the
 * HtmlService attachment lands before any consumer evaluates). CJS
 * `require()` is synchronous, which is what we need for global
 * attachment to happen at module-load time.
 *
 * What this file still provides, post-trim
 * ─────────────────────────────────────────
 *   1. `globalThis.HtmlService` + `context.HtmlService` — the legacy
 *      HtmlService Proxy, wired to server.js's renderTemplate via
 *      `installHtmlServiceBackend()` (called from startServer()).
 *   2. `globalThis.__currentUser` + `context.__currentUser` — the
 *      per-request user bridge. The /api/rpc dispatcher writes to
 *      globalThis; active template scriptlets and any tail-end
 *      classic-script reads from context's parallel view.
 *   3. Base VM-context globals: console, setTimeout, setInterval,
 *      Date, Math, JSON, Array, Object, String, Number, Boolean,
 *      RegExp, Error, Map, Set, process.
 *   4. Template defaults (initialLocation, initialCoords, events,
 *      weatherMode, initialData, focusLogic) — set by
 *      `renderTemplate(filename, templateVars, …)` at request time.
 *   5. `db` placeholder — overwritten with the live `client.db(...)`
 *      after Mongoose connects.
 */
// ── per-request user bridge ─────────────────────────────────────
// Setter writes globalThis.__currentUser from server.js's /api/rpc
// dispatcher per request. Mirror definition on the VM context's
// __currentUser lives further down (Object.defineProperty, so it
// survives vm.createContext's internal global-object creation).
const currentUserRef = { value: null };
Object.defineProperty(globalThis, '__currentUser', {
  get() { return currentUserRef.value; },
  set(v) { currentUserRef.value = v; },
  configurable: true
});

// ── HtmlService (the 1 remaining GAS-shaped global) ────────────
// Mirrors the GAS HtmlService template API. Backed by renderTemplate,
// wired via `installHtmlServiceBackend()` from server.js's
// startServer() (function declarations hoist, so the call works even
// though renderTemplate is defined later in the file).
//
// Consumers today (both slated to retire with Phase 1E/1F):
//   1. JournalService.generateSocialShareHtml() — sets template.foo
//      props, calls template.evaluate().getContent() to render
//      SocialShareCard.html server-side.
//   2. server.js's renderTemplate() — vm.runInContext scriptlets
//      resolve `HtmlService.createHtmlOutputFromFile(...)` against
//      this same object, even though no live scriptlet currently uses
//      it (kept for forward-compat with any future template that
//      reaches for it).
let _htmlServiceBackend = null;
function makeHtmlOutputObject(filename, templateVars) {
  const obj = {
    setWidth() { return this; },
    setHeight() { return this; },
    setTitle() { return this; },
    addMetaTag() { return this; },
    setXFrameOptionsMode() { return this; },
    getContent() { return _htmlServiceBackend(filename, templateVars || {}); }
  };
  return obj;
}
const HtmlService = {
  createTemplateFromFile(filename) {
    const templateVars = {};
    const tpl = {
      _vars: templateVars,
      evaluate() { return makeHtmlOutputObject(filename, templateVars); }
    };
    return new Proxy(tpl, {
      set(target, key, value) {
        if (key !== '_vars' && key !== 'evaluate') templateVars[key] = value;
        target[key] = value;
        return true;
      }
    });
  },
  createHtmlOutputFromFile(filename) {
    return makeHtmlOutputObject(filename);
  },
  XFrameOptionsMode: { ALLOWALL: 'ALLOWALL' }
};
globalThis.HtmlService = HtmlService;

// ── VM context object ──────────────────────────────────────────
// Returned to server.js, which wraps it via vm.createContext() so
// classic-script tail-end files (currently only
// MissionWindowServiceTests.js — a Phase-22 test fixture) can find
// the same console/HtmlService/process shape they used to find in
// the legacy GAS emulation environment. ESM services are mirrored
// onto BOTH this context and globalThis via the MIGRATED_FILES loop
// in server.js's startServer(), so their bare-identifier reads
// resolve cleanly under vm.runInContext().
const context = {
  // Template variable defaults — overwritten by renderTemplate's
  // per-request `templateVars` argument when the scriptlet evaluator
  // reads them.
  initialLocation: '',
  initialCoords: '{}',
  events: '[]',
  weatherMode: 'live',
  initialData: '{}',
  focusLogic: false,

  // Standard JS globals (parity with the legacy VM context — needed
  // by any classic-script tail-end file that survives the filter
  // regex, even though that body is now a single test fixture).
  console, setTimeout, setInterval, Date, Math, JSON, Array, Object,
  String, Number, Boolean, RegExp, Error, Map, Set,

  // Node `process` global — same parity rationale: classic-script
  // reads of `process.env.X` (e.g. inside MissionWindowServiceTests.js
  // fixture resolving FIXTURES_DIR) need to fall through to the live
  // Node `process` object. dotenv is loaded at server.js startup
  // BEFORE gas-shim's require runs, so process.env here is post-dotenv.
  process,

  // The 1 remaining GAS global — see HtmlService block above.
  HtmlService,

  // MongoDB database client placeholder; server.js overwrites with
  // the real `db` after Mongoose connects (see startServer()).
  db: null
};

// Mirror __currentUser onto the VM context so any classic-script
// tail-end that reads `context.__currentUser` (rather than
// `globalThis.__currentUser`) sees the same per-request user the
// /api/rpc dispatcher just wrote. Object.defineProperty (rather than
// object-literal getter syntax) is the belt-and-suspenders pattern:
// the parallel globalThis version above uses the same approach so
// vm.createContext's internal global object doesn't accidentally
// drop the getter semantics during wrapping.
Object.defineProperty(context, '__currentUser', {
  get() { return currentUserRef.value; },
  set(v) { currentUserRef.value = v; },
  enumerable: true,
  configurable: true
});

module.exports = {
  context,
  installHtmlServiceBackend(fn) { _htmlServiceBackend = fn; }
};
