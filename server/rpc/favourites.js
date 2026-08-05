'use strict';

/**
 * PR-R2.4 — favourite-place RPC domain handler.
 *
 * The transport owns allowlisting, Zod validation, authentication, and HTTP
 * response mapping. This module owns only user-scoped persistence in the
 * legacy `favourite_places` collection and preserves the existing RPC result
 * contracts used by FavouritesPanel.
 */

const FAVOURITE_METHODS = new Set([
  'getFavouritePlaces',
  'saveFavouritePlace',
  'deleteFavouritePlace',
]);

const RESERVED_PLACE_FIELDS = new Set([
  '_id',
  'userId',
  'createdAt',
  'updatedAt',
]);

function createFavouritesHandler({ getDb, now = () => new Date(), logger = console }) {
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
