'use strict';

/**
 * server/account-deletion.tests.js — PR-R1.8 account-deletion manifest tests.
 *
 * Proves:
 *  1. The manifest covers every documented user-owned collection.
 *  2. deleteUserData() is idempotent and invokes deleteMany with the
 *     userId-scoped filter on every manifest collection.
 *  3. verifyUserDataDeleted() reports remaining records.
 *  4. The feedbacks collection (ObjectId userId) is matched by both the
 *     string and ObjectId forms.
 *  5. The session sweep targets serialized passport.user payloads.
 */

const assert = require('node:assert/strict');
const { ObjectId } = require('mongodb');
const {
  USER_OWNED_COLLECTIONS,
  deleteUserData,
  deleteUserSessions,
  verifyUserDataDeleted,
} = require('./account-deletion');

// 1. Manifest covers all documented user-owned collections.
const manifestNames = USER_OWNED_COLLECTIONS.map((e) => e.name).sort();
const expectedNames = [
  'crew_members',
  'favourite_places',
  'feedbacks',
  'gear_items',
  'gear_logic_rules',
  'mission_states',
  'planned_trips',
  'poi_places',
  'saved_routes',
  'sheets',
  'sync_revisions',
  'trip_drafts',
  'trip_logs',
  'trips',
].sort();
assert.deepEqual(manifestNames, expectedNames, 'manifest covers every user-owned collection');
// The consolidated twin is gone (merged in and dropped): the export bundle
// reads this same manifest, so a stale entry would export a dead collection.
assert.ok(!manifestNames.includes('favorite_places'),
  'the dropped legacy favorite_places collection is not wiped or exported');

// 2. deleteUserData is idempotent and scopes every delete by userId.
function makeDb() {
  const deleteCalls = {};
  const counts = { trips: 3, trip_logs: 5, sheets: 2, gear_logic_rules: 8 };
  return {
    deleteCalls,
    collection(name) {
      return {
        async deleteMany(filter) {
          deleteCalls[name] = deleteCalls[name] || [];
          deleteCalls[name].push(filter);
          return { deletedCount: counts[name] || 0 };
        },
        async countDocuments(filter) {
          deleteCalls[name] = deleteCalls[name] || [];
          deleteCalls[name].push({ $count: filter });
          return counts[name] || 0;
        },
      };
    },
  };
}

(async () => {
  const db = makeDb();
  const userId = '5f8f8f8f8f8f8f8f8f8f8f8f';
  const result = await deleteUserData(db, userId, { deleteUserDoc: false });

  assert.equal(typeof result.collections, 'object');
  for (const entry of USER_OWNED_COLLECTIONS) {
    const calls = db.deleteCalls[entry.name] || [];
    assert.ok(calls.length >= 1, `${entry.name} was deleted`);
    const deleteFilter = calls[0];
    assert.ok(deleteFilter && !('$count' in deleteFilter), `${entry.name} first call is a deleteMany`);
    if (entry.name === 'feedbacks') {
      // feedbacks stores ObjectId userId — both forms must be matched.
      assert.ok(deleteFilter.$or, 'feedbacks uses an $or filter');
      assert.ok(deleteFilter.$or.some((c) => c.userId === userId), 'feedbacks string form matched');
      assert.ok(
        deleteFilter.$or.some((c) => c.userId instanceof ObjectId && c.userId.toHexString() === userId),
        'feedbacks ObjectId form matched'
      );
    } else {
      assert.deepEqual(deleteFilter.userId, userId, `${entry.name} scoped by userId`);
    }
  }

  // Idempotency: a second pass with zero documents returns counts of 0 and
  // does not throw.
  const emptyDb = {
    collection() {
      return {
        async deleteMany() {
          return { deletedCount: 0 };
        },
        async countDocuments() {
          return 0;
        },
      };
    },
  };
  const second = await deleteUserData(emptyDb, userId, { deleteUserDoc: false });
  for (const entry of USER_OWNED_COLLECTIONS) {
    assert.equal(second.collections[entry.name], 0, `${entry.name} second pass is a clean no-op`);
  }

  // 3. verifyUserDataDeleted reports remaining records.
  const verifyDb = makeDb();
  const remaining = await verifyUserDataDeleted(verifyDb, userId);
  assert.deepEqual(
    Object.keys(remaining).sort(),
    ['gear_logic_rules', 'sheets', 'trip_logs', 'trips'],
    'verify reports only collections with remaining rows'
  );
  const cleanDb = {
    collection() {
      return {
        async countDocuments() {
          return 0;
        },
      };
    },
  };
  const cleanRemaining = await verifyUserDataDeleted(cleanDb, userId);
  assert.deepEqual(cleanRemaining, {}, 'fully clean user reports an empty remaining map');

  // 4. deleteUserData with deleteUserDoc: true reports the users count so
  // callers can fail closed when the authoritative user doc survives.
  const userDeleteDb = {
    ...makeDb(),
    collection(name) {
      if (name === 'users') {
        return { async deleteOne() { return { deletedCount: 1 }; } };
      }
      return makeDb().collection(name);
    },
  };
  const withUserDoc = await deleteUserData(userDeleteDb, userId, { deleteUserDoc: true });
  assert.equal(withUserDoc.users, 1, 'deleteUserDoc: true reports users removed');

  const userSurvivesDb = {
    ...makeDb(),
    collection(name) {
      if (name === 'users') {
        return { async deleteOne() { return { deletedCount: 0 }; } };
      }
      return makeDb().collection(name);
    },
  };
  const userSurvives = await deleteUserData(userSurvivesDb, userId, { deleteUserDoc: true });
  assert.equal(userSurvives.users, 0, 'surviving user doc reports users 0 (caller must fail closed)');

  // 5. Session sweep targets serialized passport.user payloads.
  let sessionFilter = null;
  const sessionDb = {
    collection(name) {
      assert.equal(name, 'sessions');
      return {
        async deleteMany(filter) {
          sessionFilter = filter;
          return { deletedCount: 2 };
        },
      };
    },
  };
  const sessionsDeleted = await deleteUserSessions(sessionDb, userId);
  assert.equal(sessionsDeleted, 2);
  // Mongo accepts $regex as a string (the driver compiles it); the sweep
  // must embed the escaped user id inside the serialized passport payload.
  assert.ok(sessionFilter && sessionFilter.session && typeof sessionFilter.session.$regex === 'string');
  assert.match(sessionFilter.session.$regex, /passport/);
  assert.match(sessionFilter.session.$regex, new RegExp(userId.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));

  console.log('account-deletion.tests.js: all assertions passed');
})().catch((err) => {
  console.error('account-deletion.tests.js FAILED:', err);
  process.exit(1);
});
