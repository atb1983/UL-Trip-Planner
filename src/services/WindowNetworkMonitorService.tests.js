/**
 * src/services/WindowNetworkMonitorService.tests.js
 * ─────────────────────────────────────────────────────────────────────────
 * Phase 65: vm-context tests for the network-tracking singleton.
 * Mirrors src/auth/Login.tests.js + js/Component_Inspiration.tests.js patterns:
 *   1. Read the .mjs source verbatim.
 *   2. Strip ESM `export` statements so vm.runInContext can execute the
 *      body as classic-script, then append a line exposing the module's
 *      singleton to the sandbox (the service no longer attaches
 *      `window.NetworkMonitor` — it is a plain ESM export now).
 *   3. Run in a vm sandbox with mock globals: window.fetch (controllable
 *      body size + simulated async clone), navigator.connection, document,
 *      Storage.network, setInterval, setTimeout, addEventListener.
 *   4. Probe the singleton via the sandbox's `window.__testNetworkMonitor`.
 *
 * Each `it(name, fn)` either succeeds (✅ counts up) or throws (❌ counts
 * up + dumps message). Final process.exit(failed > 0 ? 1 : 0) breaks the
 * `&& node X.tests.js` chain on regression so the test suite errors fast.
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const SERVICE_PATH = path.resolve(__dirname, 'WindowNetworkMonitorService.mjs');
const SERVICE_SRC = fs.readFileSync(SERVICE_PATH, 'utf8');
// vm can't execute ESM `export` as classic-script — strip both forms, then
// append an explicit binding so the test can reach the module-scoped
// singleton (the service no longer writes `window.NetworkMonitor`).
const SCRIPT_FOR_VM = SERVICE_SRC
  .replace(/^export default NetworkMonitor;\s*$/m, '/* export stripped */')
  .replace(/^export\s*\{\s*NetworkMonitor\s*\};\s*$/m, '/* export stripped */')
  + '\nwindow.__testNetworkMonitor = NetworkMonitor;';

let passed = 0;
let failed = 0;

function it(name, fn) {
  try {
    fn();
    console.log('  ✅ ' + name);
    passed++;
  } catch (e) {
    console.error('  ❌ ' + name + ': ' + (e && e.message ? e.message : String(e)));
    failed++;
  }
}

async function itAsync(name, fn) {
  try {
    await fn();
    console.log('  ✅ ' + name);
    passed++;
  } catch (e) {
    console.error('  ❌ ' + name + ': ' + (e && e.message ? e.message : String(e)));
    failed++;
  }
}

function assert(cond, msg) { if (!cond) throw new Error(msg || 'assertion failed'); }

function makeSandbox(opts) {
  const o = opts || {};
  const state = {
    storageMode: { allowMobileData: true },
    storageCache: { downBytes: 0, upBytes: 0, requestCount: 0, lastServerSyncAt: 0 },
    fetchResolvedAt: 0,
    wrapStartedAt: 0,
  };

  // Mock fetch — returns Promise<{clone(): {arrayBuffer()}, status}>
  // The clone().arrayBuffer() resolves on process.nextTick so the
  // wrapped fetch resolves immediately (preserving TTFB) and the byte
  // count happens after the synchronous return. Tests use this to
  // verify the ASYNC clone semantics.
  const mockFetch = function (input, init) {
    state.wrapStartedAt = Date.now();
    const body = new ArrayBuffer(o.fetchBodyBytes || 1024);
    return Promise.resolve({
      status: 200,
      clone: function () {
        return {
          arrayBuffer: function () {
            return new Promise(resolve => {
              setImmediate(() => {
                state.fetchResolvedAt = Date.now();
                resolve(body);
              });
            });
          },
        };
      },
    });
  };

  const sandbox = {
    console: { log: () => {}, warn: () => {}, error: () => {}, info: () => {}, debug: () => {} },
    console,
    performance: { now: () => Date.now() },
    Date,
    ArrayBuffer,
    Blob: global.Blob,
    Promise,
    JSON,
    Math,
    Error,
    navigator: {
      connection: { type: o.connectionType || 'wifi', effectiveType: o.effectiveType || '4g' },
      sendBeacon: function () { return true; },
    },
    fetch: mockFetch,
    setInterval: function () { return 1; }, // mock — tests drive broadcasts manually
    clearInterval: function () { },
    setTimeout: function (fn, ms) { if (typeof fn === 'function') fn(); return 0; },
    clearTimeout: function () { },
    addEventListener: function () { },
    removeEventListener: function () { },
    document: { readyState: 'complete', addEventListener: function () { }, visibilityState: 'visible' },
    // This mocks `Storage.network`, which is `makeStorageProxy('network')` in
    // src/utils/Storage.html — NOT a wrapper over the monitor itself. That
    // proxy is a thin localStorage adapter: a `set*` verb writes
    // `localStorage.setItem(key, String(value))` and any read verb returns the
    // RAW `getItem` string. So `network.mode` holds a STRING, and the service's
    // own `JSON.stringify` on save / `JSON.parse` on load are what make the
    // round-trip work — they are not redundancy to be tidied away.
    //
    // The mock used to JSON-round-trip both ends instead, which modelled a
    // different storage layer and made the persistence assertions fail on a
    // service that persists correctly. A mock that does not match its real
    // counterpart tests the mock.
    Storage: {
      network: {
        getMode: function () { return state.storageMode; },
        setMode: function (v) { state.storageMode = String(v); },
        getAlltimeServerCache: function () { return state.storageCache; },
        setAlltimeServerCache: function (v) { state.storageCache = String(v); },
      },
    },
  };
  sandbox.globalThis = sandbox;
  sandbox.window = sandbox;
  sandbox.__testState = state;
  vm.createContext(sandbox);
  vm.runInContext(SCRIPT_FOR_VM, sandbox);
  return sandbox;
}

