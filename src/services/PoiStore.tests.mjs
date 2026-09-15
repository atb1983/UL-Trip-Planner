/**
 * PoiStore.tests.mjs — the browser half of the global POI store.
 *
 * What matters here is the behaviour the map panel depends on:
 *   • reads are instant from the cache (and survive a reload);
 *   • writes never need the server to succeed locally, and the OUTBOX replays
 *     them in order once it arrives (a replayed add is an upsert by client id);
 *   • the server list wins on refresh, but a POI created offline is not erased
 *     by that refresh;
 *   • a cache written by ANOTHER account is never shown (shared-browser leak);
 *   • malformed cache data is dropped rather than rendered.
 *
 * Run with: node --test src/services/PoiStore.tests.mjs
 *           (also auto-discovered by scripts/run-all-tests.mjs)
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createPoiStore, POI_CACHE_KEY, MAX_POIS } from './PoiStore.mjs';

/** In-memory stand-in for TripDialedStorage (get/set over a plain object). */
function makeStorage(seed = null) {
  const data = new Map();
  if (seed !== null) data.set(POI_CACHE_KEY, JSON.stringify(seed));
  return {
    data,
    get(key, fallback) {
      if (!data.has(key)) return fallback;
      try { return JSON.parse(data.get(key)); } catch (_) { return fallback; }
    },
    set(key, value) { data.set(key, JSON.stringify(value)); },
    raw(key = POI_CACHE_KEY) { return JSON.parse(data.get(key)); },
  };
}

/** RPC fake that can be switched offline and records every call. */
function makeRpc({ fail = false, serverPois = [] } = {}) {
  const calls = [];
  const state = { fail };
  const rpc = async (method, ...args) => {
    calls.push([method, ...args]);
    if (state.fail) { const err = new Error('offline'); err.code = 'NETWORK'; throw err; }
    if (method === 'listPois') return { success: true, count: serverPois.length, pois: serverPois.map((p) => ({ ...p })) };
    if (method === 'addPoi') { state.added = (state.added || []).concat([args[0]]); return { success: true, poi: args[0] }; }
    if (method === 'updatePoi') { state.updated = (state.updated || []).concat([args]); return { success: true }; }
    if (method === 'deletePoi') { state.deleted = (state.deleted || []).concat([args[0]]); return { success: true }; }
    return {};
  };
  rpc.calls = calls;
  rpc.state = state;
  return rpc;
}

test('a cache hit is served synchronously, so the map paints before the server answers', () => {
  const storage = makeStorage({ v: 1, userId: 'u1', pois: [{ id: 'a', name: 'Camp', lat: 40, lon: -3 }], outbox: [] });
  const store = createPoiStore({ rpc: makeRpc(), storage, userId: 'u1' });
  assert.equal(store.snapshot().pois.length, 1);
  assert.equal(store.snapshot().pois[0].name, 'Camp');
  assert.equal(store.pending, 0);
});

test('writes apply locally and queue while the server is unreachable', async () => {
  const storage = makeStorage();
  const rpc = makeRpc({ fail: true });
  const store = createPoiStore({ rpc, storage, userId: 'u1' });

  await store.add({ name: 'Spring', lat: 40.1, lon: -3.1, pointType: 'water' });
  assert.equal(store.snapshot().pois.length, 1, 'the POI exists locally without the server');
  assert.equal(store.pending, 1, '...and its write is queued');
  assert.equal(rpc.calls.length, 1, 'the store tried the server once');
  assert.equal(storage.raw().outbox.length, 1, 'the queue survives a reload (it is cached)');

  await store.update(store.snapshot().pois[0].id, { note: 'dry in August' });
  await store.remove(store.snapshot().pois[0].id);
  assert.equal(store.snapshot().pois.length, 0);
  assert.equal(store.pending, 3, 'add + update + remove are all queued, in order');
  assert.deepEqual(storage.raw().outbox.map((e) => e.op), ['add', 'update', 'remove']);
});

