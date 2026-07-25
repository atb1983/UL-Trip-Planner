/**
 * js/app-cache.mjs — localStorage-backed TTL cache for API responses.
 * ====================================================================
 *
 * Thin cache layer that persists API responses in localStorage with a
 * configurable TTL. All call sites that hit rate-limited external APIs
 * (weather, reverse geocode, astro events, etc.) should go through
 * `cachedRpc()` (js/cached-rpc.mjs) which wraps this cache.
 *
 * Design:
 *   - Single localStorage key (`__app_cache`) stores a JSON object of
 *     `{ [cacheKey]: { data, ts, ttl } }`.
 *   - On read, expired entries are filtered out silently.
 *   - TTL is in seconds, default 3 hours (10800).
 *   - Every write re-serializes the whole cache, so keep per-entry
 *     payloads reasonably small (weather JSON ~2-5 KB is fine).
 *
 * Usage (via cached-rpc):
 *   cachedRpc('getCurrentWeather', { lat, lon, name }, { forceRefresh: true })
 *     .then(data => ...);
 *
 * Exposed as window.AppCache for classic-script consumers.
 * NO `import` statements — GAS include-pipeline gotcha.
 */

(function () {
  'use strict';

  // ── Cache telemetry bus ──
  // Logs structured cache events so developers can see HIT/MISS/STORE/FAIL
  // in the console. Inert when no consumer is listening.
  // window.__cacheLog(type, component, method, detail)
  //   type: 'HIT' | 'MISS' | 'STORE' | 'SKIP' | 'FAIL'
  //   component: 'AppCache' | 'cachedRpc'
  //   method: RPC method name
  //   detail: additional info string
  if (typeof window !== 'undefined' && typeof window.__cacheLog !== 'function') {
    window.__cacheLog = function (type, component, method, detail) {
      try {
        if (typeof window.__bootLog === 'function') {
          window.__bootLog('CACHE', type + ' ' + component + ' ' + method + ' ' + (detail || ''));
        }
      } catch (_) { /* best-effort */ }
    };
  }

  var STORAGE_KEY = '__app_cache';
  var DEFAULT_TTL = 10800; // 3 hours in seconds

  /**
   * Build a deterministic cache key from method name + params.
   * Params are JSON-sorted for key stability.
   */
  function _buildKey(method, params) {
    var paramStr = '';
    try {
      paramStr = JSON.stringify(params || {}, Object.keys(params || {}).sort());
    } catch (_) {
      paramStr = String(params || '');
    }
    return method + '::' + paramStr;
  }

  /** Read the full cache object from localStorage. */
  function _readStore() {
    try {
      var raw = window.localStorage.getItem(STORAGE_KEY);
      if (raw) {
        var parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') return parsed;
      }
    } catch (_) { /* quota exceeded or corrupt */ }
    return {};
  }

  /** Write the full cache object to localStorage. */
  function _writeStore(store) {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(store));
    } catch (_) {
      // Quota exceeded — clear the entire cache and retry once
      try {
        window.localStorage.removeItem(STORAGE_KEY);
        window.localStorage.setItem(STORAGE_KEY, JSON.stringify(store));
      } catch (_2) { /* give up */ }
    }
  }

  /** Clean expired entries from the store. */
  function _purgeExpired(store) {
    var now = Date.now();
    var keys = Object.keys(store);
    for (var i = 0; i < keys.length; i++) {
      var entry = store[keys[i]];
      if (entry && entry.ts && entry.ttl && (now - entry.ts) > (entry.ttl * 1000)) {
        delete store[keys[i]];
      }
    }
    return store;
  }

  /** Log cache telemetry when __cacheLog is available. */
  function _cacheLog(eventType, method, detail) {
    if (typeof window !== 'undefined' && typeof window.__cacheLog === 'function') {
      window.__cacheLog(eventType, 'AppCache', method, detail);
    }
  }

  var AppCache = {
    /**
     * Get a cached value.
     * @param {string} method — RPC method name (e.g. 'getCurrentWeather')
     * @param {object} [params] — RPC params object (used for cache key)
     * @returns {*|null} — cached data, or null if not found / expired
     */
    get: function (method, params) {
    var key = _buildKey(method, params);
    var store = _readStore();
    _purgeExpired(store); // keep the store lean on every read
    var entry = store[key];
    if (!entry) {
      _cacheLog('MISS', method, key);
      return null;
    }
    _cacheLog('HIT', method, key);
    return entry.data;
  },

  /**
   * Store a value in the cache.
   * @param {string} method — RPC method name
   * @param {object} [params] — RPC params object
   * @param {*} data — data to cache
   * @param {number} [ttlSeconds] — TTL in seconds (default 3h)
   */
  put: function (method, params, data, ttlSeconds) {
    var key = _buildKey(method, params);
    var store = _readStore();
    var ttl = (typeof ttlSeconds === 'number' && ttlSeconds > 0) ? ttlSeconds : DEFAULT_TTL;
    store[key] = {
      data: data,
      ts: Date.now(),
      ttl: ttl
    };
    _purgeExpired(store);
    _writeStore(store);
    _cacheLog('STORE', method, key + ' ttl=' + ttl + 's');
  },

    /**
     * Check if a cached value exists and is still fresh.
     * @param {string} method
     * @param {object} [params]
     * @returns {boolean}
     */
    has: function (method, params) {
      return this.get(method, params) !== null;
    },

    /**
     * Delete a specific cache entry.
     */
    delete: function (method, params) {
      var key = _buildKey(method, params);
      var store = _readStore();
      delete store[key];
      _writeStore(store);
    },

    /**
     * Clear all cached entries.
     */
    clear: function () {
      try {
        window.localStorage.removeItem(STORAGE_KEY);
      } catch (_) { /* best-effort */ }
    },

    /**
     * Get the timestamp (epoch ms) when a cached entry was stored.
     * Useful for showing "last refreshed Xm ago" in the UI.
     * @returns {number|null}
     */
    getTimestamp: function (method, params) {
      var key = _buildKey(method, params);
      var store = _readStore();
      var entry = store[key];
      if (!entry || !entry.ts) return null;
      // Check expiry
      if (entry.ttl && (Date.now() - entry.ts) > (entry.ttl * 1000)) {
        delete store[key];
        _writeStore(store);
        return null;
      }
      return entry.ts;
    }
  };

  if (typeof window !== 'undefined') {
    window.AppCache = AppCache;
  }
})();
