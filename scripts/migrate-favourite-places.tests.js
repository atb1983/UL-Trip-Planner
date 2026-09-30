'use strict';

/**
 * scripts/migrate-favourite-places.tests.js — the consolidation migration.
 *
 * The migration is the only thing that touches a user's saved places while the
 * two stores become one, so its rules are pinned against a fake database:
 *
 *   • merge precedence — a canonical row keeps what it has; only empty/missing
 *     fields are filled from the legacy twin;
 *   • nothing is lost or invented — legacy-only rows are inserted, canonical-
 *     only rows are untouched, malformed rows are reported, not dropped;
 *   • one id per row — a legacy id already taken by another row is replaced,
 *     never duplicated;
 *   • idempotent — a second apply inserts nothing and reports no changes;
 *   • read-only on the source — the legacy collection is never written to, so
 *     it remains the recovery copy;
 *   • `--verify` — the post-migration gate exits non-zero while any legacy row
 *     lacks a canonical twin;
 *   • `--drop-legacy` — the contract step refuses to drop while the verify pass
 *     reports a gap, and is a no-op when the collection is already gone.
 *
 * Run: node scripts/migrate-favourite-places.tests.js
 */

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const ROOT = path.join(__dirname, '..');
let modPromise = null;
const load = () => (modPromise ||= import(pathToFileURL(path.join(__dirname, 'migrate-favourite-places.mjs')).href));

const LEGACY = 'favorite_places';
const CANONICAL = 'favourite_places';

/** A minimal fake db for the two collections the migration may touch. */
function makeFakeDb(seed = {}) {
  const state = {
    [LEGACY]: (seed.legacy || []).map((d) => ({ ...d })),
    [CANONICAL]: (seed.canonical || []).map((d) => ({ ...d })),
  };
  const writes = { legacy: [], canonical: [], drops: [] };
  const absent = new Set(seed.absent || []);
  const matches = (doc, filter) => Object.entries(filter || {}).every(([key, value]) => {
    if (value && typeof value === 'object' && value.$in) return value.$in.includes(doc[key]);
    return doc[key] === value;
  });
  const rowsOf = (name, filter) => state[name].filter((d) => matches(d, filter));
  const cursor = (name, filter) => {
    const c = {
      project() { return c; },
      sort() { return c; },
      limit() { return c; },
      async toArray() { return rowsOf(name, filter).map((d) => ({ ...d })); },
      async *[Symbol.asyncIterator]() { for (const d of rowsOf(name, filter)) yield { ...d }; },
    };
    return c;
  };
  return {
    state,
    writes,
    listCollections(filter) {
      const names = [LEGACY, CANONICAL].filter((n) => !absent.has(n))
        .filter((n) => !filter || !filter.name || filter.name === n);
      return { async toArray() { return names.map((name) => ({ name })); } };
    },
    collection(name) {
      assert.ok(name === LEGACY || name === CANONICAL, `unexpected collection "${name}"`);
      return {
        async drop() {
          writes.drops.push(name);
          state[name] = [];
          absent.add(name);
          return true;
        },
        find: (filter) => cursor(name, filter),
        findOne: async (filter) => rowsOf(name, filter)[0] || null,
        countDocuments: async () => state[name].length,
        async bulkWrite(ops) {
          if (name === LEGACY) {
            writes.legacy.push(...ops);
            throw new Error('the migration wrote to the legacy collection');
          }
          writes.canonical.push(...ops);
          let insertedCount = 0;
          let modifiedCount = 0;
          for (const op of ops) {
            if (op.insertOne) { state[name].push({ ...op.insertOne.document }); insertedCount += 1; continue; }
            const doc = rowsOf(name, op.updateOne.filter)[0];
            if (doc) { Object.assign(doc, op.updateOne.update.$set || {}); modifiedCount += 1; }
          }
          return { insertedCount, modifiedCount, upsertedCount: 0 };
        },
      };
    },
  };
}

const row = (over = {}) => ({ userId: 'user-a', name: 'Lake View', lat: 1, lon: 2, ...over });

