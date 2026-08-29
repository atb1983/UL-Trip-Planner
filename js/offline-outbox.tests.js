/**
 * Unit tests for `js/offline-outbox.mjs` — the durable offline write queue
 * (offline-app proposal §4.3). Loads the IIFE in a vm sandbox WITHOUT
 * IndexedDB (forcing the localStorage fallback path) and pins:
 *   - enqueue / dedupe (last-writer-wins by idempotencyKey)
 *   - pending ordering, markDone, markFailed (attempts + stays pending)
 *   - flush: sequential replay through API.rpc, { replayed, failed } result,
 *     PluginEventBus 'flushed' emission, failure → stays pending
 *   - unknown-kind rejection + clear() wipe
 *
 * Run with:    node js/offline-outbox.tests.js
 */

'use strict';

const path = require('path');
const fs = require('fs');

class SimpleTester {
  constructor() { this.passed = 0; this.failed = 0; this.failures = []; }
  group(name, fn) {
    console.log('\n' + name);
    const t = new SimpleTester();
    return Promise.resolve(fn(t)).then(() => {
      this.passed += t.passed; this.failed += t.failed;
      this.failures.push(...t.failures);
    });
  }
  assert(cond, msg) {
    if (cond) { this.passed++; }
    else { this.failed++; this.failures.push(msg); console.log('  ✗ ' + msg); }
  }
  report() {
    console.log('\n' + this.passed + ' passed, ' + this.failed + ' failed');
    if (this.failed > 0) this.failures.forEach(f => console.log('  - ' + f));
    return this.failed === 0;
  }
}

/** Minimal localStorage mock (plain object). */
function makeLocalStorage() {
  const store = {};
  return {
    getItem: (k) => (k in store ? store[k] : null),
    setItem: (k, v) => { store[k] = String(v); },
    removeItem: (k) => { delete store[k]; },
    _store: store,
  };
}

/**
 * Load offline-outbox.mjs in a sandbox. No `indexedDB` global → the module
 * uses the localStorage fallback path (deterministic for tests). Returns
 * { outbox, window: windowObj, events, apiLog }.
 */
function loadOutbox(opts) {
  opts = opts || {};
  const ls = opts.localStorage || makeLocalStorage();
  const apiLog = [];
  const events = [];
  const monitor = {
    _subs: [],
    _status: opts.online !== false ? 'online' : 'offline',
    onChange(fn) { this._subs.push(fn); return () => {}; },
    getSnapshot() { return { status: this._status }; },
    _emit(status) { this._status = status; this._subs.forEach(fn => { try { fn({ status }); } catch (_) {} }); },
  };
  const windowObj = {
    localStorage: ls,
    ConnectionMonitor: monitor,
    PluginEventBus: {
      on() { return function () {}; },
      emit(pluginId, eventType, data) { events.push({ pluginId, eventType, data }); },
    },
    API: opts.apiRpc !== undefined
      ? { rpc: opts.apiRpc }
      : { rpc: function () { apiLog.push(arguments); return Promise.resolve({ success: true }); } },
  };
  const sandbox = {
    window: windowObj,
    console: { log() {}, warn() {}, error() {}, info() {}, debug() {} },
    Date, Promise, JSON, Math,
    setTimeout, clearTimeout,
  };
  require('vm').createContext(sandbox);
  require('vm').runInContext(fs.readFileSync(path.join(__dirname, 'offline-outbox.mjs'), 'utf8'), sandbox);
  if (!windowObj.OfflineOutbox) throw new Error('offline-outbox.mjs did not set window.OfflineOutbox');
  windowObj.OfflineOutbox._test = {
    monitor,
    apiLog,
    events,
    _flushPromise: null,
  };
  return windowObj.OfflineOutbox;
}

const DRAFT = { tripName: 'Offline Ridge', origin: 'Madrid', activity: 'hiking' };

