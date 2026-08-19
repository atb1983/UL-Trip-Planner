/**
 * gearClosetData.tests.js — regression tests for globalImportDefaultGear's
 * replace-vs-merge behavior (the "🗑️ Delete current gear data after a
 * successful import" checkbox in the Import Gear Closet dialog).
 *
 * clearFirst=true  → replace: stale local caches dropped and the Master Gear
 *                    category seeded with the defaults only.
 * clearFirst=false → merge: existing Master Gear rows fetched, DB-duplicate
 *                    defaults skipped, and the defaults appended — so nothing
 *                    is deleted; stale caches are reset so the refresh chain
 *                    refetches the merged set from the server.
 * omitted          → legacy replace behavior (existing callers unaffected).
 *
 * Run with: node src/components/gearClosetData.tests.js
 */
'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const DEFAULTS_CSV = 'Item,Weight\nNew Item,200';
const DEFAULT_2D = [['Item', 'Weight'], ['New Item', '200']];
const EXISTING_DB = [['Item', 'Weight'], ['Existing Item', '100']];
const EXISTING_DB_WITH_DUP = [['Item', 'Weight'], ['Existing Item', '100'], ['New Item', '999']];

// Arrays produced inside the VM context carry the VM realm's Array.prototype,
// so deepStrictEqual fails on prototype identity — JSON-normalize first.
const norm = (x) => JSON.parse(JSON.stringify(x));

function loadModule(extraWindow = {}, extraSandbox = {}) {
  let source = fs.readFileSync(path.join(__dirname, 'gearClosetData.mjs'), 'utf8');
  // Mirror the build's stripEsmKeywords so the ESM source runs as a classic script.
  source = source.replace(/\bexport\s+/g, '');
  const removed = [];
  const rpcCalls = [];
  const seedPayloads = [];
  const cachedPayloads = [];
  let lastSeeded = null;
  const window = Object.assign({
    localStorage: {
      getItem: () => null,
      setItem: () => {},
      removeItem: (k) => { removed.push(k); }
    },
    cachedGearItems: ['stale-item'],
    GearDataImporter: {
      parseCSV: () => DEFAULT_2D,
      parseCSVTo2DArray: () => DEFAULT_2D,
      cacheData: async (key, data) => { cachedPayloads.push(data); }
    },
    globalPrepareDefaultGearRows: (rows) => rows,
    API: {
      rpc: async (method, ...args) => {
        rpcCalls.push(method);
        if (method === 'getCategoryValuesServer') return lastSeeded || EXISTING_DB;
        if (method === 'seedCategoryServer') { seedPayloads.push(args[1]); lastSeeded = args[1]; return { ok: true }; }
        return null;
      }
    },
    loadAllGearManager: () => {}
  }, extraWindow);
  const sandbox = Object.assign({
    window,
    console,
    globalShowToast: () => {},
    fetch: async () => ({ ok: true, text: async () => DEFAULTS_CSV }),
    setTimeout,
    clearTimeout
  }, extraSandbox);
  vm.createContext(sandbox);
  vm.runInContext(source, sandbox, { filename: 'gearClosetData.mjs' });
  return { window, removed, rpcCalls, seedPayloads, cachedPayloads };
}

