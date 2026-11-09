/**
 * gear-items.delete-race.tests.js — a bulk delete that reported success for
 * every item and kept most of them (Gear Closet select-all, user report:
 * "it deletes a few … if I restart … I see a few remaining items").
 *
 * WHY THIS FILE EXISTS, AND WHY IT LOOKS LIKE THIS. The Gear Closet reads the
 * ONE Master Gear document in `sheets`, whose `rows` array holds every item,
 * and the old removal was a read-modify-write:
 *
 *     const doc = await sheets.findOne(...);   // snapshot A
 *     await sheets.updateOne(..., { rows: filteredFromA });
 *
 * Two concurrent deletes therefore both read the same snapshot, and the later
 * write resurrects the earlier one's rows — while BOTH report
 * `persisted: true`. Measured against the real handler with this fake: 67
 * parallel `deleteGearItemServer` calls left 66 of 67 rows in place.
 *
 * So the fake is the point of the test, and it models the two Mongo semantics
 * the bug depends on:
 *   1. `findOne` hands back a DESERIALIZED COPY (a per-read snapshot);
 *   2. `updateOne` honours the compare-and-swap guard, so a write that lost
 *      the race matches nothing and removes nothing.
 *
 * The honest remove path is `{ removed, missing }` and is serialized by the
 * module's per-user sheet lock, with a CAS retry for a foreign writer. These
 * assertions FAIL against the previous implementation — that is what makes
 * them a regression test rather than a description.
 */
'use strict';

const assert = require('node:assert/strict');
const { createGearItemsHandler } = require('./gear-items');

const NAMES = Array.from({ length: 67 }, (_, i) => `Item ${String(i + 1).padStart(2, '0')}`);
const tick = () => new Promise((resolve) => { setTimeout(resolve, 0); });
const clone = (value) => (value == null ? value : JSON.parse(JSON.stringify(value)));
const key = (name) => String(name == null ? '' : name).toLowerCase().trim();

/** True when a stored value satisfies a Mongo-style guard (exact or $exists). */
function guardMatches(stored, expected) {
  if (expected && typeof expected === 'object' && '$exists' in expected) {
    return expected.$exists ? stored !== undefined && stored !== null : stored === undefined || stored === null;
  }
  return stored === expected;
}

/**
 * A store with one `sheets` Master Gear doc and a per-document `gear_items`
 * map. `foreignWrite` { rowsRevBump } makes a foreign writer land once between
 * a delete's read and its guarded write, which is the other instance/browser
 * the CAS exists for.
 */
function createStore({ sheetNames = NAMES, gearItemNames = sheetNames, seedGearItems = true, foreignWrite = false } = {}) {
  const state = {
    sheets: {
      category: 'Master Gear',
      userId: 'user-a',
      rows: [['item', 'brand'], ...sheetNames.map((name) => [name, 'X'])],
      updatedAt: 'rev-0',
      rowsRev: 0,
    },
    gearItems: new Map(seedGearItems ? gearItemNames.map((name) => [name, { userId: 'user-a', name }]) : []),
    conflicts: 0,
    foreignWrites: 0,
    foreignWritePending: foreignWrite ? 1 : 0,
  };

  const gearItems = {
    async createIndex() { await tick(); return 'ok'; },
    async deleteOne(filter) {
      await tick();
      const had = state.gearItems.delete(filter.name);
      return { deletedCount: had ? 1 : 0 };
    },
    async deleteMany(filter) {
      await tick();
      let deletedCount = 0;
      for (const name of filter.name.$in) {
        if (state.gearItems.delete(name)) deletedCount += 1;
      }
      return { deletedCount };
    },
    async findOne(filter) { await tick(); return clone(state.gearItems.get(filter.name)) || null; },
    async updateOne() { await tick(); return { matchedCount: 0, modifiedCount: 0 }; },
    async insertOne() { await tick(); return { insertedId: 'x' }; },
    async bulkWrite() { await tick(); return { upsertedCount: 0, modifiedCount: 0 }; },
    async updateMany() { await tick(); return { modifiedCount: 0 }; },
    find() { return { limit: () => ({ toArray: async () => [...state.gearItems.values()].map(clone) }) }; },
  };

  const sheets = {
    async findOne() {
      await tick();
      const snapshot = clone(state.sheets); // Mongo hands back a deserialized copy
      if (state.foreignWritePending > 0) {
        // A foreign writer (a second instance, an import, a weight-type flip)
        // mutates the document AFTER our read and BEFORE our guarded write.
        state.foreignWritePending -= 1;
        state.foreignWrites += 1;
        state.sheets.updatedAt = `foreign-${state.foreignWrites}`;
        state.sheets.rowsRev = (Number(state.sheets.rowsRev) || 0) + 1;
      }
      return snapshot;
    },
    async updateOne(filter, update) {
      await tick();
      const doc = state.sheets;
      if (filter.category !== doc.category || filter.userId !== doc.userId) {
        return { matchedCount: 0, modifiedCount: 0 };
      }
      if (!guardMatches(doc.updatedAt, filter.updatedAt) || !guardMatches(doc.rowsRev, filter.rowsRev)) {
        // Lost the race: the version we read is gone, so this write must not
        // be applied (it would resurrect the other writer's rows).
        state.conflicts += 1;
        return { matchedCount: 0, modifiedCount: 0 };
      }
      doc.rows = clone(update.$set.rows);
      doc.updatedAt = update.$set.updatedAt;
      doc.rowsRev = update.$set.rowsRev;
      return { matchedCount: 1, modifiedCount: 1 };
    },
  };

  const db = { collection: (name) => (name === 'sheets' ? sheets : gearItems) };
  const handler = createGearItemsHandler({
    getDb: () => db,
    now: () => new Date('2026-09-30T00:00:00Z'),
    logger: { info() {}, warn() {}, error() {} },
  });
  const dataRows = () => state.sheets.rows.length - 1;
  return { state, handler, dataRows };
}

