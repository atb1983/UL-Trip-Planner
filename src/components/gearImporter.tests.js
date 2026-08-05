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

if (require.main === module) run();

module.exports = { loadImporter, run };
