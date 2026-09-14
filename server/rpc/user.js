'use strict';

/**
 * PR-A8 slice 7 — user-profile-stats RPC domain handler.
 *
 * Migrated `getUserProfileStats` out of the legacy VM-context bridge
 * (server/server.js Phase 19 guarded block) into a real domain handler.
 * Transcribed verbatim:
 *
 *   - Resolves the user from the per-request AsyncLocalStorage store
 *     (server/user-context.js getCurrentUser) — same identity source the
 *     bridge used.
 *   - Counts engine rules (gear_logic_rules, clothing+sleep sections) and
 *     trips (trip_logs), favorites via the repository, gear via the gear
 *     repository.
 *   - Zero-stat fallback on unauthenticated or error; `engineRulesCount`
 *     stays `undefined` when the server has no canonical rules count (the
 *     profile-modal renderer gates on typeof number — a hard 0 would
 *     strand the tile at "0").
 */

const USER_METHODS = new Set([
  'getUserProfileStats',
  'syncRecentLocations',
]);

function createUserHandler({ getDb, getCurrentUser, getFavoritesRepo, getGearRepo, logger = console }) {
  if (typeof getDb !== 'function') throw new Error('createUserHandler requires getDb().');
  if (typeof getCurrentUser !== 'function') throw new Error('createUserHandler requires getCurrentUser().');
  if (typeof getFavoritesRepo !== 'function') throw new Error('createUserHandler requires getFavoritesRepo().');
  if (typeof getGearRepo !== 'function') throw new Error('createUserHandler requires getGearRepo().');

  const ZERO_STATS = { engineRulesCount: 0, tripsCount: 0, favoritesCount: 0, gearCount: 0 };

  return {
    canHandle(method) {
      return USER_METHODS.has(method);
    },

    async execute(method, _args, _userId) {
      if (!USER_METHODS.has(method)) {
        throw new Error(`Unsupported user RPC method: ${method}`);
      }

      if (method === 'getUserProfileStats') {
        try {
          const currentUser = getCurrentUser();
          const userId = currentUser ? (currentUser.id || currentUser._id) : null;
          if (!userId) {
            return { ...ZERO_STATS };
          }
          const db = getDb();
          if (!db) return { ...ZERO_STATS };
          const favoritesRepo = getFavoritesRepo();
          const gearRepo = getGearRepo();
          const [rules, trips, favorites, gear] = await Promise.all([
            db.collection('gear_logic_rules').countDocuments({
              userId,
              section: { $in: ['clothing', 'sleep'] }
            }),
            db.collection('trip_logs').countDocuments({ userId }),
            favoritesRepo && typeof favoritesRepo.getAll === 'function' ? favoritesRepo.getAll() : [],
            gearRepo && typeof gearRepo.getGearLibraryFull === 'function' ? gearRepo.getGearLibraryFull() : [],
          ]);
          return {
            engineRulesCount: typeof rules === 'number' ? rules : undefined,
            tripsCount: typeof trips === 'number' ? trips : 0,
            favoritesCount: Array.isArray(favorites) ? favorites.length : 0,
            gearCount: Array.isArray(gear) ? gear.length : 0
          };
        } catch (e) {
          logger.warn('[user] getUserProfileStats error:', e && e.message);
          return { ...ZERO_STATS };
        }
      }

      if (method === 'syncRecentLocations') {
        try {
          const currentUser = getCurrentUser();
          const userId = currentUser ? (currentUser.id || currentUser._id) : null;
          if (!userId) return { success: false, error: 'Not authenticated' };
          const db = getDb();
          if (!db) return { success: false, error: 'Database unavailable' };
          const locations = Array.isArray(_args[0]) ? _args[0] : [];
          const capped = locations.slice(0, 8).map(loc => ({
            name: String(loc.name || '').trim(),
            lat: typeof loc.lat === 'number' ? loc.lat : null,
            lon: typeof loc.lon === 'number' ? loc.lon : null,
          })).filter(loc => loc.name);
          await db.collection('users').updateOne(
            { _id: userId },
            { $set: { recentLocations: capped } }
          );
          return { success: true, count: capped.length };
        } catch (e) {
          logger.warn('[user] syncRecentLocations error:', e && e.message);
          return { success: false, error: e.message };
        }
      }

      throw new Error(`Unsupported user RPC method: ${method}`);
    },
  };
}

module.exports = {
  USER_METHODS,
  createUserHandler,
};