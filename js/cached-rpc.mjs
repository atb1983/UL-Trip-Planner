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
 * NO `import` statements — GAS include-pipeline gotcha.
 */

(function () {
  'use strict';

  var DEFAULT_TTL = 10800; // 3 hours (10800s)
  var OPTS_KEYS = ['forceRefresh', 'ttl'];

  // ── In-flight request deduplication ───────────────────────────
  // When multiple callers request the same (method + params) concurrently,
  // the first one makes the real API call; subsequent callers get the
  // same Promise. This prevents redundant network requests and reduces
  // the cascade of microtask-triggered re-renders.
  var _pending = {};

  // ── Unified cache TTL registry (single source of truth) ──
  // Override DEFAULT_TTL per-method. Keys are RPC method names.
  // Values are TTL in seconds. 0 = never cache.
  var METHOD_TTLS = {
    getCurrentWeather:   900,    // 15m — weather changes fast
    getAstroEventsData: 43200,  // 12h — celestial events are stable
    reverseGeocode:     21600,  // 6h — location names rarely change
    getGearLibraryFull:  3600,  // 1h — gear library is admin-controlled
    getFavoritePlaces:  21600,  // 6h — favorite places are user-managed
    getIpLocation:      21600,  // 6h — IP location rarely changes    getLunarForecastData: 43200,  // 12h — lunar data is stable
    getLastMissionState:     0, // never cache (always fresh)
    hasUserGearData:        0, // never cache
    getGearData:            0, // never cache (user-specific, heavy)
    searchUnsplash:       3600,  // 1h — Unsplash API is rate-limited (50 req/h free)
  };

  /** Extract a short caller label from the call stack (skip cachedRpc internals).
   *  Only call this on cache MISS/SKIP/FAIL — not on the hot HIT path — to
   *  avoid the overhead of Error().stack parsing on every cache hit. */
  function _callerLabel() {
    var caller = '';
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
      // Extract the basename of any .mjs file in the stack frame, e.g.:
      //   "at mountWeatherFull (file:///.../WeatherFullWidget.mjs:123)" → "WeatherFullWidget.mjs"
      //   "at Object.render (file:///.../widget-renderer.mjs:55)"      → "widget-renderer.mjs"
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

  /** Log cache telemetry when __cacheLog is available.
   *  Caller label is only resolved on non-HIT events (MISS/SKIP/FAIL) to
   *  avoid Error().stack overhead on the hot cache-hit path. */
  function _cacheLog(eventType, method, detail) {
    if (typeof window !== 'undefined' && typeof window.__cacheLog === 'function') {
      var c = (eventType !== 'HIT') ? _callerLabel() : '';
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

    var forceRefresh = opts.forceRefresh === true;
    // Resolve TTL: explicit opts.ttl > method-specific default > global default
    var ttl = (typeof opts.ttl === 'number' && opts.ttl > 0)
      ? opts.ttl
      : (METHOD_TTLS.hasOwnProperty(method) && METHOD_TTLS[method] > 0
          ? METHOD_TTLS[method]
          : DEFAULT_TTL);
    var neverCache = METHOD_TTLS.hasOwnProperty(method) && METHOD_TTLS[method] === 0;

    // The cache key is based on method + the first param (typically the
    // data-fetching params object, not 'live'/'detail' strings).
    var params = extraArgs.length > 0 ? extraArgs[0] : null;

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
        delete _pending[dedupKey];
        resolve(data);
      }).catch(function (err) {
        delete _pending[dedupKey];
        _cacheLog('FAIL', method, err.message);
        reject(err);
      });
    });

    _pending[dedupKey] = promise;
    return promise;
  }

  if (typeof window !== 'undefined') {
    window.cachedRpc = cachedRpc;
  }
})();
