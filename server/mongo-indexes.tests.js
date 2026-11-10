'use strict';

/**
 * server/mongo-indexes.tests.js — PR-R1.8 index/bootstrap tests.
 *
 * Proves:
 *  1. The manifest declares compound (userId, filter/sort) indexes for
 *     every user-owned collection used by the app.
 *  2. Uniqueness is enforced at the database level for the collections
 *     whose handlers rely on 11000 / preflight checks.
 *  3. ensureIndexes() creates every declared index and REPORTS failures
 *     loudly (never the old `catch (_) {}` silent swallow).
 */

const assert = require('node:assert/strict');
const { INDEX_DEFINITIONS, ensureIndexes } = require('./mongo-indexes');

// 1. Manifest covers the collections the app actually uses.
// Compared as a SET of collections: a collection can legitimately carry more
// than one index (locationshares has a unique tokenHash lookup AND a TTL
// cleanup index), so a raw-name list comparison would have to duplicate the
// name to stay in sync — which is how this gate drifted out of date when the
// safety-beacon indexes landed.
const declaredCollections = [...new Set(INDEX_DEFINITIONS.map((d) => d.collection))].sort();
const expectedCollections = [
  'crew_members',
  'favourite_places',
  'feedbacks',
  'gear_items',
  'gear_logic_rules',
  'locationshares',
  'mission_states',
  'planned_trips',
  'poi_places',
  'saved_routes',
  'sheets',
  'sync_revisions',
  'trip_drafts',
  'trip_logs',
  'trips',
  'users',
].sort();
assert.deepEqual(
  declaredCollections,
  expectedCollections,
  'every user-owned collection has an index entry'
);

// 2. Database-level uniqueness where handlers rely on 11000/preflight.
const uniqueByCollection = new Map(
  INDEX_DEFINITIONS.filter((d) => d.options && d.options.unique).map((d) => [d.collection, d.spec])
);
const userEmailIndex = INDEX_DEFINITIONS.find((d) => d.collection === 'users' && d.spec.email === 1);
assert.ok(userEmailIndex && userEmailIndex.options && userEmailIndex.options.unique,
  'users email is UNIQUE — the registration preflight is racy without it');
assert.equal(userEmailIndex.options.sparse, true, 'legacy documents without an email do not collide');
assert.ok(uniqueByCollection.has('gear_items'), 'gear_items unique (userId, name)');
assert.deepEqual(uniqueByCollection.get('gear_items'), { userId: 1, name: 1 });
assert.ok(uniqueByCollection.has('gear_logic_rules'), 'gear_logic_rules unique (userId, section, key) — addLogicRule relies on 11000');
assert.deepEqual(uniqueByCollection.get('gear_logic_rules'), { userId: 1, section: 1, key: 1 });
assert.ok(uniqueByCollection.has('favourite_places'), 'favourite_places unique (userId, name) — the ONE store, both RPC paths');
assert.deepEqual(uniqueByCollection.get('favourite_places'), { userId: 1, name: 1 });
// The id-keyed RPCs (saveFavouritePlace/deleteFavouritePlace) look rows up by
// (userId, id) — that path needs an index now that both families share the store.
const favouriteIdIndex = INDEX_DEFINITIONS.find(
  (d) => d.collection === 'favourite_places' && d.spec && d.spec.id === 1
);
assert.ok(favouriteIdIndex, 'favourite_places has a (userId, id) lookup index for the id-keyed RPCs');
assert.deepEqual(favouriteIdIndex.spec, { userId: 1, id: 1 });
assert.ok(!(favouriteIdIndex.options && favouriteIdIndex.options.unique),
  'the id index is NOT unique — ids are client-supplied and only unique within a user by convention');
// LEGACY: the American-spelled twin was merged in and dropped
// (`npm run migrate:favourite-places -- --drop-legacy`), so it must NOT
// reappear in the manifest.
assert.ok(!declaredCollections.includes('favorite_places'),
  'the dropped legacy favorite_places collection has no index entry');
