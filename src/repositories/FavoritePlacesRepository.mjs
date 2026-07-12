/**
 * src/repositories/FavoritePlacesRepository.mjs
 * ─────────────────────────────────────────────────────────────────────────
 * Phase 5: GAS-to-Node migration — ESM conversion.
 *
 * MongoDB Atlas provider for user Favourite Locations. Single code path:
 * direct MongoDB driver. The original UrlFetchApp fallback was dead
 * code in GAS (the runtime always exposes globalThis.db), so it was
 * removed to keep the surface area small and avoid the dual-path bugs
 * that came with it.
 *
 * Constructor takes the live `db` from server.js. The per-user scoping
 * is driven by `globalThis.currentUser.id`, which the /api/rpc
 * dispatcher in server.js writes before each call. ESM is fine reading
 * this — `globalThis` is a shared cross-context object — so the legacy
 * `_scopeFilter()` lookup continues to work without refactoring.
 *
 * Backwards compat: server.js mirrors `FavoritePlacesRepository` onto
 * `context.X` and `globalThis.X`. The classic-script AppGlobals.js
 * does `new FavoritePlacesRepository(globalThis.db)`, so we need to
 * keep the class on globalThis at request-dispatch time (which server.js
 * does for the un-migrated AppGlobals.js path).
 */
export class FavoritePlacesRepository {
  constructor(dbClient) {
    this.db = dbClient;
  }

  /**
   * Build the (userId, name) filter that scopes every read/write to the
   * current user. Centralised so the uniqueness check, the delete, and the
   * update all stay in sync.
   */
  _scopeFilter(extra = {}) {
    const userId = globalThis.currentUser ? globalThis.currentUser.id : null;
    return { ...extra, ...(userId ? { userId } : {}) };
  }

  /**
   * Throws a clear, user-readable error if (userId, name) is already taken.
   * Skipped for the GLOBAL migration path (no currentUser) so admins can
   * seed defaults.
   */
  async _assertUnique(name) {
    if (!globalThis.currentUser) return; // bypass during admin seeding
    if (!name) throw new Error('FavoritePlacesRepository: name is required for uniqueness check');
    const existing = await this.db.collection('favorite_places').findOne(
      this._scopeFilter({ name: name })
    );
    if (existing) {
      throw new Error(
        `A favourite named "${name}" already exists. ` +
        `Use updateByName() to modify an existing favourite, or pick a different name.`
      );
    }
  }

  /**
   * Get all favorite places for the current user.
   */
  async getAll() {
    try {
      if (!this.db) throw new Error('MongoDB client not initialized in FavoritePlacesRepository.');
      const documents = await this.db
        .collection('favorite_places')
        .find(this._scopeFilter())
        .toArray();
      return documents;
    } catch (e) {
      console.error(`> [FAV_REPO] Fetch from Atlas Failed: ${e.message}`);
      throw new Error(`Failed to query favorite places from MongoDB Atlas. Details: ${e.message}`);
    }
  }

  /**
   * Add a new favorite place. Throws if a place with the same (userId, name)
   * already exists — callers should surface the error to the user as a toast.
   */
  async add(place) {
    try {
      if (!this.db) throw new Error('MongoDB client not initialized in FavoritePlacesRepository.');
      if (!place || !place.name) throw new Error('FavoritePlacesRepository.add: place.name is required');

      await this._assertUnique(place.name);

      const doc = {
        ...place,
        userId: globalThis.currentUser ? globalThis.currentUser.id : null,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString()
      };
      const result = await this.db.collection('favorite_places').insertOne(doc);
      return result.insertedId.toString();
    } catch (e) {
      console.error(`> [FAV_REPO] Add to Atlas Failed: ${e.message}`);
      throw new Error(`Failed to save favorite place to MongoDB Atlas. Details: ${e.message}`);
    }
  }

  /**
   * Update an existing favorite place by name. The repository does not
   * enforce a field whitelist — the server-side `updateFavoritePlace` RPC
   * is the trusted boundary and only allows safe primitives. This method
   * trusts its caller.
   */
  async updateByName(name, updates) {
    try {
      if (!this.db) throw new Error('MongoDB client not initialized in FavoritePlacesRepository.');
      const filter = this._scopeFilter({ name });
      const updateDoc = { $set: { ...updates, updatedAt: new Date().toISOString() } };
      const result = await this.db.collection('favorite_places').updateOne(filter, updateDoc);
      return result.modifiedCount > 0;
    } catch (e) {
      console.error(`> [FAV_REPO] Update by name to Atlas Failed: ${e.message}`);
      throw new Error(`Failed to update favorite place in MongoDB Atlas. Details: ${e.message}`);
    }
  }

  /**
   * Delete a favorite place by name.
   */
  async deleteByName(name) {
    try {
      if (!this.db) throw new Error('MongoDB client not initialized in FavoritePlacesRepository.');
      const result = await this.db
        .collection('favorite_places')
        .deleteOne(this._scopeFilter({ name }));
      return result.deletedCount > 0;
    } catch (e) {
      console.error(`> [FAV_REPO] Delete from Atlas Failed: ${e.message}`);
      throw new Error(`Failed to delete favorite place from MongoDB Atlas. Details: ${e.message}`);
    }
  }

  /**
   * Add multiple favorite places at once. Each name is checked for
   * uniqueness individually; on the first duplicate the whole batch
   * aborts and throws so the client can show a precise error.
   */
  async addMany(places) {
    try {
      if (!this.db) throw new Error('MongoDB client not initialized in FavoritePlacesRepository.');
      if (!Array.isArray(places) || places.length === 0) return { insertedCount: 0 };

      // Pre-flight uniqueness scan — cheaper than inserting half a batch
      // and rolling back. We build a set of existing names first, then
      // throw if any incoming name collides.
      const incomingNames = places.map(p => (p && p.name) || '').filter(Boolean);
      if (incomingNames.length > 0) {
        const existing = await this.db
          .collection('favorite_places')
          .find(this._scopeFilter({ name: { $in: incomingNames } }))
          .project({ name: 1, _id: 0 })
          .toArray();
        if (existing.length > 0) {
          const names = existing.map(e => e.name).join(', ');
          throw new Error(
            `Cannot batch-save: the following names already exist: ${names}. ` +
            `Remove them from the batch or update them in place.`
          );
        }
      }

      const now = new Date().toISOString();
      const userId = globalThis.currentUser ? globalThis.currentUser.id : null;
      const documents = places.map(place => ({
        ...place,
        userId,
        createdAt: now,
        updatedAt: now
      }));

      const result = await this.db.collection('favorite_places').insertMany(documents);
      return { insertedCount: result.insertedCount || 0 };
    } catch (e) {
      console.error(`> [FAV_REPO] Add many to Atlas Failed: ${e.message}`);
      throw new Error(`Failed to batch save favorite places to MongoDB Atlas. Details: ${e.message}`);
    }
  }
}
