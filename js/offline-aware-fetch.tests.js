/**
 * js/offline-aware-fetch.tests.js — PR-R1.10 task 2
 * ─────────────────────────────────────────────────────────────────────────
 * Unit tests for the offline-aware fetch wrapper. Uses the same SimpleTester
 * + ESM `await import()` pattern as js/api.service.tests.js (the module under
 * test is ESM; the test file stays CJS).
 *
 * Covers:
 *   1. Passthrough guarantee — no monitor → exact fetch passthrough
 *      (resolve value + network-error identity preserved).
 *   2. OFFLINE short-circuit — monitor reports offline → stable OFFLINE
 *      error, fetch never called.
 *   3. Degraded idempotent read retry — bounded jittered backoff, succeeds
 *      on a later attempt.
 *   4. Degraded read exhausted — throws NETWORK after MAX_ATTEMPTS.
 *   5. Writes never retried — degraded POST = single attempt, NETWORK.
 *   6. Online single attempt — no retry budget for reads, NETWORK on failure.
 *   7. AbortError → TIMEOUT code, never retried.
 *   8. reportError() receives the correct stable codes.
 *   9. jitteredDelay stays within [50%, 100%] of the exponential cap.
 *
 * Test seams: `_setMonitorForTest`, `_setSleepForTest`, `_resetForTest`.
 */

'use strict';

const path = require('path');
const moduleUrl = 'file://' + path.join(__dirname, 'offline-aware-fetch.mjs');

let offlineAwareFetch;
let jitteredDelay;
let OFFLINE_CODES;
let _setMonitorForTest;
let _setSleepForTest;
let _resetForTest;

class SimpleTester {
  constructor() {
    this.passed = 0;
    this.failed = 0;
    this.failures = [];
  }

  async group(name, fn) {
    console.log(`\n${name}`);
    const t = new SimpleTester();
    await Promise.resolve(fn(t)).then(() => {
      this.passed += t.passed;
      this.failed += t.failed;
      this.failures.push(...t.failures);
    });
  }

  assert(cond, msg) {
    if (cond) { this.passed++; }
    else { this.failed++; this.failures.push(msg); console.log(`  ✗ ${msg}`); }
  }

  async assertThrows(fn, predicate, msg) {
    try { await fn(); }
    catch (err) {
      const ok = predicate(err);
      if (ok) { this.passed++; return; }
      this.failed++; this.failures.push(`${msg} (got error "${err && err.message}", did not match predicate)`);
      console.log(`  ✗ ${msg} (got error "${err && err.message}", did not match predicate)`);
      return;
    }
    this.failed++; this.failures.push(`${msg} (no error thrown)`);
    console.log(`  ✗ ${msg} (no error thrown)`);
  }

