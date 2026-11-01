/**
 * gearClosetData.tests.js — regression tests for globalImportDefaultGear's
 * replace-vs-merge behavior (the "🗑️ Delete current gear data after a
 * successful import" checkbox in the Import Gear Closet dialog).
 *
 * clearFirst=true  → replace: stale local caches dropped and the Master Gear
 *                    category seeded with the generated starter gear only.
 * clearFirst=false → merge: existing Master Gear rows fetched, DB-duplicate
 *                    defaults skipped, and the generated defaults appended —
 *                    so nothing is deleted; stale caches are reset so the
 *                    refresh chain refetches the merged set from the server.
 * omitted          → legacy replace behavior (existing callers unaffected).
 *
 * USER REQUEST (2026-08): the "defaults" are now GENERATED from the canonical
 * GearKit catalog via window.globalGenerateSampleGear/Rows (defined in
 * src/onboarding/Onboarding_Welcome.html) — the old /fixtures/atb1983's
 * Pack.csv fetch is gone.
 *
 * Run with: node src/components/gearClosetData.tests.js
 */
'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const DEFAULT_ITEMS = [{ name: 'New Item', weight: 200, category: 'Clothing 🧥' }];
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
      cacheData: async (key, data) => { cachedPayloads.push(data); }
    },
    globalGenerateSampleGear: () => DEFAULT_ITEMS,
    globalGenerateSampleGearRows: () => DEFAULT_2D,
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

  // 2b. Merge mode never sends a NULL cell. A stored row can hold a column it
  //     never had; JSON turns that into null, and the seed RPC used to reject
  //     the entire merged payload with "Invalid input" (user report). The
  //     merged payload must say "empty" instead.
  {
    const { window, seedPayloads } = loadModule({
      API: {
        rpc: async (method, ...args) => {
          if (method === 'getCategoryValuesServer') {
            return [['Item', 'Weight', 'Brand'], ['Existing Item', '100', null]];
          }
          if (method === 'seedCategoryServer') { seedPayloads.push(args[1]); return { ok: true }; }
          return null;
        }
      }
    });
    await window.globalImportDefaultGear({ clearFirst: false });
    const seeded = norm(seedPayloads[0]);
    assert.deepEqual(seeded[1], ['Existing Item', '100', ''],
      'a NULL cell in a merged store row is normalised to \'\'');
    assert.equal(JSON.stringify(seeded).includes('null'), false,
      'the merged seed payload contains no null cell at all');
    assert.deepEqual(seeded[2], ['New Item', '200', ''],
      'a column the defaults file does not carry lands as \'\', not a hole');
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

  // 5. CSV export carries the subcategory column (user request):
  //    Subcategory round-trips with the DB headers so an export → import
  //    keeps the subcategory.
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
    ['Subcategory'].forEach((col) => {
      assert.ok(headerLine.indexOf(col) !== -1, 'export header carries the ' + col + ' column');
    });
    const dataLine = lines[1] || '';
    assert.ok(dataLine.indexOf('Clothing 🧥>Bottoms') !== -1, 'export row carries the subcategory token');
    assert.ok(links.length === 1, 'export triggers exactly one download link click');
  }

  // 6. Backpack-as-gear CSV round-trip (docs/backpack-gear-feature.md §5.2):
  //    isBackpack / capacityL / comfortWeightG export as their own columns so
  //    a master-sheet export → import keeps the capacity spec.
  {
    let csvContent = '';
    const fakeDoc = {
      getElementById: () => ({ classList: { remove() {}, add() {} } }),
      createElement: (tag) => ({ tagName: String(tag).toUpperCase(), style: {}, setAttribute() {}, click() {} }),
      body: { appendChild() {}, removeChild() {} },
    };
    class FakeBlob2 { constructor(parts) { csvContent = String(parts.join('')); } }
    const fakeURL2 = { createObjectURL: () => 'blob:fake-bp-export', revokeObjectURL: () => {} };
    const { window } = loadModule(
      {
        globalGetActiveDocument: () => fakeDoc,
        API: { rpc: async (method) => {
          if (method === 'getGearLibraryFull') {
            return [{
              name: 'Osprey Aether 60', brand: 'Osprey', category: 'Backpack 🎒',
              subcategory: [], weight: 2100, price: '', desc: '',
              imgUrl: '', url: '', bestForTemp: 'any', bestForActivity: 'any',
              markedAsWeightType: 0, isBackpack: true, capacityL: 60,
              comfortWeightG: 12000, tags: [],
            }];
          }
          return null;
        } },
      },
      { Blob: FakeBlob2, URL: fakeURL2, document: fakeDoc }
    );
    window.globalExportGearLibraryToCsv();
    await new Promise((resolve) => setTimeout(resolve, 25));
    const lines = csvContent.split('\n');
    const headerLine = lines[0] || '';
    ['isBackpack', 'capacityL', 'comfortWeightG'].forEach((col) => {
      assert.ok(headerLine.indexOf(col) !== -1, 'export header carries the ' + col + ' column');
    });
    const dataLine = lines[1] || '';
    // The new 'Backpack 🎒' main category round-trips like any free-string
    // category (importer support), alongside the backpack spec columns.
    assert.ok(dataLine.indexOf('Backpack 🎒') !== -1, 'export row carries the Backpack main category');
    assert.ok(dataLine.indexOf('Osprey Aether 60') !== -1 && dataLine.indexOf(',1,60,12000,') !== -1,
      'export row carries the backpack flag + capacity + comfort weight');
  }

  // 7. Dialog-driven Load Defaults (user request): when onProgress is passed
  //    it drives the in-dialog progress bar (no toasts), and the function
  //    returns the imported item count for the results summary. A seed
  //    failure in dialog mode throws instead of degrading to a local-only
  //    success summary.
  {
    const progress = [];
    const toasts = [];
    const { window } = loadModule(
      {},
      { globalShowToast: (msg) => { toasts.push(msg); } }
    );
    const count = await window.globalImportDefaultGear({
      clearFirst: true,
      onProgress: (percent, msg) => { progress.push([percent, msg]); }
    });
    assert.equal(count, DEFAULT_ITEMS.length, 'dialog mode returns the imported item count');
    assert.ok(progress.length >= 3, 'dialog mode reports progress milestones');
    assert.deepEqual(progress[0], [10, 'Generating sample Gear Closet...'], 'first milestone is generation');
    assert.ok(progress.some(([p]) => p === 50), 'reports the server-seed milestone (50)');
    assert.ok(progress.some(([p]) => p === 80), 'reports the local-cache milestone (80)');
    assert.deepEqual(progress[progress.length - 1], [100, 'Gear Closet successfully imported!'], 'final milestone is 100%');
    assert.equal(toasts.length, 0, 'dialog mode suppresses the toast series (no double feedback)');
  }
  {
    // Seed failure in dialog mode → throws (the ImportDialog surfaces the
    // error and restores the upload view instead of a misleading summary).
    const { window } = loadModule({
      API: {
        rpc: async (method) => {
          if (method === 'seedCategoryServer') throw new Error('server down');
          return null;
        }
      }
    });
    await assert.rejects(
      () => window.globalImportDefaultGear({ clearFirst: true, onProgress: () => {} }),
      /Server sync failed/,
      'dialog mode rethrows a failed server sync for the host dialog to surface'
    );
  }

  // 8. CSV export honors a passed items array (gear exporter dialog): the
  //    library is NOT re-fetched and the CSV contains exactly those items.
  {
    let csvContent = '';
    const fakeDoc = {
      getElementById: () => ({ classList: { remove() {}, add() {} } }),
      createElement: (tag) => ({ tagName: String(tag).toUpperCase(), style: {}, setAttribute() {}, click() {} }),
      body: { appendChild() {}, removeChild() {} },
    };
    class FakeBlob3 { constructor(parts) { csvContent = String(parts.join('')); } }
    const fakeURL3 = { createObjectURL: () => 'blob:fake-items-export', revokeObjectURL: () => {} };
    const rpcCalls = [];
    const { window } = loadModule(
      {
        globalGetActiveDocument: () => fakeDoc,
        API: { rpc: async (method) => { rpcCalls.push(method); return null; } },
      },
      { Blob: FakeBlob3, URL: fakeURL3, document: fakeDoc }
    );
    window.globalExportGearLibraryToCsv([{ name: 'Solo Item', brand: 'X', category: 'Essentials 🧭', weight: 500 }]);
    await new Promise((resolve) => setTimeout(resolve, 25));
    assert.ok(!rpcCalls.includes('getGearLibraryFull'), 'items passed → no server library fetch');
    assert.ok(csvContent.indexOf('Solo Item') !== -1, 'CSV carries the passed item');
    assert.ok(csvContent.indexOf('No Gear') === -1, 'passed items are not treated as empty');
  }

  console.log('\ngearClosetData.tests.js: 8 scenarios passed');
  process.exit(0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
