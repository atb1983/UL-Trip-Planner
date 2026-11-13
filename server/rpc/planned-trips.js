'use strict';

/**
 * server/rpc/planned-trips.js — the user's FUTURE trips.
 * ==========================================================================
 *
 * A planned (future) trip is a trip record the user intends to take: a name, an
 * activity and a START DATE, plus optional real trip fields (days, distance,
 * elevation, place, notes). It is deliberately NOT:
 *
 *   • a `trip_drafts` document — a draft is in-progress editing state with ONE
 *     active slot per user, and a draft reset must not delete a trip the user
 *     is still planning to take;
 *   • a `trips` document — that collection is the dashboard's write-only dump
 *     of a whole gear payload (`POST /api/trips` inserts `r` verbatim, nothing
 *     reads it back), so it has no document shape to read;
 *   • a `trip_logs` row — a log is a trip that HAPPENED.
 *
 * So it owns its collection (`planned_trips`), its own uniqueness key
 * (`userId + id` — the id the CLIENT generates, which is what makes the offline
 * outbox replay idempotent), and an explicit allowlist projection out.
 *
 * The RPC transport owns allowlisting, Zod validation, authentication and HTTP
 * response mapping. This module owns only user-scoped persistence — the
 * `userId` here is the transport's authenticated AsyncLocalStorage identity,
 * never a value from the request body.
 */

const PLANNED_TRIP_METHODS = new Set([
  'listPlannedTrips',
  'savePlannedTrip',
  'deletePlannedTrip',
]);

/** A user may plan this many future trips. A bound, not a target. */
const PLANNED_TRIP_LIMIT = 200;

const COLLECTION = 'planned_trips';

/**
 * PR-R1.2-style explicit DTO. `_id`/`userId`/`createdAt` never leave the
 * server; every field the client stored comes back, and nothing else does —
 * a field added to the document must be named here or it silently stops
 * round-tripping.
 */
const PLANNED_TRIP_TYPES = new Set(['trip', 'business', 'race', 'training']);

function _cleanOccurrenceLinks(raw) {
  if (!Array.isArray(raw)) return null;
  var out = [];
  for (var i = 0; i < raw.length && out.length < 400; i++) {
    var it = raw[i];
    if (!it || typeof it !== 'object') continue;
    var date = (typeof it.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(it.date.trim())) ? it.date.trim()
      : (typeof it.occurrenceKey === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(it.occurrenceKey.trim()) ? it.occurrenceKey.trim() : '');
    if (!date) continue;
    var row = { date: date };
    if (it.logId) row.logId = String(it.logId).trim().slice(0, 120);
    if (it.archiveId) row.archiveId = String(it.archiveId).trim().slice(0, 120);
    if (it.completedAt) row.completedAt = String(it.completedAt).slice(0, 40);
    if (it.status) row.status = String(it.status).trim().slice(0, 40);
    out.push(row);
  }
  return out.length ? out : null;
}

function toPlannedTripDto(doc) {
  if (!doc || typeof doc !== 'object') return null;
  const id = doc.id != null ? String(doc.id) : '';
  if (!id) return null;
  const dto = {
    id,
    name: doc.name || '',
    type: PLANNED_TRIP_TYPES.has(String(doc.type || '').trim()) ? String(doc.type).trim() : 'trip',
    activity: doc.activity || '',
    startDate: doc.startDate || '',
    color: doc.color || '',
    remind: doc.remind || '',
    status: doc.status || '',
    recurrence: doc.recurrence || null,
  };
  // Optional real fields: present only when the record actually carries them,
  // so "not stated" stays distinguishable from a measured zero.
  if (doc.endDate) dto.endDate = String(doc.endDate);
  if (typeof doc.durationDays === 'number' && isFinite(doc.durationDays)) dto.durationDays = doc.durationDays;
  if (typeof doc.distanceKm === 'number' && isFinite(doc.distanceKm)) dto.distanceKm = doc.distanceKm;
  if (typeof doc.elevationGain === 'number' && isFinite(doc.elevationGain)) dto.elevationGain = doc.elevationGain;
  if (doc.location) dto.location = String(doc.location);
  if (doc.linkedLogId) dto.linkedLogId = String(doc.linkedLogId);
  if (doc.sourceLogId) dto.sourceLogId = String(doc.sourceLogId);
  if (doc.startedAt) dto.startedAt = String(doc.startedAt);
  if (doc.completedAt) dto.completedAt = String(doc.completedAt);
  var occLinks = _cleanOccurrenceLinks(doc.occurrenceLinks || doc.completedOccurrences);
  if (occLinks) dto.occurrenceLinks = occLinks;
  var description = doc.description || doc.notes;
  if (description) dto.description = String(description);
  return dto;
}

/**
 * The document this handler is willing to PERSIST, from the validated args.
 * Identity and audit fields are the server's: a request that names `userId`,
 * `_id`, `createdAt` or `updatedAt` cannot set them (the same contract the crew
 * and trip-state handlers hold).
 */
