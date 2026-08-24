/**
 * Unit tests for `js/cached-rpc.mjs` — caching wrapper around API.rpc().
 *
 * The module is an IIFE that exposes `window.cachedRpc`. These tests
 * load it in a vm sandbox with mocked `window.AppCache`, `window.API.rpc`,
 * and `window.__cacheLog` to pin the caching contract without hitting
 * real browser storage or the server.
 *
 * Run with:    node js/cached-rpc.tests.js
 *              npm test
 *
 * Uses the same no-deps SimpleTester pattern as js/app-cache.tests.js.
 */

'use strict';

const path = require('path');
const fs = require('fs');

// ─────────────────────────────────────────────────────────────────────────
// SimpleTester — minimal no-deps test runner (mirrors app-cache.tests.js)
// ─────────────────────────────────────────────────────────────────────────

class SimpleTester {
  constructor() {
    this.passed = 0;
    this.failed = 0;
    this.failures = [];
  }

  group(name, fn) {
    console.log(`\n${name}`);
    const t = new SimpleTester();
    return Promise.resolve(fn(t)).then(() => {
      this.passed += t.passed;
      this.failed += t.failed;
      this.failures.push(...t.failures);
    });
  }

  assert(cond, msg) {
    if (cond) {
      this.passed++;
    } else {
      this.failed++;
      this.failures.push(msg);
      console.log(`  ✗ ${msg}`);
    }
  }

  report() {
    console.log(`\n${this.passed} passed, ${this.failed} failed`);
    if (this.failed > 0) {
      this.failures.forEach(f => console.log(`  - ${f}`));
      return false;
    }
    return true;
  }
}

// ─────────────────────────────────────────────────────────────────────────
// Mocks — lightweight fakes for the dependencies cached-rpc.mjs expects
// on `window`: AppCache, API.rpc, and __cacheLog.
// ─────────────────────────────────────────────────────────────────────────

/** Create a mock AppCache that stores data in a plain object. */
function makeMockAppCache() {
  const store = {};
  return {
    get: function (method, params) {
      var key = method + '::' + JSON.stringify(params || {});
      var entry = store[key];
      return entry ? entry.data : null;
    },
    put: function (method, params, data, ttlSeconds) {
      var key = method + '::' + JSON.stringify(params || {});
      store[key] = { data: data, ts: Date.now(), ttl: ttlSeconds || 10800 };
    },
    _peek: function (method, params) {
      var key = method + '::' + JSON.stringify(params || {});
      return store[key] || null;
    },
    _reset: function () {
      Object.keys(store).forEach(function (k) { delete store[k]; });
    }
  };
}

/** Create a mock API.rpc that records calls and resolves with canned data. */
function makeMockApiRpc(sandboxData) {
  var callLog = [];
  var fn = function () {
    var args = Array.prototype.slice.call(arguments);
    var method = args[0];
    callLog.push({ method: method, args: args.slice(1) });
    if (typeof sandboxData === 'function') {
      return Promise.resolve(sandboxData(method, args.slice(1)));
    }
    return Promise.resolve(sandboxData || { success: true });
  };
  fn._callLog = callLog;
  fn._resetLog = function () { callLog.length = 0; };
  return fn;
}

/** Create a mock __cacheLog that records events. */
function makeMockCacheLog() {
  var events = [];
  var fn = function (type, component, method, detail) {
    events.push({ type: type, component: component, method: method, detail: detail });
  };
  fn._events = events;
  fn._reset = function () { events.length = 0; };
  return fn;
}

/**
 * Load cached-rpc.mjs IIFE into a vm sandbox and return window.cachedRpc.
 * Every call gets a fresh context so state doesn't leak between tests.
 */
function loadCachedRpcInSandbox(opts) {
  opts = opts || {};
  var src = fs.readFileSync(path.join(__dirname, 'cached-rpc.mjs'), 'utf8');
  // Only use the provided apiRpc when it's EXPLICITLY set on opts (not when
  // opts is empty). 'apiRpc' in opts is true even when the value is undefined,
  // so callers can pass { apiRpc: undefined } to test the missing-API path.
  var apiRpc = ('apiRpc' in opts) ? opts.apiRpc : makeMockApiRpc({ success: true });
  var windowObj = {
    AppCache: opts.AppCache || makeMockAppCache(),
    API: (apiRpc === undefined) ? {} : { rpc: apiRpc },
    __cacheLog: opts.cacheLog || function () {}
  };
  var ctx = require('vm').createContext({
    window: windowObj,
    Date: Date,
    console: console,
    setTimeout: setTimeout,
    clearTimeout: clearTimeout
  });
  require('vm').runInContext(src, ctx);
  if (!ctx.window.cachedRpc) throw new Error('cached-rpc.mjs IIFE did not set window.cachedRpc');
  return ctx.window.cachedRpc;
}

