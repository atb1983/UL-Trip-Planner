/**
 * gearClosetStore.refresh.tests.js — re-reading the AUTHORITATIVE closet.
 *
 * User report that this exists for: "I added the element but this list is not
 * updated after I added it, nor the gear checklist as the element says 'not in
 * closet'. It seems we are not updating after adding or editing gear closet
 * elements."
 *
 * The closet dialog writes the SERVER and the AllGearManager modal. Every local
 * reader (Gear Pack, Gear Weight, Pitch, the optimizer) resolves through this
 * store's cache instead, so an item created a second ago was absent from the
 * pack's read: its ghost row kept the NOT IN CLOSET badge and "Not in your
 * closet" kept listing what the user had just added. `refresh()` is the one path
 * that turns the server's answer into the pair, with the store's own rules:
 *
 *   • both storage keys and the global move together (the 67→53 incident);
 *   • a tombstoned name never comes back from a read (a delete is owed);
 *   • an answer that a NEWER local write did not see is dropped (the epoch);
 *   • concurrent callers share ONE request;
 *   • no API / a failed request resolves `false` and touches nothing;
 *   • the change is announced on both buses (`gear/closet:changed` and the DOM
 *     event the pack's caches invalidate on).
 *
 * Run: node src/stores/gearClosetStore.refresh.tests.js
 */

'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');

// ─── SimpleTester (the repo's in-house, no-dependency pattern) ──────────────
class SimpleTester {
  constructor() { this.passed = 0; this.failed = 0; this.failures = []; }
  group(name, fn) {
    console.log(`\n${name}`);
    const t = new SimpleTester();
    return Promise.resolve(fn(t)).then(() => {
      this.passed += t.passed; this.failed += t.failed;
      this.failures.push(...t.failures);
    });
  }
  assert(cond, msg) {
    if (cond) { this.passed++; }
    else { this.failed++; this.failures.push(msg); console.log(`  ✗ ${msg}`); }
  }
  report() {
    console.log(`\n${this.passed} passed, ${this.failed} failed`);
    if (this.failed > 0) this.failures.forEach((f) => console.log(`  - ${f}`));
    return this.failed === 0;
  }
}

const CLOSET_STORE_SRC = fs.readFileSync(path.join(__dirname, 'gearClosetStore.mjs'), 'utf8');
const PENDING_DELETES_SRC = fs.readFileSync(path.join(__dirname, 'pendingDeletes.mjs'), 'utf8');

/** ESM source → classic-script source (see the tombstones test for why). */
const stripEsm = (src) => src
  .replace(/^\s*import\s+[^;]+;\s*$/gm, '')
  .replace(/^\s*export\s+default\s+[^;]*;\s*$/gm, '')
  .replace(/^\s*export\s+/gm, '');

/**
 * A store in a vm sandbox with storage, an event bus and a scripted RPC.
 * `rpc` receives the method name and returns a promise (or throws).
 */
function loadStore(opts) {
  const o = opts || {};
  const backing = Object.assign({}, o.storage || {});
  const events = [];
  const domEvents = [];
  const sandbox = { console, Promise, Date, Object, JSON, Array, String, Number, Math };
  sandbox.localStorage = {
    getItem(k) { return Object.prototype.hasOwnProperty.call(backing, k) ? backing[k] : null; },
    setItem(k, v) { backing[k] = String(v); },
    removeItem(k) { delete backing[k]; },
  };
  sandbox.window = sandbox;
  if (o.withDomEvents) {
    sandbox.CustomEvent = function CustomEvent(type, init) { this.type = type; this.detail = (init || {}).detail; };
    sandbox.dispatchEvent = function (ev) { domEvents.push(ev); return true; };
  }
  sandbox.PluginEventBus = { emit(plugin, name, payload) { events.push([plugin, name, payload]); } };
  if (o.rpc) {
    sandbox.API = {
      rpc(method) {
        sandbox.rpcCalls = (sandbox.rpcCalls || []).concat([method]);
        return o.rpc(method);
      },
    };
  }
  vm.createContext(sandbox);
  vm.runInContext(stripEsm(PENDING_DELETES_SRC), sandbox, { filename: 'pendingDeletes.mjs' });
  vm.runInContext(stripEsm(CLOSET_STORE_SRC), sandbox, { filename: 'gearClosetStore.mjs' });
  return { store: sandbox.window.gearClosetStore, backing, events, domEvents, sandbox };
}

