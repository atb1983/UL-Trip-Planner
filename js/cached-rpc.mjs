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
    var ttl = (typeof opts.ttl === 'number' && opts.ttl > 0) ? opts.ttl : DEFAULT_TTL;

    // The cache key is based on method + the first param (typically the
    // data-fetching params object, not 'live'/'detail' strings).
    var params = extraArgs.length > 0 ? extraArgs[0] : null;

    // Check cache first (unless force-refresh)
    if (!forceRefresh && typeof window.AppCache !== 'undefined') {
      var cached = window.AppCache.get(method, params);
      if (cached !== null) {
        return Promise.resolve(cached);
      }
    }

    // No cache hit — call the real API with all extra args forwarded
    return new Promise(function (resolve, reject) {
      if (typeof window.API === 'undefined' || typeof window.API.rpc !== 'function') {
        reject(new Error('cachedRpc: window.API.rpc is not available'));
        return;
      }

      // Forward to API.rpc(method, ...extraArgs)
      var rpcPromise = window.API.rpc.apply(window.API, [method].concat(extraArgs));

      rpcPromise.then(function (data) {
        // Store in cache
        if (typeof window.AppCache !== 'undefined') {
          window.AppCache.put(method, params, data, ttl);
        }
        resolve(data);
      }).catch(function (err) {
        reject(err);
      });
    });
  }

  if (typeof window !== 'undefined') {
    window.cachedRpc = cachedRpc;
  }
})();
