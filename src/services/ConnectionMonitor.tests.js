/**
 * src/services/ConnectionMonitor.tests.js
 * ─────────────────────────────────────────────────────────────────────────
 * PR-R1.10 task 1 — vm-context tests for the unified connectivity observer.
 * Mirrors src/services/WindowNetworkMonitorService.tests.js:
 *   1. Read the .mjs source verbatim.
 *   2. Strip ESM `export` statements so vm.runInContext can execute the
 *      body as classic-script.
 *   3. Run in a vm sandbox with mock globals: navigator (onLine +
 *      connection), window addEventListener/removeEventListener that capture
 *      handlers, document, Date.
 *   4. Probe the singleton via the sandbox's `window.ConnectionMonitor`.
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const SERVICE_PATH = path.resolve(__dirname, 'ConnectionMonitor.mjs');
const SERVICE_SRC = fs.readFileSync(SERVICE_PATH, 'utf8');
const SCRIPT_FOR_VM = SERVICE_SRC
  .replace(/^export default ConnectionMonitor;\s*$/m, '/* export stripped */')
  .replace(/^export\s*\{\s*ConnectionMonitor\s*\};?\s*$/m, '/* export stripped */');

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

function assert(cond, msg) { if (!cond) throw new Error(msg || 'assertion failed'); }

function makeSandbox(opts) {
  const o = opts || {};
  const listeners = {}; // eventName -> Set<fn>
  const state = {
    onLine: o.onLine !== undefined ? o.onLine : true,
    effectiveType: o.effectiveType !== undefined ? o.effectiveType : '4g',
    saveData: !!o.saveData,
    hasConnection: o.hasConnection !== undefined ? o.hasConnection : true,
    globalUpdateStatusBadgesCalls: 0,
  };

  const sandbox = {
    console: { log: () => {}, warn: () => {}, error: () => {}, info: () => {}, debug: () => {} },
    console,
    Date,
    Promise,
    JSON,
    Math,
    navigator: {},
    document: { readyState: 'complete', addEventListener: function () {}, removeEventListener: function () {} },
    addEventListener: function (name, fn) {
      if (!listeners[name]) listeners[name] = new Set();
      listeners[name].add(fn);
    },
    removeEventListener: function (name, fn) {
      if (listeners[name]) listeners[name].delete(fn);
    },
  };

  // `window` must BE the sandbox so module-level `window.addEventListener`
  // lands in the captured listeners map (mirrors WindowNetworkMonitorService.tests.js).
  sandbox.window = sandbox;

  // navigator.onLine — live getter so tests can flip state between calls.
  Object.defineProperty(sandbox.navigator, 'onLine', {
    get: function () { return state.onLine; },
    configurable: true,
  });

  if (state.hasConnection) {
    const conn = {};
    Object.defineProperty(conn, 'effectiveType', {
      get: function () { return state.effectiveType; },
      configurable: true,
    });
    Object.defineProperty(conn, 'saveData', {
      get: function () { return state.saveData; },
      configurable: true,
    });
    conn.addEventListener = function (name, fn) {
      if (!listeners['conn:' + name]) listeners['conn:' + name] = new Set();
      listeners['conn:' + name].add(fn);
    };
    conn.removeEventListener = function (name, fn) {
      if (listeners['conn:' + name]) listeners['conn:' + name].delete(fn);
    };
    sandbox.navigator.connection = conn;
  }

  sandbox.window.globalUpdateStatusBadges = function () { state.globalUpdateStatusBadgesCalls++; };

  sandbox.globalThis = sandbox;
  sandbox.__testState = state;
  sandbox.__listeners = listeners;
  vm.createContext(sandbox);
  vm.runInContext(SCRIPT_FOR_VM, sandbox);
  return sandbox;
}

function fire(sb, name) {
  const fns = sb.__listeners[name];
  if (!fns) return;
  fns.forEach(fn => { try { fn({ type: name }); } catch (_) {} });
}

