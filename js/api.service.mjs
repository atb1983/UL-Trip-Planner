/**
 * API Service - Replaces google.script.run with fetch() calls
 * Communicates with the Node.js backend server
 *
 * ── Phase 1C: ESM migration ─────────────────────────────────────────
 * This file is the second .js → .mjs migration. Previously it was
 * `js/api.service.js` (classic-script, loaded via `<script src>` in
 * src/utils/GlobalCore.html + 3 dialog HTMLs). The Node VM `loadScripts()` loop
 * does NOT load it — the file is browser-only — so there were no
 * Node-side consumers to migrate. The test file
 * `js/api.service.tests.js` used `require()` to import `rpc` +
 * `API_BASE_URL` for mocking; it now uses `await import()` of this
 * `.mjs` file (Node 14+ supports `import()` from CJS).
 *
 * The file is renamed `.mjs` so the test runner can `await import()`
 * it from a CJS test without a sub-`package.json`. The 4 root .html
 * files that load it (`<script src="js/api.service.js">`) are updated
 * to `<script type="module" src="js/api.service.mjs">` — `.mjs` files
 * MUST be loaded with `type="module"` per the ESM spec.
 *
 * Browser consumers still get `window.API` via the side-effect block
 * at the bottom — the 180+ `window.API.rpc(...)` call sites across
 * the project are unchanged. The new named exports (`export const
 * rpc`, etc.) are for ESM consumers (the test runner) that prefer
 * real imports over globals.
 *
 * The dual-mode pattern (`export const` for ESM + `window.API` for
 * the classic-script global) is intentional: it's the minimum-cost
 * migration that keeps the existing 180 call sites working while
 * enabling Node-side ESM imports for tests. A future "Phase 1F"
 * (replace `window.API.rpc` with `import { rpc } from './api.service.mjs'`)
 * will be a separate sweep.
 */

// PR-R1.10 task 2: the offline-aware fetch wrapper supplies the unified
// resilience policy (OFFLINE short-circuit, degraded-read retry, stable
// OFFLINE/DEGRADED/TIMEOUT/NETWORK codes). apiRequest() and rpc() route
// their fetch through it; when no ConnectionMonitor is present the wrapper
// is an exact passthrough, so Node tests and non-shell consumers are
// unaffected.
import offlineAwareFetch, { getMonitorStatus, isConnectionFailure, OFFLINE_CODES } from './offline-aware-fetch.mjs';

// The ENDPOINT half of the same policy story (js/api-endpoint-policy.mjs): the
// non-RPC `/api/*` boot reads. `apiGet` below is the ONE reader for those — see
// its doc block for the contract.
import { endpointPolicyFor, isOfflineCacheable, requiresUserScope, ttlForEndpoint, OFFLINE_BEHAVIOURS } from './api-endpoint-policy.mjs';

// The client cache POLICY (js/rpc-cache-policy.mjs) is the ONE registry that
// declares which RPC methods may be cached and whether they are user-scoped.
// `cachedRpc` (the TTL wrapper ~10 surfaces use) has always consulted it; the
// RAW path — every other caller, which is most of the app — did not, so those
// surfaces simply threw while offline and rendered empty cards. `rpc()` now
// uses the same table for a STRICTLY fail-closed cache-through:
//   · SUCCESS of a declared read  → store it (`AppCache.put`),
//   · OFFLINE failure of a declared read → serve the last-known value from
//     `AppCache.peek` and announce it on `PluginEventBus` ('cached-rpc',
//     'stale-data') so a surface can label an offline copy,
//   · anything else (undeclared method, a write, an HTTP/server error, no
//     entry, offline support disabled) → unchanged: the error propagates.
// Online behaviour is untouched: the network always wins, and the cache is
// only consulted after a network failure.
import { policyFor, ttlFor } from './rpc-cache-policy.mjs';

// The other half of the outage contract (js/rpc-db-resume.mjs): a database
// hiccup is temporary, so a READ that hit the server's retryable 503 waits for
// the database to come back and re-issues itself instead of leaving the panel
// that awaited it half-loaded. Writes are never replayed here.
import {
  createDbRecovery,
  isDatabaseUnavailableError,
  isResumableRead,
  DB_RESUME_BUDGET_MS
} from './rpc-db-resume.mjs';

// `process` is a Node global and is undefined in the browser. Guard the
// lookup so this file can be loaded as a `<script type="module" src>` in
// the bundled `public/index.html` (loaded from `src/utils/GlobalCore.html`).
// Without the guard, the browser would throw a ReferenceError on first
// parse and the whole `window.API` registration at the bottom of this
// file would never run — taking the migrated `await API.rpc(...)` call
// sites down with it.
/**
 * PR-R1.6: API-origin resolution is explicit and fail-closed. The app is
 * same-origin by design — the server's CSRF/origin protection rejects
 * cross-origin mutations, so a separate API origin is not a supported
 * topology. In a browser the API root is therefore derived from the page
 * origin (never a guessed host); the API_URL env override applies only in
 * Node/test contexts, with the documented localhost dev default as the
 * last resort.
 */
function nativeApiBaseUrl() {
  try {
    if (typeof window === 'undefined') return '';
    const cap = window.Capacitor;
    if (!(cap && typeof cap.isNativePlatform === 'function' && cap.isNativePlatform())) return '';
    const override = (window.__TRIP_DIALED_API_BASE_URL || window.__MOBILE_API_BASE_URL || '').toString().trim();
    return (override ? override.replace(/\/+$/, '') : 'https://trip-dialed-app.onrender.com/api');
  } catch (_) { return ''; }
}

