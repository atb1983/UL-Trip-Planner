/**
 * js/saved-routes-sync.tests.js — account-backed saved-route library.
 * =========================================================================
 *
 * The device store (`td_saved_routes`) is what every surface renders from, so
 * the sync module has to merge the account list into it without dropping the
 * local-only metadata and without resurrecting a delete. These tests run the
 * real module in a vm sandbox with a fake API + localStorage.
 *
 * Run: node js/saved-routes-sync.tests.js
 */

'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const SRC = fs.readFileSync(path.join(__dirname, 'saved-routes-sync.mjs'), 'utf8')
  // The module's only export statement; removing it leaves the function
  // declarations on the vm context, which is what the tests drive.
  .replace(/\nexport \{[\s\S]*?\};\s*$/, '\n');

function makeEnv({ server = [], local = [], tombstones = [], failDelete = false } = {}) {
  const storage = new Map();
  storage.set('td_saved_routes', JSON.stringify(local));
  if (tombstones.length) storage.set('td_saved_routes_deleted', JSON.stringify(tombstones));

  const calls = [];
  const handlers = {};
  const sandbox = {
    console: { warn() {}, log() {}, error() {} },
    Promise,
    Date,
    JSON,
    Array,
    Object,
    String,
    Number,
    Map,
    Set,
    setTimeout,
  };
  sandbox.window = sandbox;
  sandbox.localStorage = {
    getItem(key) { return storage.has(key) ? storage.get(key) : null; },
    setItem(key, value) { storage.set(key, String(value)); },
  };
  sandbox.TripDialedStorage = {
    get(key, fallback) {
      try { return storage.has(key) ? JSON.parse(storage.get(key)) : fallback; } catch (_) { return fallback; }
    },
    set(key, value) { storage.set(key, JSON.stringify(value)); },
  };
  sandbox.PluginEventBus = { emit() {} };
  sandbox.addEventListener = (type, fn) => { (handlers[type] = handlers[type] || []).push(fn); };
  sandbox.API = {
    rpc(method, arg) {
      calls.push([method, arg]);
      if (method === 'listSavedRoutes') return Promise.resolve(server);
      if (method === 'saveSavedRoute') return Promise.resolve({ success: true });
      if (method === 'deleteSavedRoute') {
        return failDelete ? Promise.reject(new Error('offline')) : Promise.resolve({ success: true });
      }
      return Promise.resolve(null);
    },
  };
  sandbox.appDataStore = {
    registrations: [],
    registerDomain(domain) { this.registrations.push(domain); return true; },
  };
  vm.createContext(sandbox);
  vm.runInContext(SRC, sandbox, { filename: 'saved-routes-sync.mjs' });
  return { sandbox, storage, calls, handlers };
}

function readStore(storage, key) {
  try { return JSON.parse(storage.get(key) || 'null'); } catch (_) { return null; }
}

let passed = 0;
let failed = 0;
function assert(cond, msg) {
  if (cond) { passed++; return; }
  failed++;
  console.log('  ✗ ' + msg);
}

