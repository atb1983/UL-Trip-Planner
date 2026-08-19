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

  // ── Regression: tags must read back as SEPARATE tags — a one-sided comma
  // split used to surface a ';'-joined (or comma-joined) list as ONE opaque
  // element, which broke downstream dedupe and duplicated the list on the
  // next Auto-Fill/save (user request). The category label must also NOT be
  // auto-pushed into tags (it is its own first-class field).
  await repo.addGearItem({
    item: 'Tagged Shirt', category: 'Clothing 🧥',
    tags: ['clothing', 'insulation'], weight: 150,
  });
  rows = sheets.get('user-a:Master Gear').rows;
  const tagsIdx = rows[0].map((h) => String(h).toLowerCase()).indexOf('tags');
  const shirtRow = rows.find((r) => String(r[0]).toLowerCase() === 'tagged shirt');
  assert.equal(shirtRow[tagsIdx], 'clothing, insulation', 'addGearItem writes tags in the cell');
  const library2 = await repo.getGearLibraryFull();
  const shirt = library2.find((i) => i.item === 'Tagged Shirt');
  assert.deepEqual(shirt.tags, ['clothing', 'insulation'], 'joined tags cell reads back as separate tags (no opaque blob)');
  assert.equal(shirt.tags.includes('Clothing 🧥'), false, 'category label is not auto-pushed into tags');
  // A ';'-joined cell (the RPC mirror join(';') form) also splits.
  const headers = rows[0].slice();
  const semiRow = new Array(headers.length).fill('');
  semiRow[rows[0].indexOf('item')] = 'Semi Shirt';
  semiRow[rows[0].indexOf('category')] = 'Clothing 🧥';
  semiRow[tagsIdx] = 'shelter;three-season';
  rows.push(semiRow);
  const library3 = await repo.getGearLibraryFull();
  const semiShirt = library3.find((i) => i.item === 'Semi Shirt');
  assert.deepEqual(semiShirt.tags, ['shelter', 'three-season'], ';-joined tags cell splits on both separators');

  // editGearItem updates the subcategory cell (string form, like the dialog
  // save path sends).
  await repo.editGearItem('New Quilt', {
    item: 'New Quilt', category: 'Sleep 🛌',
    subcategory: 'Sleep 🛌>Pad',
  });
  rows = sheets.get('user-a:Master Gear').rows;
  const editedRow = rows.find((r) => String(r[0]).toLowerCase() === 'new quilt');
  assert.equal(editedRow[subIdx], 'Sleep 🛌>Pad', 'editGearItem updates the subcategory cell');

  // ── Secondary ("also fits") category round-trip (user request): the
  // optional secondaryCategory/secondarySubcategory fields create their own
  // columns on pre-existing sheets, write the single tokens, and read back
  // through getGearLibraryFull — the same path a CSV export → import uses.
  await repo.addGearItem({
    item: 'Hiking Pants', category: 'Clothing 🧥',
    subcategory: ['Clothing 🧥>Bottoms'], weight: 350,
    secondaryCategory: 'Sleep 🛌', secondarySubcategory: 'Sleep 🛌>Bottoms',
  });
  rows = sheets.get('user-a:Master Gear').rows;
  const secCatIdx = rows[0].map((h) => String(h).toLowerCase()).indexOf('secondarycategory');
  const secSubIdx = rows[0].map((h) => String(h).toLowerCase()).indexOf('secondarysubcategory');
  assert.notEqual(secCatIdx, -1, 'addGearItem creates the secondaryCategory column on a pre-existing sheet');
  assert.notEqual(secSubIdx, -1, 'addGearItem creates the secondarySubcategory column on a pre-existing sheet');
  const pantsRow = rows.find((r) => String(r[0]).toLowerCase() === 'hiking pants');
  assert.equal(pantsRow[secCatIdx], 'Sleep 🛌', 'addGearItem writes the secondaryCategory cell');
  assert.equal(pantsRow[secSubIdx], 'Sleep 🛌>Bottoms', 'addGearItem writes the secondarySubcategory cell');
  const library4 = await repo.getGearLibraryFull();
  const pants = library4.find((i) => i.item === 'Hiking Pants');
  assert.equal(pants.secondaryCategory, 'Sleep 🛌', 'getGearLibraryFull returns the secondaryCategory');
  assert.equal(pants.secondarySubcategory, 'Sleep 🛌>Bottoms', 'getGearLibraryFull returns the secondarySubcategory');
  const legacyPad = library4.find((i) => i.item === 'Legacy Pad');
  assert.equal(legacyPad.secondaryCategory, '', 'items without a secondary read as empty');

  // editGearItem clears/updates the secondary cells too.
  await repo.editGearItem('Hiking Pants', {
    item: 'Hiking Pants', category: 'Clothing 🧥',
    subcategory: 'Clothing 🧥>Bottoms',
    secondaryCategory: 'Sleep 🛌', secondarySubcategory: 'Sleep 🛌>Bottoms',
  });
  rows = sheets.get('user-a:Master Gear').rows;
  const editedPants = rows.find((r) => String(r[0]).toLowerCase() === 'hiking pants');
  assert.equal(editedPants[secCatIdx], 'Sleep 🛌', 'editGearItem updates the secondaryCategory cell');
  assert.equal(editedPants[secSubIdx], 'Sleep 🛌>Bottoms', 'editGearItem updates the secondarySubcategory cell');
  await repo.editGearItem('Hiking Pants', {
    item: 'Hiking Pants', category: 'Clothing 🧥',
    subcategory: 'Clothing 🧥>Bottoms',
  });
  rows = sheets.get('user-a:Master Gear').rows;
  const clearedPants = rows.find((r) => String(r[0]).toLowerCase() === 'hiking pants');
  assert.equal(clearedPants[secCatIdx], '', 'editGearItem clears the secondaryCategory cell');

  // Test-runner pass line, matching every other harness in the repo (the
  // .mjs console.log ban targets production modules, not test entrypoints).
  // eslint-disable-next-line no-restricted-syntax -- test harness pass line
  console.log('GearRepository.tests.mjs: all assertions passed');
}

run().catch((error) => {
  console.error('GearRepository.tests.mjs FAILED:', error);
  process.exitCode = 1;
});
