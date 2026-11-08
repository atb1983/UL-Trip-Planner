/**
 * gear-exporter.csv.tests.js — the CSV export must not depend on a global that
 * is only installed by another surface.
 *
 * WHY (user report: "export gear closet still not working" / it reported nothing
 * to export while 41 items were on screen): `_buildCsv` delegated the entire
 * build to `window.globalExportGearLibraryToCsv`, which is installed by
 * `src/components/gearClosetData.mjs` — a file included ONLY inside the classic
 * `AllGearManager.html` include and absent from the built output. The Gear
 * Closet PANEL is an ESM module that reaches the exporter without that surface
 * ever loading, so the delegate was normally missing. The failure then toasted
 * "Gear export unavailable" and, immediately after, the misleading
 * "Nothing to export".
 *
 * The exporter already HOLDS the items (the panel hands them to `start`), so the
 * build needs no global. The column contract is the one
 * `gearClosetData.mjs` writes, kept byte-for-byte so a CSV from here and one from
 * the classic include stay interchangeable for a round-trip import — including
 * the backpack fields, which is the part a naive rewrite loses.
 */
'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const EXPORTER = path.join(ROOT, 'js', 'gear-exporter.mjs');
const CLASSIC = path.join(ROOT, 'src', 'components', 'gearClosetData.mjs');

/** The header list both implementations must agree on. */
function headersOf(src, re) {
  const m = re.exec(src);
  assert.ok(m, 'headers block not found in ' + path.basename(src));
  return m[1].split(',').map((s) => s.trim().replace(/^'|'$/g, '')).filter(Boolean);
}

test('the CSV column contract is IDENTICAL to the classic include', () => {
  const classic = headersOf(fs.readFileSync(CLASSIC, 'utf8'), /const headers = \[([^\]]+)\]/);
  const exporter = headersOf(fs.readFileSync(EXPORTER, 'utf8'), /var CSV_HEADERS = \[([\s\S]*?)\];/);
  assert.deepEqual(exporter, classic,
    'a CSV from the exporter and one from the classic include must be interchangeable ' +
    'for a round-trip import — including isBackpack / capacityL / comfortWeightG');
});

test('the CSV build does not require a global installed by another surface', () => {
  const src = fs.readFileSync(EXPORTER, 'utf8');
  const buildCsv = src.slice(src.indexOf('function _buildCsv('), src.indexOf('function _buildPdf('));
  assert.ok(buildCsv.length > 50, '_buildCsv was sliced out of the source');
  assert.ok(
    buildCsv.indexOf('globalExportGearLibraryToCsv') === -1,
    '_buildCsv must build from the items it already holds, not delegate to a global ' +
    'that only the classic AllGearManager include installs',
  );
});

test('the EMPTY case reports only its own message (it never also says "unavailable")', () => {
  // The old code toasted "Gear export unavailable" and then, from _runExport,
  // "Nothing to export" for the SAME failure — a missing delegate produced two
  // contradictory messages. The empty list is now its own branch that returns
  // immediately, so the two conditions can never both speak.
  const src = fs.readFileSync(EXPORTER, 'utf8');
  const buildCsv = src.slice(src.indexOf('function _buildCsv('), src.indexOf('function _buildPdf('));
  const emptyAt = buildCsv.indexOf("panel.gear.export.none");
  const unavailableAt = buildCsv.indexOf("panel.gear.export.unavailable");
  assert.ok(emptyAt !== -1 && unavailableAt !== -1, 'both failure branches are present');
  const between = buildCsv.slice(emptyAt, unavailableAt);
  assert.ok(
    /return false;/.test(between),
    'the empty-list branch returns before the download branch — so an empty closet ' +
    'never also reports the export as unavailable',
  );
});

test('the backpack fields survive into the CSV (a round-trip needs them)', () => {
  const src = fs.readFileSync(EXPORTER, 'utf8');
  for (const field of ['isBackpack', 'capacityL', 'comfortWeightG']) {
    assert.ok(
      src.indexOf("it." + field) !== -1,
      field + ' is written from the item, so an owned pack round-trips (docs/backpack-gear-feature.md §5.2)');
  }
});

/* ── ROUND TRIP ───────────────────────────────────────────────────────
   User report: "I exported a gear closet element and imported it again —
   the any temperature, any activity and the image url were missing."

   Cause: this contract spells three columns with SPACES ('Image URL',
   'Best For Temp', 'Best For Activity') while every reader — the seed
   mapper, importGearBatch, GearRepository and the ImportDialog remap —
   matched space-free keys ('imageurl', 'bestfortemp', 'bestforactivity').
   Exact matching dropped those three cells, so the ratings fell back to
   'any' and the item came back looking untouched. The readers now compare
   NORMALIZED keys (letters + digits only). */
const normKey = (h) => String(h == null ? '' : h).toLowerCase().replace(/[^a-z0-9]/g, '');

function sheetHeadersFromServer() {
  const src = fs.readFileSync(path.join(ROOT, 'server', 'rpc', 'gear-items-sheets.js'), 'utf8');
  const m = /const MASTER_GEAR_HEADERS = \[\[([\s\S]*?)\]\]/.exec(src);
  assert.ok(m, 'MASTER_GEAR_HEADERS not found in server/rpc/gear-items-sheets.js');
  // Drop the // comments inside the array literal before splitting on commas,
  // or a comment's words end up glued onto the next key.
  return m[1].replace(/\/\/[^\n]*/g, '').split(',')
    .map((s) => s.trim().replace(/^'|'$/g, '')).filter(Boolean);
}

