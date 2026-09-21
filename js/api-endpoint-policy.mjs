/**
 * js/api-endpoint-policy.mjs — THE offline policy registry for the app's
 * non-RPC `/api/*` endpoints.
 * =============================================================================
 *
 * The companion of `js/rpc-cache-policy.mjs`, for the reads that do NOT travel
 * over `/api/rpc`. Same contract, same fail-closed shape, different transport.
 *
 * Why this module exists (offline gap 2, 2026-09):
 *   The RPC half of the offline story is closed — a declared RPC read is stored
 *   on success and served when the connection is gone
 *   (`docs/offline-capability-audit-2026-09.md` §2/§3). The BOOT reads are not:
 *   `/api/auth/check`, `/api/auth/csrf`, `/api/auth/preferences`,
 *   `/api/auth/api-key-status`, `/api/health` and `/api/user/profile-stats` were
 *   read with a bare `fetch()` and no offline path, so an offline boot fired
 *   requests that could not succeed. They degraded gracefully — identity from
 *   the snapshot, preferences from local storage — but every attempt still
 *   surfaced as a browser-level network error in the console, and the checks
 *   that had no consumer-side fallback simply failed.
 *
 * THE RULE — a path belongs in `ENDPOINT_POLICIES` only if ALL of these hold:
 *   1. the GET is READ-ONLY (a path that also accepts a write declares that
 *      write and keeps it fail-closed — see `writes` below; the helper only
 *      ever issues a GET, so a write can never ride an offline copy);
 *   2. the response is safe to keep on the device: it is the user's own data or
 *      public non-secret status, NEVER a credential or session material. A
 *      masked API-key STATUS map is fine (`server/api-keys-dto.js`); a raw key
 *      map is not;
 *   3. user-owned responses are `private: true` + `scope: 'user'`, so the entry
 *      lands under the per-user scope hash (`AppCache.scopeToUser`) and a user
 *      switch or sign-out can never hand one account's data to the next. A
 *      private endpoint is not cached until identity has scoped the store,
 *      which is also how it fails closed before login.
 *
 * `offline` is what the shared GET helper (`apiGet` in `js/api.service.mjs`)
 * does when the connection is gone. It is deliberately NOT one behaviour,
 * because "what is the right answer offline?" differs per endpoint:
 *
 *   · `cache`  — store the response on success and serve the last-known copy
 *                after a connection failure, announcing it on
 *                `PluginEventBus('cached-rpc','stale-data')` with the entry's
 *                real age. The app's own settings/status, where a stale value
 *                is still the right value.
 *   · `silent` — do NOT attempt the request at all. Reject with an `OFFLINE`
 *                error tagged `.offline = true`, so the caller's OWN local
 *                fallback answers (the identity snapshot, the connection
 *                monitor's state, a declared RPC read) and the console stays
 *                clean. Anything with a local owner belongs here: a cached
 *                `{db:true}` health body would paint the badge green while
 *                offline, and a cached identity body would be a SECOND
 *                identity cache beside the snapshot.
 *   · `live`   — the probe exists to test reachability, so it is never
 *                short-circuited and its failure is the point.
 *
 * `ttl` is the ONLINE freshness window; the offline fallback ignores it on
 * purpose (`AppCache.peek`) — offline, the last-known value beats a blank
 * surface. `owner` names the surface that reads it, `offlineFallback` states
 * what answers when it cannot, and `invalidation` names the mutation that
 * should purge the entry (the store is TTL-driven, so that field is the honest
 * declaration of what stale data would be wrong).
 *
 * `js/api-endpoint-policy.tests.js` walks every `fetch('/api/...')` call site in
 * the repo and fails when a path is neither declared here nor listed in
 * `NOT_OFFLINE_SAFE` with a reason — the review gate that keeps "absent = not
 * answerable offline" from silently starving a new surface.
 *
 * No `window` at module level — import-safe in Node tests and dialogs.
 *
 * Full audit and the measured before/after:
 * `docs/offline-capability-audit-2026-09.md`.
 */

