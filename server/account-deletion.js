'use strict';

/**
 * server/account-deletion.js — PR-R1.8 account-deletion manifest.
 *
 * Defines every user-owned Mongo collection and provides an idempotent
 * delete + verification pass. Account deletion previously only removed the
 * User document (`/api/auth/delete-account`) or three collections
 * (`/api/auth/reset`), leaving trips, logs, favourites, gear, rules,
 * drafts, crew, feedback, sessions, and the gear `sheets` collection
 * behind. This module closes that gap.
 *
 * Notes:
 *  - Deletion is idempotent: deleteMany with a userId filter is safe to
 *    run repeatedly (a second pass matches zero documents).
 *  - `verifyUserDataDeleted` reports any owned records that remain so the
 *    caller can either retry or surface an auditable pending state rather
 *    than silently claiming success.
 *  - Sessions are stored by connect-mongo in the `sessions` collection,
 *    keyed by session id, NOT by userId — so they cannot be bulk-deleted
 *    with a userId filter. The current session is destroyed by the route
 *    (req.logout + req.session.destroy); we additionally clear every
 *    remaining session for the user by scanning the serialized session
 *    payloads that embed `passport.user`. This is best-effort: the
 *    authoritative guarantee is that the user document is gone, so
 *    deserializeUser fails and any leftover session can no longer
 *    authenticate.
 */

const { ObjectId } = require('mongodb');

/**
 * Canonical user-owned collections. userId is stored as a string
 * (req.user._id.toString()) everywhere except `feedbacks`, which stores
 * the raw ObjectId — handle that in the filter builders below.
 */
const USER_OWNED_COLLECTIONS = [
  { name: 'trips', filter: (userId) => ({ userId }) },
  { name: 'trip_logs', filter: (userId) => ({ userId }) },
  // The ONE favourite-places store (the American-spelled twin was merged in
  // and dropped — see scripts/migrate-favourite-places.mjs). Export and account
  // deletion both read this list, so the legacy collection is intentionally
  // absent from both: it no longer exists to export or wipe.
  { name: 'favourite_places', filter: (userId) => ({ userId }) },
  { name: 'gear_items', filter: (userId) => ({ userId }) },
  { name: 'gear_logic_rules', filter: (userId) => ({ userId }) },
  { name: 'crew_members', filter: (userId) => ({ userId }) },
  { name: 'trip_drafts', filter: (userId) => ({ userId }) },
  // The user's FUTURE trips (the calendar's future-trip form). User-owned like
  // every other trip collection: account deletion must remove them and the
  // export archive must include them, which is exactly what being listed here
  // means for both flows.
  { name: 'planned_trips', filter: (userId) => ({ userId }) },
  // The account-backed saved-route library (the browser's td_saved_routes is a
  // device mirror of this). Account deletion must remove it; export includes it.
  { name: 'saved_routes', filter: (userId) => ({ userId }) },
  // Per-domain sync revision counters — derived state, but user-scoped and
  // meaningless after the account is gone.
  { name: 'sync_revisions', filter: (userId) => ({ userId }) },
  { name: 'mission_states', filter: (userId) => ({ userId }) },
  // Global POIs (map markers) — user-owned places, independent of any route.
  { name: 'poi_places', filter: (userId) => ({ userId }) },
  { name: 'sheets', filter: (userId) => ({ userId }) },
  // feedbacks stores userId as an ObjectId (req.user._id), not a string.
  {
    name: 'feedbacks',
    filter: (userId) => ({
      $or: [{ userId }, { userId: safeObjectId(userId) }].filter(Boolean),
    }),
  },
];

function safeObjectId(userId) {
  try {
    return new ObjectId(userId);
  } catch (_) {
    return null;
  }
}

/**
 * Delete every user-owned document (including the sessions sweep) for a
 * user. Idempotent — safe to run repeatedly.
 *
 * @param {import('mongodb').Db} db
 * @param {string} userId
 * @param {Object} [options]
 * @param {boolean} [options.deleteUserDoc=false] Also delete the `users`
 *   document. Routes that keep the account (factory reset) pass false.
 * @returns {Promise<{collections: Object<string, number>, sessions: number, users: number}>}
 *   Map of collection name → deletedCount (sessions and users included).
 */
async function deleteUserData(db, userId, options = {}) {
  const { deleteUserDoc = false } = options;
  const collections = {};
  for (const entry of USER_OWNED_COLLECTIONS) {
    try {
      const result = await db.collection(entry.name).deleteMany(entry.filter(userId));
      collections[entry.name] = result.deletedCount || 0;
    } catch (err) {
      collections[entry.name] = { error: err && err.message ? err.message : String(err) };
    }
  }

  const sessionsResult = await deleteUserSessions(db, userId);

  let usersDeleted = 0;
  if (deleteUserDoc) {
    try {
      const result = await db.collection('users').deleteOne({ _id: safeObjectId(userId) || userId });
      usersDeleted = result.deletedCount || 0;
    } catch (err) {
      usersDeleted = { error: err && err.message ? err.message : String(err) };
    }
  }

  return { collections, sessions: sessionsResult, users: usersDeleted };
}

/**
 * Best-effort sweep of sessions whose serialized payload embeds this
 * user's id (connect-mongo stores `session` as JSON containing
 * `"passport":{"user":"<id>"}`). The authoritative invalidation is the
 * deleted user document; this sweep is opportunistic cleanup.
 *
 * @param {import('mongodb').Db} db
 * @param {string} userId
 * @returns {Promise<number|{error: string}>}
 */
async function deleteUserSessions(db, userId) {
  try {
    const escaped = String(userId).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const result = await db.collection('sessions').deleteMany({
      session: { $regex: `"passport":{"user":"${escaped}"` },
    });
    return result.deletedCount || 0;
  } catch (err) {
    return { error: err && err.message ? err.message : String(err) };
  }
}

/**
 * Count any owned documents that remain for the user across the manifest.
 * Returns a map of collection name → remaining count (empty = fully clean).
 *
 * @param {import('mongodb').Db} db
 * @param {string} userId
 * @returns {Promise<Object<string, number|{error: string}>>}
 */
async function verifyUserDataDeleted(db, userId) {
  const remaining = {};
  for (const entry of USER_OWNED_COLLECTIONS) {
    try {
      const count = await db.collection(entry.name).countDocuments(entry.filter(userId));
      if (count > 0) remaining[entry.name] = count;
    } catch (err) {
      remaining[entry.name] = { error: err && err.message ? err.message : String(err) };
    }
  }
  return remaining;
}

module.exports = {
  USER_OWNED_COLLECTIONS,
  deleteUserData,
  deleteUserSessions,
  verifyUserDataDeleted,
};
