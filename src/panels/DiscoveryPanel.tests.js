/**
 * DiscoveryPanel.tests.js — focused condensed-view contract checks.
 * Run with: node src/panels/DiscoveryPanel.tests.js
 */
'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');

class Tester {
  constructor() { this.passed = 0; this.failed = 0; }
  assert(condition, message) {
    if (condition) this.passed++;
    else { this.failed++; console.log('  ✗ ' + message); }
  }
  report() {
    console.log(`\n${this.passed} passed, ${this.failed} failed`);
    return this.failed === 0;
  }
}

function loadDiscovery(storageValues) {
  const storage = Object.assign({
    td_discovery_places: JSON.stringify([
      { id: 'peak-1', name: 'North Peak', category: 'Peak', region: 'Sierra', lat: 40.01, lon: -3.01, saved: true },
      { id: 'lake-1', name: 'Blue Lake', category: 'Lake', region: 'Valley', lat: 40.02, lon: -3.02, saved: false }
    ]),
    td_home_location: JSON.stringify({ name: 'Trailhead', lat: 40, lon: -3 }),
    td_disc_radius: '30'
  }, storageValues || {});
  const localStorage = {
    getItem: (key) => Object.prototype.hasOwnProperty.call(storage, key) ? storage[key] : null,
    setItem: (key, value) => { storage[key] = String(value); },
    removeItem: (key) => { delete storage[key]; }
  };
  const shared = {
    t: (key, fallback) => fallback,
    buildPanelToolbar: () => '<div class="disc-toolbar"></div>',
    buildCatChips: () => '<div class="disc-cat-chips"></div>',
    buildCardWrapper: () => '<div class="disc-card-item"></div>',
    buildBulkBar: () => '<div class="panel-bulk-bar"></div>',
    buildEmptyState: () => '<div class="disc-empty-state"></div>',
    wireOpenFullBtn: () => {},
    wireCardClicks: () => {},
    applyLayout: () => {}
  };
  const win = {
    localStorage,
    _sharedPanel: shared,
    globalLocationStore: null,
    console: { log() {}, warn() {}, error() {} }
  };
  const document = {
    getElementById: () => null,
    querySelector: () => null,
    querySelectorAll: () => [],
    addEventListener: () => {}
  };
  const sandbox = { window: win, document, console, setTimeout, clearTimeout, setInterval, clearInterval };
  vm.createContext(sandbox);
  vm.runInContext(fs.readFileSync(path.join(__dirname, 'DiscoveryPanel.mjs'), 'utf8'), sandbox);
  return win;
}

function run() {
  const t = new Tester();
  const win = loadDiscovery();
  t.assert(win.DiscoveryPanel && typeof win.DiscoveryPanel.getContent === 'function', 'DiscoveryPanel exposes getContent');

  let html = '';
  try { html = win.DiscoveryPanel.getContent({}); } catch (error) { t.assert(false, 'getContent does not throw: ' + error.message); }
  t.assert(typeof html === 'string' && html.length > 0, 'getContent returns non-empty HTML');
  t.assert(html.indexOf('disc-condensed-hero') !== -1, 'condensed view uses canonical Discovery hero');
  t.assert(html.indexOf('disc-condensed-stats') !== -1, 'condensed view includes the summary rail');
  t.assert((html.match(/disc-condensed-stat/g) || []).length >= 3, 'condensed view includes three summary metrics');
  t.assert(html.indexOf('disc-condensed-place') !== -1, 'condensed view includes featured place rows');
  t.assert(html.indexOf('disc-plan-btn-condensed') !== -1, 'featured rows preserve the Plan trip action hook');
  t.assert(html.indexOf('discovery-panel-open-full') !== -1, 'condensed view preserves the full-feed CTA');
  t.assert(html.indexOf('30</strong>') !== -1, 'condensed radius reflects the persisted Discovery radius');
  t.assert(html.indexOf('role="button" tabindex="0" data-id="peak-1"') === -1, 'place rows do not create nested button semantics');
  t.assert(html.indexOf('panel.discovery.nearbyExplorer') === -1, 'translation keys are resolved before rendering');
  t.assert(html.indexOf('disc-search-overlay-cancel') !== -1, 'search overlay includes a cancel (✕) button');
  t.assert(html.indexOf('aria-label="Cancel discovery search"') !== -1, 'cancel button carries an accessible name');

  // ── Full-panel UI contract (2026-08): region label, table columns,
  //    bulk-bar wording, sortable headers, group-by re-render ────────────
  const src = fs.readFileSync(path.join(__dirname, 'DiscoveryPanel.mjs'), 'utf8');
  t.assert(src.indexOf("panel-card-region") === -1,
    'grid card region line is removed (user request)');
  t.assert(src.indexOf("<th scope=\"col\">Region</th>") === -1 && src.indexOf("p.region || '—'") === -1,
    'table view no longer renders a Region column');
  t.assert(src.indexOf("'Saved as favourite'") !== -1 || src.indexOf("panel.discovery.colSavedFav") !== -1,
    'table header renames the Saved column to "Saved as favourite"');
  t.assert(src.indexOf('disc-th-sort') !== -1 && src.indexOf('td_disc_table_sort_col') !== -1,
    'table view exposes clickable sortable column headers with persisted state');
  t.assert(src.indexOf("panel.discovery.bulkFavourite', 'Favourite'") !== -1,
    'bulk bar labels the save action "Favourite"');
  t.assert(src.indexOf("panel.discovery.bulkRemoveFav', 'Remove from favourite'") !== -1,
    'bulk bar labels the unsave action "Remove from favourite"');
  t.assert(src.indexOf('disc-ov-groupby') !== -1 && src.indexOf("gbToggle.addEventListener('click'") !== -1 && src.indexOf('mount(slotEl, props);') > src.indexOf('disc-ov-groupby'),
    'group-by toggle persists and re-mounts so the list re-renders flat/grouped');
  t.assert(src.indexOf('_applyGroupBy') === -1,
    'the class-visibility _applyGroupBy hack is gone (group-by is render-level)');

  if (!t.report()) process.exit(1);
}

run();
