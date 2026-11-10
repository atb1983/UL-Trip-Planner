/**
 * js/rpc-cache-policy.mjs — THE client cache policy registry for RPC methods.
 * =============================================================================
 *
 * One table, two consumers:
 *   - `js/cached-rpc.mjs` — the TTL/dedup wrapper (declares TTL, privacy,
 *     owner and invalidation for the surfaces that opt in);
 *   - `js/api.service.mjs` — `API.rpc`, the RAW path every other caller uses.
 *     Its cache-through is STRICTLY fail-closed: a method is populated/
 *     served from the offline store **only if it is declared here**.
 *
 * Why this module exists (offline gap, 2026-09):
 *   The app already caches RPC reads and serves them offline — but only on the
 *   ~10 surfaces that call `cachedRpc`. Every other surface (trips, crew, gear,
 *   logic rules, POIs, favourites list, stats) calls `window.API.rpc` directly,
 *   which `throw`s while offline. Measured in the built app (see
 *   `.freebuff/offline-app-audit.cjs`): after a normal online visit the shell,
 *   its modules and the dashboard all boot offline from the service worker, and
 *   the ONLY failing requests are `/api/*` — so the cards render with NO data.
 *   This table is what closes that gap: a declared read is stored on success and
 *   served (marked stale via `PluginEventBus 'cached-rpc'/'stale-data'`) when the
 *   network is gone.
 *
 * Full audit, the measured before/after, and the gaps left open on purpose:
 * `docs/offline-capability-audit-2026-09.md`.
 *
 * THE RULE — a method belongs here only if ALL of these hold:
 *   1. it is READ-ONLY (no `save`, `add`, `delete`, `update`, `import`, `set`,
 *      `reset`, `copy`, `duplicate`, `toggle`, `reorder`, `seed`, `bulk`, `edit` — a declared write
 *      would let a failed mutation resolve from cache and look successful);
 *   2. its payload is the user's own data (or public location/weather data),
 *      never a secret (API keys, tokens, session material);
 *   3. user-owned data is `private: true` + `scope: 'user'`, so entries land
 *      under the per-user scope hash (`AppCache.scopeToUser`) and a user switch
 *      or sign-out can never serve one account's data to another. A private
 *      method is NOT cached until an identity has scoped the store, which is
 *      also how it fails closed before login.
 *
 * `ttl` is the ONLINE freshness window (how long `cachedRpc` may answer without
 * the network). The offline fallback ignores it on purpose (`AppCache.peek`) —
 * offline, the last-known value is better than a blank card — which is why the
 * stale event carries the entry's real age.
 *
 * `invalidation` documents the mutation that should invalidate the entry. The
 * offline store is TTL-driven, so a mutation does not purge today; the field is
 * the honest declaration of what stale data would be wrong, and the follow-up
 * for a mutation-aware purge.
 *
 * `js/rpc-cache-policy.tests.js` cross-checks this table against the SERVER
 * allowlist (`server/rpc-schemas.js`): a new read-shaped method fails the test
 * until it is either declared here or explicitly excluded with a reason. That
 * is what keeps "absent = not cacheable" from silently starving a new surface.
 *
 * No `window` at module level — import-safe in Node tests and dialogs.
 */

/** Default TTL for `cachedRpc` calls that declare no policy (3 hours). */
export const DEFAULT_TTL = 10800;

/**
 * method → { ttl, private, scope?, owner, invalidation }
 * `private: true` requires `scope: 'user'`.
 */
