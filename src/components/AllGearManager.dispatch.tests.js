/**
 * AllGearManager.dispatch.tests.js — regression tests for the AGM delegated
 * click dispatch (globalBindAgmDelegates).
 *
 * PR regression: gear items have no `id` field, so the row's data-agm-id
 * rendered EMPTY and `case 'edit-gear'` called globalShowEditGearModal('')
 * — a blank "➕ Create New Gear Item" dialog instead of the item's data
 * ("cannot reload the previous data when editing an item"). The dispatch
 * must now build the itemData from the row's data-* attributes, and the
 * delete case must resolve the row NAME (the delete RPC keys by name and
 * needs the button element for the row-dim effect).
 *
 * Run: node src/components/AllGearManager.dispatch.tests.js
 */

'use strict';

const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const SRC = fs.readFileSync(path.join(__dirname, 'AllGearManager.html'), 'utf8');
const scriptMatch = SRC.match(/<script>([\s\S]*?)<\/script>/);
if (!scriptMatch) throw new Error('AllGearManager.html has no inline <script> block');
// Strip GAS-style include directives (build-time inlined; the tested dispatch
// code is self-contained in this file, the includes are external modules).
const SCRIPT_SRC = scriptMatch[1].replace(/<\?!= include\('[^']+'\); \?>/g, '');

let passed = 0;
let failed = 0;
const failures = [];
function assert(cond, msg) {
  if (cond) { passed++; }
  else { failed++; failures.push(msg); console.log('  ✗ ' + msg); }
}

function buildSandbox() {
  const calls = { edit: [], delete: [], deleteDirect: [] };
  const win = {
    __storageDiagnosticEmitted: true, // skip the load-time diagnostic
    // getItem('agm_tour_v2') returns 'done' so wireAgmOnboardTour() never
    // schedules its 600ms sandbox setTimeout — a real user who finished the
    // tour has the same persisted state, and the test process exits cleanly
    // without a lingering timer.
    localStorage: {
      getItem: (k) => (k === 'agm_tour_v2' ? 'done' : null),
      setItem: () => {},
      removeItem: () => {},
    },
    globalShowEditGearModal: (data, cb) => calls.edit.push({ data, cb }),
    _confirmDeleteGearItem: (name, btnEl, ev) => calls.delete.push({ name, btnEl, ev }),
    globalDeleteGearItem: (name, btnEl, ev) => calls.deleteDirect.push({ name, btnEl, ev }),
    globalShowAddGearModal: () => {},
    globalShowAddGearModalWithPrefilledCategory: () => {},
    globalSoftRefreshAllGearManager: () => {},
    invalidateAllGearCache: () => {},
    loadAllGearManager: () => {},
    globalToggleSelectAllGear: () => {},
    globalSortGearTable: () => {},
    globalToggleHeaderFilterPopover: () => {},
    globalShowImagePreview: () => {},
    globalHandleRowClick: () => {},
    globalToggleGearRowSelect: () => {},
    globalStartCellEdit: () => {},
    globalSaveCellEdit: () => {},
    globalCancelCellEdit: () => {},
    globalSetWeightUnit: () => {},
    globalSetAgmViewMode: () => {},
    globalAdjustGearTableFont: () => {},
    globalToggleAgmStickyHeaders: () => {},
    globalClickSelectFile: () => {},
    globalExportGearLibraryToCsv: () => {},
  };
  win.window = win;

  let clickHandler = null;
  const doc = {
    __agmDelegatesBound: false,
    ownerDocument: undefined,
    defaultView: win,
    addEventListener: (type, fn) => { if (type === 'click') clickHandler = fn; },
    removeEventListener: () => {},
    querySelectorAll: () => [],
    querySelector: () => null,
    getElementById: () => null,
    createElement: () => ({
      style: {}, classList: { add() {}, remove() {}, toggle() {}, contains() { return false; } },
      setAttribute() {}, getAttribute() { return null; }, appendChild() {}, addEventListener() {},
    }),
    documentElement: { dataset: {} },
  };
  win.document = doc;

  const sandbox = {
    window: win,
    document: doc,
    console,
    Storage: undefined,
    localStorage: win.localStorage,
    JSON, setTimeout, clearTimeout, parseInt, parseFloat, String, Array, Object, Math, Date, RegExp, Error,
  };
  vm.createContext(sandbox);
  vm.runInContext(SCRIPT_SRC, sandbox, { filename: 'AllGearManager.html' });
  if (typeof win.globalBindAgmDelegates === 'function') win.globalBindAgmDelegates(doc);

  /** Fire a delegated click whose target is inside a fake gear row. */
  function fireRowClick(rowDataset) {
    // Real DOM: the action button lives INSIDE the row, so closest() walks
    // up button → row. The row carries the data-* attributes the dispatch
    // reads (dataset for edit-gear, getAttribute('data-name') for delete).
    const row = {
      dataset: rowDataset,
      getAttribute: (n) => (n === 'data-name' ? (rowDataset.name || '') : (rowDataset[n] || null)),
      closest: (sel) => (sel === '.agm-gear-row' ? row : null),
    };
    const btn = {
      dataset: rowDataset,
      closest: (sel) => (sel === '[data-agm-action]' ? btn : (sel === '.agm-gear-row' ? row : null)),
      // Real DOM: getAttribute('data-agm-action') maps to the camelCased
      // dataset key agmAction. Resolve through the camelCase key first
      // (exact mirror of browser behaviour), then the raw suffix.
      getAttribute: (n) => {
        if (!n.startsWith('data-')) return null;
        const suffix = n.slice(5);
        const camel = suffix.replace(/-([a-z])/g, (_, c) => c.toUpperCase());
        if (camel in rowDataset) return rowDataset[camel];
        return rowDataset[suffix] || null;
      },
    };
    clickHandler({ target: btn, stopPropagation() {}, preventDefault() {} });
  }
  return { win, doc, calls, fireRowClick, getClickHandler: () => clickHandler };
}

// ── 1. edit-gear builds itemData from the row's data-* attributes ──────
{
  const sb = buildSandbox();
  const rowData = {
    agmAction: 'edit-gear',
    agmId: '', // gear items have no id — the pre-fix empty-value bug
    name: 'MSR Hubba Hubba 2 Tent',
    display: 'Hubba',
    brand: 'MSR',
    category: 'Sleep 🛌',
    weight: '1540',
    price: '349',
    desc: 'Two-person tent',
    img: 'http://img.example/msr.jpg',
    url: 'https://store.example/msr',
    bestForTemp: 'range5_8',
    bestForActivity: 'any',
    weightType: '0',
    tags: '["sleep","shelter"]',
  };
  sb.fireRowClick(rowData);
  assert(sb.calls.edit.length === 1, 'edit-gear dispatches globalShowEditGearModal exactly once');
  const d = sb.calls.edit[0] && sb.calls.edit[0].data;
  assert(d && d.name === 'MSR Hubba Hubba 2 Tent', 'itemData.name comes from the row data-name (not the empty id)');
  assert(d && d.brand === 'MSR', 'itemData.brand populated');
  assert(d && d.category === 'Sleep 🛌', 'itemData.category populated');
  assert(d && d.weight === 1540, 'itemData.weight parsed as a number');
  assert(d && d.price === '349', 'itemData.price populated');
  assert(d && d.desc === 'Two-person tent', 'itemData.desc populated');
  assert(d && d.imgUrl === 'http://img.example/msr.jpg', 'itemData.imgUrl populated');
  assert(d && d.url === 'https://store.example/msr', 'itemData.url populated');
  assert(d && d.bestForTemp === 'range5_8', 'itemData.bestForTemp populated');
  assert(d && d.weightType === 0, 'itemData.weightType parsed');
  assert(Array.isArray(d && d.tags) && d.tags.length === 2 && d.tags[0] === 'sleep',
    'itemData.tags parsed from the row data-tags JSON');
  assert(typeof sb.calls.edit[0].cb === 'function', 'a post-save refresh callback is passed');
}

// ── 2. delete-gear resolves the row name + passes button/event ─────────
{
  const sb = buildSandbox();
  const rowData = {
    agmAction: 'delete-gear',
    agmId: '',
    name: 'Puffy Jacket',
    brand: 'Patagonia',
  };
  sb.fireRowClick(rowData);
  assert(sb.calls.delete.length === 1, 'delete-gear dispatches _confirmDeleteGearItem with the resolved name');
  assert(sb.calls.delete[0].name === 'Puffy Jacket', 'delete receives the row NAME (not the empty id)');
  assert(sb.calls.delete[0].btnEl && sb.calls.delete[0].ev, 'delete passes the button element + click event');
}

// ── 3. Malformed row tags fall back to an empty array (no crash) ───────
{
  const sb = buildSandbox();
  sb.fireRowClick({
    agmAction: 'edit-gear',
    name: 'Stove',
    brand: 'Soto',
    weight: '90',
    tags: '{not-json',
  });
  assert(sb.calls.edit.length === 1 && Array.isArray(sb.calls.edit[0].data.tags) && sb.calls.edit[0].data.tags.length === 0,
    'malformed data-tags JSON falls back to an empty array');
}

// ── 4. Post-save refresh callback is call-through (soft path + fallback) ─
{
  // Soft path: globalSoftRefreshAllGearManager exists → the dialog's save
  // handler calls the callback we passed, which must refresh the AGM so the
  // edited item shows up immediately (no stale cached closet).
  const sb = buildSandbox();
  let softRefreshed = 0;
  sb.win.globalSoftRefreshAllGearManager = () => { softRefreshed++; };
  sb.fireRowClick({ agmAction: 'edit-gear', name: 'Pot', brand: 'MSR', weight: '300', tags: '[]' });
  assert(sb.calls.edit.length === 1, 'edit-gear captured for the refresh test');
  sb.calls.edit[0].cb({ name: 'Pot' }); // what globalSaveGearEdit does post-save
  assert(softRefreshed === 1, 'post-save callback calls globalSoftRefreshAllGearManager');

  // Fallback path: no soft refresh (legacy host) → invalidate cache + reload.
  const sb2 = buildSandbox();
  delete sb2.win.globalSoftRefreshAllGearManager;
  let invalidated = 0;
  let reloaded = 0;
  sb2.win.invalidateAllGearCache = () => { invalidated++; };
  sb2.win.loadAllGearManager = () => { reloaded++; };
  sb2.fireRowClick({ agmAction: 'edit-gear', name: 'Stove', brand: 'Soto', weight: '90', tags: '[]' });
  sb2.calls.edit[0].cb({ name: 'Stove' });
  assert(invalidated === 1 && reloaded === 1, 'post-save callback falls back to invalidate + reload');
}

console.log(`\nAllGearManager.dispatch.tests.js: ${passed} passed, ${failed} failed`);
if (failed > 0) failures.forEach((f) => console.log('  - ' + f));
process.exit(failed === 0 ? 0 : 1);
