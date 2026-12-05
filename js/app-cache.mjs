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
  var _writeTimer = null;
  var _pendingWriteStore = null;
  var WRITE_DEBOUNCE_MS = 50;

  // ── Per-user scoping (offline-app proposal §4.2) ──────────────────────
  // Private (user-owned) entries become cacheable under a per-user scope so
  // trips/gear/favourites can render offline. The scope is a stable hash of
  // the account email — NOT the raw email (no PII in keys), and not a
  // security boundary (the data is already on-device; the per-user prefix
  // just makes user switches leak-free). `scopeToUser()` is called when
  // identity resolves; `clearScope()` on sign-out resets to fail-closed
  // (private methods never cache when unscoped).
  var _userScope = '';

  function _emailHash(email) {
    var s = String(email || '').trim().toLowerCase();
    var h = 2166136261;
    for (var i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return 'u' + (h >>> 0).toString(16);
  }

  // ── Bounded cache size (PR-R1.7) ──────────────────────────────
  // localStorage is a shared per-origin resource; an unbounded cache
  // grows forever and crowds out other app data. When a put() would
  // exceed MAX_ENTRIES, the oldest entries (by ts) are evicted first
  // (rough LRU). Private/user-owned responses never reach this store —
  // that classification lives in cached-rpc.mjs.
  var MAX_ENTRIES = 200;

  // ── Per-method cache key versions ──────────────────────────────
  // Bump the version when a method's response payload format changes
  // (e.g. V2: astro events no longer merge fabricated mock calendar
  // entries). This invalidates stale client-side entries immediately
  // instead of serving them until their TTL expires.
  var METHOD_KEY_VERSIONS = {
    // v3 — server now merges real astronomy-engine events (eclipses, moon
    // phases, conjunctions, meteor showers) into getAstroEventsData; bump
    // so stale v2 client-cached NEO-only payloads are never served.
    // v4 — the response now carries `enrichedSky` (the computed sky payload).
    // Bumped from 3 so a client-cached v3 response without it is not served for
    // the full 12h TTL, which would leave every sky surface empty.
    getAstroEventsData: 4
  };

  /**
   * Build a deterministic cache key from method name + params.
   * Params are JSON-sorted for key stability. When a user scope is active,
   * the scope hash is embedded so user A's entries can never collide with
   * user B's (per-user isolation, offline-app §4.2).
   */
  function _buildKey(method, params) {
    var paramStr = '';
    try {
      paramStr = JSON.stringify(params || {}, Object.keys(params || {}).sort());
    } catch (_) {
      paramStr = String(params || '');
    }
    var ver = METHOD_KEY_VERSIONS.hasOwnProperty(method) ? '::v' + METHOD_KEY_VERSIONS[method] : '';
    var scope = _userScope ? _userScope + '::' : '';
    return method + ver + '::' + scope + paramStr;
  }

  // ── Parsed-store memo ────────────────────────────────────────────────
  //
  // The store is ONE JSON document (`{ [key]: { data, ts, ttl } }`) and every
  // read used to re-parse ALL of it: `get`, `peek`, `has`, `getTimestamp`,
  // `delete`, `invalidateMethod`, `stats` and a `put`'s read-modify-write each
  // paid a full `JSON.parse` of a document that is hundreds of KB on a device
  // (200-entry cap, 2–5 KB weather payloads). The offline readiness card peeks
  // twice per paint and every RPC consults this store, so offline — where the
  // app repaints most — the main thread was parsing megabytes per second to
  // answer questions about one entry. Measured on a 616 KB store: ~0.9 ms PER
  // READ before this memo, both for a hit and for a miss.
  //
  // The memo is keyed on the RAW STRING, not on a timestamp: another tab (or a
  // test) may rewrite the key at any time, and comparing the string is what
  // keeps cross-tab freshness exact while still skipping the parse. Writes
  // update it in place, so a put's read-modify-write parses nothing.
  var _memoRaw = null;
  var _memoStore = null;
  var _memoValid = false;

  /** Read the full cache object from localStorage (memoised by raw string). */
  function _readStore() {
    // Flush any pending debounced write first so reads see the latest state.
    if (_writeTimer) {
      clearTimeout(_writeTimer);
      _writeTimer = null;
      if (_pendingWriteStore) {
        _writeStore(_pendingWriteStore);
        _pendingWriteStore = null;
      }
    }
    var raw = null;
    try { raw = window.localStorage.getItem(STORAGE_KEY); } catch (_) { raw = null; }
    if (_memoValid && raw === _memoRaw) return _memoStore;
    var parsed = null;
    if (raw) {
      try { parsed = JSON.parse(raw); } catch (_) { parsed = null; }
    }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) parsed = {};
    _memoRaw = raw;
    _memoStore = parsed;
    _memoValid = true;
    return parsed;
  }

  /** Write the full cache object to localStorage (and keep the memo in step). */
  function _writeStore(store) {
    var raw;
    try { raw = JSON.stringify(store); } catch (_) { _memoValid = false; return; }
    try {
      window.localStorage.setItem(STORAGE_KEY, raw);
      _memoRaw = raw;
      _memoStore = store;
      _memoValid = true;
    } catch (_) {
      // Quota exceeded — clear the entire cache and retry once
      try {
        window.localStorage.removeItem(STORAGE_KEY);
        window.localStorage.setItem(STORAGE_KEY, raw);
        _memoRaw = raw;
        _memoStore = store;
        _memoValid = true;
      } catch (_2) {
        // Storage refused both times: the memo must not claim bytes that are
        // not on disk, or a later read would answer from a phantom document.
        _memoValid = false;
      }
    }
  }

  /**
   * What a caller gets back: a COPY of the stored value.
   *
   * The memo keeps the parsed store in memory, so handing out its object would
   * let a caller's stamp (`_fetchedAt`) or any stray mutation live INSIDE the
   * cache — and, through the next `put()`, be written to disk. Callers already
   * received a fresh object per read (every read re-parsed), and `put()`
   * already refuses to persist those stamps; this keeps both properties for the
   * price of a shallow copy instead of a 600 KB parse.
   */
  function _copyForCaller(value) {
    if (Array.isArray(value)) return value.slice();
    if (value && typeof value === 'object') {
      var out = {};
      var keys = Object.keys(value);
      for (var i = 0; i < keys.length; i++) out[keys[i]] = value[keys[i]];
      return out;
    }
    return value;
  }

  /** Debounced write: batches rapid mutations into a single localStorage write. */
  function _scheduleWrite(store) {
    _pendingWriteStore = store;
    if (_writeTimer) return;
    // Write immediately on the first call so callers/tests see consistent
    // state after put(); subsequent rapid calls are debounced into one write.
    _writeStore(_pendingWriteStore);
    _pendingWriteStore = null;
    _writeTimer = setTimeout(function () {
      _writeTimer = null;
      if (_pendingWriteStore) {
        _writeStore(_pendingWriteStore);
        _pendingWriteStore = null;
      }
    }, WRITE_DEBOUNCE_MS);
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

  /**
   * Enforce MAX_ENTRIES by evicting the oldest entries (by ts) once the
   * store exceeds the cap. Rough LRU: we never touch timestamps on read,
   * so this is insertion-order LRU rather than access-order LRU — good
   * enough for rate-limit cache eviction and deterministic to test.
   */
  function _evictOldest(store) {
    var keys = Object.keys(store);
    while (keys.length > MAX_ENTRIES) {
      var oldestKey = null;
      var oldestTs = Infinity;
      for (var i = 0; i < keys.length; i++) {
        var entry = store[keys[i]];
        var ts = (entry && entry.ts) ? entry.ts : 0;
        if (ts < oldestTs) {
          oldestTs = ts;
          oldestKey = keys[i];
        }
      }
      if (oldestKey === null) break;
      delete store[oldestKey];
      keys = Object.keys(store);
    }
    return store;
  }

  /** Extract a short caller label from the call stack (skip app-cache + cachedRpc internals). */
  function _callerLabel() {
    var caller = '';
    if (typeof new Error().stack !== 'string') return caller;
    var stack = new Error().stack;
    var lines = stack.split('\n');
    for (var i = 3; i < lines.length && i < 10; i++) {
      var line = lines[i].trim();
      if (line.indexOf('app-cache') >= 0 || line.indexOf('AppCache') >= 0 ||
          line.indexOf('cached-rpc') >= 0 || line.indexOf('cachedRpc') >= 0 ||
          line.indexOf('_cacheLog') >= 0 || line.indexOf('__cacheLog') >= 0 ||
          // …and the transport itself: every raw `API.rpc` result is stored
          // from api.service.mjs, so stopping the walk there labelled ALL of
          // them `caller=service.mjs` — a burst of 100 reads from one looping
          // surface was unattributable in the console.
          line.indexOf('api.service') >= 0) {
        continue;
      }
      var mjsMatch = line.match(/([A-Za-z][A-Za-z0-9_-]*\.mjs):/);
      if (mjsMatch) { caller = mjsMatch[1]; break; }
      var fnMatch = line.match(/at\s+([^.\s]+)/);
      if (fnMatch && fnMatch[1] !== 'new' && fnMatch[1] !== '<anonymous>') {
        caller = fnMatch[1]; break;
      }
    }
    return caller;
  }

  /**
   * Log cache telemetry when __cacheLog is available. Includes a caller label
   * ONLY while the debug switch is on.
   *
   * The label costs a `new Error().stack` capture plus a stack walk, and this
   * runs on every hit, miss, store and delete — i.e. on every RPC read, in the
   * hottest path the app has. The switch exists precisely so that cost is not
   * paid by users (`_probeLog` already gated it); this is the same rule applied
   * to the lines that are logged by default.
   */
  function _cacheLog(eventType, method, detail) {
    if (typeof window === 'undefined' || typeof window.__cacheLog !== 'function') return;
    var c = _cacheDebugEnabled() ? _callerLabel() : '';
    window.__cacheLog(eventType, 'AppCache', method, detail + (c ? ' caller=' + c : ''));
  }

  /**
   * Is the detailed cache log switched on?
   *
   * `cachedRpc` already gates its own attribution on `window.__cacheLogEnabled`
   * (off unless a developer turns it on); AppCache honours the same switch.
   */
  function _cacheDebugEnabled() {
    return typeof window !== 'undefined' && window.__cacheLogEnabled === true;
  }

  /**
   * Telemetry for a PROBE read (`peek`), only while the debug switch is on.
   *
   * `peek` is not cache traffic: the offline readiness card peeks every trip
   * location twice on every paint, and the dashboard paints on each weather /
   * trip / reconnect update. Logging probes by default buried the real
   * HIT/MISS/STORE lines under hundreds of identical
   * `[CACHE] MISS … (peek) caller=offline-readiness.mjs` lines and paid for a
   * stack walk per probe (user report 2026-11-13: console spamming).
   */
  function _probeLog(eventType, method, detail) {
    if (!_cacheDebugEnabled()) return;
    _cacheLog(eventType, method, detail);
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
    var entry = store[key];
    // EXPIRY IS DECIDED HERE, NOT BY PURGING THE STORE. The parsed store in
    // memory is the DISK IMAGE (`_readStore` re-parses only when the raw string
    // changes), so a purge on a read would edit the very document `peek()` is
    // contracted to still see: peek answers the last-known value for the
    // offline fallback, and the entry survives on disk until the next write
    // anyway (`put` purges and writes back).
    if (entry && entry.ts && entry.ttl && (Date.now() - entry.ts) > (entry.ttl * 1000)) entry = null;
    if (!entry) {
      _cacheLog('MISS', method, key);
      return null;
    }
    _cacheLog('HIT', method, key);
    return _copyForCaller(entry.data);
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
    // `_storeTs` / `_fetchedAt` are AGE STAMPS about the copy a caller just
    // read, never facts about the payload. Persisting them made a freshly
    // written entry carry the age of the copy it was rebuilt from: a forecast
    // fetch served by the offline fallback stamped the old device copy's
    // `_storeTs`, then mirrored that object under a new entry `ts`, so every
    // later cache hit (the first after a server restart included) read
    // "Stale" for hours. The entry's own `ts` is the only store time; readers
    // re-derive the stamp from it on every read.
    var stored = data;
    if (data && typeof data === 'object' && !Array.isArray(data)) {
      var stampKeys = ['_storeTs', '_fetchedAt'];
      var hasStamp = false;
      for (var sk = 0; sk < stampKeys.length; sk++) {
        if (Object.prototype.hasOwnProperty.call(data, stampKeys[sk])) { hasStamp = true; break; }
      }
      if (hasStamp) {
        stored = {};
        var dataKeys = Object.keys(data);
        for (var dk = 0; dk < dataKeys.length; dk++) {
          if (dataKeys[dk] !== '_storeTs' && dataKeys[dk] !== '_fetchedAt') {
            stored[dataKeys[dk]] = data[dataKeys[dk]];
          }
        }
      }
    }
    store[key] = {
      data: stored,
      ts: Date.now(),
      ttl: ttl
    };
    _purgeExpired(store);
    _evictOldest(store);
    _scheduleWrite(store);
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
     * Read a cache entry WITHOUT enforcing expiry (offline-app proposal
     * §0.2/§3.3): `get()` purges expired entries, but the offline fallback
     * needs the last-known value even when its TTL has passed, plus the
     * timestamp to render a "last synced X ago" stale hint. Never returns
     * entries for methods that were never stored. Does NOT purge.
     * @param {string} method
     * @param {object} [params]
     * @returns {{data:*, ts:number, ttl:number}|null} entry or null
     */
    peek: function (method, params) {
      var key = _buildKey(method, params);
      var store = _readStore();
      var entry = store[key];
      if (!entry) {
        _probeLog('MISS', method, key + ' (peek)');
        return null;
      }
      _probeLog('HIT', method, key + ' (peek stale=' + ((Date.now() - entry.ts) > (entry.ttl * 1000)) + ')');
      return { data: _copyForCaller(entry.data), ts: entry.ts, ttl: entry.ttl };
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
     * Delete every cached entry for a method (any params, any version
     * suffix). PR-R1.7 deterministic mutation invalidation: call this
     * after a write RPC mutates the data a method caches.
     * @param {string} method - RPC method name, e.g. 'getFavoritePlaces'.
     */
    invalidateMethod: function (method) {
      var store = _readStore();
      var prefix = method + '::';
      var keys = Object.keys(store);
      var removed = 0;
      for (var i = 0; i < keys.length; i++) {
        if (keys[i].indexOf(prefix) === 0) {
          delete store[keys[i]];
          removed++;
        }
      }
      if (removed > 0) _scheduleWrite(store);
      _cacheLog('SKIP', method, 'invalidateMethod removed=' + removed);
      return removed;
    },

    /**
     * Read-only inventory of the store for the "Cached data" sub-panel
     * (Preferences → Offline Support). The panel must never read
     * `__app_cache` itself — this owner answers the question instead.
     *
     * @returns {{entries:number, bytes:number, methods:Object<string,{entries:number,bytes:number}>}}
     *   `bytes` is the UTF-16 localStorage footprint (2 bytes per code
     *   unit) — what this store actually consumes of the origin quota.
     *   Expired entries are ignored (purged from the in-memory copy, the
     *   same rule as get()), but stats() never writes: it is a probe.
     */
    stats: function () {
      var store = _readStore();
      var now = Date.now();
      var out = { entries: 0, bytes: 0, methods: {} };
      var keys = Object.keys(store);
      for (var i = 0; i < keys.length; i++) {
        // Expired entries are not stored copies: skipped here rather than
        // purged, because `stats()` is a probe and the in-memory store is the
        // disk image every other reader shares (see `get`).
        var held = store[keys[i]];
        if (!held || !held.ts || !held.ttl) continue;
        if ((now - held.ts) > (held.ttl * 1000)) continue;
        // Key shape: `method[::vN][::scope]params` (see _buildKey) — the
        // method is always the segment before the first '::'.
        var method = String(keys[i]).split('::')[0] || 'unknown';
        var size = 0;
        try { size = (JSON.stringify(store[keys[i]]) || '').length * 2; } catch (_) { size = 0; }
        if (!out.methods[method]) out.methods[method] = { entries: 0, bytes: 0 };
        out.methods[method].entries += 1;
        out.methods[method].bytes += size;
        out.entries += 1;
        out.bytes += size;
      }
      return out;
    },

    /**
     * Clear all cached entries. PR-R1.7: call this on logout/user-switch
     * so one user's cached responses can never be served to another user.
     */
    clear: function () {
      // Flush any pending debounced write before clearing so we don't
      // resurrect stale entries after a logout/user-switch.
      if (_writeTimer) {
        clearTimeout(_writeTimer);
        _writeTimer = null;
        if (_pendingWriteStore) {
          _writeStore(_pendingWriteStore);
          _pendingWriteStore = null;
        }
      }
      try {
        window.localStorage.removeItem(STORAGE_KEY);
      } catch (_) { /* best-effort */ }
      // The memo described the document that was just removed.
      _memoRaw = null;
      _memoStore = {};
      _memoValid = false;
      _userScope = ''; // fail-closed: private methods stop caching until re-scoped
    },

    /**
     * Activate the per-user cache scope for an account (offline-app §4.2).
     * Called when identity resolves; subsequent put()/get()/peek() keys are
     * prefixed with a stable hash of the email. Storing the raw email is
     * avoided; this is not a security boundary (on-device data), just a
     * leak-free user switch.
     * @param {string} email
     */
    scopeToUser: function (email) {
      // Fail-closed on a missing identity: `_emailHash('')` is a real, TRUTHY
      // key, so scoping on an empty email would mark the store "user-scoped"
      // and let private entries cache under one shared key — the opposite of
      // what the scope exists for. No email → no scope (private methods stay
      // uncacheable until a real identity arrives).
      var key = String(email == null ? '' : email).trim();
      if (!key) { _userScope = ''; return; }
      _userScope = _emailHash(key);
    },

    /**
     * Reset the active scope (sign-out / user switch). Private methods then
     * fall back to never-cache (fail-closed) until the next identity.
     */
    clearScope: function () {
      _userScope = '';
    },

    /** @returns {boolean} whether a per-user scope is active. */
    isUserScoped: function () {
      return !!_userScope;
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