async function run() {
  // ── 1. The reported shape: 67 parallel per-item deletes ────────────────
  // This is what the closet did for a select-all. Before the fix this left 66
  // of 67 rows in the sheet while every call reported `persisted: true`.
  {
    const { state, handler, dataRows } = createStore();
    const results = await Promise.all(
      NAMES.map((name) => handler.execute('deleteGearItemServer', [name], 'user-a')),
    );
    assert.equal(dataRows(), 0,
      'parallel per-item deletes must not leave rows behind — a lost read-modify-write resurrects them');
    assert.ok(results.every((r) => r.persisted === true), 'every name matched a row and was removed');
    assert.equal(state.gearItems.size, 0, 'the per-document gear_items deletes all applied');
    assert.equal(state.conflicts, 0,
      'the in-process sheet lock must serialize these — a conflict here means the lock is not doing its job');
  }

  // ── 2. The batch RPC removes the race by construction ─────────────────
  {
    const { handler, dataRows, state } = createStore({ seedGearItems: false });
    const res = await handler.execute('bulkModifyGearLibraryCsvServer', [NAMES, 'delete'], 'user-a');
    assert.equal(dataRows(), 0, 'one batch delete removes every row in one guarded write');
    assert.equal(res.deletedCount, NAMES.length, 'deletedCount reports the sheet removals');
    assert.deepEqual(res.missing, [], 'no name was missing from the closet store');
    assert.equal(res.persisted, true, 'persisted is computed, and these rows were really removed');
    assert.equal(state.sheets.rows.length, 1, 'the header row is preserved');
  }

  // ── 3. A batch and singles racing ─────────────────────────────────────
  {
    const firstHalf = NAMES.slice(0, 30);
    const secondHalf = NAMES.slice(30);
    const { handler, dataRows } = createStore();
    const [batch] = await Promise.all([
      handler.execute('bulkModifyGearLibraryCsvServer', [firstHalf, 'delete'], 'user-a'),
      ...secondHalf.map((name) => handler.execute('deleteGearItemServer', [name], 'user-a')),
    ]);
    assert.deepEqual(batch.missing, [], 'the batch names were all present');
    assert.equal(dataRows(), 0, 'a mixed batch + per-item burst still removes every row');
  }

  // ── 3b. A closet that lives ONLY in `gear_items` ───────────────────────
  //
  // `missing` used to be the SHEETS answer verbatim while `persisted` counted
  // both stores, so a closet with no Master Gear rows (or a sheet whose name
  // cell does not match) reported EVERY deleted name as missing — and the
  // client restores `missing`, so the bulk delete undid itself. A per-item
  // delete worked on the same closet because that handler reports `persisted`
  // from the store it actually deleted in: the reported asymmetry.
  {
    const { state, handler } = createStore({ sheetNames: [], gearItemNames: NAMES, seedGearItems: true });
    const res = await handler.execute('bulkModifyGearLibraryCsvServer', [NAMES, 'delete'], 'user-a');
    assert.equal(state.gearItems.size, 0, 'precondition: the closet store rows really were removed');
    assert.deepEqual(res.missing, [],
      'a name the closet store removed must not be reported missing: the client treats `missing` as '
      + '"still owed", restores those items and re-reads — so this is what made a bulk delete ' +
      'restore the whole closet while individual deletes stuck');
    assert.equal(res.persisted, true, 'and the delete must report success');
  }

  // ── 4. `missing` names are reported, and an all-missing delete is not a success ──
  {
    const { handler } = createStore({ sheetNames: ['Tent', 'Pad'], seedGearItems: false });
    const partial = await handler.execute(
      'bulkModifyGearLibraryCsvServer', [['Tent', 'Ghost Item'], 'delete'], 'user-a');
    assert.deepEqual(partial.missing, ['Ghost Item'],
      'a name that matched no row is reported by name — the client keeps that delete owed');
    assert.equal(partial.persisted, true, 'the rows that DID match were removed');

    const nothing = await handler.execute(
      'bulkModifyGearLibraryCsvServer', [['Ghost Item'], 'delete'], 'user-a');
    assert.deepEqual(nothing.missing, ['Ghost Item']);
    assert.equal(nothing.persisted, false,
      'a delete that removed nothing must not report success — this is the flag the client restores on');
  }

  // ── 5. The CAS retries when a foreign writer lands mid-flight ─────────
  {
    const { handler, dataRows, state } = createStore({ sheetNames: ['Tent'], foreignWrite: true });
    const res = await handler.execute('deleteGearItemServer', ['Tent'], 'user-a');
    assert.equal(state.foreignWrites, 1, 'precondition: the foreign writer landed');
    assert.ok(state.conflicts >= 1, 'the stale write was refused instead of overwriting the foreign write');
    assert.equal(dataRows(), 0, 'the retry removed the row from the current version');
    assert.equal(res.persisted, true);
    assert.equal(res.sheetRemoved, true);
    assert.ok(Number(state.sheets.rowsRev) >= 2, 'our write advanced the revision marker');
  }

  console.log('gear-items.delete-race.tests.js: all assertions passed');
}

if (require.main === module) {
  run().catch((error) => {
    console.error('gear-items.delete-race.tests.js FAILED:', error);
    process.exitCode = 1;
  });
}

module.exports = { run };
