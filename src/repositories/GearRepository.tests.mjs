/**
 * GearRepository.tests.mjs — subcategory round-trip through the sheets-based
 * Master Gear library (the path the Gear Closet + gear dialog actually read).
 *
 * The RPC mirror path is covered by server/rpc/gear-items.tests.js; this
 * locks the repository side: addGearItem/editGearItem create the column via
 * findIdxOrCreate, write the ';'-joined token cell, and getGearLibraryFull
 * surfaces the string for the dialog to parse back.
 *
 * Run: node src/repositories/GearRepository.tests.mjs
 */
'use strict';

import assert from 'node:assert/strict';
import GearRepository from './GearRepository.mjs';

const keyFor = (userId, name) => `${userId}:${name}`;

async function run() {
  const sheets = new Map();
  const db = {
    collection(name) {
      assert.equal(name, 'sheets', 'GearRepository reads/writes the sheets collection');
      return {
        async findOne(filter) {
          return sheets.get(keyFor(filter.userId, filter.category)) || null;
        },
        async updateOne(filter, update) {
          const key = keyFor(filter.userId, filter.category);
          const current = sheets.get(key) || {};
          sheets.set(key, { ...current, ...(update.$set || {}) });
          return { modifiedCount: 1 };
        },
      };
    },
  };
  const repo = new GearRepository(db, 'user-a');

  // Pre-existing sheet WITHOUT a subcategory column (created before the field
  // was introduced — the findIdxOrCreate path must append it, not drop data).
  sheets.set('user-a:Master Gear', {
    category: 'Master Gear', userId: 'user-a',
    rows: [['item', 'category', 'weight'], ['Legacy Pad', 'Sleep 🛌', '300']],
  });

  // addGearItem: column created, row carries the ';'-joined token.
  await repo.addGearItem({
    item: 'New Quilt', category: 'Sleep 🛌',
    subcategory: ['Sleep 🛌>Quilt'], weight: 500,
  });
  let rows = sheets.get('user-a:Master Gear').rows;
  const subIdx = rows[0].map((h) => String(h).toLowerCase()).indexOf('subcategory');
  assert.notEqual(subIdx, -1, 'addGearItem creates the subcategory column on a pre-existing sheet');
  const quiltRow = rows.find((r) => String(r[0]).toLowerCase() === 'new quilt');
  assert.equal(quiltRow[subIdx], 'Sleep 🛌>Quilt', 'addGearItem writes the subcategory cell');

  // getGearLibraryFull (what the closet/dialog read) surfaces the cell.
  const library = await repo.getGearLibraryFull();
  const quilt = library.find((i) => i.item === 'New Quilt');
  assert.equal(quilt.subcategory, 'Sleep 🛌>Quilt', 'getGearLibraryFull returns the subcategory cell');
  assert.equal(quilt.category, 'Sleep 🛌', 'existing category read is unchanged');
  const legacy = library.find((i) => i.item === 'Legacy Pad');
  assert.equal(legacy.subcategory, '', 'items without a subcategory read as empty');

  // editGearItem updates the subcategory cell (string form, like the dialog
  // save path sends).
  await repo.editGearItem('New Quilt', {
    item: 'New Quilt', category: 'Sleep 🛌',
    subcategory: 'Sleep 🛌>Pad',
  });
  rows = sheets.get('user-a:Master Gear').rows;
  const editedRow = rows.find((r) => String(r[0]).toLowerCase() === 'new quilt');
  assert.equal(editedRow[subIdx], 'Sleep 🛌>Pad', 'editGearItem updates the subcategory cell');

  // Test-runner pass line, matching every other harness in the repo (the
  // .mjs console.log ban targets production modules, not test entrypoints).
  // eslint-disable-next-line no-restricted-syntax -- test harness pass line
  console.log('GearRepository.tests.mjs: all assertions passed');
}

run().catch((error) => {
  console.error('GearRepository.tests.mjs FAILED:', error);
  process.exitCode = 1;
});
