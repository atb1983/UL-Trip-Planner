'use strict';

/**
 * Global POI domain tests.
 *
 * The store exists so a user's map POIs survive the route they were dropped
 * on: they are user-owned places, not route waypoints. These tests pin the
 * persistence contract — per-user isolation, the allowlist projection, the
 * idempotent add the offline outbox replays against, and the per-user cap —
 * with an in-memory stand-in for the `poi_places` collection.
 */

const assert = require('node:assert/strict');
const {
  POI_METHODS, POI_FIELDS, MAX_POIS_PER_USER, createPoisHandler, projectPoi,
} = require('./pois');
const { rpcSchemas } = require('../rpc-schemas');

/** Minimal in-memory `poi_places` collection: only what the handler uses. */
function makeFakeDb() {
  const docs = new Map(); // `${userId}:${id}` → doc
  const calls = [];
  const key = (userId, id) => `${userId}:${id}`;
  const matches = (doc, filter) => Object.keys(filter).every((k) => doc[k] === filter[k]);
  const strip = (doc, projection) => {
    if (!projection) return { ...doc };
    const out = { ...doc };
    for (const field of Object.keys(projection)) if (!projection[field]) delete out[field];
    return out;
  };

  const collection = {
    find(filter, options = {}) {
      calls.push(['find', filter]);
      let rows = [...docs.values()].filter((d) => matches(d, filter))
        .sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt))
        .map((d) => strip(d, options.projection));
      return {
        sort(sortSpec) { assert.deepEqual(sortSpec, { createdAt: 1 }, 'listing order is creation order'); return this; },
        limit(max) { assert.equal(max, MAX_POIS_PER_USER); return this; },
        async toArray() { return rows; },
      };
    },
    async findOne(filter) {
      calls.push(['findOne', filter]);
      for (const doc of docs.values()) if (matches(doc, filter)) return { ...doc };
      return null;
    },
    async countDocuments(filter) {
      calls.push(['countDocuments', filter]);
      return [...docs.values()].filter((d) => matches(d, filter)).length;
    },
    async updateOne(filter, update, options = {}) {
      calls.push(['updateOne', filter]);
      const k = key(filter.userId, filter.id);
      const existed = docs.has(k);
      const current = docs.get(k) || {};
      docs.set(k, {
        ...(existed ? current : (update.$setOnInsert || {})),
        ...(update.$set || {}),
      });
      return { modifiedCount: existed ? 1 : 0, upsertedCount: existed ? 0 : 1 };
    },
    async findOneAndUpdate(filter, update, options = {}) {
      calls.push(['findOneAndUpdate', filter, update]);
      const k = key(filter.userId, filter.id);
      if (!docs.has(k)) return options.returnDocument === 'after' ? { value: null } : null;
      const next = { ...docs.get(k), ...(update.$set || {}) };
      docs.set(k, next);
      return { value: strip(next, options.projection), lastErrorObject: { updatedExisting: true } };
    },
    async deleteOne(filter) {
      calls.push(['deleteOne', filter]);
      const existed = docs.delete(key(filter.userId, filter.id));
      return { deletedCount: existed ? 1 : 0 };
    },
  };

  return {
    docs, calls,
    db: { collection(name) { assert.equal(name, 'poi_places', 'the handler owns one collection'); return collection; } },
  };
}