(async () => {
  const tester = new SimpleTester();

  await tester.group('refresh writes the server answer through the ONE writer', (t) => {
    const { store, backing, events } = loadStore({
      storage: { td_gear_closet: JSON.stringify([{ name: 'Old Tent' }]) },
      rpc: () => Promise.resolve([{ name: 'Old Tent' }, { name: 'Merino Base Layer', category: 'Clothing' }]),
    });
    return store.refresh().then((ok) => {
      t.assert(ok === true, 'a successful read reports that the store was rewritten');
      const written = JSON.parse(backing.td_gear_closet);
      t.assert(written.length === 2 && written[1].name === 'Merino Base Layer',
        'the new item is in the cache the pack reads (got ' + JSON.stringify(written.map((i) => i.name)) + ')');
      t.assert(backing.trip_dialed_master_gear_cache === backing.td_gear_closet,
        'and BOTH keys hold the same bytes — a divergent pair resurrects a stale list');
      t.assert(Array.isArray(store.read()) && store.read().length === 2,
        'read() answers from the refreshed cache without touching storage again');
      t.assert(events.some((e) => e[1] === 'closet:changed'),
        'the change is announced, so the surfaces that mirror the closet repaint');
    });
  });

  await tester.group('a tombstoned name never comes back from a read', (t) => {
    // A delete is OWED: the server can still answer with the row the user threw
    // away, and applying it would resurrect the item they deleted.
    const { store, backing } = loadStore({
      rpc: () => Promise.resolve([{ name: 'rainshell' }, { name: 'Headlamp' }]),
    });
    store.addTombstones(['rainshell']);
    return store.refresh().then(() => {
      const written = JSON.parse(backing.td_gear_closet);
      t.assert(written.length === 1 && written[0].name === 'Headlamp',
        'the owed delete is filtered out of the cache (got ' + JSON.stringify(written.map((i) => i.name)) + ')');
      t.assert(store.hasTombstone('rainshell'), 'and the record stays until the delete is confirmed');
    });
  });

  await tester.group('an answer a newer local write did not see is dropped', (t) => {
    // The closet's own fetch guards this with `mutationToken`; the store-level
    // refresh is a fetch too, so it must answer to the same epoch or it can undo
    // a just-confirmed edit with a list captured before it.
    let resolve = null;
    const { store, backing } = loadStore({
      storage: { td_gear_closet: JSON.stringify([{ name: 'Old Tent' }]) },
      rpc: () => new Promise((res) => { resolve = res; }),
    });
    const pending = store.refresh();
    store.write([{ name: 'Old Tent' }, { name: 'Just Edited' }]);
    resolve([{ name: 'Old Tent' }]);
    return pending.then((ok) => {
      t.assert(ok === false, 'the stale resolve reports that it was not applied');
      const written = JSON.parse(backing.td_gear_closet);
      t.assert(written.length === 2 && written[1].name === 'Just Edited',
        'and the user\u2019s write survives it (got ' + JSON.stringify(written.map((i) => i.name)) + ')');
    });
  });

  await tester.group('concurrent callers share one request', (t) => {
    // The dialog and the surface that opened it both react to one save; two
    // parallel reads would race each other's write for no gain.
    let calls = 0;
    const { store } = loadStore({
      rpc: () => { calls++; return Promise.resolve([{ name: 'Headlamp' }]); },
    });
    const a = store.refresh();
    const b = store.refresh();
    return Promise.all([a, b]).then(() => {
      t.assert(calls === 1, 'one save costs one read of the library (got ' + calls + ')');
      t.assert(a === b, 'and both callers await the same promise');
    });
  });

  await tester.group('no API, or a failed read, resolves false and touches nothing', (t) => {
    const noApi = loadStore({ storage: { td_gear_closet: JSON.stringify([{ name: 'Old Tent' }]) } });
    return noApi.store.refresh().then((ok) => {
      t.assert(ok === false, 'a host without the RPC seam reports no refresh');
      t.assert(noApi.backing.td_gear_closet === JSON.stringify([{ name: 'Old Tent' }]),
        'and leaves the existing cache exactly as it was');

      const failing = loadStore({
        storage: { td_gear_closet: JSON.stringify([{ name: 'Old Tent' }]) },
        rpc: () => Promise.reject(new Error('offline')),
      });
      return failing.store.refresh();
    }).then((ok) => {
      t.assert(ok === false, 'a rejected read resolves false rather than throwing at the caller');
    });
  });

  await tester.group('the change also reaches the DOM bus the pack invalidates on', (t) => {
    const { store, domEvents } = loadStore({
      withDomEvents: true,
      rpc: () => Promise.resolve([{ name: 'Headlamp' }]),
    });
    return store.refresh().then(() => {
      t.assert(domEvents.some((e) => e.type === 'td:gear-closet-changed'),
        'a write dispatches td:gear-closet-changed (GearPackCore listens for it)');
      t.assert(domEvents.every((e) => !e.detail || typeof e.detail.count === 'number'),
        'with the count in the detail, matching the store\u2019s other announcement');
    });
  });

  const ok = tester.report();
  if (!ok) process.exitCode = 1;
})();