/** The three offline behaviours. See the header for what each one means. */
export const OFFLINE_BEHAVIOURS = Object.freeze({
  CACHE: 'cache',
  SILENT: 'silent',
  LIVE: 'live'
});

/**
 * pathname → {
 *   kind: 'read',
 *   offline: 'cache' | 'silent' | 'live',
 *   ttl: seconds (0 = never stored),
 *   private?: true, scope?: 'user',
 *   owner: who reads it,
 *   offlineFallback: what answers offline,
 *   invalidation: the mutation that should purge it,
 *   writes?: note when the same path also accepts a write
 * }
 */
export const ENDPOINT_POLICIES = {
  // ── BOOT READS ────────────────────────────────────────────────────────
  // Identity. `silent`, NOT cached: the offline identity snapshot
  // (`td_identity_snapshot`, hydrated in `src/controllers/ModalsController.html`)
  // is the app's one offline identity store — an HTTP copy of this response
  // would be a second identity cache beside it, refreshed by a different code
  // path, which is exactly the drift the snapshot exists to avoid. Offline the
  // helper makes no request at all and the snapshot branch answers.
  '/api/auth/check': {
    kind: 'read',
    offline: 'silent',
    ttl: 0,
    private: true,
    scope: 'user',
    owner: 'shell boot identity (ModalsController.globalUpdateUserInfo)',
    offlineFallback: 'the offline identity snapshot; the connection monitor owns the paint',
    invalidation: 'sign-in / sign-out',
    diagnostics: 'the developer-tools modal keeps a bare fetch of this path on purpose — it prints the RAW response, where an offline sentinel would be indistinguishable from a bug'
  },
  // The session-bound synchronizer token. Offline there is no server to accept
  // the mutation the token would protect, so the honest answer is "no token":
  // browser requests stay protected by the server's same-origin Origin/Referer
  // validation (AGENTS §3.3), and `csrfHeaders()` already degrades to `{}`.
  '/api/auth/csrf': {
    kind: 'read',
    offline: 'silent',
    ttl: 0,
    private: false,
    owner: 'RPC transport (js/api.service.mjs getCsrfToken + the GlobalCore polyfill)',
    offlineFallback: 'no token — same-origin Origin/Referer still guards browser requests',
    invalidation: 'session change'
  },
  // The user's own settings (plugin flags, units, theme, widget layout). Every
  // one of them is ALSO mirrored to localStorage, so a cached copy is a
  // reconciliation source, never the only copy — and it is per-user, so it can
  // only be served under an active scope.
  '/api/auth/preferences': {
    kind: 'read',
    offline: 'cache',
    ttl: 21600,
    private: true,
    scope: 'user',
    owner: 'PluginsManager.globalSyncUserPreferences + the onboarding boot read',
    offlineFallback: 'localStorage — every preference it restores is mirrored locally',
    invalidation: 'preference-change',
    writes: 'the same path accepts POST/PUT saves; they keep a bare fetch and stay fail-closed'
  },
  // Masked status only (`{status:{name:{configured,masked,demo}}}`), never a
  // credential — see the status-only contract on the server route
  // (server/auth/auth.routes.mjs + server/api-keys-dto.js). Safe to keep, and
  // reading it offline is what stops every saved provider key from reading as
  // "Missing" during an offline boot.
  '/api/auth/api-key-status': {
    kind: 'read',
    offline: 'cache',
    ttl: 21600,
    private: true,
    scope: 'user',
    owner: 'developer env-key cache, PreferencesPanel, PluginsPresenter, dashboard weather gate',
    offlineFallback: 'the masked status map only — the localStorage plugin/key mirrors stay the floor',
    invalidation: 'api-key-mutation'
  },
  // Server + database reachability. `silent`, NOT cached: the response is
  // `{db:true|false}`, and serving a stored `{db:true}` offline would paint the
  // connection badge GREEN while the app is offline — the badge's job is to say
  // what is true NOW, and the monitor already owns the offline state. Offline
  // the helper attempts nothing, so the footer's 15s poll stops hammering a
  // dead network and stops logging one failure per poll.
  '/api/health': {
    kind: 'read',
    offline: 'silent',
    ttl: 0,
    private: false,
    owner: 'footer network popover (ChromeMounts) + the dashboard connection badge',
    offlineFallback: 'the connection monitor state, which is what paints the badge',
    invalidation: 'none'
  },
  // The profile stat tiles. `silent`: this path has NO server route (it 404s and
  // the component falls back to `API.rpc('getUserProfileStats')`, which is a
  // declared cacheable RPC read — so the DATA still renders offline, through the
  // path that actually holds it, instead of a second copy here.
  '/api/user/profile-stats': {
    kind: 'read',
    offline: 'silent',
    ttl: 0,
    private: true,
    scope: 'user',
    owner: 'ComponentStats.fetchAndRender',
    offlineFallback: 'API.rpc getUserProfileStats (declared in js/rpc-cache-policy.mjs)',
    invalidation: 'trip-mutation'
  },
  // ── PROBES — deliberately not short-circuited ─────────────────────────
  // The offline gate's own reachability probe (OfflineGate / OfflineBlockedModal
  // use it to detect a monitor that is reporting offline when the network is
  // actually up). Gating it would make the gate unable to prove anything.
  '/api/health/live': {
    kind: 'read',
    offline: 'live',
    ttl: 0,
    private: false,
    owner: 'OfflineGate + OfflineBlockedModal reachability probe',
    offlineFallback: 'none — the failure IS the answer',
    invalidation: 'none'
  }
};

