/**
 * GearPackZones.plumbing.tests.js — the `packZone` FIELD, end to end.
 *
 * `GearPackZones.tests.js` pins the vocabulary and the pure function. This pins
 * the part that can actually go wrong in production: the field's trip through
 * the sheets library and back, and the one place its semantics are deliberately
 * INVERTED relative to the other pack fields.
 *
 * The asymmetry, stated once because it is the trap:
 *
 *   capacityL / comfortWeightG are copied on save ONLY when the dialog actually
 *   sent them, so an unrelated edit cannot blank a backpack's spec by omission.
 *
 *   packZone is copied whenever the KEY is present at all, because an empty
 *   string is a deliberate "derive it instead" — a CLEARING. If it followed the
 *   omission rule, a user could set a zone, change the item's weight, and
 *   silently get their override back with no way to remove it.
 *
 * Run: node src/views/widgets/GearPackZones.plumbing.tests.js
 */
'use strict';

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import GearRepository from '../../repositories/GearRepository.mjs';
import { isPackZone } from './GearPackZones.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));

// The sheet key and row shape the repository actually uses ('Master Gear'
// with a header row), copied from GearRepository.tests.mjs rather than invented
// here — a fixture that invents its own shape tests the fixture.
const SHEET = 'user-a:Master Gear';

/**
 * The closet's merge half is pinned against the REAL SOURCE, not a copy.
 *
 * The first version of this test transcribed the merge into a local helper and
 * asserted on that — a green test on a copy of the code, which proves the copy
 * is self-consistent and says nothing about the panel. AGENTS.md §4.3 records the
 * same shape for the distribution card: a mock that cannot represent the defect
 * passes while the bug ships. So this reads the file and asserts the DECISION,
 * with the reason it has to be this way.
 */
function closetMergeSource() {
  return readFileSync(resolve(HERE, '../../panels/GearClosetPanel.mjs'), 'utf8');
}

async function run() {
  const sheets = new Map();
  const db = {
    collection(name) {
      assert.equal(name, 'sheets', 'GearRepository reads/writes the sheets collection');
      return {
        async findOne(filter) {
          return sheets.get(SHEET) || null;
        },
        async updateOne(filter, update) {
          const current = sheets.get(SHEET) || {};
          sheets.set(SHEET, { ...current, ...(update.$set || {}) });
          return { modifiedCount: 1 };
        },
      };
    },
  };
  const repo = new GearRepository(db, 'user-a');

  // ── 1. a sheet created BEFORE the field existed gets the column appended ──
  sheets.set(SHEET, {
    category: 'Master Gear', userId: 'user-a',
    rows: [['item', 'category', 'weight'], ['Down Parka', 'Clothing 🧥', '']]
  });
  await repo.addGearItem({ item: 'Parka Copy', category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Insulation', weight: 450 });
  let lib = await repo.getGearLibraryFull();
  assert.ok(lib.some(r => r.item === 'Down Parka'), 'the pre-existing row survived the column append');
  assert.equal(lib.find(r => r.item === 'Down Parka').packZone, undefined,
    'a row that never declared a zone reads undefined — NOT empty string');
  console.log('  ✓ a sheet without the column gets it appended, and old rows read undefined');

  // ── 2. a declared zone round-trips, normalised ──
  await repo.editGearItem('Down Parka', { item: 'Down Parka', category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Insulation', weight: 450, packZone: 'LID' });
  lib = await repo.getGearLibraryFull();
  assert.equal(lib.find(r => r.item === 'Down Parka').packZone, 'lid',
    'a declared zone round-trips, lower-cased — the cell is user-typed free text');
  assert.ok(isPackZone(lib.find(r => r.item === 'Down Parka').packZone), 'and it is a zone the vocabulary declares');
  console.log('  ✓ a declared zone round-trips through add/edit/read, lower-cased');

  // ── 3. a new item can be created WITH a zone ──
  await repo.addGearItem({ item: 'Trekking Poles', category: 'Essentials', packZone: 'outside' });
  lib = await repo.getGearLibraryFull();
  assert.equal(lib.find(r => r.item === 'Trekking Poles').packZone, 'outside');
  console.log('  ✓ addGearItem writes the zone');

  // ── 4. clearing is possible, and clearing is what an empty string means ──
  await repo.editGearItem('Down Parka', { item: 'Down Parka', category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Insulation', weight: 450, packZone: '' });
  lib = await repo.getGearLibraryFull();
  assert.equal(lib.find(r => r.item === 'Down Parka').packZone, undefined,
    'an empty zone reads back undefined, i.e. "derive it", not a zone named ""');
  console.log('  ✓ an empty zone clears to undefined rather than persisting an empty cell value');

  // ── 5. the merge asymmetry, pinned on the REAL panel source ──
  const src = closetMergeSource();
  assert.match(src, /typeof updatedItem\.packZone !== 'undefined'/,
    'the packZone merge keys on the KEY being present — that is what makes an empty value a clearing');
  assert.match(src, /merged\.packZone = String\(updatedItem\.packZone \|\| ''\)[\s\S]{0,80}\|\| undefined/,
    'and an empty value becomes undefined, i.e. "derive it", rather than an empty string');
  // The contrast, asserted on the same file so the two rules cannot drift apart:
  // capacity is copied only when sent, so an omission cannot blank a spec.
  assert.match(src, /if \(updatedItem\.capacityL != null && updatedItem\.capacityL !== ''/,
    'capacityL still follows the OMISSION rule — the two fields are deliberately asymmetric');
  assert.doesNotMatch(src, /if \(updatedItem\.packZone != null/,
    'packZone must NOT follow the omission rule, or an override could never be cleared');
  console.log('  \u2713 the merge asymmetry is pinned on the real panel source, not on a copy of it');

  // ── 6. a stored zone the vocabulary later drops is refused, not obeyed ──
  // The row survives; only the PLACEMENT falls back. A retired zone must not
  // blank a row out of every zone in the map.
  assert.equal(isPackZone('retired-zone'), false);
  assert.equal(isPackZone(undefined), false);
  assert.equal(isPackZone(42), false);
  console.log('  ✓ an undeclared stored value is refused by isPackZone, so the row falls back to derivation');

  console.log('GearPackZones.plumbing.tests.mjs: all assertions passed');
}

run().catch(err => { console.error(err); process.exit(1); });