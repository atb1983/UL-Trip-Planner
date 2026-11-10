/**
 * domainSync.tests.js — session-level domain revalidation.
 * =========================================================================
 *
 * The app used to hydrate per MOUNT: a reload painted the device mirror and
 * nothing asked the server until the owning panel opened, so a change made on
 * another device stayed invisible (user report 2026-11). The registry in
 * appDataStore now runs each domain's hydrate at boot and when the tab comes
 * back, with a per-domain floor.
 *
 * These tests drive the REAL appDataStore source in a vm sandbox with mocked
 * document/window listeners:
 *   1. boot runs every registered domain once, and startDomainSync is idempotent
 *   2. foreground runs respect the per-domain floor
 *   3. offline skips; coming back online runs the domains
 *   4. one failing hydrate does not stop the others and can be retried
 *   5. hydration goes through the registered function (no direct writes here)
 *
 * Run:  node src/stores/domainSync.tests.js
 */

'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const SRC = fs.readFileSync(path.join(__dirname, 'appDataStore.mjs'), 'utf8');

function makeSandbox() {
  const listeners = { document: {}, window: {} };
  const sandbox = {
    console: { warn() {}, log() {}, error() {} },
    Promise: Promise,
    Date: Date,
    setTimeout: setTimeout,
    clearTimeout: clearTimeout,
    navigator: { onLine: true },
  };
  sandbox.window = sandbox;
  sandbox.document = {
    visibilityState: 'visible',
    addEventListener(type, fn) {
      (listeners.document[type] = listeners.document[type] || []).push(fn);
    },
  };
  // window.addEventListener — `window` IS the sandbox object.
  sandbox.addEventListener = function (type, fn) {
    (listeners.window[type] = listeners.window[type] || []).push(fn);
  };
  vm.createContext(sandbox);
  vm.runInContext(SRC, sandbox, { filename: 'appDataStore.mjs' });
  return { sandbox, store: sandbox.appDataStore, listeners };
}

function fire(listeners, scope, type) {
  const list = listeners[scope][type] || [];
  for (const fn of list) fn();
}

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

let passed = 0;
let failed = 0;
const failures = [];
function assert(cond, msg) {
  if (cond) { passed++; return; }
  failed++;
  failures.push(msg);
  console.log('  ✗ ' + msg);
}