export const CACHE_POLICIES = {
  // ── public / location-based (cacheable, safe across users) ────────────
  // getCurrentWeather / getWeatherForecast declare `forwardForceRefresh`: a
  // `{ forceRefresh: true }` opts ALSO flips the positional forceRefresh arg
  // (index 2) sent to the server. Without it the client cache is bypassed but
  // the server's own WeatherService TTL cache answers — the widget refresh
  // button looked like a no-op (user report).
  getCurrentWeather:    { ttl: 21600, private: false, owner: 'public', invalidation: 'none', forwardForceRefresh: true },
  getWeatherForecast:   { ttl: 21600, private: false, owner: 'public', invalidation: 'none', forwardForceRefresh: true },
  // OWM capability expansion: air pollution + 16-day daily forecast are
  // location-based public reads like the forecast (air quality shifts
  // faster, so a shorter TTL).
  getAirPollution:      { ttl: 1800,  private: false, owner: 'public', invalidation: 'none' },
  getDailyForecast16:   { ttl: 21600, private: false, owner: 'public', invalidation: 'none' },
  // getAstroEventsData also returns `enrichedSky`, the computed sky payload
  // (sun/moon, twilight, golden + blue hour, day length, conditions).
  // READ PATH: CelestialOutlookPanel._fetchCelestialEvents and
  // CelestialOutlookWidget both call cachedRpc('getAstroEventsData') and hand
  // the result to AstroSkyPayload.fromRpcResult(), which persists it under
  // td_astro_enriched_sky_v1. Every sky surface then reads it back through
  // AstroSkyPayload (the panel's Tonight's Sky block, the dashboard widget's
  // visibility score, SkyDataService, CelestialCatalogue,
  // CelestialOutlookConfigPanel). AstroEventsService itself is server-only, so
  // this RPC is the ONLY way the browser sees the payload — keep the field in
  // the projection. Bump the AppCache method version when adding fields here, or
  // already-cached responses without them will be served for a full TTL.
  getAstroEventsData:   { ttl: 43200, private: false, owner: 'public', invalidation: 'none' },
  // Starlink fleet stats / re-entries / SGP4 passes — public location-based
  // read; server already caches CelesTrak feeds (12h) and passes (6h), so
  // the client TTL mirrors the server's fleet cadence.
  getStarlinkData:      { ttl: 43200, private: false, owner: 'public', invalidation: 'none' },
  reverseGeocode:       { ttl: 21600, private: false, owner: 'public', invalidation: 'location-change' },
  getIpLocation:        { ttl: 21600, private: false, owner: 'public', invalidation: 'none' },
  getLunarForecastData: { ttl: 43200, private: false, owner: 'public', invalidation: 'none' },
  searchUnsplash:       { ttl: 3600,  private: false, owner: 'public', invalidation: 'none' },
  // A place/name lookup is a pure read of provider data; the typed query is the
  // cache key, so an offline draft keeps validating the same names.
  validateLocation:     { ttl: 21600, private: false, owner: 'public', invalidation: 'none' },

  // ── shared catalogue (admin-controlled, not per-user) ────────────────
  getGearLibraryFull:   { ttl: 3600,  private: false, owner: 'shared', invalidation: 'gear-import' },

  // ── USER-PRIVATE — cacheable ONLY under an active per-user scope ─────
  // (docs/offline-capability-audit-2026-09.md §3: trips/gear/favourites read
  // offline). With the scope active the entry lands in the per-user-scoped
  // store; without it (logged out / pre-identity) `private: true` + `!scoped`
  // keeps them NEVER cached (R1.7 fail-closed). `scopeToUser` is wired when
  // identity resolves — over the network AND from the offline identity
  // snapshot (both halves, see §3); `clear()`/`clearScope()` reset on sign-out.
  getFavoritePlaces:    { ttl: 21600, private: true, scope: 'user', owner: 'user', invalidation: 'favourite-mutation' },
  getFavouritePlaces:   { ttl: 21600, private: true, scope: 'user', owner: 'user', invalidation: 'favourite-mutation' },
  getLastMissionState:  { ttl: 21600, private: true, scope: 'user', owner: 'user', invalidation: 'mission-change' },
  getMissionState:      { ttl: 21600, private: true, scope: 'user', owner: 'user', invalidation: 'mission-change' },
  hasUserGearData:      { ttl: 21600, private: true, scope: 'user', owner: 'user', invalidation: 'gear-import' },
  getGearData:          { ttl: 21600, private: true, scope: 'user', owner: 'user', invalidation: 'none' },
  // Active trip draft (server cross-device copy) — scoped so the trip
  // renders offline on a fresh device (docs/offline-capability-audit-2026-09.md
  // §2/§3). Read path: ActiveTripView.mjs mount + TripDesigner tdHydrateEditDraft/
  // tdLoadMostRecentDraft call cachedRpc('getTripDraft'). Invalidated by the
  // outbox's trip.save replay + the designer save.
  getTripDraft:         { ttl: 21600, private: true, scope: 'user', owner: 'user', invalidation: 'trip-mutation' },

  // ── the rest of the user's own data (added 2026-09: these are the reads the
  //    API.rpc path makes, and the reason every non-cachedRpc card was empty
  //    offline). Each is a pure read of user-owned rows, scoped per user. ──
  getEnrichedRecentLocations: { ttl: 21600, private: true, scope: 'user', owner: 'user', invalidation: 'recent-location-mutation' },
  listPois:             { ttl: 21600, private: true, scope: 'user', owner: 'user', invalidation: 'poi-mutation' },
  getGearItems:         { ttl: 21600, private: true, scope: 'user', owner: 'user', invalidation: 'gear-import' },
  getAllGearHtml:       { ttl: 3600,  private: true, scope: 'user', owner: 'user', invalidation: 'gear-import' },
  getCategoryValuesServer: { ttl: 21600, private: true, scope: 'user', owner: 'user', invalidation: 'gear-import' },
  getSleepLogicData:    { ttl: 21600, private: true, scope: 'user', owner: 'user', invalidation: 'logic-rule-mutation' },
  getClothingLogicData: { ttl: 21600, private: true, scope: 'user', owner: 'user', invalidation: 'logic-rule-mutation' },
  getUserLogicRules:    { ttl: 21600, private: true, scope: 'user', owner: 'user', invalidation: 'logic-rule-mutation' },
  getCrewMembers:       { ttl: 21600, private: true, scope: 'user', owner: 'user', invalidation: 'crew-mutation' },
  getUserProfileStats:  { ttl: 21600, private: true, scope: 'user', owner: 'user', invalidation: 'trip-mutation' },
  getPluginTiers:       { ttl: 21600, private: true, scope: 'user', owner: 'user', invalidation: 'preference-change' }
};

