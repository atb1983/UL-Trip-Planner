'use strict';

/**
 * PR-R2.4 — gear-logic persistence RPC handler.
 *
 * This boundary owns only Mongo-backed rule mutations and projections. The
 * transport owns allowlisting, Zod validation, authentication, and response
 * mapping. Google-Sheets-backed rule reads remain in the legacy service path.
 */

const GEAR_LOGIC_METHODS = new Set([
  'updateGearOverride',
  'resetGearOverride',
  'getUserLogicRules',
  'importCSVRules',
  'exportLogicRules',
  'getClothingLogicData',
  'getSleepLogicData',
  'importDefaultRules',
]);

const RULE_FIELDS = [
  'activity', 'temp', 'loadout',
  'active', 'static', 'shell', 'bottom', 'socks', 'shoes',
  'gloves', 'accessories', 'dog', 'pad', 'tent', 'bag', 'base',
];

const RESET_FIELDS = [
  'active', 'static', 'shell', 'bottom', 'socks', 'shoes',
  'gloves', 'accessories', 'pad', 'tent', 'bag', 'base',
];

function createGearLogicHandler({ getDb, getGearLogicService, now = () => new Date() }) {
  if (typeof getDb !== 'function') throw new Error('createGearLogicHandler requires getDb().');
  if (typeof getGearLogicService !== 'function') {
    throw new Error('createGearLogicHandler requires getGearLogicService().');
  }
  if (typeof now !== 'function') throw new Error('createGearLogicHandler requires now().');

  function projectRule(source = {}, section) {
    const projected = { userId: undefined };
    for (const field of RULE_FIELDS) {
      if (Object.prototype.hasOwnProperty.call(source, field)) projected[field] = source[field];
    }
    projected.section = section || source.section || 'clothing';
    projected.key = source.key || '';
    projected.createdAt = now();
    projected.updatedAt = now();
    delete projected.userId;
    return projected;
  }

  function resetValues() {
    return Object.fromEntries(RESET_FIELDS.map((field) => [field, '-']));
  }

  /**
   * PR-R1.2 — project a persisted rule document to its public shape:
   * rule fields, section, key, and a string id. `_id`/`userId`/
   * `createdAt`/`updatedAt` never leave the server.
   */
  function toRuleDto(rule) {
    const out = { id: rule && rule._id != null ? String(rule._id) : '' };
    for (const field of RULE_FIELDS) {
      if (rule && Object.prototype.hasOwnProperty.call(rule, field)) out[field] = rule[field];
    }
    out.section = (rule && rule.section) || '';
    out.key = (rule && rule.key) || '';
    return out;
  }

  function buildImportDocuments(section, rows) {
    return rows.map((row) => {
      const document = projectRule(row, row.section || section || 'clothing');
      // Round-trip metadata is never accepted from imported data.
      document.userId = undefined;
      delete document.userId;
      return document;
    });
  }

  function getService() {
    const service = getGearLogicService();
    if (!service) throw new Error('GearLogicService not available');
    return service;
  }

  function toDefaultRuleDocument(rule, section) {
    const document = { userId: undefined };
    for (const field of RULE_FIELDS) {
      if (Object.prototype.hasOwnProperty.call(rule || {}, field)) document[field] = rule[field];
    }
    document.userId = undefined;
    document.section = section;
    document.key = rule && rule.key ? rule.key : '';
    document.createdAt = now();
    document.updatedAt = now();
    delete document.userId;
    return document;
  }

  async function insertIgnoringDuplicateErrors(collection, documents) {
    try {
      await collection.insertMany(documents, { ordered: false });
    } catch (error) {
      const writeErrors = Array.isArray(error.writeErrors) ? error.writeErrors : [];
      const hasNonDuplicate = writeErrors.some((writeError) => writeError.code !== 11000);
      if (hasNonDuplicate || (!writeErrors.length && error.code !== 11000)) throw error;
    }
  }

  return {
    canHandle(method) {
      return GEAR_LOGIC_METHODS.has(method);
    },

    async execute(method, args, userId) {
      if (!GEAR_LOGIC_METHODS.has(method)) {
        throw new Error(`Unsupported gear-logic RPC method: ${method}`);
      }
      if (typeof userId !== 'string' || !userId) {
        throw new Error('A user ID is required for gear-logic operations.');
      }
      const db = getDb();
      if (!db) throw new Error('Database is temporarily unavailable.');
      const collection = db.collection('gear_logic_rules');

      if (method === 'getClothingLogicData') {
        return getService().getClothingLogicData(args[0] || {});
      }

      if (method === 'getSleepLogicData') {
        const [overridesArg, activity] = args;
        return getService().getSleepLogicData(overridesArg || {}, (activity || 'hiking').toString().toLowerCase().trim());
      }

      if (method === 'importDefaultRules') {
        const [section] = args;
        const service = getService();
        const rules = section === 'sleep'
          ? await service.getSleepLogicData({}, 'hiking')
          : await service.getClothingLogicData({});
        if (!Array.isArray(rules) || rules.length === 0) {
          return { success: true, persisted: true, count: 0, note: 'no default rules found in sheet' };
        }
        const documents = rules.map((rule) => ({
          userId,
          ...toDefaultRuleDocument(rule, section),
        }));
        await insertIgnoringDuplicateErrors(collection, documents);
        return { success: true, persisted: true, count: documents.length };
      }

      if (method === 'updateGearOverride') {
        const [section, key, updatedGear] = args;
        const setFields = { updatedAt: now() };
        for (const field of RULE_FIELDS) {
          if (Object.prototype.hasOwnProperty.call(updatedGear, field)) {
            setFields[field] = updatedGear[field];
          }
        }
        await collection.updateOne({ userId, section, key }, { $set: setFields });
        return { success: true, persisted: true };
      }

      if (method === 'resetGearOverride') {
        const [section, key] = args;
        await collection.updateOne(
          { userId, section, key },
          { $set: { ...resetValues(), updatedAt: now() } },
        );
        return { success: true, persisted: true };
      }

      if (method === 'getUserLogicRules') {
        const clothing = await collection.find({ userId, section: 'clothing' }).limit(2000).toArray();
        const sleep = await collection.find({ userId, section: 'sleep' }).limit(2000).toArray();
        return {
          clothing: (Array.isArray(clothing) ? clothing : []).map(toRuleDto),
          sleep: (Array.isArray(sleep) ? sleep : []).map(toRuleDto),
        };
      }

      if (method === 'importCSVRules') {
        const [section, rows] = args;
        if (!rows.length) return { success: true, count: 0, note: 'no rows to import' };
        const documents = buildImportDocuments(section, rows).map((document) => ({ userId, ...document }));
        await insertIgnoringDuplicateErrors(collection, documents);
        return { success: true, persisted: true, count: documents.length };
      }

      const [section] = args;
      const query = { userId };
      if (section) query.section = section;
      const rules = await collection.find(query).limit(2000).toArray();
      const columns = ['section', 'key', 'activity', 'temp', 'loadout',
        'active', 'static', 'shell', 'bottom', 'socks', 'shoes', 'gloves', 'accessories',
        'pad', 'tent', 'bag', 'base'];
      return [
        columns,
        ...rules.map((rule) => columns.map((column) => (
          rule[column] != null ? String(rule[column]) : ''
        ))),
      ];
    },
  };
}

module.exports = {
  GEAR_LOGIC_METHODS,
  RULE_FIELDS,
  RESET_FIELDS,
  createGearLogicHandler,
};
