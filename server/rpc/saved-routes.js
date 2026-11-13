'use strict';

/**
 * server/rpc/saved-routes.js — the user's saved route library.
 * ==========================================================================
 *
 * Saved routes used to live ONLY in `td_saved_routes` in the browser, so the
 * library did not follow the account: a route drawn on a laptop was invisible
 * on a phone and in another browser. This handler is the account-backed copy.
 * The browser store stays canonical for rendering (every widget reads it
 * synchronously, offline), and `js/saved-routes-sync.mjs` reconciles the two.
 *
 * Identity and ownership:
 *   • the collection is `saved_routes`, keyed by `userId + id` (the id the
 *     CLIENT generates), so a replayed save updates one document rather than
 *     inserting a duplicate — the same property the planned-trip and POI
 *     stores rely on;
 *   • `id`, `userId`, `createdAt` and `updatedAt` are the server's: a payload
 *     that names them cannot set the first two, and cannot rewrite the
 *     original createdAt.
 *
 * Payload: a route can legitimately be large (1 000 waypoints, a GPX text, a
 * GeoJSON line), which is why `/api/rpc` carries its own 5 MB body limit
 * (`server/bootstrap/middleware.mjs`). The Zod schema bounds each field; this
 * module bounds how many routes one user may store and never returns
 * `_id`/`userId` to the browser.
 */

const SAVED_ROUTE_METHODS = new Set([
  'listSavedRoutes',
  'saveSavedRoute',
  'deleteSavedRoute',
]);

/** A user may store this many routes. A bound, not a target. */
const SAVED_ROUTE_LIMIT = 500;

/**
 * Ceiling on one saved route's persisted geometry.
 *
 * `waypoints` and `routeFeature` arrive as `.passthrough()` subdocuments
 * (server/rpc-schemas.js:277-280), so their per-object shape is unconstrained:
 * up to 1,000 waypoints of arbitrary keys, on each of 500 saved routes, over a
 * 5 MB request limit. That is an effectively unbounded write path into a
 * shared database (audit finding F-18). The SHAPE is left alone — clients put
 * their own fields in there — and the total is bounded here, at the one place
 * every write passes through.
 */
const MAX_ROUTE_BYTES = 512 * 1024;

const COLLECTION = 'saved_routes';

/**
 * Explicit DTO. Every field the client needs to render a route round-trips;
 * a field added to the document must be named here or it silently disappears
 * on the next account load.
 */
function toSavedRouteDto(doc) {
  if (!doc || typeof doc !== 'object') return null;
  const id = doc.id != null ? String(doc.id) : '';
  if (!id) return null;
  return {
    id,
    name: doc.name || '',
    activity: doc.activity || '',
    customActivityName: doc.customActivityName || null,
    difficulty: doc.difficulty != null ? doc.difficulty : null,
    distance: Number.isFinite(doc.distance) ? doc.distance : 0,
    duration: Number.isFinite(doc.duration) ? doc.duration : 0,
    ascent: Number.isFinite(doc.ascent) ? doc.ascent : 0,
    descent: Number.isFinite(doc.descent) ? doc.descent : null,
    transportMode: doc.transportMode || 'walk',
    createdAt: Number.isFinite(doc.createdAt) ? doc.createdAt : 0,
    statsSource: doc.statsSource || null,
    waypoints: Array.isArray(doc.waypoints) ? doc.waypoints : [],
    routeFeature: doc.routeFeature && typeof doc.routeFeature === 'object' ? doc.routeFeature : null,
    gpx: typeof doc.gpx === 'string' ? doc.gpx : null,
  };
}