function desktopApiBaseUrl() {
  try {
    if (typeof window === 'undefined') return '';
    if (!window.tripdialedDesktop) return '';
    const origin = (window.location && window.location.origin) ? String(window.location.origin) : '';
    const proto = (window.location && window.location.protocol) ? String(window.location.protocol) : '';
    const isLocalFile = proto === 'file:';
    const isOpaqueLocal = origin === 'null' || origin.startsWith('capacitor://') || origin.startsWith('ionic://');
    if (!isLocalFile && !isOpaqueLocal) return '';
    const override = (window.__TRIP_DIALED_API_BASE_URL || '').toString().trim();
    return (override ? override.replace(/\/+$/, '') : 'https://trip-dialed-app.onrender.com/api');
  } catch (_) { return ''; }
}

export function resolveApiBaseUrl() {
  if (typeof window !== 'undefined' && window.location && window.location.origin) {
    // Capacitor bundled shells run from a local app origin (capacitor://localhost,
    // https://localhost, file://, etc.). Relative `/api` calls then hit the shell,
    // which serves HTML instead of JSON and triggers `Unexpected token '<'` parse
    // errors. In native Capacitor builds, route API calls to the hosted backend.
    const nativeBase = nativeApiBaseUrl();
    if (nativeBase) return nativeBase;
    // Electron desktop shell can load bundled local files (offline-from-scratch).
    // In that case file:// origin has no API; use hosted backend when online.
    const desktopBase = desktopApiBaseUrl();
    if (desktopBase) return desktopBase;
    return window.location.origin + '/api';
  }
  return (typeof process !== 'undefined' && process.env && process.env.API_URL) || 'http://localhost:3000/api';
}

export const API_BASE_URL = resolveApiBaseUrl();

// ── PR-R0.4 — CSRF token ────────────────────────────────────────────────
// The server issues a session-bound synchronizer token at GET /api/auth/csrf
// and mirrors it into a non-HttpOnly cookie. Browser requests are already
// protected by the server's same-origin Origin/Referer validation, so this
// header is defense in depth — and it is the documented contract for
// non-browser/API clients. The token is fetched once per page load and
// cached; a failed fetch degrades gracefully (no header) rather than
// breaking the request.
//
// Routed through `apiGet` (js/api-endpoint-policy.mjs) so an OFFLINE boot does
// not attempt the request at all: offline there is no server to accept the
// mutation the token would protect, so the honest answer is "no token" and the
// Origin/Referer check above still guards browser requests (AGENTS §3.3). Before
// this, the boot's warm-up fired a request that could not succeed and logged a
// browser-level network error on every offline load.
let csrfTokenPromise = null;

export function getCsrfToken() {
  if (!csrfTokenPromise) {
    const nativeBase = nativeApiBaseUrl();
    const csrfUrl = nativeBase ? (nativeBase.replace(/\/+$/, '') + '/auth/csrf') : '/api/auth/csrf';
    csrfTokenPromise = apiGet(csrfUrl)
      .then((data) => (data && data.token) || null)
      .catch((err) => {
        csrfTokenPromise = null;
        throw err;
      });
  }
  return csrfTokenPromise;
}

async function csrfHeaders() {
  // Only browser contexts attach the token; Node tests/exports skip it.
  if (typeof window === 'undefined') return {};
  try {
    const token = await getCsrfToken();
    return token ? { 'X-CSRF-Token': token } : {};
  } catch (_) {
    return {};
  }
}

// Deleted-user / expired-session detection (user request: "if the user was
// deleted from MongoDB the app needs to detect this situation and sign
// out"). The SERVER already flags it — passport's deserializeUser resolves
// `false` when the session's user no longer exists, so every protected
// endpoint 401s with AUTHENTICATION_REQUIRED. When such a 401 arrives
// while the client still believes it is signed in, the session is dead:
// hand off to the shell's silent sign-out
// (ModalsController.globalHandleSessionInvalidated) so the stale identity
// + local user data are cleared and the user lands on the signed-out
// experience instead of a half-broken "signed in" UI. Anonymous 401s (no
// identity) are normal and never trigger it.
function _maybeSessionInvalidated(status, code) {
  if (status !== 401) return;
  if (typeof window === 'undefined') return;
  let believedSignedIn = false;
  try {
    const id = window.__userIdentity;
    // Canonical identity only (PR-A4: the retired window.currentUser mirror
    // is never read by browser code — nothing writes it anymore).
    believedSignedIn = !!(id && (id.email || id.username || id.displayName));
  } catch (_) { return; }
  if (!believedSignedIn) return;
  try {
    if (typeof window.globalHandleSessionInvalidated === 'function') {
      window.globalHandleSessionInvalidated({ code: code || 'AUTHENTICATION_REQUIRED' });
    }
  } catch (_) { /* best-effort */ }
}

/**
 * Generic API request handler
 */
