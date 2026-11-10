'use strict';

/**
 * server/rpc/sync-revisions.js — what changed in a user's account?
 * ==========================================================================
 *
 * The browser revalidates its device mirrors when the tab returns to the
 * foreground. Re-fetching every domain on every focus is a request storm, so
 * the registry first asks this method for a per-domain revision and hydrates
 * only the domains whose counter moved.
 *
 * The counter is bumped by the RPC transport AFTER a successful mutation
 * (`server.js`), using the method → domain map below. That keeps the signal
 * exact without teaching every domain handler a second responsibility, and it
 * counts only mutations that actually succeeded: the dispatcher reports
 * failures as HTTP 200 + `{ error }`, and the transport checks the body.
 *
 * A domain with no row yet reads as 0, so the first mutation makes it 1 and a
 * client that has never hydrated (no recorded revision) refetches.
 */

const SYNC_REVISIONS_METHODS = new Set(['getSyncRevisions']);

const SYNC_REVISIONS_COLLECTION = 'sync_revisions';

/** The domains the browser registry can register today. */
const SYNC_DOMAINS = Object.freeze([
  'gear',
  'favourites',
  'plannedTrips',
  'crew',
  'savedRoutes',
]);

/**
 * Mutating RPC method → domain revision it invalidates. Only domains the
 * browser actually revalidates belong here; a method with no entry is simply
 * not a hydration trigger (trip drafts, story prose, weather probes).
 *
 * British and American favourite spellings are both listed because the
 * allowlist still serves both on their way to the one `favourite_places`
 * collection.
 */
const MUTATION_DOMAINS = Object.freeze({
  // Crew roster
  saveCrewMember: 'crew',
  deleteCrewMember: 'crew',
  reorderCrewMembers: 'crew',

  // Calendar / future trips
  savePlannedTrip: 'plannedTrips',
  deletePlannedTrip: 'plannedTrips',

  // Saved routes
  saveSavedRoute: 'savedRoutes',
  deleteSavedRoute: 'savedRoutes',

  // Favourites
  saveFavouritePlace: 'favourites',
  deleteFavouritePlace: 'favourites',
  deleteFavoritePlace: 'favourites',
  updateFavoriteNote: 'favourites',
  updateFavoritePlace: 'favourites',
  addFavoritePlaceEnriched: 'favourites',
  saveMultipleFavoritePlaces: 'favourites',

  // Gear closet
  addGearItemServer: 'gear',
  editGearItemServer: 'gear',
  deleteGearItemServer: 'gear',
  importGearBatch: 'gear',
  importGearItemsBulk: 'gear',
  bulkModifyGearLibraryCsvServer: 'gear',
  setGearWeightTypeServer: 'gear',
  toggleMultipleItemsPacked: 'gear',
  seedCategoryServer: 'gear',
});

function mutationDomainFor(method) {
  if (typeof method !== 'string' || !method) return '';
  return Object.prototype.hasOwnProperty.call(MUTATION_DOMAINS, method)
    ? MUTATION_DOMAINS[method] : '';
}

/**
 * Increment one domain's revision for a user. Best-effort: a failed counter
 * bump must never fail the mutation the user actually asked for (the client's
 * foreground pass falls back to hydrating everything when this read fails).
 *
 * @param {import('mongodb').Db} db
 * @param {string} userId
 * @param {string} domain
 * @returns {Promise<boolean>}
 */
async function bumpSyncRevision(db, userId, domain, now = new Date()) {
  if (!db || typeof userId !== 'string' || !userId || !domain) return false;
  const domains = {};
  domains[domain] = 1;
  await db.collection(SYNC_REVISIONS_COLLECTION).updateOne(
    { userId },
    { $inc: { domains }, $set: { updatedAt: now }, $setOnInsert: { userId } },
    { upsert: true },
  );
  return true;
}

function createSyncRevisionsHandler({ getDb }) {
  if (typeof getDb !== 'function') throw new Error('createSyncRevisionsHandler requires getDb().');

  return {
    canHandle(method) {
      return SYNC_REVISIONS_METHODS.has(method);
    },

    async execute(method, args, userId) {
      if (!SYNC_REVISIONS_METHODS.has(method)) {
        throw new Error(`Unsupported sync-revision RPC method: ${method}`);
      }
      if (typeof userId !== 'string' || !userId) {
        throw new Error('A user ID is required for sync-revision reads.');
      }
      const db = getDb();
      if (!db) throw new Error('Database is temporarily unavailable.');

      const doc = await db.collection(SYNC_REVISIONS_COLLECTION).findOne({ userId });
      const stored = (doc && doc.domains) || {};
      const revisions = {};
      for (const domain of SYNC_DOMAINS) {
        revisions[domain] = Number(stored[domain]) || 0;
      }
      return revisions;
    },
  };
}

module.exports = {
  SYNC_REVISIONS_METHODS,
  SYNC_REVISIONS_COLLECTION,
  SYNC_DOMAINS,
  MUTATION_DOMAINS,
  mutationDomainFor,
  bumpSyncRevision,
  createSyncRevisionsHandler,
};