/**
 * `/api/*` paths that are deliberately NOT answerable offline, each with the
 * reason. Every `fetch('<path>')` call site in the repo must be declared here
 * or in `ENDPOINT_POLICIES` above — the cross-check test fails on a new path, so
 * this is the review gate rather than a place to park inconvenient endpoints.
 *
 * The default for everything NOT listed is fail-closed: the request is made, and
 * its failure propagates exactly as it did before this table existed. Declaring
 * a path here is a statement that the failure is correct, not a claim that it is
 * handled.
 */
export const NOT_OFFLINE_SAFE = {
  // ── writes: an offline answer would fake a success ────────────────────
  '/api/auth/logout': 'a write — an offline "signed out" would leave a live session behind',
  '/api/auth/change-password': 'a credential write — must never appear to succeed offline',
  '/api/auth/delete-account': 'an irreversible write — fail-closed is the only honest outcome',
  '/api/auth/forgot-password': 'a pre-auth credential flow that mails the user — no offline answer exists',
  '/api/auth/reset-password': 'a credential write — must never appear to succeed offline',
  '/api/auth/reset': 'a destructive reset — must never appear to succeed offline',
  '/api/auth/resend-verification': 'a pre-auth mail flow — no offline answer exists',
  '/api/auth/api-keys': 'a credential save (POST); the GET alias it mirrors is /api/auth/api-key-status, which is the status-only read declared above',
  '/api/trips': 'a save — the trip designer already queues trip.save through OfflineOutbox; a direct POST is fail-closed',
  '/api/feedback': 'a user submission — the user must know it did not send',
  '/api/export': 'a server-side export job; an offline copy would be a partial file presented as the export',
  // ── the safety beacon (a liveness contract) ──────────────────────────
  '/api/location-shares': 'a beacon is a liveness contract: create/revoke/update are writes (a queued one would hand the crew a map that looks current but is not), and reading one must show where the person is NOW — a stored position presented as live is worse than a visible failure',
  // ── dynamic provider calls: the answer needs the network ──────────────
  '/api/providers/image-search': 'a live provider query keyed by the typed string; a stored answer would show results for a different query',
  '/api/providers/wikipedia/summary': 'live provider prose; WikiService keeps its own on-device cache and answers from it when present'
};

