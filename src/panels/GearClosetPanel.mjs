/**
 * GearClosetPanel — inspector-slot adapter for Gear Closet.
 * ===================================================================
 * Rebuilt from scratch (2026-07-30) to match gear_closet_mockup.html
 * pixel-perfect. Follows ProfilePanel's mount/bindEvents pattern.
 *
 * NO import statements — GAS include-pipeline gotcha.
 */

(function () {
  'use strict';

  function _esc(s) {
    return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  function _escUrl(s) {
    return String(s || '').replace(/'/g, "\\'").replace(/\\/g, '\\\\');
  }

  /** Phase 3 (reactive badge system): announce a gear change to keyed
   *  store subscribers (dashboard GearCloset widget re-syncs its counts,
   *  rail 'gear' badges refresh). Called at every gear mutation site. */
  function _notifyGearChanged() {
    try {
      if (typeof window !== 'undefined' && window.appDataStore &&
        typeof window.appDataStore.notify === 'function') {
        window.appDataStore.notify('gear');
      }
    } catch (_) { /* best-effort */ }
  }

  function _readItems() {
    if (typeof window === 'undefined') return [];
    if (Array.isArray(window.cachedGearItems)) return window.cachedGearItems;
    try {
      var raw = window.localStorage && (window.localStorage.getItem('td_gear_closet') || window.localStorage.getItem('trip_dialed_master_gear_cache'));
      if (raw) {
        var p = JSON.parse(raw);
        if (Array.isArray(p)) {
          window.cachedGearItems = p;
          return p;
        }
      }
    } catch (_) { }
    try {
      var repo = window.GearRepository;
      if (repo && typeof repo.getAll === 'function') {
        var all = repo.getAll();
        if (Array.isArray(all)) {
          window.cachedGearItems = all;
          return all;
        }
      }
    } catch (_) { }
    return [];
  }

  function _fmtWeight(g) {
    if (g >= 1000) return (g / 1000).toFixed(1) + ' kg';
    return Math.round(g) + ' g';
  }
  function _fmtCardWt(g) {
    if (g >= 1000) return (g / 1000).toFixed(1) + '<span class="unit">kg</span>';
    return Math.round(g) + '<span class="unit">g</span>';
  }

  var CAT_ICONS = {
    'Pack': '🎒', 'Packs & Bags': '🎒', 'Backpack': '🎒',
    'Shelter': '⛺', 'Shelters': '⛺', 'Tent': '⛺',
    'Sleep System': '🛌', 'Sleep': '🛌', 'Sleeping Bag': '🛌',
    'Clothing': '🧥', 'Apparel': '🧥',
    'Cooking': '🍳', 'Cookware': '🍳', 'Kitchen': '🍳', 'Stove': '🍳',
    'Hydration': '💧', 'Water': '💧',
    'Navigation': '🧭', 'Electronics': '⚡',
    'Safety': '🩺', 'First Aid': '🩺', 'Hygiene': '🧼',
    'Other': '📦'
  };
  function _catIcon(cat) { var k = String(cat || '').trim(); return CAT_ICONS[k] || '📦'; }
  // Display-label canonicalization: legacy/CSV gear data may use "Water" as
  // the category while the rest of the app uses "Hydration". Unify the
  // visible label; icon lookup stays tolerant of both spellings above.
  function _catLabel(cat) { var k = String(cat || '').trim(); return k === 'Water' ? 'Hydration' : k; }

  // Best-for-temp / best-for-activity label maps — mirror the Add Gear dialog
  // (GearEditDialog) pill values so the item detail panel shows the SAME
  // vocabulary the form uses.
  var TEMP_LABELS = {
    'any': '🌡️ Any Temp',
    'range_gt18': '🔥 >18°C',
    'range15_18': '☀️ 15–18°C',
    'range12_15': '🍃 12–15°C',
    'range8_12': '🌤️ 8–12°C',
    'range5_8': '🥶 5–8°C',
    'range2_5': '❄️ 2–5°C',
    'range0_2': '🧊 0–2°C',
    'range_lt0': '🏔️ <0°C'
  };
  var ACT_LABELS = {
    'any': '🌟 Any Activity',
    'hiking': '🏔️ Hiking',
    'walk': '🚶 Walk',
    'cycling': '🚴 Cycling',
    'running': '🏃 Running'
  };

  /* ── HTML builder ─────────────────────────────────────────────── */
  function _buildHtml() {
    var items = _readItems();
    var totalItems = items.length;

    var packWeight = 0, wornWeight = 0, consumableWeight = 0;
    var categories = {}, categoryWeight = {};
    for (var i = 0; i < items.length; i++) {
      var it = items[i];
      var w = (typeof it.weight === 'number' && isFinite(it.weight)) ? it.weight : 0;
      // Normalize the category key at aggregation time so legacy 'Water'
      // and canonical 'Hydration' entries merge into one bucket/chip.
      var cat = _catLabel((it.category || 'Other').toString().trim());
      categories[cat] = (categories[cat] || 0) + 1;
      var isW = it.isWorn === true || (typeof it.markedAsWeightType === 'number' && it.markedAsWeightType === 1);
      var isC = it.isConsumable === true || (typeof it.markedAsWeightType === 'number' && it.markedAsWeightType === 2);
      if (isW) wornWeight += w;
      else if (isC) consumableWeight += w;
      else { packWeight += w; categoryWeight[cat] = (categoryWeight[cat] || 0) + w; }
    }
    var totalWeight = packWeight + wornWeight + consumableWeight;
    var basePct = totalWeight > 0 ? Math.round((packWeight / totalWeight) * 100) : 0;
    var wornPct = totalWeight > 0 ? Math.round((wornWeight / totalWeight) * 100) : 0;
    var baseKg = (packWeight / 1000).toFixed(2);

    var catList = Object.keys(categories).sort(function (a, b) { return categories[b] - categories[a]; });
    var catByWeight = Object.keys(categoryWeight).sort(function (a, b) { return categoryWeight[b] - categoryWeight[a]; });

    // ═══════════════════════════════════════════════════════════════
    // CONDENSED VIEW
    // ═══════════════════════════════════════════════════════════════
    var html = '<div class="sheet-condensed gc-v2-condensed">';

    // Hero header (condensed)
    html += '<div class="gc-hero">'
      + '<div class="gc-hero-ico" aria-hidden="true">🎒</div>'
      + '<div class="gc-hero-body">'
      + '<div class="gc-hero-title-row"><div class="gc-hero-title">Gear Closet</div></div>'
      + '<div class="gc-hero-stats">'
      + '<span>🎒 <strong class="gc-hero-accent">' + totalItems + '</strong> items</span>'
      + '<span>⚖️ <strong class="gc-hero-accent">' + _fmtWeight(totalWeight) + '</strong> total</span>'
      + '<span>📦 <strong class="gc-hero-accent">' + _fmtWeight(packWeight) + '</strong> base</span>'
      + (wornWeight > 0 ? '<span>👕 <strong class="gc-hero-purple">' + _fmtWeight(wornWeight) + '</strong> worn</span>' : '')
      + '</div>'
      + '</div>'
      + '</div>';

    if (totalItems > 0) {
      // Ultralight badge
      var ulBadge = packWeight < 4500
        ? '<span class="gc-badge gc-badge--super">🟢 Super Ultralight (&lt;4.5kg)</span>'
        : (packWeight < 9000
          ? '<span class="gc-badge gc-badge--light">🟡 Lightweight (&lt;9.0kg)</span>'
          : '<span class="gc-badge gc-badge--heavy">🔴 Traditional (&gt;9.0kg)</span>');

      // Donut card
      html += '<div class="gc-donut-card">'
        + '<div class="gc-donut-ring" style="background:conic-gradient(var(--accent, #06b6d4) 0% ' + basePct + '%, var(--accent-purple, #a78bfa) ' + basePct + '% ' + (basePct + wornPct) + '%, var(--warning, #f59e0b) ' + (basePct + wornPct) + '% 100%);">'
        + '<div class="gc-donut-center"><div class="gc-donut-val">' + baseKg + '</div><div class="gc-donut-label">kg base</div></div></div>'
        + '<div class="gc-donut-body">'
        + '<div class="gc-donut-title">' + totalItems + ' items in closet</div>'
        + '<div class="gc-donut-sub">Base ' + _fmtWeight(packWeight) + ' · Worn ' + _fmtWeight(wornWeight) + ' · Consum. ' + _fmtWeight(consumableWeight) + '</div>'
        + '<div class="gc-donut-badges">' + ulBadge + '<span class="gc-badge gc-badge--cat">' + catList.length + ' categories</span></div>'
        + '</div></div>';

      // Category bars
      if (catByWeight.length) {
        html += '<div class="gc-bars-sect">'
          + '<div class="gc-bars-header"><span>📊 Category Weight Breakdown</span><span class="total">' + _fmtWeight(packWeight) + ' total base</span></div>';
        var maxCW = categoryWeight[catByWeight[0]] || 1;
        for (var j = 0; j < Math.min(catByWeight.length, 6); j++) {
          var c = catByWeight[j];
          var pct = Math.round((categoryWeight[c] / maxCW) * 100);
          html += '<div class="gc-bars-row">'
            + '<span class="gc-bars-label">' + _catIcon(c) + ' ' + _esc(_catLabel(c)) + '</span>'
            + '<div class="gc-bars-track"><div class="gc-bars-fill" style="width:' + pct + '%"></div></div>'
            + '<span class="gc-bars-val">' + _fmtWeight(categoryWeight[c]) + '</span></div>';
        }
        html += '</div>';
      }

      // Top 3 heaviest
      var heaviest = items.slice().filter(function (x) { return typeof x.weight === 'number' && isFinite(x.weight) && x.weight > 0; })
        .sort(function (a, b) { return b.weight - a.weight; }).slice(0, 3);
      if (heaviest.length) {
        var RANKS = ['gold', 'silver', 'bronze'];
        html += '<div class="gc-heavy-sect">'
          + '<div class="gc-heavy-header"><span>⚖️ Top 3 Heaviest Gear Items</span></div>';
        for (var h = 0; h < heaviest.length; h++) {
          var hi = heaviest[h];
          var hpct = packWeight > 0 ? Math.round((hi.weight / packWeight) * 100) : 0;
          html += '<div class="gc-heavy-row">'
            + '<div class="gc-heavy-rank ' + RANKS[h] + '">' + (h + 1) + '</div>'
            + '<div class="gc-heavy-left"><span class="gc-heavy-ico">' + _catIcon(hi.category) + '</span>'
            + '<div class="gc-heavy-body"><div class="gc-heavy-name">' + _esc(hi.name || hi.displayName || 'Item') + '</div>'
            + '<div class="gc-heavy-sub">' + _esc(hi.brand || _catLabel(hi.category) || 'Gear') + ' · <span class="pct">' + hpct + '%</span> of pack</div>'
            + '</div></div>'
            + '<span class="gc-heavy-wt">' + _fmtWeight(hi.weight) + '</span></div>';
        }
        html += '</div>';
      }

      // Condensed table
      html += '<div class="gc-cond-table-sect"><div class="gc-cond-table-title"><span>Gear Items (' + totalItems + ')</span></div>'
        + '<table class="gc-cond-table pp-right"><thead><tr><th>Item</th><th>Category</th><th >Weight</th></tr></thead><tbody>';
      for (var p = 0; p < Math.min(items.length, 8); p++) {
        var pi = items[p];
        var pw = (typeof pi.weight === 'number' && isFinite(pi.weight)) ? pi.weight : 0;
        html += '<tr><td class="gc-ctd-name">' + _catIcon(pi.category) + ' ' + _esc(pi.name || pi.displayName || 'Item') + '</td>'
          + '<td class="gc-ctd-cat">' + _esc(_catLabel(pi.category || 'Other')) + '</td>'
          + '<td class="gc-ctd-wt">' + _fmtWeight(pw) + '</td></tr>';
      }
      html += '</tbody></table></div>';

    } else {
      // Condensed empty state — read-only digest: no add/import actions here.
      // The canonical bottom CTA (#gc-open-full) opens the full panel where
      // adding/importing lives.
      html += '<div class="gc-empty">'
        + '<div class="gc-empty-ico">📦</div>'
        + '<strong class="gc-empty-title">Your Gear Closet is empty</strong>'
        + '<p class="gc-empty-desc">Start building your <span class="gc-empty-accent">ultralight</span> Gear Closet. Open the full panel to add items, import a CSV, or load pre-populated defaults.</p>'
        + '</div>';
    }

    // Canonical bottom "Open Full" CTA (matches LunarForecastPanel/SavedRoutesPanel
    // panel-open-full-btn pattern) — the only action the condensed digest exposes.
    html += '<button type="button" class="panel-open-full-btn" id="gc-open-full"><span aria-hidden="true">⛶</span> Open Full Gear Closet</button>';

    html += '</div>'; // close sheet-condensed

    // ═══════════════════════════════════════════════════════════════
    // FULL VIEW
    // ═══════════════════════════════════════════════════════════════
    html += '<div class="sheet-full-only gc-v2-full">';

    // Inner scroll region: everything except the shortcuts footer scrolls
    // here, so the footer stays pinned at the bottom of the SCREEN (the
    // full sheet is a flex column filling the panel height).
    html += '<div class="gc-v2-scroll">';

    // Hero banner with embedded stats & toolbar actions (only when closet has items)
    if (totalItems > 0) {
      html += '<div class="gc-hero gc-hero--full">'
        + '<div class="gc-hero-ico" aria-hidden="true">🎒</div>'
        + '<div class="gc-hero-body">'
        + '<div class="gc-hero-title-row">'
        + '<div class="gc-hero-title">Gear Closet</div>'
        + '<div class="gc-hero-sub"><span class="sel-count" id="gc-selected-count">0</span> of ' + totalItems + ' selected</div>'
        + '</div>'
        + '<div class="gc-hero-stats">'
        + '<span>🎒 <strong class="gc-hero-accent">' + totalItems + '</strong> items</span>'
        + '<span>⚖️ <strong class="gc-hero-accent">' + _fmtWeight(totalWeight) + '</strong> total</span>'
        + '<span>📦 <strong class="gc-hero-accent">' + _fmtWeight(packWeight) + '</strong> base</span>'
        + '<span>👕 <strong class="gc-hero-purple">' + _fmtWeight(wornWeight) + '</strong> worn</span>'
        + '</div>'
        + '</div>'
        + '<div class="gc-hero-actions">'
        + '<button type="button" class="btn-can btn-can--primary" id="gc-add-item-full">➕ Add Item</button>'
        + '<div class="ov-pos">'
        + '<button class="ov-btn gc-ov-trigger" type="button" title="View, sort &amp; options" aria-haspopup="true" aria-expanded="false">⋯</button>'
        + '<div class="ov-popover gc-ov-popover" role="menu" hidden>'
        + '<div class="ov-section"><div class="ov-section-label">View</div>'
        + '<div class="ov-row">'
        + '<button class="ov-chk gc-ov-view-grid" role="menuitemradio" aria-checked="true">▦ Grid</button>'
        + '<button class="ov-chk gc-ov-view-table" role="menuitemradio" aria-checked="false">☰ Table</button>'
        + '</div>'
        + '</div>'
        + '<div class="ov-section"><div class="ov-section-label">Sort by</div>'
        + '<div class="ov-row">'
        + '<button class="ov-chk gc-sort-name" role="menuitemradio" aria-checked="true">🔤 Name</button>'
        + '<button class="ov-chk gc-sort-weight" role="menuitemradio" aria-checked="false">⚖️ Weight</button>'
        + '<button class="ov-chk gc-sort-cat" role="menuitemradio" aria-checked="false">📂 Category</button>'
        + '</div>'
        + '</div>'
        + '<div class="ov-section">'
        + '<button class="ov-toggle gc-ov-groupby" role="menuitemcheckbox" aria-checked="true"><span class="ov-toggle-track on"><span class="ov-toggle-knob"></span></span> Group by</button>'
        + '</div>' + '<div class="ov-divider"></div>'
        + '<button class="ov-action gc-ov-import" role="menuitem">📥 Import Data</button>'
        + '<button class="ov-action gc-ov-export" role="menuitem">📤 Export Data</button>'
        + '<button class="ov-action gc-ov-refresh" role="menuitem">🔄 Refresh</button>' + '</div>'
        + '</div>'
        + '</div>'
        + '</div>';

      // Search bar
      html += '<div class="gc-search-wrap">'
        + '<span class="gc-search-icon" aria-hidden="true">🔍</span>'
        + '<input type="text" id="gc-panel-search" placeholder="Search gear by name, brand, or category…" />'
        + '<button type="button" class="gc-search-clear" id="gc-search-clear" hidden>✕ Clear</button>'
        + '</div>';

      // Category chips
      if (catList.length) {
        html += '<div class="gc-chips" id="gc-cat-chips">'
          + '<button type="button" class="gc-chip active" data-cat="all">All Items (' + totalItems + ')</button>';
        for (var k = 0; k < catList.length; k++) {
          var cn = catList[k];
          html += '<button type="button" class="gc-chip" data-cat="' + _esc(cn) + '">' + _catIcon(cn) + ' ' + _esc(_catLabel(cn)) + ' (' + categories[cn] + ')</button>';
        }
        html += '</div>';
      }

      // Analytics
      var ulBadge2 = packWeight < 4500
        ? '<span class="gc-badge gc-badge--super">🟢 Super Ultralight (&lt;4.5kg)</span>'
        : (packWeight < 9000
          ? '<span class="gc-badge gc-badge--light">🟡 Lightweight (&lt;9.0kg)</span>'
          : '<span class="gc-badge gc-badge--heavy">🔴 Traditional (&gt;9.0kg)</span>');

      html += '<div class="gc-analytics">'
        + '<div class="gc-analytics-donut-card">'
        + '<div class="gc-analytics-donut-ring" style="background:conic-gradient(var(--accent, #06b6d4) 0% ' + basePct + '%, var(--accent-purple, #a78bfa) ' + basePct + '% ' + (basePct + wornPct) + '%, var(--warning, #f59e0b) ' + (basePct + wornPct) + '% 100%);">'
        + '<div class="gc-analytics-donut-center"><div class="gc-analytics-donut-val">' + baseKg + '</div><div class="gc-analytics-donut-label">kg base</div></div>'
        + '</div>'
        + '<div class="gc-analytics-donut-body"><div class="gc-analytics-donut-title">' + totalItems + ' items in closet</div>'
        + '<div class="gc-analytics-donut-sub">Base ' + _fmtWeight(packWeight) + ' · Worn ' + _fmtWeight(wornWeight) + '</div>'
        + '<div style="margin-top:6px;display:flex;gap:4px;flex-wrap:wrap">' + ulBadge2 + '</div>'
        + '</div>'
        + '</div>'
        + '<div class="gc-analytics-card">'
        + '<div class="gc-analytics-hdr">📊 Top Categories</div>';
      var maxCW2 = categoryWeight[catByWeight[0]] || 1;
      for (var j2 = 0; j2 < Math.min(catByWeight.length, 4); j2++) {
        var c2 = catByWeight[j2];
        var pct2 = Math.round((categoryWeight[c2] / maxCW2) * 100);
        html += '<div class="gc-analytics-bar-row">'
          + '<span class="gc-analytics-bar-label">' + _catIcon(c2) + ' ' + _esc(_catLabel(c2)) + '</span>'
          + '<div class="gc-analytics-bar-track"><div class="gc-analytics-bar-fill" style="width:' + pct2 + '%"></div></div>'
          + '<span class="gc-analytics-bar-val">' + _fmtWeight(categoryWeight[c2]) + '</span></div>';
      }
      html += '</div></div>';

      // Bulk bar (hidden until items selected) - positioned above the grid/table views
      html += '<div class="gc-bulk-bar" id="gc-bulk-bar" hidden>'
        + '<label class="gc-bulk-select-all-lbl"><input type="checkbox" id="gc-bulk-select-all" /> Select All</label>'
        + '<span class="gc-bulk-bar-divider">·</span>'
        + '<span class="bulk-count" id="gc-bulk-count">0</span> selected'
        + '<span class="bulk-wt" id="gc-bulk-wt"></span>'
        + '<button type="button" class="btn-can gc-bulk-delete">🗑 Delete</button>'
        + '<button type="button" class="btn-can gc-bulk-export">📤 Export Selected</button>'
        + '</div>';

      // Grid cards
      html += '<div id="gc-view-grid" class="gc-grid">';
      for (var g = 0; g < items.length; g++) {
        var git = items[g];
        var giw = (typeof git.weight === 'number' && isFinite(git.weight)) ? git.weight : 0;
        var gisW = git.isWorn === true || (typeof git.markedAsWeightType === 'number' && git.markedAsWeightType === 1);
        var gisC = git.isConsumable === true || (typeof git.markedAsWeightType === 'number' && git.markedAsWeightType === 2);
        var gtype = gisW ? 'Worn' : (gisC ? 'Cons.' : 'Base');
        var gtypeCls = gisW ? 'worn' : (gisC ? 'cons' : 'base');
        var brandCat = (git.brand || 'Gear') + ' · ' + _catLabel(git.category || 'Other');
        html += '<div class="gc-card" data-idx="' + g + '" data-cat="' + _esc(_catLabel(git.category || 'Other')) + '" data-type="' + gtype + '" data-name="' + _esc(git.name || git.displayName || '') + '" data-weight="' + giw + '">'
          + '<div class="gc-card-top">'
          + '<input type="checkbox" class="gc-card-checkbox gc-item-checkbox" data-idx="' + g + '" />'
          + '<div class="gc-card-ico-wrap" aria-hidden="true">' + _catIcon(git.category) + '</div>'
          + '<div class="gc-card-body"><div class="gc-card-name">' + _esc(git.name || git.displayName || 'Item') + '</div>'
          + '<div class="gc-card-brand">' + _esc(brandCat) + '</div>'
          + '</div>'
          + '</div>'
          + '<div class="gc-card-footer">'
          + '<span class="gc-card-wt">' + _fmtCardWt(giw) + '</span>'
          + '<div class="gc-card-actions">'
          + '<span class="gc-card-type ' + gtypeCls + '">' + gtype + '</span>'
          + '<button type="button" class="gc-card-edit gc-edit-item-btn" data-idx="' + g + '">✏️</button>'
          + '</div>'
          + '</div>'
          + '</div>';
      }
      html += '</div>';

      // Table view (hidden by default)
      html += '<div id="gc-view-table" style="display:none;overflow-x:auto;">'
        + '<table class="gc-table"><thead><tr>'
        + '<th><input type="checkbox" id="gc-select-all" class="gc-item-checkbox" title="Select All" /></th>'
        + '<th>Item / Model</th><th>Brand</th><th>Category</th><th>Weight</th><th>Type</th><th></th>'
        + '</tr></thead><tbody>';
      for (var m = 0; m < items.length; m++) {
        var mit = items[m];
        var miw = (typeof mit.weight === 'number' && isFinite(mit.weight)) ? mit.weight : 0;
        var misW = mit.isWorn === true || (typeof mit.markedAsWeightType === 'number' && mit.markedAsWeightType === 1);
        var misC = mit.isConsumable === true || (typeof mit.markedAsWeightType === 'number' && mit.markedAsWeightType === 2);
        var mtype = misW ? 'Worn' : (misC ? 'Cons.' : 'Base');
        var mtypeCls = misW ? 'gc-type-worn' : (misC ? 'gc-type-cons' : 'gc-type-base');
        html += '<tr class="gc-table-row" data-cat="' + _esc(_catLabel(mit.category || 'Other')) + '" data-type="' + mtype + '" data-name="' + _esc(mit.name || mit.displayName || '') + '" data-weight="' + miw + '">'
          + '<td><input type="checkbox" class="gc-item-checkbox" data-idx="' + m + '" /></td>'
          + '<td class="gc-td-name">' + _catIcon(mit.category) + ' ' + _esc(mit.name || mit.displayName || 'Item') + '</td>'
          + '<td class="gc-td-brand">' + _esc(mit.brand || '—') + '</td>'
          + '<td class="gc-td-cat">' + _esc(_catLabel(mit.category || 'Other')) + '</td>'
          + '<td class="gc-td-wt">' + _fmtWeight(miw) + '</td>'
          + '<td><span class="gc-table-type-badge ' + mtypeCls + '">' + mtype + '</span></td>'
          + '<td><button type="button" class="gc-card-edit gc-edit-item-btn" data-idx="' + m + '">✏️</button></td>'
          + '</tr>';
      }
      html += '</tbody></table></div>';

      // Show more / pagination
      if (items.length > 12) {
        html += '<button type="button" class="gc-show-more" id="gc-show-more">↓ Show More · ' + (items.length - 12) + ' remaining</button>';
      }

    } else {
      // Empty full view
      html += '<div class="gc-empty">'
        + '<div class="gc-empty-ico">📦</div>'
        + '<strong class="gc-empty-title">Your Gear Closet is empty</strong>'
        + '<p class="gc-empty-desc">Start building your <span class="gc-empty-accent">ultralight</span> Gear Closet. Add items manually, or load data from a CSV file or the pre-populated defaults.</p>'
        + '<div class="gc-empty-actions">'
        + '<button type="button" class="btn-can btn-can--primary gc-empty-add">➕ Add New Item</button>'
        + '<div class="gc-empty-actions-row">'
        + '<button type="button" class="btn-can gc-ov-import">📥 Import Data</button>'
        + '</div>'
        + '</div></div>';
    }

    html += '</div>'; // close gc-v2-scroll (content scrolls above the footer)

    // Keyboard shortcuts — pinned footer bar. The full sheet is a flex
    // column, so this sits at the flex end: always visible at the bottom
    // of the screen while the grid/table scrolls in gc-v2-scroll above.
    if (totalItems > 0) {
      html += '<div class="gc-kbd-footer">'
        + '<span class="gc-kbd-footer-hdr">⌨️ Shortcuts</span>'
        + '<div class="kbd-item"><span class="kbd-key">⌘</span> K Search</div>'
        + '<div class="kbd-item"><span class="kbd-key">⌘</span> N New Item</div>'
        + '<div class="kbd-item"><span class="kbd-key">⌫</span> Delete</div>'
        + '<div class="kbd-item"><span class="kbd-key">⏎</span> Details</div>'
        + '<div class="kbd-item"><span class="kbd-key">G</span>/<span class="kbd-key">T</span> Grid/Table</div>'
        + '<div class="kbd-item"><span class="kbd-key">Esc</span> Close</div>'
        + '</div>';
    }

    html += '</div>'; // close sheet-full-only
    return html;
  }

  // After a successful add the panel must re-fetch — slotEl._gearFetched
  // guards mount()'s server call, so without resetting it the newly added
  // item would never appear (the dialog only refreshes AllGearManager).
  // Shared by every add entry point (toolbar button, keyboard shortcut,
  // detail-panel fallback) so no path leaves the panel stale.
  function _refreshAfterAdd() {
    var slotEl = (typeof window !== 'undefined' && window.GearClosetPanel) ? window.GearClosetPanel._slotEl : null;
    if (!slotEl) return;
    slotEl._gearFetched = false;
    mount(slotEl);
  }

  function _triggerAddItem() {
    if (typeof window.globalShowAddGearModal === 'function') window.globalShowAddGearModal(_refreshAfterAdd);
    else if (typeof window.globalShowAddGearModalWithPrefilledCategory === 'function') window.globalShowAddGearModalWithPrefilledCategory('', _refreshAfterAdd);
    else if (typeof window.globalOpenGearClosetInline === 'function') window.globalOpenGearClosetInline();
  }

  /* ── Module-level document listeners ──────────────────────────────
   * Registered exactly once per page load (guarded by _docListenersBound)
   * and reading the active slot from GearClosetPanel._slotEl. Keeps the
   * popover outside-click close and the keyboard shortcuts working across
   * remounts without stacking a fresh document listener on every mount.
   */
  var _docListenersBound = false;
  function _bindDocumentListeners() {
    if (_docListenersBound || typeof document === 'undefined') return;
    _docListenersBound = true;

    document.addEventListener('click', function (e) {
      var slotEl = (typeof window !== 'undefined' && window.GearClosetPanel) ? window.GearClosetPanel._slotEl : null;
      if (!slotEl || !slotEl.isConnected) return;
      var wraps = slotEl.querySelectorAll('.ov-pos');
      for (var i = 0; i < wraps.length; i++) {
        var pop = wraps[i].querySelector('.gc-ov-popover');
        if (pop && !pop.hidden && !wraps[i].contains(e.target)) pop.hidden = true;
      }
    });

    document.addEventListener('keydown', function (e) {
      var slotEl = (typeof window !== 'undefined' && window.GearClosetPanel) ? window.GearClosetPanel._slotEl : null;
      if (!slotEl || !slotEl.isConnected) return;
      var tag = (e.target.tagName || '').toUpperCase();
      var inInput = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || e.target.isContentEditable;
      var meta = e.metaKey || e.ctrlKey;
      if (meta && e.key === 'k') { e.preventDefault(); var si = slotEl.querySelector('#gc-panel-search'); if (si) si.focus(); }
      // ⌘N (new item) is a FULL-VIEW-only shortcut: the condensed digest is
      // read-only and must not open the add-item modal (same rule as the
      // hidden add/import affordances). Tradeoff: if a host context ever
      // rendered the full view without a .rail-sheet-wrapper carrying the
      // fullscreen class, the shortcut would stay off — conservatively
      // safe, since the toolbar Add Item button always works in full view.
      if (meta && e.key === 'n') {
        var fullWrap = slotEl.closest ? slotEl.closest('.rail-sheet-wrapper') : null;
        if (fullWrap && fullWrap.classList.contains('fullscreen')) { e.preventDefault(); _triggerAddItem(); }
      }
      if (!inInput && e.key === 'g') { var gb = slotEl.querySelector('.gc-ov-view-grid'); if (gb) gb.click(); }
      if (!inInput && e.key === 't') { var tb = slotEl.querySelector('.gc-ov-view-table'); if (tb) tb.click(); }
    });
  }

  /* ── Mount ────────────────────────────────────────────────────── */
  function mount(slotEl) {
    if (!slotEl) return;
    // Store reference for subpanel callbacks (edit button in detail view)
    if (typeof window !== 'undefined' && window.GearClosetPanel) window.GearClosetPanel._slotEl = slotEl;
    slotEl.innerHTML = _buildHtml();

    // Fetch data in background
    var updateWithItems = function (items) {
      if (Array.isArray(items) && items.length > 0) {
        window.cachedGearItems = items;
        try { if (window.localStorage) window.localStorage.setItem('td_gear_closet', JSON.stringify(items)); } catch (_) { }
        if (slotEl.isConnected) { slotEl.innerHTML = _buildHtml(); bindEvents(slotEl); }
        _notifyGearChanged();
      }
    };

    var fetchFromImporter = function () {
      if (window.GearDataImporter && typeof window.GearDataImporter.getCachedData === 'function') {
        window.GearDataImporter.getCachedData('Master Gear').then(updateWithItems).catch(function () { });
      }
    };

    if (!slotEl._gearFetched) {
      slotEl._gearFetched = true;
      // One authoritative fetch, not two racing sources: the per-user server
      // library (getGearLibraryFull) wins; GearDataImporter is only a
      // fallback when the server call fails, so a stale client cache can
      // never clobber a fresh server response (and no double re-render).
      if (window.API && typeof window.API.rpc === 'function') {
        window.API.rpc('getGearLibraryFull')
          .then(updateWithItems)
          .catch(function (err) {
            // Server library fetch failed (auth/session, offline, or a server
            // error) — fall back to the local importer cache and say so
            // loudly so "saved item never appears" is diagnosable from the
            // console (console.warn is the accepted operational channel).
            console.warn('[GearCloset] getGearLibraryFull failed — falling back to local importer cache:', (err && err.message) || err);
            fetchFromImporter();
          });
      } else {
        console.warn('[GearCloset] window.API.rpc unavailable — using local importer cache only');
        fetchFromImporter();
      }
    }

    _bindDocumentListeners();
    bindEvents(slotEl);
  }

  /* ── Event binding ─────────────────────────────────────────────── */
  function bindEvents(slotEl) {
    // Open full button (condensed) — canonical bottom CTA
    var openFullBtn = slotEl.querySelector('#gc-open-full');
    if (openFullBtn) {
      openFullBtn.addEventListener('click', function () {
        var wrapper = slotEl.closest ? slotEl.closest('.rail-sheet-wrapper') : null;
        if (wrapper) wrapper.classList.add('fullscreen');
      });
    }

    // ── Overflow popover wiring ─────────────────────────────────
    var ovWraps = slotEl.querySelectorAll('.ov-pos');
    for (var o = 0; o < ovWraps.length; o++) {
      (function (ovWrap) {
        var ovBtn = ovWrap.querySelector('.gc-ov-trigger');
        var ovPopover = ovWrap.querySelector('.gc-ov-popover');
        if (!ovBtn || !ovPopover) return;
        ovBtn.addEventListener('click', function (e) {
          e.stopPropagation();
          ovPopover.hidden = !ovPopover.hidden;
        });
        // Outside-click close is handled by the module-level document listener.
        var actions = ovPopover.querySelectorAll('[role^="menuitem"]');
        for (var a = 0; a < actions.length; a++) {
          actions[a].addEventListener('click', function () { ovPopover.hidden = true; });
        }
      })(ovWraps[o]);
    }

    // ── Shared actions ──────────────────────────────────────────
    function _onAll(sel, fn) {
      var els = slotEl.querySelectorAll(sel);
      for (var e = 0; e < els.length; e++) els[e].addEventListener('click', fn);
    }

    // Load Data — ONE entry point for CSV import AND pre-populated defaults
    // (the dialog offers both). Pass onComplete so the panel re-fetches after
    // either path finishes; the old separate Import CSV / Load Defaults
    // buttons (and their one-shot defaults handler) are gone.
    _onAll('.gc-ov-import', function () {
      // The "Remove existing data first" checkbox applies to both CSV and
      // defaults: pass it through so ImportDialog replaces instead of merges.
      var clearFirst = slotEl.querySelector('.gc-ov-clear');
      var importOpts = {
        expectedType: 'gear',
        // Same panel-refresh contract the add-item path uses — one shared
        // helper so add/import refresh behavior stays in lockstep.
        onComplete: _refreshAfterAdd
      };
      if (clearFirst && clearFirst.checked) importOpts.clearFirst = true;
      if (typeof window.globalOpenOnboardingImportDialog === 'function') window.globalOpenOnboardingImportDialog(importOpts);
      else if (typeof window.globalShowImportDialog === 'function') window.globalShowImportDialog();
      else if (typeof window.globalClickSelectFile === 'function') window.globalClickSelectFile();
    });

    // Export
    _onAll('.gc-ov-export', function () {
      if (typeof window.globalExportGearLibraryToCsv === 'function') window.globalExportGearLibraryToCsv();
    });

    // Refresh
    _onAll('.gc-ov-refresh', function () { slotEl._gearFetched = false; mount(slotEl); });

    // ── View toggle (Grid / Table) ──────────────────────────────
    var gridViewBtn = slotEl.querySelector('.gc-ov-view-grid');
    var tableViewBtn = slotEl.querySelector('.gc-ov-view-table');
    var gridEl = slotEl.querySelector('#gc-view-grid');
    var tableEl = slotEl.querySelector('#gc-view-table');
    if (gridViewBtn && tableViewBtn && gridEl && tableEl) {
      function setView(isGrid) {
        gridEl.style.display = isGrid ? 'grid' : 'none';
        tableEl.style.display = isGrid ? 'none' : 'block';
        gridViewBtn.setAttribute('aria-checked', isGrid ? 'true' : 'false');
        tableViewBtn.setAttribute('aria-checked', isGrid ? 'false' : 'true');
        try { window.localStorage.setItem('td_gc_view', isGrid ? 'grid' : 'table'); } catch (_) { }
      }
      gridViewBtn.addEventListener('click', function () { setView(true); });
      tableViewBtn.addEventListener('click', function () { setView(false); });
      try { if (window.localStorage.getItem('td_gc_view') === 'table') setView(false); } catch (_) { }
    }

    // ── Sort ────────────────────────────────────────────────────
    var allSort = slotEl.querySelectorAll('.gc-sort-name, .gc-sort-weight, .gc-sort-cat');
    function applySort(key) {
      // Update aria states
      for (var s = 0; s < allSort.length; s++) {
        allSort[s].setAttribute('aria-checked', allSort[s].classList.contains('gc-sort-' + key) ? 'true' : 'false');
      }
      // Sort grid
      if (gridEl) {
        var cards = Array.prototype.slice.call(gridEl.children);
        cards.sort(function (a, b) {
          var va = a.getAttribute('data-' + key) || '';
          var vb = b.getAttribute('data-' + key) || '';
          if (key === 'weight') return parseFloat(va) - parseFloat(vb);
          return va.localeCompare(vb);
        });
        cards.forEach(function (c) { gridEl.appendChild(c); });
      }
      // Sort table
      if (tableEl) {
        var tbody = tableEl.querySelector('tbody');
        if (tbody) {
          var rows = Array.prototype.slice.call(tbody.children);
          rows.sort(function (a, b) {
            var va = a.getAttribute('data-' + key) || '';
            var vb = b.getAttribute('data-' + key) || '';
            if (key === 'weight') return parseFloat(va) - parseFloat(vb);
            return va.localeCompare(vb);
          });
          rows.forEach(function (r) { tbody.appendChild(r); });
        }
      }
    }
    _onAll('.gc-sort-name', function () { applySort('name'); });
    _onAll('.gc-sort-weight', function () { applySort('weight'); });
    _onAll('.gc-sort-cat', function () { applySort('cat'); });

    // ── Group-by toggle ─────────────────────────────────────────
    var groupByBtn = slotEl.querySelector('.gc-ov-groupby');
    if (groupByBtn && gridEl) {
      groupByBtn.addEventListener('click', function () {
        var isOn = groupByBtn.getAttribute('aria-checked') === 'true';
        groupByBtn.setAttribute('aria-checked', isOn ? 'false' : 'true');
        var track = groupByBtn.querySelector('.ov-toggle-track');
        if (track) track.classList.toggle('on', !isOn);
        try { window.localStorage.setItem('td_gc_groupby', isOn ? '0' : '1'); } catch (_) { }
        if (!isOn) applySort('cat');
      });
      try { if (window.localStorage.getItem('td_gc_groupby') === '1') { groupByBtn.setAttribute('aria-checked', 'true'); var tr = groupByBtn.querySelector('.ov-toggle-track'); if (tr) tr.classList.add('on'); } } catch (_) { }
    }

    // ── Add item button ─────────────────────────────────────────
    var addBtn = slotEl.querySelector('#gc-add-item-full');
    if (addBtn) addBtn.addEventListener('click', _triggerAddItem);
    // Empty-state add buttons
    var emptyAddBtns = slotEl.querySelectorAll('.gc-empty-add');
    for (var ea = 0; ea < emptyAddBtns.length; ea++) {
      emptyAddBtns[ea].addEventListener('click', _triggerAddItem);
    }

    // ── Select all / selection counter / bulk bar ──────────────
    var selectAll = slotEl.querySelector('#gc-select-all');
    var checkboxes = slotEl.querySelectorAll('.gc-item-checkbox');
    var selCountEl = slotEl.querySelector('#gc-selected-count');
    var bulkBar = slotEl.querySelector('#gc-bulk-bar');
    var bulkCountEl = slotEl.querySelector('#gc-bulk-count');
    var bulkWtEl = slotEl.querySelector('#gc-bulk-wt');
    var bulkSelectAll = slotEl.querySelector('#gc-bulk-select-all');
    function updateCount() {
      var items = _readItems();
      var selectedMap = {};
      var tw = 0;

      for (var c = 0; c < checkboxes.length; c++) {
        var cb = checkboxes[c];
        var idxAttr = cb.getAttribute('data-idx');
        var card = cb.closest('.gc-card');
        var tr = cb.closest('tr');

        if (cb.checked) {
          if (card) card.classList.add('selected');
          if (tr) tr.classList.add('selected');
          if (idxAttr !== null && !selectedMap[idxAttr]) {
            selectedMap[idxAttr] = true;
            var idx = parseInt(idxAttr, 10);
            if (items[idx]) tw += (typeof items[idx].weight === 'number' && isFinite(items[idx].weight)) ? items[idx].weight : 0;
          }
        } else {
          if (card) card.classList.remove('selected');
          if (tr) tr.classList.remove('selected');
        }
      }

      var selectedKeys = Object.keys(selectedMap);
      var selectedCount = selectedKeys.length;
      var totalItemsCount = items.length;

      if (selCountEl) selCountEl.textContent = selectedCount;
      if (bulkBar) bulkBar.hidden = selectedCount === 0;
      if (bulkCountEl) bulkCountEl.textContent = selectedCount;
      if (bulkWtEl) bulkWtEl.textContent = 'Total: ' + _fmtWeight(tw);

      var isAllSelected = (totalItemsCount > 0 && selectedCount === totalItemsCount);
      var isSomeSelected = (selectedCount > 0 && selectedCount < totalItemsCount);

      if (bulkSelectAll) {
        bulkSelectAll.checked = isAllSelected;
        bulkSelectAll.indeterminate = isSomeSelected;
      }
      if (selectAll) {
        selectAll.checked = isAllSelected;
        selectAll.indeterminate = isSomeSelected;
      }
    }

    function syncCheckboxGroup(targetCb) {
      var idxAttr = targetCb.getAttribute('data-idx');
      if (idxAttr !== null) {
        for (var c = 0; c < checkboxes.length; c++) {
          if (checkboxes[c].getAttribute('data-idx') === idxAttr) {
            checkboxes[c].checked = targetCb.checked;
          }
        }
      }
      updateCount();
    }

    function toggleAll(chk) {
      for (var c = 0; c < checkboxes.length; c++) checkboxes[c].checked = chk;
      updateCount();
    }

    if (selectAll) selectAll.addEventListener('change', function () { toggleAll(selectAll.checked); });
    if (bulkSelectAll) bulkSelectAll.addEventListener('change', function () { toggleAll(bulkSelectAll.checked); });
    for (var c = 0; c < checkboxes.length; c++) {
      checkboxes[c].addEventListener('click', function (e) { e.stopPropagation(); });
      checkboxes[c].addEventListener('change', function () { syncCheckboxGroup(this); });
    }

    // ── Bulk delete & export ────────────────────────────────────
    function _getSelectedIndices() {
      var map = {};
      for (var c = 0; c < checkboxes.length; c++) {
        if (checkboxes[c].checked) {
          var idxAttr = checkboxes[c].getAttribute('data-idx');
          if (idxAttr !== null && !isNaN(idxAttr)) map[idxAttr] = true;
        }
      }
      return Object.keys(map).map(function (k) { return parseInt(k, 10); });
    }

    var bulkDel = slotEl.querySelector('.gc-bulk-delete');
    function _getItemName(it) {
      if (!it) return '';
      if (typeof it === 'string') return it.trim();
      if (Array.isArray(it)) return (it[0] || '').toString().trim();
      var nm = it.name || it.item || it.displayName || it.Item || it['Item Name'] || it.title || it.label || '';
      return String(nm || '').trim();
    }

    if (bulkDel) {
      bulkDel.addEventListener('click', function () {
        var items = _readItems();
        var toDeleteIndices = _getSelectedIndices();
        console.warn('[GearCloset] Bulk delete clicked. Selected indices:', toDeleteIndices);
        if (!toDeleteIndices.length) {
          console.warn('[GearCloset] Bulk delete aborted: no items selected');
          return;
        }

        var targetItems = toDeleteIndices.map(function (idx) { return items[idx]; }).filter(Boolean);
        console.warn('[GearCloset] Target items for bulk delete count:', targetItems.length);

        var executeDelete = function () {
          console.warn('[GearCloset] Starting bulk delete execution for', targetItems.length, 'items');

          // Progress overlay
          var progressEl = document.createElement('div');
          progressEl.className = 'gc-delete-progress-overlay';
          progressEl.style.cssText = 'position:absolute;inset:0;background:rgba(15,23,42,0.92);backdrop-filter:blur(8px);z-index:999;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:14px;color:#f8fafc;font-weight:600;font-size:14px;';
          progressEl.innerHTML = '<div style="width:32px;height:32px;border:3px solid rgba(255,255,255,0.2);border-top-color:#38bdf8;border-radius:50%;animation:gcSpin 0.8s linear infinite;"></div>'
            + '<style>@keyframes gcSpin { to { transform: rotate(360deg); } }</style>'
            + '<div class="gc-progress-text" style="letter-spacing:0.02em;">Deleting 0 / ' + targetItems.length + ' items...</div>'
            + '<div style="width:220px;height:6px;background:rgba(255,255,255,0.12);border-radius:3px;overflow:hidden;"><div class="gc-progress-bar" style="width:0%;height:100%;background:linear-gradient(90deg,#38bdf8,#818cf8);transition:width 0.15s ease;"></div></div>';
          if (getComputedStyle(slotEl).position === 'static') {
            slotEl.style.position = 'relative';
          }
          slotEl.appendChild(progressEl);

          // 1. Remove from in-memory cache & localStorage
          var remaining = items.filter(function (it, idx) { return toDeleteIndices.indexOf(idx) === -1; });
          window.cachedGearItems = remaining;
          try {
            if (window.localStorage) {
              window.localStorage.setItem('td_gear_closet', JSON.stringify(remaining));
              window.localStorage.setItem('trip_dialed_master_gear_cache', JSON.stringify(remaining));
              console.warn('[GearCloset] LocalStorage updated with remaining count:', remaining.length);
            }
          } catch (e) {
            console.warn('[GearCloset] LocalStorage error:', e);
          }
          _notifyGearChanged();

          // 2. Remove from GearRepository
          if (window.GearRepository) {
            targetItems.forEach(function (it) {
              if (it && it.id && typeof window.GearRepository.deleteItem === 'function') {
                window.GearRepository.deleteItem(it.id);
              }
            });
            if (typeof window.GearRepository.save === 'function') window.GearRepository.save();
          }

          // 3. Clear browser AppCache for gear library
          try {
            if (window.AppCache) {
              if (typeof window.AppCache.invalidate === 'function') window.AppCache.invalidate('gear-import');
              if (typeof window.AppCache.clear === 'function') window.AppCache.clear('getGearLibraryFull');
            }
            if (window.parent && window.parent.AppCache) {
              if (typeof window.parent.AppCache.invalidate === 'function') window.parent.AppCache.invalidate('gear-import');
              if (typeof window.parent.AppCache.clear === 'function') window.parent.AppCache.clear('getGearLibraryFull');
            }
          } catch (_) { }

          // 4. Resolve API instance & extract item names
          var api = (typeof window !== 'undefined' && window.API && typeof window.API.rpc === 'function') ? window.API : (typeof window !== 'undefined' && window.parent && window.parent.API && typeof window.parent.API.rpc === 'function' ? window.parent.API : null);
          console.warn('[GearCloset] Resolved API object:', !!api);

          var itemNames = targetItems.map(_getItemName).filter(Boolean);
          console.warn('[GearCloset] Extracted target item names count:', itemNames.length, 'Sample:', itemNames.slice(0, 3));

          var completed = 0;
          var total = itemNames.length || 1;

          function updateProgress() {
            completed++;
            var pct = Math.min(100, Math.round((completed / total) * 100));
            var txt = progressEl.querySelector('.gc-progress-text');
            var bar = progressEl.querySelector('.gc-progress-bar');
            if (txt) txt.textContent = 'Deleting ' + completed + ' / ' + total + ' items...';
            if (bar) bar.style.width = pct + '%';
          }

          var promises = [];
          if (api && itemNames.length) {
            itemNames.forEach(function (nm) {
              console.warn('[GearCloset] Calling deleteGearItemServer RPC for name:', nm);
              var p = api.rpc('deleteGearItemServer', nm)
                .then(function (res) {
                  console.warn('[GearCloset] Server delete success for:', nm, res);
                  updateProgress();
                })
                .catch(function (err) {
                  console.warn('[GearCloset] Server delete error for:', nm, err);
                  updateProgress();
                });
              promises.push(p);
            });
          } else {
            console.warn('[GearCloset] API unavailable or no item names found. Direct local deletion complete.');
          }

          Promise.all(promises).finally(function () {
            console.warn('[GearCloset] All server RPC delete operations finished.');
            if (progressEl.parentNode) progressEl.parentNode.removeChild(progressEl);
            slotEl._gearFetched = true;
            mount(slotEl);
          });
        };

        var confirmOpts = {
          title: 'Delete ' + targetItems.length + ' Item' + (targetItems.length > 1 ? 's' : '') + '?',
          message: 'Selected gear items will be permanently removed from your Gear Closet.',
          confirmLabel: 'Delete',
          cancelLabel: 'Cancel',
          onConfirm: executeDelete
        };

        if (typeof window.globalShowDeleteConfirmModal === 'function') {
          console.warn('[GearCloset] Showing globalShowDeleteConfirmModal for bulk delete');
          window.globalShowDeleteConfirmModal(confirmOpts);
        } else if (typeof window.globalShowConfirmDialogV2 === 'function') {
          console.warn('[GearCloset] Showing globalShowConfirmDialogV2 for bulk delete');
          window.globalShowConfirmDialogV2(confirmOpts);
        } else if (typeof window.globalShowConfirmDialog === 'function') {
          console.warn('[GearCloset] Showing globalShowConfirmDialog for bulk delete');
          window.globalShowConfirmDialog(confirmOpts);
        } else {
          console.warn('[GearCloset] Executing bulk delete directly (no modal)');
          executeDelete();
        }
      });
    }

    var bulkExp = slotEl.querySelector('.gc-bulk-export');
    if (bulkExp) {
      bulkExp.addEventListener('click', function () {
        var items = _readItems();
        var selIndices = _getSelectedIndices();
        var selectedItems = selIndices.map(function (idx) { return items[idx]; }).filter(Boolean);
        if (selectedItems.length && typeof window.globalExportGearLibraryToCsv === 'function') {
          window.globalExportGearLibraryToCsv(selectedItems);
        }
      });
    }

    // ── Show more ──────────────────────────────────────────────
    var showMore = slotEl.querySelector('#gc-show-more');
    if (showMore) {
      showMore.addEventListener('click', function () {
        var wrapper = slotEl.closest ? slotEl.closest('.rail-sheet-wrapper') : null;
        if (wrapper) wrapper.classList.add('fullscreen');
      });
    }

    // ── Search filter ───────────────────────────────────────────
    var searchInput = slotEl.querySelector('#gc-panel-search');
    if (searchInput) {
      searchInput.addEventListener('input', function () {
        var q = (searchInput.value || '').toLowerCase().trim();
        var cards = slotEl.querySelectorAll('.gc-card');
        var rows = slotEl.querySelectorAll('.gc-table-row');
        for (var i = 0; i < cards.length; i++) {
          cards[i].style.display = (!q || (cards[i].textContent || '').toLowerCase().indexOf(q) !== -1) ? '' : 'none';
        }
        for (var j = 0; j < rows.length; j++) {
          rows[j].style.display = (!q || (rows[j].textContent || '').toLowerCase().indexOf(q) !== -1) ? '' : 'none';
        }
        var clearBtn = slotEl.querySelector('#gc-search-clear');
        if (clearBtn) clearBtn.hidden = !q;
      });
      var clearBtn = slotEl.querySelector('#gc-search-clear');
      if (clearBtn) {
        clearBtn.addEventListener('click', function () {
          searchInput.value = '';
          searchInput.dispatchEvent(new Event('input'));
        });
      }
    }

    // ── Category chip filter ────────────────────────────────────
    var chips = slotEl.querySelectorAll('.gc-chip');
    for (var chi = 0; chi < chips.length; chi++) {
      chips[chi].addEventListener('click', function () {
        for (var x = 0; x < chips.length; x++) chips[x].classList.remove('active');
        this.classList.add('active');
        var selCat = this.getAttribute('data-cat');
        var cards = slotEl.querySelectorAll('.gc-card');
        var rows = slotEl.querySelectorAll('.gc-table-row');
        for (var i = 0; i < cards.length; i++) {
          cards[i].style.display = (selCat === 'all' || cards[i].getAttribute('data-cat') === selCat) ? '' : 'none';
        }
        for (var j = 0; j < rows.length; j++) {
          rows[j].style.display = (selCat === 'all' || rows[j].getAttribute('data-cat') === selCat) ? '' : 'none';
        }
      });
    }

    // ── Edit buttons ────────────────────────────────────────────
    var editBtns = slotEl.querySelectorAll('.gc-edit-item-btn');
    for (var ei = 0; ei < editBtns.length; ei++) {
      editBtns[ei].addEventListener('click', function (e) {
        e.stopPropagation();
        var idx = parseInt(this.getAttribute('data-idx'), 10);
        var items = _readItems();
        var item = items[idx];
        _openEditForm(item, idx, slotEl);
      });
    }

    // ── Card click → detail view ───────────────────────────────
    var cards = slotEl.querySelectorAll('.gc-card');
    for (var ci = 0; ci < cards.length; ci++) {
      cards[ci].addEventListener('click', function (e) {
        if (e.target.closest('input[type="checkbox"]') || e.target.closest('.gc-card-edit')) return;
        var idx = parseInt(this.getAttribute('data-idx'), 10);
        var items = _readItems();
        var item = items[idx];
        if (item) _openDetailPanel(item, idx);
      });
    }

    // ── Table row click → detail view ──────────────────────────
    var tableRows = slotEl.querySelectorAll('.gc-table-row');
    for (var tri = 0; tri < tableRows.length; tri++) {
      tableRows[tri].addEventListener('click', function (e) {
        if (e.target.closest('input[type="checkbox"]') || e.target.closest('.gc-table-edit-btn')) return;
        var checkbox = this.querySelector('.gc-item-checkbox');
        if (!checkbox) return;
        var idx = parseInt(checkbox.getAttribute('data-idx'), 10);
        var items = _readItems();
        var item = items[idx];
        if (item) _openDetailPanel(item, idx);
      });
    }

    // Keyboard shortcuts live on the module-level document listener (see
    // _bindDocumentListeners) so remounts never stack duplicate handlers.
  }

  function _openEditForm(item, idx, slotEl) {
    if (item && typeof window.globalShowEditGearModal === 'function') {
      window.globalShowEditGearModal(item, function () { slotEl._gearFetched = false; mount(slotEl); });
    } else if (typeof window.globalShowAddGearModal === 'function') {
      window.globalShowAddGearModal(_refreshAfterAdd);
    }
  }

  function _openDetailPanel(item, idx) {
    if (!item) return;
    var itemW = (typeof item.weight === 'number' && isFinite(item.weight)) ? item.weight : 0;
    var isW = item.isWorn === true || (typeof item.markedAsWeightType === 'number' && item.markedAsWeightType === 1);
    var isC = item.isConsumable === true || (typeof item.markedAsWeightType === 'number' && item.markedAsWeightType === 2);
    var typeLabel = isW ? 'Worn' : (isC ? 'Consumable' : 'Base Pack');
    var typeBadgeClass = isW ? 'gc-detail-badge--worn' : (isC ? 'gc-detail-badge--consumable' : 'gc-detail-badge--base');
    var typeEmoji = isW ? '👕' : (isC ? '⚡' : '🎒');
    var brandStr = item.brand || 'Gear';
    var catName = item.category || 'Other';
    var iconHtml = window.globalGetGearIcon ? window.globalGetGearIcon(item.name || '', item.category) : _catIcon(item.category);
    var formattedWeight = itemW >= 1000
      ? (itemW / 1000).toFixed(1) + ' <span style="color:var(--text-tertiary,#64748b);font-weight:400;">kg</span>'
      : Math.round(itemW) + ' <span style="color:var(--text-tertiary,#64748b);font-weight:400;">g</span>';

    // ── Add Gear dialog parity fields ──────────────────────────────────
    // Product link: only http(s) URLs are rendered (never javascript:/data:)
    // and the href/text are escaped (AGENTS.md §3.6).
    var urlVal = (typeof item.url === 'string' && /^https?:\/\//i.test(item.url)) ? item.url : '';
    var hasImg = typeof item.imgUrl === 'string' && /^https?:\/\//i.test(item.imgUrl);
    // Best-for-temp / activity — same pill vocabulary as the dialog. The row
    // is hidden when BOTH carry the dialog default ('any') so a full
    // 'Any Temp / Any Activity' row doesn't add height for every item that
    // never set a specific spec.
    var tempVal = item.bestForTemp ? (TEMP_LABELS[item.bestForTemp] || item.bestForTemp) : '';
    var actVal = item.bestForActivity ? (ACT_LABELS[item.bestForActivity] || item.bestForActivity) : '';
    var hasSpec = !!((item.bestForTemp && item.bestForTemp !== 'any') ||
      (item.bestForActivity && item.bestForActivity !== 'any'));
    // Tags: stored as an array, or as a ';'/','-separated string (CSV export).
    // Falsy entries are filtered in BOTH shapes so a stray '' never renders
    // an empty chip.
    var tagList = [];
    if (Array.isArray(item.tags)) tagList = item.tags.filter(Boolean);
    else if (typeof item.tags === 'string' && item.tags.trim()) tagList = item.tags.split(/[;,]/).map(function (s) { return s.trim(); }).filter(Boolean);
    // Notes & Specs (the dialog's desc field) + legacy separate notes.
    var descVal = item.desc || item.description || '';
    var notesVal = (item.notes && item.notes !== descVal) ? item.notes : '';

    // Hero Visual Media Banner (when gear photo exists)
    var mediaBannerHtml = '';
    if (hasImg) {
      mediaBannerHtml = '<div class="sp-detail-media" style="background-image:url(\'' + _escUrl(item.imgUrl) + '\')">'
        + '<div class="sp-detail-media-overlay">'
        + '<div class="sp-detail-media-badges">'
        + '<span class="sp-detail-media-cat">' + iconHtml + ' ' + _esc(_catLabel(catName)) + '</span>'
        + '<span class="sp-detail-media-type ' + typeBadgeClass + '">' + typeEmoji + ' ' + typeLabel + '</span>'
        + '</div>'
        + '<button type="button" class="sp-detail-media-zoom-btn" data-gc-detail="image" data-gc-img="' + _esc(item.imgUrl) + '" data-gc-img-name="' + _esc(item.name || item.displayName || '') + '" title="View Full Image">🔍 View Image</button>'
        + '</div>'
        + '</div>';
    }

    var tagsHtml = '';
    if (tagList.length) {
      var tagChips = '';
      for (var tg = 0; tg < tagList.length; tg++) {
        tagChips += '<span class="sp-detail-tag">' + _esc(tagList[tg]) + '</span>';
      }
      tagsHtml = '<div class="sp-detail-cell pp-mb12 sp-detail-tags-box"><label>#️⃣ Tags</label><div class="val"><div class="sp-detail-tags">' + tagChips + '</div></div></div>';
    }

    var productLinkHtml = '';
    if (urlVal) {
      productLinkHtml = '<div class="sp-detail-cell pp-mb12 sp-detail-link-box">'
        + '<label>🔗 Product Link</label>'
        + '<div class="val">'
        + '<a href="' + _esc(urlVal) + '" target="_blank" rel="noopener noreferrer" class="sp-detail-ext-link">'
        + '<span>Open product page</span>'
        + '<span class="sp-detail-ext-ico" aria-hidden="true">↗</span>'
        + '</a>'
        + '</div>'
        + '</div>';
    }

    var html = '<div class="sp-detail-wrap">'
      + mediaBannerHtml
      + '<div class="sp-detail-hero' + (hasImg ? ' sp-detail-hero--with-media' : '') + '">'
      + (!hasImg ? '<div class="sp-detail-ico">' + iconHtml + '</div>' : '')
      + '<div class="sp-detail-title-group">'
      + '<div class="sp-detail-name">' + _esc(item.name || item.displayName || 'Item') + '</div>'
      + '<div class="sp-detail-sub">' + _esc(brandStr) + ' · <strong style="color:var(--accent,#06b6d4);">' + _esc(_catLabel(catName)) + '</strong></div>'
      + (!hasImg ? '<div class="sp-detail-badges"><span class="sp-detail-type-badge ' + typeBadgeClass + '">' + typeEmoji + ' ' + typeLabel + '</span></div>' : '')
      + '</div>'
      + '</div>'
      + '<div class="sp-detail-body">'
      + '<div class="sp-detail-row">'
      + '<div class="sp-detail-cell"><label>⚖️ Weight</label><div class="val sp-detail-val-wt">' + formattedWeight + '</div></div>'
      + '<div class="sp-detail-cell"><label>📋 Type</label><div class="val" style="color:var(--accent,#06b6d4);">' + typeLabel + '</div></div>'
      + '</div>'
      // Best-for-temp + activity — mirrors the Add Gear dialog advanced specs
      + (hasSpec ? '<div class="sp-detail-row">'
        + '<div class="sp-detail-cell"><label>🌡️ Best For Temp</label><div class="val">' + _esc(tempVal || '—') + '</div></div>'
        + '<div class="sp-detail-cell"><label>🏃 Best For Activity</label><div class="val">' + _esc(actVal || '—') + '</div></div>'
        + '</div>' : '')
      + productLinkHtml
      + tagsHtml
      + (descVal ? '<div class="sp-detail-cell pp-mb12 sp-detail-notes-box"><label>📝 Notes &amp; Specs</label><div class="val" style="color:var(--text-secondary,#94a3b8);font-weight:400;line-height:1.5;">' + _esc(descVal) + '</div></div>' : '')
      + (notesVal ? '<div class="sp-detail-cell pp-mb12 sp-detail-notes-box"><label>📝 Notes</label><div class="val" style="color:var(--text-secondary,#94a3b8);font-weight:400;line-height:1.5;">' + _esc(notesVal) + '</div></div>' : '')
      + '<div class="sp-detail-actions">'
      + '<button type="button" class="sp-btn sp-btn--primary" data-gc-detail="edit" data-gc-idx="' + idx + '">✏️ Edit</button>'
      + '<button type="button" class="sp-btn sp-btn--ghost sp-detail-link" data-gc-detail="duplicate" data-gc-idx="' + idx + '">🔄 Duplicate</button>'
      + '<button type="button" class="sp-btn sp-btn--danger" data-gc-detail="delete" data-gc-idx="' + idx + '">🗑 Delete</button>'
      + '</div>'
      + '<div class="sp-detail-links">'
      + '<button type="button" class="sp-detail-link" data-gc-detail="trip" data-gc-idx="' + idx + '">📋 Add to Current Trip</button>'
      + '<button type="button" class="sp-detail-link" data-gc-detail="optimizer" data-gc-idx="' + idx + '">📊 View in Optimizer</button>'
      + '</div>'
      + '</div></div>';
    if (typeof window !== 'undefined' && window.globalRightInspector && typeof window.globalRightInspector.openSubPanel === 'function') {
      window.globalRightInspector.openSubPanel('gear-detail', { title: _esc(item.name || 'Gear Item'), icon: (window.globalGetGearIcon ? window.globalGetGearIcon(item.name || '', item.category) : _catIcon(item.category)), props: { html: html } });
    }
  }

  if (typeof window !== 'undefined') {
    window.globalEditGearItemFromDetail = function (idx) {
      var items = _readItems();
      var item = items[idx];
      var slotEl = window.GearClosetPanel && window.GearClosetPanel._slotEl;
      if (item && slotEl) {
        _openEditForm(item, idx, slotEl);
      }
    };

    window.globalDeleteGearItemFromDetail = function (idx) {
      var items = _readItems();
      var item = items[idx];
      console.warn('[GearCloset] globalDeleteGearItemFromDetail triggered for index:', idx, 'item:', item);
      if (!item) return;

      var runDelete = function () {
        console.warn('[GearCloset] Executing single item deletion for:', item.name || item.id);
        var remaining = items.filter(function (it, i) { return i !== idx; });
        window.cachedGearItems = remaining;
        try {
          if (window.localStorage) {
            window.localStorage.setItem('td_gear_closet', JSON.stringify(remaining));
            window.localStorage.setItem('trip_dialed_master_gear_cache', JSON.stringify(remaining));
            console.warn('[GearCloset] Updated local storage on single delete, remaining:', remaining.length);
          }
        } catch (e) {
          console.warn('[GearCloset] LocalStorage error on single delete:', e);
        }
        _notifyGearChanged();
        if (window.GearRepository) {
          if (item.id && typeof window.GearRepository.deleteItem === 'function') {
            window.GearRepository.deleteItem(item.id);
            console.warn('[GearCloset] Called GearRepository.deleteItem:', item.id);
          }
          if (typeof window.GearRepository.save === 'function') window.GearRepository.save();
        }

        // Clear AppCache
        try {
          if (window.AppCache) {
            if (typeof window.AppCache.invalidate === 'function') window.AppCache.invalidate('gear-import');
            if (typeof window.AppCache.clear === 'function') window.AppCache.clear('getGearLibraryFull');
          }
          if (window.parent && window.parent.AppCache) {
            if (typeof window.parent.AppCache.invalidate === 'function') window.parent.AppCache.invalidate('gear-import');
            if (typeof window.parent.AppCache.clear === 'function') window.parent.AppCache.clear('getGearLibraryFull');
          }
        } catch (_) { }

        var finishDelete = function () {
          if (window.globalRightInspector) window.globalRightInspector.close();
          var slotEl = window.GearClosetPanel && window.GearClosetPanel._slotEl;
          if (slotEl) {
            slotEl._gearFetched = true;
            mount(slotEl);
          }
        };

        var api = (typeof window !== 'undefined' && window.API && typeof window.API.rpc === 'function') ? window.API : (typeof window !== 'undefined' && window.parent && window.parent.API && typeof window.parent.API.rpc === 'function' ? window.parent.API : null);
        var nm = _getItemName(item);
        if (api && nm) {
          console.warn('[GearCloset] Dispatching RPC deleteGearItemServer for single item:', nm);
          api.rpc('deleteGearItemServer', nm)
            .then(function (res) {
              console.warn('[GearCloset] RPC delete success for single item:', nm, res);
              finishDelete();
            })
            .catch(function (err) {
              console.warn('[GearCloset] RPC delete error for single item:', nm, err);
              finishDelete();
            });
        } else {
          console.warn('[GearCloset] Single delete fallback (no API or no name):', nm);
          finishDelete();
        }
      };

      var singleConfirmOpts = {
        title: 'Delete this item?',
        message: '"' + (item.name || item.displayName || 'Item') + '" will be permanently removed from your Gear Closet.',
        confirmLabel: 'Delete',
        cancelLabel: 'Cancel',
        onConfirm: runDelete
      };

      if (typeof window.globalShowDeleteConfirmModal === 'function') {
        console.warn('[GearCloset] Showing globalShowDeleteConfirmModal for single delete');
        window.globalShowDeleteConfirmModal(singleConfirmOpts);
      } else if (typeof window.globalShowConfirmDialogV2 === 'function') {
        console.warn('[GearCloset] Showing globalShowConfirmDialogV2 for single delete');
        window.globalShowConfirmDialogV2(singleConfirmOpts);
      } else if (typeof window.globalShowConfirmDialog === 'function') {
        console.warn('[GearCloset] Showing globalShowConfirmDialog for single delete');
        window.globalShowConfirmDialog(singleConfirmOpts);
      } else {
        console.warn('[GearCloset] Running single delete directly (no modal)');
        runDelete();
      }
    };

    window.globalDuplicateGearFromDetail = function (idx) {
      var items = _readItems();
      var item = items[idx];
      if (!item) return;
      var dup = Object.assign({}, item);
      delete dup.id;
      delete dup._id;
      dup.name = (dup.name || dup.displayName || 'Item') + ' (Copy)';

      items.push(dup);
      window.cachedGearItems = items;
      try {
        if (window.localStorage) {
          window.localStorage.setItem('td_gear_closet', JSON.stringify(items));
          window.localStorage.setItem('trip_dialed_master_gear_cache', JSON.stringify(items));
        }
      } catch (_) { }
      _notifyGearChanged();
      if (window.GearRepository && typeof window.GearRepository.createItem === 'function') {
        window.GearRepository.createItem(dup);
        if (typeof window.GearRepository.save === 'function') window.GearRepository.save();
      }
      if (window.API && typeof window.API.rpc === 'function') {
        // 'saveGearItem' is NOT an allowlisted RPC — it rejected silently and
        // the copy resurrected on the next server fetch. addGearItemServer is
        // the allowlisted write and mirrors into the sheets Master Gear.
        window.API.rpc('addGearItemServer', dup).catch(function () { });
      }

      var slotEl = window.GearClosetPanel && window.GearClosetPanel._slotEl;
      if (slotEl) {
        slotEl._gearFetched = true;
        mount(slotEl);
      }
      _openDetailPanel(dup, items.length - 1);
    };

    window.globalAddGearToTripFromDetail = function (idx) {
      var items = _readItems();
      var item = items[idx];
      if (!item) return;
      try {
        var draftRaw = window.localStorage.getItem('td_shell_designer_draft');
        var draft = draftRaw ? JSON.parse(draftRaw) : {};
        if (!draft.gearItems) draft.gearItems = [];
        var exists = draft.gearItems.some(function (g) { return g.name === item.name; });
        if (!exists) {
          draft.gearItems.push(Object.assign({}, item));
          window.localStorage.setItem('td_shell_designer_draft', JSON.stringify(draft));
          if (typeof window.globalShowToast === 'function') {
            window.globalShowToast('Added "' + item.name + '" to Current Trip', 'success');
          }
        } else {
          if (typeof window.globalShowToast === 'function') {
            window.globalShowToast('"' + item.name + '" is already in Current Trip', 'info');
          }
        }
      } catch (_) { }
    };

    window.globalViewGearInOptimizerFromDetail = function (idx) {
      if (typeof window.globalShowPanel === 'function') {
        window.globalShowPanel('optimizer');
      }
    };
  }

  /* ── Panel export ──────────────────────────────────────────────── */
  var GearClosetPanel = {
    mount: mount,
    unmount: function (slotEl) {
      // Detach the active-slot reference so the module-level listeners stop
      // acting on a removed slot (they are registered once per page load).
      if (slotEl && window.GearClosetPanel && window.GearClosetPanel._slotEl === slotEl) {
        window.GearClosetPanel._slotEl = null;
      }
    },
    refresh: mount,
    getContent: function () { return _buildHtml(); }
  };

  if (typeof window !== 'undefined') {
    window.GearClosetPanel = GearClosetPanel;

    // Delegated click handling for the inspector subpanel detail actions
    // (registered once per page load). Data-attribute routed so no
    // user-controlled value is interpolated into an inline handler.
    if (typeof document !== 'undefined' && !window._gcDetailDelegated) {
      window._gcDetailDelegated = true;
      document.addEventListener('click', function (e) {
        var btn = e.target && e.target.closest ? e.target.closest('[data-gc-detail]') : null;
        if (!btn) return;
        var action = btn.getAttribute('data-gc-detail');
        var idx = parseInt(btn.getAttribute('data-gc-idx'), 10);
        if (action === 'edit') { if (window.globalEditGearItemFromDetail) window.globalEditGearItemFromDetail(idx); }
        else if (action === 'delete') { if (window.globalDeleteGearItemFromDetail) window.globalDeleteGearItemFromDetail(idx); }
        else if (action === 'trip') { if (window.globalAddGearToTripFromDetail) window.globalAddGearToTripFromDetail(idx); }
        else if (action === 'optimizer') { if (window.globalViewGearInOptimizerFromDetail) window.globalViewGearInOptimizerFromDetail(idx); }
        else if (action === 'duplicate') { if (window.globalDuplicateGearFromDetail) window.globalDuplicateGearFromDetail(idx); }
        else if (action === 'image') {
          var imgUrl = btn.getAttribute('data-gc-img');
          var imgName = btn.getAttribute('data-gc-img-name') || '';
          if (window.globalShowImagePreview) window.globalShowImagePreview(imgUrl, imgName, e);
        }
      }, true);
    }
  }
})();
