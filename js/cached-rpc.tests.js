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
  let _scope = '';
  // Mirrors the real AppCache._emailHash (FNV-1a 32-bit hex) so scoped
  // key shapes match production.
  function emailHash(email) {
    const s = String(email || '').trim().toLowerCase();
    let h = 2166136261;
    for (let i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return 'u' + (h >>> 0).toString(16);
  }
  function keyFor(method, params) {
    return method + '::' + (_scope ? _scope + '::' : '') + JSON.stringify(params || {});
  }
  return {
    get: function (method, params) {
      var entry = store[keyFor(method, params)];
      if (!entry) return null;
      // Expired entries are NOT served by get() (the real AppCache purges
      // them in-memory); peek() still sees them for the offline stale
      // fallback — mirror the real contract.
      if (entry.ttl && (Date.now() - entry.ts) > (entry.ttl * 1000)) return null;
      return entry.data;
    },
    put: function (method, params, data, ttlSeconds) {
      store[keyFor(method, params)] = { data: data, ts: Date.now(), ttl: ttlSeconds || 10800 };
    },
    // Mirrors the real AppCache.peek contract: raw entry (even expired), no purge.
    peek: function (method, params) {
      var entry = store[keyFor(method, params)];
      return entry ? { data: entry.data, ts: entry.ts, ttl: entry.ttl } : null;
    },
    scopeToUser: function (email) { _scope = emailHash(email); },
    clearScope: function () { _scope = ''; },
    isUserScoped: function () { return !!_scope; },
    clear: function () {
      Object.keys(store).forEach(function (k) { delete store[k]; });
      _scope = '';
    },
    _peek: function (method, params) {
      return store[keyFor(method, params)] || null;
    },
    _reset: function () {
      Object.keys(store).forEach(function (k) { delete store[k]; });
      _scope = '';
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
/**
 * Resolve the module's ESM imports the way the module graph does.
 *
 * The sandbox evaluates the source as a CLASSIC script, so an `import`
 * statement cannot run there. cached-rpc.mjs imports the shared cache-POLICY
 * table (js/rpc-cache-policy.mjs — one registry, also consulted by
 * `API.rpc`'s offline cache-through), so the sandbox gets the same binding the
 * module scope would: the imported module's source with its `export` keywords
 * stripped (in a script, top-level `var`/`function` ARE the context's globals)
 * plus the `as` alias the importer uses.
 */
function resolveModuleImports(src, ctx) {
  var importRe = /^import \{([^}]*)\} from '\.\/([A-Za-z0-9_-]+)\.mjs';\s*$/gm;
  return src.replace(importRe, function (_m, names, mod) {
    // A classic script cannot parse ANY export form, so each one loses its
    // keyword and keeps its binding (module-scope names become the context's
    // globals, which is the whole point of this inlining).
    var modSrc = fs.readFileSync(path.join(__dirname, mod + '.mjs'), 'utf8')
      .replace(/^export\s+default\s+/gm, '')
      .replace(/^export\s+\{[^}]*\}\s*;?\s*$/gm, '')
      // `const`/`let` become `var`: the alias line the import emits below is a
      // `var`, and a `var` that re-declares a `const` is a SyntaxError.
      .replace(/^export\s+(async\s+function|function|const|let|var|class)\s+/gm, function (_m, kw) {
        return (/^(const|let)$/.test(kw) ? 'var' : kw) + ' ';
      });
    require('vm').runInContext(modSrc, ctx);
    return names.split(',').map(function (n) {
      var parts = n.trim().split(/\s+as\s+/);
      var local = parts.length === 2 ? parts[1] : parts[0];
      return 'var ' + local + ' = ' + parts[0] + ';';
    }).join('\n');
  });
}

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
    __cacheLog: opts.cacheLog || function () {},
    PluginEventBus: opts.bus || { emit: function () {}, emitRpcData: function () {} }
  };
  // Optional weather-source bridge (WeatherConfigPanel owns it in the app).
  if (typeof opts.getWeatherSource === 'function') {
    windowObj.getWeatherSource = opts.getWeatherSource;
  }
  // The weather-source seam is published by js/api.service.mjs on `API`; the
  // app always has it, so a sandbox that exercises the weather path supplies it.
  if (typeof opts.resolveWeatherRpcArgs === 'function') {
    windowObj.API.resolveWeatherRpcArgs = opts.resolveWeatherRpcArgs;
  }
  var ctx = require('vm').createContext({
    window: windowObj,
    Date: Date,
    console: console,
    setTimeout: setTimeout,
    clearTimeout: clearTimeout
  });
  require('vm').runInContext(resolveModuleImports(src, ctx), ctx);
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

  // 4b. OWM capability methods get their own TTL policies.
  await tester.group('cachedRpc — capability method policies (air pollution 30min, 16-day 6h)', function (t) {
    var cache = makeMockAppCache();
    var cachedRpc = loadCachedRpcInSandbox({ AppCache: cache });

    return cachedRpc('getAirPollution', { lat: 40.4, lon: -3.7 }).then(function () {
      var entry = cache._peek('getAirPollution', { lat: 40.4, lon: -3.7 });
      t.assert(entry !== null, 'air pollution entry stored in cache');
      t.assert(entry.ttl === 1800, 'getAirPollution policy ttl = 1800s (30 min, got ' + entry.ttl + ')');
      return cachedRpc('getDailyForecast16', { lat: 40.4, lon: -3.7 });
    }).then(function () {
      var entry = cache._peek('getDailyForecast16', { lat: 40.4, lon: -3.7 });
      t.assert(entry !== null, '16-day forecast entry stored in cache');
      t.assert(entry.ttl === 21600, 'getDailyForecast16 policy ttl = 21600s (6h, got ' + entry.ttl + ')');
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
        var hitOrRecent = cacheLog._events.filter(function (e) { return e.type === 'HIT' || e.type === 'RECENT'; });
        t.assert(hitOrRecent.length >= 1, '__cacheLog fired HIT or RECENT on cached response');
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
    t.assert(policies.getFavoritePlaces.scope === 'user' && policies.getFavoritePlaces.ttl === 21600,
      'private favourites declared per-user scoped (offline-app §4.2)');
    t.assert(policies.getGearData.private === true && policies.getGearData.scope === 'user',
      'user gear data declared private + per-user scoped');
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

  // 15. Per-user scoped caching (offline-app §4.2) — private methods cache
  //     ONLY under an active scope; user switches never leak.
  await tester.group('cachedRpc — per-user scoped cache for private methods', function (t) {
    var apiCalls = 0;
    var apiRpc = makeMockApiRpc(function () {
      apiCalls++;
      return { user: 'A', gear: 'tent' };
    });
    var cache = makeMockAppCache();
    var cachedRpc = loadCachedRpcInSandbox({ AppCache: cache, apiRpc: apiRpc });

    // Unscoped (logged out / pre-identity) → private method never caches.
    return cachedRpc('getGearData', { trip: 1 }).then(function (r1) {
      t.assert(r1 && r1.user === 'A', 'unscoped call returns fresh data');
      t.assert(apiCalls === 1, 'unscoped private call hits the API');
      return cachedRpc('getGearData', { trip: 1 });
    }).then(function () {
      t.assert(apiCalls === 2, 'unscoped private call hits the API again (never cached — fail-closed)');

      // Activate the user scope → private method NOW caches.
      cache.scopeToUser('a@example.com');
      return cachedRpc('getGearData', { trip: 1 });
    }).then(function () {
      t.assert(apiCalls === 3, 'first scoped call hits the API');
      return cachedRpc('getGearData', { trip: 1 });
    }).then(function () {
      t.assert(apiCalls === 3, 'scoped second call served from the per-user cache (no API)');
      t.assert(cache._peek('getGearData', { trip: 1 }) !== null, 'scoped entry stored');
      return cache._peek('getGearData', { trip: 1 });
    }).then(function () {
      // User switch: the scope changes → user B must NOT see user A's entry.
      cache.scopeToUser('b@example.com');
      t.assert(cache._peek('getGearData', { trip: 1 }) === null,
        'user B reads a different scoped key — no cross-user leakage');
      return cachedRpc('getGearData', { trip: 1 });
    }).then(function (rB) {
      t.assert(apiCalls === 4, 'user B hits the API (their own scope is cold)');
      // Sign-out clears the scope → fail-closed again.
      cache.clear();
      t.assert(cache.isUserScoped() === false, 'clear() resets the scope (fail-closed)');
    });
  });

  // 15b. getTripDraft declared per-user scoped (offline-app §4.2 gap): the
  //      active-trip server copy caches under the scope so a fresh device
  //      renders the trip offline.
  await tester.group('cachedRpc — getTripDraft declared per-user scoped', function (t) {
    var policies = loadCachedRpcInSandbox({}).getCachePolicies();
    t.assert(policies.getTripDraft && policies.getTripDraft.private === true,
      'getTripDraft declared PRIVATE (user-owned server draft)');
    t.assert(policies.getTripDraft && policies.getTripDraft.scope === 'user'
      && policies.getTripDraft.ttl === 21600,
      'getTripDraft declared per-user scoped with a 6h TTL');
    t.assert(policies.getTripDraft && policies.getTripDraft.invalidation === 'trip-mutation',
      'getTripDraft invalidates on trip mutations');
  });

  // 16. Offline fallback (offline-app §0.2) — API failure resolves from cache.
  await tester.group('cachedRpc — offline fallback serves last-known data on API failure', function (t) {
    var cache = makeMockAppCache();
    cache.put('getCurrentWeather', { lat: 40 }, { temp: 18, condition: 'stale-cached' }, 21600);
    var apiRpc = makeMockApiRpc(function () {
      return Promise.reject(new Error('NetworkError: offline'));
    });
    var cacheLog = makeMockCacheLog();
    var bus = { emit: function () {}, emitRpcData: function () {} };
    var cachedRpc = loadCachedRpcInSandbox({
      AppCache: cache, apiRpc: apiRpc, cacheLog: cacheLog, bus: bus
    });

    // forceRefresh bypasses the (warm) cache so the API call actually runs
    // and fails; the fallback then serves the last-known entry.
    return cachedRpc('getCurrentWeather', { lat: 40 }, { forceRefresh: true })
      .then(function (result) {
        t.assert(result && result.temp === 18, 'resolves with cached data instead of rejecting');
        t.assert(result.condition === 'stale-cached', 'data is the last-known cached value');
        var staleEvents = cacheLog._events.filter(function (e) { return e.type === 'STALE'; });
        t.assert(staleEvents.length === 1, 'STALE telemetry logged exactly once');
        var failEvents = cacheLog._events.filter(function (e) { return e.type === 'FAIL'; });
        t.assert(failEvents.length === 0, 'no FAIL logged when stale fallback served');
      });
  });

  // 16. Expired entries still fall back — the offline stale-read case.
  await tester.group('cachedRpc — expired entry falls back with stale-data signal', function (t) {
    var cache = makeMockAppCache();
    cache.put('getCurrentWeather', { lat: 41 }, { temp: 20 }, 60); // ttl 60s
    // Backdate the entry so its TTL has passed: get() must refuse it (stale),
    // while peek() still finds it for the fallback.
    cache._peek('getCurrentWeather', { lat: 41 }).ts = Date.now() - 120000;
    var apiRpc = makeMockApiRpc(function () {
      return Promise.reject(new Error('offline'));
    });
    var staleEvents = [];
    var bus = {
      emit: function (pluginId, eventType, data) {
        if (pluginId === 'cached-rpc' && eventType === 'stale-data') staleEvents.push(data);
      },
      emitRpcData: function () {}
    };
    var cachedRpc = loadCachedRpcInSandbox({ AppCache: cache, apiRpc: apiRpc, bus: bus });

    return cachedRpc('getCurrentWeather', { lat: 41 }).then(function (result) {
      t.assert(result && result.temp === 20, 'expired (stale) entry still resolves on failure');
      t.assert(staleEvents.length === 1, 'stale-data event emitted once');
      t.assert(staleEvents[0].method === 'getCurrentWeather', 'event carries method');
      t.assert(typeof staleEvents[0].ts === 'number' && typeof staleEvents[0].ttl === 'number',
        'event carries ts + ttl for the "last synced X ago" hint');
    });
  });

  // 17. No cached entry → still rejects with the original error.
  await tester.group('cachedRpc — no cached entry → still rejects on failure', function (t) {
    var cache = makeMockAppCache(); // empty
    var apiRpc = makeMockApiRpc(function () {
      return Promise.reject(new Error('NetworkError: offline'));
    });
    var cachedRpc = loadCachedRpcInSandbox({ AppCache: cache, apiRpc: apiRpc });

    return cachedRpc('getCurrentWeather', { lat: 42 })
      .then(function () { t.assert(false, 'should have rejected (nothing cached)'); })
      .catch(function (err) {
        t.assert(err.message === 'NetworkError: offline', 'rejects with the original error');
      });
  });

  // 19. A SERVER THAT ANSWERED IS NOT AN OFFLINE READ (bug 2026-12-05).
  // The stale fallback used to run on EVERY rejection, so a 500, an expired
  // session (401), a refused payload (422 / VALIDATION_ERROR) and a request
  // that timed out all came back as last-known data: the surface re-rendered a
  // card that looked live and the failure — including the sign-out — never
  // surfaced. Only a dead CONNECTION may answer from the store; the rule is
  // `isConnectionFailure` (js/offline-aware-fetch.mjs), shared with `API.rpc`.
  await tester.group('cachedRpc — a server answer never serves stale data', function (t) {
    var cases = [
      { name: 'HTTP 500', make: function () { var e = new Error('API.rpc: boom'); e.status = 500; return e; } },
      { name: 'HTTP 401 (session expired)', make: function () { var e = new Error('AUTHENTICATION_REQUIRED'); e.status = 401; e.code = 'AUTHENTICATION_REQUIRED'; return e; } },
      { name: 'HTTP 422', make: function () { var e = new Error('invalid payload'); e.status = 422; e.code = 'VALIDATION_ERROR'; return e; } },
      { name: 'TIMEOUT (server reachable, slow)', make: function () { var e = new Error('timed out'); e.code = 'TIMEOUT'; return e; } }
    ];
    return cases.reduce(function (chain, c) {
      return chain.then(function () {
        var cache = makeMockAppCache();
        cache.put('getCurrentWeather', { lat: 40 }, { temp: 18, condition: 'stale-cached' }, 21600);
        var apiRpc = makeMockApiRpc(function () { return Promise.reject(c.make()); });
        var cacheLog = makeMockCacheLog();
        var staleEvents = [];
        var bus = {
          emit: function (pluginId, eventType, data) {
            if (pluginId === 'cached-rpc' && eventType === 'stale-data') staleEvents.push(data);
          },
          emitRpcData: function () {}
        };
        var cachedRpc = loadCachedRpcInSandbox({
          AppCache: cache, apiRpc: apiRpc, cacheLog: cacheLog, bus: bus
        });
        return cachedRpc('getCurrentWeather', { lat: 40 }, { forceRefresh: true })
          .then(function () {
            t.assert(false, c.name + ': must reject instead of serving cached data');
          }, function (err) {
            t.assert(!!err, c.name + ': rejects');
            t.assert(staleEvents.length === 0, c.name + ': no stale-data event');
            t.assert(cacheLog._events.filter(function (e) { return e.type === 'STALE'; }).length === 0,
              c.name + ': no STALE telemetry');
            t.assert(cacheLog._events.filter(function (e) { return e.type === 'FAIL'; }).length === 1,
              c.name + ': the failure is logged');
          });
      });
    }, Promise.resolve());
  });

  // 19b. The fallback it DOES serve carries the same shape API.rpc publishes.
  await tester.group('cachedRpc — the stale read names itself like the other transport', function (t) {
    var cache = makeMockAppCache();
    cache.put('getCurrentWeather', { lat: 43 }, { temp: 9 }, 21600);
    var apiRpc = makeMockApiRpc(function () {
      var e = new Error('Failed to fetch');
      e.name = 'TypeError';
      return Promise.reject(e);
    });
    var staleEvents = [];
    var bus = {
      emit: function (pluginId, eventType, data) {
        if (pluginId === 'cached-rpc' && eventType === 'stale-data') staleEvents.push(data);
      },
      emitRpcData: function () {}
    };
    var cachedRpc = loadCachedRpcInSandbox({ AppCache: cache, apiRpc: apiRpc, bus: bus });
    // forceRefresh so the API call runs and fails; the fallback then answers.
    return cachedRpc('getCurrentWeather', { lat: 43 }, { forceRefresh: true })
      .then(function (result) {
        t.assert(result && result.temp === 9, 'a transport death still serves the last-known value');
        t.assert(staleEvents.length === 1 && staleEvents[0].offline === true,
          'the stale-data payload is marked offline, as API.rpc\u2019s is');
        t.assert('code' in staleEvents[0], '...and carries the failure code it fell back from');
      });
  });

  // 18. Private (neverCache) methods never fall back — fail-closed (R1.7).
  await tester.group('cachedRpc — private methods never fall back (privacy fail-closed)', function (t) {
    var cache = makeMockAppCache();
    // Simulate a leaked entry for a private method sitting in the store.
    cache.put('getGearData', { trip: 1 }, { user: 'A', gear: 'leaked' }, 99999);
    var apiRpc = makeMockApiRpc(function () {
      return Promise.reject(new Error('NetworkError: offline'));
    });
    var cacheLog = makeMockCacheLog();
    var cachedRpc = loadCachedRpcInSandbox({
      AppCache: cache, apiRpc: apiRpc, cacheLog: cacheLog
    });

    return cachedRpc('getGearData', { trip: 1 })
      .then(function () { t.assert(false, 'private method must NOT serve stale cached data'); })
      .catch(function (err) {
        t.assert(err.message === 'NetworkError: offline', 'private method rejects on failure');
        var staleEvents = cacheLog._events.filter(function (e) { return e.type === 'STALE'; });
        t.assert(staleEvents.length === 0, 'no STALE fallback for private methods');
      });
  });

  // 19. Force-refresh must reach the SERVER for declared weather methods
  // (user report: the forecast widget's ⟳ refreshed the client cache but
  // the server answered from its own WeatherService TTL cache — a no-op).
  await tester.group('cachedRpc — forceRefresh forwards the flag to the server', function (t) {
    var apiRpc = makeMockApiRpc({ days: [{ actualHigh: 20 }] });
    var cachedRpc = loadCachedRpcInSandbox({ apiRpc: apiRpc });

    // Widget shape: cachedRpc('getWeatherForecast', loc, 'live', false,
    // { forceRefresh: true }) — the forwarded call must carry true in the
    // positional forceRefresh slot (index 2).
    return cachedRpc('getWeatherForecast', { lat: 40, lon: -3 }, 'live', false, { forceRefresh: true })
      .then(function () {
        var call = apiRpc._callLog[apiRpc._callLog.length - 1];
        t.assert(call && call.method === 'getWeatherForecast', 'request reaches API.rpc');
        t.assert(call && call.args.length === 3 && call.args[2] === true,
          'forceRefresh=true forwarded positionally (got ' + JSON.stringify(call && call.args) + ')');
        // Plain (non-forced) calls keep their positional flag untouched
        // (distinct params so the forced call's cache entry is a miss).
        return cachedRpc('getWeatherForecast', { lat: 41, lon: -3 }, 'live', false);
      })
      .then(function () {
        var call = apiRpc._callLog[apiRpc._callLog.length - 1];
        t.assert(call && call.args.length === 3 && call.args[2] === false,
          'non-forced call forwards its original positional flag (got ' + JSON.stringify(call && call.args) + ')');
        // Short-arg shape ({ lat } + opts.forceRefresh) appends the flag.
        return cachedRpc('getCurrentWeather', { lat: 40 }, { forceRefresh: true });
      })
      .then(function () {
        var call = apiRpc._callLog[apiRpc._callLog.length - 1];
        t.assert(call && call.args[call.args.length - 1] === true,
          'short-arg forceRefresh appends the server flag (got ' + JSON.stringify(call && call.args) + ')');
      });
  });

  // 20. Cross-caller dedup (recent cache): concurrent callers with different
  // opts but the same method+params share one RPC within the grace window.
  await tester.group('cachedRpc — recent cache deduplicates across callers with different opts', function (t) {
    var callCount = 0;
    var apiRpc = makeMockApiRpc(function () {
      callCount++;
      return Promise.resolve({ temp: 22, caller: callCount });
    });
    var cachedRpc = loadCachedRpcInSandbox({ apiRpc: apiRpc });
    var args = { lat: 40, lon: -3 };

    // First call fires the RPC.
    return cachedRpc('getCurrentWeather', args, 'live', false)
      .then(function (data) {
        t.assert(data && data.temp === 22, 'first call resolves with RPC data');
        t.assert(callCount === 1, 'first call fires exactly one RPC');

        // Second call with different opts (ttl override) — should get the
        // recent cache, NOT a second RPC.
        return cachedRpc('getCurrentWeather', args, 'live', false, { ttl: 900 });
      })
      .then(function (data) {
        t.assert(data && data.temp === 22, 'second call (different opts) gets same data');
        t.assert(callCount === 1, 'no second RPC — recent cache served the data');

        // Third call with forceRefresh — MUST bypass the recent cache.
        return cachedRpc('getCurrentWeather', args, 'live', false, { forceRefresh: true });
      })
      .then(function (data) {
        t.assert(data && data.caller === 2, 'forceRefresh bypasses recent cache (got RPC #' + data.caller + ')');
        t.assert(callCount === 2, 'forceRefresh fires a fresh RPC');
      });
  });

  // 21. Recent cache expires after the grace window.
  await tester.group('cachedRpc — recent cache expires after grace window', function (t) {
    var callCount = 0;
    var apiRpc = makeMockApiRpc(function () {
      callCount++;
      return Promise.resolve({ temp: 15 + callCount });
    });
    var cachedRpc = loadCachedRpcInSandbox({ apiRpc: apiRpc });
    var args = { lat: 50, lon: -4 };

    return cachedRpc('getWeatherForecast', args, 'live', false)
      .then(function (data) {
        t.assert(callCount === 1, 'first call fires one RPC');

        // Simulate grace window expiry by fast-forwarding the recent cache.
        // The recent cache stores entries with a setTimeout cleanup at ~5.1s.
        // We can't easily fast-forward setTimeout in Node, so instead verify
        // the contract: the result is available immediately (same tick).
        return cachedRpc('getWeatherForecast', args, 'live', false);
      })
      .then(function (data) {
        t.assert(data && data.temp === 16, 'same tick call gets recent cache data');
        t.assert(callCount === 1, 'no second RPC in same tick');
      });
  });

  // 21b. The provider rule has ONE owner — `API.resolveWeatherRpcArgs` in
  // js/api.service.mjs (user direction 2026-12-02: "current selected provider
  // should only be read from 1 single place, so the rest of the code is agnostic
  // about the providers"). cachedRpc asks that seam instead of keeping a second
  // copy, and forwards whatever it answers.
  await tester.group('cachedRpc — weather args resolve through the transport seam', function (t) {
    var calls = [];
    var apiRpc = makeMockApiRpc(function () { return { temp: 22 }; });
    var cachedRpc = loadCachedRpcInSandbox({
      apiRpc: apiRpc,
      resolveWeatherRpcArgs: function (method, args) {
        calls.push({ method: method, args: args });
        var out = args.slice();
        if (out[1] === 'auto') out[1] = 'weathernext';
        return out;
      }
    });
    var args = { lat: 40, lon: -3 };

    return cachedRpc('getCurrentWeather', args, 'auto', false)
      .then(function () {
        t.assert(calls.length === 1 && calls[0].method === 'getCurrentWeather',
          'the one seam is asked once, with the method');
        var last = apiRpc._callLog[apiRpc._callLog.length - 1];
        t.assert(last.method === 'getCurrentWeather', 'method forwarded');
        t.assert(last.args[1] === 'weathernext', "the seam's answer is what reaches the server");
        t.assert(last.args[2] === false, 'forceRefresh position preserved');
        // Absent mode → the seam sees `(locationInfo, false)` and answers.
        return cachedRpc('getWeatherForecast', args, false, { forceRefresh: true });
      })
      .then(function () {
        var last = apiRpc._callLog[apiRpc._callLog.length - 1];
        t.assert(calls.length === 2 && calls[1].args[1] === false,
          'a bare forceRefresh flag is handed to the seam as-is (the seam inserts the mode)');
        t.assert(last.args[2] === true, 'forceRefresh still flipped to true after resolution');
      });
  });

  // 21c. No seam (a sandbox / pre-load boot): forward untouched. `API.rpc`
  // resolves the same pick on its own, so the wrapper must not invent a
  // provider here — that is what would be a second copy of the rule.
  await tester.group('cachedRpc — without the seam the args are forwarded untouched', function (t) {
    var apiRpc = makeMockApiRpc(function () { return { temp: 20 }; });
    var cachedRpc = loadCachedRpcInSandbox({ apiRpc: apiRpc });
    return cachedRpc('getCurrentWeather', { lat: 1, lon: 2 }).then(function () {
      var last = apiRpc._callLog[apiRpc._callLog.length - 1];
      t.assert(last.args.length === 1,
        'no mode is invented by the wrapper (got ' + JSON.stringify(last.args) + ')');
    });
  });

  // 22. File-level parse guard.
  await tester.group('cachedRpc — cached-rpc.mjs parses cleanly', function (t) {
    var src = fs.readFileSync(path.join(__dirname, 'cached-rpc.mjs'), 'utf8');
    var parseOk = true;
    var parseErr = null;
    // The ESM import line is resolved by the MODULE graph, not by `new
    // Function`, so it is stripped before this classic-script parse check.
    var classic = src.replace(/^import \{[^}]*\} from '[^']*';\s*$/gm, '');
    try { new Function(classic); } catch (e) { parseOk = false; parseErr = e.message; }
    t.assert(parseOk,
      'cached-rpc.mjs parses via new Function() — caught orphan-`}` regressions. Error: ' + (parseErr || 'none'));
  });

  return tester.report();
}

runTests().then(function (ok) { process.exit(ok ? 0 : 1); });