async function main() {
  console.log('\ndomain sync: boot, foreground, online');

  // ── 1. Boot pass + idempotent start ─────────────────────────────────────
  {
    const { store, listeners } = makeSandbox();
    const calls = [];
    store.registerDomain({ id: 'a', hydrate: () => { calls.push('a'); } });
    store.registerDomain({ id: 'b', hydrate: () => { calls.push('b'); } });

    store.startDomainSync();
    store.startDomainSync();
    await tick();

    assert(calls.filter((x) => x === 'a').length === 1 && calls.filter((x) => x === 'b').length === 1,
      'boot hydrates every registered domain exactly once (got ' + calls.join(',') + ')');
    assert((listeners.document.visibilitychange || []).length === 1,
      'startDomainSync wires ONE visibility listener even when called twice');
    assert((listeners.window.online || []).length === 1 && (listeners.window.focus || []).length === 1,
      '…and one online + one focus listener');

    // Favourites is the store's own domain and is always registered.
    assert(calls.indexOf('favourites') === -1, 'the favourites domain hydrates through the store, not the test domains');
  }

  // ── 2. Foreground floor ─────────────────────────────────────────────────
  {
    const { store, listeners } = makeSandbox();
    let count = 0;
    store.registerDomain({ id: 'fast', hydrate: () => { count++; }, minIntervalMs: 25 });
    store.startDomainSync();
    await tick();
    assert(count === 1, 'boot ran the domain once');

    fire(listeners, 'document', 'visibilitychange');
    await tick();
    assert(count === 1,
      'an immediate foreground pass is throttled by the domain floor (got ' + (count - 1) + ' extra)');

    await new Promise((resolve) => setTimeout(resolve, 30));
    fire(listeners, 'document', 'visibilitychange');
    await tick();
    assert(count === 2, 'after the floor elapses the foreground pass hydrates again');

    // Hidden tabs do not revalidate.
    const hiddenEnv = makeSandbox();
    let hiddenCount = 0;
    hiddenEnv.sandbox.document.visibilityState = 'hidden';
    hiddenEnv.store.registerDomain({ id: 'hidden-probe', hydrate: () => { hiddenCount++; }, minIntervalMs: 1 });
    hiddenEnv.store.startDomainSync();
    await tick();
    hiddenCount = 0;
    await new Promise((resolve) => setTimeout(resolve, 5));
    fire(hiddenEnv.listeners, 'document', 'visibilitychange');
    assert(hiddenCount === 0, 'a hidden tab does not revalidate on visibilitychange');
  }

  // ── 3. Offline skip, online replay ──────────────────────────────────────
  {
    const { sandbox, store, listeners } = makeSandbox();
    let count = 0;
    store.registerDomain({ id: 'net', hydrate: () => { count++; }, minIntervalMs: 1 });
    store.startDomainSync();
    await tick();
    const bootCount = count;

    sandbox.navigator.onLine = false;
    await new Promise((resolve) => setTimeout(resolve, 5));
    fire(listeners, 'window', 'online');
    await tick();
    assert(count === bootCount, 'offline: the online event does not fan out requests');

    sandbox.navigator.onLine = true;
    fire(listeners, 'window', 'online');
    await tick();
    assert(count === bootCount + 1, 'back online: the domains revalidate');
  }

  // ── 4. A failing hydrate is contained and retryable ─────────────────────
  {
    const { store } = makeSandbox();
    let good = 0;
    let bad = 0;
    store.registerDomain({ id: 'bad', hydrate: () => { bad++; return Promise.reject(new Error('boom')); }, minIntervalMs: 1 });
    store.registerDomain({ id: 'good', hydrate: () => { good++; }, minIntervalMs: 1 });

    const results = await store.refreshDomains('boot');
    assert(bad === 1 && good === 1, 'one failing domain does not stop the others');
    assert(Array.isArray(results) && results.length >= 2, 'refreshDomains resolves a result per domain');

    await new Promise((resolve) => setTimeout(resolve, 5));
    await store.refreshDomains('foreground');
    assert(bad === 2, 'a failed hydrate is retried on the next pass (in-flight flag cleared)');
  }

  // ── 5. Revision gating ──────────────────────────────────────────────────
  {
    const env = makeSandbox();
    let revisions = { crew: 1 };
    let revCalls = 0;
    let hydrations = 0;
    env.sandbox.API = {
      rpc(method) {
        if (method === 'getSyncRevisions') { revCalls++; return Promise.resolve(revisions); }
        return Promise.resolve(null);
      },
    };
    env.store.registerDomain({
      id: 'crew-probe',
      revisionKey: 'crew',
      minIntervalMs: 1,
      hydrate: () => { hydrations++; },
    });

    env.store.startDomainSync();
    await tick();
    assert(hydrations === 1, 'boot hydrates the revision-keyed domain');
    assert(revCalls >= 1, 'boot reads the revisions for a baseline');

    await new Promise((resolve) => setTimeout(resolve, 5));
    await env.store.refreshDomains('foreground');
    assert(hydrations === 1, 'an unchanged revision skips the hydrate');

    revisions = { crew: 2 };
    await new Promise((resolve) => setTimeout(resolve, 5));
    await env.store.refreshDomains('foreground');
    assert(hydrations === 2, 'a moved revision hydrates that domain');

    env.sandbox.API.rpc = () => Promise.reject(new Error('revisions down'));
    await new Promise((resolve) => setTimeout(resolve, 5));
    await env.store.refreshDomains('foreground');
    assert(hydrations === 3, 'a failed revision read hydrates all (fail-open)');
  }

  // ── 6. Late registration (module scripts after the classic boot block) ──
  {
    const { store } = makeSandbox();
    let count = 0;
    store.startDomainSync();
    store.registerDomain({ id: 'late-module', hydrate: () => { count++; } });
    await tick();
    assert(count === 1, 'a domain registered after startDomainSync still gets its boot hydration');
  }

  // ── 7. Registration guards ──────────────────────────────────────────────
  {
    const { store } = makeSandbox();
    assert(store.registerDomain({ id: 'no-fn' }) === false, 'a domain without hydrate is rejected');
    assert(store.registerDomain(null) === false, 'null is rejected');
    assert(store.registerDomain({ id: 'ok', hydrate: () => {} }) === true, 'a well-formed domain is accepted');
    const pending = store.refreshDomain('missing', 'boot');
    assert(pending && typeof pending.then === 'function', 'an unknown domain resolves false instead of throwing');
    assert(await pending === false, '…and it really is false');
  }

  // ── 8. Cross-tab change signal ──────────────────────────────────────────
  {
    const { store, listeners } = makeSandbox();
    let count = 0;
    store.registerDomain({ id: 'gear', hydrate: () => { count++; }, minIntervalMs: 60_000 });
    store.startDomainSync();
    await tick();
    assert(count === 1, 'boot hydrates the gear domain once');

    const handlers = listeners.window['td:domain-changed'] || [];
    assert(handlers.length === 1,
      'startDomainSync must listen for a change another tab wrote (got ' + handlers.length + ' listeners)');

    fire(listeners, 'document', 'visibilitychange');
    await tick();
    assert(count === 1, 'precondition: an immediate foreground pass is still floored');

    handlers.forEach((fn) => fn({ detail: { domain: 'gear' } }));
    await tick();
    assert(count === 2,
      'a change announced by another tab must hydrate the mapped domain despite the floor (got ' +
      (count - 1) + ' extra hydration(s))');

    handlers.forEach((fn) => fn({ detail: { domain: 'savedRoutes' } }));
    await tick();
    assert(count === 2, 'a domain that is not registered here is ignored');

    handlers.forEach((fn) => fn({}));
    await tick();
    assert(count === 2, 'a signal without a domain is ignored');
  }

  console.log('\n' + passed + ' passed, ' + failed + ' failed');
  if (failed) {
    failures.forEach((f) => console.log('  - ' + f));
    process.exit(1);
  }
  console.log('domainSync.tests.js: session-level revalidation contract verified');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
