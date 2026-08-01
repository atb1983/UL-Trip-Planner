/**
 * GearCloset2Panel — NEW gear closet panel with visual form, wand, sliders, etc.
 * =============================================================================
 * Adapted from test-gear-closet-standalone.html (2026-07-30).
 * Supports 3 views: 'condensed' (default summary), 'full' (expanded workspace), 'form' (add/edit).
 * Follows the exact same mount/bindEvents IIFE pattern as GearClosetPanel.
 *
 * NO import statements — GAS include-pipeline gotcha.
 */

(function () {
  'use strict';

  /* ═══════════════════════════════════════════════════════════════
     HELPERS
     ═══════════════════════════════════════════════════════════════ */
  function _esc(s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;'); }

  var CAT_ICONS = { 'Active Layer (Moving) 🏃': '🧥', 'Carry (Stops / Static) ⛺': '⛺', 'Shell 🛡️': '🛡️', 'Bottoms 👖': '👖', 'Socks 🧦': '🧦', 'Shoes 👟': '👟', 'Gloves 🧤': '🧤', 'Accessories': '🧢', 'Dog Gear 🐕': '🐕', 'Others': '📦' };
  var REAL_CATS = ['Active Layer (Moving) 🏃', 'Carry (Stops / Static) ⛺', 'Shell 🛡️', 'Bottoms 👖', 'Socks 🧦', 'Shoes 👟', 'Gloves 🧤', 'Accessories', 'Dog Gear 🐕', 'Others'];
  function _ico(cat) { return CAT_ICONS[(cat || '').trim()] || '📦'; }
  function _fmtWt(g) { if (g == null || !isFinite(g)) return '0 g'; if (g >= 1000) return (g / 1000).toFixed(1) + ' kg'; return Math.round(g) + ' g'; }
  function _fmtCardWt(g) { if (g == null || !isFinite(g)) return '0<span class="unit">g</span>'; if (g >= 1000) return (g / 1000).toFixed(1) + '<span class="unit">kg</span>'; return Math.round(g) + '<span class="unit">g</span>'; }
  var WT_LABELS = { 0: 'Carry', 1: 'Worn', 2: 'Consumed' };
  var PRESET_TAGS = ['#ultralight', '#dcf', '#shelter', '#insulation', '#cooking', '#sleep', '#clothing', '#baselayer', '#outerwear', '#rain', '#wind', '#protection', '#hydration', '#filtration', '#essentials', '#nutrition', '#food', '#electronics', '#safety', '#navigation', '#luxury', '#kitchen', '#container', '#pad', '#bottoms', '#socks', '#extremities', '#accessories', '#footwear', '#shoes', '#stove', '#firstaid', '#dog', '#titanium', '#trekkingpole', '#hiking', '#cycling', '#running', '#walking'];

  function _readItems() {
    if (typeof window === 'undefined') return [];
    if (window.cachedGearItems && Array.isArray(window.cachedGearItems) && window.cachedGearItems.length > 0) return window.cachedGearItems;
    try { var repo = window.GearRepository; if (repo && typeof repo.getAll === 'function') { var all = repo.getAll(); if (Array.isArray(all) && all.length > 0) return all; } } catch (_) {}
    try { var raw = window.localStorage && (window.localStorage.getItem('td_gear_closet') || window.localStorage.getItem('trip_dialed_master_gear_cache')); if (raw) { var p = JSON.parse(raw); if (Array.isArray(p) && p.length > 0) return p; } } catch (_) {}
    return [];
  }

  function _getAllSuggestions(formTags) {
    var set = {};
    for (var i = 0; i < PRESET_TAGS.length; i++) { var t = PRESET_TAGS[i]; if (formTags.indexOf(t) === -1) set[t] = true; }
    var items = _readItems();
    for (var j = 0; j < items.length; j++) { var tags = items[j].tags || []; for (var k = 0; k < tags.length; k++) { var tg = tags[k]; if (tg && formTags.indexOf(tg) === -1) set[tg] = true; } }
    return Object.keys(set);
  }

  /* ═══════════════════════════════════════════════════════════════
     COMPUTED STATS
     ═══════════════════════════════════════════════════════════════ */
  function _compute(items) {
    var totalItems = items.length, packWeight = 0, wornWeight = 0, consumableWeight = 0;
    var categories = {}, categoryWeight = {};
    for (var i = 0; i < items.length; i++) {
      var it = items[i], w = (typeof it.weight === 'number' && isFinite(it.weight)) ? it.weight : 0;
      var cat = (it.category || 'Others').toString().trim();
      categories[cat] = (categories[cat] || 0) + 1;
      var isW = it.isWorn === true || (typeof it.markedAsWeightType === 'number' && it.markedAsWeightType === 1) || (typeof it.weightType === 'number' && it.weightType === 1);
      var isC = it.isConsumable === true || (typeof it.markedAsWeightType === 'number' && it.markedAsWeightType === 2) || (typeof it.weightType === 'number' && it.weightType === 2);
      if (isW) wornWeight += w; else if (isC) consumableWeight += w; else { packWeight += w; categoryWeight[cat] = (categoryWeight[cat] || 0) + w; }
    }
    var totalWeight = packWeight + wornWeight + consumableWeight;
    var basePct = totalWeight > 0 ? Math.round((packWeight / totalWeight) * 100) : 0;
    var wornPct = totalWeight > 0 ? Math.round((wornWeight / totalWeight) * 100) : 0;
    var catList = Object.keys(categories).sort(function (a, b) { return categories[b] - categories[a]; });
    var catByWeight = Object.keys(categoryWeight).sort(function (a, b) { return categoryWeight[b] - categoryWeight[a]; });
    var heaviest = items.slice().filter(function (x) { return typeof x.weight === 'number' && isFinite(x.weight) && x.weight > 0; }).sort(function (a, b) { return b.weight - a.weight; }).slice(0, 3);
    return { totalItems: totalItems, packWeight: packWeight, wornWeight: wornWeight, consumableWeight: consumableWeight, totalWeight: totalWeight, basePct: basePct, wornPct: wornPct, categories: categories, categoryWeight: categoryWeight, catList: catList, catByWeight: catByWeight, heaviest: heaviest };
  }

  /* ═══════════════════════════════════════════════════════════════
     PANEL STATE
     ═══════════════════════════════════════════════════════════════ */
  var _slotEl = null;
  var _formTags = [];
  var _mounted = false;
  var _panelState = { view: 'condensed', editingIdx: -1, sortKey: 'name', isGridView: true, chipActive: 'all' }; // 'condensed' | 'full' | 'form'

  /* ═══════════════════════════════════════════════════════════════
     HTML BUILDERS
     ═══════════════════════════════════════════════════════════════ */

  function _buildHero(items, s, extraButtons) {
    var selIndicator = items.length > 0 ? '<span class="gc2-hero-stat" id="gc2-sel-indicator" style="display:none;">✅ <span class="num" id="gc2-sel-count">0</span> selected</span>' : '';
    var h = '<div class="gc2-hero"><div class="gc2-hero-ico">📦</div><div class="gc2-hero-body"><div class="gc2-hero-title">Gear Closet 2</div><div class="gc2-hero-stats"><span class="gc2-hero-stat">🎒 <span class="num">' + s.totalItems + '</span> items</span><span class="gc2-hero-stat">⚖️ <span class="num">' + _fmtWt(s.totalWeight) + '</span> total</span>' + (s.totalItems > 0 ? '<span class="gc2-hero-stat">📦 <span class="num">' + (s.packWeight / 1000).toFixed(1) + '</span> kg base</span>' : '') + selIndicator + '</div></div><div class="gc2-hero-actions">';
    // Always show Add Item
    h += '<button class="gc2-btn gc2-btn--primary gc2-add-item-btn" type="button">➕ Add Item</button>';
    // Overflow menu for all non-form views when items exist
    if (s.totalItems > 0) {
      h += '<div class="gc2-ov-pos"><button class="gc2-ov-btn gc2-ov-trigger" type="button" title="Options">⋯</button><div class="gc2-ov-popover gc2-ov-popover-menu" role="menu" hidden>';
      h += '<div class="gc2-ov-section"><div class="gc2-ov-section-label">View</div><div class="gc2-ov-row"><button class="gc2-ov-chk gc2-ov-view-grid" role="menuitemradio" aria-checked="' + (_panelState.isGridView ? 'true' : 'false') + '">▦ Grid</button><button class="gc2-ov-chk gc2-ov-view-table" role="menuitemradio" aria-checked="' + (_panelState.isGridView ? 'false' : 'true') + '">☰ Table</button></div></div>';
      h += '<div class="gc2-ov-section"><div class="gc2-ov-section-label">Sort by</div><div class="gc2-ov-row"><button class="gc2-ov-chk gc2-sort-name" role="menuitemradio" aria-checked="' + (_panelState.sortKey === 'name' ? 'true' : 'false') + '">🔤 Name</button><button class="gc2-ov-chk gc2-sort-weight" role="menuitemradio" aria-checked="' + (_panelState.sortKey === 'weight' ? 'true' : 'false') + '">⚖️ Weight</button><button class="gc2-ov-chk gc2-sort-cat" role="menuitemradio" aria-checked="' + (_panelState.sortKey === 'cat' ? 'true' : 'false') + '">📂 Category</button></div></div>';
      h += '<div class="gc2-ov-divider"></div>';
      h += '<button class="gc2-ov-action gc2-ov-import" role="menuitem">📥 Import CSV</button>';
      h += '<button class="gc2-ov-action gc2-ov-export" role="menuitem">📤 Export CSV</button>';
      h += '<button class="gc2-ov-action gc2-ov-defaults" role="menuitem">✨ Load Defaults</button>';
      h += '<button class="gc2-ov-action gc2-ov-refresh" role="menuitem">🔄 Refresh</button>';
      h += '<button class="gc2-ov-action gc2-ov-clear" role="menuitem">🗑 Clear All</button>';
      h += '</div></div>';
    }
    h += '</div></div>';
    return h;
  }

  function _buildCondensedHtml(items, s) {
    var h = _buildHero(items, s);

    // Donut
    var ulBadge = s.packWeight < 4500 ? '<span class="gc2-badge gc2-badge--super">🟢 Super Ultralight</span>' : (s.packWeight < 9000 ? '<span class="gc2-badge gc2-badge--light">🟡 Lightweight</span>' : '<span class="gc2-badge gc2-badge--heavy">🔴 Traditional</span>');
    h += '<div class="gc2-donut-card"><div class="gc2-donut-ring" style="background:conic-gradient(var(--accent, #06b6d4) 0% ' + s.basePct + '%, var(--accent-purple, #a78bfa) ' + s.basePct + '% ' + (s.basePct + s.wornPct) + '%, var(--warning, #f59e0b) ' + (s.basePct + s.wornPct) + '% 100%);"><div class="gc2-donut-center"><div class="gc2-donut-val">' + (s.packWeight / 1000).toFixed(2) + '</div><div class="gc2-donut-label">kg base</div></div></div><div class="gc2-donut-body"><div class="gc2-donut-title">' + s.totalItems + ' items in closet</div><div class="gc2-donut-sub">Base ' + _fmtWt(s.packWeight) + ' · Worn ' + _fmtWt(s.wornWeight) + ' · Consum. ' + _fmtWt(s.consumableWeight) + '</div><div class="gc2-donut-badges">' + ulBadge + '<span class="gc2-badge gc2-badge--cat">' + s.catList.length + ' categories</span></div></div></div>';

    // Category bars
    if (s.catByWeight.length) {
      h += '<div class="gc2-bars-sect"><div class="gc2-bars-header"><span>📊 Category Weight Breakdown</span><span class="total">' + _fmtWt(s.packWeight) + ' total base</span></div>';
      var maxCW = s.categoryWeight[s.catByWeight[0]] || 1;
      for (var j = 0; j < Math.min(s.catByWeight.length, 6); j++) {
        var c = s.catByWeight[j], pct = Math.round((s.categoryWeight[c] / maxCW) * 100);
        h += '<div class="gc2-bars-row"><span class="gc2-bars-label">' + _ico(c) + ' ' + _esc(c) + '</span><div class="gc2-bars-track"><div class="gc2-bars-fill" style="width:' + pct + '%"></div></div><span class="gc2-bars-val">' + _fmtWt(s.categoryWeight[c]) + '</span></div>';
      }
      h += '</div>';
    }

    // Top 3 Heaviest
    if (s.heaviest.length) {
      var RANKS = ['gold', 'silver', 'bronze'];
      h += '<div class="gc2-heavy-sect"><div class="gc2-heavy-header"><span>⚖️ Top 3 Heaviest Gear Items</span></div>';
      for (var hi = 0; hi < s.heaviest.length; hi++) {
        var hv = s.heaviest[hi], hpct = s.packWeight > 0 ? Math.round((hv.weight / s.packWeight) * 100) : 0;
        h += '<div class="gc2-heavy-row"><div class="gc2-heavy-rank ' + RANKS[hi] + '">' + (hi + 1) + '</div><div class="gc2-heavy-left"><span class="gc2-heavy-ico">' + _ico(hv.category) + '</span><div class="gc2-heavy-body"><div class="gc2-heavy-name">' + _esc(hv.name || hv.displayName || 'Item') + '</div><div class="gc2-heavy-sub">' + _esc(hv.brand || hv.category || 'Gear') + ' · <span class="pct">' + hpct + '%</span> of pack</div></div></div><span class="gc2-heavy-wt">' + _fmtWt(hv.weight) + '</span></div>';
      }
      h += '</div>';
    }

    // Condensed table
    h += '<div class="gc2-cond-table-sect pp-right"><div class="gc2-cond-table-title"><span>Gear Items (' + s.totalItems + ')</span></div><table class="gc2-cond-table"><thead><tr><th>Item</th><th>Category</th><th >Weight</th></tr></thead><tbody>';
    for (var p = 0; p < Math.min(items.length, 8); p++) {
      var pi = items[p], pw = (typeof pi.weight === 'number' && isFinite(pi.weight)) ? pi.weight : 0;
      h += '<tr class="gc2-cond-tr" data-idx="' + p + '"><td class="gc2-ctd-name">' + _ico(pi.category) + ' ' + _esc(pi.name || pi.displayName || 'Item') + '</td><td class="gc2-ctd-cat">' + _esc(pi.category || 'Others') + '</td><td class="gc2-ctd-wt">' + _fmtWt(pw) + '</td></tr>';
    }
    h += '</tbody></table></div>';

    // Open Full View button
    h += '<div style="padding:0 18px 16px;text-align:center;"><button class="gc2-btn gc2-open-full-btn" style="width:100%;justify-content:center;" type="button">📋 Open Full Closet (' + s.totalItems + ' items)</button></div>';

    return h;
  }

  function _buildFullHtml(items, s) {
    var h = _buildHero(items, s);

    // Search bar
    h += '<div class="gc2-search-wrap"><span class="search-ico" aria-hidden="true">🔍</span><input type="text" id="gc2-search" placeholder="Search gear by name, brand, or category…"><button type="button" class="gc2-search-clear" id="gc2-search-clear" hidden>✕ Clear</button></div>';

    // Category chips (only canonical categories from REAL_CATS)
    var chipCats = s.catList.filter(function (c) { return REAL_CATS.indexOf(c) >= 0; });
    if (chipCats.length) {
      h += '<div class="gc2-chips" id="gc2-cat-chips"><button type="button" class="gc2-chip active" data-cat="all">All Items (' + s.totalItems + ')</button>';
      for (var k = 0; k < chipCats.length; k++) {
        var cn = chipCats[k];
        h += '<button type="button" class="gc2-chip" data-cat="' + _esc(cn) + '">' + _ico(cn) + ' ' + _esc(cn) + ' (' + s.categories[cn] + ')</button>';
      }
      h += '</div>';
    }

    // Analytics (stats + donut + top categories)
    h += '<div class="gc2-analytics">';
    h += '<div class="gc2-analytics-stats"><div class="gc2-analytics-stat"><span class="ico">🎒</span><span class="num">' + s.totalItems + '</span><span class="lbl">items</span></div><div class="gc2-analytics-stat"><span class="ico">⚖️</span><span class="num">' + _fmtWt(s.totalWeight) + '</span><span class="lbl">total</span></div><div class="gc2-analytics-stat"><span class="ico">📦</span><span class="num">' + _fmtWt(s.packWeight) + '</span><span class="lbl">carry</span></div><div class="gc2-analytics-stat"><span class="ico">👕</span><span class="num">' + _fmtWt(s.wornWeight) + '</span><span class="lbl">worn</span></div></div>';
    h += '<div class="gc2-analytics-donut-card"><div class="gc2-analytics-donut-ring" style="background:conic-gradient(var(--accent, #06b6d4) 0% ' + s.basePct + '%, var(--accent-purple, #a78bfa) ' + s.basePct + '% ' + (s.basePct + s.wornPct) + '%, var(--warning, #f59e0b) ' + (s.basePct + s.wornPct) + '% 100%);"><div class="gc2-analytics-donut-center"><div class="gc2-analytics-donut-val">' + (s.packWeight / 1000).toFixed(2) + '</div><div class="gc2-analytics-donut-label">kg base</div></div></div><div class="gc2-analytics-donut-body"><div class="gc2-analytics-donut-title">Weight split</div><div class="gc2-analytics-donut-sub">Carry · Worn · Consumed</div></div></div>';
    h += '<div class="gc2-analytics-card"><div class="gc2-analytics-hdr">Top Categories</div>';
    var mx2 = s.categoryWeight[s.catByWeight[0]] || 1;
    for (var j2 = 0; j2 < Math.min(s.catByWeight.length, 4); j2++) { var c2 = s.catByWeight[j2]; h += '<div class="gc2-analytics-bar-row"><span class="gc2-analytics-bar-label">' + _ico(c2) + ' ' + _esc(c2) + '</span><div class="gc2-analytics-bar-track"><div class="gc2-analytics-bar-fill" style="width:' + Math.round(s.categoryWeight[c2] / mx2 * 100) + '%"></div></div><span class="gc2-analytics-bar-val">' + _fmtWt(s.categoryWeight[c2]) + '</span></div>'; }
    h += '</div></div>';

    // Sticky bulk bar
    h += '<div class="gc2-bulk-bar" id="gc2-bulk-bar"><span>Bulk · </span><span class="bulk-count" id="gc2-bulk-count">0</span> selected<span class="bulk-wt" id="gc2-bulk-wt"></span><button type="button" class="gc2-btn gc2-bulk-delete" style="margin-left:auto;">🗑 Delete</button></div>';

    // Grid cards
    h += '<div id="gc2-view-grid" class="gc2-grid">';
    for (var g = 0; g < items.length; g++) {
      var git = items[g], giw = (typeof git.weight === 'number' && isFinite(git.weight)) ? git.weight : 0;
      var gwt = git.weightType != null ? git.weightType : (git.markedAsWeightType != null ? git.markedAsWeightType : 0);
      var gisW = git.isWorn === true || gwt === 1;
      var gisC = git.isConsumable === true || gwt === 2;
      var gtype = gisW ? 'Worn' : (gisC ? 'Consumable' : 'Base Pack');
      var gtypeCls = gisW ? 'worn' : (gisC ? 'cons' : 'base');
      h += '<div class="gc2-card" data-idx="' + g + '" data-cat="' + _esc(git.category || 'Others') + '" data-name="' + _esc(git.name || git.displayName || '') + '" data-weight="' + giw + '" data-cat-val="' + _esc(git.category || 'Others') + '" data-name-val="' + _esc((git.name || git.displayName || '').toLowerCase()) + '">'
        + '<div class="gc2-card-top"><input type="checkbox" class="gc2-card-checkbox gc2-item-checkbox" data-idx="' + g + '"><div class="gc2-card-ico-wrap" aria-hidden="true">' + _ico(git.category) + '</div>'
        + '<div class="gc2-card-body"><div class="gc2-card-name">' + _esc(git.name || git.displayName || 'Item') + '</div>'
        + '<div class="gc2-card-brand">' + _esc(git.brand || git.category || 'Gear') + '</div></div></div>'
        + '<div class="gc2-card-footer"><span class="gc2-card-wt">' + _fmtCardWt(giw) + '</span>'
        + '<div class="gc2-card-actions"><span class="gc2-card-type ' + gtypeCls + '">' + gtype + '</span>'
        + '<button type="button" class="gc2-card-edit gc2-edit-item-btn" data-idx="' + g + '">✏️</button></div></div></div>';
    }
    h += '</div>';

    // Table view (hidden by default if grid is active)
    h += '<div id="gc2-view-table" style="' + (_panelState.isGridView ? 'display:none;' : '') + 'overflow-x:auto;"><table class="gc2-table"><thead><tr><th><input type="checkbox" id="gc2-select-all" class="gc2-item-checkbox" title="Select All"></th><th>Item / Model</th><th>Brand</th><th>Category</th><th>Weight</th><th>Type</th></tr></thead><tbody>';
    for (var m = 0; m < items.length; m++) {
      var mit = items[m], miw = (typeof mit.weight === 'number' && isFinite(mit.weight)) ? mit.weight : 0;
      var mwt = mit.weightType != null ? mit.weightType : (mit.markedAsWeightType != null ? mit.markedAsWeightType : 0);
      var misW = mit.isWorn === true || mwt === 1, misC = mit.isConsumable === true || mwt === 2;
      var mtype = misW ? 'Worn' : (misC ? 'Consumable' : 'Base Pack');
      var mtypeCls = misW ? 'gc2-type-worn' : (misC ? 'gc2-type-cons' : 'gc2-type-base');
      h += '<tr class="gc2-table-row" data-cat="' + _esc(mit.category || 'Others') + '" data-name="' + _esc((mit.name || mit.displayName || '').toLowerCase()) + '" data-weight="' + miw + '" data-cat-val="' + _esc(mit.category || 'Others') + '" data-name-val="' + _esc((mit.name || mit.displayName || '').toLowerCase()) + '"><td><input type="checkbox" class="gc2-item-checkbox" data-idx="' + m + '"></td>'
        + '<td class="gc2-td-name pp-pointer" >' + _ico(mit.category) + ' ' + _esc(mit.name || mit.displayName || 'Item') + '</td>'
        + '<td>' + _esc(mit.brand || '—') + '</td><td class="gc2-td-cat">' + _esc(mit.category || 'Others') + '</td>'
        + '<td class="gc2-td-wt">' + _fmtWt(miw) + '</td><td><span class="gc2-table-type-badge ' + mtypeCls + '">' + mtype + '</span></td></tr>';
    }
    h += '</tbody></table></div>';

    // Show more (if > 30)
    if (items.length > 30) {
      h += '<button type="button" class="gc2-show-more" id="gc2-show-more">↓ Show More · ' + (items.length - 30) + ' remaining</button>';
    }

    // Close Full View button
    h += '<div style="padding:0 20px 18px;text-align:center;"><button class="gc2-btn gc2-close-full-btn" style="width:100%;justify-content:center;" type="button">⬆ Close Full Closet</button></div>';

    return h;
  }

  function _buildHtml() {
    var items = _readItems();
    var s = _compute(items);

    if (_panelState.view === 'form') {
      return _buildFormHtml(items, _panelState.editingIdx);
    }

    if (s.totalItems === 0) {
      var h = _buildHero(items, s);
      h += '<div class="gc2-empty"><div class="gc2-empty-ico">📦</div><strong class="gc2-empty-title">Your Gear Closet is empty</strong><p class="gc2-empty-desc">Start building your ultralight gear library. Add items manually, import a CSV, or load pre-populated defaults.</p><div class="gc2-empty-actions"><button type="button" class="gc2-btn gc2-btn--primary gc2-add-item-btn">➕ Add New Item</button><div class="gc2-empty-actions-row"><button type="button" class="gc2-btn gc2-ov-import">📥 Import CSV</button><button type="button" class="gc2-btn gc2-ov-defaults">✨ Load Defaults</button></div></div></div>';
      return h;
    }

    if (_panelState.view === 'full') return _buildFullHtml(items, s);
    return _buildCondensedHtml(items, s);
  }

  /* ═══════════════════════════════════════════════════════════════
     FORM HTML BUILDER
     ═══════════════════════════════════════════════════════════════ */
  function _buildFormHtml(items, idx) {
    var ei = idx >= 0 && idx < items.length ? items[idx] : null;
    var isEdit = !!ei;
    var wt = (ei ? ei.weightType : 0) || 0;
    var curCat = (ei ? ei.category : 'Others') || 'Others';
    var curWt = ei ? (ei.weight || 0) : 0;
    var curQty = ei ? (ei.quantity || 1) : 1;
    var curTemp = ei ? (ei.bestForTemp || 'any') : 'any';
    var curAct = ei ? (ei.bestForActivity || 'any') : 'any';
    var tempOpts = [{ v: 'any', l: '🌍 Any temperature' }, { v: 'range0_2', l: '❄️ Below freezing' }, { v: 'range2_8', l: '🌡️ Cool (2-8°C)' }, { v: 'range8_12', l: '☀️ Mild (8-12°C)' }, { v: 'range12_99', l: '🔥 Warm (>12°C)' }];
    var actOpts = [{ v: 'any', l: '🌍 Any activity' }, { v: 'Walk 🚶', l: 'Walk 🚶' }, { v: 'Hiking 🏔️', l: 'Hiking 🏔️' }, { v: 'Cycling 🚴', l: 'Cycling 🚴' }, { v: 'Running 🏃', l: 'Running 🏃' }];

    var h = '<div class="pad gc2-form"><div class="gc2-form-hdr"><div class="gc2-form-ico">' + (isEdit ? '✏️' : '➕') + '</div><div><div class="gc2-form-title">' + (isEdit ? 'Edit Gear Item' : 'Add New Gear Item') + '</div><div class="gc2-form-sub">' + (isEdit ? 'Update the details below' : 'Fill in the details to expand your gear closet') + '</div></div></div>';

    // Live card preview
    h += '<div class="gc2-live-card" id="gc2-live-card"><div class="gc2-live-card-label">👁️ Live preview</div><div class="gc2-card-top"><div class="gc2-card-ico-wrap" id="gc2-live-ico">📦</div><div class="gc2-card-body"><div class="gc2-card-name"><span class="gc2-live-placeholder" id="gc2-live-name">Item name</span></div><div class="gc2-card-brand" id="gc2-live-brand">Brand · Category</div></div></div><div class="gc2-card-footer"><span class="gc2-card-wt" id="gc2-live-wt">0<span class="unit">g</span></span><span class="gc2-card-type base" id="gc2-live-type">Carry</span></div></div>';

    // Name + Wand
    h += '<div class="gc2-fld pp-flex"><div class="gc2-fld-label"><span>🏷️ Name</span><span class="req">*</span></div><div style="display:flex;gap:6px;"><input type="text" class="gc2-input" id="gc2-form-name" placeholder="e.g. Therm-a-Rest NeoAir XLite" value="' + _esc(ei ? ei.name : '') + '" oninput="window.GearCloset2Panel._updateCardPreview()" ><button type="button" class="gc2-wand-btn" id="gc2-wand-btn" title="🪄 Auto-detect category, weight type, temp & tags from name">🪄</button></div></div>';

    // Brand + Nickname
    h += '<div class="gc2-fld-row"><div class="gc2-fld"><div class="gc2-fld-label">🏭 Brand</div><input type="text" class="gc2-input" id="gc2-form-brand" placeholder="e.g. Therm-a-Rest" value="' + _esc(ei ? (ei.brand || '') : '') + '" oninput="window.GearCloset2Panel._updateCardPreview()"></div><div class="gc2-fld"><div class="gc2-fld-label">✨ Nickname</div><input type="text" class="gc2-input" id="gc2-form-display" placeholder="e.g. My Favourite Tent" value="' + _esc(ei ? (ei.displayName || '') : '') + '"></div></div>';

    // Weight + Quantity sliders
    h += '<div class="gc2-fld-row"><div class="gc2-fld"><div class="gc2-fld-label">⚖️ Weight</div><div class="gc2-slider-wrap"><input type="range" id="gc2-form-weight" min="0" max="3000" value="' + curWt + '" step="5" oninput="window.GearCloset2Panel._updateWtSlider()" style="--pct:' + Math.round(curWt / 3000 * 100) + '%"><span class="gc2-slider-val" id="gc2-wt-val">' + _fmtWt(curWt) + '</span></div><div class="gc2-slider-presets"><button type="button" class="gc2-slider-preset" onclick="window.GearCloset2Panel._setWtSlider(50)">50g</button><button type="button" class="gc2-slider-preset" onclick="window.GearCloset2Panel._setWtSlider(100)">100g</button><button type="button" class="gc2-slider-preset" onclick="window.GearCloset2Panel._setWtSlider(200)">200g</button><button type="button" class="gc2-slider-preset" onclick="window.GearCloset2Panel._setWtSlider(500)">500g</button><button type="button" class="gc2-slider-preset" onclick="window.GearCloset2Panel._setWtSlider(1000)">1kg</button><button type="button" class="gc2-slider-preset" onclick="window.GearCloset2Panel._setWtSlider(2000)">2kg</button></div></div><div class="gc2-fld" style="flex:0 0 140px;"><div class="gc2-fld-label">🔢 Quantity</div><div class="gc2-slider-wrap"><input type="range" id="gc2-form-qty" min="1" max="10" value="' + curQty + '" step="1" oninput="window.GearCloset2Panel._updateQtySlider()" style="--pct:' + Math.round((curQty - 1) / 9 * 100) + '%"><span class="gc2-slider-val" id="gc2-qty-val" style="min-width:28px;font-size:18px;">' + curQty + '</span></div><div style="display:flex;gap:4px;margin-top:6px;"><button type="button" class="gc2-slider-preset" onclick="window.GearCloset2Panel._setQtySlider(1)">1</button><button type="button" class="gc2-slider-preset" onclick="window.GearCloset2Panel._setQtySlider(2)">2</button><button type="button" class="gc2-slider-preset" onclick="window.GearCloset2Panel._setQtySlider(3)">3</button><button type="button" class="gc2-slider-preset" onclick="window.GearCloset2Panel._setQtySlider(5)">5</button><button type="button" class="gc2-slider-preset" onclick="window.GearCloset2Panel._setQtySlider(10)">10</button></div></div></div>';

    // Weight type
    h += '<div class="gc2-fld"><div class="gc2-fld-label">⚙️ Counts As</div><div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:6px;"><button type="button" class="gc2-wt-btn' + (wt === 0 ? ' active' : '') + '" data-wt="0" onclick="window.GearCloset2Panel._selectWt(0);window.GearCloset2Panel._updateCardPreview();">🎒 Carry</button><button type="button" class="gc2-wt-btn' + (wt === 1 ? ' active' : '') + '" data-wt="1" onclick="window.GearCloset2Panel._selectWt(1);window.GearCloset2Panel._updateCardPreview();">👕 Worn</button><button type="button" class="gc2-wt-btn' + (wt === 2 ? ' active' : '') + '" data-wt="2" onclick="window.GearCloset2Panel._selectWt(2);window.GearCloset2Panel._updateCardPreview();">🍏 Consumed</button></div><input type="hidden" id="gc2-form-wt" value="' + wt + '"></div>';

    // Category popover
    h += '<div class="gc2-fld pp-relative" ><div class="gc2-fld-label">📂 Category</div><button type="button" class="gc2-pill" id="gc2-cat-pill" onclick="window.GearCloset2Panel._togglePopover(\'cat\')"><span id="gc2-cat-label">' + _esc(curCat) + '</span><span class="chevron">▾</span></button><div class="gc2-popover" id="gc2-cat-pop">';
    for (var ci = 0; ci < REAL_CATS.length; ci++) { var c = REAL_CATS[ci]; h += '<button type="button" class="gc2-popover-item' + (curCat === c ? ' selected' : '') + '" onclick="window.GearCloset2Panel._selectCat(\'' + _esc(c) + '\')">' + _ico(c) + ' ' + _esc(c) + '</button>'; }
    h += '</div></div>';

    // Temp + Activity
    var curTempLabel = (tempOpts.find(function (t) { return t.v === curTemp; }) || tempOpts[0]).l;
    h += '<div class="gc2-fld-row pp-relative"><div class="gc2-fld" ><div class="gc2-fld-label">🌡️ Best for Temp</div><button type="button" class="gc2-pill" id="gc2-temp-pill" onclick="window.GearCloset2Panel._togglePopover(\'temp\')"><span id="gc2-temp-label">' + _esc(curTempLabel) + '</span><span class="chevron">▾</span></button><div class="gc2-popover" id="gc2-temp-pop">';
    for (var ti = 0; ti < tempOpts.length; ti++) { var t = tempOpts[ti]; h += '<button type="button" class="gc2-popover-item' + (curTemp === t.v ? ' selected' : '') + '" onclick="window.GearCloset2Panel._selectTemp(\'' + t.v + '\',\'' + _esc(t.l) + '\')">' + _esc(t.l) + '</button>'; }
    h += '</div><input type="hidden" id="gc2-form-temp" value="' + _esc(curTemp) + '"></div><div class="gc2-fld pp-relative" ><div class="gc2-fld-label">🏃 Best for Activity</div><button type="button" class="gc2-pill" id="gc2-act-pill" onclick="window.GearCloset2Panel._togglePopover(\'act\')"><span id="gc2-act-label">' + _esc((actOpts.find(function (a) { return a.v === curAct; }) || actOpts[0]).l) + '</span><span class="chevron">▾</span></button><div class="gc2-popover" id="gc2-act-pop">';
    for (var ai = 0; ai < actOpts.length; ai++) { var a = actOpts[ai]; h += '<button type="button" class="gc2-popover-item' + (curAct === a.v ? ' selected' : '') + '" onclick="window.GearCloset2Panel._selectAct(\'' + a.v + '\',\'' + _esc(a.l) + '\')">' + _esc(a.l) + '</button>'; }
    h += '</div><input type="hidden" id="gc2-form-act" value="' + _esc(curAct) + '"></div></div>';

    // Image URL
    h += '<div class="gc2-fld"><div class="gc2-fld-label">🖼️ Image URL</div><input type="text" class="gc2-input" id="gc2-form-img" placeholder="https://..." value="' + _esc(ei ? (ei.imgUrl || '') : '') + '" oninput="window.GearCloset2Panel._updateImgPreview()"><div class="gc2-img-preview" id="gc2-img-preview"><span class="placeholder">🖼️</span></div></div>';

    // Tags
    h += '<div class="gc2-fld pp-flex"><div class="gc2-fld-label">🏷️ Tags</div><div style="display:flex;gap:6px;"><input type="text" class="gc2-input" id="gc2-form-tags-input" placeholder="Type to search or add tags..." onkeydown="window.GearCloset2Panel._handleTagKey(event)" oninput="window.GearCloset2Panel._filterSuggestions()" ><button type="button" class="gc2-btn" onclick="window.GearCloset2Panel._addTagFromInput()">+ Add</button></div><div class="gc2-tags-wrap" id="gc2-tags-display"></div><div class="gc2-tag-suggestions" id="gc2-tag-suggestions"></div></div>';

    // Description
    h += '<div class="gc2-fld"><div class="gc2-fld-label">📝 Description</div><textarea class="gc2-input" id="gc2-form-desc" placeholder="Notes, materials, conditions..." style="min-height:64px;resize:vertical;">' + _esc(ei ? (ei.desc || '') : '') + '</textarea></div>';

    // Actions
    h += '<div class="gc2-form-actions"><button class="gc2-form-btn gc2-form-btn--ghost" onclick="window.GearCloset2Panel._cancelForm()">Cancel</button>' + (isEdit ? '<button class="gc2-form-btn gc2-form-btn--danger" onclick="window.GearCloset2Panel._deleteItem(' + idx + ')">🗑 Delete</button>' : '') + '<button class="gc2-form-btn gc2-form-btn--primary" onclick="window.GearCloset2Panel._saveForm(' + (isEdit ? idx : -1) + ')">' + (isEdit ? '💾 Save Changes' : '➕ Add to Closet') + '</button></div>';

    return h;
  }

  /* ═══════════════════════════════════════════════════════════════
     MOUNT
     ═══════════════════════════════════════════════════════════════ */
  function mount(slotEl) {
    if (!slotEl) return;
    _slotEl = slotEl;
    if (!_mounted) {
      _panelState.view = 'condensed';
      _panelState.editingIdx = -1;
      _panelState.sortKey = 'name';
      _panelState.isGridView = true;
      _panelState.chipActive = 'all';
      _mounted = true;
    }
    slotEl.innerHTML = '<div class="gc2-condensed">' + _buildHtml() + '</div>';
    bindEvents(slotEl);

    // Fetch in background
    var updateWithItems = function (items) {
      if (Array.isArray(items) && items.length > 0) {
        window.cachedGearItems = items;
        try { if (window.localStorage) window.localStorage.setItem('td_gear_closet', JSON.stringify(items)); } catch (_) {}
        if (slotEl.isConnected) { _rerender(); }
      }
    };
    if (!slotEl._gearFetched) {
      slotEl._gearFetched = true;
      if (window.API && typeof window.API.rpc === 'function') { window.API.rpc('getGearLibraryFull').then(updateWithItems).catch(function () {}); }
      if (window.GearDataImporter && typeof window.GearDataImporter.getCachedData === 'function') { window.GearDataImporter.getCachedData('Master Gear').then(updateWithItems).catch(function () {}); }
    }
  }

  function _rerender() {
    if (!_slotEl) return;
    _slotEl.innerHTML = '<div class="gc2-condensed">' + _buildHtml() + '</div>';
    bindEvents(_slotEl);
  }

  /* ═══════════════════════════════════════════════════════════════
     EVENT BINDING
     ═══════════════════════════════════════════════════════════════ */

  function _onAll(slotEl, sel, fn) { var els = slotEl.querySelectorAll(sel); for (var e = 0; e < els.length; e++) els[e].addEventListener('click', fn); }

  function _bindOverflowPopover(slotEl) {
    var ovWraps = slotEl.querySelectorAll('.gc2-ov-pos');
    for (var o = 0; o < ovWraps.length; o++) {
      (function (ovWrap) {
        var ovBtn = ovWrap.querySelector('.gc2-ov-trigger');
        var ovPopover = ovWrap.querySelector('.gc2-ov-popover-menu');
        if (!ovBtn || !ovPopover) return;
        ovBtn.addEventListener('click', function (e) { e.stopPropagation(); ovPopover.hidden = !ovPopover.hidden; });
        document.addEventListener('click', function closePopover(e) { if (ovPopover.hidden) return; if (!ovWrap.contains(e.target)) ovPopover.hidden = true; });
        var actions = ovPopover.querySelectorAll('[role^="menuitem"]');
        for (var a = 0; a < actions.length; a++) { actions[a].addEventListener('click', function () { ovPopover.hidden = true; }); }
      })(ovWraps[o]);
    }
  }

  function _updateBulkBar(slotEl) {
    var n = 0, tw = 0;
    var cbs = slotEl.querySelectorAll('.gc2-item-checkbox');
    for (var i = 0; i < cbs.length; i++) {
      if (cbs[i].checked && cbs[i].id !== 'gc2-select-all') { n++; var card = cbs[i].closest('.gc2-card'); if (card) tw += parseFloat(card.getAttribute('data-weight')) || 0; }
    }
    var sCnt = slotEl.querySelector('#gc2-sel-count');
    var sInd = slotEl.querySelector('#gc2-sel-indicator');
    var bBar = slotEl.querySelector('#gc2-bulk-bar');
    var bCnt = slotEl.querySelector('#gc2-bulk-count');
    var bWt = slotEl.querySelector('#gc2-bulk-wt');
    if (sCnt) sCnt.textContent = n;
    if (sInd) sInd.style.display = n > 0 ? '' : 'none';
    if (bCnt) bCnt.textContent = n;
    if (bWt) bWt.textContent = 'Total: ' + _fmtWt(tw);
    if (bBar) { if (n > 0) bBar.classList.add('visible'); else bBar.classList.remove('visible'); }
  }

  function _applySort(slotEl) {
    var key = _panelState.sortKey;
    // Update aria
    var sortBtns = slotEl.querySelectorAll('.gc2-ov-sort-name, .gc2-ov-sort-weight, .gc2-ov-sort-cat');
    for (var s = 0; s < sortBtns.length; s++) { sortBtns[s].setAttribute('aria-checked', sortBtns[s].classList.contains('gc2-sort-' + key) ? 'true' : 'false'); }
    // Sort grid
    var gEl = slotEl.querySelector('#gc2-view-grid');
    if (gEl) {
      var cards = Array.from(gEl.children);
      cards.sort(function (a, b) {
        var va = a.getAttribute('data-' + key + '-val') || a.getAttribute('data-' + key) || '';
        var vb = b.getAttribute('data-' + key + '-val') || b.getAttribute('data-' + key) || '';
        return key === 'weight' ? parseFloat(va) - parseFloat(vb) : va.localeCompare(vb);
      });
      for (var c = 0; c < cards.length; c++) { gEl.appendChild(cards[c]); }
    }
    // Sort table
    var tEl = slotEl.querySelector('#gc2-view-table');
    if (tEl) {
      var tbody = tEl.querySelector('tbody');
      if (tbody) {
        var rows = Array.from(tbody.children);
        rows.sort(function (a, b) {
          var va = a.getAttribute('data-' + key + '-val') || a.getAttribute('data-' + key) || '';
          var vb = b.getAttribute('data-' + key + '-val') || b.getAttribute('data-' + key) || '';
          return key === 'weight' ? parseFloat(va) - parseFloat(vb) : va.localeCompare(vb);
        });
        for (var r = 0; r < rows.length; r++) { tbody.appendChild(rows[r]); }
      }
    }
  }

  function _toggleView(slotEl, isGrid) {
    _panelState.isGridView = isGrid;
    var gEl = slotEl.querySelector('#gc2-view-grid');
    var tEl = slotEl.querySelector('#gc2-view-table');
    if (gEl) gEl.style.display = isGrid ? 'grid' : 'none';
    if (tEl) tEl.style.display = isGrid ? 'none' : 'block';
    // Update aria
    var gridBtns = slotEl.querySelectorAll('.gc2-ov-view-grid');
    var tableBtns = slotEl.querySelectorAll('.gc2-ov-view-table');
    for (var g = 0; g < gridBtns.length; g++) gridBtns[g].setAttribute('aria-checked', isGrid ? 'true' : 'false');
    for (var t = 0; t < tableBtns.length; t++) tableBtns[t].setAttribute('aria-checked', isGrid ? 'false' : 'true');
  }

  function _filterBySearch(slotEl) {
    var srch = slotEl.querySelector('#gc2-search');
    var srchClr = slotEl.querySelector('#gc2-search-clear');
    var q = srch ? (srch.value || '').toLowerCase().trim() : '';
    if (srchClr) srchClr.hidden = !q;
    // Filter with chip active also considered
    var catFilter = _panelState.chipActive;
    // Grid cards
    var cards = slotEl.querySelectorAll('#gc2-view-grid .gc2-card');
    for (var c = 0; c < cards.length; c++) {
      var cardCat = cards[c].getAttribute('data-cat-val') || cards[c].getAttribute('data-cat') || '';
      var cardText = (cards[c].textContent || '').toLowerCase();
      var catMatch = catFilter === 'all' || cardCat === catFilter;
      var searchMatch = !q || cardText.indexOf(q) !== -1;
      cards[c].style.display = (catMatch && searchMatch) ? '' : 'none';
    }
    // Table rows
    var rows = slotEl.querySelectorAll('.gc2-table-row');
    for (var r = 0; r < rows.length; r++) {
      var rowCat = rows[r].getAttribute('data-cat-val') || rows[r].getAttribute('data-cat') || '';
      var rowText = (rows[r].textContent || '').toLowerCase();
      var rCatMatch = catFilter === 'all' || rowCat === catFilter;
      var rSearchMatch = !q || rowText.indexOf(q) !== -1;
      rows[r].style.display = (rCatMatch && rSearchMatch) ? '' : 'none';
    }
  }

  function bindEvents(slotEl) {
    // Overflow popover
    _bindOverflowPopover(slotEl);

    // Add item
    _onAll(slotEl, '.gc2-add-item-btn', function () { _openForm(-1); });

    // Open full / close full
    _onAll(slotEl, '.gc2-open-full-btn', function () { _panelState.view = 'full'; _rerender(); });
    _onAll(slotEl, '.gc2-close-full-btn', function () { _panelState.view = 'condensed'; _rerender(); });

    // Import
    _onAll(slotEl, '.gc2-ov-import', function () {
      if (typeof window.globalOpenOnboardingImportDialog === 'function') window.globalOpenOnboardingImportDialog({ expectedType: 'gear' });
      else if (typeof window.globalShowImportDialog === 'function') window.globalShowImportDialog();
    });

    // Export
    _onAll(slotEl, '.gc2-ov-export', function () { if (typeof window.globalExportGearLibraryToCsv === 'function') window.globalExportGearLibraryToCsv(); });

    // Load defaults
    _onAll(slotEl, '.gc2-ov-defaults', function () {
      if (typeof window.globalImportDefaultGear === 'function') { window.globalImportDefaultGear().then(function () { slotEl._gearFetched = false; mount(slotEl); }); }
    });

    // Refresh
    _onAll(slotEl, '.gc2-ov-refresh', function () { slotEl._gearFetched = false; mount(slotEl); });

    // Clear all
    _onAll(slotEl, '.gc2-ov-clear', function () {
      var items = _readItems();
      if (!items.length) return;
      function _doClear() {
        try { if (window.localStorage) window.localStorage.setItem('td_gear_closet', JSON.stringify([])); } catch (_) {}
        window.cachedGearItems = [];
        _slotEl._gearFetched = false;
        _toast('All ' + items.length + ' items cleared');
        mount(_slotEl);
      }
      if (typeof window.globalShowConfirmDialog === 'function') {
        window.globalShowConfirmDialog('Clear all gear?', 'Delete all ' + items.length + ' items? This cannot be undone.', 'Clear All', 'Cancel', function (confirmed) {
          if (confirmed) _doClear();
        });
      } else { _doClear(); }
    });

    // Sort buttons
    _onAll(slotEl, '.gc2-sort-name', function () { _panelState.sortKey = 'name'; _applySort(slotEl); });
    _onAll(slotEl, '.gc2-sort-weight', function () { _panelState.sortKey = 'weight'; _applySort(slotEl); });
    _onAll(slotEl, '.gc2-sort-cat', function () { _panelState.sortKey = 'cat'; _applySort(slotEl); });

    // View toggle
    _onAll(slotEl, '.gc2-ov-view-grid', function () { _toggleView(slotEl, true); });
    _onAll(slotEl, '.gc2-ov-view-table', function () { _toggleView(slotEl, false); });

    // Search
    var srch = slotEl.querySelector('#gc2-search');
    var srchClr = slotEl.querySelector('#gc2-search-clear');
    if (srch) { srch.addEventListener('input', function () { _filterBySearch(slotEl); }); }
    if (srchClr) { srchClr.addEventListener('click', function () { srch.value = ''; _filterBySearch(slotEl); }); }

    // Category chips
    var chips = slotEl.querySelectorAll('#gc2-cat-chips .gc2-chip');
    for (var ch = 0; ch < chips.length; ch++) {
      chips[ch].addEventListener('click', function () {
        var cat = this.getAttribute('data-cat');
        _panelState.chipActive = cat;
        var allChips = slotEl.querySelectorAll('#gc2-cat-chips .gc2-chip');
        for (var a = 0; a < allChips.length; a++) { allChips[a].classList.toggle('active', allChips[a].getAttribute('data-cat') === cat); }
        _filterBySearch(slotEl);
      });
    }

    // Select all
    var sAll = slotEl.querySelector('#gc2-select-all');
    if (sAll) {
      sAll.addEventListener('change', function () {
        var cbs = slotEl.querySelectorAll('.gc2-item-checkbox');
        for (var i = 0; i < cbs.length; i++) { if (cbs[i].id !== 'gc2-select-all') cbs[i].checked = sAll.checked; }
        _updateBulkBar(slotEl);
      });
    }

    // Individual checkboxes
    var cbs = slotEl.querySelectorAll('.gc2-item-checkbox');
    for (var cb = 0; cb < cbs.length; cb++) {
      if (cbs[cb].id === 'gc2-select-all') continue;
      cbs[cb].addEventListener('change', function () { _updateBulkBar(slotEl); });
    }

    // Bulk delete
    var bulkDel = slotEl.querySelector('.gc2-bulk-delete');
    if (bulkDel) {
      bulkDel.addEventListener('click', function () {
        var idxs = [];
        var allCbs = slotEl.querySelectorAll('.gc2-item-checkbox');
        for (var b = 0; b < allCbs.length; b++) {
          if (allCbs[b].checked && allCbs[b].id !== 'gc2-select-all') {
            var cbIdx = parseInt(allCbs[b].getAttribute('data-idx'), 10);
            if (!isNaN(cbIdx)) idxs.push(cbIdx);
          }
        }
        if (!idxs.length) return;
        idxs.sort(function (a, b) { return b - a; });
        var items = _readItems();
        for (var d = 0; d < idxs.length; d++) { items.splice(idxs[d], 1); }
        try { if (window.localStorage) window.localStorage.setItem('td_gear_closet', JSON.stringify(items)); } catch (_) {}
        window.cachedGearItems = items;
        _showToast('Deleted ' + idxs.length + ' items');
        _rerender();
      });
    }

    // Card click → detail subpanel (only in full view, not condensed)
    if (_panelState.view === 'full') {
      var cards = slotEl.querySelectorAll('#gc2-view-grid .gc2-card');
      for (var cd = 0; cd < cards.length; cd++) {
        cards[cd].addEventListener('click', function (e) {
          if (e.target.closest('input[type=checkbox]') || e.target.closest('button')) return;
          var idx = parseInt(this.getAttribute('data-idx'), 10);
          var items = _readItems();
          if (idx >= 0 && idx < items.length) _openDetail(items[idx]);
        });
      }
      // Table name cell click → detail
      var tds = slotEl.querySelectorAll('.gc2-td-name');
      for (var td = 0; td < tds.length; td++) {
        tds[td].addEventListener('click', function (e) {
          var row = this.closest('tr'); if (!row) return;
          var idx = Array.prototype.indexOf.call(row.parentNode.children, row);
          var items = _readItems();
          if (idx >= 0 && idx < items.length) _openDetail(items[idx]);
        });
      }
    }

    // Edit buttons
    _onAll(slotEl, '.gc2-edit-item-btn', function (e) {
      e.stopPropagation();
      var idx = parseInt(this.getAttribute('data-idx'), 10);
      _openForm(idx);
    });

    // Condensed table row click → detail subpanel
    var condRows = slotEl.querySelectorAll('.gc2-cond-tr');
    for (var cr = 0; cr < condRows.length; cr++) {
      condRows[cr].addEventListener('click', function () {
        var idx = parseInt(this.getAttribute('data-idx'), 10);
        var items = _readItems();
        if (idx >= 0 && idx < items.length) _openDetail(items[idx]);
      });
    }
  }

  /* ═══════════════════════════════════════════════════════════════
     DETAIL SUBPANEL
     ═══════════════════════════════════════════════════════════════ */
  function _openDetail(item) {
    if (!item) return;
    var itemW = (typeof item.weight === 'number' && isFinite(item.weight)) ? item.weight : 0;
    var wt = item.weightType != null ? item.weightType : (item.markedAsWeightType != null ? item.markedAsWeightType : 0);
    var isW = item.isWorn === true || wt === 1;
    var isC = item.isConsumable === true || wt === 2;
    var typeLabel = isW ? 'Worn' : (isC ? 'Consumable' : 'Base Pack');
    var h = '<div class="gc2-detail-wrap"><div class="gc2-detail-hero"><div class="gc2-detail-ico">' + _ico(item.category) + '</div><div><div class="gc2-detail-name">' + _esc(item.name || item.displayName || 'Item') + '</div><div class="gc2-detail-sub">' + _esc(item.brand || '') + (item.brand ? ' · ' : '') + typeLabel + '</div></div></div><div class="gc2-detail-body"><div class="gc2-detail-row"><div class="gc2-detail-cell"><label>Category</label><div class="val">' + _ico(item.category) + ' ' + _esc(item.category || 'Others') + '</div></div><div class="gc2-detail-cell"><label>Weight</label><div class="val">' + _fmtWt(itemW) + '</div></div></div><div class="gc2-detail-row"><div class="gc2-detail-cell"><label>Weight Type</label><div class="val">' + typeLabel + '</div></div><div class="gc2-detail-cell"><label>Brand</label><div class="val">' + _esc(item.brand || '—') + '</div></div></div>'
      + (item.quantity != null ? '<div class="gc2-detail-row"><div class="gc2-detail-cell"><label>Quantity</label><div class="val">' + (item.quantity || 1) + '</div></div><div class="gc2-detail-cell"><label>Best for Temp</label><div class="val">' + _esc(item.bestForTemp === 'range0_2' ? '❄️ Below freezing' : item.bestForTemp === 'range2_8' ? '🌡️ Cool' : item.bestForTemp === 'range8_12' ? '☀️ Mild' : item.bestForTemp === 'range12_99' ? '🔥 Warm' : (item.bestForTemp || 'Any')) + '</div></div></div>' : '')
      + (item.desc ? '<div class="gc2-detail-cell"><label>Description</label><div class="val">' + _esc(item.desc) + '</div></div>' : '')
      + (item.tags && item.tags.length ? '<div class="gc2-detail-cell"><label>Tags</label><div class="val">' + item.tags.map(function (t) { return '<span class="gc2-tag-pill" style="margin:0 2px 2px 0;">' + _esc(t) + '</span>'; }).join('') + '</div></div>' : '')
      + '<div class="gc2-detail-actions"><button type="button" class="gc2-form-btn gc2-form-btn--primary" onclick="window.GearCloset2Panel._openFormByName(\'' + (item.name || '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'\\\'') + '\')">✏️ Edit</button><button type="button" class="gc2-form-btn gc2-form-btn--ghost" onclick="window.GearCloset2Panel._closeDetail()">Close</button></div></div></div>';
    if (typeof window !== 'undefined' && window.globalRightInspector && typeof window.globalRightInspector.openSubPanel === 'function') {
      window.globalRightInspector.openSubPanel('gear-closet2-detail', { title: _esc(item.name || 'Gear Item'), icon: _ico(item.category), props: { html: h } });
    }
  }

  /* ═══════════════════════════════════════════════════════════════
     FORM
     ═══════════════════════════════════════════════════════════════ */
  function _openForm(idx) {
    if (!_slotEl) return;
    _panelState.editingIdx = idx;
    _panelState.view = 'form';
    var items = _readItems();
    var ei = idx >= 0 ? items[idx] : null;
    _formTags = ei && ei.tags ? ei.tags.slice() : [];
    _slotEl.innerHTML = '<div class="gc2-condensed">' + _buildFormHtml(items, idx) + '</div>';
    bindEvents(_slotEl);
    // Init form state
    setTimeout(function () {
      var nameEl = document.getElementById('gc2-form-name'); if (nameEl) nameEl.focus();
      window.GearCloset2Panel._renderFormTags();
      window.GearCloset2Panel._filterSuggestions();
      window.GearCloset2Panel._updateCardPreview();
      window.GearCloset2Panel._updateImgPreview();
      var wand = document.getElementById('gc2-wand-btn'); if (wand) wand.addEventListener('click', function () { window.GearCloset2Panel._autoDetect(); });
    }, 50);
  }

  function _toast(msg) {
    var toast = document.createElement('div'); toast.className = 'gc2-toast'; toast.textContent = msg;
    document.body.appendChild(toast); setTimeout(function () { if (toast.parentNode) toast.parentNode.removeChild(toast); }, 2500);
  }

  /* ═══════════════════════════════════════════════════════════════
     PANEL API (exposed on window.GearCloset2Panel)
     ═══════════════════════════════════════════════════════════════ */
  var panel = {
    mount: mount,
    unmount: function () { _mounted = false; },
    refresh: function () { if (_slotEl) { _slotEl._gearFetched = false; _rerender(); } },
    getContent: function () { return _buildHtml(); },

    _cancelForm: function () { _panelState.view = 'condensed'; mount(_slotEl); },
    _openForm: _openForm,
    _openFormByName: function (name) {
      if (!name) { _openForm(-1); return; }
      var items = _readItems();
      for (var i = 0; i < items.length; i++) {
        if (items[i].name === name || items[i].displayName === name) { _openForm(i); return; }
      }
      _openForm(-1);
    },
    _closeDetail: function () { if (typeof window !== 'undefined' && window.globalRightInspector && typeof window.globalRightInspector.close === 'function') { window.globalRightInspector.close(); } },

    _selectWt: function (val) { var el = document.getElementById('gc2-form-wt'); if (el) el.value = val; var btns = document.querySelectorAll('.gc2-wt-btn'); for (var i = 0; i < btns.length; i++) { btns[i].classList.toggle('active', parseInt(btns[i].getAttribute('data-wt'), 10) === val); } },

    _updateWtSlider: function () {
      var sl = document.getElementById('gc2-form-weight'); if (!sl) return;
      var val = parseInt(sl.value, 10) || 0; sl.style.setProperty('--pct', Math.round(val / 3000 * 100) + '%');
      var disp = document.getElementById('gc2-wt-val'); if (disp) disp.innerHTML = _fmtWt(val);
      panel._updateCardPreview();
    },
    _setWtSlider: function (val) { var sl = document.getElementById('gc2-form-weight'); if (!sl) return; sl.value = val; panel._updateWtSlider(); },

    _updateQtySlider: function () {
      var sl = document.getElementById('gc2-form-qty'); if (!sl) return;
      var val = parseInt(sl.value, 10) || 1; sl.style.setProperty('--pct', Math.round((val - 1) / 9 * 100) + '%');
      var disp = document.getElementById('gc2-qty-val'); if (disp) disp.textContent = val;
    },
    _setQtySlider: function (val) { var sl = document.getElementById('gc2-form-qty'); if (!sl) return; sl.value = val; panel._updateQtySlider(); },

    _togglePopover: function (type) {
      var pill = document.getElementById('gc2-' + type + '-pill');
      var pop = document.getElementById('gc2-' + type + '-pop');
      if (!pill || !pop) return;
      var isOpen = pop.classList.contains('open');
      var all = document.querySelectorAll('.gc2-popover.open');
      for (var i = 0; i < all.length; i++) all[i].classList.remove('open');
      var allPills = document.querySelectorAll('.gc2-pill.open');
      for (var j = 0; j < allPills.length; j++) allPills[j].classList.remove('open');
      if (!isOpen) { pop.classList.add('open'); pill.classList.add('open'); }
      if (!isOpen) {
        setTimeout(function () {
          document.addEventListener('click', function closePop(e) {
            if (!pop.classList.contains('open')) { document.removeEventListener('click', closePop); return; }
            if (!pill.contains(e.target) && !pop.contains(e.target)) { pop.classList.remove('open'); pill.classList.remove('open'); document.removeEventListener('click', closePop); }
          });
        }, 10);
      }
    },

    _selectCat: function (cat) {
      var label = document.getElementById('gc2-cat-label'); if (label) label.textContent = cat;
      var items = document.querySelectorAll('#gc2-cat-pop .gc2-popover-item');
      for (var i = 0; i < items.length; i++) items[i].classList.toggle('selected', items[i].textContent.trim().indexOf(cat.split(' ⛺')[0].split(' 🏃')[0].split(' 👖')[0].split(' 🧦')[0].split(' 👟')[0].split(' 🧤')[0].split(' 🐕')[0]) !== -1);
      var pop = document.getElementById('gc2-cat-pop'); if (pop) pop.classList.remove('open');
      var pill = document.getElementById('gc2-cat-pill'); if (pill) pill.classList.remove('open');
      panel._updateCardPreview();
    },
    _selectTemp: function (v, label) {
      var lbl = document.getElementById('gc2-temp-label'); if (lbl) lbl.textContent = label;
      var hidden = document.getElementById('gc2-form-temp'); if (hidden) hidden.value = v;
      var pop = document.getElementById('gc2-temp-pop'); if (pop) pop.classList.remove('open');
      var pill = document.getElementById('gc2-temp-pill'); if (pill) pill.classList.remove('open');
    },
    _selectAct: function (v, label) {
      var lbl = document.getElementById('gc2-act-label'); if (lbl) lbl.textContent = label;
      var hidden = document.getElementById('gc2-form-act'); if (hidden) hidden.value = v;
      var pop = document.getElementById('gc2-act-pop'); if (pop) pop.classList.remove('open');
      var pill = document.getElementById('gc2-act-pill'); if (pill) pill.classList.remove('open');
    },

    _renderFormTags: function () {
      var wrap = document.getElementById('gc2-tags-display'); if (!wrap) return;
      var h = '';
      for (var i = 0; i < _formTags.length; i++) { h += '<span class="gc2-tag-pill">' + _esc(_formTags[i]) + '<button type="button" class="rm" onclick="window.GearCloset2Panel._removeTag(' + i + ')">×</button></span>'; }
      wrap.innerHTML = h;
    },
    _addTag: function (tag) {
      if (!tag || _formTags.indexOf(tag) >= 0) return;
      _formTags.push(tag); panel._renderFormTags();
      var inp = document.getElementById('gc2-form-tags-input'); if (inp) inp.value = '';
      panel._filterSuggestions();
    },
    _removeTag: function (idx) { _formTags.splice(idx, 1); panel._renderFormTags(); panel._filterSuggestions(); },
    _addTagFromInput: function () { var inp = document.getElementById('gc2-form-tags-input'); if (!inp) return; var v = (inp.value || '').trim(); if (!v) return; if (v.charAt(0) !== '#') v = '#' + v; panel._addTag(v); },
    _handleTagKey: function (e) { if (e.key === 'Enter') { e.preventDefault(); panel._addTagFromInput(); } },

    _filterSuggestions: function () {
      var div = document.getElementById('gc2-tag-suggestions'); if (!div) return;
      var inp = document.getElementById('gc2-form-tags-input');
      var q = inp ? (inp.value || '').trim().toLowerCase() : '';
      var all = _getAllSuggestions(_formTags);
      var h = '';
      if (!q) {
        var shown = all.slice(0, 12);
        for (var i = 0; i < shown.length; i++) { h += '<button type="button" class="gc2-tag-suggestion" onclick="window.GearCloset2Panel._addTag(\'' + _esc(shown[i]) + '\')">' + _esc(shown[i]) + '</button>'; }
      } else {
        var matches = [];
        for (var j = 0; j < all.length; j++) { if (all[j].toLowerCase().indexOf(q) >= 0) matches.push(all[j]); }
        var limit = Math.min(matches.length, 15);
        for (var k = 0; k < limit; k++) { h += '<button type="button" class="gc2-tag-suggestion" onclick="window.GearCloset2Panel._addTag(\'' + _esc(matches[k]) + '\')">' + _esc(matches[k]) + '</button>'; }
        var exactMatch = false; for (var m = 0; m < matches.length; m++) { if (matches[m].toLowerCase() === q || matches[m].toLowerCase() === '#' + q) { exactMatch = true; break; } }
        if (!exactMatch && limit < 15) { var ct = (q.charAt(0) === '#' ? q : '#' + q); h += '<button type="button" class="gc2-tag-suggestion" style="border-style:dashed;" onclick="window.GearCloset2Panel._addTag(\'' + _esc(ct) + '\')">+ Create ' + _esc(ct) + '</button>'; }
      }
      div.innerHTML = h;
    },

    _updateImgPreview: function () {
      var inp = document.getElementById('gc2-form-img'); var prev = document.getElementById('gc2-img-preview'); if (!prev) return;
      var url = inp ? (inp.value || '').trim() : '';
      if (url && /^https?:\/\/.+\.(jpg|jpeg|png|gif|webp|svg|avif)/i.test(url)) {
        prev.innerHTML = '<img src="' + _esc(url) + '" alt="Preview" onerror="this.parentNode.innerHTML=\'<span class=placeholder>🖼️</span>\'">';
      } else { prev.innerHTML = '<span class="placeholder">🖼️</span>'; }
    },

    _updateCardPreview: function () {
      var nameEl = document.getElementById('gc2-form-name'); var brandEl = document.getElementById('gc2-form-brand');
      var catLabel = document.getElementById('gc2-cat-label'); var wtSl = document.getElementById('gc2-form-weight');
      var wtTypeEl = document.getElementById('gc2-form-wt');
      var name = nameEl ? (nameEl.value || '').trim() : ''; var brand = brandEl ? (brandEl.value || '').trim() : '';
      var cat = catLabel ? (catLabel.textContent || '').trim() : 'Others';
      var wt = wtSl ? parseInt(wtSl.value, 10) || 0 : 0; var wtType = wtTypeEl ? parseInt(wtTypeEl.value, 10) || 0 : 0;
      var liveIco = document.getElementById('gc2-live-ico'); var liveName = document.getElementById('gc2-live-name');
      var liveBrand = document.getElementById('gc2-live-brand'); var liveWt = document.getElementById('gc2-live-wt');
      var liveType = document.getElementById('gc2-live-type');
      if (liveIco) liveIco.textContent = _ico(cat);
      if (liveName) { liveName.textContent = name || 'Item name'; liveName.classList.toggle('gc2-live-placeholder', !name); }
      if (liveBrand) liveBrand.textContent = (brand || '') + (brand && cat ? ' · ' : '') + (cat || 'Category');
      if (liveWt) liveWt.innerHTML = _fmtCardWt(wt);
      if (liveType) { liveType.textContent = WT_LABELS[wtType] || 'Carry'; liveType.className = 'gc2-card-type ' + (wtType === 1 ? 'worn' : wtType === 2 ? 'cons' : 'base'); }
    },

    _autoDetect: function () {
      var nameEl = document.getElementById('gc2-form-name'); if (!nameEl) return;
      var n = (nameEl.value || '').toLowerCase().trim(); if (!n) return;
      var cat = '', wt = 0, temp = 'any', tags = [];
      if (/\btent\b|\btarp\b|\bbivy\b|\bshelter\b|\bhammock\b/i.test(n)) { cat = 'Carry (Stops / Static) ⛺'; wt = 0; tags = ['#shelter', '#ultralight']; if (/dcf|dyneema/i.test(n)) tags.push('#dcf'); }
      else if (/\bquilt\b|\bsleeping\s?bag\b/i.test(n)) { cat = 'Carry (Stops / Static) ⛺'; wt = 0; temp = 'range0_2'; tags = ['#sleep', '#insulation']; }
      else if (/\bsleeping\s?pad\b|\bmat\b/i.test(n)) { cat = 'Carry (Stops / Static) ⛺'; wt = 0; tags = ['#sleep', '#pad']; }
      else if (/\bpillow\b/i.test(n)) { cat = 'Carry (Stops / Static) ⛺'; wt = 0; tags = ['#sleep', '#luxury']; }
      else if (/\brain\b|\bwind\b|\bshell\b/i.test(n) && (/\bjacket\b|\bhoodie\b|\bcoat\b/i.test(n))) { cat = 'Shell 🛡️'; wt = 1; tags = ['#outerwear', '#protection']; }
      else if (/\bjacket\b|\bhoodie\b|\bfleece\b|\bpullover\b|\bcoat\b|\bsweater\b|\bpuffy\b/i.test(n)) { cat = 'Active Layer (Moving) 🏃'; wt = 1; temp = 'range8_12'; tags = ['#clothing', '#insulation']; }
      else if (/\bshirt\b|\btee\b|\btop\b|\bbaselayer\b/i.test(n)) { cat = 'Active Layer (Moving) 🏃'; wt = 1; tags = ['#clothing', '#baselayer']; }
      else if (/\bpant\b|\bshort\b|\blegging\b|\btights\b/i.test(n)) { cat = 'Bottoms 👖'; wt = 1; tags = ['#clothing', '#bottoms']; }
      else if (/\bsock\b/i.test(n)) { cat = 'Socks 🧦'; wt = 1; tags = ['#clothing', '#socks']; }
      else if (/\bglove\b|\bmitt\b/i.test(n)) { cat = 'Gloves 🧤'; wt = 1; tags = ['#clothing', '#extremities']; }
      else if (/\bhat\b|\bcap\b|\bbeanie\b|\bbuff\b/i.test(n)) { cat = 'Accessories'; wt = 1; tags = ['#clothing', '#accessories']; }
      else if (/\bshoe\b|\bboot\b|\brunner\b|\bfootwear\b/i.test(n)) { cat = 'Shoes 👟'; wt = 1; tags = ['#footwear', '#shoes']; }
      else if (/\bfilter\b|\bsawyer\b|\bkatadyn\b/i.test(n)) { cat = 'Others'; wt = 0; tags = ['#hydration', '#filtration', '#essentials']; }
      else if (/\bbottle\b|\bflask\b|\bbladder\b|\bpouch\b/i.test(n)) { cat = 'Others'; wt = 0; tags = ['#hydration', '#container']; }
      else if (/\bstove\b|\bpocketrocket\b|\bjetboil\b/i.test(n)) { cat = 'Others'; wt = 0; tags = ['#cooking', '#stove']; }
      else if (/\bpot\b|\bcup\b|\bmug\b|\bcookset\b|\bkettle\b/i.test(n)) { cat = 'Others'; wt = 0; tags = ['#cooking', '#kitchen']; }
      else if (/\bspork\b|\bcutlery\b/i.test(n)) { cat = 'Others'; wt = 0; tags = ['#cooking', '#kitchen']; }
      else if (/\bfood\b|\bsnack\b|\bbar\b|\bmeal\b|\bration\b/i.test(n)) { cat = 'Others'; wt = 2; tags = ['#nutrition', '#food']; }
      else if (/\bsunscreen\b|\bsunblock\b|\blip\s?balm\b/i.test(n)) { cat = 'Others'; wt = 2; tags = ['#essentials']; }
      else if (/\bheadlamp\b|\blantern\b/i.test(n)) { cat = 'Accessories'; wt = 0; tags = ['#electronics']; }
      else if (/\bpower.?bank\b|\b(battery|charger)\b/i.test(n)) { cat = 'Accessories'; wt = 0; tags = ['#electronics']; }
      else if (/\b(gps|inreach)\b/i.test(n)) { cat = 'Accessories'; wt = 0; tags = ['#electronics', '#safety']; }
      else if (/\bfirst\s?aid\b|\bmedicine\b|\bbandaid\b/i.test(n)) { cat = 'Others'; wt = 0; tags = ['#firstaid', '#safety']; }
      else if (/\b(backpack|rucksack)\b|\bpack\b/i.test(n) && !/sleep|power|head/i.test(n)) { cat = 'Others'; wt = 0; tags = ['#ultralight']; }
      else if (/\b(trekking|pole)\b/i.test(n)) { cat = 'Accessories'; wt = 0; tags = ['#trekkingpole', '#hiking']; }
      else if (/\bdog\b|\bcanine\b/i.test(n)) { cat = 'Dog Gear 🐕'; wt = 0; tags = ['#dog']; }
      else if (/\bsoap\b|\btoothbrush\b|\bhygiene\b/i.test(n)) { cat = 'Others'; wt = 0; tags = ['#luxury']; }

      if (cat) panel._selectCat(cat);
      panel._selectWt(wt);
      if (temp !== 'any') {
        var tempLabels = { range0_2: '❄️ Below freezing', range2_8: '🌡️ Cool (2-8°C)', range8_12: '☀️ Mild (8-12°C)', range12_99: '🔥 Warm (>12°C)' };
        panel._selectTemp(temp, tempLabels[temp] || '🌍 Any temperature');
      }
      for (var i = 0; i < tags.length; i++) { panel._addTag(tags[i]); }
      panel._updateCardPreview();
      var wand = document.getElementById('gc2-wand-btn'); if (wand) { wand.classList.add('sparkle'); setTimeout(function () { wand.classList.remove('sparkle'); }, 600); }
      var summary = (cat ? cat.split(' ')[0] : 'Gear') + ' · ' + WT_LABELS[wt] + (tags.length ? ' · ' + tags.length + ' tags' : '');
      _toast('🪄 Detected: ' + summary);
    },

    _saveForm: function (idx) {
      var nameEl = document.getElementById('gc2-form-name'); var name = nameEl ? (nameEl.value || '').trim() : '';
      if (!name) { _toast('⚠️ Name is required'); return; }
      var brand = (document.getElementById('gc2-form-brand') || {}).value || '';
      var displayName = (document.getElementById('gc2-form-display') || {}).value || '';
      var weight = parseInt((document.getElementById('gc2-form-weight') || {}).value, 10) || 0;
      var quantity = parseInt((document.getElementById('gc2-form-qty') || {}).value, 10) || 1;
      var weightType = parseInt((document.getElementById('gc2-form-wt') || {}).value, 10) || 0;
      var catLabel = document.getElementById('gc2-cat-label'); var category = catLabel ? (catLabel.textContent || 'Others').trim() : 'Others';
      var bestForTemp = ((document.getElementById('gc2-form-temp') || {}).value) || 'any';
      var bestForActivity = ((document.getElementById('gc2-form-act') || {}).value) || 'any';
      var imgUrl = (document.getElementById('gc2-form-img') || {}).value || '';
      var desc = (document.getElementById('gc2-form-desc') || {}).value || '';

      var item = {
        name: name, brand: brand, displayName: displayName, weight: weight, quantity: quantity,
        weightType: weightType, category: category, bestForTemp: bestForTemp, bestForActivity: bestForActivity,
        imgUrl: imgUrl, desc: desc, tags: _formTags.slice()
      };

      var items = _readItems();
      var oldItem = idx >= 0 ? items[idx] : null;
      if (idx >= 0) items[idx] = item; else items.push(item);
      try { if (window.localStorage) window.localStorage.setItem('td_gear_closet', JSON.stringify(items)); } catch (_) {}
      window.cachedGearItems = items;
      if (window.GearRepository) {
        var repo = window.GearRepository;
        try {
          if (idx >= 0 && oldItem && typeof repo.editGearItem === 'function') { repo.editGearItem(oldItem.name, item).catch(function () {}); }
          else if (typeof repo.addGearItem === 'function') { repo.addGearItem(item).catch(function () {}); }
        } catch (_) {}
      }
      if (window.API && typeof window.API.rpc === 'function') { window.API.rpc('saveGearItems', { items: items }).catch(function () {}); }
      _toast(idx >= 0 ? '✅ Item updated' : '✅ Item added to closet');
      _slotEl._gearFetched = false;
      mount(_slotEl);
    },

    _deleteItem: function (idx) {
      var items = _readItems();
      if (idx < 0 || idx >= items.length) return;
      var item = items[idx];
      var name = item.name || 'this item';
      function _doDelete() {
        items.splice(idx, 1);
        try { if (window.localStorage) window.localStorage.setItem('td_gear_closet', JSON.stringify(items)); } catch (_) {}
        window.cachedGearItems = items;
        if (window.GearRepository && typeof window.GearRepository.deleteGearItem === 'function') {
          try { window.GearRepository.deleteGearItem(name).catch(function () {}); } catch (_) {}
        }
        _slotEl._gearFetched = false;
        mount(_slotEl);
      }
      if (typeof window.globalShowConfirmDialog === 'function') {
        window.globalShowConfirmDialog('Delete ' + name + '?', 'This cannot be undone.', 'Delete', 'Cancel', function (confirmed) {
          if (confirmed) _doDelete();
        });
      } else { _doDelete(); }
    },

    _showToast: _toast
  };

  /* ═══════════════════════════════════════════════════════════════
     EXPORT
     ═══════════════════════════════════════════════════════════════ */
  if (typeof window !== 'undefined') {
    window.GearCloset2Panel = panel;
  }
})();
