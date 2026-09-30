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
 * is driven by the request user context (PR-R1.8): the /api/rpc
 * dispatcher runs every handler inside AsyncLocalStorage
 * (server/user-context.js) and this class reads it through
 * Utils/UserContext.mjs. Concurrent requests can no longer observe each
 * other's user — the legacy `globalThis.currentUser` mirror was retired
 * in PR-A4; unscoped boot/admin-seeding paths resolve to null and guard
 * for it.
 *
 * Backwards compat: server.js mirrors `FavoritePlacesRepository` onto
 * `context.X` and `globalThis.X`. The classic-script AppGlobals.js
 * does `new FavoritePlacesRepository(globalThis.db)`, so we need to
 * keep the class on globalThis at request-dispatch time (which server.js
 * does for the un-migrated AppGlobals.js path).
 *
 * ONE STORE (consolidation). This repository used to own a second MongoDB
 * collection, `favorite_places` — an American-spelled twin of the canonical
 * `favourite_places` the RPC handler writes. Two collections meant two
 * answers to "what are my favourite places": a place added through the
 * `addFavoritePlaceEnriched` / `saveMultipleFavoritePlaces` path was
 * invisible to FavouritesPanel, and a place saved there was invisible to the
 * dialogs — exactly the split-brain the audit recorded as a data-boundary
 * note. Both paths now read and write the SAME canonical collection;
 * `scripts/migrate-favourite-places.mjs` merged the legacy rows in without
 * deleting either side, then dropped the legacy collection in its gated
 * `--drop-legacy` contract step (`--verify` must be clean first). Nothing
 * names `favorite_places` any more — no index, no account-deletion/export
 * entry — so this repository and the RPC handler are the only two readers of
 * one store.
 *
 * The model is the handler's, extended so both families can address every
 * row: the unique key is `(userId, name)` (the canonical index), and every
 * document also carries an `id` so the id-keyed RPC methods
 * (`saveFavoritePlace`/`deleteFavouritePlace`) can address rows this
 * repository created. Timestamps are Date objects on both paths.
 */
import { getCurrentUser, getCurrentUserId } from '../../Utils/UserContext.mjs';

/** The ONE favourite-places collection. Exported for the migration + tests. */
export const COLLECTION = 'favourite_places';

/**
 * A unique, opaque id for a place that arrived without one (the name-keyed
 * repository paths: add/addMany, and migrated legacy rows). The id-keyed RPC
 * methods cannot address a row that has no id, so every stored document gets
 * one. Dependency-free on purpose — this module is also read by the browser-
 * safe legacy path, so no `mongodb`/`crypto` import here.
 */
export function generatePlaceId() {
  return 'fav-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);
}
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
    const userId = getCurrentUserId();
    return { ...extra, ...(userId ? { userId } : {}) };
  }

  /**
   * Throws a clear, user-readable error if (userId, name) is already taken.
   * Skipped for the GLOBAL migration path (no user context) so admins can
   * seed defaults.
   */
  async _assertUnique(name) {
    if (!getCurrentUserId()) return; // bypass during admin seeding
    if (!name) throw new Error('FavoritePlacesRepository: name is required for uniqueness check');
    const existing = await this.db.collection(COLLECTION).findOne(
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
      // PR-R1.8: bounded read — stable sort + a generous default limit so
      // a large account can never produce an unbounded result set.
      const documents = await this.db
        .collection(COLLECTION)
        .find(this._scopeFilter())
        .sort({ createdAt: -1 })
        .limit(1000)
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

      // PR-R1.8: normal single writes reject a null user id. Unscoped
      // writes are reserved for the documented admin-seeding path (addMany
      // with no user context); add() is a user action and fails closed.
      const userId = getCurrentUserId();
      if (!userId) {
        throw new Error('FavoritePlacesRepository.add: requires an authenticated user');
      }

      // One document model across both paths: name-keyed writes still carry an
      // `id`, because the id-keyed RPC methods (delete/save) must be able to
      // address every row in the one collection. An explicit client id wins.
      const now = new Date();
      const doc = {
        ...place,
        userId,
        id: place.id || generatePlaceId(),
        createdAt: now,
        updatedAt: now
      };
      const result = await this.db.collection(COLLECTION).insertOne(doc);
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
      const updateDoc = { $set: { ...updates, updatedAt: new Date() } };
      const result = await this.db.collection(COLLECTION).updateOne(filter, updateDoc);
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
        .collection(COLLECTION)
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
          .collection(COLLECTION)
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

      const now = new Date();
      const userId = getCurrentUserId();
      const documents = places.map(place => ({
        ...place,
        userId,
        id: (place && place.id) || generatePlaceId(),
        createdAt: now,
        updatedAt: now
      }));

      const result = await this.db.collection(COLLECTION).insertMany(documents);
      return { insertedCount: result.insertedCount || 0 };
    } catch (e) {
      console.error(`> [FAV_REPO] Add many to Atlas Failed: ${e.message}`);
      throw new Error(`Failed to batch save favorite places to MongoDB Atlas. Details: ${e.message}`);
    }
  }
}