assert.ok(uniqueByCollection.has('trip_drafts'), 'trip_drafts unique (userId, draftKey)');
assert.deepEqual(uniqueByCollection.get('trip_drafts'), { userId: 1, draftKey: 1 });
assert.ok(uniqueByCollection.has('mission_states'), 'mission_states unique (userId)');
assert.deepEqual(uniqueByCollection.get('mission_states'), { userId: 1 });
assert.ok(uniqueByCollection.has('planned_trips'), 'planned_trips unique (userId, id) — the future-trip outbox replays by id');
assert.deepEqual(uniqueByCollection.get('planned_trips'), { userId: 1, id: 1 });
assert.ok(uniqueByCollection.has('poi_places'), 'poi_places unique (userId, id) — the offline POI outbox replays by id');
assert.deepEqual(uniqueByCollection.get('poi_places'), { userId: 1, id: 1 });
assert.ok(uniqueByCollection.has('sheets'), 'sheets unique (userId, category) — GearRepository upsert');
assert.ok(uniqueByCollection.has('locationshares'), 'locationshares unique tokenHash — safety-beacon share lookup');
assert.deepEqual(uniqueByCollection.get('locationshares'), { tokenHash: 1 });
const locationSharesTtl = INDEX_DEFINITIONS.find(
  (d) => d.collection === 'locationshares' && d.options && d.options.expireAfterSeconds === 0
);
assert.ok(locationSharesTtl, 'locationshares has a TTL index');
assert.deepEqual(locationSharesTtl.spec, { expiresAt: 1 }, 'TTL is keyed on expiresAt');

// 3. Sort-path compound indexes exist where reads sort.
const sortIndexes = INDEX_DEFINITIONS.filter((d) => !(d.options && d.options.unique));
const tripLogsIndex = sortIndexes.find((d) => d.collection === 'trip_logs');
assert.ok(tripLogsIndex, 'trip_logs has a (non-unique) index');
assert.deepEqual(tripLogsIndex.spec, { userId: 1, timestamp: -1 }, 'trip_logs index matches getAll() sort');

const crewIndex = sortIndexes.find((d) => d.collection === 'crew_members');
assert.ok(crewIndex, 'crew_members has an index');
assert.deepEqual(crewIndex.spec, { userId: 1, sortOrder: 1 }, 'crew_members index matches sortOrder sort');

// 4. ensureIndexes creates every index and reports failures loudly.
(async () => {
  // Happy path: a stub db whose collection().createIndex records calls.
  const createdCalls = [];
  const happyDb = {
    collection(name) {
      return {
        async createIndex(spec, options) {
          createdCalls.push({ collection: name, spec, options });
        },
      };
    },
  };
  const happyResult = await ensureIndexes(happyDb);
  assert.equal(happyResult.failed.length, 0, 'no failures on the happy path');
  assert.equal(createdCalls.length, INDEX_DEFINITIONS.length, 'every index is created');
  // Derived from the manifest, not a hand-kept list: the assertion is "one
  // createIndex call per manifest entry", and the count check above already
  // pins the cardinality, so this cannot drift when an index is added.
  const createdNames = createdCalls.map((c) => c.collection).sort();
  const manifestNames = INDEX_DEFINITIONS.map((d) => d.collection).sort();
  assert.deepEqual(createdNames, manifestNames, 'createIndex invoked for each manifest entry');

  // Failure path: one collection throws; ensureIndexes must surface it.
  const failingDb = {
    collection(name) {
      return {
        async createIndex() {
          if (name === 'trips') throw new Error('boom: trips index');
          return 'ok';
        },
      };
    },
  };
  const failingResult = await ensureIndexes(failingDb);
  assert.equal(failingResult.created.length, INDEX_DEFINITIONS.length - 1, 'non-failing indexes still created');
  assert.equal(failingResult.failed.length, 1, 'the failing index is reported');
  assert.equal(failingResult.failed[0].collection, 'trips');
  assert.match(failingResult.failed[0].error, /boom/, 'error message is not swallowed');

  // No silent-swallow guarantee: the old handler pattern was
  // `try { createIndex } catch (_) {}`. ensureIndexes never does that.
  const src = require('fs').readFileSync(require('path').join(__dirname, 'mongo-indexes.js'), 'utf8');
  assert.ok(!/catch \(_\)/.test(src), 'mongo-indexes.js has no silent catch');
  assert.ok(!/catch\(_\)/.test(src), 'mongo-indexes.js has no silent catch (no space variant)');

  console.log('mongo-indexes.tests.js: all assertions passed');
})().catch((err) => {
  console.error('mongo-indexes.tests.js FAILED:', err);
  process.exit(1);
});