(async function run() {
  console.log('src/services/ConnectionMonitor.tests.js — running assertions\n');

  // 1. Singleton surface
  {
    const sb = makeSandbox();
    it('ConnectionMonitor singleton exposes the required surface', () => {
      const C = sb.window.ConnectionMonitor;
      assert(C, 'ConnectionMonitor must exist on window');
      assert(typeof C.start === 'function', 'start() missing');
      assert(typeof C.stop === 'function', 'stop() missing');
      assert(typeof C.getSnapshot === 'function', 'getSnapshot() missing');
      assert(typeof C.getStatus === 'function', 'getStatus() missing');
      assert(typeof C.onChange === 'function', 'onChange() missing');
      assert(typeof C.refresh === 'function', 'refresh() missing');
      assert(typeof C.computeStatus === 'function', 'computeStatus() missing');
      assert(C.STATUS.ONLINE === 'online' && C.STATUS.DEGRADED === 'degraded' && C.STATUS.OFFLINE === 'offline', 'STATUS enum');
    });
  }

  // 2. State tiers
  {
    const sb = makeSandbox({ onLine: true, effectiveType: '4g' });
    it('online + 4g → status online', () => {
      assert(sb.window.ConnectionMonitor.computeStatus() === 'online', 'expected online');
    });
  }
  {
    const sb = makeSandbox({ onLine: true, effectiveType: '2g' });
    it('online + 2g → status degraded (effectiveType)', () => {
      assert(sb.window.ConnectionMonitor.computeStatus() === 'degraded', 'expected degraded');
    });
  }
  {
    const sb = makeSandbox({ onLine: true, effectiveType: 'slow-2g' });
    it('online + slow-2g → status degraded', () => {
      assert(sb.window.ConnectionMonitor.computeStatus() === 'degraded', 'expected degraded');
    });
  }
  {
    const sb = makeSandbox({ onLine: true, effectiveType: '4g', saveData: true });
    it('online + saveData → status degraded', () => {
      assert(sb.window.ConnectionMonitor.computeStatus() === 'degraded', 'expected degraded');
    });
  }
  {
    const sb = makeSandbox({ onLine: false, effectiveType: '4g' });
    it('onLine false → status offline', () => {
      assert(sb.window.ConnectionMonitor.computeStatus() === 'offline', 'expected offline');
    });
  }
  {
    const sb = makeSandbox({ onLine: true, effectiveType: '4g', hasConnection: false });
    it('no navigator.connection → falls open to online (best-effort)', () => {
      assert(sb.window.ConnectionMonitor.computeStatus() === 'online', 'expected online fallback');
    });
  }

  // 3. start() computes + emits; snapshot shape
  {
    const sb = makeSandbox({ onLine: true, effectiveType: '4g' });
    sb.window.ConnectionMonitor.start();
    it('getSnapshot returns full snapshot shape', () => {
      const snap = sb.window.ConnectionMonitor.getSnapshot();
      assert(snap.status === 'online', 'status');
      assert(snap.online === true, 'online');
      assert(snap.effectiveType === '4g', 'effectiveType');
      assert(typeof snap.changedAt === 'number', 'changedAt');
    });
    it('getSnapshot returns an immutable copy (caller mutation isolated)', () => {
      const s1 = sb.window.ConnectionMonitor.getSnapshot();
      s1.status = 'offline';
      const s2 = sb.window.ConnectionMonitor.getSnapshot();
      assert(s2.status === 'online', 'mutation should not leak');
    });
    sb.window.ConnectionMonitor.stop();
  }

  // 4. Subscriber fanout + unsubscribe (service emits on CHANGE only)
  {
    const sb = makeSandbox({ onLine: true, effectiveType: '4g' });
    sb.window.ConnectionMonitor.start();
    let count = 0;
    let lastStatus = null;
    const unsub = sb.window.ConnectionMonitor.onChange(s => { count++; lastStatus = s.status; });
    sb.__testState.onLine = false;
    fire(sb, 'offline');
    it('onChange subscriber notified on a real transition', () => {
      assert(count >= 1, 'expected at least one notification, got ' + count);
      assert(lastStatus === 'offline', 'subscriber should receive the new status');
    });
    unsub();
    sb.__testState.onLine = true;
    fire(sb, 'online');
    const afterUnsub = count;
    it('unsubscribe stops notifications', () => {
      assert(count === afterUnsub, 'subscriber should not fire after unsubscribe');
    });
    sb.window.ConnectionMonitor.stop();
  }

  // 5. Offline event flips state + notifies subscribers
  {
    const sb = makeSandbox({ onLine: true, effectiveType: '4g' });
    sb.window.ConnectionMonitor.start();
    let notified = [];
    sb.window.ConnectionMonitor.onChange(s => notified.push(s.status));
    sb.__testState.onLine = false;
    fire(sb, 'offline');
    it('offline window event → status offline', () => {
      assert(sb.window.ConnectionMonitor.getStatus() === 'offline', 'expected offline after event');
      assert(notified.includes('offline'), 'subscribers should see offline notification');
    });
    sb.__testState.onLine = true;
    fire(sb, 'online');
    it('online window event → status online again', () => {
      assert(sb.window.ConnectionMonitor.getStatus() === 'online', 'expected online after event');
      assert(notified.includes('online'), 'subscribers should see online notification');
    });
    sb.window.ConnectionMonitor.stop();
  }

  // 6. connection 'change' event → degraded tier
  {
    const sb = makeSandbox({ onLine: true, effectiveType: '4g' });
    sb.window.ConnectionMonitor.start();
    sb.__testState.effectiveType = '2g';
    fire(sb, 'conn:change');
    it('connection change event → status degraded', () => {
      assert(sb.window.ConnectionMonitor.getStatus() === 'degraded', 'expected degraded after change event');
    });
    sb.window.ConnectionMonitor.stop();
  }

  // 7. Badge bridge — globalUpdateStatusBadges called on transitions
  {
    const sb = makeSandbox({ onLine: true, effectiveType: '4g' });
    sb.window.ConnectionMonitor.start();
    const before = sb.__testState.globalUpdateStatusBadgesCalls;
    sb.__testState.onLine = false;
    fire(sb, 'offline');
    it('state transition calls the single globalUpdateStatusBadges path', () => {
      assert(sb.__testState.globalUpdateStatusBadgesCalls > before, 'badge bridge should fire on transition');
    });
    sb.window.ConnectionMonitor.stop();
  }

  // 8. lastError DTO — reportError stores a structured error; success clears it
  {
    const sb = makeSandbox({ onLine: true, effectiveType: '4g' });
    sb.window.ConnectionMonitor.start();
    it('reportError stores a structured lastError DTO', () => {
      sb.window.ConnectionMonitor.reportError({ code: 'NETWORK', message: 'fetch failed' });
      const snap = sb.window.ConnectionMonitor.getSnapshot();
      assert(snap.lastError && snap.lastError.code === 'NETWORK', 'expected lastError.code NETWORK');
      assert(snap.lastError.message === 'fetch failed', 'expected lastError.message');
      assert(typeof snap.lastError.at === 'number', 'expected lastError.at timestamp');
    });
    it('reportError(null) clears the lastError slot', () => {
      sb.window.ConnectionMonitor.reportError(null);
      const snap = sb.window.ConnectionMonitor.getSnapshot();
      assert(snap.lastError === null, 'expected lastError null after clear');
    });
    it('reportError ignores malformed DTOs (no code)', () => {
      sb.window.ConnectionMonitor.reportError({ message: 'no code' });
      assert(sb.window.ConnectionMonitor.getSnapshot().lastError === null, 'malformed DTO should not set lastError');
    });
    sb.window.ConnectionMonitor.stop();
  }

  // 9. stop() removes listeners + idempotent start()
  {
    const sb = makeSandbox({ onLine: true, effectiveType: '4g' });
    sb.window.ConnectionMonitor.start();
    const first = sb.window.ConnectionMonitor.getSnapshot().changedAt;
    sb.window.ConnectionMonitor.start(); // no-op
    const second = sb.window.ConnectionMonitor.getSnapshot().changedAt;
    it('start() is idempotent', () => {
      assert(first === second, 'second start should not re-emit a fresh changedAt');
    });
    sb.window.ConnectionMonitor.stop();
    it('stop() clears listeners', () => {
      const before = (sb.__listeners['online'] || new Set()).size + (sb.__listeners['conn:change'] || new Set()).size;
      assert(before === 0, 'listeners should be removed after stop');
    });
  }

  // 10. DEV offline simulator — setForcedStatus overrides the computed status
  {
    const sb = makeSandbox({ onLine: true, effectiveType: '4g' });
    sb.window.ConnectionMonitor.start();
    const emitted = [];
    const off = sb.window.ConnectionMonitor.onChange((snap) => emitted.push(snap.status));
    it('setForcedStatus("offline") reports offline despite a live connection', () => {
      sb.window.ConnectionMonitor.setForcedStatus('offline');
      const snap = sb.window.ConnectionMonitor.getSnapshot();
      assert(snap.status === 'offline', 'forced offline overrides a healthy connection');
      assert(emitted[emitted.length - 1] === 'offline', 'forced status emitted to subscribers');
    });
    it('setForcedStatus(null) restores the real computed status', () => {
      sb.window.ConnectionMonitor.setForcedStatus(null);
      assert(sb.window.ConnectionMonitor.getSnapshot().status === 'online',
        'clearing the override restores the real status');
    });
    it('setForcedStatus ignores invalid values (keeps override)', () => {
      sb.window.ConnectionMonitor.setForcedStatus('offline');
      sb.window.ConnectionMonitor.setForcedStatus('banana'); // invalid
      assert(sb.window.ConnectionMonitor.getSnapshot().status === 'offline',
        'invalid forced status ignored — override preserved');
      sb.window.ConnectionMonitor.setForcedStatus(null); // cleanup
    });
    off();
    sb.window.ConnectionMonitor.stop();
  }

  // 11. Auto-offline fallback after repeated server failures
  {
    const sb = makeSandbox({ onLine: true, effectiveType: '4g' });
    sb.window.ConnectionMonitor.start();
    it('repeated NETWORK failures auto-switch to offline while browser is online', () => {
      sb.window.ConnectionMonitor.reportError({ code: 'NETWORK', message: 'fail 1' });
      assert(sb.window.ConnectionMonitor.getStatus() === 'online', '1 failure should not force offline');
      sb.window.ConnectionMonitor.reportError({ code: 'NETWORK', message: 'fail 2' });
      assert(sb.window.ConnectionMonitor.getStatus() === 'online', '2 failures should not force offline');
      sb.window.ConnectionMonitor.reportError({ code: 'NETWORK', message: 'fail 3' });
      assert(sb.window.ConnectionMonitor.getStatus() === 'offline', '3 failures should auto-switch to offline');
    });
    it('reportError(null) clears auto-offline fallback', () => {
      sb.window.ConnectionMonitor.reportError(null);
      assert(sb.window.ConnectionMonitor.getStatus() === 'online', 'successful signal should clear auto-offline');
      assert(sb.window.ConnectionMonitor.getSnapshot().lastError === null, 'lastError cleared');
    });
    it('manual forcedStatus wins over auto-offline fallback', () => {
      sb.window.ConnectionMonitor.setForcedStatus('degraded');
      sb.window.ConnectionMonitor.reportError({ code: 'TIMEOUT', message: 't1' });
      sb.window.ConnectionMonitor.reportError({ code: 'TIMEOUT', message: 't2' });
      sb.window.ConnectionMonitor.reportError({ code: 'TIMEOUT', message: 't3' });
      assert(sb.window.ConnectionMonitor.getStatus() === 'degraded', 'manual forced status should win');
      sb.window.ConnectionMonitor.setForcedStatus(null);
      sb.window.ConnectionMonitor.reportError(null);
    });
    sb.window.ConnectionMonitor.stop();
  }

  console.log('\n  result: ' + passed + ' passed, ' + failed + ' failed');
  process.exit(failed > 0 ? 1 : 0);
})();