export async function apiRequest(endpoint, method = 'GET', data = null) {
  const url = `${API_BASE_URL}${endpoint}`;
  const headers = {
    'Content-Type': 'application/json',
  };
  const options = {
    method,
    headers,
  };

  if (method !== 'GET' && method !== 'HEAD' && typeof window !== 'undefined') {
    Object.assign(headers, await csrfHeaders());
  }

  if (data) {
    options.body = JSON.stringify(data);
  }

  try {
    // PR-R1.10: route through the offline-aware wrapper — OFFLINE short-circuit,
    // degraded GET/HEAD retry with bounded backoff, stable error codes.
    const response = await offlineAwareFetch(url, options);

    // Deleted-user / expired-session detection fires on ANY 401 (even a
    // non-JSON error body, before parsing) — see _maybeSessionInvalidated.
    _maybeSessionInvalidated(response.status, 'AUTHENTICATION_REQUIRED');

    if (!response.ok) {
      // The CODE is what tells a caller WHY. A 503 `DATABASE_UNAVAILABLE` means
      // the session could not be READ, which is not the same fact as a 401
      // (`AUTHENTICATION_REQUIRED`) and must not sign the user out — see
      // `_maybeSessionInvalidated` above and server/db-availability.mjs. Losing
      // the code here left every caller with a bare message.
      const error = await response.json().catch(() => ({}));
      const failure = new Error(error.error || error.message || 'API request failed');
      failure.code = error.code || (response.status === 503 ? 'SERVICE_UNAVAILABLE' : null);
      failure.status = response.status;
      throw failure;
    }

    return await response.json();
  } catch (error) {
    console.error(`[API] ${method} ${endpoint} failed:`, error);
    throw error;
  }
}

/**
 * Generic RPC client — the modern async/await replacement for the
 * `google.script.run` polyfill in `src/utils/GlobalCore.html`. Migrated call sites
 * can `await API.rpc('method', arg1, arg2)` instead of building
 * `.withSuccessHandler().withFailureHandler()` chains. The polyfill stays
 * in place until every call site is migrated, so existing code is
 * unaffected.
 *
 * Semantics intentionally match the polyfill so migrated sites can
 * drop-in replace the old pattern:
 *   - Resolves with `data.result` on success.
 *   - Throws `new Error(data.error)` when the server returns a 200-OK
 *     body of `{ error: "..." }` (the RPC catch block in server/server.js
 *     uses `res.json({ error: err.message })` without a 4xx/5xx status,
 *     so a naive `fetch().then(r => r.json())` would silently hand the
 *     caller a `{ error }` object instead of a rejection).
 *   - Throws on `!response.ok` (e.g. 404 when the method is not found).
 *   - Throws on fetch network failures (offline, CORS, etc).
 *   - Throws on non-JSON responses (HTML error page from a proxy, 502
 *     without a body, etc).
 *   - Sends the session cookie via `credentials: 'same-origin'` so
 *     calls initiated from inside a same-origin iframe (e.g. the
 *     AllGearManager or LogicTuner dialogs rendered into
 *     `<iframe srcdoc>` by `globalShowWebAppModal`) still authenticate
 *     against the express-session middleware.
 */
/**
 * The cache key params for an `API.rpc(method, ...)` call.
 *
 * `cachedRpc` keys on its `params` argument (its first non-opts arg), and this
 * path must derive the SAME key from the same call so an entry written by one
 * path is visible to the other: the first argument when it is an object/array,
 * otherwise `{}` (a no-arg call). Scalars are left out on purpose — a method
 * whose only argument is a string is not a data read with a meaningful cache
 * identity, and guessing one would risk serving another query's answer.
 */
function _offlineCacheParams(args) {
  const first = args && args.length ? args[0] : null;
  if (first && typeof first === 'object') return first;
  return {};
}

/**
 * True when a resolved policy declares an offline copy may be stored AND the
 * store is allowed to hold it right now: user-private data requires an active
 * per-user scope (`AppCache.scopeToUser(email)`, wired when identity resolves),
 * so an un-authenticated or just-signed-out store never holds private rows.
 *
 * ONE rule for both transports — the RPC methods (`js/rpc-cache-policy.mjs`) and
 * the non-RPC endpoints (`js/api-endpoint-policy.mjs`). The two tables answer
 * "may this be kept?" differently (method vs `offline: 'cache'`), so each
 * consumer resolves its own policy and they share everything after that.
 *
 * @param {object|null} policy a declared policy, or null (fail-closed)
 * @param {number|null} ttl the declared TTL in seconds; a non-positive value is
 *   an explicit "never" and refuses
 * @param {'private'|false} [isPrivate] whether the payload is user-private
 */
function _offlineStoreAllowed(policy, ttl, isPrivate) {
  if (!policy) return false; // fail-closed: undeclared = never
  if (!(ttl > 0)) return false;
  if (typeof window === 'undefined') return false;
  if (typeof window.isOfflineSupportAllowed === 'function' && !window.isOfflineSupportAllowed()) return false;
  const cache = window.AppCache;
  if (!cache || typeof cache.put !== 'function') return false;
  if (isPrivate === true) {
    if (typeof cache.isUserScoped !== 'function' || !cache.isUserScoped()) return false;
  }
  return true;
}

/** Store a successful declared read for the next offline session. Best-effort. */
function _offlineStorePut(policy, ttl, isPrivate, keyName, params, data) {
  try {
    if (!_offlineStoreAllowed(policy, ttl, isPrivate)) return;
    window.AppCache.put(keyName, params, data, ttl);
  } catch (_) { /* the cache must never break a successful call */ }
}

/**
 * The last-known value for a declared read whose network call failed.
 * `AppCache.peek` ignores the TTL — offline, a stale card beats a blank one —
 * and the stale event carries the entry's real age so a surface can say so.
 *
 * `kind` labels the event payload (`method` for an RPC read, `endpoint` for a
 * non-RPC one) so a listener can tell which transport went stale without
 * parsing a name; `source` is the same split for the `__cacheLog` component
 * label.
 */