test('planLegacyRow fills only what the canonical row lacks, and never overwrites data', async () => {
  const { planLegacyRow } = await load();
  const plan = planLegacyRow(
    row({ note: 'sunrise spot', lat: 9, lon: 2, id: 'legacy-id' }),
    row({ id: 'canon-id', note: '', lat: 1, lon: 2 }),
  );
  assert.equal(plan.action, 'merge');
  assert.deepEqual(plan.set, { note: 'sunrise spot' }, 'a canonical value is never overwritten');
  assert.equal(plan.set.lat, undefined, 'canonical data wins even when the legacy row differs');
  assert.equal(plan.set.id, undefined, 'an existing canonical id is kept');
  assert.equal(plan.id, 'canon-id');
});

test('planLegacyRow backfills an id and normalises timestamps for a canonical twin', async () => {
  const { planLegacyRow } = await load();
  const iso = '2026-02-03T04:05:06.000Z';
  const plan = planLegacyRow(
    row({ createdAt: iso, updatedAt: iso }),
    row({ id: 'canon-id', createdAt: iso, updatedAt: iso }),
  );
  assert.equal(plan.action, 'merge');
  assert.ok(plan.set.createdAt instanceof Date && plan.set.updatedAt instanceof Date,
    'string timestamps are normalised so one collection sorts one way');
  assert.equal(plan.set.createdAt.toISOString(), iso);
});

