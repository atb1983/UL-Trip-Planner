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
  'getTripLogs',
  'saveTripLog',
  'syncRecentLocations',
]);

// The archive entry is the whole trip record, so the bound is generous — but it
// is a bound: one client must not be able to turn a trip save into an
// unbounded document.
const TRIP_LOG_MAX_BYTES = 64 * 1024;
const TRIP_LOG_RESERVED_KEYS = new Set(['_id', 'userId', 'createdAt', 'updatedAt']);

/** Take a client archive entry and make it a storable trip_logs document body.
 *  Returns null when it cannot be stored safely (not an object, unserializable,
 *  or over the size ceiling). Storage/ownership fields are server-owned, so
 *  they are dropped rather than honoured; a `$`-prefixed or dotted key is a
 *  Mongo operator/path and may never come from a caller. */
function sanitizeTripLogEntry(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const out = {};
  const keys = Object.keys(raw);
  for (let i = 0; i < keys.length; i++) {
    const key = keys[i];
    if (!key || key.charAt(0) === '$' || key.indexOf('.') !== -1) continue;
    if (TRIP_LOG_RESERVED_KEYS.has(key)) continue;
    out[key] = raw[key];
  }
  try {
    if (Buffer.byteLength(JSON.stringify(out)) > TRIP_LOG_MAX_BYTES) return null;
  } catch (_) {
    return null;
  }
  return out;
}

function createUserHandler({ getDb, getCurrentUser, getFavoritesRepo, getGearRepo, logger = console }) {
  if (typeof getDb !== 'function') throw new Error('createUserHandler requires getDb().');
  if (typeof getCurrentUser !== 'function') throw new Error('createUserHandler requires getCurrentUser().');
  if (typeof getFavoritesRepo !== 'function') throw new Error('createUserHandler requires getFavoritesRepo().');
  if (typeof getGearRepo !== 'function') throw new Error('createUserHandler requires getGearRepo().');

  const ZERO_STATS = { engineRulesCount: 0, tripsCount: 0, favoritesCount: 0, gearCount: 0 };
  const TRIP_LOG_LIMIT = 200;
  // Keep restore payload bounded and account-scoped. Exclude storage/control
  // fields; preserve trip/journal data clients use for history and stats.
  const TRIP_LOG_PROJECT = {
    userId: 0,
    createdAt: 0,
    updatedAt: 0,
  };

  function toTripLogDto(doc) {
    if (!doc || typeof doc !== 'object') return null;
    const out = {};
    Object.keys(doc).forEach((key) => {
      if (key === '_id') {
        if (doc._id != null) out.id = String(doc._id);
        return;
      }
      if (key === 'userId' || key === 'createdAt' || key === 'updatedAt') return;
      out[key] = doc[key];
    });
    return out;
  }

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

      if (method === 'getTripLogs') {
        try {
          const currentUser = getCurrentUser();
          const userId = currentUser ? (currentUser.id || currentUser._id) : null;
          if (!userId) return [];
          const db = getDb();
          if (!db) return [];
          const docs = await db.collection('trip_logs')
            .find({ userId }, { projection: TRIP_LOG_PROJECT })
            .sort({ timestamp: -1, completedAt: -1, _id: -1 })
            .limit(TRIP_LOG_LIMIT)
            .toArray();
          return Array.isArray(docs) ? docs.map(toTripLogDto).filter(Boolean) : [];
        } catch (e) {
          logger.warn('[user] getTripLogs error:', e && e.message);
          return [];
        }
      }

      if (method === 'saveTripLog') {
        try {
          const currentUser = getCurrentUser();
          const userId = currentUser ? (currentUser.id || currentUser._id) : null;
          if (!userId) return { saved: false, error: 'Not authenticated' };
          const db = getDb();
          if (!db) return { saved: false, error: 'Database unavailable' };
          const entry = sanitizeTripLogEntry(_args[0]);
          if (!entry) return { saved: false, error: 'Invalid trip log' };

          const now = new Date().toISOString();
          const archiveId = String(entry.archiveId || '').slice(0, 120);
          const doc = Object.assign({}, entry, { userId, updatedAt: now });
          if (archiveId) {
            // Idempotent by the client's archive id: an outbox replay, a retry
            // after a dropped response, or the same trip archived again updates
            // the ONE row instead of adding a second trip to the history.
            doc.archiveId = archiveId;
            const res = await db.collection('trip_logs').updateOne(
              { userId, archiveId },
              { $set: doc, $setOnInsert: { createdAt: now } },
              { upsert: true }
            );
            return { saved: true, archiveId, created: !!(res && res.upsertedId) };
          }
          doc.createdAt = now;
          const inserted = await db.collection('trip_logs').insertOne(doc);
          return { saved: true, id: inserted && inserted.insertedId ? String(inserted.insertedId) : null };
        } catch (e) {
          logger.warn('[user] saveTripLog error:', e && e.message);
          return { saved: false, error: 'Trip log could not be saved' };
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