/** The document this handler persists, from the validated route payload. */
function toDocument(route, userId, now) {
  return {
    userId,
    id: String(route.id).trim(),
    name: String(route.name).trim(),
    activity: route.activity ? String(route.activity).trim() : '',
    customActivityName: route.customActivityName || null,
    difficulty: route.difficulty != null ? route.difficulty : null,
    distance: Number.isFinite(route.distance) ? route.distance : 0,
    duration: Number.isFinite(route.duration) ? route.duration : 0,
    ascent: Number.isFinite(route.ascent) ? route.ascent : 0,
    descent: Number.isFinite(route.descent) ? route.descent : null,
    transportMode: route.transportMode ? String(route.transportMode).trim() : 'walk',
    createdAt: Number.isFinite(route.createdAt) ? route.createdAt : now.getTime(),
    statsSource: route.statsSource ? String(route.statsSource).trim() : null,
    waypoints: Array.isArray(route.waypoints) ? route.waypoints : [],
    routeFeature: route.routeFeature && typeof route.routeFeature === 'object'
      ? route.routeFeature : null,
    gpx: typeof route.gpx === 'string' ? route.gpx : null,
    updatedAt: now,
  };
}

function createSavedRoutesHandler({ getDb, now = () => new Date() }) {
  if (typeof getDb !== 'function') throw new Error('createSavedRoutesHandler requires getDb().');
  if (typeof now !== 'function') throw new Error('createSavedRoutesHandler requires now().');

  return {
    canHandle(method) {
      return SAVED_ROUTE_METHODS.has(method);
    },

    async execute(method, args, userId) {
      if (!SAVED_ROUTE_METHODS.has(method)) {
        throw new Error(`Unsupported saved-route RPC method: ${method}`);
      }
      if (typeof userId !== 'string' || !userId) {
        throw new Error('A user ID is required for saved-route operations.');
      }

      const db = getDb();
      if (!db) throw new Error('Database is temporarily unavailable.');
      const collection = db.collection(COLLECTION);

      if (method === 'listSavedRoutes') {
        const docs = await collection
          .find({ userId })
          .sort({ createdAt: -1 })
          .limit(SAVED_ROUTE_LIMIT)
          .toArray();
        return (Array.isArray(docs) ? docs : []).map(toSavedRouteDto).filter(Boolean);
      }

      if (method === 'saveSavedRoute') {
        const [route] = args;
        if (!route || !route.id || !route.name) {
          throw Object.assign(new Error('id and name are required'), { code: 'VALIDATION_ERROR' });
        }
        const doc = toDocument(route, userId, now());
        // Bounded at the write rather than in the schema — see MAX_ROUTE_BYTES.
        const geometryBytes = Buffer.byteLength(
          JSON.stringify({ waypoints: doc.waypoints, routeFeature: doc.routeFeature, gpx: doc.gpx }),
          'utf8'
        );
        if (geometryBytes > MAX_ROUTE_BYTES) {
          throw Object.assign(
            new Error('This route is too large to save (limit 512 KB of track data).'),
            { code: 'ROUTE_TOO_LARGE' }
          );
        }
        // Last-writer-wins upsert on the client id. `$setOnInsert` keeps the
        // ORIGINAL createdAt, so editing a route does not move it to the top
        // of the library on another device.
        await collection.updateOne(
          { userId, id: doc.id },
          {
            $set: {
              name: doc.name,
              activity: doc.activity,
              customActivityName: doc.customActivityName,
              difficulty: doc.difficulty,
              distance: doc.distance,
              duration: doc.duration,
              ascent: doc.ascent,
              descent: doc.descent,
              transportMode: doc.transportMode,
              statsSource: doc.statsSource,
              waypoints: doc.waypoints,
              routeFeature: doc.routeFeature,
              gpx: doc.gpx,
              updatedAt: doc.updatedAt,
            },
            $setOnInsert: { userId, id: doc.id, createdAt: doc.createdAt },
          },
          { upsert: true },
        );
        return { success: true, persisted: true, id: doc.id };
      }

      const [id] = args;
      if (!id) throw Object.assign(new Error('id is required'), { code: 'VALIDATION_ERROR' });
      // Scoped delete: an id alone never reaches another user's library.
      await collection.deleteOne({ userId, id: String(id).trim() });
      return { success: true, persisted: true, id: String(id).trim() };
    },
  };
}

module.exports = {
  SAVED_ROUTE_METHODS,
  SAVED_ROUTE_LIMIT,
  SAVED_ROUTES_COLLECTION: COLLECTION,
  createSavedRoutesHandler,
  toSavedRouteDto,
};