/** True when the value is a non-empty string. */
function _isStr(v) {
  return typeof v === 'string' && v.length > 0;
}

/**
 * The pathname of a request target: an absolute URL, a full path with a query,
 * or a bare pathname all answer the same key. A query string is NOT part of the
 * policy key (a policy declares the ENDPOINT, and `/api/x?a=1` is the same
 * endpoint as `/api/x`), but it IS part of the cache key — see `apiGet`.
 */
export function endpointPathname(target) {
  if (!_isStr(target)) return '';
  let p = String(target).trim();
  const q = p.indexOf('?');
  if (q >= 0) p = p.slice(0, q);
  const h = p.indexOf('#');
  if (h >= 0) p = p.slice(0, h);
  if (p.indexOf('://') >= 0) {
    try {
      return new URL(p).pathname;
    } catch (_) {
      const afterScheme = p.replace(/^[a-z]+:\/\/[^/]*/i, '');
      return afterScheme.startsWith('/') ? afterScheme : '/' + afterScheme;
    }
  }
  return p;
}

/**
 * The policy for a request target, or null when it is not declared
 * (fail-closed). Accepts a pathname, a path with a query, or an absolute URL.
 */
export function endpointPolicyFor(target) {
  const pathname = endpointPathname(target);
  if (!pathname) return null;
  return Object.prototype.hasOwnProperty.call(ENDPOINT_POLICIES, pathname)
    ? ENDPOINT_POLICIES[pathname]
    : null;
}

/**
 * True when a request target is declared at all — as a policy OR as an explicit
 * not-offline-safe exclusion. This is the shape the call-site gate checks.
 */
export function isDeclaredTarget(target) {
  const pathname = endpointPathname(target);
  if (!pathname) return false;
  return Object.prototype.hasOwnProperty.call(ENDPOINT_POLICIES, pathname)
    || Object.prototype.hasOwnProperty.call(NOT_OFFLINE_SAFE, pathname);
}

/**
 * True when the policy declares an offline copy may be stored/served at all
 * (an `offline: 'silent'|'live'` declaration or a `ttl: 0` is an explicit
 * "never"). Scope/identity gating is NOT applied here — that is runtime state
 * (`AppCache.isUserScoped()`), applied by the consumer so a private endpoint
 * fails closed before identity resolves.
 */
export function isOfflineCacheable(target) {
  const p = endpointPolicyFor(target);
  return !!p && p.offline === OFFLINE_BEHAVIOURS.CACHE && p.ttl > 0;
}

/** True when the entry may only live under a per-user scope. */
export function requiresUserScope(target) {
  const p = endpointPolicyFor(target);
  return !!p && p.private === true;
}

/** The declared TTL (seconds) for a target, else null. */
export function ttlForEndpoint(target) {
  const p = endpointPolicyFor(target);
  return p && p.ttl > 0 ? p.ttl : null;
}

/** A shallow copy for tooling/tests — callers cannot mutate the live table. */
export function getEndpointPolicies() {
  const copy = {};
  for (const k of Object.keys(ENDPOINT_POLICIES)) copy[k] = Object.assign({}, ENDPOINT_POLICIES[k]);
  return copy;
}

/** A shallow copy of the exclusion table, for tooling/tests. */
export function getNotOfflineSafe() {
  const copy = {};
  for (const k of Object.keys(NOT_OFFLINE_SAFE)) copy[k] = NOT_OFFLINE_SAFE[k];
  return copy;
}

// Deliberately NO window bridge: the consumer is `js/api.service.mjs`, an ESM
// module that imports this table (AGENTS §4.1/§4.6). Tooling and probes can
// `import()` this file directly from the page context.