test('the outbox replays IN ORDER once the server is back, and drains', async () => {
  const storage = makeStorage();
  const rpc = makeRpc({ fail: true });
  const store = createPoiStore({ rpc, storage, userId: 'u1' });
  const first = await store.add({ name: 'A', lat: 40, lon: -3 });
  const second = await store.add({ name: 'B', lat: 41, lon: -4 });
  assert.equal(store.pending, 2);

  rpc.state.fail = false;
  // Only the REPLAY is under test here: each offline write also retried the
  // queue head, so earlier (failed) attempts are not part of this assertion.
  rpc.calls.length = 0;
  const result = await store.flush();
  assert.equal(result.ok, true);
  assert.equal(result.flushed, 2, 'both queued writes landed');
  assert.equal(store.pending, 0, 'and the queue is empty');
  const order = rpc.calls.filter((c) => c[0] === 'addPoi').map((c) => c[1].name);
  assert.deepEqual(order, ['A', 'B'], 'replay preserves creation order');
  assert.notEqual(first, second);
});

test('a failed replay stops the queue instead of letting a later write overtake', async () => {
  const storage = makeStorage();
  const rpc = makeRpc({ fail: true });
  const store = createPoiStore({ rpc, storage, userId: 'u1' });
  await store.add({ name: 'A', lat: 40, lon: -3 });
  await store.add({ name: 'B', lat: 41, lon: -4 });

  // Server accepts the first write, refuses the second.
  let n = 0;
  rpc.state.fail = false;
  rpc.mockImplementation = null;
  const original = rpc;
  const flaky = async (method, ...args) => {
    if (method === 'addPoi') {
      n++;
      if (n === 2) { const e = new Error('boom'); e.code = 'NETWORK'; throw e; }
    }
    return original(method, ...args);
  };
  flaky.calls = rpc.calls;
  const flakyStore = createPoiStore({ rpc: Object.assign(flaky, { calls: rpc.calls }), storage, userId: 'u1' });
  const res = await flakyStore.flush();
  assert.equal(res.ok, false);
  assert.equal(res.flushed, 1, 'the first entry landed');
  assert.equal(res.remaining, 1, 'the rest stays queued for the next attempt');
  assert.equal(flakyStore.snapshot().pois.length, 2, 'nothing is lost locally either');
});

test('a refresh keeps a POI created offline instead of erasing it', async () => {
  const storage = makeStorage();
  const rpc = makeRpc({ fail: true });
  const store = createPoiStore({ rpc, storage, userId: 'u1' });
  await store.add({ name: 'Offline camp', lat: 42, lon: -3 });

  // The server answers with a DIFFERENT list (it never saw the queued POI).
  rpc.state.fail = false;
  rpc.calls.length = 0;
  const serverPois = [{ id: 'server-1', name: 'Server water', lat: 41, lon: -2 }];
  const withServer = createPoiStore({
    rpc: async (m, ...a) => (m === 'listPois' ? { pois: serverPois } : {}),
    storage: makeStorage(storage.raw()),
    userId: 'u1',
  });
  await withServer.hydrate();
  const names = withServer.snapshot().pois.map((p) => p.name).sort();
  assert.deepEqual(names, ['Offline camp', 'Server water'],
    'the queued add is merged on top of the authoritative server list');
});

test('a cache that belongs to another account is never shown', () => {
  const storage = makeStorage({ v: 1, userId: 'user-a', pois: [{ id: 'a', name: 'A camp', lat: 40, lon: -3 }], outbox: [] });
  const store = createPoiStore({ rpc: makeRpc(), storage, userId: 'user-b' });
  assert.equal(store.snapshot().pois.length, 0, 'user-b sees none of user-a POIs on a shared browser');
  assert.equal(store.userId, 'user-b', 'and the record is re-stamped for the new owner');
});

test('resetForUser clears the list and the queue when the account changes', () => {
  const storage = makeStorage({ v: 1, userId: 'user-a', pois: [], outbox: [{ op: 'add', poi: { id: 'x', name: 'X', lat: 1, lon: 1 } }] });
  const store = createPoiStore({ rpc: makeRpc({ fail: true }), storage, userId: 'user-a' });
  assert.equal(store.pending, 1);
  store.resetForUser('user-b');
  assert.equal(store.pending, 0, 'the previous account outbox is dropped');
  assert.equal(store.snapshot().pois.length, 0);
  assert.equal(storage.raw().userId, 'user-b');
});

