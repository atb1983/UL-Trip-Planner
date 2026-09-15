'use strict';

/**
 * Global POI domain handler.
 *
 * POIs are user-owned places that live INDEPENDENTLY of any route: the map
 * panel lists and draws them on every route (including a new one), and
 * discarding a route must never take them with it. That is the whole reason
 * this store exists — the old shape was a `routing:false` waypoint inside
 * `route.waypoints`, so clearing the route deleted the user's camp, water and
 * summit pins with it.
 *
 * Mirrors the favourites domain (server/rpc/favourites.js): the transport owns
 * allowlisting, Zod validation, authentication and HTTP mapping; this module
 * owns only user-scoped persistence in `poi_places`.
 *
 * Difference from favourites: a favourite is an arbitrary client-shaped place
 * (hence that surface's documented DENYLIST), while a POI has a known shape —
 * so writes here go through a precise ALLOWLIST projection, and coordinates
 * are validated (finite + in range) as a second line of defence behind the Zod
 * schemas.
 *
 * Identity is never trusted from the client: every read and write is scoped to
 * the authenticated `userId` passed by the dispatcher, so a cross-user id can
 * never touch another account's row.
 */

/** RPC methods owned by this handler (dispatcher allowlist claims). */
const POI_METHODS = new Set(['listPois', 'addPoi', 'updatePoi', 'deletePoi']);

/** Hard ceiling per user — a runaway client cannot grow the collection without bound. */
const MAX_POIS_PER_USER = 500;

/** Fields a POI may carry. Everything else a client sends is dropped. */
const POI_FIELDS = ['id', 'name', 'lat', 'lon', 'pointType', 'customPointType', 'note', 'elev'];

const MAX_NAME = 120;
const MAX_NOTE = 500;
const MAX_TYPE = 40;
const MAX_ID = 64;

/** Stable, client-safe error codes (no stack traces, no DB detail). */
const VALIDATION_ERROR = 'VALIDATION_ERROR';
const POI_LIMIT_ERROR = 'POI_LIMIT_REACHED';

function validationError(message) {
  return Object.assign(new Error(message), { code: VALIDATION_ERROR });
}

function isValidLat(v) {
  return typeof v === 'number' && Number.isFinite(v) && v >= -90 && v <= 90;
}

function isValidLon(v) {
  return typeof v === 'number' && Number.isFinite(v) && v >= -180 && v <= 180;
}

/** Trim + bound a user-supplied string, or return null for "absent". */
function cleanString(value, max) {
  if (value === undefined || value === null) return null;
  const s = String(value).trim();
  if (!s) return null;
  return s.slice(0, max);
}

/**
 * Project a client payload onto the POI allowlist. `$`-prefixed / dotted keys
 * and DB internals can never survive this, because only named fields are read.
 * Returns `{ ok: false, reason }` for a payload no caller should ever store.
 */
function projectPoi(input) {
  const src = input && typeof input === 'object' ? input : {};
  if (!isValidLat(src.lat) || !isValidLon(src.lon)) {
    return { ok: false, reason: 'lat/lon must be finite numbers in range' };
  }
  const name = cleanString(src.name, MAX_NAME);
  if (!name) return { ok: false, reason: 'name is required' };

  const poi = {
    name,
    lat: src.lat,
    lon: src.lon,
    pointType: cleanString(src.pointType, MAX_TYPE),
    customPointType: cleanString(src.customPointType, MAX_TYPE * 2),
    note: cleanString(src.note, MAX_NOTE),
    elev: typeof src.elev === 'number' && Number.isFinite(src.elev) ? src.elev : null,
  };
  const id = cleanString(src.id, MAX_ID);
  if (id) poi.id = id;
  return { ok: true, poi };
}

/** Read a stored doc back through the same allowlist (never leak _id/userId). */
function toDto(doc) {
  const out = {};
  for (const field of POI_FIELDS) {
    if (doc[field] !== undefined && doc[field] !== null) out[field] = doc[field];
  }
  if (doc.createdAt) out.createdAt = doc.createdAt;
  if (doc.updatedAt) out.updatedAt = doc.updatedAt;
  return out;
}

/** Server-side id for a POI the client did not name (crypto.randomUUID is Node 16+). */
function newPoiId() {
  try {
    const { randomUUID } = require('node:crypto');
    return randomUUID();
  } catch (_) {
    return 'poi-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);
  }
}

