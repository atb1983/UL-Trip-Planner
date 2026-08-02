'use strict';

/**
 * PR-R2.4 — logic-rule RPC domain handler.
 *
 * This module intentionally knows nothing about Express. The RPC transport
 * validates the wire arguments and maps thrown errors to its response shape;
 * this boundary owns the user-scoped Mongo operations and result contracts.
 */

const LOGIC_RULE_METHODS = new Set([
  'duplicateLogicRule',
  'addLogicRule',
  'deleteLogicRule',
  'copyLogicRule',
]);

function defaultBuildRuleKey(activity, temp, loadout) {
  return `${activity || 'All'}_${temp || 'any'}_${loadout || 'comfort'}`
    .toLowerCase()
    .replace(/[^a-z0-9_]/g, '_');
}

function createLogicRulesHandler({ getDb, buildRuleKey = defaultBuildRuleKey, now = () => new Date() }) {
  if (typeof getDb !== 'function') throw new Error('createLogicRulesHandler requires getDb().');
  if (typeof buildRuleKey !== 'function') throw new Error('createLogicRulesHandler requires buildRuleKey().');
  if (typeof now !== 'function') throw new Error('createLogicRulesHandler requires now().');

  return {
    canHandle(method) {
      return LOGIC_RULE_METHODS.has(method);
    },

    async execute(method, args, userId) {
      if (!LOGIC_RULE_METHODS.has(method)) {
        throw new Error(`Unsupported logic-rule RPC method: ${method}`);
      }
      if (typeof userId !== 'string' || !userId) {
        throw new Error('A user ID is required for logic-rule operations.');
      }

      const db = getDb();
      if (!db) throw new Error('Database is temporarily unavailable.');
      const collection = db.collection('gear_logic_rules');

      if (method === 'duplicateLogicRule') {
        const [section, key] = args;
        const original = await collection.findOne({ userId, section, key });
        if (original) {
          const { _id, ...rest } = original;
          const createdAt = now();
          const newKey = `${key}_${createdAt.getTime()}`;
          await collection.insertOne({ ...rest, key: newKey, createdAt });
        }
        return true;
      }

      if (method === 'addLogicRule') {
        const [section, payload] = args;
        const key = buildRuleKey(payload.activity || 'All', payload.temp || 'any', payload.loadout || 'comfort');
        const createdAt = now();
        try {
          // Identity fields are assigned after payload spread so callers
          // cannot override the authenticated user or selected section.
          await collection.insertOne({
            ...payload,
            userId,
            section,
            key,
            createdAt,
            updatedAt: createdAt,
          });
          return { success: true, persisted: true, key };
        } catch (error) {
          if (error && error.code === 11000) {
            return { success: true, persisted: true, note: 'already exists' };
          }
          throw error;
        }
      }

      if (method === 'deleteLogicRule') {
        const [section, key] = args;
        await collection.deleteOne({ userId, section, key });
        return { success: true, persisted: true };
      }

      const [section, key] = args;
      const original = await collection.findOne({ userId, section, key });
      if (!original) {
        return { success: true, persisted: false, note: 'original rule not found — nothing to copy' };
      }
      const { _id, ...rest } = original;
      const createdAt = now();
      const newKey = `${key}_${createdAt.getTime()}`;
      await collection.insertOne({ ...rest, key: newKey, createdAt });
      return { success: true, persisted: true, newKey };
    },
  };
}

module.exports = {
  LOGIC_RULE_METHODS,
  createLogicRulesHandler,
  defaultBuildRuleKey,
};
