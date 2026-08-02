'use strict';

/**
 * PR-R2.4 — trip-state RPC domain handler.
 *
 * The transport owns allowlisting, Zod validation, authentication, and HTTP
 * response mapping. This module owns only user-scoped draft/mission persistence
 * and preserves the existing result contracts.
 */

const TRIP_STATE_METHODS = new Set([
  'saveTripDraft',
  'getTripDraft',
  'saveMissionState',
  'getMissionState',
]);

function createTripStateHandler({ getDb, now = () => new Date() }) {
  if (typeof getDb !== 'function') throw new Error('createTripStateHandler requires getDb().');
  if (typeof now !== 'function') throw new Error('createTripStateHandler requires now().');

  return {
    canHandle(method) {
      return TRIP_STATE_METHODS.has(method);
    },

    async execute(method, args, userId) {
      if (!TRIP_STATE_METHODS.has(method)) {
        throw new Error(`Unsupported trip-state RPC method: ${method}`);
      }
      if (typeof userId !== 'string' || !userId) {
        throw new Error('A user ID is required for trip-state operations.');
      }

      const db = getDb();
      if (!db) throw new Error('Database is temporarily unavailable.');

      if (method === 'saveTripDraft') {
        const [draftKeyArg, data] = args;
        const draftKey = String(draftKeyArg || 'active').trim();
        if (!data || typeof data !== 'object' || Array.isArray(data)) {
          throw Object.assign(new Error('Draft data is required'), { code: 'VALIDATION_ERROR' });
        }
        const collection = db.collection('trip_drafts');
        const updatedAt = now();
        await collection.updateOne(
          { userId, draftKey },
          {
            $set: { data: { ...data }, updatedAt },
            $setOnInsert: { userId, createdAt: now() },
          },
          { upsert: true },
        );
        return { success: true, persisted: true, draftKey };
      }

      if (method === 'getTripDraft') {
        const [draftKeyArg] = args;
        const draftKey = String(draftKeyArg || 'active').trim();
        const document = await db.collection('trip_drafts').findOne({ userId, draftKey });
        return document ? document.data : null;
      }

      if (method === 'saveMissionState') {
        const [state] = args;
        if (!state || typeof state !== 'object' || Array.isArray(state)) {
          throw Object.assign(new Error('Mission state is required'), { code: 'VALIDATION_ERROR' });
        }
        const updatedAt = now();
        await db.collection('mission_states').updateOne(
          { userId },
          {
            $set: { state: { ...state }, updatedAt },
            $setOnInsert: { userId, createdAt: now() },
          },
          { upsert: true },
        );
        return { success: true, persisted: true };
      }

      const document = await db.collection('mission_states').findOne({ userId });
      return document ? document.state : null;
    },
  };
}

module.exports = { TRIP_STATE_METHODS, createTripStateHandler };
