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
  win._csvHeaders = ['brand', 'category', 'description', 'item', 'weight', 'bestfortemp', 'bestforactivity'];
  win._parsedCSVRows = [
    ['Decathlon', 'pants', '', 'Beige Pants', '314', '', ''],
    ['Salomon', '1-layer', 'Comfort zone: 11º to 6º', 'Running Shirt', '120', '11º to 6º', 'Trail running'],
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

  console.log('gearClosetDialogs.import.tests.js: settings-file import classification verified');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
