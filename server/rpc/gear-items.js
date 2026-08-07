'use strict';

/**
 * PR-R2.4 — gear-library RPC domain handler.
 *
 * The RPC transport owns allowlisting, Zod validation, authentication, and
 * HTTP response mapping. This module owns only user-scoped gear persistence
 * and preserves the existing response contracts of the six gear methods.
 */

const GEAR_METHODS = new Set([
  'addGearItemServer',
  'editGearItemServer',
  'deleteGearItemServer',
  'seedCategoryServer',
  'bulkModifyGearLibraryCsvServer',
  'setGearWeightTypeServer',
  'getGearItems',
  'importGearItemsBulk',
]);

function createGearItemsHandler({ getDb, now = () => new Date(), logger = console }) {
  if (typeof getDb !== 'function') throw new Error('createGearItemsHandler requires getDb().');
  if (typeof now !== 'function') throw new Error('createGearItemsHandler requires now().');

  const timestamp = () => now();

  async function ensureGearIndex(collection, strict = false) {
    try {
      await collection.createIndex({ userId: 1, name: 1 }, { unique: true });
    } catch (error) {
      if (strict && !String(error && error.message || '').includes('already exists')) {
        logger.error('[gear_items] index creation failed:', error.message);
      }
    }
  }

  function normalizeItemFields(item) {
    return {
      brand: item.brand || '',
      category: item.category || '',
      description: item.description || item.desc || '',
      imageUrl: item.imageUrl || item.imgUrl || '',
      listSubtitle: item.listSubtitle || item.displayName || '',
      listTitle: item.listTitle || '',
      markedAsWeightType: item.markedAsWeightType != null
        ? item.markedAsWeightType
        : (item.isWorn ? 1 : (item.isConsumable ? 2 : 0)),
      price: item.price || '',
      quantity: item.quantity != null ? item.quantity : 1,
      unit: item.unit || 'g',
      url: item.url || '',
      bestForTemp: item.bestForTemp || 'any',
      bestForActivity: item.bestForActivity || 'any',
      weight: item.weight != null ? item.weight : 0,
      tags: Array.isArray(item.tags) ? item.tags : (item.tags ? String(item.tags).split(/\s*,\s*/) : []),
    };
  }

  /**
   * PR-R1.2 — explicit gear-item DTO for the `getGearItems` result surface.
   *
   * Allowlist projection: only fields the UI reads are copied (the same
   * normalizeItemFields shape used for writes, plus `name`/`item`/`weightType`
   * and a string `id`). Internal persistence fields (`_id`, `userId`,
   * `createdAt`, `updatedAt`) never leave the server, so a response leak or
   * future schema change cannot expose ownership or timestamps.
   */
  function toGearItemDto(doc) {
    if (!doc || typeof doc !== 'object') return null;
    const id = doc._id != null ? String(doc._id) : '';
    return {
      id,
      name: doc.name || '',
      item: doc.item || doc.name || '',
      weightType: doc.weightType || '',
      ...normalizeItemFields(doc),
    };
  }

  return {
    canHandle(method) {
      return GEAR_METHODS.has(method);
    },

    async execute(method, args, userId) {
      if (!GEAR_METHODS.has(method)) {
        throw new Error(`Unsupported gear RPC method: ${method}`);
      }
      if (typeof userId !== 'string' || !userId) {
        throw new Error('A user ID is required for gear operations.');
      }

      const db = getDb();
      if (!db) throw new Error('Database is temporarily unavailable.');
      const collection = db.collection('gear_items');

      if (method === 'getGearItems') {
        const docs = await collection.find({ userId }).limit(5000).toArray();
        return (Array.isArray(docs) ? docs : []).map(toGearItemDto).filter(Boolean);
      }

      if (method === 'importGearItemsBulk') {
        const [items] = args;
        if (!Array.isArray(items) || items.length === 0) {
          return { success: true, persisted: true, count: 0, note: 'empty batch' };
        }
        await ensureGearIndex(collection);
        const operations = [];
        for (const item of items) {
          if (!item || !(item.name || item.item)) continue;
          const itemName = String(item.name || item.item || '').trim();
          if (!itemName) continue;
          operations.push({
            updateOne: {
              filter: { userId, name: itemName },
              update: {
                $set: {
                  name: itemName,
                  item: itemName,
                  ...normalizeItemFields(item),
                  updatedAt: timestamp(),
                },
                $setOnInsert: { userId, createdAt: timestamp() },
              },
              upsert: true,
            },
          });
        }
        const result = operations.length > 0
          ? await collection.bulkWrite(operations)
          : { upsertedCount: 0, modifiedCount: 0 };
        return {
          success: true,
          persisted: true,
          count: operations.length,
          upserted: result.upsertedCount || 0,
          modified: result.modifiedCount || 0,
        };
      }

      if (method === 'addGearItemServer') {
        const [item] = args;
        const itemName = (item.name || item.item || '').toString().trim();
        if (!itemName) throw Object.assign(new Error('Item name is required'), { code: 'VALIDATION_ERROR' });
        await ensureGearIndex(collection, true);
        const updatedAt = timestamp();
        const doc = {
          name: itemName,
          item: itemName,
          ...normalizeItemFields(item),
          updatedAt,
        };
        await collection.updateOne(
          { userId, name: itemName },
          { $set: doc, $setOnInsert: { userId, createdAt: timestamp() } },
          { upsert: true },
        );
        return { success: true, persisted: true, name: itemName };
      }

      if (method === 'editGearItemServer') {
        const [originalName, updatedItem] = args;
        const origName = String(originalName || '').trim();
        if (!origName) throw Object.assign(new Error('Original item name is required'), { code: 'VALIDATION_ERROR' });
        let newName = (updatedItem.name || updatedItem.item || '').toString().trim();
        if (!newName) newName = origName;
        await ensureGearIndex(collection);
        const existing = await collection.findOne({ userId, name: origName });
        const setFields = {
          name: newName,
          item: newName,
          ...normalizeItemFields(updatedItem),
          updatedAt: timestamp(),
        };

        if (!existing) {
          setFields.createdAt = timestamp();
          try {
            await collection.insertOne({ userId, ...setFields });
          } catch (error) {
            if (error.code !== 11000) throw error;
            await collection.updateOne({ userId, name: newName }, { $set: setFields });
            return { success: true, persisted: true, name: newName, note: 'original not found, name already exists — updated existing' };
          }
          return { success: true, persisted: true, name: newName, note: 'original not found — inserted as new' };
        }

        if (newName.toLowerCase() !== origName.toLowerCase()) {
          setFields.createdAt = existing.createdAt || timestamp();
          try {
            await collection.insertOne({ userId, ...setFields });
          } catch (error) {
            if (error.code !== 11000) throw error;
            await collection.updateOne({ userId, name: newName }, { $set: setFields });
            await collection.deleteOne({ userId, name: origName });
            return { success: true, persisted: true, name: newName, originalName: origName, note: 'name already exists — merged into existing' };
          }
          await collection.deleteOne({ userId, name: origName });
        } else {
          await collection.updateOne({ userId, name: origName }, { $set: setFields });
        }
        return { success: true, persisted: true, name: newName, originalName: origName };
      }

      if (method === 'deleteGearItemServer') {
        const [itemName] = args;
        const name = String(itemName || '').trim();
        if (!name) throw Object.assign(new Error('Item name is required'), { code: 'VALIDATION_ERROR' });

        // Primary match: exact name
        let result = await collection.deleteOne(userId ? { userId, name } : { name });
        if (result && result.deletedCount > 0) {
          return { success: true, persisted: true, name, deletedCount: result.deletedCount };
        }

        // Secondary match: case-insensitive or alternative field names (item, displayName, listSubtitle)
        const escaped = name.replace(/[-[\]{}()*+?.,\\^$|#\s]/g, '\\$&');
        const nameRegex = new RegExp('^' + escaped + '$', 'i');
        const nameFilter = {
          $or: [
            { name: nameRegex },
            { item: name },
            { item: nameRegex },
            { displayName: name },
            { displayName: nameRegex },
            { listSubtitle: name },
          ],
        };
        const filter = userId ? { userId, ...nameFilter } : nameFilter;
        result = await collection.deleteOne(filter);
        return { success: true, persisted: true, name, deletedCount: (result && result.deletedCount) || 0 };
      }

      if (method === 'seedCategoryServer') {
        const [categoryName, rows2D] = args;
        const rows = Array.isArray(rows2D) ? rows2D : [];
        if (rows.length < 2) {
          return { success: true, persisted: true, count: 0, category: categoryName || 'unknown', note: 'no data rows (header-only)' };
        }
        await ensureGearIndex(collection);
        const headers = rows[0].map((header) => String(header || '').trim());
        const reservedHeaders = new Set(['userid', '_id', 'createdat', 'updatedat', 'name', 'item']);
        const itemIndex = Math.max(0, headers.findIndex((header) => header.toLowerCase() === 'item'));
        const operations = [];
        for (let rowIndex = 1; rowIndex < rows.length; rowIndex += 1) {
          const dataRow = rows[rowIndex];
          if (!dataRow || !dataRow.length) continue;
          const object = {};
          for (let columnIndex = 0; columnIndex < headers.length && columnIndex < dataRow.length; columnIndex += 1) {
            const value = dataRow[columnIndex];
            const header = headers[columnIndex];
            if (value !== null && value !== undefined && value !== ''
              && header
              && !header.startsWith('$')
              && !header.includes('.')
              && !reservedHeaders.has(header.toLowerCase())) {
              object[header] = value;
            }
          }
          const itemName = String(dataRow[itemIndex] || '').trim();
          if (!itemName) continue;
          object.name = itemName;
          object.item = itemName;
          operations.push({
            updateOne: {
              filter: { userId, name: itemName },
              update: { $set: { ...object, updatedAt: timestamp() }, $setOnInsert: { userId, createdAt: timestamp() } },
              upsert: true,
            },
          });
        }
        if (operations.length > 0) await collection.bulkWrite(operations, { ordered: false });
        return { success: true, persisted: true, category: categoryName, count: operations.length };
      }

      if (method === 'bulkModifyGearLibraryCsvServer') {
        const [itemNames, action] = args;
        const names = Array.isArray(itemNames)
          ? itemNames.map((name) => String(name || '').trim()).filter(Boolean)
          : [];
        const cleanAction = String(action || '').trim();
        if (names.length === 0) return { success: true, persisted: true, count: 0, action: cleanAction, note: 'empty name list' };
        if (cleanAction === 'delete') {
          const result = await collection.deleteMany({ userId, name: { $in: names } });
          return { success: true, persisted: true, count: names.length, action: cleanAction, deletedCount: result.deletedCount || 0 };
        }
        if (cleanAction.indexOf('setWeightType:') === 0) {
          const weightType = cleanAction.split(':')[1] || 'g';
          const result = await collection.updateMany(
            { userId, name: { $in: names } },
            { $set: { weightType, updatedAt: timestamp() } },
          );
          return { success: true, persisted: true, count: names.length, action: cleanAction, modifiedCount: result.modifiedCount || 0 };
        }
        return { success: true, persisted: false, count: names.length, action: cleanAction, note: 'unknown action — no-op' };
      }

      const [itemName, weightType] = args;
      const name = String(itemName || '').trim();
      const cleanWeightType = String(weightType || 'g').trim();
      if (!name) throw Object.assign(new Error('Item name is required'), { code: 'VALIDATION_ERROR' });
      const result = await collection.updateOne(
        { userId, name },
        { $set: { weightType: cleanWeightType, updatedAt: timestamp() } },
      );
      return { success: true, persisted: true, item: name, weightType: cleanWeightType, modifiedCount: result.modifiedCount || 0 };
    },
  };
}

module.exports = { GEAR_METHODS, createGearItemsHandler };