async function main() {
  // 1. Replace mode (checkbox checked) — caches dropped, defaults seeded alone.
  {
    const { window, removed, rpcCalls, seedPayloads, cachedPayloads } = loadModule();
    await window.globalImportDefaultGear({ clearFirst: true });
    assert.deepEqual(
      removed.sort(),
      ['td_gear_closet', 'trip_dialed_master_gear_cache'].sort(),
      'replace mode drops both stale local caches'
    );
    assert.equal(window.cachedGearItems, undefined, 'replace mode resets cachedGearItems');
    assert.ok(!rpcCalls.includes('getCategoryValuesServer'), 'replace mode does not fetch existing rows');
    assert.equal(seedPayloads.length, 1, 'seeds exactly once');
    assert.deepEqual(norm(seedPayloads[0]), DEFAULT_2D, 'replace mode seeds the defaults only');
    assert.equal(cachedPayloads.length, 1, 'replace mode caches the defaults');
  }

  // 2. Merge mode (checkbox unchecked) — existing rows kept, defaults appended.
  {
    const { window, removed, rpcCalls, seedPayloads } = loadModule();
    await window.globalImportDefaultGear({ clearFirst: false });
    assert.ok(rpcCalls.includes('getCategoryValuesServer'), 'merge mode fetches existing rows');
    assert.deepEqual(
      removed.sort(),
      ['td_gear_closet', 'trip_dialed_master_gear_cache'].sort(),
      'merge mode also resets stale local caches so the panel refetches the merged set'
    );
    assert.equal(window.cachedGearItems, undefined, 'merge mode resets cachedGearItems');
    assert.deepEqual(
      norm(seedPayloads[0]),
      [['Item', 'Weight'], ['Existing Item', '100'], ['New Item', '200']],
      'merge mode seeds existing rows + defaults (nothing deleted)'
    );
  }

  // 3. Omitted flag — legacy replace behavior preserved for existing callers.
  {
    const { window, removed, seedPayloads } = loadModule();
    await window.globalImportDefaultGear();
    assert.ok(removed.length > 0, 'omitted flag still clears caches (replace)');
    assert.deepEqual(norm(seedPayloads[0]), DEFAULT_2D, 'omitted flag still replaces with defaults only');
  }

  // 4. Merge mode skips defaults that duplicate existing item names.
  {
    const { window, seedPayloads } = loadModule({
      API: {
        rpc: async (method, ...args) => {
          if (method === 'getCategoryValuesServer') return EXISTING_DB_WITH_DUP;
          if (method === 'seedCategoryServer') { seedPayloads.push(args[1]); return { ok: true }; }
          return null;
        }
      }
    });
    await window.globalImportDefaultGear({ clearFirst: false });
    assert.deepEqual(
      norm(seedPayloads[0]),
      [['Item', 'Weight'], ['Existing Item', '100'], ['New Item', '999']],
      'merge mode skips defaults rows whose item name already exists (like the CSV path)'
    );
  }

  // 5. CSV export carries the subcategory + secondary ("also fits") columns
  //    (user request): Subcategory / Secondary Category / Secondary
  //    Subcategory round-trip with the DB headers so an export → import keeps
  //    the cross-listing.
  {
    let csvContent = '';
    const links = [];
    const fakeDoc = {
      getElementById: () => ({ classList: { remove() {}, add() {} } }),
      createElement: (tag) => ({
        tagName: String(tag).toUpperCase(),
        style: {},
        setAttribute() {}, click() { links.push(this); },
      }),
      body: { appendChild() {}, removeChild() {} },
    };
    class FakeBlob { constructor(parts) { csvContent = String(parts.join('')); } }
    const fakeURL = { createObjectURL: () => 'blob:fake-export', revokeObjectURL: () => {} };
    const { window } = loadModule(
      {
        globalGetActiveDocument: () => fakeDoc,
        API: { rpc: async (method) => {
          if (method === 'getGearLibraryFull') {
            return [{
              name: 'Hiking Pants', brand: 'Zpacks', category: 'Clothing 🧥',
              subcategory: ['Clothing 🧥>Bottoms'], weight: 350, price: '', desc: '',
              imgUrl: '', url: '', bestForTemp: 'any', bestForActivity: 'any',
              markedAsWeightType: 0, tags: [],
              secondaryCategory: 'Sleep 🛌', secondarySubcategory: 'Sleep 🛌>Bottoms',
            }];
          }
          return null;
        } },
      },
      { Blob: FakeBlob, URL: fakeURL, document: fakeDoc }
    );
    // globalExportGearLibraryToCsv is fire-and-forget (no returned promise) —
    // give the rpc → then chain a tick to land.
    window.globalExportGearLibraryToCsv();
    await new Promise((resolve) => setTimeout(resolve, 25));
    const lines = csvContent.split('\n');
    const headerLine = lines[0] || '';
    ['Subcategory', 'Secondary Category', 'Secondary Subcategory'].forEach((col) => {
      assert.ok(headerLine.indexOf(col) !== -1, 'export header carries the ' + col + ' column');
    });
    const dataLine = lines[1] || '';
    assert.ok(dataLine.indexOf('Clothing 🧥>Bottoms') !== -1, 'export row carries the subcategory token');
    assert.ok(dataLine.indexOf('Sleep 🛌') !== -1 && dataLine.indexOf('Sleep 🛌>Bottoms') !== -1,
      'export row carries the secondary category + sub tokens');
    assert.ok(links.length === 1, 'export triggers exactly one download link click');
  }

  console.log('\ngearClosetData.tests.js: 5 scenarios passed');
  process.exit(0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
