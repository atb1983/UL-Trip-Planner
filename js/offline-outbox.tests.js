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

/** A minimal IndexedDB stand-in. `opts.failPut` makes writes throw the way a
 *  quota-exhausted store does, which is the moment the fallback migration runs. */
function makeFakeIndexedDB(items, opts) {
  opts = opts || {};
  const store = new Map((items || []).map((it) => [it.id, it]));
  const db = {
    objectStoreNames: { contains: () => true },
    createObjectStore() {},
    transaction() {
      const tx = { oncomplete: null, onerror: null, onabort: null, error: null };
      tx.objectStore = () => ({
        getAll() { return { result: Array.from(store.values()) }; },
        put(item) {
          if (opts.failPut) throw new Error('QuotaExceededError');
          store.set(item.id, item);
          return { result: item.id };
        },
        delete(id) { store.delete(id); return { result: undefined }; },
        clear() { store.clear(); return { result: undefined }; },
      });
      setTimeout(() => { if (tx.oncomplete) tx.oncomplete(); }, 0);
      return tx;
    },
  };
  return {
    _store: store,
    open() {
      const req = { result: db, onupgradeneeded: null, onsuccess: null, onerror: null };
      setTimeout(() => { if (req.onsuccess) req.onsuccess(); }, 0);
      return req;
    },
  };
}

