/**
 * Unit tests for `js/app-cache.mjs` — localStorage-backed TTL cache.
 *
 * The module is an IIFE that exposes `window.AppCache`. These tests
 * load it in a vm sandbox with a mocked localStorage so we can pin
 * the get/put/expiry/TTL contract without hitting real browser storage.
 *
 * Run with:    node js/app-cache.tests.js
 *              npm test
 *
 * Uses the same no-deps SimpleTester pattern as js/storage.tests.js
 * and js/api.service.tests.js.
 */

'use strict';

const path = require('path');
const fs = require('fs');

// ─────────────────────────────────────────────────────────────────────────
// SimpleTester — minimal no-deps test runner (mirrors storage.tests.js)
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
// localStorage mock — matches the Web Storage API contract so the IIFE
// runs in a vm sandbox without touching real browser storage.
// ─────────────────────────────────────────────────────────────────────────

function makeMockLocalStorage() {
  const store = {};
  return {
    getItem: (k) => Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null,
    setItem: (k, v) => { store[k] = String(v); },
    removeItem: (k) => { delete store[k]; },
    get length() { return Object.keys(store).length; },
    key: (i) => Object.keys(store)[i] || null,
    clear: () => { Object.keys(store).forEach(k => delete store[k]); },
    // Test-only introspection — NOT part of the Web Storage API.
    _peek:  (k) => store[k],
    _has:   (k) => Object.prototype.hasOwnProperty.call(store, k),
    _reset: () => { Object.keys(store).forEach(k => delete store[k]); }
  };
}

/**
 * Build a localStorage mock that throws on every operation — used to
 * pin the contract that the cache silently degrades when localStorage
 * is unavailable (private-mode / quota-exceeded).
 */
function makeBrokenLocalStorage() {
  return {
    getItem:    () => { throw new Error('SecurityError: storage access denied'); },
    setItem:    () => { throw new Error('QuotaExceededError'); },
    removeItem: () => { throw new Error('SecurityError: storage access denied'); },
    get length() { return 0; },
    key:       () => null,
    clear:     () => { throw new Error('SecurityError'); }
  };
}

/**
 * Load app-cache.mjs IIFE into a vm sandbox and return window.AppCache.
 * Every call gets a fresh context so localStorage mutations don't leak.
 *
 * The file is a plain .mjs file with an IIFE — we read it verbatim and
 * runInContext with a minimal { window, localStorage, Date } surface.
 */
function loadAppCacheInSandbox(localStorageMock) {
  const src = fs.readFileSync(path.join(__dirname, 'app-cache.mjs'), 'utf8');
  var ctx = require('vm').createContext({
    window: { localStorage: localStorageMock },
    Date: Date,
    console: console,
    setTimeout: setTimeout,
    clearTimeout: clearTimeout
  });
  require('vm').runInContext(src, ctx);
  if (!ctx.window.AppCache) throw new Error('app-cache.mjs IIFE did not set window.AppCache');
  return ctx.window.AppCache;
}

// ─────────────────────────────────────────────────────────────────────────
// Tests
// ─────────────────────────────────────────────────────────────────────────