async function runTests() {
  const tester = new SimpleTester();

  await tester.group('enqueue + dedupe (last-writer-wins by idempotencyKey)', async (t) => {
    const outbox = loadOutbox({});
    const item = await outbox.enqueue('trip.save', ['active', DRAFT], { idempotencyKey: 'trip.save::active' });
    t.assert(item && item.id && item.kind === 'trip.save', 'enqueue returns a stored item with id');
    t.assert(item.idempotencyKey === 'trip.save::active', 'item carries the idempotency key');
    t.assert(item.status === 'pending', 'item starts pending');

    // Same key again → REPLACES (same id, one pending item).
    const item2 = await outbox.enqueue('trip.save', ['active', { ...DRAFT, tripName: 'Offline Ridge v2' }],
      { idempotencyKey: 'trip.save::active' });
    const pending = await outbox.pending();
    t.assert(pending.length === 1, 'same idempotencyKey collapses into one queued item');
    t.assert(item2.id === item.id, 'replacement keeps the original item id (no duplicate)');
    t.assert(pending[0].payload[1].tripName === 'Offline Ridge v2', 'newest payload wins (last-writer-wins)');
  });

  await tester.group('pending() orders oldest first; markDone removes', async (t) => {
    const outbox = loadOutbox({});
    await outbox.enqueue('trip.save', ['active', DRAFT], { idempotencyKey: 'a' });
    await new Promise(r => setTimeout(r, 2));
    const itemB = await outbox.enqueue('trip.save', ['active', DRAFT], { idempotencyKey: 'b' });
    const pending = await outbox.pending();
    t.assert(pending.length === 2, 'two distinct keys → two pending items');
    t.assert(pending[0].idempotencyKey === 'a' && pending[1].idempotencyKey === 'b', 'oldest first');
    await outbox.markDone(itemB.id);
    const after = await outbox.pending();
    t.assert(after.length === 1 && after[0].idempotencyKey === 'a', 'markDone removes only that item');
  });

  await tester.group('markFailed keeps the item pending + increments attempts', async (t) => {
    const outbox = loadOutbox({});
    const item = await outbox.enqueue('trip.save', ['active', DRAFT], { idempotencyKey: 'x' });
    await outbox.markFailed(item.id, new Error('network down'));
    const pending = await outbox.pending();
    t.assert(pending.length === 1, 'failed item stays pending (retry later)');
    t.assert(pending[0].attempts === 1, 'attempts incremented');
    t.assert(pending[0].error === 'network down', 'error message recorded');
  });

  await tester.group('flush replays sequentially + emits flushed + marks done', async (t) => {
    const calls = [];
    const apiRpc = function () {
      const args = Array.prototype.slice.call(arguments);
      calls.push({ method: args[0], args: args.slice(1) });
      return Promise.resolve({ success: true });
    };
    const ls = makeLocalStorage();
    const outbox = loadOutbox({ apiRpc, localStorage: ls });
    const o = outbox._test;
    await outbox.enqueue('trip.save', ['active', DRAFT], { idempotencyKey: '1' });
    await outbox.enqueue('trip.save', ['active', { ...DRAFT, tripName: 'Second' }], { idempotencyKey: '2' });

    const result = await outbox.flush();
    t.assert(result.replayed === 2 && result.failed === 0, 'flush replays both items ({ replayed: 2, failed: 0 })');
    t.assert(calls.length === 2, 'API.rpc called once per item');
    t.assert(calls[0].method === 'saveTripDraft' && calls[1].method === 'saveTripDraft', 'replays through the allowlisted method');
    t.assert(calls[0].args[0] === 'active' && calls[0].args[1].tripName === 'Offline Ridge', 'payload args forwarded');
    const pending = await outbox.pending();
    t.assert(pending.length === 0, 'queue drained after successful flush');
    t.assert(o.events.some(e => e.pluginId === 'offline-outbox' && e.eventType === 'flushed' && e.data.replayed === 2),
      'emits (offline-outbox, flushed) with the result');
  });

  await tester.group('flush failure → item stays pending, failed counted', async (t) => {
    let failFirst = true;
    const apiRpc = function () {
      if (failFirst) { failFirst = false; return Promise.reject(new Error('server 500')); }
      return Promise.resolve({ success: true });
    };
    const outbox = loadOutbox({ apiRpc });
    await outbox.enqueue('trip.save', ['active', DRAFT], { idempotencyKey: 'f1' });
    await outbox.enqueue('trip.save', ['active', DRAFT], { idempotencyKey: 'f2' });

    const result = await outbox.flush();
    t.assert(result.replayed === 1 && result.failed === 1, 'one replayed, one failed');
    const pending = await outbox.pending();
    t.assert(pending.length === 1 && pending[0].idempotencyKey === 'f1', 'failed item stays pending for retry');
    t.assert(pending[0].attempts === 1, 'failed item records an attempt');
  });

  await tester.group('flush no-ops without API.rpc; unknown kind rejects; clear wipes', async (t) => {
    const outbox = loadOutbox({ apiRpc: undefined });
    const noApi = loadOutbox({});
    delete noApi._test; // keep simple
    // API missing entirely
    const sb2 = loadOutboxRawWithoutApi();
    return sb2.flush().then((r) => {
      t.assert(r.replayed === 0 && r.failed === 0, 'flush resolves {0,0} when API.rpc is unavailable');
    }).then(() =>
      outbox.enqueue('bogus.kind', [1]).then(() => { t.assert(false, 'unknown kind should reject'); },
        (err) => { t.assert(/Unknown outbox kind/.test(err.message), 'unknown kind rejects with a clear error'); })
    ).then(() =>
      outbox.enqueue('trip.save', ['active', DRAFT], { idempotencyKey: 'wipe' })
        .then(() => outbox.clear())
        .then(() => outbox.pending())
        .then((p) => { t.assert(p.length === 0, 'clear() wipes every queued item'); })
    );
  });

  // Helper: sandbox with NO window.API at all.
  function loadOutboxRawWithoutApi() {
    const ls = makeLocalStorage();
    const windowObj = { localStorage: ls, ConnectionMonitor: { onChange() { return function () {}; } } };
    const sandbox = {
      window: windowObj,
      console: { log() {}, warn() {}, error() {}, info() {}, debug() {} },
      Date, Promise, JSON, Math, setTimeout, clearTimeout,
    };
    require('vm').createContext(sandbox);
    require('vm').runInContext(fs.readFileSync(path.join(__dirname, 'offline-outbox.mjs'), 'utf8'), sandbox);
    return windowObj.OfflineOutbox;
  }

  await tester.group('file parses cleanly', async (t) => {
    const src = fs.readFileSync(path.join(__dirname, 'offline-outbox.mjs'), 'utf8');
    let ok = true, err = null;
    try { new Function(src); } catch (e) { ok = false; err = e.message; }
    t.assert(ok, 'offline-outbox.mjs parses via new Function() — Error: ' + (err || 'none'));
    t.assert(/window\.OfflineOutbox\s*=/.test(src), 'module exposes window.OfflineOutbox');
  });

  return tester.report();
}

runTests().then(ok => process.exit(ok ? 0 : 1));