function createPoisHandler({
  getDb,
  now = () => new Date(),
  logger = console,
}) {
  if (typeof getDb !== 'function') throw new Error('createPoisHandler requires getDb().');
  if (typeof now !== 'function') throw new Error('createPoisHandler requires now().');

  async function collection() {
    const db = getDb();
    if (!db) throw Object.assign(new Error('Database is temporarily unavailable.'), { code: 'DB_UNAVAILABLE' });
    return db.collection('poi_places');
  }

  return {
    canHandle(method) {
      return POI_METHODS.has(method);
    },

    async execute(method, args, userId) {
      if (!POI_METHODS.has(method)) {
        throw new Error(`Unsupported POI RPC method: ${method}`);
      }
      if (typeof userId !== 'string' || !userId) {
        throw validationError('A user ID is required for POI operations.');
      }
      const col = await collection();

      // ── list ────────────────────────────────────────────────────────
      if (method === 'listPois') {
        const docs = await col
          .find({ userId }, { projection: { _id: 0, userId: 0 } })
          .sort({ createdAt: 1 })
          .limit(MAX_POIS_PER_USER)
          .toArray();
        const pois = (Array.isArray(docs) ? docs : []).map(toDto);
        return { success: true, persisted: true, count: pois.length, pois };
      }

      // ── add (idempotent by client-supplied id) ───────────────────────
      if (method === 'addPoi') {
        const projected = projectPoi(args[0]);
        if (!projected.ok) throw validationError(projected.reason);
        const poi = projected.poi;
        poi.id = poi.id || newPoiId();

        // Upsert on { userId, id } so a POI queued offline and replayed after
        // reconnect lands exactly once (the outbox retries by id).
        const existing = await col.findOne({ userId, id: poi.id });
        if (!existing) {
          const count = await col.countDocuments({ userId });
          if (count >= MAX_POIS_PER_USER) {
            throw Object.assign(
              new Error(`POI limit reached (${MAX_POIS_PER_USER} per account).`),
              { code: POI_LIMIT_ERROR },
            );
          }
        }
        const updatedAt = now();
        await col.updateOne(
          { userId, id: poi.id },
          { $set: { ...poi, updatedAt }, $setOnInsert: { userId, createdAt: now() } },
          { upsert: true },
        );
        return { success: true, persisted: true, created: !existing, poi: toDto({ ...poi, updatedAt }) };
      }

      // ── update ───────────────────────────────────────────────────────
      if (method === 'updatePoi') {
        const id = cleanString(args[0], MAX_ID);
        if (!id) throw validationError('id is required');
        const patch = args[1] && typeof args[1] === 'object' ? args[1] : {};
        const set = {};
        if (patch.name !== undefined) {
          const name = cleanString(patch.name, MAX_NAME);
          if (!name) throw validationError('name cannot be empty');
          set.name = name;
        }
        if (patch.lat !== undefined) {
          if (!isValidLat(patch.lat)) throw validationError('lat must be finite and in range');
          set.lat = patch.lat;
        }
        if (patch.lon !== undefined) {
          if (!isValidLon(patch.lon)) throw validationError('lon must be finite and in range');
          set.lon = patch.lon;
        }
        if (patch.pointType !== undefined) set.pointType = cleanString(patch.pointType, MAX_TYPE);
        if (patch.customPointType !== undefined) set.customPointType = cleanString(patch.customPointType, MAX_TYPE * 2);
        if (patch.note !== undefined) set.note = cleanString(patch.note, MAX_NOTE);
        if (patch.elev !== undefined) {
          set.elev = typeof patch.elev === 'number' && Number.isFinite(patch.elev) ? patch.elev : null;
        }
        if (!Object.keys(set).length) throw validationError('updatePoi needs at least one known field');

        set.updatedAt = now();
        const res = await col.findOneAndUpdate(
          { userId, id },
          { $set: set },
          { returnDocument: 'after', projection: { _id: 0, userId: 0 } },
        );
        const doc = res && (res.value !== undefined ? res.value : res);
        if (!doc) return { success: false, persisted: true, id, reason: 'not_found' };
        return { success: true, persisted: true, poi: toDto(doc) };
      }

      // ── delete (owner-scoped, idempotent) ────────────────────────────
      const id = cleanString(args[0], MAX_ID);
      if (!id) throw validationError('id is required');
      const result = await col.deleteOne({ userId, id });
      return { success: true, persisted: true, id, deleted: (result && result.deletedCount) || 0 };
    },
  };
}

module.exports = {
  POI_METHODS,
  POI_FIELDS,
  MAX_POIS_PER_USER,
  createPoisHandler,
  projectPoi,
};