/**
 * Load offline-outbox.mjs in a sandbox. Without `indexedDB` the module uses the
 * localStorage fallback path (deterministic for tests). Returns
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
    navigator: opts.navigator,
  };
  if (opts.navigator !== undefined) sandbox.navigator = opts.navigator;
  if (opts.indexedDB) sandbox.indexedDB = opts.indexedDB;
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

  // A BLOCKED-FOR-AUTH ITEM MUST FIND ITS WAY BACK AFTER SIGN-IN (bug 2026-12-05).
  // Items that exhausted their retries while the session had expired are parked
  // as `blocked`/`auth`. flush() only walks PENDING items and reopens blocked
  // ones only after some other write replays, so with nothing else queued such an
  // item was stranded for good — payload intact, listed as failed, unreachable.
  // Boot on a live link now re-arms exactly those (and only those).
  await tester.group('boot re-arms auth-blocked items, and only those', async (t) => {
    const base = (over) => Object.assign({
      id: 'queued-' + over.idempotencyKey,
      kind: 'trip.save',
      payload: ['active', DRAFT],
      idempotencyKey: over.idempotencyKey,
      createdAt: Date.now() - 60000,
      attempts: 8,
      status: 'blocked',
      blockedReason: 'auth',
      error: 'AUTHENTICATION_REQUIRED',
      nextAttemptAt: 0,
    }, over);
    const seed = [
      base({ idempotencyKey: 'stale-session' }),
      // A payload the server REFUSED must stay refused: replaying it is a call
      // that can only be refused again.
      base({ idempotencyKey: 'refused', kind: 'mission.save', blockedReason: 'refused' }),
    ];
    const ls = makeLocalStorage();
    ls.setItem('td_outbox', JSON.stringify(seed));
    const calls = [];
    const apiRpc = function () { calls.push(arguments[0]); return Promise.resolve({ success: true }); };

    const outbox = loadOutbox({ apiRpc, localStorage: ls });
    // The module re-arms + flushes 600ms after load (the boot path).
    await new Promise((r) => setTimeout(r, 900));

    const stillBlocked = await outbox.blocked();
    t.assert(calls.indexOf('saveTripDraft') !== -1,
      'the item blocked by an expired session is replayed once the app boots signed in');
    t.assert(stillBlocked.length === 1 && stillBlocked[0].blockedReason === 'refused',
      'the REFUSED payload stays blocked (only the auth block is re-armed)');
    t.assert((await outbox.pending()).length === 0, 'the re-armed item is not left pending');
  });

  // A FLUSH WITH NO LINK IS NOT A RETRY (bug 2026-12-05). The boot call guarded
  // it; the SW relay, a "sync now" press and an early `online` event did not, so
  // each could spend one of an item's eight attempts on a call that could only
  // fail — and a queued trip save could reach its budget without meeting a
  // server.
  await tester.group('flush while offline costs no attempt', async (t) => {
    const calls = [];
    const apiRpc = function () {
      calls.push(Array.prototype.slice.call(arguments)[0]);
      return Promise.resolve({ success: true });
    };
    const outbox = loadOutbox({ apiRpc, online: false });
    const item = await outbox.enqueue('trip.save', ['active', DRAFT], { idempotencyKey: 'off-1' });
    const result = await outbox.flush();
    t.assert(calls.length === 0, 'no RPC is attempted on a link the monitor calls offline');
    t.assert(result && result.replayed === 0 && result.failed === 0 && result.offline === true,
      'the result says the flush was skipped for being offline (got ' + JSON.stringify(result) + ')');
    const pending = await outbox.pending();
    t.assert(pending.length === 1 && pending[0].attempts === 0,
      'the queued item keeps its full retry budget');
    t.assert(pending[0].id === item.id, '...and is the same item, still queued');

    // The link comes back: the SAME call now replays it.
    outbox._test.monitor._emit('online');
    const after = await outbox.flush();
    t.assert(after.replayed === 1 && calls.length === 1, 'the next flush on a live link replays it');
    t.assert((await outbox.pending()).length === 0, '...and the queue drains');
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

  await tester.group('mission.save kind replays through saveMissionState (lock + unlock LWW)', async (t) => {
    const calls = [];
    const apiRpc = function () {
      const args = Array.prototype.slice.call(arguments);
      calls.push({ method: args[0], args: args.slice(1) });
      return Promise.resolve({ success: true });
    };
    const outbox = loadOutbox({ apiRpc });
    const o = outbox._test;
    // Lock, then unlock, then lock again offline — same idempotencyKey →
    // collapses to ONE queued item carrying the newest state (LWW).
    await outbox.enqueue('mission.save', [{ isMissionLocked: true, missionDeployedAt: 'now' }],
      { idempotencyKey: 'mission.save::state' });
    await outbox.enqueue('mission.save', [{ isMissionLocked: false }],
      { idempotencyKey: 'mission.save::state' });
    await outbox.enqueue('mission.save', [{ isMissionLocked: true, missionDeployedAt: 'later' }],
      { idempotencyKey: 'mission.save::state' });
    const pending = await outbox.pending();
    t.assert(pending.length === 1, 'repeated mission toggles collapse to one queued item');
    t.assert(pending[0].payload[0].isMissionLocked === true && pending[0].payload[0].missionDeployedAt === 'later',
      'newest mission state wins (last-writer-wins)');

    const result = await outbox.flush();
    t.assert(result.replayed === 1 && result.failed === 0, 'single replay for the collapsed item');
    t.assert(calls.length === 1 && calls[0].method === 'saveMissionState', 'replays through the allowlisted saveMissionState');
    t.assert(calls[0].args[0].isMissionLocked === true && calls[0].args[0].missionDeployedAt === 'later',
      'final lock state forwarded');
    t.assert(o.events.some(e => e.pluginId === 'offline-outbox' && e.eventType === 'flushed' && e.data.replayed === 1),
      'emits (offline-outbox, flushed)');
  });

  await tester.group('Background Sync: enqueue requests the SW tag; message relay flushes', async (t) => {
    const syncRegs = [];
    const swListeners = {};
    const navigatorObj = {
      serviceWorker: {
        ready: Promise.resolve({
          sync: { register: (tag) => { syncRegs.push(tag); return Promise.resolve(); } },
        }),
        addEventListener: (type, fn) => { swListeners[type] = fn; },
      },
    };
    const apiRpc = function () { return Promise.resolve({ success: true }); };
    const outbox = loadOutbox({ apiRpc, navigator: navigatorObj });
    await outbox.enqueue('trip.save', ['active', DRAFT], { idempotencyKey: 'bs1' });
    t.assert(syncRegs.indexOf('td-outbox-flush') !== -1,
      'enqueue registers the td-outbox-flush sync tag');
    // SW relays the sync → posts the message → outbox flushes.
    const msg = { data: { type: 'td-outbox-flush' } };
    await swListeners['message'](msg);
    await new Promise(r => setTimeout(r, 5)); // flush runs async in the listener
    const pending = await outbox.pending();
    t.assert(pending.length === 0, 'message relay drains the queue (flush ran)');
    // A non-outbox message is ignored.
    await outbox.enqueue('trip.save', ['active', DRAFT], { idempotencyKey: 'bs2' });
    await swListeners['message']({ data: { type: 'other' } });
    const still = await outbox.pending();
    t.assert(still.length === 1, 'unrelated messages do not trigger a flush');
  });

  await tester.group('quota failure: enqueue rejects + emits quota-error (offline-app §9.6)', async (t) => {
    // localStorage.setItem throws (quota full) → the LS adapter reports
    // failure → enqueue rejects and emits ('offline-outbox', 'quota-error').
    const ls = makeLocalStorage();
    ls.setItem = function () { throw new Error('QuotaExceededError'); };
    const outbox = loadOutbox({ localStorage: ls });
    const o = outbox._test;
    let rejected = false;
    try { await outbox.enqueue('trip.save', ['active', DRAFT], { idempotencyKey: 'q1' }); }
    catch (_) { rejected = true; }
    t.assert(rejected === true, 'enqueue rejects when storage is full');
    t.assert(o.events.some(e => e.pluginId === 'offline-outbox' && e.eventType === 'quota-error'),
      'emits (offline-outbox, quota-error) so surfaces can toast');
  });

  await tester.group('metered guard: isMetered() + metered-flush event on capped links', async (t) => {
    // No navigator in sandbox → not metered by default.
    const outboxPlain = loadOutbox({});
    t.assert(outboxPlain.isMetered() === false, 'isMetered() false without the Network Information API');

    // saveData flag → metered.
    const outboxSaveData = loadOutbox({ navigator: { connection: { saveData: true, effectiveType: '4g' } } });
    t.assert(outboxSaveData.isMetered() === true, 'saveData:true counts as metered');

    // slow-2g effectiveType → metered.
    const outbox2g = loadOutbox({ navigator: { connection: { effectiveType: 'slow-2g' } } });
    t.assert(outbox2g.isMetered() === true, 'slow-2g effectiveType counts as metered');

    // 4g → not metered.
    const outbox4g = loadOutbox({ navigator: { connection: { effectiveType: '4g' } } });
    t.assert(outbox4g.isMetered() === false, '4g is not metered');

    // A flush that replays on a metered link emits metered-flush too.
    const apiRpc = function () { return Promise.resolve({ success: true }); };
    const outboxMetered = loadOutbox({ apiRpc, navigator: { connection: { saveData: true, effectiveType: '4g' } } });
    const o = outboxMetered._test;
    await outboxMetered.enqueue('trip.save', ['active', DRAFT], { idempotencyKey: 'm1' });
    const result = await outboxMetered.flush();
    t.assert(result.replayed === 1, 'flush still proceeds on metered (never strands user work)');
    t.assert(o.events.some(e => e.pluginId === 'offline-outbox' && e.eventType === 'metered-flush' && e.data.replayed === 1),
      'emits (offline-outbox, metered-flush) with replayed count');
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

  await tester.group('IDB write failure migrates queued items to the localStorage fallback', async (t) => {
    const queued = {
      id: 'ob-seed', kind: 'trip.save', payload: ['active', DRAFT], idempotencyKey: 'seed',
      createdAt: Date.now() - 10, attempts: 0, status: 'pending', error: null,
    };
    const fake = makeFakeIndexedDB([queued], { failPut: true });
    const outbox = loadOutbox({ indexedDB: fake });

    const before = await outbox.pending();
    t.assert(before.length === 1 && before[0].id === 'ob-seed',
      'the seeded IDB item is visible before the failure');

    const item = await outbox.enqueue('trip.save', ['active', DRAFT], { idempotencyKey: 'new' });
    t.assert(item && item.idempotencyKey === 'new', 'enqueue succeeds on the fallback after the failed write');

    const after = await outbox.pending();
    t.assert(after.length === 2, 'the item already in IDB survives the fallback (got ' + after.length + ')');
    t.assert(after.some((it) => it.id === 'ob-seed') && after.some((it) => it.idempotencyKey === 'new'),
      'both the migrated item and the new one are queued');
  });

  await tester.group('a failed replay backs off instead of re-counting every event', async (t) => {
    const outbox = loadOutbox({});
    const item = await outbox.enqueue('trip.save', ['active', DRAFT], { idempotencyKey: 'b1' });
    const t0 = 1000000;
    const first = await outbox.markFailed(item.id, new Error('network down'), t0);
    t.assert(first.status === 'pending', 'a transient failure stays pending');
    t.assert(first.nextAttemptAt === t0 + 5000, 'and waits 5 s before its next try');
    const second = await outbox.markFailed(item.id, new Error('network down'), t0);
    t.assert(second.nextAttemptAt === t0 + 15000, 'a second failure backs off further (15 s)');
    const pending = await outbox.pending();
    t.assert(pending[0].attempts === 2, 'both attempts are recorded on the one item');
  });

  await tester.group('flush SKIPS an item that is still backing off', async (t) => {
    const calls = [];
    const apiRpc = function () {
      calls.push(arguments[0]);
      return Promise.resolve({ success: true });
    };
    const outbox = loadOutbox({ apiRpc });
    const item = await outbox.enqueue('trip.save', ['active', DRAFT], { idempotencyKey: 'b2' });
    const later = await outbox.enqueue('trip.save', ['active', DRAFT], { idempotencyKey: 'b3' });
    await outbox.markFailed(item.id, new Error('network down'));
    const result = await outbox.flush();
    t.assert(result.replayed === 1 && result.failed === 0 && result.deferred === 1,
      'the due item replays, the backing-off one is deferred (got ' + JSON.stringify(result) + ')');
    t.assert(calls.length === 1, 'and only one RPC was made');
    const pending = await outbox.pending();
    t.assert(pending.length === 1 && pending[0].id === item.id, 'the queue holds exactly the deferred item');
    t.assert(pending.some((it) => it.id === item.id), 'the backing-off item is not lost');
  });

  await tester.group('the retry budget ends in a BLOCKED item, not an endless loop', async (t) => {
    const calls = [];
    const apiRpc = function () { calls.push(arguments[0]); return Promise.reject(new Error('server 500')); };
    const outbox = loadOutbox({ apiRpc });
    const o = outbox._test;
    const item = await outbox.enqueue('trip.save', ['active', DRAFT], { idempotencyKey: 'cap' });
    let last = null;
    for (let i = 0; i < 8; i++) last = await outbox.markFailed(item.id, new Error('server 500'), 1);
    t.assert(last.status === 'blocked', 'the eighth attempt blocks the item');
    t.assert(last.blockedReason === 'exhausted', 'and says the budget is spent');
    t.assert(o.events.some((e) => e.eventType === 'blocked'), 'emits (offline-outbox, blocked) so a surface can tell the user');
    const blocked = await outbox.blocked();
    t.assert(blocked.length === 1 && blocked[0].id === item.id, 'it is listed as blocked');
    const pending = await outbox.pending();
    t.assert(pending.length === 0, 'and is no longer pending');
    const result = await outbox.flush();
    t.assert(result.replayed === 0 && calls.length === 0, 'a blocked item is never replayed');
  });

  await tester.group('a payload the server REFUSED blocks at once', async (t) => {
    const outbox = loadOutbox({});
    const item = await outbox.enqueue('trip.save', ['active', DRAFT], { idempotencyKey: 'ref' });
    const err = new Error('Invalid draft data');
    err.status = 422;
    const stored = await outbox.markFailed(item.id, err);
    t.assert(stored.status === 'blocked' && stored.blockedReason === 'refused',
      'a 422 is not retried (it would be refused again)');
    t.assert(stored.attempts === 1, 'after exactly one attempt');
  });

  await tester.group('retryBlocked reopens what a person can fix, never a refusal', async (t) => {
    const outbox = loadOutbox({});
    const auth = await outbox.enqueue('trip.save', ['active', DRAFT], { idempotencyKey: 'auth' });
    const bad = await outbox.enqueue('trip.save', ['active', DRAFT], { idempotencyKey: 'bad' });
    const authErr = new Error('Unauthorized'); authErr.status = 401;
    const badErr = new Error('Invalid'); badErr.status = 400;
    for (let i = 0; i < 8; i++) await outbox.markFailed(auth.id, authErr, 1);
    await outbox.markFailed(bad.id, badErr, 1);
    t.assert((await outbox.blocked()).length === 2, 'both are blocked to begin with');
    const reopened = await outbox.retryBlocked();
    t.assert(reopened === 1, 'only the fixable one is reopened');
    const pending = await outbox.pending();
    t.assert(pending.length === 1 && pending[0].id === auth.id, 'it is pending again');
    t.assert(pending[0].attempts === 0, 'with a fresh budget');
    t.assert((await outbox.blocked()).length === 1, 'the refusal stays blocked');
    const forced = await outbox.retryBlocked({ includeRefused: true });
    t.assert(forced === 1, 'and only an explicit includeRefused reopens it');
  });

  await tester.group('a new payload for the same key starts with a fresh budget', async (t) => {
    const outbox = loadOutbox({});
    const item = await outbox.enqueue('trip.save', ['active', DRAFT], { idempotencyKey: 'fresh' });
    for (let i = 0; i < 8; i++) await outbox.markFailed(item.id, new Error('500'), 1);
    t.assert((await outbox.blocked()).length === 1, 'blocked first');
    const again = await outbox.enqueue('trip.save', ['active', { ...DRAFT, tripName: 'v2' }],
      { idempotencyKey: 'fresh' });
    t.assert(again.status === 'pending' && again.attempts === 0,
      'a replacement is pending again with no attempts');
    t.assert((await outbox.blocked()).length === 0, 'and nothing is left blocked');
  });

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
