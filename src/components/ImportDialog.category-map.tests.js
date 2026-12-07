/**
 * ImportDialog.category-map.tests.js — the CSV import's category mapping.
 *
 * Runs ImportDialog.html's real dialog script (not a copy of its rules) against
 * a small LighterPack-shaped file whose `category` column is the exporting
 * app's vocabulary ('pants', '1-layer', 'hat', 'electronics'). Asserts that:
 *   • each row lands on the canonical (category, subcategory) pair the Gear
 *     Closet groups by, in the stored 'Parent>Sub' shape;
 *   • 1-layer → Clothing>Active Layer and a hat → Clothing>Head;
 *   • the original category is preserved as a tag, next to existing tags;
 *   • a value the classifier does not own reaches 'Other' instead of a guess.
 *
 * Run with: node src/components/ImportDialog.category-map.tests.js
 */
'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { pathToFileURL } = require('node:url');

function makeElement() {
  return {
    style: {},
    innerHTML: '',
    innerText: '',
    classList: { toggle() {}, add() {}, remove() {} },
    setAttribute() {},
    addEventListener() {},
    focus() {},
    querySelector() { return null; },
    remove() {},
    appendChild() {},
    childNodes: [],
    firstChild: null,
  };
}

class FileReaderStub {
  readAsText() {
    if (typeof this.onload === 'function') this.onload({ target: { result: 'csv' } });
  }
}