function _offlineStoreRead(policy, ttl, isPrivate, keyName, params, kind, source) {
  try {
    if (!_offlineStoreAllowed(policy, ttl, isPrivate)) return null;
    const cache = window.AppCache;
    if (typeof cache.peek !== 'function') return null;
    const entry = cache.peek(keyName, params);
    if (entry === null || entry === undefined) return null;
    try {
      if (window.PluginEventBus && typeof window.PluginEventBus.emit === 'function') {
        const payload = {
          ts: entry.ts,
          ttl: entry.ttl,
          ageMs: entry.ts ? (Date.now() - entry.ts) : null,
          offline: true
        };
        if (kind === 'endpoint') payload.endpoint = keyName;
        else payload.method = keyName;
        window.PluginEventBus.emit('cached-rpc', 'stale-data', payload);
      }
    } catch (_) { /* best-effort */ }
    if (typeof window.__cacheLog === 'function') {
      try { window.__cacheLog('STALE', source, keyName, 'offline fallback'); } catch (_) {}
    }
    return entry.data;
  } catch (_) { return null; }
}

/** The RPC-method wrappers over the shared store above. */
function _offlineCacheAllowed(method) {
  const policy = policyFor(method);
  return _offlineStoreAllowed(policy, ttlFor(method), !!(policy && policy.private === true));
}
function _offlineCachePut(method, args, data) {
  const policy = policyFor(method);
  _offlineStorePut(policy, ttlFor(method), !!(policy && policy.private === true),
    method, _offlineCacheParams(args), data);
}
function _offlineCacheRead(method, args) {
  const policy = policyFor(method);
  return _offlineStoreRead(policy, ttlFor(method), !!(policy && policy.private === true),
    method, _offlineCacheParams(args), 'method', 'API.rpc');
}

// ── Cross-tab mutation signal ─────────────────────────────────────────
// A successful mutation changes the ACCOUNT, so every other tab is now
// painting a stale mirror. This announces the domain on `td:domain-mutated`
// and `js/cross-tab-sync.mjs` carries it to the other tabs, where
// `appDataStore` revalidates that domain through its registered hydrate.
//
// The map is the client half of `server/rpc/sync-revisions.js`
// `MUTATION_DOMAINS`: same methods, same domain names, so one vocabulary
// describes a change on both sides of the wire. Only success announces — the
// throw paths below return before this runs, so a rejected mutation never makes
// another tab refresh to no purpose.
const RPC_MUTATION_DOMAINS = {
  // Crew roster
  saveCrewMember: 'crew',
  deleteCrewMember: 'crew',
  reorderCrewMembers: 'crew',

  // Calendar / future trips
  savePlannedTrip: 'plannedTrips',
  deletePlannedTrip: 'plannedTrips',

  // Saved routes
  saveSavedRoute: 'savedRoutes',
  deleteSavedRoute: 'savedRoutes',

  // Favourites
  saveFavouritePlace: 'favourites',
  deleteFavouritePlace: 'favourites',
  deleteFavoritePlace: 'favourites',
  updateFavoriteNote: 'favourites',
  updateFavoritePlace: 'favourites',
  addFavoritePlaceEnriched: 'favourites',
  saveMultipleFavoritePlaces: 'favourites',

  // Gear closet
  addGearItemServer: 'gear',
  editGearItemServer: 'gear',
  deleteGearItemServer: 'gear',
  importGearBatch: 'gear',
  importGearItemsBulk: 'gear',
  bulkModifyGearLibraryCsvServer: 'gear',
  setGearWeightTypeServer: 'gear',
  toggleMultipleItemsPacked: 'gear',
  seedCategoryServer: 'gear',
};

/** Announce the domain a successful mutation invalidated (browser only). */
function _announceMutationDomain(method) {
  if (typeof window === 'undefined') return;
  if (!Object.prototype.hasOwnProperty.call(RPC_MUTATION_DOMAINS, method)) return;
  try {
    if (typeof window.CustomEvent !== 'function' || typeof window.dispatchEvent !== 'function') return;
    window.dispatchEvent(new window.CustomEvent('td:domain-mutated', {
      detail: { method: method, domain: RPC_MUTATION_DOMAINS[method] },
    }));
  } catch (_) { /* coordination is best-effort; the write already succeeded */ }
}

// ── Resuming reads across a database outage ────────────────────────────
//
// `server/db-availability.mjs` promises that a read which could not touch the
// database answers `503 DATABASE_UNAVAILABLE` and is safe to retry. Until now
// the client treated that promise like any other rejection: the panel that
// awaited it rendered its error branch and stayed half-loaded after the
// database came back, because nothing re-issued the call.
//
// The recovery is deliberately narrow — READ methods only (a write may have
// committed before its response was lost, and `js/offline-outbox.mjs` owns
// replaying those with idempotency keys), only the server's coded retryable
// 503, and only within `DB_RESUME_BUDGET_MS`. One shared health probe serves
// every caller in the same outage, so ten widgets failing together cost one
// poll schedule, not ten.
let _dbRecovery = null;
// True while the last read attempt proved the database is down. New reads wait
// for the shared recovery probe instead of sending another failing /api/rpc
// (a polling surface would otherwise flood the server with 503s).
let _dbOutageActive = false;

function _probeDatabase() {
  return offlineAwareFetch(API_BASE_URL + '/health', {
    method: 'GET',
    headers: { Accept: 'application/json' },
    credentials: 'same-origin',
    cache: 'no-store'
  }).then(function (response) {
    if (!response || !response.ok) return false;
    return response.json().then(function (body) {
      // `db` is the server's own readiness fact (server/server.js /api/health);
      // a body we cannot parse is not proof of recovery.
      return !!(body && body.db === true);
    }).catch(function () { return false; });
  }).catch(function () { return false; });
}