async function main() {
  // 1. Hydration merges the account list into the device store, keeps local
  // metadata, seeds local-only routes, and registers the revision domain.
  {
    const env = makeEnv({
      server: [{ id: 'srv-1', name: 'Server route', distance: 10, createdAt: 2000 }],
      local: [
        { id: 'loc-1', name: 'Local only', distance: 4, createdAt: 1000 },
        { id: 'srv-1', name: 'Old local name', distance: 9, createdAt: 2000, mapCacheAt: 99 },
      ],
    });
    assert(env.sandbox.appDataStore.registrations.length === 1,
      'the module registers one hydration domain');
    const reg = env.sandbox.appDataStore.registrations[0];
    assert(reg.id === 'saved-routes' && reg.revisionKey === 'savedRoutes',
      'the registered domain matches the server revision key');

    const ok = await env.sandbox.hydrateSavedRoutes();
    assert(ok === true, 'hydration succeeds');
    const merged = readStore(env.storage, 'td_saved_routes');
    assert(merged.length === 2, 'the local-only route and the server route both survive');
    const serverRoute = merged.find((r) => r.id === 'srv-1');
    assert(serverRoute.name === 'Server route', 'server fields win for the same id');
    assert(serverRoute.mapCacheAt === 99, 'local-only metadata on a server route is preserved');
    assert(env.calls.some((c) => c[0] === 'saveSavedRoute' && c[1].id === 'loc-1'),
      'a local-only route is seeded to the account');
    assert(!env.calls.some((c) => c[0] === 'saveSavedRoute' && c[1].id === 'srv-1'),
      'an existing server route is not re-uploaded');
  }

  // 2. Push uploads a changed route once, then dedupes the identical payload.
  {
    const env = makeEnv();
    await env.sandbox.pushSavedRoutes([{ id: 'r1', name: 'A', createdAt: 1 }]);
    assert(env.calls.filter((c) => c[0] === 'saveSavedRoute').length === 1,
      'a new route is uploaded');
    await env.sandbox.pushSavedRoutes([{ id: 'r1', name: 'A', createdAt: 1 }]);
    assert(env.calls.filter((c) => c[0] === 'saveSavedRoute').length === 1,
      'an unchanged payload is not uploaded twice');
    await env.sandbox.pushSavedRoutes([{ id: 'r1', name: 'Edited', createdAt: 1 }]);
    assert(env.calls.filter((c) => c[0] === 'saveSavedRoute').length === 2,
      'an edited payload is uploaded');
  }

  // 3. Delete removes the device copy, writes a tombstone, and clears it once
  // the server confirms.
  {
    const env = makeEnv({ local: [{ id: 'r1', name: 'A' }, { id: 'r2', name: 'B' }] });
    await env.sandbox.deleteSavedRoute('r1');
    assert(readStore(env.storage, 'td_saved_routes').map((r) => r.id).join(',') === 'r2',
      'the device copy loses the deleted route');
    const tombstones = readStore(env.storage, 'td_saved_routes_deleted');
    assert(Array.isArray(tombstones) && tombstones.length === 0,
      'a confirmed delete clears its tombstone');
    assert(env.calls.some((c) => c[0] === 'deleteSavedRoute' && c[1] === 'r1'),
      'the delete reaches the account');
  }

  // 4. An offline delete keeps the tombstone so the next list read cannot
  // resurrect the route.
  {
    const env = makeEnv({ local: [{ id: 'r1', name: 'A' }], failDelete: true });
    await env.sandbox.deleteSavedRoute('r1');
    const tombstones = readStore(env.storage, 'td_saved_routes_deleted');
    assert(tombstones.some((t) => t.id === 'r1'), 'a failed delete is tombstoned');
  }

  // 5. A tombstoned id is filtered out of a server list on the next hydrate
  // while its delete is still unconfirmed (the server copy here is the stale
  // read that would otherwise resurrect it).
  {
    const env = makeEnv({
      server: [{ id: 'r1', name: 'Resurrected?' }, { id: 'r2', name: 'Keep' }],
      local: [],
      tombstones: [{ id: 'r1', at: 1 }],
      failDelete: true,
    });
    await env.sandbox.hydrateSavedRoutes();
    const merged = readStore(env.storage, 'td_saved_routes');
    assert(merged.map((r) => r.id).join(',') === 'r2',
      'the tombstone suppresses the server row until its delete is retried');
  }

  // 6b. A push never re-uploads a route whose delete is still owed.
  {
    const env = makeEnv({ tombstones: [{ id: 'dead', at: 1 }] });
    await env.sandbox.pushSavedRoutes([
      { id: 'dead', name: 'Deleted but still on a stale surface' },
      { id: 'live', name: 'Live' },
    ]);
    const saved = env.calls.filter((c) => c[0] === 'saveSavedRoute').map((c) => String(c[1] && c[1].id));
    assert(saved.join(',') === 'live',
      'a push re-uploaded a route whose delete is still owed — the tombstoned row is recreated in the account');
  }

  // 6. Writer events drive uploads without a window global.
  {
    const env = makeEnv();
    const saveHandlers = env.handlers['saved-routes:save-requested'] || [];
    const deleteHandlers = env.handlers['saved-routes:delete-requested'] || [];
    assert(saveHandlers.length === 1 && typeof saveHandlers[0] === 'function'
      && deleteHandlers.length === 1 && typeof deleteHandlers[0] === 'function',
      'the module listens for the writers\' save/delete requests');
    env.handlers['saved-routes:save-requested'][0]({ detail: { routes: [{ id: 'evt-1', name: 'Event' }] } });
    await new Promise((resolve) => setTimeout(resolve, 0));
    assert(env.calls.some((c) => c[0] === 'saveSavedRoute' && c[1].id === 'evt-1'),
      'the save event uploads the route');
  }

  console.log('\n' + passed + ' passed, ' + failed + ' failed');
  if (failed) process.exit(1);
  console.log('saved-routes-sync.tests.js: account sync contract verified');
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