test('dry run writes nothing; apply inserts legacy-only rows with a generated id', async () => {
  const { migrateFavouritePlaces } = await load();
  const legacyRow = row({ createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z' });
  const db = makeFakeDb({ legacy: [legacyRow] });

  const dry = await migrateFavouritePlaces({ db, apply: false });
  assert.deepEqual([dry.scanned, dry.inserted, dry.written], [1, 1, 0]);
  assert.equal(db.state[CANONICAL].length, 0, 'the dry run wrote nothing');

  const applied = await migrateFavouritePlaces({ db, apply: true });
  assert.deepEqual([applied.inserted, applied.written], [1, 1]);
  const copy = db.state[CANONICAL][0];
  assert.equal(copy.name, 'Lake View');
  assert.equal(copy.userId, 'user-a');
  assert.ok(String(copy.id).startsWith('fav-'), 'the inserted row is addressable by the id-keyed RPCs');
  assert.ok(copy.createdAt instanceof Date, 'ISO timestamps are normalised to Date on the canonical copy');
  assert.deepEqual(db.state[LEGACY], [legacyRow], 'the legacy collection is byte-identical after the run');
  assert.deepEqual(db.writes.legacy, [], 'nothing was ever written to the legacy side');
});

test('canonical-only rows are untouched; malformed rows are reported, not dropped', async () => {
  const { migrateFavouritePlaces } = await load();
  const db = makeFakeDb({
    legacy: [{ userId: 'user-a', lat: 1 }, { lat: 2, name: 'no user' }],
    canonical: [row({ id: 'c1' })],
  });
  const summary = await migrateFavouritePlaces({ db, apply: true });
  assert.equal(summary.scanned, 2);
  assert.equal(summary.skipped, 2, 'rows without userId/name cannot be merged — they are counted');
  assert.equal(summary.malformed, 2);
  assert.equal(db.state[CANONICAL].length, 1, 'the canonical-only row was not duplicated or edited');
});

test('a legacy id already taken by another row is replaced, never duplicated', async () => {
  const { migrateFavouritePlaces } = await load();
  const db = makeFakeDb({
    legacy: [row({ name: 'Ridge Camp', id: 'taken-id' })],
    canonical: [row({ name: 'Lake View', id: 'taken-id' })],
  });
  const summary = await migrateFavouritePlaces({ db, apply: true });
  assert.equal(summary.inserted, 1);
  const inserted = db.state[CANONICAL].find((d) => d.name === 'Ridge Camp');
  assert.notEqual(inserted.id, 'taken-id', 'two rows must never share one id');
  assert.ok(String(inserted.id).startsWith('fav-'));
  assert.equal(db.state[CANONICAL].find((d) => d.name === 'Lake View').id, 'taken-id');
});

test('the migration is idempotent: a second apply writes nothing', async () => {
  const { migrateFavouritePlaces } = await load();
  const db = makeFakeDb({
    legacy: [row(), row({ name: 'Ridge Camp', note: 'windy' })],
    canonical: [row({ name: 'Ridge Camp', id: 'c2', note: '' })],
  });
  const first = await migrateFavouritePlaces({ db, apply: true });
  assert.deepEqual([first.inserted, first.merged], [1, 1]);
  const snapshot = JSON.stringify(db.state[CANONICAL]);
  const second = await migrateFavouritePlaces({ db, apply: true });
  assert.deepEqual([second.inserted, second.merged, second.written], [0, 0, 0]);
  assert.equal(JSON.stringify(db.state[CANONICAL]), snapshot, 'the second run changed nothing');
});

test('verify reports the migration gap and clears after apply', async () => {
  const { migrateFavouritePlaces, verifyFavouritePlaces } = await load();
  const db = makeFakeDb({ legacy: [row(), { userId: 'user-a' }] });
  const before = await verifyFavouritePlaces({ db });
  assert.equal(before.legacy, 2);
  assert.equal(before.unmatched, 1, 'the legacy row without a twin is the gap');
  assert.equal(before.malformed, 1);

  await migrateFavouritePlaces({ db, apply: true });
  const after = await verifyFavouritePlaces({ db });
  assert.equal(after.unmatched, 0, 'after apply every legacy row has a canonical twin');
  assert.equal(after.canonical, 1);
  assert.equal(after.malformed, 1, 'a malformed row stays visible to the operator');
});

test('drop-legacy is a dry run by default and refuses to drop while a legacy row is unmatched', async () => {
  const { dropLegacyCollection } = await load();
  const dryDb = makeFakeDb({ legacy: [row()], canonical: [row({ id: 'c1' })] });
  const dry = await dropLegacyCollection({ db: dryDb, apply: false });
  assert.equal(dry.dropped, false, 'without --apply nothing is dropped');
  assert.deepEqual(dryDb.writes.drops, []);
  assert.equal(dryDb.state[LEGACY].length, 1, 'the recovery copy is still there');

  const gapDb = makeFakeDb({ legacy: [row(), row({ name: 'Ridge Camp' })], canonical: [row({ id: 'c1' })] });
  await assert.rejects(
    () => dropLegacyCollection({ db: gapDb, apply: true }),
    /refusing to drop favorite_places/,
    'a row without a canonical twin blocks the drop'
  );
  assert.deepEqual(gapDb.writes.drops, [], 'the collection survives the refusal');
});

test('drop-legacy drops the collection once verify is clean, and is a no-op afterwards', async () => {
  const { migrateFavouritePlaces, dropLegacyCollection } = await load();
  const db = makeFakeDb({ legacy: [row({ name: 'Ridge Camp' })] });
  await migrateFavouritePlaces({ db, apply: true });

  const dropped = await dropLegacyCollection({ db, apply: true });
  assert.equal(dropped.dropped, true);
  assert.equal(dropped.unmatched, 0);
  assert.deepEqual(db.writes.drops, [LEGACY], 'exactly one drop, on the legacy collection');
  assert.deepEqual(db.writes.legacy, [], 'dropping never writes documents to the legacy side');
  assert.equal(db.state[CANONICAL].length, 1, 'the merged row survives in the canonical store');

  const again = await dropLegacyCollection({ db, apply: true });
  assert.equal(again.alreadyAbsent, true, 'a second contract run is a reported no-op');
  assert.equal(again.dropped, false);
  assert.deepEqual(db.writes.drops, [LEGACY], 'no second drop was attempted');
});

test('the npm script and the deploy docs are wired', async () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  assert.equal(pkg.scripts['migrate:favourite-places'], 'node scripts/migrate-favourite-places.mjs');
  const runbook = fs.readFileSync(path.join(ROOT, 'docs', 'runbooks', 'database-migrations.md'), 'utf8');
  assert.ok(runbook.includes('migrate:favourite-places'), 'the runbook documents the procedure');
  assert.ok(runbook.includes('--verify'), 'and its verification pass');
  assert.ok(runbook.includes('--drop-legacy'), 'and the contract step that drops the legacy collection');
});
