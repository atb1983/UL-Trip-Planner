/**
 * js/cached-rpc.mjs — Self-contained caching wrapper around window.API.rpc().
 * ============================================================================
 *
 * Usage:
 *   cachedRpc(method, params, opts)
 *     .then(data => { ... })
 *     .catch(err => { ... });
 *
 * Params matching:
 *   cachedRpc(method, params, opts) — 2nd arg = params (for cache key)
 *   cachedRpc(method, params, extraArg, opts) — 3rd arg forwarded as extra
 *   cachedRpc(method, params, extra1, extra2, opts) — all extra args forwarded
 *   cachedRpc(method, params, extra1, extra2, ...rest, opts) 
 *
 * To distinguish extra API args from the options object, we check: if the
 * last argument is a plain object with known keys (forceRefresh/ttl), it's
 * treated as opts. Otherwise it's an extra API arg.
 *
 * Examples:
 *   // Standard call — 3h cache
 *   cachedRpc('getCurrentWeather', { lat, lon, name })
 *
 *   // With extra API args (mode, cacheFlag)
 *   cachedRpc('getCurrentWeather', args, 'live', false)
 *
 *   // Force refresh with extra args
 *   cachedRpc('getCurrentWeather', args, 'live', false, { forceRefresh: true })
 *
 *   // Reverse geocode — 6h cache
 *   cachedRpc('reverseGeocode', { lat, lon }, { ttl: 21600 })
 *
 * Loaded ONLY as an ESM module (`<script type="module" src="/js/cached-rpc.mjs">`
 * in the shell — never through a `<?!= include(...) ?>` scriptlet), so it may
 * import: the cache POLICY table lives in js/rpc-cache-policy.mjs, one registry
 * shared with `API.rpc`'s offline cache-through.
 */

import { CACHE_POLICIES as METHOD_POLICIES, DEFAULT_TTL } from './rpc-cache-policy.mjs';
// The ONE owner of "is this failure a dead connection?" — shared with
// `API.rpc`'s own cache-through so the two transports cannot disagree about
// when last-known data may stand in for a failed call.
import { isConnectionFailure, OFFLINE_CODES } from './offline-aware-fetch.mjs';