test('every exported column normalizes onto a canonical sheet key', () => {
  const csv = headersOf(fs.readFileSync(EXPORTER, 'utf8'), /var CSV_HEADERS = \[([\s\S]*?)\];/);
  const canonical = sheetHeadersFromServer().map(normKey);
  for (const h of csv) {
    assert.ok(canonical.includes(normKey(h)),
      'CSV column "' + h + '" normalizes to "' + normKey(h) + '" but no sheet column carries that key');
  }
  for (const spaced of ['Image URL', 'Best For Temp', 'Best For Activity']) {
    assert.ok(csv.includes(spaced), spaced + ' is still the written column name');
  }
});

/* The name-level check above says the columns EXIST. This one reads a row back
   through the server's own mapper — the function that turned 'Image URL' into
   nothing before — so the assertion is about the round-trip, not the spelling. */
function loadSeedRowToSheetItem() {
  const src = fs.readFileSync(path.join(ROOT, 'server', 'rpc', 'gear-items-sheets.js'), 'utf8');
  const normStart = src.indexOf('function normHeaderKey(');
  const normEnd = src.indexOf('function sheetHeaderIndexes(', normStart);
  const start = src.indexOf('function seedRowToSheetItem(');
  const end = src.indexOf('module.exports', start);
  assert.ok(normStart !== -1 && normEnd > normStart, 'normHeaderKey could not be sliced out');
  assert.ok(start !== -1 && end > start, 'seedRowToSheetItem could not be sliced out');
  const stub = 'const parseSheetWeightType = (v) => { const n = parseInt(String(v), 10); return Number.isNaN(n) ? 0 : n; };';
  return new Function(stub + '\n' + src.slice(normStart, normEnd) + '\n' + src.slice(start, end) +
    '\nreturn seedRowToSheetItem;')();
}

test('a row written by THIS exporter reads back with image, temp, activity and pack specs', () => {
  const map = loadSeedRowToSheetItem();
  const headers = headersOf(fs.readFileSync(EXPORTER, 'utf8'), /var CSV_HEADERS = \[([\s\S]*?)\];/);
  const values = {
    'Item': 'UL Windbreaker', 'Brand': 'Zephyr', 'Category': 'Clothing 🧥',
    'Subcategory': 'Clothing 🧥>Shell', 'Weight': '95', 'Quantity': '2', 'Unit': 'g',
    'Image URL': 'https://example.com/ul-windbreaker.jpg',
    'Best For Temp': '5–8;8–12', 'Best For Activity': 'hike;trail',
    'isBackpack': '1', 'capacityL': '30', 'comfortWeightG': '12000', 'tags': 'ul;light',
  };
  const row = headers.map((h) => values[h] || '');
  const item = map(headers, row, 'UL Windbreaker');
  assert.equal(item.imageUrl, 'https://example.com/ul-windbreaker.jpg', 'Image URL column reaches item.imageUrl');
  assert.equal(item.bestForTemp, '5–8;8–12', 'Best For Temp reaches item.bestForTemp (no silent reset to any)');
  assert.equal(item.bestForActivity, 'hike;trail', 'Best For Activity reaches item.bestForActivity');
  assert.equal(item.subcategory, 'Clothing 🧥>Shell', 'Subcategory reaches the item');
  assert.equal(item.quantity, 2, 'Quantity survives (a 2x item stays 2)');
  assert.equal(item.unit, 'g', 'Unit survives');
  assert.equal(item.isBackpack, true, 'isBackpack survives');
  assert.equal(item.capacityL, 30, 'capacityL survives');
  assert.equal(item.comfortWeightG, 12000, 'comfortWeightG survives');
  assert.equal(item.weight, 95, 'weight survives');
});

test('quantity and unit are written (a 2x item must not come back as 1)', () => {
  const src = fs.readFileSync(EXPORTER, 'utf8');
  const csv = headersOf(src, /var CSV_HEADERS = \[([\s\S]*?)\];/);
  assert.ok(csv.includes('Quantity'), 'Quantity column exists');
  assert.ok(csv.includes('Unit'), 'Unit column exists');
  const row = src.slice(src.indexOf('rows.push(['), src.indexOf('].map(_csvCell)'));
  assert.ok(/it\.quantity/.test(row), 'the row writes the item quantity');
  assert.ok(/it\.unit/.test(row), 'the row writes the item unit');
});

test('description and image are read under BOTH spellings', () => {
  const src = fs.readFileSync(EXPORTER, 'utf8');
  assert.ok(/it\.description \|\| it\.desc/.test(src), 'description || desc — repository items carry description');
  assert.ok(/it\.imageUrl \|\| it\.imgUrl/.test(src), 'imageUrl || imgUrl — the panel merge layer writes imgUrl');
});

test('every header reader compares NORMALIZED keys (no exact-match relapse)', () => {
  const readers = [
    'server/rpc/gear-items-sheets.js',
    'src/repositories/GearRepository.mjs',
    'src/components/ImportDialog.html',
    'src/components/gearClosetData.mjs',
  ];
  for (const rel of readers) {
    const src = fs.readFileSync(path.join(ROOT, rel), 'utf8');
    assert.ok(/replace\(\/\[\^a-z0-9\]\/g, ''\)/.test(src),
      rel + ' normalizes header keys before matching them');
  }
});
