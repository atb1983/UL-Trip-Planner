/**
 * src/repositories/TripLogsRepository.mjs
 * ─────────────────────────────────────────────────────────────────────────
 * Phase 5: GAS-to-Node migration — ESM conversion.
 *
 * MongoDB Atlas provider for the user's trip logs (the "history" of past
 * trips + the live draft). One document per saved trip log, scoped per
 * user via the request user context (PR-R1.8).
 *
 * Pattern mirrors FavoritePlacesRepository so the two stay in sync:
 *   - single code path (direct MongoDB driver, no UrlFetchApp fallback)
 *   - user-scoped reads/writes via _scopeFilter
 *   - all public methods throw with a clear, user-readable message
 *
 * Backwards compat: server.js mirrors the export onto `context.X` and
 * `globalThis.X` so the un-migrated JournalService.js (still classic-
 * script) can keep doing `new TripLogsRepository(globalThis.db)`.
 */
import { getCurrentUser } from '../../Utils/UserContext.mjs';
export class TripLogsRepository {
  constructor(dbClient) {
    // Fall back to globalThis.db so the lazy-init path in
    // JournalService._getTripLogsRepository() (which calls
    // `new TripLogsRepository()` without args) still works.
    this.db = dbClient || (typeof globalThis !== 'undefined' ? globalThis.db : null);
  }

  /**
   * Build the userId-scoped filter. Centralised so the uniqueness check, the
   * delete, and the update all stay in sync with FavoritePlacesRepository.
   *
   * DEVIATION FROM FavoritePlacesRepository: this repo REQUIRES an
   * authenticated user and THROWS if there isn't one. Trip logs are personal
   * data — there's no "admin seeding" path that should ever write or read
   * them unscoped (unlike favourite places, which an admin might bulk-import
   * for new users). The throw means every public method fails closed when
   * there's no session, instead of silently returning / mutating documents
   * that aren't tied to any user.
   */
  _scopeFilter(extra = {}) {
    const user = getCurrentUser();
    const userId = user && (user.id || user._id);
    if (!userId) {
      throw new Error(
        'TripLogsRepository: requires an authenticated user ' +
        '(trip logs are user-scoped personal data; no unscoped access)'
      );
    }
    return { ...extra, userId };
  }

  /**
   * Insert a new trip log. Returns the inserted document's id as a string
   * (matching the FavoritePlacesRepository.add() return shape so callers
   * can use the same `result.insertedId.toString()` pattern).
   *
   * The logEntry is taken as-is, with three added fields:
   *   - userId:   from globalThis.currentUser.id (or null for admin seeding)
   *   - createdAt / updatedAt: ISO timestamps
   *
   * Note: we intentionally do NOT enforce a uniqueness check here. A user
   * can have many trip logs (one per trip); the isHistory flag is the
   * "single rolling history snapshot" gate, and that lives in
   * JournalService.saveLog() (it deletes the previous isHistory:true doc
   * before inserting the new one).
   */
  async save(logEntry) {
    try {
      if (!this.db) throw new Error('MongoDB client not initialized in TripLogsRepository.');
      if (!logEntry || typeof logEntry !== 'object') {
        throw new Error('TripLogsRepository.save: logEntry must be an object');
      }

      const now = new Date().toISOString();
      const user = getCurrentUser();
      const userId = user && (user.id || user._id);
      if (!userId) {
        throw new Error(
          'TripLogsRepository: requires an authenticated user ' +
          '(trip logs are user-scoped personal data; no unscoped access)'
        );
      }
      const doc = {
        ...logEntry,
        userId,
        createdAt: logEntry.createdAt || now,
        updatedAt: now,
      };

      console.log('> [TRIP] Inserting trip log into MongoDB...', { userId: doc.userId, activity: logEntry.missionParams?.activity || logEntry.activity, isHistory: !!logEntry.isHistory });
      const result = await this.db.collection('trip_logs').insertOne(doc);
      console.log(`> [TRIP] MongoDB insert successful. insertedId=${result.insertedId}`);
      return result.insertedId.toString();
    } catch (e) {
      console.error(`> [TRIP_LOGS_REPO] Save to Atlas Failed: ${e.message}`);
      throw new Error(`Failed to save trip log to MongoDB Atlas. Details: ${e.message}`);
    }
  }