const _defaultDbRecovery = createDbRecovery({ probe: _probeDatabase });
_dbRecovery = _defaultDbRecovery;

/** Test seam: swap the shared recovery loop (pass null to restore the default). */
export function _setDbRecoveryForTest(recovery) {
  _dbOutageActive = false;
  _dbRecovery = recovery || _defaultDbRecovery;
}

/**
 * Wait for the database, then re-issue a read that met the retryable outage.
 * The first error is the one the caller sees if the budget runs out, so the
 * failure a surface finally renders is the server's own, not the waiter's.
 */
async function _rpcResume(method, args, firstError) {
  const deadline = Date.now() + DB_RESUME_BUDGET_MS;
  let lastError = firstError;
  while (Date.now() < deadline) {
    const remaining = deadline - Date.now();
    try {
      await _dbRecovery.waitForAvailable(remaining);
    } catch (_) {
      break; // out of time: surface the outage, not a synthetic timeout
    }
    try {
      const result = await _rpcOnce(method, args);
      _dbOutageActive = false;
      return result;
    } catch (err) {
      // A different failure (validation, permissions, a real bug) is the answer.
      if (!isDatabaseUnavailableError(err)) {
        _dbOutageActive = false;
        throw err;
      }
      lastError = err;
      _dbOutageActive = true;
    }
  }
  throw lastError;
}

// ── The ONE weather-provider seam ─────────────────────────────────────
// User direction 2026-12-02: "we should have 1 source of truth, meaning that
// current selected provider should only be read from 1 single place, so the
// rest of the code is agnostic about the providers … but currently it doesn't
// seem to be the case".
//
// Two things were NOT uniform:
//   · callers that passed an explicit source ('live' in the designer's preview,
//     the place fetch and the forecast-place refresh) overrode the pick, so
//     choosing Mock left those surfaces on the real provider; and
//   · the mock SCENARIO never left the browser at all. `server/rpc/weather.js`
//     reads `locationInfo.mockScenario`, no call site wrote it, so every mock
//     read rehearsed the default `clear` no matter which scenario was picked.
// Resolving here — in `rpc()`, which every weather read goes through, cached or
// raw — is what makes the pick reach every surface without each of them
// knowing which provider answered.
const WEATHER_RPC_METHODS = { getCurrentWeather: true, getWeatherForecast: true };

function _selectedWeatherSource() {
  try {
    if (typeof window !== 'undefined' && typeof window.getWeatherSource === 'function') {
      return window.getWeatherSource() || 'live';
    }
  } catch (_) { /* fall through to the safe default */ }
  return 'live';
}

function _selectedMockScenario() {
  try {
    const DS = (typeof window !== 'undefined') ? window.WeatherDemoState : null;
    if (DS && typeof DS.getDemoScenario === 'function') {
      const key = DS.getDemoScenario();
      if (typeof key === 'string' && key) return key;
    }
  } catch (_) { /* the mock provider defaults to 'clear' */ }
  return 'clear';
}

/**
 * Resolve a weather call's source (and, for the developer mock, its scenario)
 * onto the args the server handler takes: `(locationInfo, mode, forceRefresh)`.
 *
 * An explicit source other than the 'auto' sentinel is honored verbatim — that
 * escape hatch is how a test or a probe asks for one named provider — and every
 * other shape follows the pick. The caller's array is never mutated.
 */
export function resolveWeatherRpcArgs(method, args) {
  const src = Array.isArray(args) ? args : [];
  if (!WEATHER_RPC_METHODS[method]) return src;
  const next = src.slice();
  const picked = _selectedWeatherSource();
  // extraArgs[0] is the locationInfo; extraArgs[1] is the mode.
  if (next.length >= 2) {
    if (next[1] === 'auto') next[1] = picked;
    else if (typeof next[1] === 'boolean') next.splice(1, 0, picked);
  } else {
    next.push(picked);
  }
  const mode = next[1];
  if (mode === 'mock') {
    // The synthetic provider needs the chosen scenario; the live providers
    // ignore it. Carried INSIDE locationInfo because that is the object the
    // handler already receives (a bare name/coordinate string is wrapped, so
    // the scenario still travels).
    const loc = next[0];
    const base = (loc && typeof loc === 'object' && !Array.isArray(loc))
      ? loc
      : (typeof loc === 'string' && loc.trim() ? { name: loc.trim() } : {});
    next[0] = Object.assign({}, base, { mockScenario: _selectedMockScenario() });
  }
  return next;
}

/**
 * Public entry point. Resolves with the RPC result, or rejects with the
 * original error when the failure is not a resumable database outage.
 */
export async function rpc(method, ...args) {
  if (typeof method !== 'string' || method.length === 0) {
    throw new Error('API.rpc: method name must be a non-empty string');
  }
  const resolvedArgs = resolveWeatherRpcArgs(method, args);
  const resumable = isResumableRead(method);
  if (_dbOutageActive && resumable) {
    // The outage is already known: wait for the one shared probe instead of
    // sending another read that can only answer 503.
    await _dbRecovery.waitForAvailable(DB_RESUME_BUDGET_MS);
    _dbOutageActive = false;
  }
  try {
    const result = await _rpcOnce(method, resolvedArgs);
    _dbOutageActive = false;
    return result;
  } catch (err) {
    if (!resumable || !isDatabaseUnavailableError(err)) throw err;
    _dbOutageActive = true;
    return _rpcResume(method, resolvedArgs, err);
  }
}