  async assertResolves(fn, predicate, msg) {
    try {
      const value = await fn();
      const ok = predicate(value);
      if (ok) { this.passed++; return; }
      this.failed++; this.failures.push(`${msg} (got ${JSON.stringify(value)})`);
      console.log(`  ✗ ${msg} (got ${JSON.stringify(value)})`);
    } catch (err) {
      this.failed++; this.failures.push(`${msg} (rejected with "${err && err.message}")`);
      console.log(`  ✗ ${msg} (rejected with "${err && err.message}")`);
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

// Fetch-mock helpers (mirror js/api.service.tests.js)
const realFetch = globalThis.fetch;
let fetchCallCount = 0;
let fetchLog = [];

function setMockFetch(impl) {
  fetchCallCount = 0;
  fetchLog = [];
  globalThis.fetch = async (url, options) => {
    fetchCallCount++;
    fetchLog.push({ url, method: options && options.method });
    return impl(url, options);
  };
}

function restoreFetch() { globalThis.fetch = realFetch; }

function makeMonitor(status, reportCalls) {
  return {
    getStatus: () => status,
    reportError: (dto) => reportCalls.push(dto),
  };
}

(async () => {
  const mod = await import(moduleUrl);
  offlineAwareFetch = mod.offlineAwareFetch;
  jitteredDelay = mod.jitteredDelay;
  OFFLINE_CODES = mod.OFFLINE_CODES;
  _setMonitorForTest = mod._setMonitorForTest;
  _setSleepForTest = mod._setSleepForTest;
  _resetForTest = mod._resetForTest;

  const tester = new SimpleTester();
  const okJson = (body) => Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(body) });

  // 1. Passthrough guarantee — no monitor ──────────────────────────────
  await tester.group('passthrough with no monitor', async (t) => {
    _resetForTest();
    setMockFetch(() => okJson({ ok: true }));
    await t.assertResolves(
      () => offlineAwareFetch('/api/x', { method: 'GET' }),
      (r) => r && r.status === 200,
      'no monitor → resolves with the fetch response'
    );
    restoreFetch();

    _resetForTest();
    const networkError = new TypeError('Failed to fetch');
    setMockFetch(() => { throw networkError; });
    await t.assertThrows(
      () => offlineAwareFetch('/api/x', { method: 'GET' }),
      (err) => err === networkError,
      'no monitor → rethrows the exact fetch error (identity preserved)'
    );
    restoreFetch();
  });

  // 2. OFFLINE short-circuit ───────────────────────────────────────────
  await tester.group('OFFLINE short-circuit', async (t) => {
    _resetForTest();
    const reports = [];
    _setMonitorForTest(makeMonitor('offline', reports));
    setMockFetch(() => okJson({ ok: true }));
    await t.assertThrows(
      () => offlineAwareFetch('/api/x', { method: 'GET' }),
      (err) => err.code === OFFLINE_CODES.OFFLINE && err instanceof Error,
      'offline → throws stable OFFLINE error'
    );
    t.assert(fetchCallCount === 0, 'offline → fetch never called');
    t.assert(reports.some(r => r.code === 'OFFLINE'), 'offline → reportError received OFFLINE code');
    restoreFetch();
  });

  // 3. Degraded read retry succeeds on a later attempt ─────────────────
  await tester.group('degraded read retry', async (t) => {
    _resetForTest();
    const reports = [];
    _setMonitorForTest(makeMonitor('degraded', reports));
    let attempts = 0;
    const sleepCalls = [];
    _setSleepForTest(async (ms) => { sleepCalls.push(ms); });
    setMockFetch(() => {
      attempts++;
      if (attempts < 3) throw new TypeError('Failed to fetch');
      return okJson({ ok: true });
    });
    await t.assertResolves(
      () => offlineAwareFetch('/api/x', { method: 'GET' }),
      (r) => r && r.status === 200,
      'degraded GET → succeeds after retries'
    );
    t.assert(attempts === 3, 'degraded GET → exactly 3 fetch attempts');
    t.assert(sleepCalls.length === 2, 'degraded GET → 2 backoff sleeps between attempts');
    restoreFetch();
  });

  // 4. Degraded read exhausted → NETWORK ───────────────────────────────
  await tester.group('degraded read exhausted', async (t) => {
    _resetForTest();
    const reports = [];
    _setMonitorForTest(makeMonitor('degraded', reports));
    _setSleepForTest(async () => {});
    setMockFetch(() => { throw new TypeError('Failed to fetch'); });
    await t.assertThrows(
      () => offlineAwareFetch('/api/x', { method: 'GET' }),
      (err) => err.code === OFFLINE_CODES.NETWORK,
      'degraded GET all-fail → throws NETWORK'
    );
    t.assert(fetchCallCount === 3, 'degraded GET all-fail → exactly 3 attempts (bounded)');
    t.assert(reports.some(r => r.code === 'NETWORK'), 'degraded GET all-fail → reportError NETWORK');
    restoreFetch();
  });

  // 5. Writes never retried ────────────────────────────────────────────
  await tester.group('writes never retried', async (t) => {
    _resetForTest();
    const reports = [];
    _setMonitorForTest(makeMonitor('degraded', reports));
    _setSleepForTest(async () => {});
    setMockFetch(() => { throw new TypeError('Failed to fetch'); });
    await t.assertThrows(
      () => offlineAwareFetch('/api/x', { method: 'POST' }),
      (err) => err.code === OFFLINE_CODES.NETWORK,
      'degraded POST all-fail → NETWORK'
    );
    t.assert(fetchCallCount === 1, 'degraded POST → exactly 1 attempt (never retried)');
    restoreFetch();
  });

  // 6. Online single attempt ───────────────────────────────────────────
  await tester.group('online single attempt', async (t) => {
    _resetForTest();
    _setMonitorForTest(makeMonitor('online', []));
    setMockFetch(() => { throw new TypeError('Failed to fetch'); });
    await t.assertThrows(
      () => offlineAwareFetch('/api/x', { method: 'GET' }),
      (err) => err.code === OFFLINE_CODES.NETWORK,
      'online GET failure → NETWORK'
    );
    t.assert(fetchCallCount === 1, 'online GET → exactly 1 attempt (no retry budget)');
    restoreFetch();
  });

  // 7. AbortError → TIMEOUT ────────────────────────────────────────────
  await tester.group('timeout mapping', async (t) => {
    _resetForTest();
    const reports = [];
    _setMonitorForTest(makeMonitor('degraded', reports));
    _setSleepForTest(async () => {});
    let attempts = 0;
    setMockFetch(() => {
      attempts++;
      const abortErr = new DOMException('The operation was aborted.', 'AbortError');
      throw abortErr;
    });
    await t.assertThrows(
      () => offlineAwareFetch('/api/x', { method: 'GET' }),
      (err) => err.code === OFFLINE_CODES.TIMEOUT,
      'AbortError → TIMEOUT code'
    );
    t.assert(attempts === 1, 'AbortError → never retried (single attempt)');
    t.assert(reports.some(r => r.code === 'TIMEOUT'), 'AbortError → reportError TIMEOUT');
    restoreFetch();
  });

  // 8. jitteredDelay bounds ────────────────────────────────────────────
  await tester.group('jitteredDelay bounds', async (t) => {
    for (let attempt = 0; attempt < 5; attempt++) {
      const d = jitteredDelay(attempt, 1000);
      const exponential = Math.min(Math.pow(2, attempt), 8) * 1000;
      t.assert(d >= Math.floor(exponential * 0.5) && d <= exponential,
        `attempt ${attempt}: delay ${d} within [50%, 100%] of ${exponential}`);
    }
  });

  // 9. Stable codes propagate through the real api.service rpc() path ──
  // Node caches ESM modules per resolved file URL, so the api.service.mjs
  // import below shares the same offline-aware-fetch.mjs instance as the
  // wrapper under test — `_setMonitorForTest` therefore controls the
  // wrapper inside `rpc()` too. Proves the OFFLINE/NETWORK codes survive
  // rpc()'s re-wrapping to the caller (the contract UI surfaces depend on).
  await tester.group('codes propagate through rpc()', async (t) => {
    const apiMod = await import('file://' + path.join(__dirname, 'api.service.mjs'));

    // OFFLINE short-circuit inside rpc() (code set before the fetch).
    _resetForTest();
    _setMonitorForTest(makeMonitor('offline', []));
    await t.assertThrows(
      () => apiMod.rpc('some.method'),
      (err) => err.code === OFFLINE_CODES.OFFLINE,
      'rpc() while offline → OFFLINE code reaches the caller'
    );

    // NETWORK code from the wrapper survives rpc() rethrow (not TIMEOUT/OFFLINE).
    _resetForTest();
    _setMonitorForTest(makeMonitor('online', []));
    setMockFetch(() => { throw new TypeError('Failed to fetch'); });
    await t.assertThrows(
      () => apiMod.rpc('some.method'),
      (err) => err.code === OFFLINE_CODES.NETWORK,
      'rpc() network failure → NETWORK code reaches the caller'
    );
    restoreFetch();

    // TIMEOUT rewrap: wrapper AbortError → rpc() wraps with its own TIMEOUT code.
    _resetForTest();
    _setMonitorForTest(makeMonitor('online', []));
    setMockFetch(() => { const e = new DOMException('aborted', 'AbortError'); throw e; });
    await t.assertThrows(
      () => apiMod.rpc('some.method'),
      (err) => err.code === OFFLINE_CODES.TIMEOUT,
      'rpc() abort → TIMEOUT code reaches the caller'
    );
    restoreFetch();
  });

  _resetForTest();
  restoreFetch();
  const ok = tester.report();
  process.exit(ok ? 0 : 1);
})();
