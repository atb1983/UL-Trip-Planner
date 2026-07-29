/**
 * GearClosetPanel — PR-G.1 — inspector-slot adapter for Gear Closet.
 * ===================================================================
 *
 * Renders gear closet inventory summary into the inspector slot.
 * Reads live data from window.GearRepository.getAll() — same source
 * as GearOptimizerPanel. Shows Pack/Worn/Consumable/Total weight
 * breakdown + category distribution in condensed view, full category
 * table in fullscreen.
 * NO `import` statements — GAS include-pipeline gotcha.
 */

(function () {
  'use strict';

  function _esc(s) {
    return String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  /** Read items from cache, repository, or localStorage (defensive). */
  function _readItems() {
    if (typeof window === 'undefined') return [];

    // 1. In-memory cache
    if (window.cachedGearItems && Array.isArray(window.cachedGearItems) && window.cachedGearItems.length > 0) {
      return window.cachedGearItems;
    }

    // 2. Repository
    try {
      var repo = window.GearRepository;
      if (repo && typeof repo.getAll === 'function') {
        var all = repo.getAll();
        if (Array.isArray(all) && all.length > 0) return all;
      }
    } catch (_) { /* fall through */ }

    // 3. LocalStorage caches
    try {
      var raw = window.localStorage && (window.localStorage.getItem('td_gear_closet') || window.localStorage.getItem('trip_dialed_master_gear_cache'));
      if (raw) {
        var parsed = JSON.parse(raw);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    } catch (_) { }

    return [];
  }

  /** Format grams → readable string (g or kg depending on magnitude). */
  function _fmtWeight(g) {
    if (g >= 1000) return (g / 1000).toFixed(1) + ' kg';
    return Math.round(g) + ' g';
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

  function _getCatIcon(cat) {
    if (!cat) return '📦';
    var key = String(cat).trim();
    return CAT_ICONS[key] || '📦';
  }

  function _buildHtml(props) {
    var items = _readItems();
    var totalItems = items.length;

    // ── Weight breakdown by type ──
    var packWeight = 0, wornWeight = 0, consumableWeight = 0;
    var categories = {};       // count per category
    var categoryWeight = {};   // base weight (g) per category
    for (var i = 0; i < items.length; i++) {
      var it = items[i];
      var w = (typeof it.weight === 'number' && isFinite(it.weight)) ? it.weight : 0;
      var cat = (it.category || 'Other').toString().trim();
      categories[cat] = (categories[cat] || 0) + 1;
      var isWorn = it.isWorn === true || (typeof it.markedAsWeightType === 'number' && it.markedAsWeightType === 1);
      var isConsumable = it.isConsumable === true || (typeof it.markedAsWeightType === 'number' && it.markedAsWeightType === 2);
      if (isWorn) wornWeight += w;
      else if (isConsumable) consumableWeight += w;
      else { packWeight += w; categoryWeight[cat] = (categoryWeight[cat] || 0) + w; }
    }
    var totalWeight = packWeight + wornWeight + consumableWeight;

    // Sort categories by count desc
    var catList = Object.keys(categories).sort(function (a, b) {
      return categories[b] - categories[a];
    });
    // Sort categories by BASE WEIGHT desc
    var catByWeight = Object.keys(categoryWeight).sort(function (a, b) {
      return categoryWeight[b] - categoryWeight[a];
    });

    // Donut split percentages
    var basePct = totalWeight > 0 ? Math.round((packWeight / totalWeight) * 100) : 0;
    var wornPct = totalWeight > 0 ? Math.round((wornWeight / totalWeight) * 100) : 0;
    var baseKg = (packWeight / 1000).toFixed(2);

    // ── Condensed view ──
    var html = '<div class="sheet-condensed gc-v2-condensed">';

    // Canonical header: hero + actions
    var baseKgShort = (packWeight / 1000).toFixed(1);
    html += '<div class="gc-v2-header">'
      + '<div class="gc-v2-hero">'
      +   '<div class="gc-v2-hero-ico" aria-hidden="true">📦</div>'
      +   '<div class="gc-v2-hero-body">'
      +     '<div class="gc-v2-hero-title">Gear Closet</div>'
      +     '<div class="gc-v2-hero-stats">'
      +       '<span>🎒 <strong class="gc-v2-hero-accent">' + totalItems + '</strong> items</span>'
      +       '<span>⚖️ <strong class="gc-v2-hero-accent">' + _fmtWeight(totalWeight) + '</strong> total</span>'
      +       '<span>📦 <strong>' + baseKgShort + ' kg</strong> base</span>'
      +     '</div>'
      +   '</div>'
      + '</div>'
      + '<div class="gc-v2-header-actions">'
      +   '<button class="panel-btn panel-btn-primary gc-v2-open-full-btn" id="gear-closet-panel-open-full" type="button"><span aria-hidden="true">⛶</span> Open Full Closet</button>'
      +   '<div class="panel-overflow-wrap" id="gc-cond-overflow-wrap">'
      +     '<button class="panel-btn panel-btn-ghost panel-btn-sm panel-overflow-btn" id="gc-cond-overflow-btn" type="button" title="Sort & options" aria-haspopup="true" aria-expanded="false">⋯</button>'
      +     '<div class="panel-overflow-popover" id="gc-cond-overflow-popover" role="menu" hidden>'
      +       '<div class="panel-overflow-section"><div class="panel-overflow-section-label">Sort by</div>'
      +         '<div class="panel-overflow-row"><button class="panel-overflow-chk" id="gc-cond-ov-sort-name" role="menuitemradio" aria-checked="true">🔤 Name</button><button class="panel-overflow-chk" id="gc-cond-ov-sort-weight" role="menuitemradio" aria-checked="false">⚖️ Weight</button><button class="panel-overflow-chk" id="gc-cond-ov-sort-cat" role="menuitemradio" aria-checked="false">📂 Category</button></div>'
      +       '</div>'
      +       '<div class="panel-overflow-divider"></div>'
      +       '<button class="panel-overflow-row panel-overflow-action" id="gc-ov-import" role="menuitem">📥 Import CSV</button>'
      +       '<button class="panel-overflow-row panel-overflow-action" id="gc-ov-export" role="menuitem">📤 Export CSV</button>'
      +       '<button class="panel-overflow-row panel-overflow-action" id="gc-ov-defaults" role="menuitem">✨ Load Defaults</button>'
      +       '<button class="panel-overflow-row panel-overflow-action" id="gc-cond-ov-refresh" role="menuitem">🔄 Refresh</button>'
      +     '</div>'
      +   '</div>'
      + '</div>'
      + '</div>';

    if (totalItems > 0) {
      // Donut + ultralight classification legend
      var ulBadge = packWeight < 4500
        ? '<span class="gc-ul-badge gc-ul-badge--super">🟢 Super Ultralight (&lt;4.5kg)</span>'
        : (packWeight < 9000
          ? '<span class="gc-ul-badge gc-ul-badge--light">🟡 Lightweight (&lt;9.0kg)</span>'
          : '<span class="gc-ul-badge gc-ul-badge--heavy">🔴 Traditional (&gt;9.0kg)</span>');

      html += '<div class="gc-donut-card">'
        + '<div class="gc-donut-ring" style="background:conic-gradient(#06b6d4 0% ' + basePct + '%, #a78bfa ' + basePct + '% ' + (basePct + wornPct) + '%, #f59e0b ' + (basePct + wornPct) + '% 100%);">'
        + '<div class="gc-donut-center">'
        + '<div class="gc-donut-val">' + baseKg + '</div>'
        + '<div class="gc-donut-label">kg base</div></div></div>'
        + '<div class="gc-donut-body">'
        + '<div class="gc-donut-title">' + totalItems + ' items in closet</div>'
        + '<div class="gc-donut-sub">Base ' + _fmtWeight(packWeight) + ' · Worn ' + _fmtWeight(wornWeight) + ' · Consum. ' + _fmtWeight(consumableWeight) + '</div>'
        + '<div class="gc-donut-badges">'
        + ulBadge
        + '<span class="gc-cat-badge">' + catList.length + ' categories</span>'
        + '</div></div></div>';

      // Base weight by category graph
      if (catByWeight.length) {
        html += '<div class="gc-bars-section">'
          + '<div class="gc-bars-header">'
          + '<span>📊 Category Weight Breakdown</span>'
          + '<span class="gc-bars-total">' + _fmtWeight(packWeight) + ' total base</span>'
          + '</div>';
        var maxCatW = categoryWeight[catByWeight[0]] || 1;
        for (var j = 0; j < Math.min(catByWeight.length, 6); j++) {
          var c = catByWeight[j];
          var pct = Math.round((categoryWeight[c] / maxCatW) * 100);
          var cIco = _getCatIcon(c);
          html += '<div class="gc-bars-row">'
            + '<span class="gc-bars-label">' + cIco + ' ' + _esc(c) + '</span>'
            + '<div class="gc-bars-track"><div class="gc-bars-fill" style="width:' + pct + '%"></div></div>'
            + '<span class="gc-bars-val">' + _fmtWeight(categoryWeight[c]) + '</span></div>';
        }
        html += '</div>';
      }

      // Heaviest Top 3 Items Visual List
      var heaviest = items.slice().filter(function (x) {
        return typeof x.weight === 'number' && isFinite(x.weight) && x.weight > 0;
      }).sort(function (a, b) { return b.weight - a.weight; }).slice(0, 3);

      if (heaviest.length) {
        html += '<div class="gc-heavy-section">'
          + '<div class="gc-heavy-header"><span>⚖️ Top 3 Heaviest Gear Items</span></div>'
          + '<div class="gc-heavy-list">';
        for (var h = 0; h < heaviest.length; h++) {
          var hItem = heaviest[h];
          var hIco = _getCatIcon(hItem.category);
          var itemPct = packWeight > 0 ? Math.round((hItem.weight / packWeight) * 100) : 0;
          html += '<div class="gc-heavy-row">'
            + '<div class="gc-heavy-left">'
            +   '<span class="gc-heavy-ico">' + hIco + '</span>'
            +   '<div class="gc-heavy-body">'
            +     '<div class="gc-heavy-name">' + _esc(hItem.name || hItem.displayName || 'Item') + '</div>'
            +     '<div class="gc-heavy-sub">' + _esc(hItem.brand || hItem.category || 'Gear') + ' · ' + itemPct + '% of pack</div>'
            +   '</div>'
            + '</div>'
            + '<span class="gc-heavy-weight">' + _fmtWeight(hItem.weight) + '</span>'
            + '</div>';
        }
        html += '</div></div>';
      }

      // Gear Closet Inventory Table (Condensed View)
      html += '<div class="gc-cond-table-section"><div class="gc-cond-table-title"><span>Gear Items (' + totalItems + ')</span></div>'
        + '<div class="gc-cond-table-wrap">'
        + '<table class="gc-cond-table">'
        + '<thead>'
        + '<tr><th>Item</th><th>Category</th><th style="text-align:right">Weight</th></tr>'
        + '</thead>'
        + '<tbody>';
      for (var p = 0; p < Math.min(items.length, 8); p++) {
        var prevItem = items[p];
        var pW = (typeof prevItem.weight === 'number' && isFinite(prevItem.weight)) ? prevItem.weight : 0;
        var pIco = _getCatIcon(prevItem.category);
        html += '<tr>'
          + '<td class="gc-ctd-name">' + pIco + ' ' + _esc(prevItem.name || prevItem.displayName || 'Item') + '</td>'
          + '<td class="gc-ctd-cat">' + _esc(prevItem.category || 'Other') + '</td>'
          + '<td class="gc-ctd-wt">' + _fmtWeight(pW) + '</td>'
          + '</tr>';
      }
      html += '</tbody></table></div></div>';
    } else {
      // Clean Empty State in Condensed View
      html += '<div class="gc-empty-condensed">'
        + '<div class="gc-empty-ico">📦</div>'
        + '<strong class="gc-empty-title">Gear closet is empty</strong>'
        + '<p class="gc-empty-desc">Import gear from a CSV file, add items manually, or load default sample gear.</p>'
        + '<div class="gc-empty-actions">'
        +   '<button type="button" class="gc-btn-add-item gc-btn-add-item-condensed">➕ Add New Item</button>'
        +   '<div class="gc-empty-actions-row">'
        +     '<button type="button" class="gc-btn-import-csv gc-btn-import-csv-condensed">📥 Import CSV</button>'
        +     '<button type="button" class="gc-btn-load-default gc-btn-load-default-condensed">✨ Defaults</button>'
        +   '</div>'
        + '</div></div>';
    }

    html += '</div>';  // close sheet-condensed

    // ── Full-only view ──
    html += '<div class="sheet-full-only" style="padding:16px 20px 24px;font-family:var(--font-inter,\'Inter\',sans-serif);">';
    
    // 1. Top Header & Toolbar
    html += '<div class="gc-full-toolbar">'
      + '<div class="gc-full-toolbar-left">'
      +   '<div class="gc-full-toolbar-title">📦 Gear Closet Inventory</div>'
      +   '<div class="gc-full-toolbar-sub"><span id="gc-selected-count">0</span> of ' + totalItems + ' selected</div>'
      + '</div>'
      + '<div class="gc-full-toolbar-right">'
      +   '<button type="button" class="panel-btn panel-btn-primary gc-btn-add-item-full" id="gc-add-item-full">➕ Add Item</button>'
      +   '<div class="panel-overflow-wrap" id="gc-overflow-wrap">'
      +     '<button class="panel-btn panel-btn-ghost panel-btn-sm panel-overflow-btn" id="gc-overflow-btn" type="button" title="View, sort & options" aria-haspopup="true" aria-expanded="false">⋯</button>'
      +     '<div class="panel-overflow-popover" id="gc-overflow-popover" role="menu" hidden>'
      +       '<div class="panel-overflow-section"><div class="panel-overflow-section-label">View</div>'
      +         '<div class="panel-overflow-row"><button class="panel-overflow-chk" id="gc-ov-grid" role="menuitemradio" aria-checked="true">▦ Grid</button><button class="panel-overflow-chk" id="gc-ov-table" role="menuitemradio" aria-checked="false">☰ Table</button></div>'
      +       '</div>'
      +       '<div class="panel-overflow-section"><div class="panel-overflow-section-label">Sort by</div>'
      +         '<div class="panel-overflow-row"><button class="panel-overflow-chk" id="gc-ov-sort-name" role="menuitemradio" aria-checked="true">🔤 Name</button><button class="panel-overflow-chk" id="gc-ov-sort-weight" role="menuitemradio" aria-checked="false">⚖️ Weight</button><button class="panel-overflow-chk" id="gc-ov-sort-cat" role="menuitemradio" aria-checked="false">📂 Category</button></div>'
      +       '</div>'
      +       '<div class="panel-overflow-section">'
      +         '<button class="panel-overflow-row panel-overflow-toggle" id="gc-ov-groupby" role="menuitemcheckbox" aria-checked="true"><span class="panel-overflow-toggle-track"><span class="panel-overflow-toggle-knob"></span></span> Group by</button>'
      +       '</div>'
      +       '<div class="panel-overflow-divider"></div>'
      +       '<button class="panel-overflow-row panel-overflow-action" id="gc-ov-import" role="menuitem">📥 Import CSV</button>'
      +       '<button class="panel-overflow-row panel-overflow-action" id="gc-ov-export" role="menuitem">📤 Export CSV</button>'
      +       '<button class="panel-overflow-row panel-overflow-action" id="gc-ov-defaults" role="menuitem">✨ Load Defaults</button>'
      +       '<button class="panel-overflow-row panel-overflow-action" id="gc-ov-refresh" role="menuitem">🔄 Refresh</button>'
      +     '</div>'
      +   '</div>'
      + '</div>'
      + '</div>';

    if (totalItems > 0) {
      // 2. Stat Summary Strip (4 Metric Tiles)
      html += '<div class="gc-stat-tiles">'
        + '<div class="gc-stat-tile"><div class="gc-stat-tile-label">Total Items</div><div class="gc-stat-tile-val">' + totalItems + '</div></div>'
        + '<div class="gc-stat-tile"><div class="gc-stat-tile-label">Total Weight</div><div class="gc-stat-tile-val gc-stat-tile-val--accent">' + _fmtWeight(totalWeight) + '</div></div>'
        + '<div class="gc-stat-tile gc-stat-tile--accent"><div class="gc-stat-tile-label">Base Pack</div><div class="gc-stat-tile-val">' + _fmtWeight(packWeight) + '</div></div>'
        + '<div class="gc-stat-tile gc-stat-tile--purple"><div class="gc-stat-tile-label">Worn Weight</div><div class="gc-stat-tile-val gc-stat-tile-val--purple">' + _fmtWeight(wornWeight) + '</div></div>'
        + '</div>';

      // 3. Search Bar & Horizontal Category Chips
      html += '<div class="gc-search-wrap">'
        + '<span class="gc-search-icon" aria-hidden="true">🔍</span>'
        + '<input type="text" id="gc-panel-search" placeholder="Search gear inventory by name, brand, or category…" class="search-input-canonical" />'
        + '</div>';

      if (catList.length) {
        html += '<div id="gc-cat-chips" class="gc-cat-chips">'
          + '<button type="button" class="gc-cat-chip active" data-cat="all">All Items (' + totalItems + ')</button>';
        for (var k = 0; k < catList.length; k++) {
          var cName = catList[k];
          var cIco = _getCatIcon(cName);
          html += '<button type="button" class="gc-cat-chip" data-cat="' + _esc(cName) + '">' + cIco + ' ' + _esc(cName) + ' (' + categories[cName] + ')</button>';
        }
        html += '</div>';
      }

      // 4. Visual Analytics Breakdown (2-Column Grid: Donut + Category Progress Bars)
      var ulBadge = packWeight < 4500
        ? '<span class="gc-ul-badge gc-ul-badge--super">🟢 Super Ultralight (&lt;4.5kg)</span>'
        : (packWeight < 9000
          ? '<span class="gc-ul-badge gc-ul-badge--light">🟡 Lightweight (&lt;9.0kg)</span>'
          : '<span class="gc-ul-badge gc-ul-badge--heavy">🔴 Traditional (&gt;9.0kg)</span>');

      html += '<div class="gc-analytics-grid">'
        // Card 1: Weight Type Donut
        + '<div class="gc-analytics-donut-card">'
        +   '<div class="gc-analytics-donut-ring" style="background:conic-gradient(#06b6d4 0% ' + basePct + '%, #a78bfa ' + basePct + '% ' + (basePct + wornPct) + '%, #f59e0b ' + (basePct + wornPct) + '% 100%);">'
        +     '<div class="gc-analytics-donut-center">'
        +       '<div class="gc-analytics-donut-val">' + baseKg + '</div>'
        +       '<div class="gc-analytics-donut-label">kg base</div>'
        +     '</div>'
        +   '</div>'
        +   '<div class="gc-analytics-donut-body">'
        +     '<div class="gc-analytics-donut-title">' + totalItems + ' items in closet</div>'
        +     '<div class="gc-analytics-donut-sub">Base ' + _fmtWeight(packWeight) + ' · Worn ' + _fmtWeight(wornWeight) + '</div>'
        +     '<div class="gc-analytics-donut-badge-wrap">' + ulBadge + '</div>'
        +   '</div>'
        + '</div>'
        // Card 2: Category Breakdown Bars
        + '<div class="gc-analytics-card">'
        +   '<div class="gc-analytics-hdr">📊 Top Categories</div>';

      var maxCatW = categoryWeight[catByWeight[0]] || 1;
      for (var j = 0; j < Math.min(catByWeight.length, 4); j++) {
        var c = catByWeight[j];
        var pct = Math.round((categoryWeight[c] / maxCatW) * 100);
        var cIco = _getCatIcon(c);
        html += '<div class="gc-analytics-bar-row">'
          + '<span class="gc-analytics-bar-label">' + cIco + ' ' + _esc(c) + '</span>'
          + '<div class="gc-analytics-bar-track"><div class="gc-analytics-bar-fill" style="width:' + pct + '%"></div></div>'
          + '<span class="gc-analytics-bar-val">' + _fmtWeight(categoryWeight[c]) + '</span>'
          + '</div>';
      }
      html += '</div></div>';

      // 5. Main Catalog View Containers (Grid / Table)
      html += '<div id="gc-view-grid-container" class="gc-card-grid">';
      for (var g = 0; g < items.length; g++) {
        var git = items[g];
        var itemW = (typeof git.weight === 'number' && isFinite(git.weight)) ? git.weight : 0;
        var wLabel = _fmtWeight(itemW);
        var isW = git.isWorn === true || (typeof git.markedAsWeightType === 'number' && git.markedAsWeightType === 1);
        var isC = git.isConsumable === true || (typeof git.markedAsWeightType === 'number' && git.markedAsWeightType === 2);
        var typeLabel = isW ? 'Worn' : (isC ? 'Consumable' : 'Base Pack');
        var typeColor = isW ? 'var(--accent-purple,#a78bfa)' : (isC ? 'var(--warning,#f59e0b)' : 'var(--accent,#06b6d4)');
        var catAttr = _esc(git.category || 'Other');
        var gIco = _getCatIcon(git.category);
        var nameAttr = _esc(git.name || git.displayName || '');

        html += '<div class="gc-item-card" data-cat="' + catAttr + '" data-type="' + typeLabel + '" data-name="' + nameAttr + '" data-weight="' + itemW + '">'
          + '<div>'
          +   '<div class="gc-card-top">'
          +     '<div class="gc-card-top-inner">'
          +       '<input type="checkbox" class="gc-item-checkbox gc-card-checkbox" data-idx="' + g + '" />'
          +       '<div class="gc-card-ico">' + gIco + '</div>'
          +       '<div class="gc-card-body">'
          +         '<div class="gc-card-name">' + _esc(git.name || git.displayName || 'Item') + '</div>'
          +         '<div class="gc-card-brand">' + _esc(git.brand || git.category || 'Gear') + '</div>'
          +       '</div>'
          +     '</div>'
          +   '</div>'
          + '</div>'
          + '<div class="gc-card-footer">'
          +   '<span class="gc-card-weight">' + wLabel + '</span>'
          +   '<div class="gc-card-actions">'
          +     '<span class="gc-card-type" style="color:' + typeColor + '">' + typeLabel + '</span>'
          +     '<button type="button" class="gc-card-edit-btn" data-idx="' + g + '">✏️</button>'
          +   '</div>'
          + '</div>'
          + '</div>';
      }
      html += '</div>';

      // Table View Container (Hidden by default)
      html += '<div id="gc-view-table-container" class="gc-full-table-wrap" style="display:none">'
        + '<table class="gc-full-table">'
        + '<thead><tr>'
        +   '<th class="gc-th-checkbox"><input type="checkbox" id="gc-select-all" class="gc-item-checkbox" title="Select All" /></th>'
        +   '<th>Item / Model</th>'
        +   '<th>Brand</th>'
        +   '<th>Category</th>'
        +   '<th>Weight</th>'
        +   '<th>Type</th>'
        +   '<th class="gc-th-actions">Actions</th>'
        + '</tr></thead>'
        + '<tbody>';
      for (var m = 0; m < items.length; m++) {
        var gItem = items[m];
        var itemW = (typeof gItem.weight === 'number' && isFinite(gItem.weight)) ? gItem.weight : 0;
        var wLabel = _fmtWeight(itemW);
        var isW = gItem.isWorn === true || (typeof gItem.markedAsWeightType === 'number' && gItem.markedAsWeightType === 1);
        var isC = gItem.isConsumable === true || (typeof gItem.markedAsWeightType === 'number' && gItem.markedAsWeightType === 2);
        var typeLabel = isW ? 'Worn' : (isC ? 'Consumable' : 'Base Pack');
        var typeColor = isW ? 'var(--accent-purple,#a78bfa)' : (isC ? 'var(--warning,#f59e0b)' : 'var(--accent,#06b6d4)');
        var catAttr = _esc(gItem.category || 'Other');
        var tIco = _getCatIcon(gItem.category);
        var nameAttr = _esc(gItem.name || gItem.displayName || '');

        html += '<tr class="gc-table-row" data-cat="' + catAttr + '" data-type="' + typeLabel + '" data-name="' + nameAttr + '" data-weight="' + itemW + '">'
          + '<td class="gc-td-checkbox"><input type="checkbox" class="gc-item-checkbox" data-idx="' + m + '" /></td>'
          + '<td class="gc-td-name">' + tIco + ' ' + _esc(gItem.name || gItem.displayName || 'Item') + '</td>'
          + '<td class="gc-td-brand">' + _esc(gItem.brand || '—') + '</td>'
          + '<td class="gc-td-cat">' + _esc(gItem.category || 'Other') + '</td>'
          + '<td class="gc-td-weight">' + wLabel + '</td>'
          + '<td class="gc-td-type"><span class="gc-table-type-badge" style="color:' + typeColor + '">' + typeLabel + '</span></td>'
          + '<td class="gc-td-actions"><button type="button" class="gc-table-edit-btn" data-idx="' + m + '">✏️ Edit</button></td>'
          + '</tr>';
      }
      html += '</tbody></table></div>';

    } else {
      // Clean Empty State in Full View
      html += '<div class="gc-empty-full">'
        + '<div class="gc-empty-full-ico">📦</div>'
        + '<strong class="gc-empty-full-title">Your Gear Closet is empty</strong>'
        + '<p class="gc-empty-full-desc">Start building your ultralight gear library by adding items manually, importing a CSV list, or loading pre-populated default gear.</p>'
        + '<div class="gc-empty-full-actions">'
        +         '<button type="button" class="gc-btn-add-item">➕ Add New Item</button>'
        +   '<button type="button" class="btn gc-btn-import-csv">📥 Import CSV</button>'
        +   '<button type="button" class="btn gc-btn-load-default">✨ Load Defaults</button>'
        + '</div></div>';
    }

    html += '</div>';

    return html;
  }

  function mount(slotEl, props) {
    if (!slotEl) return;
    slotEl.innerHTML = _buildHtml(props);

    var updateWithItems = function(items) {
      if (Array.isArray(items) && items.length > 0) {
        window.cachedGearItems = items;
        try {
          if (window.localStorage) {
            window.localStorage.setItem('td_gear_closet', JSON.stringify(items));
          }
        } catch (_) {}
        if (slotEl.isConnected) {
          slotEl.innerHTML = _buildHtml(props);
          bindEvents(slotEl, props);
        }
      }
    };

    if (typeof window !== 'undefined' && !slotEl._gearFetched) {
      slotEl._gearFetched = true;

      // 1. Fetch server-rendered AllGearManager HTML via getAllGearHtml RPC
      if (window.API && typeof window.API.rpc === 'function') {
        window.API.rpc('getAllGearHtml', 'list', 'g').then(function(htmlStr) {
          if (typeof htmlStr === 'string' && htmlStr.length > 50) {
            slotEl._allGearHtml = htmlStr;
            if (slotEl.isConnected) {
              slotEl.innerHTML = _buildHtml(props);
              bindEvents(slotEl, props);
            }
          }
        }).catch(function(_) {});

        // 2. Fetch raw items via getGearLibraryFull RPC
        window.API.rpc('getGearLibraryFull').then(function(items) {
          updateWithItems(items);
        }).catch(function(_) {});
      }

      // 3. Check IndexedDB via GearDataImporter (222 items instant load)
      if (window.GearDataImporter && typeof window.GearDataImporter.getCachedData === 'function') {
        window.GearDataImporter.getCachedData('Master Gear').then(function(cached) {
          if (Array.isArray(cached) && cached.length > 0) {
            updateWithItems(cached);
          }
        }).catch(function(_) {});
      }
    }

    bindEvents(slotEl, props);
  }

  function bindEvents(slotEl, props) {
    var openFull = function (e) {
      if (e) e.preventDefault();
      var wrapper = slotEl.closest ? (slotEl.closest('.rail-sheet-wrapper') || slotEl.closest('#shell-inspector') || slotEl.closest('.inspector-slot') || slotEl.closest('.rail-sheet') || slotEl.parentElement) : null;
      if (wrapper) wrapper.classList.add('fullscreen');
    };

    var ctas = slotEl.querySelectorAll('#gear-closet-panel-open-full, .gc-open-full-btn');
    ctas.forEach(function (cta) {
      cta.addEventListener('click', openFull);
    });

    // ── Canonical overflow wiring (condensed + full) ────────────
    var ovWraps = slotEl.querySelectorAll('#gc-overflow-wrap, #gc-cond-overflow-wrap');
    ovWraps.forEach(function (ovWrap) {
      var ovBtn = ovWrap.querySelector('[id$="-overflow-btn"]');
      var ovPopover = ovWrap.querySelector('[id$="-overflow-popover"]');
      if (ovBtn && ovPopover) {
        ovBtn.addEventListener('click', function (e) {
          e.stopPropagation();
          ovPopover.hidden = !ovPopover.hidden;
        });
        document.addEventListener('click', function closePopover(e) {
          if (ovPopover.hidden) return;
          if (!ovWrap.contains(e.target)) ovPopover.hidden = true;
        });
        // Close popover on any action click
        var actions = ovPopover.querySelectorAll('[role="menuitem"], [role="menuitemradio"], [role="menuitemcheckbox"]');
        actions.forEach(function (a) {
          a.addEventListener('click', function () { ovPopover.hidden = true; });
        });
      }
    });

    // ── Overflow menu actions (shared IDs work for both condensed + full) ──
    var sharedAction = function (sel, fn) {
      var els = slotEl.querySelectorAll(sel);
      els.forEach(function (el) { el.addEventListener('click', fn); });
    };

    // Import CSV
    sharedAction('#gc-ov-import', function () {
      if (typeof window.globalOpenOnboardingImportDialog === 'function') {
        window.globalOpenOnboardingImportDialog({ expectedType: 'gear' });
      } else if (typeof window.globalShowImportDialog === 'function') {
        window.globalShowImportDialog();
      } else if (typeof window.globalClickSelectFile === 'function') {
        window.globalClickSelectFile();
      }
    });

    // Export CSV
    sharedAction('#gc-ov-export', function () {
      if (typeof window.globalExportGearLibraryToCsv === 'function') {
        window.globalExportGearLibraryToCsv();
      }
    });

    // Load Defaults
    sharedAction('#gc-ov-defaults', function () {
      if (typeof window.globalImportDefaultGear === 'function') {
        window.globalImportDefaultGear().then(function () {
          slotEl._gearFetched = false;
          mount(slotEl, props);
        });
      }
    });

    // Refresh
    sharedAction('#gc-ov-refresh, #gc-cond-ov-refresh', function () {
      slotEl._gearFetched = false;
      mount(slotEl, props);
    });

    // ── View mode toggle (Grid vs Table) in overflow ───────────
    var gridOvBtn = slotEl.querySelector('#gc-ov-grid');
    var tableOvBtn = slotEl.querySelector('#gc-ov-table');
    var gridContainer = slotEl.querySelector('#gc-view-grid-container');
    var tableContainer = slotEl.querySelector('#gc-view-table-container');
    if (gridOvBtn && tableOvBtn && gridContainer && tableContainer) {
      var setView = function (grid) {
        gridOvBtn.setAttribute('aria-checked', grid ? 'true' : 'false');
        tableOvBtn.setAttribute('aria-checked', grid ? 'false' : 'true');
        gridContainer.style.display = grid ? 'grid' : 'none';
        tableContainer.style.display = grid ? 'none' : 'block';
        try { window.localStorage.setItem('td_gc_view', grid ? 'grid' : 'table'); } catch (_) {}
      };
      gridOvBtn.addEventListener('click', function () { setView(true); });
      tableOvBtn.addEventListener('click', function () { setView(false); });
      // Restore persisted view
      try { if (window.localStorage.getItem('td_gc_view') === 'table') setView(false); } catch (_) {}
    }

    // ── Sort actions ───────────────────────────────────────────
    var sortOvNames = ['#gc-ov-sort-name', '#gc-cond-ov-sort-name'];
    var sortOvWeights = ['#gc-ov-sort-weight', '#gc-cond-ov-sort-weight'];
    var sortOvCats = ['#gc-ov-sort-cat', '#gc-cond-ov-sort-cat'];
    var allSortBtns = sortOvNames.concat(sortOvWeights).concat(sortOvCats);

    var setSort = function (activeIds, sortActive, sortKey) {
      allSortBtns.forEach(function (s) {
        var el = slotEl.querySelector(s);
        if (el) el.setAttribute('aria-checked', activeIds.indexOf(s) >= 0 ? 'true' : 'false');
      });
      // Apply sort to grid & table
      var cardsArr = gridContainer ? Array.prototype.slice.call(gridContainer.children) : [];
      cardsArr.sort(function (a, b) {
        var va = a.getAttribute(sortKey) || '';
        var vb = b.getAttribute(sortKey) || '';
        if (sortKey === 'data-weight') return parseFloat(va) - parseFloat(vb);
        return va.localeCompare(vb);
      });
      cardsArr.forEach(function (c) { if (gridContainer) gridContainer.appendChild(c); });
      var tbody = tableContainer ? tableContainer.querySelector('tbody') : null;
      if (tbody) {
        var rowsArr = Array.prototype.slice.call(tbody.children);
        rowsArr.sort(function (a, b) {
          var va = a.getAttribute(sortKey) || '';
          var vb = b.getAttribute(sortKey) || '';
          if (sortKey === 'data-weight') return parseFloat(va) - parseFloat(vb);
          return va.localeCompare(vb);
        });
        rowsArr.forEach(function (r) { tbody.appendChild(r); });
      }
    };

    sharedAction('#gc-ov-sort-name', function () { setSort(sortOvNames, true, 'data-name'); });
    sharedAction('#gc-cond-ov-sort-name', function () { setSort(sortOvNames, true, 'data-name'); });
    sharedAction('#gc-ov-sort-weight', function () { setSort(sortOvWeights, true, 'data-weight'); });
    sharedAction('#gc-cond-ov-sort-weight', function () { setSort(sortOvWeights, true, 'data-weight'); });
    sharedAction('#gc-ov-sort-cat', function () { setSort(sortOvCats, true, 'data-cat'); });
    sharedAction('#gc-cond-ov-sort-cat', function () { setSort(sortOvCats, true, 'data-cat'); });

    // ── Group-by toggle ────────────────────────────────────────
    var groupByBtn = slotEl.querySelector('#gc-ov-groupby');
    if (groupByBtn && gridContainer) {
      groupByBtn.addEventListener('click', function () {
        var checked = groupByBtn.getAttribute('aria-checked') === 'true';
        groupByBtn.setAttribute('aria-checked', checked ? 'false' : 'true');
        try { window.localStorage.setItem('td_gc_groupby', checked ? '0' : '1'); } catch (_) {}
        // Re-sort on category or un-group
        if (!checked) {
          // Group by category: sort grid by data-cat
          var cArr = Array.prototype.slice.call(gridContainer.children);
          cArr.sort(function (a, b) {
            return (a.getAttribute('data-cat') || '').localeCompare(b.getAttribute('data-cat') || '');
          });
          cArr.forEach(function (c) { gridContainer.appendChild(c); });
        }
      });
      try { if (window.localStorage.getItem('td_gc_groupby') === '1') groupByBtn.setAttribute('aria-checked', 'true'); } catch (_) {}
    }

    // ── Add item button (full view) ────────────────────────────
    var addItemBtn = slotEl.querySelector('#gc-add-item-full');
    if (addItemBtn) {
      addItemBtn.addEventListener('click', function () {
        if (typeof window.globalShowAddGearModal === 'function') {
          window.globalShowAddGearModal();
        } else if (typeof window.globalShowAddGearModalWithPrefilledCategory === 'function') {
          window.globalShowAddGearModalWithPrefilledCategory('');
        } else if (typeof window.globalOpenGearClosetInline === 'function') {
          window.globalOpenGearClosetInline();
        }
      });
    }

    // ── Condensed add item / import / defaults (button selector fallback) ──
    // Legacy button class handlers kept for condensed view buttons
    var importBtns = slotEl.querySelectorAll('.gc-btn-import-csv');
    importBtns.forEach(function (b) {
      b.addEventListener('click', function () {
        if (typeof window.globalOpenOnboardingImportDialog === 'function') {
          window.globalOpenOnboardingImportDialog({ expectedType: 'gear' });
        } else if (typeof window.globalShowImportDialog === 'function') {
          window.globalShowImportDialog();
        } else if (typeof window.globalClickSelectFile === 'function') {
          window.globalClickSelectFile();
        }
      });
    });
    var addItemBtns = slotEl.querySelectorAll('.gc-btn-add-item');
    addItemBtns.forEach(function (b) {
      b.addEventListener('click', function (e) {
        if (e) e.stopPropagation();
        if (typeof window.globalShowAddGearModal === 'function') {
          window.globalShowAddGearModal();
        } else if (typeof window.globalShowAddGearModalWithPrefilledCategory === 'function') {
          window.globalShowAddGearModalWithPrefilledCategory('');
        } else if (typeof window.globalOpenGearClosetInline === 'function') {
          window.globalOpenGearClosetInline();
        }
      });
    });
    var exportBtns = slotEl.querySelectorAll('.gc-btn-export-csv');
    exportBtns.forEach(function (b) {
      b.addEventListener('click', function (e) {
        if (e) e.stopPropagation();
        if (typeof window.globalExportGearLibraryToCsv === 'function') {
          window.globalExportGearLibraryToCsv();
        }
      });
    });
    var loadDefaultBtns = slotEl.querySelectorAll('.gc-btn-load-default');
    loadDefaultBtns.forEach(function (b) {
      b.addEventListener('click', function () {
        if (typeof window.globalImportDefaultGear === 'function') {
          window.globalImportDefaultGear().then(function () {
            slotEl._gearFetched = false;
            mount(slotEl, props);
          });
        }
      });
    });

    // ── Select All & Item Selection Counter ────────────────────
    var selectAllCb = slotEl.querySelector('#gc-select-all');
    var itemCheckboxes = slotEl.querySelectorAll('.gc-item-checkbox');
    var selectedCountEl = slotEl.querySelector('#gc-selected-count');
    var updateSelectedCount = function () {
      var checkedCount = 0;
      itemCheckboxes.forEach(function (cb) { if (cb.checked) checkedCount++; });
      if (selectedCountEl) selectedCountEl.textContent = checkedCount;
    };
    if (selectAllCb) {
      selectAllCb.addEventListener('change', function () {
        var isChecked = selectAllCb.checked;
        itemCheckboxes.forEach(function (cb) { cb.checked = isChecked; });
        updateSelectedCount();
      });
    }
    itemCheckboxes.forEach(function (cb) { cb.addEventListener('change', updateSelectedCount); });



    // Interactive Search Filtering (Grid Cards + Table Rows)
    var searchInput = slotEl.querySelector('#gc-panel-search');
    if (searchInput) {
      searchInput.addEventListener('input', function () {
        var query = (searchInput.value || '').toLowerCase().trim();
        var cards = slotEl.querySelectorAll('.gc-item-card');
        var rows = slotEl.querySelectorAll('.gc-table-row');

        cards.forEach(function (card) {
          var text = (card.textContent || '').toLowerCase();
          card.style.display = (!query || text.indexOf(query) !== -1) ? 'flex' : 'none';
        });
        rows.forEach(function (row) {
          var text = (row.textContent || '').toLowerCase();
          row.style.display = (!query || text.indexOf(query) !== -1) ? '' : 'none';
        });
      });
    }

    // Interactive Category Chip Filtering (Grid Cards + Table Rows)
    var catChips = slotEl.querySelectorAll('.gc-cat-chip');
    catChips.forEach(function (chip) {
      chip.addEventListener('click', function () {
        catChips.forEach(function (c) { c.classList.remove('active'); });
        chip.classList.add('active');

        var selectedCat = chip.getAttribute('data-cat');
        var cards = slotEl.querySelectorAll('.gc-item-card');
        var rows = slotEl.querySelectorAll('.gc-table-row');

        cards.forEach(function (card) {
          var cardCat = card.getAttribute('data-cat');
          card.style.display = (selectedCat === 'all' || cardCat === selectedCat) ? 'flex' : 'none';
        });
        rows.forEach(function (row) {
          var rowCat = row.getAttribute('data-cat');
          row.style.display = (selectedCat === 'all' || rowCat === selectedCat) ? '' : 'none';
        });
      });
    });

    var editBtns = slotEl.querySelectorAll('.gc-edit-item-btn');
    editBtns.forEach(function (b) {
      b.addEventListener('click', function (e) {
        if (e) e.stopPropagation();
        var idx = parseInt(b.getAttribute('data-idx'), 10);
        var items = _readItems();
        var item = items[idx];
        if (item && typeof window.globalShowEditGearModal === 'function') {
          window.globalShowEditGearModal(item, function () {
            slotEl._gearFetched = false;
            mount(slotEl, props);
          });
        } else if (typeof window.globalShowAddGearModal === 'function') {
          window.globalShowAddGearModal();
        }
      });
    });

    var wrapper = slotEl.closest ? slotEl.closest('.rail-sheet-wrapper') : null;
    if (wrapper && wrapper.classList.contains('fullscreen')) {
      try {
        if (typeof window.globalOpenGearClosetInline === 'function') {
          window.globalOpenGearClosetInline();
        }
      } catch (_) { }
    }
  }

  var GearClosetPanel = {
    mount: mount,
    unmount: function () { },
    refresh: mount,
    getContent: function (props) { return _buildHtml(props); }
  };

  if (typeof window !== 'undefined') {
    window.GearClosetPanel = GearClosetPanel;
  }
})();