/** One transport attempt. The public wrapper above owns retry/resume policy. */
async function _rpcOnce(method, args) {

  // PR-R1.10: OFFLINE short-circuit before any network attempt. A declared read
  // still answers from the last-known value
  // (docs/offline-capability-audit-2026-09.md §2) so the app's own data renders
  // instead of every card failing at once.
  if (getMonitorStatus() === 'offline') {
    const cached = _offlineCacheRead(method, args);
    if (cached !== null) return cached;
    const err = new Error('You are offline. Check your connection and try again.');
    err.code = OFFLINE_CODES.OFFLINE;
    throw err;
  }

  // A seed is hundreds of rows and an idempotent upsert on the server: giving
  // it the default 60s was the CLIENT giving up before the write landed, so
  // the import looked failed while the items were already there (user report:
  // "after I added 1 item, the rest of the supposedly failed imported data
  // shows"). Other methods keep the 60s bound.
  const requestTimeout = method === 'seedCategoryServer' ? 180000 : 60000; // 60s default
  const controller = new AbortController();
  const timeoutId = setTimeout(function () {
    controller.abort();
  }, requestTimeout);

  const headers = { 'Content-Type': 'application/json' };
  Object.assign(headers, await csrfHeaders());

  let response;
  try {
    const nativeBase = nativeApiBaseUrl();
    const rpcUrl = nativeBase ? (nativeBase.replace(/\/+$/, '') + '/rpc') : '/api/rpc';
    response = await offlineAwareFetch(rpcUrl, {
      method: 'POST',
      headers,
      credentials: 'same-origin',
      body: JSON.stringify({ method, args }),
      signal: controller.signal
    });
    clearTimeout(timeoutId);
    // Deleted-user / expired-session detection fires on ANY 401 (even a
    // non-JSON error body, before parsing) — see _maybeSessionInvalidated.
    _maybeSessionInvalidated(response.status, 'AUTHENTICATION_REQUIRED');
  } catch (err) {
    clearTimeout(timeoutId);
    // Network failure (offline, DNS, blocked by browser, etc).
    // The polyfill routes this through `.withFailureHandler(err)`.
    if (err.code === OFFLINE_CODES.TIMEOUT || err.name === 'AbortError') {
      console.warn(`[API.rpc] request timed out after ${requestTimeout}ms for ${method}`);
      const timeoutErr = new Error(`API.rpc: ${method} timed out after ${requestTimeout}ms`);
      timeoutErr.code = OFFLINE_CODES.TIMEOUT;
      throw timeoutErr;
    }
    if (err.code === OFFLINE_CODES.OFFLINE) {
      const cachedOffline = _offlineCacheRead(method, args);
      if (cachedOffline !== null) return cachedOffline;
      throw err;
    }
    // The network died under the request (the monitor may not have flipped to
    // offline yet — a first failed call is often the proof). Same rule: only a
    // declared read may answer from the store, and only a CONNECTION failure
    // qualifies — an HTTP/server answer above never reaches this branch.
    if (isConnectionFailure(err)) {
      const cachedConn = _offlineCacheRead(method, args);
      if (cachedConn !== null) return cachedConn;
    }
    console.warn(`[API.rpc] network failure for ${method}:`, err);
    throw err;
  }

  let data;
  try {
    data = await response.json();
  } catch (err) {
    // A body that aborts MID-READ is not a malformed answer: a 200 had already
    // arrived, then the connection died under it (an idle keep-alive socket the
    // server closed, a page unload, or our own timeout). Reporting it as
    // "non-JSON response (status 200)" sends readers looking for a proxy that
    // rewrites bodies, so the transport failure takes a transport code: TIMEOUT
    // when our abort caused it, NETWORK when the socket went away.
    if (err && err.name === 'AbortError') {
      const abortedErr = new Error(`API.rpc: ${method} response was aborted before it finished reading`);
      abortedErr.code = controller.signal.aborted ? OFFLINE_CODES.TIMEOUT : OFFLINE_CODES.NETWORK;
      console.warn(`[API.rpc] response body aborted for ${method} (status ${response.status})`);
      throw abortedErr;
    }
    console.error(`[API.rpc] non-JSON response from ${method} (status ${response.status}):`, err);
    throw err;
  }

  if (!response.ok || data.error) {
    const errorMessage = data.error || `API.rpc: ${method} failed with HTTP ${response.status}`;
    const errObj = new Error(errorMessage);
    // Attach structured error metadata from /api/rpc so `.catch()`
    // handlers can branch on `err.code` (e.g. 'METHOD_NOT_ALLOWED',
    // 'VALIDATION_ERROR', 'RPC_EXECUTION_ERROR') without breaking
    // existing consumers that only read `err.message`.
    if (data.code) errObj.code = data.code;
    if (data.issues) errObj.issues = data.issues;
    // The RPC path's HTTP answer: keep the status and the server's explicit
    // "safe to retry" flag so the resume policy (js/rpc-db-resume.mjs) can tell
    // a database outage from an ordinary failure without guessing.
    if (typeof response.status === 'number') errObj.status = response.status;
    if (data.retryable === true) errObj.retryable = true;
    throw errObj;
  }
  _offlineCachePut(method, args, data.result);
  // The write is in: tell the other tabs, so their mirrors are refreshed
  // instead of being silently stale until they are next foregrounded.
  _announceMutationDomain(method);
  return data.result;
}

