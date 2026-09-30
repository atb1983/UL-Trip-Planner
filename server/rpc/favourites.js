'use strict';

/**
 * PR-R2.4 — favourite-place RPC domain handler.
 *
 * The transport owns allowlisting, Zod validation, authentication, and HTTP
 * response mapping. This module owns only user-scoped persistence in the
 * CANONICAL `favourite_places` collection and preserves the existing RPC
 * result contracts used by FavouritesPanel.
 *
 * PR-A8 slice 6 — the American-spelling favourite-place RPCs
 * (`getFavoritePlaces`, `addFavoritePlaceEnriched`, `deleteFavoritePlace`,
 * `updateFavoritePlace`, `updateFavoriteNote`, `saveMultipleFavoritePlaces`)
 * migrated out of the legacy VM-context bridge (server/rpc/legacy.js) into
 * this handler. They delegate to the same boot-time FavoritePlacesRepository
 * instance the old `context[method]` bridges used, so behavior — including
 * the no-repo fallbacks and error shapes — is preserved exactly.
 *
 * ONE STORE (consolidation). Both spellings now read and write
 * `favourite_places`: the repository was retargeted from its own
 * `favorite_places` collection, and `scripts/migrate-favourite-places.mjs`
 * merged the rows of the old store in. The two families differ only in KEY —
 * the British methods are `id`-keyed (client ids), the repository methods are
 * `name`-keyed — and every stored document carries both, so a place saved in
 * one surface is visible and deletable in the other.
 */

const FAVOURITE_METHODS = new Set([
  'getFavouritePlaces',
  'saveFavouritePlace',
  'deleteFavouritePlace',
  // PR-A8 slice 6 — American-spelling favourites (repository-backed legacy
  // bridges consolidated here; removalTarget in the old inventory).
  'getFavoritePlaces',
  'addFavoritePlaceEnriched',
  'deleteFavoritePlace',
  'updateFavoritePlace',
  'updateFavoriteNote',
  'saveMultipleFavoritePlaces',
]);

const RESERVED_PLACE_FIELDS = new Set([
  '_id',
  'userId',
  'createdAt',
  'updatedAt',
]);

