'use strict';

/**
 * PR-R2.4 — crew RPC domain handler.
 *
 * The RPC transport owns allowlisting, validation, authentication, and HTTP
 * response mapping. This module owns only user-scoped crew persistence.
 */

const CREW_METHODS = new Set([
  'getCrewMembers',
  'saveCrewMember',
  'deleteCrewMember',
  'reorderCrewMembers',
]);

function createCrewHandler({ getDb, now = () => new Date() }) {
  if (typeof getDb !== 'function') throw new Error('createCrewHandler requires getDb().');
  if (typeof now !== 'function') throw new Error('createCrewHandler requires now().');

  return {
    canHandle(method) {
      return CREW_METHODS.has(method);
    },

    async execute(method, args, userId) {
      if (!CREW_METHODS.has(method)) {
        throw new Error(`Unsupported crew RPC method: ${method}`);
      }
      if (typeof userId !== 'string' || !userId) {
        throw new Error('A user ID is required for crew operations.');
      }

      const db = getDb();
      if (!db) throw new Error('Database is temporarily unavailable.');
      const collection = db.collection('crew_members');

      if (method === 'getCrewMembers') {
        return collection.find({ userId }).sort({ sortOrder: 1 }).limit(500).toArray();
      }

      if (method === 'saveCrewMember') {
        const [member] = args;
        if (!member || !member.memberId || !member.name) {
          throw Object.assign(new Error('memberId and name are required'), { code: 'VALIDATION_ERROR' });
        }
        const { _id, userId: ignoredUserId, createdAt: ignoredCreatedAt, updatedAt: ignoredUpdatedAt, ...safeMember } = member;
        const updatedAt = now();
        await collection.updateOne(
          { userId, memberId: member.memberId },
          {
            $set: { ...safeMember, memberId: member.memberId, updatedAt },
            $setOnInsert: { userId, createdAt: now() },
          },
          { upsert: true },
        );
        return { success: true, persisted: true, memberId: member.memberId };
      }

      if (method === 'deleteCrewMember') {
        const [memberId] = args;
        if (!memberId) throw Object.assign(new Error('memberId is required'), { code: 'VALIDATION_ERROR' });
        await collection.deleteOne({ userId, memberId });
        return { success: true, persisted: true, memberId };
      }

      const [orderedIds] = args;
      if (!Array.isArray(orderedIds) || orderedIds.length === 0) {
        return { success: true, persisted: true, count: 0 };
      }
      const operations = orderedIds.map((memberId, sortOrder) => ({
        updateOne: {
          filter: { userId, memberId },
          update: { $set: { sortOrder, updatedAt: now() } },
        },
      }));
      await collection.bulkWrite(operations);
      return { success: true, persisted: true, count: operations.length };
    },
  };
}

module.exports = { CREW_METHODS, createCrewHandler };
