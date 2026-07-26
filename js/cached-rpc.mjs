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

  /** Log cache telemetry when __cacheLog is available. */
  function _cacheLog(eventType, method, detail) {
    if (typeof window !== 'undefined' && typeof window.__cacheLog === 'function') {
      window.__cacheLog(eventType, 'cachedRpc', method, detail);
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

    // Check cache first (unless force-refresh or never-cache method)
    if (!forceRefresh && !neverCache && typeof window.AppCache !== 'undefined') {
      var cached = window.AppCache.get(method, params);
      if (cached !== null) {
        _cacheLog('HIT', method, 'ttl=' + ttl + 's');
        return Promise.resolve(cached);
      }
    }

    _cacheLog(neverCache ? 'SKIP' : 'MISS', method, 'forceRefresh=' + forceRefresh);

    // No cache hit — call the real API with all extra args forwarded
    return new Promise(function (resolve, reject) {
      if (typeof window.API === 'undefined' || typeof window.API.rpc !== 'function') {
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
        resolve(data);
      }).catch(function (err) {
        _cacheLog('FAIL', method, err.message);
        reject(err);
      });
    });
  }

  if (typeof window !== 'undefined') {
    window.cachedRpc = cachedRpc;
  }
})();