/**
 * Read-shaped methods in the server allowlist that are deliberately NOT
 * cacheable, each with the reason. The cross-check test fails when a NEW
 * read-shaped method is neither declared above nor listed here, so this is the
 * review gate rather than a place to park inconvenient methods.
 */
export const NOT_CACHEABLE = {
  getImportProgress: 'a polled progress value — serving a frozen copy would fake a stalled import',
  getSheetUrl: "legacy Google-Sheets helper; not part of the app's offline data",
  getInspirationData: 'daily-rotating editorial content, not user data; the widget already owns its own cache',
  getTripLogs: 'the boot hydration writes the server list into the history mirror the rest of the app reads'
    + ' (trip_dialed_pastLogs_cache + mission_history_logs, one write pass in Onboarding_Handler); a second'
    + ' AppCache copy would let the two disagree about which trips are archived — the same reason'
    + ' listPlannedTrips is not cached here',
  getAdventureNarrative: 'generated prose per request; a cached copy would read as the current story',
  getShortAdventureNarrative: 'generated prose per request; a cached copy would read as the current story',
  getWeatherSources: 'a server-config capability probe; a cached copy could hide a source that was'
    + ' just configured (and it is a tiny call made once when the Weather settings panel mounts)',
  listSavedRoutes: 'js/saved-routes-sync.mjs owns the merge into td_saved_routes (one store every surface'
    + ' renders from, synchronously and offline); a second AppCache copy would let the two disagree and would'
    + ' replay the merge against the wrong baseline',
  getSyncRevisions: 'a per-domain change counter — caching it would defeat the entire point of asking whether'
    + ' a foreground pass needs to refetch anything',
  listPlannedTrips: 'js/planned-trips.mjs owns the device copy (its own versioned storage key, so it'
    + ' renders synchronously AND offline) and refreshes it from this read; a second copy in AppCache'
    + ' would let the two disagree about the same list — and the merge that keeps an offline-created'
    + ' trip from being dropped would be reading the wrong one'
};

/** The policy for a method, or null when it is not declared (fail-closed). */
export function policyFor(method) {
  if (typeof method !== 'string' || !method) return null;
  return Object.prototype.hasOwnProperty.call(CACHE_POLICIES, method) ? CACHE_POLICIES[method] : null;
}

/**
 * True when the policy declares this method cacheable at all (a `ttl: 0`
 * declaration is an explicit "never"). Scope/identity gating is NOT applied
 * here — that is runtime state (`AppCache.isUserScoped()`), applied by each
 * consumer so a private method fails closed before identity resolves.
 */
export function isCacheableRead(method) {
  const p = policyFor(method);
  return !!p && p.ttl > 0;
}

/** True when the entry may only live under a per-user scope. */
export function requiresUserScope(method) {
  const p = policyFor(method);
  return !!p && p.private === true;
}

/** The declared TTL (seconds) for a method, else null. */
export function ttlFor(method) {
  const p = policyFor(method);
  return p && p.ttl > 0 ? p.ttl : null;
}

/** A shallow copy for tooling/tests — callers cannot mutate the live table. */
export function getCachePolicies() {
  const copy = {};
  for (const m of Object.keys(CACHE_POLICIES)) copy[m] = Object.assign({}, CACHE_POLICIES[m]);
  return copy;
}

// Deliberately NO window bridge: both consumers (`js/cached-rpc.mjs` and
// `js/api.service.mjs`) are ESM modules that import this table, so a global
// would be a new ad-hoc `window.*` surface with no classic-script consumer
// (AGENTS §4.1/§4.6). Tooling and probes can `import()` this file directly from
// the page context.
