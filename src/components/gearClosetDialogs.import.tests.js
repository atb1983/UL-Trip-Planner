/**
 * gearClosetDialogs.import.tests.js — the settings-file CSV sync classifies
 * its rows the same way the ImportDialog does.
 *
 * Runs the real module (globalTriggerSyncFromModal) against the real
 * GearTaxonomy and gear-detection services, and inspects the first
 * `importGearBatch` payload it uploads. Asserts that:
 *   • the CSV's own vocabulary ('pants', '1-layer') lands on the canonical
 *     (category, subcategory) pair the closet groups by;
 *   • the original category survives as a tag;
 *   • a comfort range in the description becomes band tokens;
 *   • an activity phrase in the row is normalized to an activity id;
 *   • the uploaded header list carries those columns, since the server maps
 *     importGearBatch cells by header name.
 *
 * Run with: node src/components/gearClosetDialogs.import.tests.js
 */
'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { pathToFileURL } = require('node:url');

function element() {
  return { style: {}, innerText: '', textContent: '', disabled: false, value: '' };
}

async function main() {
  const win = { parent: null };
  win.window = win;
  global.window = win;

  // Real taxonomy + detection: the two owners the dialog asks.
  await import(pathToFileURL(path.join(__dirname, '../services/GearTaxonomy.mjs')).href);
  assert.ok(win.GearTaxonomy, 'the dialog runs with its taxonomy bridge');
  const detectionSource = fs.readFileSync(path.join(__dirname, 'gear-detection.mjs'), 'utf8');
  vm.runInNewContext(detectionSource, { window: win, console }, { filename: 'gear-detection.mjs' });
  assert.ok(win.globalGearDetection, 'the dialog runs with its detection service');

  global.document = { getElementById: () => element() };

  const calls = [];
  win.API = {
    rpc: async (method, targetHeaders, batch) => {
      calls.push({ method: method, headers: targetHeaders, rows: batch });
      return { success: true };
    },
  };
  win.globalShowToast = () => {};

  const dialogs = await import(pathToFileURL(path.join(__dirname, 'gearClosetDialogs.mjs')).href);

  win._isCSVMode = true;
  win._csvHeaders = ['brand', 'category', 'description', 'item', 'weight', 'bestfortemp', 'bestforactivity', 'imageurl', 'listtitle'];
  win._parsedCSVRows = [
    ['Decathlon', 'pants', '', 'Beige Pants', '314', '', '', '', 'Shelter'],
    ['Salomon', '1-layer', 'Comfort zone: 11º to 6º', 'Running Shirt', '120', '11º to 6º', 'Trail running', '', 'Shelter'],
    ['Arc\'teryx', '3-layer', 'Waterproof hardshell, worn weight', 'Beta Jacket', '455', '', '', '', 'Shelter'],
    ['NoBrand', 'pants', '', 'Long Image Test', '100', '', '', 'data:image/webp;base64,' + 'A'.repeat(6000), 'Shelter'],
    // No category of its own, in a pack whose list is titled 'Shelter': the
    // title must not decide the category (user report: keys filed as Shelter).
    ['—', '', '', 'Keys', '41', '', '', '', 'Shelter'],
    // A file's own activity word that is not canonical: dropped, not stored.
    ['—', '', '', 'Camp Stove', '90', '', 'camping', '', 'Shelter'],
    // A Notion list titled "Accessory · Detail": the title is the accessory
    // group, so its rows file as Clothing > Head (the general bucket is gone).
    ['—', 'Accessory · Detail', '', 'Red Sunglasses', '25', '', '', '', 'Shelter'],
    // A pack named with its size must import WITH that size (user report
    // 2026-11-23: empty Capacity / Comfort chips after importing this one).
    ['Decathlon', '', '', 'Foldable Bag Backpack Black Decathlon 5L', '360', '', '', '', 'Shelter'],
  ];

  dialogs.globalTriggerSyncFromModal();
  // Let the rpc promise chain and the completion timer run.
  await new Promise((resolve) => setTimeout(resolve, 0));
  await new Promise((resolve) => setTimeout(resolve, 0));

  assert.equal(calls.length, 1, 'two rows upload as one batch (got ' + calls.length + ')');
  assert.equal(calls[0].method, 'importGearBatch', 'the batch goes through importGearBatch');

  const headers = calls[0].headers;
  ['subcategory', 'bestForTemp', 'bestForActivity', 'tags'].forEach((h) => {
    assert.ok(headers.indexOf(h) !== -1, 'the upload carries the ' + h + ' column');
  });

  const col = (name) => headers.indexOf(name);
  const rows = calls[0].rows;
  const pants = rows.find((r) => r[col('item')] === 'Beige Pants');
  assert.ok(pants, 'the pants row is uploaded');
  assert.equal(pants[col('category')], 'Clothing 🧥', 'pants → Clothing, not the file vocabulary');
  assert.equal(pants[col('subcategory')], 'Clothing 🧥>Bottoms', 'pants → canonical Bottoms token');
  assert.ok(String(pants[col('tags')]).split(';').indexOf('pants') !== -1,
    'the original category survives as a tag (got ' + pants[col('tags')] + ')');

  const shirt = rows.find((r) => r[col('item')] === 'Running Shirt');
  assert.ok(shirt, 'the running shirt row is uploaded');
  assert.equal(shirt[col('category')], 'Clothing 🧥', '1-layer → Clothing');
  assert.equal(shirt[col('subcategory')], 'Clothing 🧥>Active Layer', '1-layer → Active Layer');
  assert.equal(shirt[col('bestForTemp')], 'range5_8;range8_12',
    'the comfort zone is stored as bands (got ' + shirt[col('bestForTemp')] + ')');
  assert.equal(shirt[col('bestForActivity')], 'running',
    'the activity phrase is stored as an activity id (got ' + shirt[col('bestForActivity')] + ')');
  assert.ok(String(shirt[col('tags')]).split(';').indexOf('1-layer') !== -1,
    'the layer notation is kept as a tag (got ' + shirt[col('tags')] + ')');

  // Construction and expressed weight intent travel with the row.
  const jacket = rows.find((r) => r[col('item')] === 'Beta Jacket');
  assert.ok(jacket, 'the jacket row is uploaded');
  assert.equal(jacket[col('subcategory')], 'Clothing 🧥>Shell', '3-layer → Shell');
  assert.ok(String(jacket[col('tags')]).split(';').indexOf('waterproof') !== -1,
    'a waterproof construction is kept as a tag (got ' + jacket[col('tags')] + ')');
  assert.equal(jacket[col('markedAsWeightType')], '1',
    'an expressed worn weight is stored as the weight-type flag');

  // A PackWizard export embeds images as data: URIs. Shipping them (even cut
  // at the 5000-char cap) made the seed slow enough to time out, and a cut URI
  // is not a usable image, so the payload omits them entirely (user request).
  const longRow = rows.find((r) => r[col('item')] === 'Long Image Test');
  assert.equal(longRow[col('imageUrl')], '',
    'an embedded data: image is dropped from the upload');
  assert.ok(String(longRow[col('item')]) === 'Long Image Test',
    'the item itself still imports');

  const keysRow = rows.find((r) => r[col('item')] === 'Keys');
  assert.ok(keysRow, 'the uncategorised row is uploaded');
  assert.equal(keysRow[col('category')], 'Other 📦',
    "a list titled 'Shelter' does not file keys under Shelter (got " + keysRow[col('category')] + ')');

  const campRow = rows.find((r) => r[col('item')] === 'Camp Stove');
  assert.ok(campRow, 'the row with a non-canonical activity is uploaded');
  assert.equal(campRow[col('bestForActivity')], '',
    'an unmapped activity word is dropped, never stored as a made-up activity');

  const shadesRow = rows.find((r) => r[col('item')] === 'Red Sunglasses');
  assert.ok(shadesRow, 'the accessory-list row is uploaded');
  assert.equal(shadesRow[col('category')], 'Clothing 🧥',
    'an "Accessory · Detail" list files sunglasses under Clothing');
  assert.equal(shadesRow[col('subcategory')], 'Clothing 🧥>Head',
    'and under Head — eyewear is headwear (got ' + shadesRow[col('subcategory')] + ')');

  // The pack's stated size rides the row: a thumb-sized pack opens with its
  // capacity and the comfort load derived from it, not with empty chips (user
  // report 2026-11-23: "Foldable Bag Backpack Black Decathlon 5L").
  const packRow = rows.find((r) => r[col('item')] === 'Foldable Bag Backpack Black Decathlon 5L');
  assert.ok(packRow, 'the backpack row is uploaded');
  assert.equal(packRow[col('isBackpack')], '1', 'the pack flag rides the row in the shape the repository reads');
  assert.equal(packRow[col('capacityL')], '5', 'the stated 5L is the capacity');
  assert.equal(packRow[col('comfortWeightG')], '2000', 'comfort load derives from the capacity (5 L x 0.25 kg, floored at 2 kg)');
  assert.equal(pants[col('capacityL')], '', 'a non-pack row invents no capacity');
  assert.equal(pants[col('isBackpack')], '', 'a non-pack row invents no pack flag');
  const schemas = await import(pathToFileURL(path.join(__dirname, '../../server/rpc-schemas.js')).href);
  const S = schemas.rpcSchemas || schemas.default || schemas;
  const parsedBatch = S.importGearBatch.safeParse([calls[0].headers, calls[0].rows, true]);
  assert.ok(parsedBatch.success,
    'the uploaded batch passes importGearBatch validation: '
      + (parsedBatch.success ? '' : JSON.stringify(parsedBatch.error.issues.slice(0, 3))));

  // ── JSON pack document ──────────────────────────────────────────────
  // The JSON branch used to call an RPC with no server handler, so a JSON
  // import always failed. It now projects the document's items onto the same
  // grid and uploads them through the same classified batch path.
  calls.length = 0;
  win._isCSVMode = false;
  win._parsedCSVRows = [];
  win._packWizardFileData = JSON.stringify({
    items: [
      { name: 'Merino Socks', category: 'socks', weight: 50 },
      { name: 'Beta Jacket', category: '3-layer', weight: 455, description: 'Waterproof hardshell, worn weight' },
    ],
  });

  dialogs.globalTriggerSyncFromModal();
  await new Promise((resolve) => setTimeout(resolve, 0));
  await new Promise((resolve) => setTimeout(resolve, 0));

  assert.equal(calls.length, 1, 'the JSON items upload as one batch (got ' + calls.length + ')');
  assert.equal(calls[0].method, 'importGearBatch', 'the JSON import uses the same RPC as CSV');
  const jsonRows = calls[0].rows;
  const jsonCol = (name) => calls[0].headers.indexOf(name);
  const socks = jsonRows.find((r) => r[jsonCol('item')] === 'Merino Socks');
  assert.ok(socks, 'the JSON item is uploaded');
  assert.equal(socks[jsonCol('category')], 'Clothing 🧥', 'socks → Clothing');
  assert.equal(socks[jsonCol('subcategory')], 'Clothing 🧥>Socks', 'socks → canonical Socks token');
  const jsonJacket = jsonRows.find((r) => r[jsonCol('item')] === 'Beta Jacket');
  assert.equal(jsonJacket[jsonCol('subcategory')], 'Clothing 🧥>Shell', 'JSON 3-layer → Shell');
  assert.ok(String(jsonJacket[jsonCol('tags')]).split(';').indexOf('waterproof') !== -1,
    'JSON waterproof construction is kept as a tag');
  assert.equal(jsonJacket[jsonCol('markedAsWeightType')], '1',
    'JSON worn weight is stored as the weight-type flag');

  // ── Auto-Fill seam ──────────────────────────────────────────────────
  // Detection is an Auto-Fill answer, so it must be skippable without losing
  // the taxonomy mapping. With the seam off, the row still gets a real group
  // but no invented comfort band, waterproof tag or weight type.
  const gridHeaders = dialogs.gearImportHeaders();
  const cells = gridHeaders.map(() => '');
  const put = (key, value) => { cells[gridHeaders.indexOf(key)] = value; };
  put('item', 'Running Shirt');
  put('category', '1-layer');
  put('description', 'Comfort zone: 11º to 6º. Waterproof.');

  const off = dialogs.classifyImportRows([cells.slice()], gridHeaders, { autofill: false })[0];
  assert.equal(off[gridHeaders.indexOf('subcategory')], 'Clothing 🧥>Active Layer',
    'autofill off still maps the taxonomy into a real group');
  assert.equal(off[gridHeaders.indexOf('bestForTemp')], '', 'autofill off invents no comfort band');
  assert.equal(off[gridHeaders.indexOf('bestForActivity')], '', 'autofill off invents no activity');
  assert.equal(off[gridHeaders.indexOf('markedAsWeightType')], '', 'autofill off invents no weight type');
  assert.equal(off[gridHeaders.indexOf('tags')], '1-layer',
    'autofill off keeps only the preserved category tag, never an invented waterproof one');

  const on = dialogs.classifyImportRows([cells.slice()], gridHeaders)[0];
  assert.equal(on[gridHeaders.indexOf('bestForTemp')], 'range5_8;range8_12',
    'autofill on (the default) reads the comfort band');
  assert.ok(String(on[gridHeaders.indexOf('tags')]).split(';').indexOf('waterproof') !== -1,
    'autofill on adds the waterproof tag');

  // A FILE'S CONSUMABLE DEFAULT IS NOT A FACT ABOUT THE ITEM (user report
  // 2026-12-06: a "Naturehike Sleeping bag liner gray UL" imported as
  // Consumable — "this not a consumable item. fix it when importing").
  const linerCells = gridHeaders.map(() => '');
  const putL = (key, value) => { linerCells[gridHeaders.indexOf(key)] = value; };
  putL('item', 'Naturehike Sleeping bag liner gray UL');
  putL('markedAsWeightType', '2');
  const liner = dialogs.classifyImportRows([linerCells], gridHeaders)[0];
  assert.equal(liner[gridHeaders.indexOf('markedAsWeightType')], '0',
    'a sleeping bag liner imported with the file\u2019s consumable default keeps the detector\u2019s Carry type');

  // A real consumable keeps the stated 2: the import still trusts the file
  // wherever the item itself says it is eaten.
  const foodCells = gridHeaders.map(() => '');
  foodCells[gridHeaders.indexOf('item')] = 'Oat porridge';
  foodCells[gridHeaders.indexOf('markedAsWeightType')] = '2';
  const food = dialogs.classifyImportRows([foodCells], gridHeaders)[0];
  assert.equal(food[gridHeaders.indexOf('markedAsWeightType')], '2',
    'food stays consumable — the clamp is about names that are not eaten');

  // …and a file that explicitly says WORN is never second-guessed.
  const wornCells = gridHeaders.map(() => '');
  wornCells[gridHeaders.indexOf('item')] = 'Merino Long Sleeve';
  wornCells[gridHeaders.indexOf('markedAsWeightType')] = '1';
  const worn = dialogs.classifyImportRows([wornCells], gridHeaders)[0];
  assert.equal(worn[gridHeaders.indexOf('markedAsWeightType')], '1',
    'a stated worn row keeps its 1');

  console.log('gearClosetDialogs.import.tests.js: settings-file CSV + JSON import classification verified');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