// ── The non-RPC GET helper ────────────────────────────────────────────
//
// `/api/rpc` reads above degrade through the RPC policy table. The app's OTHER
// reads — the boot endpoints in `js/api-endpoint-policy.mjs` — used a bare
// `fetch()`, so an offline boot fired requests that could not succeed: they
// degraded gracefully (identity from the snapshot, preferences from local
// storage) but every attempt still surfaced as a browser-level network error,
// and the checks with no consumer-side fallback simply failed. `apiGet` is the
// ONE reader for those endpoints, and the behaviour comes from the table, not
// from the call site (docs/offline-capability-audit-2026-09.md §4).

/**
 * The cache key for an endpoint read: the request target INCLUDING its query.
 * `?a=1` and `?a=2` are different answers from the same endpoint, so the policy
 * is keyed on the pathname (`endpointPolicyFor` strips the query) while the
 * STORE is keyed on the full target. `params` is always `{}` — the target
 * already carries the query — which keeps the key stable and readable.
 */
function _endpointCacheKey(target) {
  return String(target || '').trim();
}

/** The offline fallback error: an expected boot state, not a fault. */
function _offlineError(target, reason) {
  const err = new Error('You are offline. ' + target + ' cannot be read.');
  err.code = OFFLINE_CODES.OFFLINE;
  // The flag every call site branches on to keep its own log quiet: an offline
  // boot is normal, and a `console.error` per endpoint is what made the boot
  // look broken (it is also why one surface's fallback still logs a real fault).
  err.offline = true;
  err.endpoint = target;
  if (reason) err.reason = reason;
  return err;
}

/**
 * GET a declared non-RPC endpoint so it degrades SILENTLY offline.
 *
 * Resolves with the parsed JSON body on success — the same value a
 * `fetch(...).then(r => r.json())` chain produced — so a call site changes one
 * line, not its whole shape. The offline behaviour is the policy's
 * (`js/api-endpoint-policy.mjs`), and there are exactly three:
 *
 *   · `cache`  — the response is stored on success and the last-known copy is
 *                served after a connection failure, whether the monitor has
 *                already flipped or the failed call is itself the proof
 *                (announced on `PluginEventBus('cached-rpc','stale-data')`).
 *                With no copy it rejects with the tagged `OFFLINE` error.
 *   · `silent` — offline, NO request is attempted at all (that short-circuit is
 *                the whole point: it is what removes the browser console noise)
 *                and it rejects with the tagged `OFFLINE` error, so the caller's
 *                own local fallback answers. A caller that wants a log line for
 *                a REAL fault writes `if (!(err && err.offline)) console.error(...)`.
 *   · `live`   — a reachability probe; never short-circuited, its failure is
 *                the answer.
 *
 * Fail-closed in every other direction, exactly like the RPC path:
 *   · an UNDECLARED path, or one declared `live`, is forwarded and its failure
 *     propagates as-is;
 *   · an HTTP answer (4xx/5xx) always rejects — the network works, the request
 *     failed, and that is never an offline condition;
 *   · only a connection failure (or the monitor already reporting `offline`)
 *     reaches the store;
 *   · a private endpoint is stored/served only under an active per-user scope.
 *
 * GET-only by construction: there is no method argument, so this helper can
 * never be used to make a write look like it succeeded offline. Non-GET callers
 * keep a bare `fetch` and stay fail-closed.
 *
 * @param {string} path a `/api/...` target (query allowed; a full URL is accepted)
 * @param {{headers?:object, credentials?:string, signal?:AbortSignal}} [opts]
 * @returns {Promise<*>} the parsed JSON body
 */