  /**
   * Fetch all trip logs for the current user, newest first. Used by the
   * Past Trip Logs panel to render the list.
   *
   * PR-R1.8: bounded by default — a stable sort plus a generous limit so a
   * power user's log history can never produce an unbounded result set.
   * Callers that need more should use find() with an explicit limit.
   */
  async getAll() {
    try {
      if (!this.db) throw new Error('MongoDB client not initialized in TripLogsRepository.');
      const documents = await this.db
        .collection('trip_logs')
        .find(this._scopeFilter())
        .sort({ timestamp: -1 })
        .limit(500)
        .toArray();
      return documents;
    } catch (e) {
      console.error(`> [TRIP_LOGS_REPO] Fetch from Atlas Failed: ${e.message}`);
      throw new Error(`Failed to query trip logs from MongoDB Atlas. Details: ${e.message}`);
    }
  }

  /**
   * Generic find with optional sort + limit. Used by JournalService.getLogs()
   * with `{ isHistory: true }` + `{ sort: { timestamp: -1 }, limit: 1 }`
   * to pull the most recent "rolling history snapshot" without loading
   * the entire collection.
   *
   * Returns an array (empty if no matches) — never null, so callers can
   * safely call .length / [0] without a guard.
   */
  async find(filter = {}, options = {}) {
    try {
      if (!this.db) throw new Error('MongoDB client not initialized in TripLogsRepository.');

      let cursor = this.db
        .collection('trip_logs')
        .find(this._scopeFilter(filter));

      if (options.sort) cursor = cursor.sort(options.sort);
      // PR-R1.8: default bound — a caller that passes no limit gets a sane
      // cap rather than an unbounded read. Explicit limits are honored.
      const limit = typeof options.limit === 'number' ? options.limit : 500;
      cursor = cursor.limit(limit);

      return await cursor.toArray();
    } catch (e) {
      console.error(`> [TRIP_LOGS_REPO] Find in Atlas Failed: ${e.message}`);
      throw new Error(`Failed to find trip logs in MongoDB Atlas. Details: ${e.message}`);
    }
  }

  /**
   * Delete every trip log matching the (scoped) filter. Used by
   * JournalService.saveLog() to purge the previous isHistory:true snapshot
   * before inserting a new one (so there's only ever one rolling history
   * entry per user).
   *
   * Returns the number of deleted documents so callers can log/verify.
   */
  async deleteMany(filter = {}) {
    try {
      if (!this.db) throw new Error('MongoDB client not initialized in TripLogsRepository.');
      const result = await this.db
        .collection('trip_logs')
        .deleteMany(this._scopeFilter(filter));
      return result.deletedCount || 0;
    } catch (e) {
      console.error(`> [TRIP_LOGS_REPO] Delete many in Atlas Failed: ${e.message}`);
      throw new Error(`Failed to delete trip logs in MongoDB Atlas. Details: ${e.message}`);
    }
  }

  /**
   * Delete a single trip log by its _id. Used by JournalService.deleteLog()
   * to remove a specific entry from the Past Trip Logs list.
   *
   * Accepts either a string id (ObjectId hex) or a value that can be coerced
   * via the `new ObjectId(...)` constructor if the MongoDB driver is
   * available — otherwise falls back to filtering by the string id field
   * directly (matches documents that were inserted with an explicit `id`).
   *
   * Returns true if exactly one document was deleted, false otherwise.
   */
  async deleteById(id) {
    try {
      if (!this.db) throw new Error('MongoDB client not initialized in TripLogsRepository.');
      if (id === null || id === undefined || id === '') {
        throw new Error('TripLogsRepository.deleteById: id is required');
      }

      // Prefer _id match (the standard Mongo identifier). If the driver
      // exposes ObjectId, use it; otherwise filter by the id as a string.
      const ObjectIdCtor = (this.db.ObjectId) || (globalThis.ObjectId) || null;
      let filter;
      if (ObjectIdCtor && typeof id === 'string' && /^[a-fA-F0-9]{24}$/.test(id)) {
        filter = this._scopeFilter({ _id: new ObjectIdCtor(id) });
      } else {
        // Fallback: try _id as the raw value, and also match the optional
        // `id` string field some legacy docs may carry.
        filter = this._scopeFilter({ $or: [{ _id: id }, { id: id }] });
      }

      const result = await this.db.collection('trip_logs').deleteOne(filter);
      return result.deletedCount === 1;
    } catch (e) {
      console.error(`> [TRIP_LOGS_REPO] Delete by id in Atlas Failed: ${e.message}`);
      throw new Error(`Failed to delete trip log in MongoDB Atlas. Details: ${e.message}`);
    }
  }
}