async function run() {
  let tick = 1700000000000;
  const { db, docs } = makeFakeDb();
  const handler = createPoisHandler({ getDb: () => db, now: () => new Date(++tick) });

  // ── Allowlist + schema registration ────────────────────────────────
  assert.deepEqual([...POI_METHODS].sort(), ['addPoi', 'deletePoi', 'listPois', 'updatePoi']);
  assert.equal(handler.canHandle('listPois'), true);
  assert.equal(handler.canHandle('addPoi'), true);
  assert.equal(handler.canHandle('getFavouritePlaces'), false, 'POIs are not favourites');
  assert.equal(handler.canHandle('saveRoute'), false);
  for (const method of ['listPois', 'addPoi', 'updatePoi', 'deletePoi']) {
    assert.equal(typeof rpcSchemas[method], 'object', `${method} is allowlisted in rpc-schemas`);
  }
  assert.equal(rpcSchemas.listPois.safeParse([]).success, true);
  assert.equal(rpcSchemas.addPoi.safeParse([{ name: 'Camp', lat: 40.1, lon: -3.2 }]).success, true);
  assert.equal(rpcSchemas.addPoi.safeParse([{ name: 'Camp', lat: 91, lon: -3.2 }]).success, false,
    'out-of-range latitude is rejected at the allowlist layer');
  assert.equal(rpcSchemas.addPoi.safeParse([{ name: 'Camp', lon: -3.2 }]).success, false, 'lat is required');
  assert.equal(rpcSchemas.updatePoi.safeParse(['poi-1', {}]).success, false, 'an empty patch is rejected');
  assert.equal(rpcSchemas.deletePoi.safeParse(['poi-1']).success, true);

  // Unknown keys are stripped by the schema and never reach the projection.
  const parsed = rpcSchemas.addPoi.safeParse([{ name: 'Camp', lat: 40.1, lon: -3.2, evil: 'x', userId: 'attacker' }]);
  assert.equal(parsed.success, true);
  assert.equal('evil' in parsed.data[0], false);
  assert.equal('userId' in parsed.data[0], false);

  // ── projectPoi: the allowlist itself ───────────────────────────────
  const projected = projectPoi({
    name: '  Shelter  ', lat: 40.1, lon: -3.2, pointType: 'shelter',
    _id: 'attacker', userId: 'attacker', '$where': 'x', 'profile.secret': 'x',
  });
  assert.equal(projected.ok, true);
  assert.equal(projected.poi.name, 'Shelter', 'name is trimmed');
  assert.deepEqual(Object.keys(projected.poi).sort(), ['customPointType', 'elev', 'lat', 'lon', 'name', 'note', 'pointType'],
    'only allowlisted fields survive projection');
  assert.equal(projectPoi({ name: '', lat: 1, lon: 1 }).ok, false, 'a blank name is refused');
  assert.equal(projectPoi({ name: 'X', lat: NaN, lon: 1 }).ok, false, 'NaN coordinates are refused');
  assert.equal(projectPoi({ name: 'X', lat: Infinity, lon: 1 }).ok, false);
  assert.equal(projectPoi({ name: 'X', lat: 1 }).ok, false, 'a missing longitude is refused');
  assert.equal(projectPoi(null).ok, false);

  // ── userId is required ─────────────────────────────────────────────
  await assert.rejects(() => handler.execute('listPois', [], ''), /user ID is required/);
  await assert.rejects(() => handler.execute('addPoi', [{ name: 'X', lat: 1, lon: 1 }], null), /user ID is required/);

  // ── add: server-assigned id, projection, idempotency ───────────────
  const added = await handler.execute('addPoi', [{
    name: 'Wild shelter', lat: 42.5, lon: -3.5, pointType: 'shelter', note: 'flat ground',
    userId: 'attacker', _id: 'attacker-id', '$where': 'x',
  }], 'user-a');
  assert.equal(added.success, true);
  assert.equal(added.created, true, 'a fresh POI reports created:true');
  assert.match(added.poi.id, /^[0-9a-f-]{36}$|^poi-/, 'the server assigns an id');
  assert.equal(added.poi.name, 'Wild shelter');
  assert.equal(added.poi.userId, undefined, 'the DTO never carries userId');
  assert.equal(added.poi._id, undefined, 'the DTO never carries _id');
  const poiId = added.poi.id;

  const replay = await handler.execute('addPoi', [{ id: poiId, name: 'Wild shelter', lat: 42.5, lon: -3.5 }], 'user-a');
  assert.equal(replay.created, false, 'replaying the same id is an upsert, not a duplicate');
  assert.equal((await handler.execute('listPois', [], 'user-a')).count, 1, 'the outbox replay lands exactly once');

  // A client-supplied id is honoured (the offline queue needs it).
  const clientId = await handler.execute('addPoi', [
    { id: 'client-1', name: 'Spring', lat: 42.6, lon: -3.6 },
  ], 'user-a');
  assert.equal(clientId.poi.id, 'client-1');

  await assert.rejects(() => handler.execute('addPoi', [{ name: '', lat: 1, lon: 1 }], 'user-a'), /name is required/);
  await assert.rejects(() => handler.execute('addPoi', [{ name: 'X', lat: 1e9, lon: 1 }], 'user-a'),
    /lat\/lon must be finite numbers in range/);

  // ── list: per-user, projected, ordered ─────────────────────────────
  const listA = await handler.execute('listPois', [], 'user-a');
  assert.equal(listA.count, 2);
  assert.deepEqual(listA.pois.map((p) => p.name), ['Wild shelter', 'Spring'], 'creation order');
  for (const poi of listA.pois) {
    for (const key of Object.keys(poi)) {
      assert.equal(POI_FIELDS.includes(key) || key === 'createdAt' || key === 'updatedAt', true,
        `listPois leaks ${key}`);
    }
  }
  const listB = await handler.execute('listPois', [], 'user-b');
  assert.equal(listB.count, 0, 'another user sees none of user-a POIs');

  // ── update: owner-scoped ───────────────────────────────────────────
  const updated = await handler.execute('updatePoi', [poiId, { name: 'Wild shelter (verified)', pointType: 'water' }], 'user-a');
  assert.equal(updated.success, true);
  assert.equal(updated.poi.name, 'Wild shelter (verified)');
  assert.equal(updated.poi.pointType, 'water');
  await assert.rejects(() => handler.execute('updatePoi', [poiId, {}], 'user-a'), /at least one known field/);
  await assert.rejects(() => handler.execute('updatePoi', [poiId, { lat: 900 }], 'user-a'), /lat must be finite/);
  await assert.rejects(() => handler.execute('updatePoi', [poiId, { name: '   ' }], 'user-a'), /name cannot be empty/);

  const crossUpdate = await handler.execute('updatePoi', [poiId, { name: 'hijacked' }], 'user-b');
  assert.equal(crossUpdate.success, false, 'a foreign id cannot be updated');
  assert.equal(crossUpdate.reason, 'not_found');
  assert.equal((await handler.execute('listPois', [], 'user-a')).pois[0].name, 'Wild shelter (verified)',
    'the owner row is untouched by the cross-user attempt');
  assert.equal(docs.has(`user-b:${poiId}`), false, 'no row is created for the attacker');

  // ── delete: owner-scoped + idempotent ──────────────────────────────
  const crossDelete = await handler.execute('deletePoi', [poiId], 'user-b');
  assert.equal(crossDelete.deleted, 0, 'a foreign id cannot be deleted');
  assert.equal((await handler.execute('listPois', [], 'user-a')).count, 2, 'the owner still has it');

  const deleted = await handler.execute('deletePoi', [poiId], 'user-a');
  assert.equal(deleted.deleted, 1);
  const deletedAgain = await handler.execute('deletePoi', [poiId], 'user-a');
  assert.equal(deletedAgain.success, true);
  assert.equal(deletedAgain.deleted, 0, 'delete is idempotent — a replayed queue entry is a no-op');
  assert.equal((await handler.execute('listPois', [], 'user-a')).count, 1);

  // ── per-user cap (and the replay escape hatch at the cap) ──────────
  const capped = makeFakeDb();
  const capHandler = createPoisHandler({ getDb: () => capped.db, now: () => new Date(++tick) });
  for (let i = 0; i < MAX_POIS_PER_USER; i++) {
    await capHandler.execute('addPoi', [{ id: `p-${i}`, name: `POI ${i}`, lat: 40 + i * 0.001, lon: -3 }], 'user-c');
  }
  await assert.rejects(
    () => capHandler.execute('addPoi', [{ name: 'one too many', lat: 40, lon: -3 }], 'user-c'),
    (err) => err.code === 'POI_LIMIT_REACHED',
  );
  const atCap = await capHandler.execute('addPoi', [{ id: 'p-0', name: 'POI 0 (edited)', lat: 40.0001, lon: -3 }], 'user-c');
  assert.equal(atCap.created, false, 're-adding a known id at the cap still works (it is an update, not growth)');
  assert.equal((await capHandler.execute('listPois', [], 'user-c')).count, MAX_POIS_PER_USER);

  // ── unknown method ─────────────────────────────────────────────────
  await assert.rejects(() => handler.execute('saveRoute', [], 'user-a'), /Unsupported POI RPC method/);

  // ── database unavailable ───────────────────────────────────────────
  const offline = createPoisHandler({ getDb: () => null });
  await assert.rejects(() => offline.execute('listPois', [], 'user-a'),
    (err) => err.code === 'DB_UNAVAILABLE');

  console.log('✓ server/rpc/pois.tests.js — global POI store contract holds');
}

run().catch((err) => {
  console.error('✗ server/rpc/pois.tests.js failed:', err && err.stack || err);
  process.exit(1);
});