test('malformed cached data is dropped, good rows survive', () => {
  const storage = makeStorage({
    v: 1,
    userId: 'u1',
    pois: [
      { id: 'ok', name: 'Good', lat: 40, lon: -3 },
      { id: 'no-name', lat: 40, lon: -3 },
      { id: 'nan', name: 'NaN', lat: 'x', lon: -3 },
      null,
      { id: 'ok2', name: 'Also good', lat: 41, lon: -4 },
    ],
    outbox: [{ op: 'add', poi: { id: 'q', name: 'Queued', lat: 42, lon: -5 } }, 'garbage', { nope: true }],
  });
  const store = createPoiStore({ rpc: makeRpc(), storage, userId: 'u1' });
  assert.deepEqual(store.snapshot().pois.map((p) => p.name), ['Good', 'Also good']);
  assert.equal(store.pending, 1, 'only the well-formed queue entry survives');
});

test('a non-object cache is treated as empty, not fatal', () => {
  for (const seed of ['not json', 42, [], { v: 1, userId: 'u1', pois: 'nope', outbox: 'nope' }]) {
    const storage = makeStorage();
    storage.data.set(POI_CACHE_KEY, typeof seed === 'string' ? seed : JSON.stringify(seed));
    const store = createPoiStore({ rpc: makeRpc(), storage, userId: 'u1' });
    assert.equal(store.snapshot().pois.length, 0);
    assert.equal(store.pending, 0);
  }
});

test('invalid input throws locally without queueing a doomed write', async () => {
  const storage = makeStorage();
  const rpc = makeRpc();
  const store = createPoiStore({ rpc, storage, userId: 'u1' });
  assert.throws(() => store.add({ name: '   ', lat: 40, lon: -3 }), /needs a name/);
  assert.throws(() => store.add({ name: 'X', lat: NaN, lon: -3 }), /finite coordinates/);
  assert.equal(store.pending, 0);
  assert.equal(rpc.calls.length, 0);
});

test('the local cap mirrors the server ceiling', async () => {
  const pois = [];
  for (let i = 0; i < MAX_POIS; i++) pois.push({ id: `p-${i}`, name: `P${i}`, lat: 40, lon: -3 });
  const storage = makeStorage({ v: 1, userId: 'u1', pois, outbox: [] });
  const store = createPoiStore({ rpc: makeRpc({ fail: true }), storage, userId: 'u1' });
  assert.throws(() => store.add({ name: 'one too many', lat: 40, lon: -3 }), /POI limit reached/);
  assert.equal(store.pending, 0, 'a refused add is never queued');
});

test('subscribers see local changes even when every write fails', async () => {
  const storage = makeStorage();
  const store = createPoiStore({ rpc: makeRpc({ fail: true }), storage, userId: 'u1' });
  const seen = [];
  const off = store.subscribe((snap, source) => seen.push([source, snap.pois.length]));
  await store.add({ name: 'Camp', lat: 40, lon: -3 });
  assert.deepEqual(seen.at(-1), ['add', 1], 'the panel is told to redraw from the local list');
  off();
  const before = seen.length;
  await store.add({ name: 'Camp 2', lat: 41, lon: -4 });
  assert.equal(seen.length, before, 'unsubscribing stops the notifications');
});

test('the runtime singleton refuses to exist without the app seams', async () => {
  const mod = await import('./PoiStore.mjs');
  mod.__resetPoiStoreForTests();
  assert.equal(mod.getPoiStore(), null, 'no window.API / TripDialedStorage → no store (no crash)');
  globalThis.window = {
    API: { rpc: async () => ({ pois: [] }) },
    TripDialedStorage: makeStorage(),
    __userIdentity: { id: 'u-9' },
  };
  const store = mod.getPoiStore();
  assert.ok(store, 'with both seams present the shared store is created');
  assert.equal(store.userId, 'u-9', 'and it is stamped with the signed-in user');
  delete globalThis.window;
  mod.__resetPoiStoreForTests();
});