// ─────────────────────────────────────────────────────────────────────────
// Tests
// ─────────────────────────────────────────────────────────────────────────

async function runTests() {
  var tester = new SimpleTester();

  // 1. Basic caching — first call hits API, second call uses cache.
  await tester.group('cachedRpc — basic cache round-trip', function (t) {
    var apiCallCount = 0;
    var apiRpc = makeMockApiRpc(function () {
      apiCallCount++;
      return { temp: 22, condition: 'Clear' };
    });
    var cache = makeMockAppCache();
    var cachedRpc = loadCachedRpcInSandbox({ AppCache: cache, apiRpc: apiRpc });

    return cachedRpc('getCurrentWeather', { lat: 40.41, lon: -3.70 })
      .then(function (result) {
        t.assert(result && result.temp === 22, 'first call returns data from API');
        t.assert(apiCallCount === 1, 'first call triggers 1 API request');

        // Second call should hit cache
        return cachedRpc('getCurrentWeather', { lat: 40.41, lon: -3.70 });
      })
      .then(function (result2) {
        t.assert(result2 && result2.temp === 22, 'second call returns same data');
        t.assert(apiCallCount === 1, 'second call does NOT trigger API (cache hit)');
      });
  });

  // 2. cache miss when method never called — API.rpc is invoked.
  await tester.group('cachedRpc — cache miss calls API', function (t) {
    var apiCalled = false;
    var apiRpc = makeMockApiRpc(function () {
      apiCalled = true;
      return 'result';
    });
    var cache = makeMockAppCache();
    var cachedRpc = loadCachedRpcInSandbox({ AppCache: cache, apiRpc: apiRpc });

    return cachedRpc('reverseGeocode', { query: 'Madrid' }).then(function () {
      t.assert(apiCalled, 'cache miss triggers API.rpc call');
    });
  });

  // 3. forceRefresh bypasses cache even when cached data exists.
  await tester.group('cachedRpc — forceRefresh bypasses cache', function (t) {
    var apiCallCount = 0;
    var apiRpc = makeMockApiRpc(function () {
      apiCallCount++;
      return 'fresh-data-' + apiCallCount;
    });
    var cache = makeMockAppCache();
    var cachedRpc = loadCachedRpcInSandbox({ AppCache: cache, apiRpc: apiRpc });

    return cachedRpc('getCurrentWeather', { lat: 10 }, { ttl: 99999 })
      .then(function () {
        // Second call with forceRefresh should call API again
        return cachedRpc('getCurrentWeather', { lat: 10 }, { forceRefresh: true });
      })
      .then(function (result) {
        t.assert(apiCallCount === 2, 'forceRefresh triggers a 2nd API call despite cache being warm');
        t.assert(result === 'fresh-data-2', 'forceRefresh returns fresh data from 2nd API call');
      });
  });

  // 4. METHOD_POLICIES — method-specific TTL is used (weather = 21600s).
  await tester.group('cachedRpc — METHOD_POLICIES method-specific TTL', function (t) {
    var cache = makeMockAppCache();
    var cachedRpc = loadCachedRpcInSandbox({ AppCache: cache });

    return cachedRpc('getCurrentWeather', { lat: 10 }).then(function () {
      var entry = cache._peek('getCurrentWeather', { lat: 10 });
      t.assert(entry !== null, 'entry stored in cache');
      // getCurrentWeather policy ttl = 21600s (6h, not default 10800)
      t.assert(entry.ttl === 21600, 'getCurrentWeather uses METHOD_POLICIES ttl of 21600s (not default 10800)');
    });
  });

  // 5. neverCache (TTL=0) — skips cache entirely, always calls API.
  await tester.group('cachedRpc — neverCache (TTL=0) skips cache', function (t) {
    var apiCallCount = 0;
    var apiRpc = makeMockApiRpc(function () {
      apiCallCount++;
      return 'live-' + apiCallCount;
    });
    var cache = makeMockAppCache();
    var cachedRpc = loadCachedRpcInSandbox({ AppCache: cache, apiRpc: apiRpc });

    return cachedRpc('getGearData', { tripId: 1 })
      .then(function () {
        t.assert(apiCallCount === 1, 'first call hits API');
        // Second call — should STILL hit API (neverCache)
        return cachedRpc('getGearData', { tripId: 1 });
      })
      .then(function () {
        t.assert(apiCallCount === 2, 'second call also hits API (getGearData is neverCache)');
        // Cache should be empty for this method
        var entry = cache._peek('getGearData', { tripId: 1 });
        t.assert(entry === null, 'getGearData was NOT stored in cache (neverCache)');
      });
  });

  // 6. opts.ttl overrides METHOD_TTLS.
  await tester.group('cachedRpc — opts.ttl overrides METHOD_TTLS', function (t) {
    var cache = makeMockAppCache();
    var cachedRpc = loadCachedRpcInSandbox({ AppCache: cache });

    // getCurrentWeather default is 900s, but we pass explicit 9999
    return cachedRpc('getCurrentWeather', { lat: 99 }, { ttl: 9999 }).then(function () {
      var entry = cache._peek('getCurrentWeather', { lat: 99 });
      t.assert(entry !== null, 'entry stored in cache');
      t.assert(entry.ttl === 9999, 'opts.ttl=9999 overrides METHOD_TTLS default of 900');
    });
  });

  // 7. Extra args are forwarded to API.rpc correctly.
  await tester.group('cachedRpc — extra args forwarded to API.rpc', function (t) {
    var apiRpc = makeMockApiRpc(function () { return 'ok'; });
    var cachedRpc = loadCachedRpcInSandbox({ apiRpc: apiRpc });

    return cachedRpc('getAstroEventsData', { lat: 40 }, 'live', { forceRefresh: true })
      .then(function () {
        var log = apiRpc._callLog;
        t.assert(log.length === 1, 'API.rpc was called exactly once');
        t.assert(log[0].method === 'getAstroEventsData', 'API.rpc called with correct method');
        t.assert(log[0].args.length === 2, '2 extra args forwarded');
        t.assert(log[0].args[0].lat === 40, 'first extra arg is the params object');
        t.assert(log[0].args[1] === 'live', 'second extra arg is "live"');
      });
  });

  // 8. Error when window.API.rpc is not available.
  await tester.group('cachedRpc — error when API.rpc missing', function (t) {
    var cachedRpc = loadCachedRpcInSandbox({
      AppCache: makeMockAppCache(),
      // Deliberately omit API.rpc
      apiRpc: undefined
    });

    return cachedRpc('getCurrentWeather', { lat: 10 })
      .then(function () {
        t.assert(false, 'should have rejected (API.rpc unavailable)');
      })
      .catch(function (err) {
        t.assert(err.message.indexOf('cachedRpc: window.API.rpc is not available') !== -1,
          'rejects with meaningful error when API.rpc is missing');
      });
  });

  // 9. __cacheLog telemetry fires on hit/miss.
  await tester.group('cachedRpc — __cacheLog telemetry fires', function (t) {
    var cacheLog = makeMockCacheLog();
    var apiRpc = makeMockApiRpc(function () { return 'data'; });
    var cache = makeMockAppCache();
    var cachedRpc = loadCachedRpcInSandbox({
      AppCache: cache,
      apiRpc: apiRpc,
      cacheLog: cacheLog
    });

    return cachedRpc('reverseGeocode', { query: 'Paris' }, { ttl: 21600 })
      .then(function () {
        // First call — should log MISS (cachedRpc logs it before calling API)
        var missEvents = cacheLog._events.filter(function (e) { return e.type === 'MISS'; });
        t.assert(missEvents.length >= 1, '__cacheLog fired MISS for first call');

        // Second call — should log HIT
        cacheLog._reset();
        return cachedRpc('reverseGeocode', { query: 'Paris' });
      })
      .then(function () {
        var hitEvents = cacheLog._events.filter(function (e) { return e.type === 'HIT'; });
        t.assert(hitEvents.length >= 1, '__cacheLog fired HIT on cache hit');
      });
  });

  // 10. neverCache logs SKIP instead of HIT/MISS.
  await tester.group('cachedRpc — neverCache logs SKIP', function (t) {
    var cacheLog = makeMockCacheLog();
    var apiRpc = makeMockApiRpc(function () { return 'live'; });
    var cachedRpc = loadCachedRpcInSandbox({
      apiRpc: apiRpc,
      cacheLog: cacheLog
    });

    return cachedRpc('getGearData', { id: 1 }).then(function () {
      var skipEvents = cacheLog._events.filter(function (e) { return e.type === 'SKIP'; });
      var missEvents = cacheLog._events.filter(function (e) { return e.type === 'MISS'; });
      t.assert(skipEvents.length >= 1, 'neverCache method logs SKIP (not MISS)');
      t.assert(missEvents.length === 0, 'neverCache method does NOT log MISS');
    });
  });

  // 11. Different methods with same params have independent cache entries.
  await tester.group('cachedRpc — different methods are independent', function (t) {
    var apiCallCount = 0;
    var apiRpc = makeMockApiRpc(function () {
      apiCallCount++;
      return 'result-' + apiCallCount;
    });
    var cache = makeMockAppCache();
    var cachedRpc = loadCachedRpcInSandbox({ AppCache: cache, apiRpc: apiRpc });

    return cachedRpc('getCurrentWeather', { lat: 40 })
      .then(function () {
        return cachedRpc('reverseGeocode', { lat: 40 });
      })
      .then(function () {
        return cachedRpc('getCurrentWeather', { lat: 40 }); // cache hit
      })
      .then(function () {
        t.assert(apiCallCount === 2, 'only 2 API calls (both first-calls), 3rd was cache hit');
      });
  });

  // 12. getCachePolicies() — declared policy per method (PR-R1.7).
  await tester.group('cachedRpc — getCachePolicies declares TTL/privacy/owner/invalidation', function (t) {
    var cachedRpc = loadCachedRpcInSandbox({});
    var policies = cachedRpc.getCachePolicies();

    t.assert(policies.getCurrentWeather.ttl === 21600, 'weather ttl declared');
    t.assert(policies.getCurrentWeather.private === false, 'weather declared public');
    t.assert(policies.getFavoritePlaces.private === true, 'favourites declared PRIVATE');
    t.assert(policies.getFavoritePlaces.owner === 'user', 'favourites owner declared as user');
    t.assert(policies.getFavoritePlaces.ttl === 0, 'private favourites declared never-cache');
    t.assert(policies.getGearData.private === true && policies.getGearData.ttl === 0,
      'user gear data declared private + never-cache');
    t.assert(policies.getLastMissionState.private === true, 'mission state declared private');
    t.assert(policies.reverseGeocode.invalidation === 'location-change', 'invalidation event declared');
    t.assert(policies.getGearLibraryFull.invalidation === 'gear-import', 'gear library invalidation declared');
  });

  // 13. Private methods are never stored in the shared cache (R1.7).
  await tester.group('cachedRpc — private methods never touch the shared cache', function (t) {
    var apiCallCount = 0;
    var apiRpc = makeMockApiRpc(function () {
      apiCallCount++;
      return { user: 'B', favourite: 'alps' };
    });
    var cache = makeMockAppCache();
    var cachedRpc = loadCachedRpcInSandbox({ AppCache: cache, apiRpc: apiRpc });

    return cachedRpc('getFavoritePlaces', {}, { ttl: 99999 })
      .then(function () {
        t.assert(apiCallCount === 1, 'first call hits API');
        return cachedRpc('getFavoritePlaces', {});
      })
      .then(function (result) {
        t.assert(apiCallCount === 2, 'second call ALSO hits API (private method never served from cache)');
        t.assert(result.user === 'B', 'returns fresh API data');
        t.assert(cache._peek('getFavoritePlaces', {}) === null,
          'private method was never stored in the shared cache (even with an explicit opts.ttl)');
      });
  });

  // 14. Cross-user regression — a leaked user-A cache entry can never be
  //     served to user B for a private method (R1.7 isolation contract).
  await tester.group('cachedRpc — no user-A private data can surface for user B', function (t) {
    var apiRpc = makeMockApiRpc(function () { return { user: 'B', gear: 'new' }; });
    var cache = makeMockAppCache();
    // Simulate a pre-fix leaked entry for user A sitting in the store.
    cache.put('getGearData', { trip: 1 }, { user: 'A', gear: 'leaked' });
    var cachedRpc = loadCachedRpcInSandbox({ AppCache: cache, apiRpc: apiRpc });

    return cachedRpc('getGearData', { trip: 1 })
      .then(function (result) {
        t.assert(result.user === 'B', 'user B receives their own fresh data, not user A cache');
        t.assert(result.gear === 'new', 'data came from the API call, not the leaked entry');
        t.assert(cache._peek('getGearData', { trip: 1 }) !== null,
          'pre-existing leaked entry untouched (real logout path clears it via AppCache.clear())');
      });
  });

  // 15. File-level parse guard.
  await tester.group('cachedRpc — cached-rpc.mjs parses cleanly', function (t) {
    var src = fs.readFileSync(path.join(__dirname, 'cached-rpc.mjs'), 'utf8');
    var parseOk = true;
    var parseErr = null;
    try { new Function(src); } catch (e) { parseOk = false; parseErr = e.message; }
    t.assert(parseOk,
      'cached-rpc.mjs parses via new Function() — caught orphan-`}` regressions. Error: ' + (parseErr || 'none'));
  });

  return tester.report();
}

runTests().then(function (ok) { process.exit(ok ? 0 : 1); });