export async function apiGet(path, opts) {
  const options = opts || {};
  const nativeBase = nativeApiBaseUrl();
  const isNativeApiPath = !!(nativeBase && typeof path === 'string' && path.indexOf(nativeBase) === 0 && path.indexOf('/api/') >= 0);
  if (typeof path !== 'string' || (path.indexOf('/api/') !== 0 && !isNativeApiPath)) {
    // The table is the allowlist: a non-/api target has no policy and could not
    // be gated, so it is refused rather than passed through ungated.
    throw new Error('API.apiGet: path must be an /api/ target');
  }

  const policy = endpointPolicyFor(path);
  const cacheable = isOfflineCacheable(path);
  const isPrivate = requiresUserScope(path);
  const ttl = ttlForEndpoint(path);
  // The offline gate is for DECLARED endpoints only: an undeclared path is
  // fail-closed (attempted, its failure propagated as-is — the app must keep
  // seeing a real error it has not been taught to answer), and a `live` probe
  // is deliberately never short-circuited because its failure is the answer.
  const gated = !!policy && policy.offline !== OFFLINE_BEHAVIOURS.LIVE;

  const serveOffline = function (reason) {
    if (cacheable) {
      const cached = _offlineStoreRead(policy, ttl, isPrivate,
        _endpointCacheKey(path), {}, 'endpoint', 'API.get');
      if (cached !== null) return cached;
    }
    throw _offlineError(path, reason || (cacheable ? 'no-cached-copy' : 'not-offline-safe'));
  };

  // Already offline → answer without attempting the request. This is the whole
  // contract: no request, so no browser-level network error per endpoint per
  // boot, and the caller's local fallback owns the result.
  if (gated && getMonitorStatus() === 'offline') return serveOffline('monitor-offline');

  const headers = Object.assign({ Accept: 'application/json' }, options.headers || {});
  const url = path.indexOf('://') >= 0 ? path : (API_BASE_URL.replace(/\/api\/?$/, '') + path);
  let response;
  try {
    response = await offlineAwareFetch(url, {
      method: 'GET',
      headers,
      // Same-origin by default: every endpoint in the table is session-scoped,
      // and a caller that genuinely needs another credential mode passes it.
      credentials: options.credentials || 'same-origin',
      cache: 'no-store',
      signal: options.signal
    });
  } catch (err) {
    // The monitor may not have flipped yet — a first failed call is often the
    // proof the network is gone. Same rule as the RPC path: only a CONNECTION
    // failure qualifies, and only a declared endpoint may answer from the store.
    if (gated && isConnectionFailure(err)) return serveOffline('connection-failure');
    throw err;
  }

  // Deleted-user / expired-session detection fires on ANY 401 — see
  // _maybeSessionInvalidated. An HTTP answer is never an offline condition, so
  // this rejects below rather than reaching the store.
  _maybeSessionInvalidated(response.status, 'AUTHENTICATION_REQUIRED');

  if (!response.ok) {
    let detail = null;
    try { detail = await response.json(); } catch (_) { detail = null; }
    const err = new Error((detail && (detail.error || detail.message))
      || ('API.apiGet: ' + path + ' failed with HTTP ' + response.status));
    err.status = response.status;
    if (detail && detail.code) err.code = detail.code;
    throw err;
  }

  let data;
  try {
    data = await response.json();
  } catch (err) {
    // A non-JSON body (an HTML error page from a proxy, a 502, a redirect to
    // the login page) is not a value this helper can hand a caller.
    const wrapped = new Error('API.apiGet: non-JSON response from ' + path);
    wrapped.status = response.status;
    wrapped.cause = err;
    throw wrapped;
  }

  if (cacheable) {
    _offlineStorePut(policy, ttl, isPrivate, _endpointCacheKey(path), {}, data);
  }
  return data;
}

/**
 * Favorite Places API
 */
export const FavoritePlacesAPI = {
  /**
   * Get all favorite places
   */
  async getAll(lat = null, lon = null) {
    const params = new URLSearchParams();
    if (lat !== null) params.append('lat', lat);
    if (lon !== null) params.append('lon', lon);

    const queryString = params.toString();
    const endpoint = `/favorite-places${queryString ? '?' + queryString : ''}`;

    return apiRequest(endpoint, 'GET');
  },

  /**
   * Add a new favorite place
   */
  async add(place) {
    return apiRequest('/favorite-places', 'POST', place);
  },

  /**
   * Update a favorite place by name
   */
  async update(name, updates) {
    return apiRequest(`/favorite-places/${encodeURIComponent(name)}`, 'PUT', updates);
  },

  /**
   * Delete a favorite place by name
   */
  async delete(name) {
    return apiRequest(`/favorite-places/${encodeURIComponent(name)}`, 'DELETE');
  },

  /**
   * Add multiple favorite places at once
   */
  async addMany(places) {
    return apiRequest('/favorite-places/batch', 'POST', { places });
  }
};

/**
 * Trip Logs API
 */
export const TripLogsAPI = {
  /**
   * Get all trip logs
   */
  async getAll() {
    return apiRequest('/trip-logs', 'GET');
  },

  /**
   * Save a new trip log
   */
  async save(logEntry) {
    return apiRequest('/trip-logs', 'POST', logEntry);
  },

  /**
   * Delete a trip log by ID
   */
  async delete(id) {
    return apiRequest(`/trip-logs/${id}`, 'DELETE');
  }
};

/**
 * Import API
 */
export const ImportAPI = {
  /**
   * Import CSV data
   */
  async importCSV(category, rows) {
    return apiRequest('/import/csv', 'POST', { category, rows });
  },

  /**
   * Load demo data
   */
  async loadDemo() {
    return apiRequest('/import/demo', 'POST');
  }
};

/**
 * Health check
 */
export async function checkHealth() {
  return apiRequest('/health', 'GET');
}

// Make available globally for browser use. The dual-mode pattern
// (named exports for ESM consumers + window.API for the existing 180+
// classic-script call sites) is the minimum-cost migration. ESM
// modules can freely assign to `window` — this is the standard
// pattern for "side-effect-only" ESM modules that exist to publish
// globals (lodash, jQuery, etc. all do this).
if (typeof window !== 'undefined') {
  window.API = {
    FavoritePlacesAPI,
    TripLogsAPI,
    ImportAPI,
    rpc,
    // The weather-source seam, published so the classic `cachedRpc` wrapper
    // resolves through the SAME rule instead of keeping a second copy of it.
    resolveWeatherRpcArgs,
    apiRequest,
    // The declared-endpoint GET (js/api-endpoint-policy.mjs). Same published
    // façade as apiRequest — the boot reads in ModalsController / Dashboard
    // Controller / ChromeMounts / component_stats are classic scripts and reach
    // it the same way they reach rpc().
    apiGet,
    checkHealth,
    getCsrfToken,
    API_BASE_URL
  };

  // PR-R0.4 — warm the session-bound CSRF token at boot so the td_csrf_token
  // cookie exists before the first telemetry beacon. sendBeacon cannot set
  // custom headers, so the cookie (compared against the session token) is
  // the only token path available to it in browsers that omit Origin on
  // same-origin beacons. Best-effort and cached: the first rpc()/apiRequest()
  // reuses this promise instead of issuing a second request.
  getCsrfToken().catch(function () { /* non-fatal — Origin still protects browsers */ });
}
