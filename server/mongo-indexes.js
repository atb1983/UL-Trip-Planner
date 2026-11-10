'use strict';

/**
 * server/mongo-indexes.js — PR-R1.8 index/bootstrap management.
 *
 * Moves index creation out of lazy, error-swallowed RPC handlers into a
 * single startup step. Indexes are declared centrally so a failure is
 * visible at boot instead of silently deferred to first use. Compound
 * (userId, filter/sort) indexes are declared for every user-owned
 * collection's actual query path.
 *
 * The driver's createIndex() is idempotent: re-running at boot against an
 * existing index is a cheap no-op, so calling ensureIndexes() on every
 * startup is the established migration-lite pattern for this codebase.
 */

/**
 * Central index manifest. Each entry:
 *   { collection, spec, options?, purpose }
 * `unique: true` is deliberately enforced at the database level so
 * application preflight checks (which are racy by nature) are backed by a
 * real constraint.
 */
const INDEX_DEFINITIONS = [
  // Identity must be unique at the DATABASE level: register's pre-check is
  // racy, and two concurrent signups would otherwise both create an account
  // for the same address. `sparse` keeps legacy documents that predate email
  // from all colliding on a single missing value.
  {
    collection: 'users',
    spec: { email: 1 },
    options: { unique: true, sparse: true },
    purpose: 'one account per email (registration pre-check backstop)',
  },
  {
    collection: 'users',
    spec: { username: 1 },
    options: { unique: true, sparse: true },
    purpose: 'unique account name',
  },
  {
    collection: 'gear_items',
    spec: { userId: 1, name: 1 },
    options: { unique: true },
    purpose: 'gear item name uniqueness per user',
  },
  {
    collection: 'gear_logic_rules',
    spec: { userId: 1, section: 1, key: 1 },
    options: { unique: true },
    purpose: 'logic-rule key uniqueness per user+section (addLogicRule already relies on 11000)',
  },
  // ONE favourite-places store. Both RPC spellings read/write this collection
  // (the repository was consolidated onto it; see
  // `scripts/migrate-favourite-places.mjs`). `(userId, name)` is the unique key
  // for the name-keyed methods; `(userId, id)` backs the id-keyed
  // save/delete lookups (`saveFavouritePlace`/`deleteFavouritePlace`).
  //
  // The American-spelled twin (`favorite_places`) is GONE: its rows were
  // merged in and the collection dropped (`npm run migrate:favourite-places --
  // --drop-legacy`, after a clean `--verify`), so it has no index here.
  {
    collection: 'favourite_places',
    spec: { userId: 1, name: 1 },
    options: { unique: true },
    purpose: 'favourite place name uniqueness per user (both RPC paths)',
  },
  {
    collection: 'favourite_places',
    spec: { userId: 1, id: 1 },
    options: {},
    purpose: 'favourite place id lookup (id-keyed save/delete RPCs)',
  },
  {
    collection: 'trip_drafts',
    spec: { userId: 1, draftKey: 1 },
    options: { unique: true },
    purpose: 'one draft per (user, draftKey)',
  },
  // The user's FUTURE trips. `(userId, id)` is UNIQUE because that is the
  // upsert key for a save and therefore what makes the offline outbox's replay
  // idempotent — the same save replayed twice must update one document, never
  // insert a second copy of the trip. `(userId, startDate)` backs the list
  // read's sort (`listPlannedTrips`), which is soonest-first.
  {
    collection: 'planned_trips',
    spec: { userId: 1, id: 1 },
    options: { unique: true },
    purpose: 'planned-trip upsert key (userId, id) — the offline outbox replays by id',
  },
  {
    collection: 'planned_trips',
    spec: { userId: 1, startDate: 1 },
    options: {},
    purpose: 'planned-trip listing order (soonest first) + account-deletion filter',
  },
  // Account-backed saved-route library. (userId, id) is unique because that is
  // the upsert key a client-generated route id replays against; createdAt
  // backs the newest-first list read.
  {
    collection: 'saved_routes',
    spec: { userId: 1, id: 1 },
    options: { unique: true },
    purpose: 'saved-route upsert key (userId, id) — replayed saves update one row',
  },
  {
    collection: 'saved_routes',
    spec: { userId: 1, createdAt: -1 },
    options: {},
    purpose: 'saved-route listing (newest first) + account-deletion filter',
  },
  // One revision document per user; the browser reads it to decide which
  // domain mirrors to revalidate on a foreground pass.
  {
    collection: 'sync_revisions',
    spec: { userId: 1 },
    options: { unique: true },
    purpose: 'one per-user sync revision document',
  },
  {
    collection: 'poi_places',
    spec: { userId: 1, id: 1 },
    options: { unique: true },
    purpose: 'global POI upsert key (userId, id) — the offline outbox replays by id',
  },
  {
    collection: 'poi_places',
    spec: { userId: 1, createdAt: 1 },
    options: {},
    purpose: 'POI listing order + account-deletion filter',
  },
  {
    collection: 'mission_states',
    spec: { userId: 1 },
    options: { unique: true },
    purpose: 'one mission state per user',
  },
  {
    collection: 'crew_members',
    spec: { userId: 1, sortOrder: 1 },
    options: {},
    purpose: 'crew listing sort path',
  },
  {
    collection: 'trip_logs',
    spec: { userId: 1, timestamp: -1 },
    options: {},
    purpose: 'past-trip-log listing sort path',
  },
  {
    collection: 'trips',
    spec: { userId: 1, createdAt: -1 },
    options: {},
    purpose: 'trip listing + account-deletion filter',
  },
  {
    collection: 'sheets',
    spec: { userId: 1, category: 1 },
    options: { unique: true },
    purpose: 'GearRepository upsert key (userId, category)',
  },
  {
    collection: 'feedbacks',
    spec: { userId: 1 },
    options: {},
    purpose: 'account-deletion filter + admin lookups',
  },
  // PR-TF.18 — safety-beacon shares. tokenHash unique (raw token is 256-bit
  // random, stored only as a SHA-256 hash — see server/location-shares.js);
  // expiresAt TTL index auto-cleans expired shares.
  {
    collection: 'locationshares',
    spec: { tokenHash: 1 },
    options: { unique: true },
    purpose: 'safety-beacon share lookup by hashed token',
  },
  {
    collection: 'locationshares',
    spec: { expiresAt: 1 },
    options: { expireAfterSeconds: 0 },
    purpose: 'safety-beacon TTL cleanup of expired shares',
  },
];

/**
 * Create every declared index. Failures are collected and reported (never
 * silently swallowed like the old lazy empty-catch handler sites); each
 * failure is logged and the full result is returned so callers/tests can
 * assert index health.
 *
 * @param {import('mongodb').Db} db
 * @returns {Promise<{created: string[], failed: Array<{collection: string, error: string}>}>}
 */
async function ensureIndexes(db) {
  const created = [];
  const failed = [];
  for (const def of INDEX_DEFINITIONS) {
    try {
      await db.collection(def.collection).createIndex(def.spec, def.options || {});
      created.push(`${def.collection}:${JSON.stringify(def.spec)}`);
    } catch (err) {
      failed.push({ collection: def.collection, error: err && err.message ? err.message : String(err) });
    }
  }
  return { created, failed };
}

module.exports = {
  INDEX_DEFINITIONS,
  ensureIndexes,
};