async function waitForClone(ms) { return new Promise(r => setTimeout(r, ms || 30)); }

(async function run() {
  console.log('src/services/WindowNetworkMonitorService.tests.js — running 13 test blocks\n');

  // 1. Singleton surface
  await new Promise(resolve => setImmediate(resolve));
  {
    const sb = makeSandbox();
    it('Service exports NetworkMonitor singleton with required surface', () => {
      const Nm = sb.window.__testNetworkMonitor;
      assert(Nm, 'NetworkMonitor must exist on window');
      assert(typeof Nm.start === 'function', 'start() missing');
      assert(typeof Nm.stop === 'function', 'stop() missing');
      assert(typeof Nm.getMode === 'function', 'getMode() missing');
      assert(typeof Nm.setMode === 'function', 'setMode() missing');
      assert(typeof Nm.onUpdate === 'function', 'onUpdate() missing');
      assert(typeof Nm.getSnapshot === 'function', 'getSnapshot() missing');
      assert(typeof Nm.resetSession === 'function', 'resetSession() missing');
      assert(typeof Nm.isCellular === 'function', 'isCellular() missing');
      assert(typeof Nm.fetchAlltimeFromServer === 'function', 'fetchAlltimeFromServer() missing');
      assert(Nm.NETWORK_GATED_CODE === 'NETWORK_GATED', 'NETWORK_GATED_CODE constant');
    });
  }

  // 2. start() installs fetch hook + stop() restores it.
  // The service auto-boots on script load when document.readyState !== 'loading',
  // so the test must call stop() first to undo the auto-boot wrap, capture
  // the un-wrapped fetch, then start() afresh so the assertion has a clean
  // before/after to compare against.
  {
    const sb = makeSandbox();
    sb.window.__testNetworkMonitor.stop();
    const originalFetch = sb.window.fetch;
    sb.window.__testNetworkMonitor.start();
    it('start() wraps window.fetch', () => {
      assert(sb.window.fetch !== originalFetch, 'fetch should be wrapped');
    });
    sb.window.__testNetworkMonitor.stop();
    it('stop() restores original window.fetch', () => {
      assert(sb.window.fetch === originalFetch, 'fetch should be restored');
    });
  }

  // 3. Mode gate: allowMobileData=false + cellular=true → reject with NETWORK_GATED
  {
    const sb = makeSandbox({ connectionType: 'cellular' });
    sb.window.__testNetworkMonitor.start();
    sb.window.__testNetworkMonitor.setMode({ allowMobileData: false });
    itAsync('Cellular + allowMobileData=false → reject with NETWORK_GATED', async () => {
      let rejected = false;
      let code = null;
      try { await sb.window.fetch('https://example.com/data'); }
      catch (e) { rejected = true; code = e && e.code; }
      assert(rejected, 'fetch should reject');
      assert(code === 'NETWORK_GATED', 'expected NETWORK_GATED code, got ' + code);
    });
    sb.window.__testNetworkMonitor.stop();
  }

  // 4. Mode gate allowment: cellular false (WiFi) → passes through
  {
    const sb = makeSandbox({ connectionType: 'wifi' });
    sb.window.__testNetworkMonitor.start();
    sb.window.__testNetworkMonitor.setMode({ allowMobileData: false });
    itAsync('WiFi + allowMobileData=false → fetch passes through', async () => {
      const r = await sb.window.fetch('https://example.com/data');
      assert(r && r.status === 200, 'fetch should resolve');
    });
    sb.window.__testNetworkMonitor.stop();
  }

  // 5. Async clone × TTFB preservation — wrapped fetch returns immediately
  {
    const sb = makeSandbox({ fetchBodyBytes: 2048 });
    sb.window.__testNetworkMonitor.start();
    itAsync('Async clone preserves TTFB — wrapped fetch returns immediately', async () => {
      const t0 = Date.now();
      await sb.window.fetch('https://example.com/data');
      const t1 = Date.now();
      // clone().arrayBuffer() is mock-resolved on setImmediate; the
      // wrapped fetch should complete well under 50ms (TTFB preserved).
      assert(t1 - t0 < 50, 'wrapped fetch took ' + (t1 - t0) + 'ms (TTFB-regression!)');
    });
    itAsync('Bytes accumulate to session.downBytes after async clone settles', async () => {
      await waitForClone(40);
      const snap = sb.window.__testNetworkMonitor.getSnapshot();
      assert(snap.sessionDownBytes === 2048, 'expected 2048, got ' + snap.sessionDownBytes);
      assert(snap.sessionRequestCount === 1, 'expected requestCount=1, got ' + snap.sessionRequestCount);
    });
    sb.window.__testNetworkMonitor.stop();
  }

  // 6. resetSession zeroes session fields, preserves alltime pending
  {
    const sb = makeSandbox({ fetchBodyBytes: 4096 });
    sb.window.__testNetworkMonitor.start();
    await sb.window.fetch('https://example.com/api');
    await waitForClone(40);
    sb.window.__testNetworkMonitor.resetSession();
    it('resetSession zeroes session fields', () => {
      const snap = sb.window.__testNetworkMonitor.getSnapshot();
      assert(snap.sessionDownBytes === 0, 'expected 0, got ' + snap.sessionDownBytes);
      assert(snap.sessionUpBytes === 0, 'expected 0, got ' + snap.sessionUpBytes);
      assert(snap.sessionRequestCount === 0, 'expected 0, got ' + snap.sessionRequestCount);
    });
    it('resetSession preserves pending alltime accumulator', () => {
      const snap = sb.window.__testNetworkMonitor.getSnapshot();
      assert(snap.alltimeDownBytes === 4096, 'expected 4096 preserved, got ' + snap.alltimeDownBytes);
    });
    sb.window.__testNetworkMonitor.stop();
  }

  // 7. setMode writes to Storage.network
  {
    const sb = makeSandbox();
    sb.window.__testNetworkMonitor.setMode({ allowMobileData: false });
    it('setMode persists to Storage.network', () => {
      // The proxy stores a raw string, so the stored value is read the way
      // localStorage holds it and parsed the way `_loadModeFromStorage` does.
      const stored = JSON.parse(sb.__testState.storageMode);
      assert(stored.allowMobileData === false, 'expected stored false (got ' + sb.__testState.storageMode + ')');
    });
    sb.window.__testNetworkMonitor.setMode({ allowMobileData: true });
    it('setMode toggles back to true and persists', () => {
      const stored = JSON.parse(sb.__testState.storageMode);
      assert(stored.allowMobileData === true, 'expected stored true (got ' + sb.__testState.storageMode + ')');
    });
  }

  // 8. isCellular detection across all 3 modes
  {
    const sbA = makeSandbox({ connectionType: 'cellular' });
    it('isCellular: type=cellular → true', () => {
      assert(sbA.window.__testNetworkMonitor.isCellular() === true, 'should detect cellular');
    });
    const sbB = makeSandbox({ connectionType: 'wifi' });
    it('isCellular: type=wifi → false', () => {
      assert(sbB.window.__testNetworkMonitor.isCellular() === false, 'wifi should not be cellular');
    });
    const sbC = makeSandbox({ connectionType: 'unknown', effectiveType: 'slow-2g' });
    it('isCellular: slow-2g effectiveType → true (best-effort)', () => {
      assert(sbC.window.__testNetworkMonitor.isCellular() === true, 'slow-2g should be detected');
    });
  }

  // 9. onUpdate subscriber fanout with unsubscribe
  {
    const sb = makeSandbox();
    sb.window.__testNetworkMonitor.start();
    let count = 0;
    const unsub = sb.window.__testNetworkMonitor.onUpdate(() => { count++; });
    // Drive broadcasts (the service's setInterval is mocked to a no-op).
    // We reach into the broadcasting hook via resetSession + onUpdate path.
    // Since _broadcast is internal, we trigger via a fetch that triggers
    // the timing... easier: just call the public-facing pattern.
    sb.window.__testNetworkMonitor._broadcast && sb.window.__testNetworkMonitor._broadcast();
    sb.window.__testNetworkMonitor._broadcast && sb.window.__testNetworkMonitor._broadcast();
    unsub();
    sb.window.__testNetworkMonitor._broadcast && sb.window.__testNetworkMonitor._broadcast();
    sb.window.__testNetworkMonitor._broadcast && sb.window.__testNetworkMonitor._broadcast();
    it('onUpdate subscriber gets called per broadcast until unsubscribed', () => {
      assert(count === 2, 'expected 2 broadcasts received, got ' + count);
    });
    sb.window.__testNetworkMonitor.stop();
  }

  // 10. getMode returns immutable copy
  {
    const sb = makeSandbox();
    it('getMode returns immutable copy (caller mutation isolated)', () => {
      const m1 = sb.window.__testNetworkMonitor.getMode();
      m1.allowMobileData = false;
      const m2 = sb.window.__testNetworkMonitor.getMode();
      assert(m2.allowMobileData === true, 'mutation should not leak into internal state');
    });
  }

  // 11. exposesConnectionInfo
  {
    const sb = makeSandbox();
    it('exposesConnectionInfo: navigator.connection present → true', () => {
      assert(sb.window.__testNetworkMonitor.exposesConnectionInfo() === true, 'should expose info');
    });
  }

  // 12. NetworkGatedError rejection shape — must be a regular Error with .code + .name
  {
    const sb = makeSandbox({ connectionType: 'cellular' });
    sb.window.__testNetworkMonitor.start();
    sb.window.__testNetworkMonitor.setMode({ allowMobileData: false });
    itAsync('NetworkGatedError carries .code + .name attributes', async () => {
      let err = null;
      try { await sb.window.fetch('https://example.com/x'); }
      catch (e) { err = e; }
      assert(err instanceof Error, 'must be Error instance');
      assert(err.code === 'NETWORK_GATED', 'expected .code === NETWORK_GATED');
      assert(err.name === 'NetworkGatedError', 'expected .name === NetworkGatedError');
      assert(typeof err.message === 'string' && err.message.length > 0, 'message must be non-empty');
    });
    sb.window.__testNetworkMonitor.stop();
  }

  // 13. ADR-001 regression: the local flush performs ZERO network calls
  // (no POST, no sendBeacon) and fetchAlltimeFromServer performs no GET.
  {
    const sb = makeSandbox();
    let fetchCalls = 0;
    let beaconCalls = 0;
    sb.navigator.sendBeacon = function () { beaconCalls += 1; return true; };
    sb.fetch = function () { fetchCalls += 1; return Promise.resolve({ ok: true, status: 200 }); };
    sb.window.__testNetworkMonitor.start();
    sb.window.__testNetworkMonitor._broadcast(); // accumulate some bytes first
    itAsync('ADR-001: flush + fetchAlltimeFromServer never call fetch or sendBeacon', async () => {
      // Drive the local flush directly (the timer is mocked in this sandbox).
      // The service exposes _broadcast (testing hook); the flush is internal,
      // so the closest public trigger is lifecycle/stop — exercise those.
      const before = { fetch: fetchCalls, beacon: beaconCalls };
      await sb.window.__testNetworkMonitor.fetchAlltimeFromServer();
      assert(fetchCalls === before.fetch, 'fetchAlltimeFromServer must not perform a GET');
      await new Promise(r => setImmediate(r));
      assert(fetchCalls === before.fetch && beaconCalls === before.beacon, 'no network I/O after snapshot + fetch');
      const snapshot = sb.window.__testNetworkMonitor.getSnapshot();
      assert(typeof snapshot.alltimeDownBytes === 'number', 'local snapshot still works');
    });
    sb.window.__testNetworkMonitor.stop();
    it('ADR-001: stop() performs no network I/O either', () => {
      assert(fetchCalls === 0 && beaconCalls === 0, `expected 0 network calls, got fetch=${fetchCalls} beacon=${beaconCalls}`);
    });
  }

  // 14. Flight / Offline mode blocks all requests
  {
    const sb = makeSandbox({ connectionType: 'wifi' });
    sb.window.__testNetworkMonitor.start();
    sb.window.__testNetworkMonitor.setMode({ offline: true });
    await itAsync('Flight mode rejects all network requests regardless of connection', async () => {
      let err = null;
      try { await sb.window.fetch('https://example.com/api/test'); }
      catch (e) { err = e; }
      assert(err && (err instanceof Error || err.name === 'NetworkGatedError'), 'must be Error instance');
      assert(err.code === 'NETWORK_GATED', 'expected .code === NETWORK_GATED');
    });
    sb.window.__testNetworkMonitor.stop();
  }

  // 15. byCategory telemetry classification
  {
    const sb = makeSandbox();
    sb.window.__testNetworkMonitor.start();
    await itAsync('byCategory categorizes maps and API requests', async () => {
      await sb.window.fetch('https://tile.openstreetmap.org/1/2/3.png');
      await waitForClone(40);
      const snap = sb.window.__testNetworkMonitor.getSnapshot();
      assert(snap.byCategory && typeof snap.byCategory.map === 'number', 'byCategory map is present');
      assert(snap.byCategory.map > 0, 'map bytes recorded');
    });
    sb.window.__testNetworkMonitor.stop();
  }

  // 16. REGRESSION (runtime bridge): boot materializes window.NetworkMonitor
  // on the SAME module instance the tests reach, so the fetch gate + mode+
  // telemetry surfaces the page's chrome consumers (ChromeMounts footer,
  // NetworkConfigPanel, NetworkStats) read actually exist at runtime. This
  // is the fix for the dead-code bug where the service was never loaded /
  // never attached to window. Also proves the WiFi-only + flight gates
  // reject via that same window bridge (the documented §3 behavior).
  async function assertRuntimeBridgeGates(sb, sbMode) {
    assert(sb.window.NetworkMonitor, 'window.NetworkMonitor is materialized at boot');
    assert(sb.window.NetworkMonitor === sb.window.__testNetworkMonitor,
      'window.NetworkMonitor is the same module instance the tests reach');
    sb.window.NetworkMonitor.start();
    sb.window.NetworkMonitor.setMode({ ...sbMode });
    let err = null;
    try { await sb.window.fetch('https://example.com/data'); }
    catch (e) { err = e; }
    sb.window.NetworkMonitor.stop();
    assert(err && err.name === 'NetworkGatedError' && err.code === 'NETWORK_GATED',
      'gate rejects with NetworkGatedError / NETWORK_GATED via the window bridge');
  }
  {
    const sbC = makeSandbox({ connectionType: 'cellular' });
    await itAsync('runtime bridge: WiFi-only gate rejects cellular via window.NetworkMonitor', async () => {
      await assertRuntimeBridgeGates(sbC, { allowMobileData: false });
    });
  }
  {
    const sbF = makeSandbox({ connectionType: 'wifi' });
    await itAsync('runtime bridge: flight-mode gate rejects all requests via window.NetworkMonitor', async () => {
      await assertRuntimeBridgeGates(sbF, { offline: true });
    });
  }
  {
    const sbE = makeSandbox({ connectionType: 'wifi' });
    await itAsync('runtime bridge: all-networks mode allows requests (gate open)', async () => {
      sbE.window.NetworkMonitor.start();
      sbE.window.NetworkMonitor.setMode({ allowMobileData: true });
      const r = await sbE.window.fetch('https://example.com/data');
      sbE.window.NetworkMonitor.stop();
      assert(r && r.status === 200, 'request passes through when no gate is active');
    });

    // Static source guard: the index-shell must load the service (it was dead
    // code — never included, so window.NetworkMonitor never existed at runtime).
    const idx = fs.readFileSync(path.resolve(__dirname, '..', 'views', 'index-shell.html'), 'utf8');
    assert(/WindowNetworkMonitorService\.mjs/.test(idx), 'index-shell loads WindowNetworkMonitorService.mjs');
  }

  console.log('\n  result: ' + passed + ' passed, ' + failed + ' failed');
  process.exit(failed > 0 ? 1 : 0);
})();