async function main() {
  const html = fs.readFileSync(path.join(__dirname, 'ImportDialog.html'), 'utf8');
  const start = html.indexOf('<script>');
  const end = html.lastIndexOf('</script>');
  assert.ok(start !== -1 && end > start, 'ImportDialog.html carries its dialog script');
  const dialogSource = html.slice(start + '<script>'.length, end);

  const taxonomySource = fs.readFileSync(path.join(__dirname, '../services/GearTaxonomy.mjs'), 'utf8')
    .replace(/^\s*export\s+[^;]+;\s*$/gm, '');
  const detectionSource = fs.readFileSync(path.join(__dirname, 'gear-detection.mjs'), 'utf8');

  const elements = new Map();
  const getEl = (id) => {
    if (!elements.has(id)) elements.set(id, makeElement());
    return elements.get(id);
  };

  let importedItems = null;
  let seededSheet = null;
  const calls = [];
  const rows = [
    ['brand', 'category', 'description', 'item', 'weight', 'bestForTemp', 'bestForActivity', 'imageUrl', 'listTitle'],
    ['Decathlon', 'pants', '', 'Beige Pants 2 in 1', '314', '', '', '', 'Shelter'],
    ['Fila', '1-layer', '', 'Black Thermal Hoodie', '401', '', '', '', 'Shelter'],
    ['Decathlon', 'hat', '', 'Cap Trekking Gray', '51', '', '', '', 'Shelter'],
    ['AliExpress', 'electronics', '', 'Xiaomi mi 9 Lite', '155', '', '', 'data:image/webp;base64,' + 'A'.repeat(6000), 'Shelter'],
    ['Salomon', '1-layer', 'Comfort zone: 11º to 6º', 'Running Shirt', '120', '11º to 6º', 'Trail running', '', 'Shelter'],
    ['Arc\'teryx', '3-layer', 'Waterproof hardshell, worn weight', 'Beta Jacket', '455', '', '', '', 'Shelter'],
    // A pack named with its size must import WITH that size (user report
    // 2026-11-23: empty Capacity / Comfort chips after importing this one).
    ['Decathlon', '', '', 'Foldable Bag Backpack Black Decathlon 5L', '360', '', '', '', 'Shelter'],
    // A CATEGORY CELL HOLDING THE PRODUCT NAME IS NOT A CATEGORY (user report
    // 2026-12-07: this row imported as Backpack>Pack). The dialog's prefix test
    // read the whole name as the group because it began with "Backpack".
    ['AliExpress', 'Backpack Camera Holder Clip', '', 'Backpack Camera Holder Clip', '70', '', '', '', 'Shelter'],
  ];
  const parsedItems = () => ([
    { name: 'Beige Pants 2 in 1', category: 'pants' },
    { name: 'Black Thermal Hoodie', category: '1-layer' },
    { name: 'Cap Trekking Gray', category: 'hat', tags: ['existing'] },
    // A list titled 'Shelter' holds this phone too; the TITLE must not decide
    // what the item is (it used to make every row Shelter>Tent).
    { name: 'Xiaomi mi 9 Lite', category: 'electronics', title: 'Shelter' },
    { name: 'Running Shirt', category: '1-layer', description: 'Comfort zone: 11º to 6º' },
    { name: 'Beta Jacket', category: '3-layer', description: 'Waterproof hardshell, worn weight' },
    { name: 'Foldable Bag Backpack Black Decathlon 5L' },
    { name: 'Backpack Camera Holder Clip', category: 'Backpack Camera Holder Clip' },
  ]);

  const window = {
    parent: null,
    top: null,
    globalParseCSV: () => rows,
    GearDataImporter: {
      parseCSV: () => parsedItems(),
      cacheData: async () => {},
    },
    // The detector defers to the taxonomy here: this test is about the CSV
    // vocabulary, so a null detection must still yield the mapped pair.
    globalGearDetection: { detect: () => null },
    API: {
      rpc: async (method, a, b) => {
        calls.push(method);
        if (method === 'importGearItemsBulk') importedItems = a;
        if (method === 'seedCategoryServer') seededSheet = b;
        // A stored sheet row carries boolean Consumable/Worn columns. The seed
        // schema accepts strings/numbers only, so these must be coerced — a raw
        // boolean here used to fail the whole import with "Invalid input".
        if (method === 'getCategoryValuesServer') {
          return [['item', 'category', 'consumable'], ['Old Item', 'Clothing 🧥', true]];
        }
        return { success: true };
      },
    },
    globalShowToast: () => {},
    localStorage: { setItem() {}, removeItem() {}, getItem() { return null; } },
  };
  window.window = window;

  const sandbox = {
    window,
    document: {
      getElementById: getEl,
      createElement: () => makeElement(),
      body: { insertAdjacentHTML() {} },
      activeElement: null,
    },
    console,
    FileReader: FileReaderStub,
    setTimeout: (fn) => { fn(); return 0; },
    clearTimeout: () => {},
    setInterval: () => 0,
    clearInterval: () => {},
    localStorage: window.localStorage,
    location: {},
  };
  vm.createContext(sandbox);
  vm.runInContext(taxonomySource, sandbox, { filename: 'GearTaxonomy.mjs' });
  assert.ok(window.GearTaxonomy, 'the dialog runs with its taxonomy bridge');
  // The real detection service: the matrix's rating/weight/tag fills are part
  // of what this test checks, so a stub would skip them.
  vm.runInContext(detectionSource, sandbox, { filename: 'gear-detection.mjs' });
  assert.ok(window.globalGearDetection, 'the dialog runs with its detection service');
  vm.runInContext(dialogSource, sandbox, { filename: 'ImportDialog.html' });

  const file = { name: 'pack.csv' };
  await window.globalProcessOnboardingFile(file, 'gear');
  await new Promise((resolve) => process.nextTick(resolve));
  await window.globalStartProcessImport();
  await new Promise((resolve) => setTimeout(resolve, 0));

  assert.ok(Array.isArray(importedItems) && importedItems.length === 8,
    'the dialog hands every row to the bulk import (calls=' + JSON.stringify(calls)
      + ', rows=' + window._successCount + ', items=' + (importedItems && importedItems.length) + ')');
  const byName = {};
  importedItems.forEach((item) => { byName[item.name] = item; });

  const pants = byName['Beige Pants 2 in 1'];
  assert.equal(pants.category, 'Clothing 🧥', 'pants files under Clothing');
  assert.equal(pants.subcategory, 'Clothing 🧥>Bottoms', 'pants takes the canonical Bottoms sub');
  assert.ok(Array.isArray(pants.tags) && pants.tags.indexOf('pants') !== -1,
    '…and the original category survives as a tag (got ' + JSON.stringify(pants.tags) + ')');

  const hoodie = byName['Black Thermal Hoodie'];
  assert.equal(hoodie.subcategory, 'Clothing 🧥>Active Layer', '1-layer is the active layer');
  assert.ok(Array.isArray(hoodie.tags) && hoodie.tags.indexOf('1-layer') !== -1,
    'the layer notation is kept as a tag');

  const cap = byName['Cap Trekking Gray'];
  assert.equal(cap.subcategory, 'Clothing 🧥>Head', 'a hat is worn headwear');
  assert.ok(Array.isArray(cap.tags) && cap.tags.indexOf('hat') !== -1 && cap.tags.indexOf('existing') !== -1,
    "the CSV category joins the item's existing tags instead of replacing them");

  const phone = byName['Xiaomi mi 9 Lite'];
  assert.equal(phone.category, 'Other 📦', 'a value the classifier does not own falls back to Other');
  assert.notEqual(phone.category, 'Shelter ⛺', 'a list titled Shelter does not file the phone as Shelter');
  assert.equal(phone.subcategory, 'Other 📦>Electronics',
    '…and Other files personal electronics under its own sub, never an invented one');
  assert.ok(Array.isArray(phone.tags) && phone.tags.indexOf('electronics') !== -1,
    '…while still preserving what the CSV said');

  // The Gear Closet renders the sheets mirror, which seedCategoryServer writes
  // from the 2D rows — so the SAME canonical pair and tag must be on those rows,
  // not only on the parsed objects. A file without tags/subcategory columns gets
  // them appended rather than silently dropping the classification.
  assert.ok(Array.isArray(seededSheet) && seededSheet.length === 10,
    'the seed payload carries a header + the stored row + every new row (got ' + (seededSheet && seededSheet.length) + ')');
  const headers = seededSheet[0].map((h) => String(h).toLowerCase());
  const col = (name) => headers.indexOf(name);
  assert.ok(col('category') !== -1 && col('subcategory') !== -1 && col('tags') !== -1,
    'the seeded matrix carries category, subcategory and tags columns');
  assert.ok(col('bestfortemp') !== -1 && col('bestforactivity') !== -1,
    'the seeded matrix carries temperature and activity columns');
  assert.ok(col('markedasweighttype') !== -1,
    'the seeded matrix carries the weight-type column');
  assert.ok(col('isbackpack') !== -1 && col('capacityl') !== -1 && col('comfortweightg') !== -1,
    'the seeded matrix carries the backpack spec columns');
  const seededPants = seededSheet.find((r) => r[headers.indexOf('item')] === 'Beige Pants 2 in 1');
  assert.ok(seededPants, 'the seeded matrix contains the pants row');
  assert.equal(seededPants[col('category')], 'Clothing 🧥', 'the SHEET row carries the canonical category');
  assert.equal(seededPants[col('subcategory')], 'Clothing 🧥>Bottoms', '…and the canonical subcategory token');
  assert.ok(String(seededPants[col('tags')]).split(';').indexOf('pants') !== -1,
    '…and the original category as a tag (got ' + seededPants[col('tags')] + ')');
  // The pack's stated size lands in the SHEET too — that is what the closet
  // and the Add Gear dialog read back (user report 2026-11-23).
  const seededPack = seededSheet.find((r) => r[headers.indexOf('item')] === 'Foldable Bag Backpack Black Decathlon 5L');
  assert.ok(seededPack, 'the seeded matrix contains the pack row');
  assert.equal(seededPack[col('isbackpack')], '1', 'the sheet row carries the pack flag');
  assert.equal(seededPack[col('capacityl')], '5', 'the stated 5L is the sheet capacity');
  assert.equal(seededPack[col('comfortweightg')], '2000', 'the sheet comfort load derives from the capacity');
  const clip = byName['Backpack Camera Holder Clip'];
  assert.equal(clip.category, 'Other 📦',
    'a product name in the category cell is not a category — the camera clip is Other');
  assert.equal(clip.subcategory, 'Other 📦>Electronics',
    'and it files with the personal-electronics accessories, never Backpack>Pack');
  const seededClip = seededSheet.find((r) => r[headers.indexOf('item')] === 'Backpack Camera Holder Clip');
  assert.ok(seededClip, 'the seeded matrix contains the clip row');
  assert.equal(seededClip[col('category')], 'Other 📦', 'and the SHEET row agrees (got '
    + seededClip[col('category')] + '>' + seededClip[col('subcategory')] + ')');
  const seededPhone = seededSheet.find((r) => r[headers.indexOf('item')] === 'Xiaomi mi 9 Lite');
  assert.equal(seededPhone[col('category')], 'Other 📦', 'an unmatched row is Other in the sheet too');
  // A PackWizard export inlines images as data: URIs. They are unusable once
  // capped at 5000 chars and made the seed slow enough to time out, so the
  // payload drops them (user request: "you can ignore the embedded images").
  assert.equal(seededPhone[col('imageurl')], '',
    'an embedded data: image never reaches the seed payload');

  // Every seeded cell must be a type seedCategoryServer accepts. The stored
  // row's boolean Consumable/Worn cell is the one that used to break the RPC.
  seededSheet.forEach((row) => {
    row.forEach((cell) => {
      assert.ok(cell === null || typeof cell === 'string' || typeof cell === 'number',
        'seed cells are string/number/null (got ' + typeof cell + ' in row ' + JSON.stringify(row) + ')');
    });
  });
  const seededOld = seededSheet.find((r) => r[headers.indexOf('item')] === 'Old Item');
  assert.equal(seededOld[col('consumable')], '1', 'a stored boolean cell is sent as the sheet 1/0');

  // …and the payload is accepted by the REAL RPC schema the client posts to —
  // the contract the merge-boolean import used to fail.
  const schemas = await import(pathToFileURL(path.join(__dirname, '../../server/rpc-schemas.js')).href);
  const S = schemas.rpcSchemas || schemas.default || schemas;
  const parsed = S.seedCategoryServer.safeParse(['Master Gear', seededSheet]);
  assert.ok(parsed.success,
    'the seeded payload passes seedCategoryServer validation: '
      + (parsed.success ? '' : JSON.stringify(parsed.error.issues.slice(0, 3))));

  // The row's own words are normalized, not stored as prose: the app's temp and
  // activity vocabulary is what every filter reads.
  const seededShirt = seededSheet.find((r) => r[headers.indexOf('item')] === 'Running Shirt');
  assert.equal(seededShirt[col('bestfortemp')], 'range5_8;range8_12',
    'a comfort zone in the row is stored as bands');
  assert.equal(seededShirt[col('bestforactivity')], 'running',
    'an activity phrase in the row is stored as an activity id');

  // Construction and expressed weight intent reach the sheet from detection.
  const seededJacket = seededSheet.find((r) => r[headers.indexOf('item')] === 'Beta Jacket');
  assert.equal(seededJacket[col('subcategory')], 'Clothing 🧥>Shell', '3-layer is a shell');
  assert.ok(String(seededJacket[col('tags')]).split(';').indexOf('waterproof') !== -1,
    'a waterproof construction is kept as the tag (got ' + seededJacket[col('tags')] + ')');
  assert.equal(seededJacket[col('markedasweighttype')], '1',
    'an expressed worn weight is stored as the weight-type flag');

  console.log('ImportDialog.category-map.tests.js: CSV category mapping + tag preservation verified');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