function createFavouritesHandler({
  getDb,
  now = () => new Date(),
  logger = console,
  getFavouritePlacesRepo,
}) {
  if (typeof getDb !== 'function') throw new Error('createFavouritesHandler requires getDb().');
  if (typeof now !== 'function') throw new Error('createFavouritesHandler requires now().');

  // PR-R1.2: the favourite-place surface is a deliberate DENYLIST, not a
  // strict allowlist — clients send arbitrary place fields (note, lat,
  // lon, …) that must round-trip unchanged, so we strip only the reserved
  // DB-internal keys ($-prefixed, dotted, _id/userId/timestamps). This is
  // the same projection used on write, so read and write stay symmetric.
  function sanitizePlace(place) {
    return Object.fromEntries(
      Object.entries(place || {}).filter(([key]) => (
        !RESERVED_PLACE_FIELDS.has(key)
        && !key.startsWith('$')
        && !key.includes('.')
      )),
    );
  }

  // PR-A8 slice 6 — the American-spelling methods delegate to the boot-time
  // FavoritePlacesRepository instance (the same one the legacy
  // `context.FavoritePlacesRepositoryInstance` bridges used). The accessor is
  // lazy so the repo may be constructed after this handler (mirrors the
  // getGearRepository pattern in server/rpc/gear-items.js).
  const repo = () => (typeof getFavouritePlacesRepo === 'function'
    ? getFavouritePlacesRepo()
    : null);

  return {
    canHandle(method) {
      return FAVOURITE_METHODS.has(method);
    },

    async execute(method, args, userId) {
      if (!FAVOURITE_METHODS.has(method)) {
        throw new Error(`Unsupported favourite-place RPC method: ${method}`);
      }
      if (typeof userId !== 'string' || !userId) {
        throw new Error('A user ID is required for favourite-place operations.');
      }

      // ── PR-A8 slice 6: American-spelling repository delegates ─────────
      // These were the legacy `context[method]` bridges. The repository
      // scopes reads/writes to the current user (Utils/UserContext.mjs /
      // AsyncLocalStorage), so the userId argument is accepted for dispatch
      // parity but the repo's own ALS-bound identity is authoritative —
      // exactly as the old bridges behaved.
      const favouriteRepo = repo();

      if (method === 'getFavoritePlaces') {
        try {
          if (favouriteRepo && typeof favouriteRepo.getAll === 'function') {
            return await favouriteRepo.getAll();
          }
          logger.warn?.('[favourites] getFavoritePlaces: no repo, returning []');
          return [];
        } catch (e) {
          logger.warn?.('[favourites] getFavoritePlaces error:', e && e.message);
          return [];
        }
      }

      if (method === 'addFavoritePlaceEnriched') {
        const [place] = args;
        const payload = place || {};
        try {
          if (favouriteRepo && typeof favouriteRepo.add === 'function') {
            const id = await favouriteRepo.add(payload);
            return { success: true, place: { ...payload, _id: id } };
          }
          logger.warn('[favourites] addFavoritePlaceEnriched: no repo, returning no-op success');
          return { success: true, persisted: false, place: payload, note: 'Phase 39 no-op stub (no repo)' };
        } catch (e) {
          logger.warn('[favourites] addFavoritePlaceEnriched error:', e && e.message);
          return { success: false, error: e && e.message, place: payload };
        }
      }

      if (method === 'deleteFavoritePlace') {
        try {
          if (favouriteRepo && typeof favouriteRepo.deleteByName === 'function') {
            return await favouriteRepo.deleteByName(args[0]);
          }
          logger.warn('[favourites] deleteFavoritePlace: no repo, returning true');
          return true;
        } catch (e) {
          logger.warn('[favourites] deleteFavoritePlace error:', e && e.message);
          return false;
        }
      }

      if (method === 'updateFavoritePlace') {
        try {
          if (favouriteRepo && typeof favouriteRepo.updateByName === 'function') {
            return await favouriteRepo.updateByName(args[0], args[1]);
          }
          logger.warn('[favourites] updateFavoritePlace: no repo, returning false');
          return false;
        } catch (e) {
          logger.warn('[favourites] updateFavoritePlace error:', e && e.message);
          return false;
        }
      }

      if (method === 'updateFavoriteNote') {
        // Dialogs call this as a best-effort note write; the repository's
        // updateByName(name, { note }) is the exact legacy behavior.
        try {
          if (favouriteRepo && typeof favouriteRepo.updateByName === 'function') {
            const ok = await favouriteRepo.updateByName(args[0], { note: args[1] });
            return { success: !!ok, persisted: !!ok, note: ok ? '' : 'update failed' };
          }
          logger.warn('[favourites] updateFavoriteNote: no repo, returning success');
          return { success: true, persisted: false, note: 'Phase 39 no-op stub (no repo)' };
        } catch (e) {
          logger.warn('[favourites] updateFavoriteNote error:', e && e.message);
          return { success: false, persisted: false, error: e && e.message, note: 'update failed' };
        }
      }

      if (method === 'saveMultipleFavoritePlaces') {
        const rows = args[0];
        const list = Array.isArray(rows) ? rows : [];
        try {
          if (favouriteRepo && typeof favouriteRepo.addMany === 'function') {
            const res = await favouriteRepo.addMany(list);
            return { success: true, persisted: true, count: res.insertedCount || list.length, result: res };
          }
          logger.warn('[favourites] saveMultipleFavoritePlaces: no repo, returning no-op');
          return { success: true, persisted: false, count: list.length, note: 'Phase 39 no-op stub (no repo)' };
        } catch (e) {
          logger.warn('[favourites] saveMultipleFavoritePlaces error:', e && e.message);
          return { success: false, persisted: false, count: list.length, error: e && e.message };
        }
      }

      // ── British-spelling methods (canonical favourites_places store) ──
      const db = getDb();
      if (!db) throw new Error('Database is temporarily unavailable.');
      const collection = db.collection('favourite_places');

      if (method === 'getFavouritePlaces') {
        const docs = await collection.find({ userId }).sort({ createdAt: -1 }).limit(1000).toArray();
        // PR-R1.2: project through the same allowlist used on write —
        // `_id`/`userId`/`createdAt`/`updatedAt` and unsafe keys never
        // leave the server.
        return (Array.isArray(docs) ? docs : []).map(sanitizePlace);
      }

      if (method === 'saveFavouritePlace') {
        const [place] = args;
        if (!place || !place.id || !place.name) {
          throw Object.assign(new Error('id and name are required'), { code: 'VALIDATION_ERROR' });
        }
        const safePlace = sanitizePlace(place);
        const updatedAt = now();
        await collection.updateOne(
          { userId, id: place.id },
          {
            $set: { ...safePlace, updatedAt },
            $setOnInsert: { userId, createdAt: now() },
          },
          { upsert: true },
        );
        return { success: true, persisted: true, id: place.id };
      }

      const [id] = args;
      if (!id) throw Object.assign(new Error('id is required'), { code: 'VALIDATION_ERROR' });
      try {
        await collection.deleteOne({ userId, id });
      } catch (error) {
        logger.warn?.('[favourite_places] delete failed:', error.message);
        throw error;
      }
      return { success: true, persisted: true, id };
    },
  };
}

module.exports = {
  FAVOURITE_METHODS,
  RESERVED_PLACE_FIELDS,
  createFavouritesHandler,
};