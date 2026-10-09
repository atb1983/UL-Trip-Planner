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

  /**
   * PR-R1.2 — explicit crew-member DTO for the `getCrewMembers` result
   * surface. Allowlist projection: client-facing member fields only;
   * `_id`/`userId`/`createdAt`/`updatedAt` never leave the server.
   */
  function toCrewMemberDto(doc) {
    if (!doc || typeof doc !== 'object') return null;
    const id = doc._id != null ? String(doc._id) : '';
    return {
      id,
      memberId: doc.memberId != null ? String(doc.memberId) : '',
      name: doc.name || '',
      type: doc.type || 'explorer',
      role: doc.role || '',
      emoji: doc.emoji || '',
      icon: doc.icon || '',
      species: doc.species || '',
      // imgUrl is the client-facing avatar field (CrewPanel saves/reads it);
      // imageUrl is the gear-items naming used by legacy consumers. Both are
      // populated from whichever field is stored so an avatar survives reload.
      imageUrl: doc.imageUrl || doc.imgUrl || '',
      imgUrl: doc.imgUrl || doc.imageUrl || '',
      weight: doc.weight != null ? doc.weight : '',
      isActive: doc.isActive != null ? Boolean(doc.isActive) : true,
      isLead: doc.isLead != null ? Boolean(doc.isLead) : false,
      sortOrder: doc.sortOrder != null ? doc.sortOrder : 0,
      notes: doc.notes || '',
      petSize: doc.petSize || '',
      // OPTIONAL personal stats for the hydration planner's refined resting
      // rate. They must be listed HERE as well as in the save schema: this is
      // an allowlist projection, so a field that is not named only ever
      // round-trips for users with no session — the local cache keeps it and
      // the server's answer silently drops it on the next load.
      height: doc.height != null ? doc.height : '',
      age: doc.age != null ? doc.age : '',
      sex: doc.sex || '',
      lifeStage: doc.lifeStage || '',
    };
  }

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
        const docs = await collection.find({ userId }).sort({ sortOrder: 1 }).limit(500).toArray();
        return (Array.isArray(docs) ? docs : []).map(toCrewMemberDto).filter(Boolean);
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
