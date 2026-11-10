/**
 * gearImporter.tests.js — regression tests for built-in sample gear seeding.
 *
 * The RPC schema intentionally caps CSV cells at 5,000 characters. The
 * curated sample fixture contains oversized base64 image data URIs, which
 * must be omitted from the server seed payload without truncating ordinary
 * text or changing user-uploaded import behavior.
 */
'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { rpcSchemas } = require('../../server/rpc-schemas');

function loadImporter() {
  const source = fs.readFileSync(path.join(__dirname, 'gearImporter.js'), 'utf8');
  const window = {
    globalImportDefaultGear: function () {},
    GearDataImporter: {},
    parent: null,
    top: null,
  };
  const sandbox = { window, console, document: {}, location: {} };
  vm.createContext(sandbox);
  vm.runInContext(source, sandbox, { filename: 'gearImporter.js' });
  return window;
}

function run() {
  const window = loadImporter();
  assert.equal(typeof window.globalPrepareDefaultGearRows, 'function');

  const longImage = 'data:image/webp;base64,' + 'A'.repeat(20000);
  const longText = 'description '.repeat(300);
  const parameterizedImage = 'data:image/svg+xml;charset=utf-8;foo=bar;base64,' + 'B'.repeat(20000);
  const rows = [
    ['imageUrl', 'description', 'item'],
    [longImage, longText, 'Sample item'],
    [parameterizedImage, 'normal', 'Second item'],
  ];

  const prepared = window.globalPrepareDefaultGearRows(rows);
  assert.equal(prepared[1][0], '', 'oversized embedded image data is removed');
  assert.equal(prepared[1][1], longText, 'ordinary long text is preserved for RPC validation');
  assert.equal(prepared[2][0], '', 'oversized parameterized image data is removed');
  assert.notEqual(prepared, rows, 'sanitization returns a new row matrix');
  assert.equal(rows[1][0], longImage, 'source rows are not mutated');
  assert.equal(rpcSchemas.seedCategoryServer.safeParse(['Master Gear', prepared]).success, true,
    'sanitized default rows satisfy the actual RPC schema');

  const objectRows = [{ imageUrl: longImage, name: 'Object item' }];
  assert.equal(window.globalPrepareDefaultGearRows(objectRows)[0].imageUrl, '',
    'object-shaped cached items also drop oversized embedded images');

  console.log('gearImporter.tests.js: 8 assertions passed');
}

/* ── globalImportDefaultGear REPORTS what it imported ───────────────────
 * The results sentence ("Your Gear Closet is ready with <b>N</b> starter gear
 * items") and `window._successCount` both READ this function's return value.
 * It used to fall off the end and resolve to `undefined`, which the caller
 * coerced to 0 — so a fully successful import of the starter closet reported
 * "0 starter gear items" directly above a breakdown of chips that correctly
 * counted 84. The count was computed all along and thrown away. */
async function runCountContract() {
  // A window where NOTHING else claims the global, so this file's
  // implementation is the one under test (the `if (!== 'function')` guard).
  const window = { parent: null, top: null };
  const sandbox = { window, console: { error() {}, warn() {} }, document: {}, location: {} };
  const source = fs.readFileSync(path.join(__dirname, 'gearImporter.js'), 'utf8');
  vm.createContext(sandbox);
  vm.runInContext(source, sandbox, { filename: 'gearImporter.js' });

  const seeded = { rows: null };
  window.globalGenerateSampleGear = () => [
    { name: 'A' }, { name: 'B' }, { name: 'C' }, { name: 'D' },
  ];
  window.globalGenerateSampleGearRows = () => [['item'], ['A'], ['B'], ['C'], ['D']];
  window.API = {
    rpc: async (method, cat, rows) => { if (method === 'seedCategoryServer') seeded.rows = rows; },
  };
  window.GearDataImporter = { cacheData: async () => {} };

  const seen = [];
  const count = await window.globalImportDefaultGear({
    clearFirst: true,
    onProgress: (percent, msg) => seen.push([percent, msg]),
  });
  assert.equal(count, 4, 'the importer returns the number of items it imported');
  assert.ok(Array.isArray(seeded.rows) && seeded.rows.length === 5,
    '…and it still seeds the server row matrix it always did');
  assert.ok(seen.length > 0 && seen.some(([, m]) => /imported/i.test(m)),
    '…and drives the caller\'s progress bar when given onProgress');
  assert.equal(seen.filter(([p]) => p === 100).length, 1,
    'completion is reported exactly once');
  assert.equal(seen[seen.length - 1][0], 100,
    '…and it is the LAST report, so the caller can paint 100 before the closet refresh');
  assert.ok(seen.some(([p]) => p === 96),
    'a finishing milestone precedes completion instead of leaving the bar to creep');

  // A failed import must NOT report a count. Swallowing the error painted a
  // green "Import Completed / 0 items" result for an import that never ran.
  window.globalGenerateSampleGear = () => [];
  await assert.rejects(
    () => window.globalImportDefaultGear({}),
    /generator is unavailable/,
    'a failed import rejects instead of resolving to a success-looking count'
  );

  console.log('gearImporter.tests.js: globalImportDefaultGear count contract verified');
}

if (require.main === module) Promise.resolve(run()).then(runCountContract);

module.exports = { loadImporter, run, runCountContract };