async function runTests() {
  const tester = new SimpleTester();

  // 1. Basic get/put round-trip — store a value and retrieve it by
  //    the same method + params key. Pins the primary code path.
  await tester.group('AppCache — basic get/put round-trip', (t) => {
    const ls = makeMockLocalStorage();
    const Cache = loadAppCacheInSandbox(ls);

    Cache.put('getCurrentWeather', { lat: 40.41, lon: -3.70, name: 'Madrid' }, { temp: 22, condition: 'Clear' });

    const result = Cache.get('getCurrentWeather', { lat: 40.41, lon: -3.70, name: 'Madrid' });
    t.assert(result !== null, 'get returns stored data (not null)');
    t.assert(result && result.temp === 22 && result.condition === 'Clear',
      'retrieved data matches stored value (temp=22, condition=Clear)');
  });

  // 1b. Age stamps stay out of the store. `_storeTs` describes the copy the
  //     caller read, so persisting it made a newly written entry report the
  //     old copy's age — a forecast refreshed after a server restart kept
  //     reading "Stale" on every later cache hit.
  await tester.group('AppCache — age stamps are not persisted', (t) => {
    const ls = makeMockLocalStorage();
    const Cache = loadAppCacheInSandbox(ls);

    const payload = {
      temp: 21,
      condition: 'Clear',
      _storeTs: Date.now() - (6 * 3600 * 1000),
      _fetchedAt: Date.now()
    };
    Cache.put('getCurrentWeather', { lat: 1, lon: 2 }, payload);

    const result = Cache.get('getCurrentWeather', { lat: 1, lon: 2 });
    t.assert(result && result.temp === 21 && result.condition === 'Clear',
      'payload fields survive the store');
    t.assert(result && !('_storeTs' in result),
      'device-copy store stamp is not persisted');
    t.assert(result && !('_fetchedAt' in result),
      'fetch clock is not persisted');
    t.assert(payload._storeTs !== undefined,
      'caller payload is not mutated by the write');
  });

  // 2. Missing key returns null — get() on a never-stored key MUST
  //    return null (not undefined, not a thrown error).
  await tester.group('AppCache — missing key returns null', (t) => {
    const ls = makeMockLocalStorage();
    const Cache = loadAppCacheInSandbox(ls);

    const result = Cache.get('getCurrentWeather', { lat: 40.41, lon: -3.70 });
    t.assert(result === null, 'get on never-stored key returns null');
  });

  // 3. Default TTL expiry — stored data becomes unavailable after the
  //    TTL passes. We manipulate Date.now() indirectly by advancing
  //    the cache's internal timestamp via a "long sleep" simulation.
  //    The default TTL is 10800 seconds (3 hours). We store a value,
  //    then manually advance the stored timestamp past the TTL window
  //    by mutating the localStorage entry directly.
  await tester.group('AppCache — default TTL expiry (3h)', (t) => {
    const ls = makeMockLocalStorage();
    const Cache = loadAppCacheInSandbox(ls);

    Cache.put('getWeather', { lat: 10 }, { temp: 15 });

    // Entry should be fresh immediately.
    t.assert(Cache.get('getWeather', { lat: 10 }) !== null, 'get returns data immediately after put');

    // Simulate TTL expiry by manually rewriting the timestamp to 4 hours ago.
    const raw = JSON.parse(ls.getItem('__app_cache'));
    const keys = Object.keys(raw);
    t.assert(keys.length === 1, 'exactly 1 cache entry in store');
    raw[keys[0]].ts = Date.now() - (4 * 3600 * 1000); // 4h ago → past 3h default TTL
    ls.setItem('__app_cache', JSON.stringify(raw));

    const expired = Cache.get('getWeather', { lat: 10 });
    t.assert(expired === null, 'get returns null after TTL has elapsed (entry expired)');
  });

  // 4. Custom TTL — override the default with a shorter TTL, then
  //    verify the entry expires accordingly.
  await tester.group('AppCache — custom TTL respected', (t) => {
    const ls = makeMockLocalStorage();
    const Cache = loadAppCacheInSandbox(ls);

    // Store with a 1-second TTL.
    Cache.put('getWeather', { lat: 20 }, { temp: 18 }, 1);

    // Immediately readable.
    t.assert(Cache.get('getWeather', { lat: 20 }) !== null, 'get returns data immediately after put with 1s TTL');

    // Manually advance the entry timestamp past the 1-second TTL.
    const raw = JSON.parse(ls.getItem('__app_cache'));
    const keys = Object.keys(raw);
    raw[keys[0]].ts = Date.now() - (2 * 1000); // 2s ago → past 1s TTL
    ls.setItem('__app_cache', JSON.stringify(raw));

    const expired = Cache.get('getWeather', { lat: 20 });
    t.assert(expired === null, 'get returns null after custom 1s TTL has elapsed');

    // A second entry with a very long TTL should still be available.
    Cache.put('getWeather', { lat: 30 }, { temp: 25 }, 99999);
    t.assert(Cache.get('getWeather', { lat: 30 }) !== null, 'entry with long TTL is still available');
  });

  // 5. has() — check existence without retrieving the full value.
  await tester.group('AppCache — has / not-has', (t) => {
    const ls = makeMockLocalStorage();
    const Cache = loadAppCacheInSandbox(ls);

    t.assert(Cache.has('getWeather', { lat: 50 }) === false, 'has returns false for never-stored key');

    Cache.put('getWeather', { lat: 50 }, 'stored');
    t.assert(Cache.has('getWeather', { lat: 50 }) === true, 'has returns true after put');

    // Expired entry → has returns false.
    const raw = JSON.parse(ls.getItem('__app_cache'));
    const keys = Object.keys(raw);
    raw[keys[0]].ts = Date.now() - (4 * 3600 * 1000);
    ls.setItem('__app_cache', JSON.stringify(raw));
    t.assert(Cache.has('getWeather', { lat: 50 }) === false, 'has returns false for expired entry');
  });

  // 6. delete() — remove a specific entry without affecting others.
  await tester.group('AppCache — delete specific entry', (t) => {
    const ls = makeMockLocalStorage();
    const Cache = loadAppCacheInSandbox(ls);

    Cache.put('methodA', { id: 1 }, 'dataA');
    Cache.put('methodB', { id: 2 }, 'dataB');

    t.assert(Cache.has('methodA', { id: 1 }) === true, 'methodA exists before delete');
    t.assert(Cache.has('methodB', { id: 2 }) === true, 'methodB exists before delete');

    Cache.delete('methodA', { id: 1 });

    t.assert(Cache.has('methodA', { id: 1 }) === false, 'methodA gone after delete');
    t.assert(Cache.has('methodB', { id: 2 }) === true, 'methodB still exists after delete (unaffected)');
  });

  // 7. clear() — wipe all cached entries.
  await tester.group('AppCache — clear all entries', (t) => {
    const ls = makeMockLocalStorage();
    const Cache = loadAppCacheInSandbox(ls);

    Cache.put('methodA', {}, 'dataA');
    Cache.put('methodB', {}, 'dataB');

    t.assert(ls._has('__app_cache') === true, 'cache key exists in localStorage before clear');

    Cache.clear();

    t.assert(ls._has('__app_cache') === false, 'cache key removed from localStorage after clear');
    t.assert(Cache.has('methodA', {}) === false, 'methodA gone after clear');
    t.assert(Cache.has('methodB', {}) === false, 'methodB gone after clear');
  });

  // 8. getTimestamp() — returns the epoch ms timestamp of when the
  //    entry was stored, or null for missing/expired entries.
  await tester.group('AppCache — getTimestamp behavior', (t) => {
    const ls = makeMockLocalStorage();
    const Cache = loadAppCacheInSandbox(ls);

    // Missing key → null.
    t.assert(Cache.getTimestamp('getWeather', { lat: 99 }) === null,
      'getTimestamp returns null for never-stored key');

    // Stored key → returns a number (the timestamp).
    const before = Date.now();
    Cache.put('getWeather', { lat: 99 }, 'data');
    const ts = Cache.getTimestamp('getWeather', { lat: 99 });
    t.assert(typeof ts === 'number', 'getTimestamp returns a number for a stored entry');
    t.assert(ts >= before && ts <= Date.now(),
      'getTimestamp is within the expected time window');

    // Expired entry → returns null (and cleans up the entry).
    const raw = JSON.parse(ls.getItem('__app_cache'));
    const keys = Object.keys(raw);
    raw[keys[0]].ts = Date.now() - (4 * 3600 * 1000);
    ls.setItem('__app_cache', JSON.stringify(raw));

    const expiredTs = Cache.getTimestamp('getWeather', { lat: 99 });
    t.assert(expiredTs === null, 'getTimestamp returns null for an expired entry');
    // The expired entry should also be cleaned up from the store.
    t.assert(Cache.has('getWeather', { lat: 99 }) === false,
      'expired entry cleaned up after getTimestamp checks it');
  });

  // 9. Cache key determinism — same method + params (different key
  //    order) should produce the same cache key.
  await tester.group('AppCache — cache key determinism (param order independence)', (t) => {
    const ls = makeMockLocalStorage();
    const Cache = loadAppCacheInSandbox(ls);

    Cache.put('getWeather', { lat: 40, lon: -3, name: 'Madrid' }, 'resultA');

    // Read with different key order — should still hit the same entry.
    const result = Cache.get('getWeather', { lon: -3, name: 'Madrid', lat: 40 });
    t.assert(result === 'resultA',
      'get with different param key order returns the same cached result (keys sorted deterministically)');
  });

  // 10. Null params — method-only calls (no params) should still
  //     cache and retrieve correctly.
  await tester.group('AppCache — null / undefined params', (t) => {
    const ls = makeMockLocalStorage();
    const Cache = loadAppCacheInSandbox(ls);

    Cache.put('getIpLocation', null, { ip: '1.2.3.4' });
    t.assert(Cache.get('getIpLocation', null) && Cache.get('getIpLocation', null).ip === '1.2.3.4',
      'get with null params returns the cached result (method-only key works)');

    // Different null-like values map to the same key.
    const resultB = Cache.get('getIpLocation', undefined);
    t.assert(resultB && resultB.ip === '1.2.3.4',
      'get with undefined params hits the same entry as null params (both serialise to same string)');
  });

  // 11. Overwrite existing entry — put() on an existing key replaces
  //     the value and updates the timestamp.
  await tester.group('AppCache — overwrite existing entry', (t) => {
    const ls = makeMockLocalStorage();
    const Cache = loadAppCacheInSandbox(ls);

    Cache.put('getWeather', { lat: 10 }, { temp: 15 });
    const ts1 = Cache.getTimestamp('getWeather', { lat: 10 });

    Cache.put('getWeather', { lat: 10 }, { temp: 25 });
    const result = Cache.get('getWeather', { lat: 10 });
    const ts2 = Cache.getTimestamp('getWeather', { lat: 10 });

    t.assert(result && result.temp === 25, 'overwritten entry contains the new value (temp=25)');
    t.assert(ts2 >= ts1, 'overwritten entry has a newer timestamp');
  });

  // 12. Quota exceeded — when localStorage.setItem throws, the cache
  //     should silently recover by clearing and retrying the write.
  //     A regression that drops the try/catch would throw to callers.
  await tester.group('AppCache — quota exceeded silently handled', (t) => {
    const ls = makeMockLocalStorage();
    // By default our mock works fine. We test the broken-LS path.
    const brokenLs = makeBrokenLocalStorage();
    const Cache = loadAppCacheInSandbox(brokenLs);

    let threw = false;
    try { Cache.put('getWeather', { lat: 1 }, 'data'); } catch (e) { threw = true; }
    t.assert(!threw, 'put on broken localStorage does not throw (try/catch around setItem)');

    let getResult;
    threw = false;
    try { getResult = Cache.get('getWeather', { lat: 1 }); } catch (e) { threw = true; }
    t.assert(!threw, 'get on broken localStorage does not throw');
    t.assert(getResult === null, 'get on broken localStorage returns null (no cached data)');
  });

  // 13. Corrupt data — malformed JSON in localStorage should be
  //     silently handled (returns empty store, not a thrown error).
  await tester.group('AppCache — corrupt localStorage data silently handled', (t) => {
    const ls = makeMockLocalStorage();
    // Seed the store with garbage JSON.
    ls.setItem('__app_cache', '{broken json{{{');

    const Cache = loadAppCacheInSandbox(ls);

    let result;
    let threw = false;
    try { result = Cache.get('getWeather', { lat: 1 }); } catch (e) { threw = true; }
    t.assert(!threw, 'get on corrupt localStorage data does not throw');
    t.assert(result === null, 'get on corrupt localStorage returns null');

    // A put after corrupt data should work (store gets reset).
    threw = false;
    try { Cache.put('getWeather', { lat: 1 }, 'fresh'); } catch (e) { threw = true; }
    t.assert(!threw, 'put after corrupt localStorage does not throw');
    t.assert(Cache.get('getWeather', { lat: 1 }) === 'fresh',
      'after put, get returns the fresh value (corrupt data was replaced)');
  });

  // 14. Multiple entries — independent method/param combos do not
  //     collide. Pins the key derivation algorithm.
  await tester.group('AppCache — multiple independent entries', (t) => {
    const ls = makeMockLocalStorage();
    const Cache = loadAppCacheInSandbox(ls);

    Cache.put('getCurrentWeather', { lat: 40.41, lon: -3.70 }, 'madrid-weather');
    Cache.put('reverseGeocode',  { lat: 40.41, lon: -3.70 }, 'Madrid, Spain');
    Cache.put('getCurrentWeather', { lat: 48.85, lon: 2.35 }, 'paris-weather');

    t.assert(Cache.get('getCurrentWeather', { lat: 40.41, lon: -3.70 }) === 'madrid-weather',
      'madrid weather entry is independent');
    t.assert(Cache.get('reverseGeocode', { lat: 40.41, lon: -3.70 }) === 'Madrid, Spain',
      'reverseGeocode entry for same coords is independent of weather entry');
    t.assert(Cache.get('getCurrentWeather', { lat: 48.85, lon: 2.35 }) === 'paris-weather',
      'paris weather entry is independent of madrid weather');
    t.assert(Cache.get('getCurrentWeather', { lat: 40.41, lon: 0 }) === null,
      'different coords return null (no key collision)');
  });

  // 15. Expired entry filtered in memory — _purgeExpired runs on every
  //     get() and filters out expired entries from the in-memory store.
  //     The expired entry is NOT returned, even though the raw localStorage
  //     still contains it (get() does not write back — that's intentional,
  //     batch cleanup happens on the next put()).
  await tester.group('AppCache — expired entry filtered on get(), not returned', (t) => {
    const ls = makeMockLocalStorage();
    const Cache = loadAppCacheInSandbox(ls);

    Cache.put('freshEntry',   {}, 'still-good');
    Cache.put('staleEntry',   {}, 'should-expire');

    // Manually expire the stale entry in localStorage.
    const raw = JSON.parse(ls.getItem('__app_cache'));
    raw['staleEntry::{}'].ts = Date.now() - (4 * 3600 * 1000); // 4h ago
    ls.setItem('__app_cache', JSON.stringify(raw));

    // Trigger a get on a DIFFERENT key — purges the stale one in memory
    // but does NOT write back to localStorage (intentional design).
    Cache.get('freshEntry', {});

    // BEHAVIOR: expired entries are NOT returned to callers.
    t.assert(Cache.has('staleEntry', {}) === false,
      'has() returns false for the stale entry (filtered in memory even though localStorage still has it)');
    t.assert(Cache.get('staleEntry', {}) === null,
      'get() returns null for the stale entry (_purgeExpired filtered it)');

    // RAW localStorage still has the stale entry (get() does not write back).
    const afterRaw = JSON.parse(ls.getItem('__app_cache'));
    t.assert(afterRaw['freshEntry::{}'] !== undefined,
      'fresh entry is still in raw localStorage');
    t.assert(afterRaw['staleEntry::{}'] !== undefined,
      'stale entry is STILL in raw localStorage (get() does not write back — batch cleanup happens on next put())');

    // After a put(), the stale entry IS cleaned up from raw localStorage too.
    Cache.put('freshEntry', {}, 'updated');
    const afterPutRaw = JSON.parse(ls.getItem('__app_cache'));
    t.assert(afterPutRaw['staleEntry::{}'] === undefined,
      'stale entry is purged from raw localStorage after a put() (write-back triggers _purgeExpired + _writeStore)');
  });

  // 15b. peek() — offline stale-read contract (offline-app proposal §0.2):
  //     returns the raw entry { data, ts, ttl } EVEN when expired, without
  //     purging or writing back — so cachedRpc's offline fallback can serve
  //     last-known data and render a "last synced X ago" hint.
  await tester.group('AppCache — peek() returns stale entries without purging', (t) => {
    const ls = makeMockLocalStorage();
    const Cache = loadAppCacheInSandbox(ls);

    Cache.put('freshEntry', {}, 'still-good');
    Cache.put('staleEntry', {}, 'should-expire');

    // Backdate the stale entry so its TTL (10800s default) has passed.
    const raw = JSON.parse(ls.getItem('__app_cache'));
    raw['staleEntry::{}'].ts = Date.now() - (4 * 3600 * 1000); // 4h ago
    ls.setItem('__app_cache', JSON.stringify(raw));

    // get() refuses the expired entry (in-memory purge)…
    t.assert(Cache.get('staleEntry', {}) === null,
      'get() still returns null for the expired entry');

    // …but peek() re-reads raw localStorage where the entry still lives.
    const stale = Cache.peek('staleEntry', {});
    t.assert(stale !== null, 'peek() finds the expired entry (still in raw localStorage)');
    t.assert(stale.data === 'should-expire', 'peek() returns the last-known data');
    t.assert(typeof stale.ts === 'number' && typeof stale.ttl === 'number',
      'peek() returns ts + ttl for the stale hint');
    t.assert(stale.ttl === 10800, 'peek() reports the entry ttl');

    // Fresh entries peek too; missing keys return null.
    const fresh = Cache.peek('freshEntry', {});
    t.assert(fresh !== null && fresh.data === 'still-good', 'peek() returns fresh entries as well');
    t.assert(Cache.peek('missingKey', {}) === null, 'peek() returns null for unknown keys');

    // peek() never writes back — raw localStorage still has the expired entry.
    const afterRaw = JSON.parse(ls.getItem('__app_cache'));
    t.assert(afterRaw['staleEntry::{}'] !== undefined,
      'peek() does not purge/write back (entry survives for the offline fallback)');
  });

  // 15b-ii. peek() telemetry is DEBUG-ONLY. peek() is a probe, not cache
  //     traffic: the offline readiness card peeks every trip location twice on
  //     every paint, so logging probes by default buried the real HIT/MISS/
  //     STORE lines under hundreds of identical "(peek)" lines (user report:
  //     console spamming). Probes speak only when the shared
  //     window.__cacheLogEnabled switch is on — the flag cachedRpc already uses.
  await tester.group('AppCache — peek() telemetry is debug-gated', (t) => {
    const ls = makeMockLocalStorage();
    const lines = [];
    const ctx = require('vm').createContext({
      window: { localStorage: ls, __bootLog: (tag, msg) => lines.push(tag + ' ' + msg) },
      Date: Date,
      console: console,
      setTimeout: setTimeout,
      clearTimeout: clearTimeout
    });
    require('vm').runInContext(fs.readFileSync(path.join(__dirname, 'app-cache.mjs'), 'utf8'), ctx);
    const Cache = ctx.window.AppCache;

    Cache.peek('getWeatherForecast', { lat: 1 });
    Cache.peek('getCurrentWeather', { lat: 1 });
    t.assert(lines.length === 0,
      'peek() emits nothing while __cacheLogEnabled is off (got ' + lines.length + ' line(s))');

    Cache.put('getCurrentWeather', { lat: 2 }, 'sunny');
    t.assert(lines.some((l) => l.indexOf('STORE') >= 0),
      'real cache traffic still logs (put emits STORE)');

    ctx.window.__cacheLogEnabled = true;
    const before = lines.length;
    Cache.peek('getWeatherForecast', { lat: 1 });
    t.assert(lines.length === before + 1 && lines[lines.length - 1].indexOf('(peek)') >= 0,
      'with the debug switch on a probe miss logs its (peek) line again');
  });

  // 15c. Per-user scoping (offline-app §4.2) — scopeToUser prefixes keys
  //     with a hash so user switches never collide; clear()/clearScope reset
  //     to fail-closed (unscoped).
  await tester.group('AppCache — per-user scope isolates entries + resets on clear', (t) => {
    const ls = makeMockLocalStorage();
    const Cache = loadAppCacheInSandbox(ls);

    t.assert(Cache.isUserScoped() === false, 'no scope until scopeToUser');
    Cache.scopeToUser('alice@example.com');
    t.assert(Cache.isUserScoped() === true, 'scope active after scopeToUser');

    Cache.put('getGearData', { trip: 1 }, { user: 'alice', gear: 'tent' }, 21600);
    Cache.put('getCurrentWeather', { lat: 40 }, { temp: 20 }, 21600);

    // The raw store must NOT contain the raw email (PII-free keys).
    const raw1 = JSON.parse(ls.getItem('__app_cache'));
    t.assert(Object.keys(raw1).every((k) => k.indexOf('alice@example.com') === -1),
      'no raw email in cache keys (hash prefix only)');
    t.assert(Object.keys(raw1).some((k) => /getGearData::u[0-9a-f]+::/.test(k)),
      'private entries live under a per-user hash prefix');

    // Same method+params under a different scope → different key (isolation).
    Cache.scopeToUser('bob@example.com');
    t.assert(Cache.get('getGearData', { trip: 1 }) === null,
      'user B does not see user A\'s scoped entry');

    // clear() wipes everything AND resets the scope (fail-closed).
    Cache.clear();
    t.assert(Cache.isUserScoped() === false, 'clear() resets the scope (fail-closed)');
    t.assert(Cache.get('getCurrentWeather', { lat: 40 }) === null, 'clear() wipes all entries');
  });

  // 16. invalidateMethod() — deterministic mutation invalidation.
  await tester.group('AppCache — invalidateMethod removes every entry for a method', (t) => {
    const ls = makeMockLocalStorage();
    const Cache = loadAppCacheInSandbox(ls);

    Cache.put('getCurrentWeather', { lat: 1 }, 'w1');
    Cache.put('getCurrentWeather', { lat: 2 }, 'w2');
    Cache.put('reverseGeocode', { lat: 1 }, 'r1');

    const removed = Cache.invalidateMethod('getCurrentWeather');
    t.assert(removed === 2, 'invalidateMethod returns the number of removed entries (2)');
    t.assert(Cache.has('getCurrentWeather', { lat: 1 }) === false, 'weather entry 1 gone');
    t.assert(Cache.has('getCurrentWeather', { lat: 2 }) === false, 'weather entry 2 gone');
    t.assert(Cache.has('reverseGeocode', { lat: 1 }) === true, 'other method unaffected by invalidation');
    t.assert(Cache.invalidateMethod('neverCachedMethod') === 0,
      'invalidateMethod returns 0 when no entries match');
  });

  // 17. Bounded size — MAX_ENTRIES LRU-ish eviction (oldest ts first).
  await tester.group('AppCache — bounded size eviction (oldest by ts)', (t) => {
    const ls = makeMockLocalStorage();
    const Cache = loadAppCacheInSandbox(ls);

    for (let i = 0; i < 201; i++) {
      Cache.put('bulk', { i: i }, 'v' + i);
    }
    const raw = JSON.parse(ls.getItem('__app_cache'));
    t.assert(Object.keys(raw).length <= 200, 'cache stays bounded (<= 200 entries) after 201 puts');

    // Backdate the first surviving entry so eviction deterministically targets it.
    const keys = Object.keys(raw);
    const oldestKey = keys[0];
    raw[oldestKey].ts = 1;
    ls.setItem('__app_cache', JSON.stringify(raw));

    Cache.put('bulk', { i: 999 }, 'fresh');
    const raw2 = JSON.parse(ls.getItem('__app_cache'));
    t.assert(raw2[oldestKey] === undefined, 'oldest (backdated) entry evicted on the next put');
    t.assert(Object.keys(raw2).length <= 200, 'store still bounded after eviction');
    t.assert(raw2['bulk::' + JSON.stringify({ i: 999 })] !== undefined, 'newest entry survives');
  });

  // 18. window.AppCache is exposed.
  await tester.group('AppCache — window.AppCache is exposed', (t) => {
    const ls = makeMockLocalStorage();
    const ctx = require('vm').createContext({
      window: {},
      localStorage: ls,
      Date: Date,
      console: console
    });
    require('vm').runInContext(fs.readFileSync(path.join(__dirname, 'app-cache.mjs'), 'utf8'), ctx);

    t.assert(ctx.window.AppCache !== undefined, 'window.AppCache is set after IIFE runs');
    t.assert(typeof ctx.window.AppCache.get === 'function', 'window.AppCache.get is a function');
    t.assert(typeof ctx.window.AppCache.put === 'function', 'window.AppCache.put is a function');
    t.assert(typeof ctx.window.AppCache.has === 'function', 'window.AppCache.has is a function');
    t.assert(typeof ctx.window.AppCache.delete === 'function', 'window.AppCache.delete is a function');
    t.assert(typeof ctx.window.AppCache.clear === 'function', 'window.AppCache.clear is a function');
    t.assert(typeof ctx.window.AppCache.getTimestamp === 'function', 'window.AppCache.getTimestamp is a function');
    t.assert(typeof ctx.window.AppCache.invalidateMethod === 'function', 'window.AppCache.invalidateMethod is a function');
    t.assert(typeof ctx.window.AppCache.peek === 'function', 'window.AppCache.peek is a function');
    t.assert(typeof ctx.window.AppCache.stats === 'function', 'window.AppCache.stats is a function');
  });

  // 19. stats() — read-only inventory for the Preferences "Cached data"
  //     sub-panel: per-method buckets, byte totals, expiry-aware, and it
  //     must NEVER write (a probe does not mutate the store it measures).
  await tester.group('AppCache — stats() read-only inventory', (t) => {
    const ls = makeMockLocalStorage();
    const Cache = loadAppCacheInSandbox(ls);

    t.assert(typeof Cache.stats === 'function', 'stats() is exposed on the cache');

    const empty = Cache.stats();
    t.assert(empty.entries === 0 && empty.bytes === 0, 'empty store reports zero entries/bytes');
    t.assert(Object.keys(empty.methods).length === 0, 'empty store reports no method buckets');

    Cache.put('getCurrentWeather', { lat: 1 }, 'sunny');
    Cache.put('getCurrentWeather', { lat: 2 }, 'rainy');
    Cache.put('getTripDraft', 'active', { title: 'x'.repeat(500) });
    const stats = Cache.stats();
    t.assert(stats.entries === 3, 'stats counts every live entry (got ' + stats.entries + ')');
    t.assert(stats.methods.getCurrentWeather && stats.methods.getCurrentWeather.entries === 2,
      'per-method bucket counts its entries');
    t.assert(stats.methods.getTripDraft && stats.methods.getTripDraft.entries === 1,
      'each method gets its own bucket');
    t.assert(stats.bytes > 0 && stats.methods.getCurrentWeather.bytes > 0
      && stats.methods.getTripDraft.bytes > 0,
      'bytes are attributed per method');
    t.assert(stats.bytes === stats.methods.getCurrentWeather.bytes + stats.methods.getTripDraft.bytes,
      'total bytes equal the sum of the method buckets');

    // The per-method key version suffix (::vN) must never leak into the
    // bucket name — the UI groups by method, not by key.
    Cache.put('getAstroEventsData', {}, ['eclipse']);
    const v = Cache.stats();
    t.assert(v.methods.getAstroEventsData && v.methods.getAstroEventsData.entries === 1
      && !v.methods['getAstroEventsData::v4'],
      'the ::vN key suffix never leaks into the method bucket');

    // Expired entries are excluded (same purge rule as get()).
    const raw = JSON.parse(ls.getItem('__app_cache'));
    const expKey = Object.keys(raw).find((k) => k.indexOf('getCurrentWeather') === 0 && raw[k].ttl !== undefined);
    raw[expKey].ts = 1;
    raw[expKey].ttl = 1; // stored a century ago, ttl 1s → expired
    ls.setItem('__app_cache', JSON.stringify(raw));
    const after = Cache.stats();
    t.assert(after.entries === v.entries - 1,
      'expired entry excluded from the inventory (got ' + after.entries + ', want ' + (v.entries - 1) + ')');

    // Read-only: the probe leaves the persisted store byte-identical.
    const before = ls.getItem('__app_cache');
    Cache.stats();
    t.assert(ls.getItem('__app_cache') === before, 'stats() never writes to localStorage');

    // Bytes = the UTF-16 localStorage footprint (2 bytes per code unit).
    const ls2 = makeMockLocalStorage();
    const C2 = loadAppCacheInSandbox(ls2);
    C2.put('m1', {}, 'ab');
    const s2 = C2.stats();
    const rawEntry = JSON.parse(ls2.getItem('__app_cache'))['m1::{}'];
    t.assert(s2.bytes === JSON.stringify(rawEntry).length * 2,
      'bytes report the UTF-16 localStorage footprint');
  });

  // 16b. A read hands out a COPY of the stored value. The parsed store is kept
  //     in memory (`_readStore` re-parses only when the raw string changes), so
  //     the object a caller receives must not be the one inside the cache: a
  //     stamped `_fetchedAt` or a stray edit would otherwise live in the store
  //     and be written to disk by the next put().
  await tester.group('AppCache — reads hand out a copy, not the stored object', (t) => {
    const ls = makeMockLocalStorage();
    const Cache = loadAppCacheInSandbox(ls);

    Cache.put('getCurrentWeather', { lat: 1, lon: 2 }, { temp: 21 });
    const first = Cache.get('getCurrentWeather', { lat: 1, lon: 2 });
    first._fetchedAt = 1234;
    first.temp = 99;

    const second = Cache.get('getCurrentWeather', { lat: 1, lon: 2 });
    t.assert(second !== first, 'each read is its own object');
    t.assert(second.temp === 21, 'a caller’s edit does not reach the cache');
    t.assert(second._fetchedAt === undefined, 'nor does a stamp it adds');

    const peeked = Cache.peek('getCurrentWeather', { lat: 1, lon: 2 });
    peeked.data.temp = 5;
    t.assert(Cache.get('getCurrentWeather', { lat: 1, lon: 2 }).temp === 21, 'peek hands out a copy too');

    // An array payload is copied as well (a `.push` must not grow the cache).
    Cache.put('m', {}, ['a', 'b']);
    Cache.get('m', {}).push('c');
    t.assert(Cache.get('m', {}).length === 2, 'an array payload is copied, not shared');
  });

  // 17. File-level parse guard — catches orphan-`}` / invalid syntax
  //     regressions that would blank the page with no console signature.
  await tester.group('AppCache — app-cache.mjs parses cleanly', (t) => {
    const src = fs.readFileSync(path.join(__dirname, 'app-cache.mjs'), 'utf8');
    let parseOk = true;
    let parseErr = null;
    try { new Function(src); } catch (e) { parseOk = false; parseErr = e.message; }
    t.assert(parseOk,
      'app-cache.mjs parses via new Function() — caught orphan-`}` regressions. Error: ' + (parseErr || 'none'));
  });

  return tester.report();
}

runTests().then(ok => process.exit(ok ? 0 : 1));