(function () {
  'use strict';

  var OPTS_KEYS = ['forceRefresh', 'ttl'];
  var PENDING_TIMEOUT = 30000;

  // ── Post-resolve recent results cache ─────────────────────
  // After a successful RPC resolves, the result is stored for a short grace
  // period so concurrent callers (e.g. the designer + the forecast widget +
  // the AT bridge) that fire within that window get the same data without a
  // second RPC. The key is method + params (NOT the full extraArgs) so
  // different callers with different opts (ttl, forceRefresh) still share
  // one result. This bridges the gap between the in-flight _pending dedup
  // (which covers only concurrent calls) and AppCache (which persists but
  // has its own lookup delay and key-matching constraints).
  var _recent = {};
  var DEDUP_GRACE_MS = 5000; // 5 seconds

  function _recentKey(method, params) {
    if (!params || typeof params !== 'object') return null;
    try { return method + '::' + JSON.stringify(params, Object.keys(params).sort()); }
    catch (_) { return method + '::' + String(params); }
  }
  if (typeof window !== 'undefined' && window.__cacheLogEnabled === undefined) {
    window.__cacheLogEnabled = false;
  }

  // ── In-flight request deduplication ───────────────────────────
  // When multiple callers request the same (method + params) concurrently,
  // the first one makes the real API call; subsequent callers get the
  // same Promise. This prevents redundant network requests and reduces
  // the cascade of microtask-triggered re-renders.
  var _pending = {};

  // ── Unified cache policy registry (single source of truth) ──
  // PR-R1.7: cache policy is DECLARED per method — TTL (seconds, 0 =
  // never cache), privacy (private responses are NEVER stored in the
  // shared localStorage cache by default), owner, and the invalidation
  // event that makes a cached entry stale.
  //
  // Privacy rule: `private: true` methods return the LOGGED-IN USER's
  // data. Caching them in the shared `__app_cache` store would leak
  // user A's response to user B on a shared browser after a user switch,
  // so they are never stored by default. (Per-user scoped caching is a
  // future enhancement; `AppCache.invalidateMethod` + logout clearing
  // would back it.)
  // The policy table moved to js/rpc-cache-policy.mjs (ONE registry, imported
  // above) so `API.rpc` can consult the SAME declarations for its offline
  // cache-through — the two paths used to disagree about what may be cached.
  // NOTE: this wrapper keeps its own default for UNDECLARED methods (they are
  // cacheable at DEFAULT_TTL). `API.rpc` is deliberately the opposite: it
  // caches only what is declared, so a stray method name can never leak an
  // un-scoped user payload into the shared store.

  /**
   * May a failed call answer from the offline store?
   *
   * Only when the failure says the CONNECTION is gone. The fallback used to run
   * on EVERY rejection, so a 500, a 401 after the session expired or a
   * VALIDATION_ERROR all came back as last-known data: the surface re-rendered a
   * card that looked live, and an expired session never surfaced because no call
   * ever failed. A server that ANSWERS is not a server that is unreachable.
   *
   * `isConnectionFailure` (js/offline-aware-fetch.mjs) is the one owner of the
   * question. An OPAQUE failure — no HTTP status, no code — still falls back,
   * because that is exactly what an unlabelled transport death looks like (the
   * same shape a non-shell caller's bare `fetch` produces).
   */
  function _mayServeStale(err) {
    if (!err) return false;
    if (isConnectionFailure(err)) return true;
    if (err.status || err.statusCode) return false;   // an HTTP answer came back
    var code = String(err.code || '');
    if (code) return code === OFFLINE_CODES.NETWORK || code === OFFLINE_CODES.OFFLINE;
    return true;                                      // opaque: nothing says the server answered
  }

  /** Extract a short caller label from the call stack (skip cachedRpc internals). */
  function _callerLabel() {
    var caller = '';
    if (!window.__cacheLogEnabled) return caller;
    if (typeof new Error().stack !== 'string') return caller;
    var stack = new Error().stack;
    var lines = stack.split('\n');
    // Walk up the stack to find the first frame NOT from cached-rpc or app-cache
    for (var i = 3; i < lines.length && i < 10; i++) {
      var line = lines[i].trim();
      // Skip frames from this file or app-cache
      if (line.indexOf('cached-rpc') >= 0 || line.indexOf('app-cache') >= 0 ||
          line.indexOf('cachedRpc') >= 0 || line.indexOf('AppCache') >= 0 ||
          line.indexOf('_cacheLog') >= 0 || line.indexOf('__cacheLog') >= 0) {
        continue;
      }
      // Extract the basename of any .mjs file in the stack frame
      var mjsMatch = line.match(/([A-Za-z][A-Za-z0-9_-]*\.mjs):/);
      if (mjsMatch) { caller = mjsMatch[1]; break; }
      // Fallback: extract any non-trivial function name
      var fnMatch = line.match(/at\s+([^.\s]+)/);
      if (fnMatch && fnMatch[1] !== 'new' && fnMatch[1] !== '<anonymous>') {
        caller = fnMatch[1]; break;
      }
    }
    return caller;
  }

  /** Log cache telemetry when __cacheLog is available. Includes caller label. */
  function _cacheLog(eventType, method, detail) {
    if (typeof window !== 'undefined' && typeof window.__cacheLog === 'function') {
      var c = _callerLabel();
      window.__cacheLog(eventType, 'cachedRpc', method, detail + (c ? ' caller=' + c : ''));
    }
  }

  /**
   * Check if a value looks like an opts object (has known option keys).
   */
  function _isOpts(val) {
    if (!val || typeof val !== 'object' || Array.isArray(val)) return false;
    for (var i = 0; i < OPTS_KEYS.length; i++) {
      if (val.hasOwnProperty(OPTS_KEYS[i])) return true;
    }
    return false;
  }

  /**
   * Cached RPC call with localStorage-backed TTL cache.
   * Signature matches window.API.rpc(method, ...args) but with an optional
   * trailing opts object for cache configuration.
   */
  function cachedRpc(method) {
    // Gather arguments after method
    var extraArgs = [];
    var opts = {};
    for (var i = 1; i < arguments.length; i++) {
      var arg = arguments[i];
      if (_isOpts(arg)) {
        opts = arg;
      } else {
        extraArgs.push(arg);
      }
    }

    // ── Weather source resolution (the transport owns the rule) ─────────
    // The pick (and the developer mock's scenario) is resolved by
    // `API.resolveWeatherRpcArgs` — the single seam published by
    // js/api.service.mjs, which `API.rpc` itself applies to every call. It is
    // resolved HERE as well only so the mode/scenario are part of this
    // wrapper's cache and dedup keys; the args that finally reach the server
    // are the same ones the raw path sends. A caller that names a provider
    // explicitly still gets it; the 'auto' sentinel (or no mode at all) follows
    // the pick.
    if (typeof window !== 'undefined' && window.API &&
        typeof window.API.resolveWeatherRpcArgs === 'function') {
      extraArgs = window.API.resolveWeatherRpcArgs(method, extraArgs);
    }

    var forceRefresh = opts.forceRefresh === true;
    var policy = METHOD_POLICIES.hasOwnProperty(method) ? METHOD_POLICIES[method] : null;
    // Per-user scope (offline-app §4.2): a `scope: 'user'` method MAY cache
    // once AppCache.scopeToUser(email) has run (identity resolved). Without
    // the scope it stays private → never cached (R1.7 fail-closed).
    var scopedUser = !!(policy && policy.scope === 'user' && typeof window !== 'undefined' &&
      window.AppCache && typeof window.AppCache.isUserScoped === 'function' &&
      window.AppCache.isUserScoped());
    // Resolve TTL: explicit opts.ttl > method policy > global default.
    // Weather methods follow the user-configured refresh interval
    // (td_weather_cache_ttl / window.getWeatherCacheTtl) unless the caller
    // passed an explicit opts.ttl, so the Weather settings interval actually
    // controls forecast freshness in the client cache too.
    var weatherUserTtl = 0;
    if (typeof opts.ttl !== 'number' && (method === 'getCurrentWeather' || method === 'getWeatherForecast')) {
      try {
        if (typeof window !== 'undefined' && typeof window.getWeatherCacheTtl === 'function') {
          var _wut = window.getWeatherCacheTtl();
          if (typeof _wut === 'number' && _wut > 0) weatherUserTtl = _wut;
        }
      } catch (_) {}
    }
    // Unscoped private methods ignore opts.ttl and are never cached.
    var ttl = (typeof opts.ttl === 'number' && opts.ttl > 0 && !(policy && policy.private && !scopedUser))
      ? opts.ttl
      : (weatherUserTtl > 0
          ? weatherUserTtl
          : (policy && policy.ttl > 0
              ? policy.ttl
              : DEFAULT_TTL));
    // neverCache: policy says ttl 0, OR the response is user-private and no
    // per-user scope is active (must not live in the shared store — R1.7).
    var neverCache = (policy && (policy.ttl === 0 || (policy.private === true && !scopedUser)));

    // The cache key is based on method + the first param (typically the
    // data-fetching params object, not 'live'/'detail' strings).
    var params = extraArgs.length > 0 ? extraArgs[0] : null;

    // ── Force-refresh forwarding (declared methods only) ────────────
    // Bypassing the CLIENT cache is not enough: the weather RPC handlers
    // take a positional forceRefresh arg and the server-side WeatherService
    // keeps its own TTL cache. Flip that arg to true so the server bypasses
    // its cache too — otherwise the refresh button returns the server's
    // cached (stale) forecast and looks broken. Mutating extraArgs before
    // the dedup key also keeps forced and plain requests on separate
    // in-flight tracks (a force refresh must never dedup onto a normal
    // request's promise).
    if (forceRefresh && policy && policy.forwardForceRefresh) {
      if (extraArgs.length >= 3 && typeof extraArgs[2] === 'boolean') {
        extraArgs[2] = true;
      } else if (extraArgs.length < 3) {
        extraArgs.push(true);
      }
    }

    // ── Dedup key: method + all extra args (not just first param) ──
    // Includes all extraArgs so callers with different 'detail' vs 'live'
    // flags don't incorrectly share a promise.
    var dedupExtraStr = '';
    try { dedupExtraStr = JSON.stringify(extraArgs, function (k, v) { return (v && typeof v === 'object' && !Array.isArray(v)) ? JSON.stringify(v, Object.keys(v).sort()) : v; }); } catch (_) { dedupExtraStr = String(extraArgs); }
    var dedupKey = method + '::' + dedupExtraStr;

    // ── Dedup check FIRST (before cache check) ──────────────────
    // This catches both HIT and MISS dedup: when multiple widgets mount
    // simultaneously, they all share the same promise instead of each
    // creating a separate microtask cascade that causes flickering.
    if (_pending[dedupKey]) {
      _cacheLog('DEDUP', method, 'ttl=' + ttl + 's');
      return _pending[dedupKey];
    }

    // ── Recent results check (cross-caller dedup) ─────────────
    // After a successful RPC resolved, the result lives here for a short
    // grace window keyed by method + params only. A second caller that
    // fires within that window — even with different opts or a different
    // dedup key — gets the same data instantly. This is the seam that
    // prevents the designer, forecast widget, and AT bridge from each
    // firing their own RPC when a location changes.
    // SECURITY: private methods (neverCache) must NOT use the recent cache —
    // a user switch changes the scope key but the recent cache has no scope
    // awareness, so user B would see user A's data (R1.7 fail-closed).
    if (!forceRefresh && !neverCache) {
      var rk = _recentKey(method, params);
      if (rk && _recent[rk] && (Date.now() - _recent[rk].ts) < DEDUP_GRACE_MS) {
        _cacheLog('RECENT', method, 'age=' + (Date.now() - _recent[rk].ts) + 'ms');
        return Promise.resolve(_recent[rk].data);
      }
    }

    // Check cache (unless force-refresh or never-cache method)
    if (!forceRefresh && !neverCache && typeof window.AppCache !== 'undefined') {
      var cached = window.AppCache.get(method, params);
      if (cached !== null) {
        // Store a shared resolved promise so concurrent callers in the same
        // event-loop tick all get the same Promise object, avoiding cascading
        // microtask re-renders. Clean up after the microtask so subsequent
        // fresh requests re-check the cache.
        _pending[dedupKey] = Promise.resolve(cached);
        Promise.resolve().then(function () { delete _pending[dedupKey]; });
        _cacheLog('HIT', method, 'ttl=' + ttl + 's');
        return _pending[dedupKey];
      }
    }

    _cacheLog(neverCache ? 'SKIP' : 'MISS', method, 'forceRefresh=' + forceRefresh);

    // ── Store in-flight promise for dedup ───────────────────────
    var promise = new Promise(function (resolve, reject) {
      if (typeof window.API === 'undefined' || typeof window.API.rpc !== 'function') {
        delete _pending[dedupKey];
        reject(new Error('cachedRpc: window.API.rpc is not available'));
        return;
      }

      // Forward to API.rpc(method, ...extraArgs)
      var rpcPromise = window.API.rpc.apply(window.API, [method].concat(extraArgs));

      rpcPromise.then(function (data) {
        // Store in cache (only if this method is cacheable)
        if (!neverCache && typeof window.AppCache !== 'undefined') {
          window.AppCache.put(method, params, data, ttl);
        }
        // Notify PluginEventBus subscribers (e.g. widgets) that fresh data
        // has arrived for this RPC method's plugin. This lets mounted
        // widgets re-render without polling.
        if (typeof window.PluginEventBus !== 'undefined' &&
            typeof window.PluginEventBus.emitRpcData === 'function') {
          try { window.PluginEventBus.emitRpcData(method, data); } catch (_) {}
        }
        // Store in the recent results cache so concurrent callers within
        // the grace window get the same data without a second RPC.
        // SECURITY: user-private methods (scope: 'user') must NEVER enter
        // the recent cache — it has no scope awareness, so a user switch
        // would leak A's data to B (R1.7 fail-closed). Only public/shared
        // methods benefit from the grace window.
        var rk = _recentKey(method, params);
        if (rk && !neverCache && !(policy && policy.scope === 'user')) {
          _recent[rk] = { data: data, ts: Date.now() };
          (function (key) {
            setTimeout(function () { delete _recent[key]; }, DEDUP_GRACE_MS + 100);
          })(rk);
        }
        delete _pending[dedupKey];
        resolve(data);
      }).catch(function (err) {
        delete _pending[dedupKey];
        // Offline fallback (offline-app proposal §0.2): when the RPC fails
        // and a cached entry exists — even one whose TTL has passed — resolve
        // with the last-known value so the surface renders instead of failing
        // hard. Never applies to user-private methods (neverCache): those are
        // never stored and must never surface stale user data from a shared
        // cache (R1.7 fail-closed). The 'stale-data' event on PluginEventBus
        // lets surfaces render a "last synced X ago" hint (§3.3 indicator).
        // Gate: offline support disabled — skip stale fallback, reject hard.
        if (!neverCache && typeof window.isOfflineSupportAllowed === 'function' && !window.isOfflineSupportAllowed()) {
          _cacheLog('FAIL', method, err.message + ' (offline support disabled)');
          reject(err);
          return;
        }
        // Gate: a server that ANSWERED is not an offline read. Without this a
        // 500/401/422 was reported to the surface as last-known data.
        if (!neverCache && !_mayServeStale(err)) {
          _cacheLog('FAIL', method, err.message + ' (server answered: no stale read)');
          reject(err);
          return;
        }
        if (!neverCache && typeof window.AppCache !== 'undefined' &&
            typeof window.AppCache.peek === 'function') {
          var staleEntry = window.AppCache.peek(method, params);
          if (staleEntry !== null) {
            _cacheLog('STALE', method, 'offline fallback ttl=' + staleEntry.ttl + 's');
            if (typeof window.PluginEventBus !== 'undefined' &&
                typeof window.PluginEventBus.emit === 'function') {
              try {
                window.PluginEventBus.emit('cached-rpc', 'stale-data', {
                  method: method,
                  ts: staleEntry.ts,
                  ttl: staleEntry.ttl,
                  // The same flag `API.rpc`'s stale read publishes, so a
                  // listener cannot tell the two transports' payloads apart.
                  offline: true,
                  code: (err && err.code) || null
                });
              } catch (_) { /* best-effort */ }
            }
            resolve(staleEntry.data);
            return;
          }
        }
        _cacheLog('FAIL', method, err.message);
        reject(err);
      });
    });

    _pending[dedupKey] = promise;
    setTimeout(function () {
      if (_pending[dedupKey] === promise) {
        delete _pending[dedupKey];
      }
    }, PENDING_TIMEOUT);
    return promise;
  }

  // PR-R1.7 — expose the declared cache policy so tests, tooling, and the
  // roadmap acceptance criterion ("cache policy is declared per method")
  // can inspect TTL / privacy / owner / invalidation at runtime. Returns a
  // shallow copy so callers cannot mutate the live registry.
  cachedRpc.getCachePolicies = function () {
    var copy = {};
    for (var m in METHOD_POLICIES) {
      if (Object.prototype.hasOwnProperty.call(METHOD_POLICIES, m)) {
        copy[m] = { ...METHOD_POLICIES[m] };
      }
    }
    return copy;
  };

  if (typeof window !== 'undefined') {
    window.cachedRpc = cachedRpc;
  }
})();