function toDocument(trip, userId, now) {
  const type = PLANNED_TRIP_TYPES.has(String(trip.type || '').trim()) ? String(trip.type).trim() : 'trip';
  const doc = {
    userId,
    id: String(trip.id).trim(),
    name: String(trip.name).trim(),
    type,
    activity: trip.activity ? String(trip.activity).trim() : '',
    startDate: String(trip.startDate).trim(),
    color: trip.color ? String(trip.color).trim() : '',
    remind: trip.remind ? String(trip.remind).trim() : '',
    status: trip.status ? String(trip.status).trim() : '',
    recurrence: trip.recurrence ? { freq: trip.recurrence.freq, until: trip.recurrence.until, count: trip.recurrence.count } : null,
    updatedAt: now,
    createdAt: now,
  };
  if (trip.endDate) doc.endDate = String(trip.endDate).trim();
  if (typeof trip.durationDays === 'number') doc.durationDays = trip.durationDays;
  if (typeof trip.distanceKm === 'number') doc.distanceKm = trip.distanceKm;
  if (typeof trip.elevationGain === 'number') doc.elevationGain = trip.elevationGain;
  if (trip.location) doc.location = String(trip.location).trim();
  if (trip.linkedLogId) doc.linkedLogId = String(trip.linkedLogId).trim().slice(0, 120);
  if (trip.sourceLogId) doc.sourceLogId = String(trip.sourceLogId).trim().slice(0, 120);
  if (trip.startedAt) doc.startedAt = String(trip.startedAt).slice(0, 40);
  if (trip.completedAt) doc.completedAt = String(trip.completedAt).slice(0, 40);
  var occLinks = _cleanOccurrenceLinks(trip.occurrenceLinks || trip.completedOccurrences);
  if (occLinks) doc.occurrenceLinks = occLinks;
  var description = trip.description != null ? trip.description : trip.notes;
  if (description) doc.description = String(description).trim();
  return doc;
}

function createPlannedTripsHandler({ getDb, now = () => new Date() }) {
  if (typeof getDb !== 'function') throw new Error('createPlannedTripsHandler requires getDb().');
  if (typeof now !== 'function') throw new Error('createPlannedTripsHandler requires now().');

  return {
    canHandle(method) {
      return PLANNED_TRIP_METHODS.has(method);
    },

    async execute(method, args, userId) {
      if (!PLANNED_TRIP_METHODS.has(method)) {
        throw new Error(`Unsupported planned-trip RPC method: ${method}`);
      }
      if (typeof userId !== 'string' || !userId) {
        throw new Error('A user ID is required for planned-trip operations.');
      }

      const db = getDb();
      if (!db) throw new Error('Database is temporarily unavailable.');
      const collection = db.collection(COLLECTION);

      if (method === 'listPlannedTrips') {
        // Bounded read with a stable sort: soonest first, so the calendar's own
        // order is the server's order.
        const docs = await collection
          .find({ userId })
          .sort({ startDate: 1, createdAt: 1 })
          .limit(PLANNED_TRIP_LIMIT)
          .toArray();
        return (Array.isArray(docs) ? docs : []).map(toPlannedTripDto).filter(Boolean);
      }

      if (method === 'savePlannedTrip') {
        const [trip] = args;
        if (!trip || !trip.id || !trip.name || !trip.startDate) {
          throw Object.assign(new Error('id, name and startDate are required'), { code: 'VALIDATION_ERROR' });
        }
        // Last-writer-wins upsert on the client-generated id: this is the
        // property that makes an outbox replay of the same save a no-op rather
        // than a duplicate trip. `$setOnInsert` keeps the ORIGINAL createdAt.
        const doc = toDocument(trip, userId, now());
        await collection.updateOne(
          { userId, id: doc.id },
          {
            $set: {
              name: doc.name,
              type: doc.type,
              activity: doc.activity,
              startDate: doc.startDate,
              endDate: doc.endDate,
              updatedAt: doc.updatedAt,
              // An omitted optional field is UNSTATED, and the update must say
              // so: leaving the stored value in place would resurrect a value
              // the user just cleared.
              durationDays: doc.durationDays,
              distanceKm: doc.distanceKm,
              elevationGain: doc.elevationGain,
              location: doc.location,
              description: doc.description,
              color: doc.color,
              remind: doc.remind,
              status: doc.status,
              recurrence: doc.recurrence,
              linkedLogId: doc.linkedLogId,
              sourceLogId: doc.sourceLogId,
              startedAt: doc.startedAt,
              completedAt: doc.completedAt,
              occurrenceLinks: doc.occurrenceLinks,
            },
            $unset: { notes: "" },
            $setOnInsert: { userId, id: doc.id, createdAt: doc.createdAt },
          },
          { upsert: true },
        );
        return { success: true, persisted: true, id: doc.id };
      }

      const [id] = args;
      if (!id) throw Object.assign(new Error('id is required'), { code: 'VALIDATION_ERROR' });
      await collection.deleteOne({ userId, id: String(id).trim() });
      return { success: true, persisted: true, id: String(id).trim() };
    },
  };
}

module.exports = {
  PLANNED_TRIP_METHODS,
  PLANNED_TRIP_LIMIT,
  PLANNED_TRIPS_COLLECTION: COLLECTION,
  createPlannedTripsHandler,
  toPlannedTripDto,
};
