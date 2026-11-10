/**
 * js/cross-tab-sync.tests.js — one tab telling the others a domain changed.
 * =========================================================================
 *
 * Two tabs share one account. Every tab hydrates its own device mirrors, so a
 * change written in one tab left the other painting a stale list until it was
 * next foregrounded — and the user's next action there operated on data that no
 * longer exists. Blocking the second tab was rejected (read-only tabs are
 * legitimate and detection is racy), so the tabs coordinate instead.
 *
 * These tests drive the real relay in a vm sandbox: a mutation this tab wrote
 * is broadcast, a broadcast from another tab is turned into the DOM event
 * `appDataStore` revalidates on, malformed traffic is ignored, the `storage`
 * fallback works where BroadcastChannel is absent, and the module publishes no
 * window global.
 *
 * Run: node js/cross-tab-sync.tests.js
 */

'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const SRC = fs.readFileSync(path.join(__dirname, 'cross-tab-sync.mjs'), 'utf8')
  // Only the `export` keywords; the declarations stay, which is what the
  // sandbox drives. (No `export default` here — see the tombstones harness.)
  .replace(/^export /gm, '');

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

const STORAGE_KEY = 'td_sync_signal';
const CHANGED_EVENT = 'td:domain-changed';
const MUTATED_EVENT = 'td:domain-mutated';

function makeEnv(opts) {
  const options = opts || {};
  const listeners = {};
  const dispatched = [];
  const posted = [];
  const storage = new Map();

  class CustomEvent {
    constructor(type, init) { this.type = type; this.detail = (init || {}).detail; }
  }

  const sandbox = { console, Promise, Date, JSON, Object, String, Number, CustomEvent };
  sandbox.window = sandbox;
  sandbox.addEventListener = (type, fn) => { (listeners[type] = listeners[type] || []).push(fn); };
  sandbox.removeEventListener = (type, fn) => {
    const list = listeners[type] || [];
    const idx = list.indexOf(fn);
    if (idx !== -1) list.splice(idx, 1);
  };
  sandbox.dispatchEvent = (event) => { dispatched.push(event); return true; };
  sandbox.localStorage = {
    getItem(k) { return storage.has(k) ? storage.get(k) : null; },
    setItem(k, v) { storage.set(k, String(v)); },
  };

  let channel = null;
  if (options.withChannel !== false) {
    const channelListeners = {};
    channel = {
      posted,
      closed: false,
      postMessage(payload) { posted.push(payload); },
      addEventListener(type, fn) { (channelListeners[type] = channelListeners[type] || []).push(fn); },
      close() { this.closed = true; },
      emit(data) { (channelListeners.message || []).forEach((fn) => fn({ data })); },
    };
    sandbox.BroadcastChannel = function FakeBroadcastChannel() { return channel; };
  }

  vm.createContext(sandbox);
  vm.runInContext(SRC, sandbox, { filename: 'cross-tab-sync.mjs' });
  return { sandbox, listeners, dispatched, posted, channel, storage };
}

const fire = (listeners, type, event) => {
  (listeners[type] || []).forEach((fn) => fn(event));
};

(async () => {
  const tester = new SimpleTester();

  await tester.group('a mutation this tab wrote is broadcast, not echoed here', (t) => {
    const env = makeEnv();
    t.assert((env.listeners[MUTATED_EVENT] || []).length === 1,
      'the relay does not listen for this tab\'s own mutations');
    fire(env.listeners, MUTATED_EVENT, { detail: { domain: 'gear' } });
    t.assert(env.posted.length === 1 && env.posted[0].domain === 'gear',
      'the successful mutation was not broadcast to the other tabs');
    t.assert(env.posted[0].type === 'domain-changed',
      'the wire message needs a type or the receiver cannot tell what it is');
    t.assert(env.dispatched.length === 0,
      'the emitting tab re-announced its own change — the surface would refresh against its own write');
    t.assert(!env.storage.has(STORAGE_KEY),
      'the storage fallback was written even though BroadcastChannel carried the message (other tabs would see it twice)');
  });

  await tester.group('another tab\'s change becomes the DOM event the store revalidates on', (t) => {
    const env = makeEnv();
    t.assert(env.channel && (env.listeners || {}) !== null, 'precondition: a channel exists');
    env.channel.emit({ type: 'domain-changed', domain: 'crew' });
    t.assert(env.dispatched.length === 1 && env.dispatched[0].type === CHANGED_EVENT,
      'a broadcast from another tab must reach the page as td:domain-changed');
    t.assert(env.dispatched[0].detail.domain === 'crew',
      'the domain must survive the relay — it is what selects the hydrate');
    t.assert(env.dispatched[0].detail.source === 'cross-tab',
      'the event should say where it came from');
  });

  await tester.group('malformed or unknown traffic is ignored', (t) => {
    const env = makeEnv();
    env.channel.emit(null);
    env.channel.emit({ type: 'something-else', domain: 'gear' });
    env.channel.emit({ type: 'domain-changed' });
    env.channel.emit({ type: 'domain-changed', domain: 42 });
    t.assert(env.dispatched.length === 0,
      'a malformed message was turned into a change event — every tab would refresh on noise');
    fire(env.listeners, MUTATED_EVENT, {});
    fire(env.listeners, MUTATED_EVENT, { detail: {} });
    t.assert(env.posted.length === 0, 'a mutation event with no domain must not be broadcast');
  });

  await tester.group('the storage fallback carries the message where BroadcastChannel is absent', (t) => {
    const env = makeEnv({ withChannel: false });
    fire(env.listeners, MUTATED_EVENT, { detail: { domain: 'savedRoutes' } });
    t.assert(env.storage.has(STORAGE_KEY),
      'without BroadcastChannel the change must still be written for the other tabs');
    const written = JSON.parse(env.storage.get(STORAGE_KEY));
    t.assert(written && written.domain === 'savedRoutes', 'the fallback payload names the domain');

    // A storage event for anything else is not a change signal.
    fire(env.listeners, 'storage', { key: 'td_saved_routes', newValue: '[]' });
    t.assert(env.dispatched.length === 0, 'an unrelated storage write was treated as a domain change');
    fire(env.listeners, 'storage', { key: STORAGE_KEY, newValue: env.storage.get(STORAGE_KEY) });
    t.assert(env.dispatched.length === 1 && env.dispatched[0].detail.domain === 'savedRoutes',
      'the fallback signal must reach the page as td:domain-changed');
  });

  await tester.group('teardown stops the relay, and nothing is published on window', (t) => {
    const env = makeEnv();
    t.assert(env.sandbox.stopCrossTabSync && typeof env.sandbox.stopCrossTabSync === 'function',
      'the relay must be stoppable (tests, and a shell that swaps documents)');
    env.sandbox.stopCrossTabSync();
    fire(env.listeners, MUTATED_EVENT, { detail: { domain: 'gear' } });
    t.assert(env.posted.length === 0, 'a stopped relay still broadcast');
    t.assert(env.channel && env.channel.closed === true, 'the channel must be closed on teardown');
    // The window-namespace gate exists because a bridge is a second API
    // surface; this module deliberately has none.
    t.assert(env.sandbox.crossTabSync === undefined && env.sandbox.CrossTabSync === undefined,
      'the relay published a window global — the events are the whole interface');
  });

  const ok = tester.report();
  if (typeof process !== 'undefined' && process.exit) process.exit(ok ? 0 : 1);
})();
