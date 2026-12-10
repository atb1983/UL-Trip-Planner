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
    // The panel resolves its home base through window.globalLocationStore
    // (js/utils/GlobalLocationStore.mjs) — the REAL module is injected below
    // so these tests exercise the canonical three-tier lookup (canonical keys
    // → legacy td_home_location fallback) instead of stubbing the seam away.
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
  // Canonical home-location store first — mirrors the shell's ESM include
  // order (index-shell loads GlobalLocationStore.mjs before the panels) and
  // gives the panel a real getHomeLocationFlat() that falls back to the
  // legacy td_home_location key the fixtures seed.
  const storeSrc = fs.readFileSync(path.join(__dirname, '..', 'utils', 'GlobalLocationStore.mjs'), 'utf8');
  vm.runInContext(storeSrc.replace(/^\s*export\s+/gm, ''), sandbox, { filename: 'GlobalLocationStore.mjs' });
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
  t.assert(html.indexOf('panel-condensed') !== -1 && html.indexOf('panel-condensed-header') !== -1, 'condensed view uses canonical Discovery hero');
  t.assert(html.indexOf('panel-mini-stats') !== -1, 'condensed view includes the summary rail');
  t.assert((html.match(/panel-mini-stat/g) || []).length >= 3, 'condensed view includes three summary metrics');
  t.assert(html.indexOf('panel-featured-item') !== -1 && html.indexOf('disc-card-item') !== -1, 'condensed view includes featured place rows');
  t.assert(html.indexOf('disc-plan-btn-condensed') !== -1, 'featured rows preserve the Plan trip action hook');
  t.assert(html.indexOf('discovery-panel-open-full') !== -1, 'condensed view preserves the full-feed CTA');
  // The fixture stores 30 km — a radius picked before the cap. The panel must
  // CLAMP it (user direction 2026-12-10: scan 10 km, not 50, to stay inside the
  // public provider's budget), so the stated reach is 10 km and no wide tiled
  // scan can be sent from a stored value.
  t.assert(/10\s*km/.test(html) && !/30\s*km/.test(html),
    'a stored radius above the cap is clamped to the 10 km scan');
  t.assert(html.indexOf('role="button" tabindex="0" data-id="peak-1"') === -1, 'place rows do not create nested button semantics');
  t.assert(html.indexOf('panel.discovery.nearbyExplorer') === -1, 'translation keys are resolved before rendering');
  // User request 2026-11-12: the full-window scan overlay is gone — the
  // manual scan reports in the bottom-right pill the home-change scan uses.
  t.assert(html.indexOf('disc-search-overlay') === -1,
    'the full-window search overlay is no longer rendered');
  const scanSrc = fs.readFileSync(path.join(__dirname, 'DiscoveryPanel.mjs'), 'utf8');
  t.assert(scanSrc.indexOf("_showBgScanProgress(_discT('panel.discovery.searching'") !== -1
    && scanSrc.indexOf('disc-bg-scan-progress') !== -1,
    'the manual scan reports in the bottom-right progress pill instead');

  // ── Full-panel UI contract (2026-08): region label, table columns,
  //    bulk-bar wording, sortable headers, group-by re-render ────────────
  const src = fs.readFileSync(path.join(__dirname, 'DiscoveryPanel.mjs'), 'utf8');

  // ── Quick filters (user request 2026-11-12): a Filters pill to the RIGHT of
  //    the search, whose menu carries the filters this feed has — distance
  //    against the scan radius, saved state, photo presence. ─────────────
  const tbSrc = src.slice(src.indexOf('function _buildToolbar'), src.indexOf('function _buildCatChips('));
  t.assert(tbSrc.indexOf('id="disc-filter-pill"') !== -1 && tbSrc.indexOf('id="disc-filter-menu"') !== -1,
    'the toolbar ships the quick-filters pill and its menu');
  t.assert(tbSrc.indexOf('<div class="disc-search-wrap">') !== -1
    && tbSrc.lastIndexOf('disc-search-wrap') < tbSrc.lastIndexOf('filterHtml +'),
    'the pill sits to the RIGHT of the search input');
  t.assert((tbSrc.match(/_discFilterItemHtml\('(nearby|saved|photo)'/g) || []).length === 3,
    'the menu offers the three Discovery filters (nearby / saved / photo)');
  t.assert(tbSrc.indexOf('_readDiscoveryRadius()') !== -1,
    'the nearby row shows the live scan radius instead of a second copy of it');
  t.assert(src.indexOf('_applyDiscQuickFilters') !== -1
    && src.indexOf('disc-quick-hidden') !== -1
    && src.indexOf('td_disc_quick_filters') !== -1,
    'one visibility pass + one persisted key drive the quick filters');
  const discCss = fs.readFileSync(path.join(__dirname, 'DiscoveryPanel.css'), 'utf8');
  t.assert(discCss.indexOf('.disc-filter-pill') !== -1
    && discCss.indexOf('.disc-quick-hidden{display:none!important}') !== -1,
    'the pill, its menu and the additive hide class are styled');
  // Offline data-status banners removed by request (condensed offline-available
  // removed; full-panel offline-unavailable hidden).
  t.assert(src.indexOf('Discoveries available offline from this device') === -1,
    'condensed view does not render offline-available status banner');
  t.assert(src.indexOf("'Suggestions unavailable offline'") === -1,
    'full panel does not render offline-unavailable status banner');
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
  // Grouping is render-level and follows the SORT choice (⋯ Sort → Category
  // renders the category headers; A–Z / Nearby render flat). The separate
  // group-by toggle was removed as redundant, so the old pin is replaced by
  // the current contract: the sort is persisted, read back at render time,
  // and drives the grouped/flat branch in both views.
  t.assert(src.indexOf("window.localStorage.getItem('td_disc_sort_order')") !== -1 &&
    src.indexOf("sortOrder !== 'cat'") !== -1 &&
    src.indexOf('disc-group-header') !== -1 && src.indexOf('disc-table-group-row') !== -1,
    'grouping is render-level and driven by the persisted sort (Category = grouped, A–Z/Nearby = flat) in both views');
  t.assert(src.indexOf('_applyGroupBy') === -1,
    'the class-visibility _applyGroupBy hack is gone (group-by is render-level)');

  // Select-all is a bulk control, so it lives in the bulk bar's leading group
  // (with the count), not in the browse toolbar above the grid.
  t.assert(src.indexOf("S.buildBulkBar('disc-bulk'") !== -1 &&
    src.indexOf('for="disc-select-all-cb"') !== -1,
    'select-all is rendered inside the bulk bar');
  const toolbarBlock = src.slice(src.indexOf("'<div class=\"disc-toolbar disc-toolbar-combined\">'"));
  t.assert(toolbarBlock.slice(0, 900).indexOf('disc-select-all-cb') === -1,
    'the browse toolbar no longer carries a second select-all control');
  t.assert(src.indexOf('saveBtn.hidden = count > 0 && savedCount === count') !== -1 &&
    src.indexOf('unsaveBtn.hidden = savedCount === 0') !== -1,
    'bulk bar hides the action that would no-op for the current selection');

  // Radius is the SCAN setting, not a list filter (user request: "do not use
  // the radius button as filter … show all the available and stored discovery
  // locations"). Hiding far rows made the sheet say "9 discovered / 18" over a
  // feed that painted only half of what it stored.
  t.assert(src.indexOf('_applyDiscRadiusFilter') === -1 &&
    src.indexOf('disc-radius-hidden') === -1,
    'the radius never hides stored rows — every discovery is listed and counted');
  t.assert(src.indexOf('var visibleTotal = total;') !== -1,
    'the header counts the whole stored feed, not a radius slice');
  // 0 km is a real distance, not "unknown": with the `p.dist || 999` sentinel
  // every sub-kilometre discovery carried 999 > max and was hidden at ALL
  // radii, so the grid disagreed with the header's "discovered" count and the
  // closest spots could never appear whatever radius was chosen.
  t.assert(src.indexOf('(p.dist || 999)') === -1 &&
    src.indexOf('function _distAttr(p)') !== -1 &&
    (src.match(/_distAttr\(p\)/g) || []).length >= 2,
    'grid cards and table rows pass distance through _distAttr, so 0 km stays 0');
  t.assert(src.indexOf('nextKm > prevKm') !== -1 &&
    src.indexOf("scanBtn.click()") !== -1,
    'a larger radius still re-runs the canonical scan, so new area is actually fetched');

  // In-App Map plugin OFF → the header offers no Map button (user request):
  // the action opens the map, so with the map switched off it could only fail.
  t.assert(loadDiscovery({ plugin_map: 'false' }).DiscoveryPanel.getContent({})
    .indexOf('disc-map-all-btn') === -1,
    'map plugin off: the discovery header renders no Map button');
  t.assert(loadDiscovery({ plugin_map: 'true' }).DiscoveryPanel.getContent({})
    .indexOf('disc-map-all-btn') !== -1,
    'map plugin on: the Map button is still rendered');

  // Selection is not permanent chrome: the checkbox is revealed by hovering
  // the card/row or by keyboard focus, stays visible when checked, and is
  // always visible on touch (no hover state).
  const css = fs.readFileSync(path.join(__dirname, 'DiscoveryPanel.css'), 'utf8');
  t.assert(/\.disc-card \.panel-card-chk\{opacity:0;pointer-events:none\}/.test(css),
    'grid card checkbox is hidden until the card is hovered/focused');
  t.assert(/\.disc-card:hover \.panel-card-chk,[\s\S]*?\.disc-card \.panel-card-chk\.checked\{opacity:1/.test(css),
    'hover, keyboard focus, and checked state reveal the grid checkbox');
  t.assert(/\.disc-row-cb \.panel-card-chk\{[^}]*opacity:0;pointer-events:none\}/.test(css),
    'table row checkbox is hidden until the row is hovered/focused');
  t.assert(/\.panel-bulk-lead\{display:flex;[^}]*gap:10px/.test(css) &&
    /\.panel-bulk-bar \[hidden\]\{display:none\}/.test(css),
    'bulk bar lays out count + select-all on one line and removes hidden actions');
  t.assert(css.indexOf('.disc-search-split{') !== -1 &&
    css.indexOf('border:1px solid rgba(249,115,22,0.45)') !== -1 &&
    css.indexOf('.disc-search-split .disc-hero-add-btn.panel-btn-primary,') !== -1,
    'split search control owns a single outer border (inner buttons carry none)');
  t.assert(src.indexOf('Cached suggestions available') === -1 &&
    src.indexOf('Discoveries available offline from this device') === -1 &&
    src.indexOf("'Suggestions unavailable offline'") === -1,
    'discovery offline/cached data-status banners are not rendered');
  t.assert(src.indexOf("role=\"menu\" aria-label=\"'") !== -1,
    'the overflow menu is named for assistive tech');
  t.assert(/#disc-overflow-popover\{[^}]*min-width:min\(252px/.test(css) &&
    /#disc-overflow-popover \.panel-overflow-section \.panel-overflow-row\{[^}]*grid-auto-flow:column/.test(css),
    'discovery overflow menu gives view/sort chips equal-width cells');
  t.assert(/#disc-overflow-popover \.panel-overflow-chk\[aria-checked="true"\]\{[^}]*rgba\(249,115,22/.test(css) &&
    css.indexOf('#disc-overflow-popover .panel-overflow-action--danger') !== -1,
    'active menu option uses the Discovery accent and destructive action stays separated');
  t.assert(css.indexOf('outline-offset:-3px') !== -1 &&
    css.indexOf('disc-radius-hidden') === -1,
    'focus rings stay visible inside the clipped split control; the radius hide rule is gone');
  t.assert(/@media \(hover: none\)\{\s*\.disc-row-cb \.panel-card-chk\{opacity:1/.test(css),
    'touch devices keep the table checkbox visible (no hover state)');

  // One scan at a time: the header CTA and the background home-change scan
  // (the bottom-right #disc-bg-scan-progress pill) share ONE in-flight flag,
  // and the CTA mirrors it — disabled + aria-busy + spinner label — on start,
  // on settle, and after every re-render.
  t.assert(src.indexOf('function _isScanBusy()') !== -1 &&
    src.indexOf('if (_isScanBusy()) return;') !== -1 &&
    src.indexOf('_bgScanInProgress = true;\n    _syncScanButtonState(_mountedSlotEl);') !== -1 &&
    src.indexOf('_manualScanInProgress = true;') !== -1,
    'the header search and the background scan share one busy flag');
  t.assert(src.indexOf("btn.setAttribute('aria-busy'") !== -1 &&
    src.indexOf('disc-btn-spinner') !== -1 &&
    /function mount\(slotEl, props\) \{\n    _mountedSlotEl = slotEl;/.test(src) &&
    /_syncScanButtonState\(slotEl\);\n\n    \/\/ ── Save\/Unsave buttons/.test(src),
    'the CTA states, and re-states after every mount, that a scan is running');
  t.assert(css.indexOf('.disc-btn-spinner{') !== -1 &&
    /@media \(prefers-reduced-motion:reduce\)\{\.disc-btn-spinner\{animation:none\}\}/.test(css),
    'the busy spinner is animated only when motion is allowed');

  // A home-base change must update the sheet the user is looking at. Two ways
  // this failed (user report: after changing location the panel "says 0/9"):
  // the auto-scan searched a hardcoded 10 km while the header stated 50, and
  // the open panel had already re-mounted from the PRE-scan places, so the new
  // finds never reached the DOM.
  t.assert(/radiusKm: _readDiscoveryRadius\(\)/.test(src) && src.indexOf('radiusKm: 10') === -1,
    'a home change scans the radius the panel states, not a hardcoded 10 km');
  t.assert(/_savePlaces\(mergedResult\.places\);\s*_emitDiscoveryChanged\(\);[\s\S]{0,800}?mount\(_mountedSlotEl, _props\)/.test(src),
    'the home-change scan repaints the mounted panel, so its new spots and count appear without reopening');

  // `destination` is the trip's LABEL, not a point. Both Plan trip buttons used
  // to hand tdSetField a `{lat, lon, name}` object, which was stored verbatim:
  // the designer's auto-name then stringified it and #td-title read
  // "Leisurely Walk to [object Object]" (user report 2026-11). The label now
  // carries the NAME and the numbers go to destinationLat/Lon, which is what
  // RouteUiHelpers and the Conditions card read.
  t.assert(src.indexOf("'destination', {") === -1,
    'Plan trip never stores a point object in the destination label field');
  t.assert(/'destinationName', name[\s\S]{0,240}?'destination', name/.test(src)
    && /'destinationLat', (destLat|lat)/.test(src)
    && /'destinationLon', (destLon|lon)/.test(src),
    'Plan trip writes the place NAME as the destination label and its coordinates to destinationLat/Lon');

  if (!t.report()) process.exit(1);
}

run();
