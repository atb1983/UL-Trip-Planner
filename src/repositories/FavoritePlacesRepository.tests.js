'use strict';

/**
 * src/repositories/FavoritePlacesRepository.tests.js — the consolidation pin.
 *
 * The repository used to own a second favourite-places collection
 * (`favorite_places`, since merged in and dropped by
 * `scripts/migrate-favourite-places.mjs --drop-legacy`) while the RPC handler
 * wrote the canonical `favourite_places` — two answers to "what are my
 * favourite places", each
 * invisible to the other surface. These tests pin the consolidated contract:
 *
 *   • EVERY collection access goes to `favourite_places` (a fake db throws on
 *     any other name, so a regression is a failure, not a stale read);
 *   • name-keyed writes still carry an `id`, because the id-keyed RPC methods
 *     must be able to address rows this repository created;
 *   • timestamps are Date objects (one collection sorts one way);
 *   • user scoping + uniqueness behavior is unchanged.
 *
 * Run: node src/repositories/FavoritePlacesRepository.tests.js
 */

const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { runWithUser } = require('../../server/user-context');

const ROOT = path.join(__dirname, '..', '..');

const COLLECTION = 'favourite_places';

/** A fake db that REFUSES any collection but the canonical one. */
function makeDb(seed = []) {
  const docs = seed.map((d) => ({ ...d }));
  const calls = [];
  const matches = (doc, filter) =>
    Object.entries(filter || {}).every(([key, value]) => {
      if (value && typeof value === 'object' && value.$in) return value.$in.includes(doc[key]);
      return doc[key] === value;
    });

  const collection = (name) => {
    calls.push(name);
    assert.equal(name, COLLECTION,
      `the repository touched "${name}" — the two favourite stores were consolidated onto ${COLLECTION}`);
    return {
      async findOne(filter) {
        return docs.find((d) => matches(d, filter)) || null;
      },
      find(filter) {
        const found = () => docs.filter((d) => matches(d, filter));
        const cursor = {
          sort() { return cursor; },
          limit() { return cursor; },
          project() { return cursor; },
          async toArray() { return found(); },
          async *[Symbol.asyncIterator]() { for (const d of found()) yield d; },
        };
        return cursor;
      },
      async insertOne(doc) {
        docs.push({ ...doc });
        // Mongo answers with the generated _id, not the document's own `id`
        // field — keep the fake honest about that difference.
        return { insertedId: { toString: () => 'mongo-object-id' } };
      },
      async insertMany(list) {
        for (const doc of list) docs.push({ ...doc });
        return { insertedCount: list.length };
      },
      async updateOne(filter, update) {
        const doc = docs.find((d) => matches(d, filter));
        if (!doc) return { modifiedCount: 0 };
        Object.assign(doc, update.$set || {});
        return { modifiedCount: 1 };
      },
      async deleteOne(filter) {
        const idx = docs.findIndex((d) => matches(d, filter));
        if (idx === -1) return { deletedCount: 0 };
        docs.splice(idx, 1);
        return { deletedCount: 1 };
      },
    };
  };
  return { collection, docs, calls };
}

let repoPromise = null;
const loadRepo = () => (repoPromise ||= import(
  pathToFileURL(path.join(ROOT, 'src', 'repositories', 'FavoritePlacesRepository.mjs')).href));

test('the collection constant IS the canonical store', async () => {
  const repo = await loadRepo();
  assert.equal(repo.COLLECTION, COLLECTION,
    'the repository must expose the canonical collection name the migration and handler use');
});

test('getAll writes and reads only the canonical collection', async () => {
  const repo = await loadRepo();
  const db = makeDb([
    { userId: 'user-a', name: 'Lake View', id: 'a1', createdAt: new Date('2026-01-01') },
    { userId: 'user-b', name: 'Other', id: 'b1', createdAt: new Date('2026-01-02') },
  ]);
  const sut = new repo.FavoritePlacesRepository(db);
  const rows = await runWithUser({ _id: 'user-a' }, () => sut.getAll());
  assert.deepEqual(rows.map((r) => r.name), ['Lake View']);
  assert.ok(db.calls.every((name) => name === COLLECTION), 'no legacy collection was touched');
});

test('add stores an id and Date timestamps so the id-keyed RPCs can address the row', async () => {
  const repo = await loadRepo();
  const db = makeDb();
  const sut = new repo.FavoritePlacesRepository(db);
  const id = await runWithUser({ _id: 'user-a' }, () =>
    sut.add({ name: 'Ridge Camp', lat: 52, lon: -2 }));

  const doc = db.docs[0];
  assert.equal(doc.userId, 'user-a');
  assert.equal(doc.name, 'Ridge Camp');
  assert.equal(typeof doc.id, 'string');
  assert.ok(doc.id.startsWith('fav-'), `generated id has the documented shape (${doc.id})`);
  assert.ok(typeof id === 'string' && id.length > 0, 'add() keeps returning an identifier');
  assert.ok(doc.createdAt instanceof Date && doc.updatedAt instanceof Date,
    'timestamps are Dates — the legacy repository wrote ISO strings and mixed types cannot sort');
});

test('add keeps a client-supplied id and still refuses a duplicate name', async () => {
  const repo = await loadRepo();
  const db = makeDb([{ userId: 'user-a', name: 'Lake View', id: 'existing' }]);
  const sut = new repo.FavoritePlacesRepository(db);
  await runWithUser({ _id: 'user-a' }, () => sut.add({ id: 'client-id-7', name: 'New Spot' }));
  const stored = db.docs.find((d) => d.name === 'New Spot');
  assert.equal(stored.id, 'client-id-7', 'an explicit client id is preserved on the stored row');
  await assert.rejects(
    runWithUser({ _id: 'user-a' }, () => sut.add({ name: 'Lake View' })),
    /already exists/,
    'name uniqueness is enforced against the ONE store (a row added by any surface collides)',
  );
});

test('addMany gives every row an id and dates, and rejects on a name collision', async () => {
  const repo = await loadRepo();
  const db = makeDb();
  const sut = new repo.FavoritePlacesRepository(db);
  const res = await runWithUser({ _id: 'user-a' }, () =>
    sut.addMany([{ name: 'A' }, { name: 'B' }]));
  assert.equal(res.insertedCount, 2);
  assert.ok(db.docs.every((d) => typeof d.id === 'string' && d.id.startsWith('fav-')),
    'batch rows are addressable by id too');
  assert.ok(db.docs.every((d) => d.createdAt instanceof Date),
    'batch rows use Date timestamps like the rest of the store');
  assert.equal(new Set(db.docs.map((d) => d.id)).size, 2, 'ids are unique within the batch');
});

test('a batch containing an existing name aborts before writing anything', async () => {
  const repo = await loadRepo();
  const db = makeDb([{ userId: 'user-a', name: 'B', id: 'b1' }]);
  const sut = new repo.FavoritePlacesRepository(db);
  await assert.rejects(
    runWithUser({ _id: 'user-a' }, () => sut.addMany([{ name: 'A' }, { name: 'B' }])),
    /already exist/,
  );
  assert.equal(db.docs.length, 1, 'no half-written batch');
});

test('unscoped writes still fail closed; reads stay scoped to the current user', async () => {
  const repo = await loadRepo();
  const db = makeDb();
  const sut = new repo.FavoritePlacesRepository(db);
  await assert.rejects(sut.add({ name: 'No User' }), /authenticated user/,
    'a user action without a user context must not write');
  assert.equal(db.docs.length, 0);
});
