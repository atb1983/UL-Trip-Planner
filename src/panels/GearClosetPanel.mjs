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
    var html = '<div class="sheet-condensed" style="font-family:var(--font-inter,\'Inter\',sans-serif);">';
    html += '<div style="padding:16px 20px 8px">'
      + '<div style="font-size:22px;margin-bottom:6px">📦</div>'
      + '<div style="font-size:15px;font-weight:800;color:var(--text-primary,#f8fafc);font-family:var(--font-outfit,\'Outfit\',sans-serif);">Gear Closet</div>'
      + '<div style="font-size:11px;color:var(--text-secondary,#94a3b8);margin-top:2px">'
      + totalItems + ' item' + (totalItems !== 1 ? 's' : '') + ' · ' + _fmtWeight(totalWeight)
      + '</div></div>';

    if (totalItems > 0) {
      // Donut + ultralight classification legend
      var ulBadge = packWeight < 4500
        ? '<span style="font-size:10px;padding:3px 10px;border-radius:var(--radius-full,20px);background:rgba(16,185,129,0.15);border:1px solid rgba(16,185,129,0.3);color:var(--success,#10b981);white-space:nowrap;font-weight:700;">🟢 Super Ultralight (&lt;4.5kg)</span>'
        : (packWeight < 9000
          ? '<span style="font-size:10px;padding:3px 10px;border-radius:var(--radius-full,20px);background:rgba(245,158,11,0.15);border:1px solid rgba(245,158,11,0.3);color:var(--warning,#f59e0b);white-space:nowrap;font-weight:700;">🟡 Lightweight (&lt;9.0kg)</span>'
          : '<span style="font-size:10px;padding:3px 10px;border-radius:var(--radius-full,20px);background:rgba(239,68,68,0.15);border:1px solid rgba(239,68,68,0.3);color:#ef4444;white-space:nowrap;font-weight:700;">🔴 Traditional (&gt;9.0kg)</span>');

      html += '<div class="mini-section" style="display:flex;align-items:center;gap:16px;padding:8px 20px 12px;background:var(--surface-card,rgba(255,255,255,0.02));border:1px solid var(--border-mockup,rgba(255,255,255,0.06));border-radius:var(--radius-md,12px);margin:0 20px 14px;">'
        + '<div class="mini-donut" style="flex:0 0 auto;width:84px;height:84px;border-radius:50%;display:flex;align-items:center;justify-content:center;'
        + 'background:conic-gradient(#06b6d4 0% ' + basePct + '%, #a78bfa ' + basePct + '% ' + (basePct + wornPct) + '%, #f59e0b ' + (basePct + wornPct) + '% 100%);">'
        + '<div style="width:60px;height:60px;border-radius:50%;background:rgba(15,23,42,0.95);display:flex;flex-direction:column;align-items:center;justify-content:center;">'
        + '<div style="font-family:var(--font-outfit,\'Outfit\',sans-serif);font-weight:850;font-size:16px;color:var(--text-primary,#f8fafc);">' + baseKg + '</div>'
        + '<div style="font-size:9px;color:var(--text-secondary,#94a3b8);">kg base</div></div></div>'
        + '<div style="flex:1;min-width:0;">'
        + '<div style="font-family:var(--font-outfit,\'Outfit\',sans-serif);font-weight:850;font-size:15px;color:var(--text-primary,#f8fafc);">' + totalItems + ' items in closet</div>'
        + '<div style="font-size:11px;color:var(--text-secondary,#94a3b8);margin-top:2px;">Base ' + _fmtWeight(packWeight) + ' · Worn ' + _fmtWeight(wornWeight) + ' · Consum. ' + _fmtWeight(consumableWeight) + '</div>'
        + '<div style="display:flex;gap:6px;margin-top:8px;align-items:center;flex-wrap:wrap;">'
        + ulBadge
        + '<span style="font-size:10px;padding:3px 9px;border-radius:var(--radius-full,20px);border:1px solid var(--border-mockup,rgba(255,255,255,0.12));color:var(--text-secondary,#cbd5e1);white-space:nowrap;">' + catList.length + ' categories</span>'
        + '</div></div></div>';

      // Base weight by category graph
      if (catByWeight.length) {
        html += '<div class="mini-section" style="padding:12px 16px;background:var(--surface-card,rgba(255,255,255,0.02));border:1px solid var(--border-mockup,rgba(255,255,255,0.06));border-radius:var(--radius-md,12px);margin:0 20px 14px;">'
          + '<div style="font-size:11px;font-weight:700;color:var(--text-secondary,#94a3b8);text-transform:uppercase;letter-spacing:0.8px;margin-bottom:10px;display:flex;align-items:center;justify-content:space-between;">'
          + '<span>📊 Category Weight Breakdown</span>'
          + '<span style="font-size:10px;color:var(--accent,#06b6d4);">' + _fmtWeight(packWeight) + ' total base</span>'
          + '</div>';
        var maxCatW = categoryWeight[catByWeight[0]] || 1;
        for (var j = 0; j < Math.min(catByWeight.length, 6); j++) {
          var c = catByWeight[j];
          var pct = Math.round((categoryWeight[c] / maxCatW) * 100);
          var cIco = _getCatIcon(c);
          html += '<div class="bar-row" style="display:flex;align-items:center;gap:8px;margin-bottom:8px;font-size:11px;">'
            + '<span class="bl" style="width:120px;color:var(--text-secondary,#94a3b8);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;font-weight:600;">' + cIco + ' ' + _esc(c) + '</span>'
            + '<div class="bar-track" style="flex:1;height:8px;background:rgba(255,255,255,0.05);border-radius:999px;overflow:hidden;"><div class="bar-fill" style="width:' + pct + '%;height:100%;background:linear-gradient(90deg, var(--accent,#06b6d4), #3b82f6);border-radius:999px;"></div></div>'
            + '<span class="bv" style="font-weight:700;color:var(--text-primary,#f8fafc);width:60px;text-align:right;">' + _fmtWeight(categoryWeight[c]) + '</span></div>';
        }
        html += '</div>';
      }

      // Heaviest Top 3 Items Visual List
      var heaviest = items.slice().filter(function (x) {
        return typeof x.weight === 'number' && isFinite(x.weight) && x.weight > 0;
      }).sort(function (a, b) { return b.weight - a.weight; }).slice(0, 3);

      if (heaviest.length) {
        html += '<div class="mini-section" style="padding:12px 16px;background:var(--surface-card,rgba(255,255,255,0.02));border:1px solid var(--border-mockup,rgba(255,255,255,0.06));border-radius:var(--radius-md,12px);margin:0 20px 14px;">'
          + '<div style="font-size:11px;font-weight:700;color:var(--text-secondary,#94a3b8);text-transform:uppercase;letter-spacing:0.8px;margin-bottom:10px;"><span>⚖️ Top 3 Heaviest Gear Items</span></div>'
          + '<div style="display:flex;flex-direction:column;gap:6px;">';
        for (var h = 0; h < heaviest.length; h++) {
          var hItem = heaviest[h];
          var hIco = _getCatIcon(hItem.category);
          var itemPct = packWeight > 0 ? Math.round((hItem.weight / packWeight) * 100) : 0;
          html += '<div style="display:flex;align-items:center;justify-content:space-between;padding:8px 10px;background:rgba(255,255,255,0.03);border:1px solid var(--border-mockup,rgba(255,255,255,0.05));border-radius:var(--radius-sm,8px);font-size:11px;">'
            + '<div style="display:flex;align-items:center;gap:8px;min-width:0;flex:1;">'
            +   '<span style="font-size:14px;">' + hIco + '</span>'
            +   '<div style="min-width:0;flex:1;">'
            +     '<div style="font-weight:700;color:var(--text-primary,#f8fafc);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">' + _esc(hItem.name || hItem.displayName || 'Item') + '</div>'
            +     '<div style="font-size:9px;color:var(--text-secondary,#94a3b8);">' + _esc(hItem.brand || hItem.category || 'Gear') + ' · ' + itemPct + '% of pack</div>'
            +   '</div>'
            + '</div>'
            + '<span style="color:var(--warning,#f59e0b);font-weight:800;margin-left:8px;">' + _fmtWeight(hItem.weight) + '</span>'
            + '</div>';
        }
        html += '</div></div>';
      }

      // Gear Closet Inventory Table (Condensed View)
      html += '<div class="mini-section" style="padding:0 20px 12px;"><div class="mini-h" style="font-size:11px;font-weight:700;color:var(--text-secondary,#94a3b8);text-transform:uppercase;letter-spacing:0.8px;margin-bottom:8px;"><span>Gear Items (' + totalItems + ')</span></div>'
        + '<div style="width:100%;overflow-x:auto;">'
        + '<table style="width:100%;border-collapse:collapse;font-size:11px;text-align:left;">'
        + '<thead style="border-bottom:1px solid var(--border-mockup,rgba(255,255,255,0.08));color:var(--text-secondary,#94a3b8);font-size:10px;text-transform:uppercase;">'
        + '<tr><th style="padding:6px 4px;">Item</th><th style="padding:6px 4px;">Category</th><th style="padding:6px 4px;text-align:right;">Weight</th></tr>'
        + '</thead>'
        + '<tbody>';
      for (var p = 0; p < Math.min(items.length, 8); p++) {
        var prevItem = items[p];
        var pW = (typeof prevItem.weight === 'number' && isFinite(prevItem.weight)) ? prevItem.weight : 0;
        var pIco = _getCatIcon(prevItem.category);
        html += '<tr style="border-bottom:1px solid var(--border-mockup,rgba(255,255,255,.04));">'
          + '<td style="padding:6px 4px;color:var(--text-primary,#f8fafc);font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:140px;">' + pIco + ' ' + _esc(prevItem.name || prevItem.displayName || 'Item') + '</td>'
          + '<td style="padding:6px 4px;color:var(--accent,#06b6d4);">' + _esc(prevItem.category || 'Other') + '</td>'
          + '<td style="padding:6px 4px;text-align:right;color:var(--text-secondary,#94a3b8);font-weight:700;">' + _fmtWeight(pW) + '</td>'
          + '</tr>';
      }
      html += '</tbody></table></div></div>';
    } else {
      // Clean Empty State in Condensed View
      html += '<div style="padding:24px 20px;text-align:center;color:var(--text-secondary,#94a3b8);font-size:12px;line-height:1.6;background:var(--surface-card,rgba(255,255,255,0.02));border:1px solid var(--border-mockup,rgba(255,255,255,0.06));border-radius:var(--radius-md,12px);margin:0 20px 14px;">'
        + '<div style="width:48px;height:48px;border-radius:50%;background:rgba(6,182,212,0.12);border:1px solid rgba(6,182,212,0.25);display:flex;align-items:center;justify-content:center;font-size:22px;margin:0 auto 10px;">📦</div>'
        + '<strong style="color:var(--text-primary,#f8fafc);font-size:14px;font-weight:800;display:block;margin-bottom:4px;font-family:var(--font-outfit,\'Outfit\',sans-serif);">Gear closet is empty</strong>'
        + '<p style="font-size:11px;color:var(--text-secondary,#94a3b8);margin-bottom:14px;">Import gear from a CSV file, add items manually, or load default sample gear.</p>'
        + '<div style="display:flex;flex-direction:column;gap:8px;">'
        +   '<button type="button" class="btn gc-btn-add-item" style="width:100%;padding:8px 14px;background:rgba(16,185,129,0.18);border:1px solid rgba(16,185,129,0.4);border-radius:var(--radius-sm,8px);color:var(--success,#10b981);font-size:12px;font-weight:700;cursor:pointer;font-family:inherit;">➕ Add New Item</button>'
        +   '<div style="display:flex;gap:6px;">'
        +     '<button type="button" class="btn gc-btn-import-csv" style="flex:1;padding:7px 10px;background:rgba(6,182,212,0.12);border:1px solid rgba(6,182,212,0.3);border-radius:var(--radius-sm,8px);color:var(--accent,#06b6d4);font-size:11px;font-weight:700;cursor:pointer;font-family:inherit;">📥 Import CSV</button>'
        +     '<button type="button" class="btn gc-btn-load-default" style="flex:1;padding:7px 10px;background:rgba(245,158,11,0.12);border:1px solid rgba(245,158,11,0.3);border-radius:var(--radius-sm,8px);color:var(--warning,#f59e0b);font-size:11px;font-weight:700;cursor:pointer;font-family:inherit;">✨ Defaults</button>'
        +   '</div>'
        + '</div></div>';
    }

    // CTA
    html += '<button type="button" style="display:block;width:calc(100% - 40px);margin:12px 20px;'
      + 'padding:10px;border:1px solid rgba(6,182,212,.3);border-radius:var(--radius-sm,8px);background:rgba(6,182,212,.08);'
      + 'color:var(--accent,#06b6d4);font-size:12px;font-weight:700;cursor:pointer;text-align:center;font-family:inherit;" '
      + 'id="gear-closet-panel-open-full">Open Full Gear Closet</button>'
      + '</div>';

    // ── Full-only view ──
    html += '<div class="sheet-full-only" style="padding:16px 20px 24px;font-family:var(--font-inter,\'Inter\',sans-serif);">';
    
    // 1. Top Header & Toolbar
    html += '<div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:14px;padding-bottom:12px;border-bottom:1px solid var(--border-mockup,rgba(255,255,255,0.08));flex-wrap:nowrap;gap:8px;overflow-x:auto;scrollbar-width:none;-webkit-overflow-scrolling:touch;">'
      + '<div style="flex:1;min-width:140px;">'
      +   '<div style="font-size:16px;font-weight:800;color:var(--text-primary,#f8fafc);font-family:var(--font-outfit,\'Outfit\',sans-serif);white-space:nowrap;">📦 Gear Closet Inventory</div>'
      +   '<div style="font-size:11px;color:var(--text-secondary,#94a3b8);margin-top:2px;white-space:nowrap;"><span id="gc-selected-count">0</span> of ' + totalItems + ' selected</div>'
      + '</div>'
      + '<div style="display:flex;align-items:center;gap:6px;flex-shrink:0;position:relative;white-space:nowrap;">'
      +   '<select id="gc-group-select" style="padding:6px 10px;background:var(--glass,rgba(15,23,42,0.85));border:1px solid var(--border-mockup,rgba(255,255,255,0.08));border-radius:var(--radius-sm,8px);color:var(--text-primary,#f8fafc);font-size:11px;font-weight:600;outline:none;cursor:pointer;font-family:inherit;">'
      +     '<option value="none">Group: None</option>'
      +     '<option value="category">Group: Category</option>'
      +     '<option value="type">Group: Weight Type</option>'
      +   '</select>'
      +   '<button type="button" class="btn gc-view-btn active" id="gc-btn-grid" style="padding:6px 12px;border-radius:var(--radius-sm,8px);font-size:11px;font-weight:600;border:1px solid rgba(6,182,212,0.4);background:rgba(6,182,212,0.18);color:var(--accent,#06b6d4);cursor:pointer;white-space:nowrap;font-family:inherit;">🧩 Grid</button>'
      +   '<button type="button" class="btn gc-view-btn" id="gc-btn-table" style="padding:6px 12px;border-radius:var(--radius-sm,8px);font-size:11px;font-weight:600;border:1px solid var(--border-mockup,rgba(255,255,255,0.08));background:var(--surface-card,rgba(255,255,255,0.04));color:var(--text-secondary,#94a3b8);cursor:pointer;white-space:nowrap;font-family:inherit;">📋 Table</button>'
      +   '<button type="button" class="btn gc-btn-add-item" style="padding:6px 12px;border-radius:var(--radius-sm,8px);font-size:11px;font-weight:700;border:1px solid rgba(16,185,129,0.4);background:rgba(16,185,129,0.18);color:var(--success,#10b981);cursor:pointer;white-space:nowrap;font-family:inherit;">➕ Add Item</button>'
      +   '<button type="button" class="btn" id="gc-more-options-btn" style="padding:6px 10px;border-radius:var(--radius-sm,8px);font-size:14px;font-weight:800;border:1px solid var(--border-mockup,rgba(255,255,255,0.08));background:var(--surface-card,rgba(255,255,255,0.04));color:var(--text-secondary,#94a3b8);cursor:pointer;line-height:1;" title="More options">···</button>'
      // Dropdown menu
      +   '<div id="gc-more-options-menu" style="display:none;position:absolute;top:100%;right:0;margin-top:6px;width:170px;background:var(--glass,rgba(15,23,42,0.95));border:1px solid var(--border-mockup,rgba(255,255,255,0.12));border-radius:var(--radius-md,10px);box-shadow:0 10px 25px rgba(0,0,0,0.5);z-index:99;padding:6px 0;backdrop-filter:blur(12px);">'
      +     '<button type="button" class="gc-btn-import-csv" style="width:100%;text-align:left;padding:8px 12px;background:none;border:none;color:var(--accent,#06b6d4);font-size:11px;font-weight:600;cursor:pointer;display:flex;align-items:center;gap:6px;font-family:inherit;" onmouseover="this.style.background=\'rgba(255,255,255,0.05)\'" onmouseout="this.style.background=\'none\'">📥 Import CSV</button>'
      +     '<button type="button" class="gc-btn-export-csv" style="width:100%;text-align:left;padding:8px 12px;background:none;border:none;color:var(--success,#10b981);font-size:11px;font-weight:600;cursor:pointer;display:flex;align-items:center;gap:6px;font-family:inherit;" onmouseover="this.style.background=\'rgba(255,255,255,0.05)\'" onmouseout="this.style.background=\'none\'">📤 Export CSV</button>'
      +     '<button type="button" class="gc-btn-load-default" style="width:100%;text-align:left;padding:8px 12px;background:none;border:none;color:var(--warning,#f59e0b);font-size:11px;font-weight:600;cursor:pointer;display:flex;align-items:center;gap:6px;font-family:inherit;" onmouseover="this.style.background=\'rgba(255,255,255,0.05)\'" onmouseout="this.style.background=\'none\'">✨ Load Defaults</button>'
      +   '</div>'
      + '</div>'
      + '</div>';

    if (totalItems > 0) {
      // 2. Stat Summary Strip (4 Metric Tiles)
      html += '<div style="padding:12px 0;display:grid;grid-template-columns:repeat(auto-fit, minmax(100px, 1fr));gap:8px;border-bottom:1px solid var(--border-mockup,rgba(255,255,255,0.06));margin-bottom:14px;">'
        + '<div style="padding:10px;background:var(--surface-card,rgba(255,255,255,0.03));border:1px solid var(--border-mockup,rgba(255,255,255,0.06));border-radius:var(--radius-md,10px);"><span style="font-size:10px;color:var(--text-secondary,#94a3b8);">Total Items</span><div style="font-size:18px;font-weight:850;color:var(--text-primary,#f8fafc);font-family:var(--font-outfit,\'Outfit\',sans-serif);">' + totalItems + '</div></div>'
        + '<div style="padding:10px;background:var(--surface-card,rgba(255,255,255,0.03));border:1px solid var(--border-mockup,rgba(255,255,255,0.06));border-radius:var(--radius-md,10px);"><span style="font-size:10px;color:var(--text-secondary,#94a3b8);">Total Weight</span><div style="font-size:18px;font-weight:850;color:var(--accent,#06b6d4);font-family:var(--font-outfit,\'Outfit\',sans-serif);">' + _fmtWeight(totalWeight) + '</div></div>'
        + '<div style="padding:10px;background:rgba(6,182,212,0.05);border:1px solid rgba(6,182,212,0.2);border-radius:var(--radius-md,10px);"><span style="font-size:10px;color:var(--text-secondary,#94a3b8);">Base Pack</span><div style="font-size:18px;font-weight:850;color:var(--text-primary,#f8fafc);font-family:var(--font-outfit,\'Outfit\',sans-serif);">' + _fmtWeight(packWeight) + '</div></div>'
        + '<div style="padding:10px;background:rgba(167,139,250,0.05);border:1px solid rgba(167,139,250,0.2);border-radius:var(--radius-md,10px);"><span style="font-size:10px;color:var(--text-secondary,#94a3b8);">Worn Weight</span><div style="font-size:18px;font-weight:850;color:#a78bfa;font-family:var(--font-outfit,\'Outfit\',sans-serif);">' + _fmtWeight(wornWeight) + '</div></div>'
        + '</div>';

      // 3. Search Bar & Horizontal Category Chips
      html += '<div style="position:relative;margin-bottom:12px;">'
        + '<span style="position:absolute;left:10px;top:50%;transform:translateY(-50%);font-size:13px;color:var(--text-tertiary,#64748b);">🔍</span>'
        + '<input type="text" id="gc-panel-search" placeholder="Search gear inventory by name, brand, or category…" style="width:100%;padding:7px 28px 7px 32px;background:var(--surface-card,rgba(255,255,255,0.04));border:1px solid var(--border-mockup,rgba(255,255,255,0.08));border-radius:var(--radius-sm,8px);color:var(--text-primary,#f8fafc);font-size:12px;outline:none;font-family:inherit;" />'
        + '</div>';

      if (catList.length) {
        html += '<div id="gc-cat-chips" style="display:flex;gap:6px;margin-bottom:16px;flex-wrap:nowrap;overflow-x:auto;scrollbar-width:none;-webkit-overflow-scrolling:touch;padding-bottom:4px;align-items:center;">'
          + '<button type="button" class="chip gc-cat-chip active" data-cat="all" style="padding:5px 12px;border-radius:var(--radius-full,20px);border:1px solid rgba(6,182,212,0.4);background:rgba(6,182,212,0.18);color:var(--accent,#06b6d4);font-size:11px;font-weight:700;white-space:nowrap;flex:0 0 auto;cursor:pointer;font-family:inherit;">All Items (' + totalItems + ')</button>';
        for (var k = 0; k < catList.length; k++) {
          var cName = catList[k];
          var cIco = _getCatIcon(cName);
          html += '<button type="button" class="chip gc-cat-chip" data-cat="' + _esc(cName) + '" style="padding:5px 12px;border-radius:var(--radius-full,20px);border:1px solid var(--border-mockup,rgba(255,255,255,0.08));background:var(--surface-card,rgba(255,255,255,0.03));color:var(--text-secondary,#94a3b8);font-size:11px;font-weight:600;white-space:nowrap;flex:0 0 auto;cursor:pointer;font-family:inherit;">' + cIco + ' ' + _esc(cName) + ' (' + categories[cName] + ')</button>';
        }
        html += '</div>';
      }

      // 4. Visual Analytics Breakdown (2-Column Grid: Donut + Category Progress Bars)
      var ulBadge = packWeight < 4500
        ? '<span style="font-size:10px;padding:3px 10px;border-radius:var(--radius-full,20px);background:rgba(16,185,129,0.15);border:1px solid rgba(16,185,129,0.3);color:var(--success,#10b981);white-space:nowrap;font-weight:700;">🟢 Super Ultralight (&lt;4.5kg)</span>'
        : (packWeight < 9000
          ? '<span style="font-size:10px;padding:3px 10px;border-radius:var(--radius-full,20px);background:rgba(245,158,11,0.15);border:1px solid rgba(245,158,11,0.3);color:var(--warning,#f59e0b);white-space:nowrap;font-weight:700;">🟡 Lightweight (&lt;9.0kg)</span>'
          : '<span style="font-size:10px;padding:3px 10px;border-radius:var(--radius-full,20px);background:rgba(239,68,68,0.15);border:1px solid rgba(239,68,68,0.3);color:#ef4444;white-space:nowrap;font-weight:700;">🔴 Traditional (&gt;9.0kg)</span>');

      html += '<div style="display:grid;grid-template-columns:repeat(auto-fit, minmax(240px, 1fr));gap:12px;margin-bottom:16px;">'
        // Card 1: Weight Type Donut
        + '<div style="padding:14px;background:var(--surface-card,rgba(255,255,255,0.02));border:1px solid var(--border-mockup,rgba(255,255,255,0.06));border-radius:var(--radius-md,12px);display:flex;align-items:center;gap:14px;">'
        +   '<div class="mini-donut" style="flex:0 0 auto;width:80px;height:80px;border-radius:50%;display:flex;align-items:center;justify-content:center;background:conic-gradient(#06b6d4 0% ' + basePct + '%, #a78bfa ' + basePct + '% ' + (basePct + wornPct) + '%, #f59e0b ' + (basePct + wornPct) + '% 100%);">'
        +     '<div style="width:58px;height:58px;border-radius:50%;background:rgba(15,23,42,0.95);display:flex;flex-direction:column;align-items:center;justify-content:center;">'
        +       '<div style="font-family:var(--font-outfit,\'Outfit\',sans-serif);font-weight:850;font-size:15px;color:var(--text-primary,#f8fafc);">' + baseKg + '</div>'
        +       '<div style="font-size:9px;color:var(--text-secondary,#94a3b8);">kg base</div>'
        +     '</div>'
        +   '</div>'
        +   '<div style="flex:1;min-width:0;">'
        +     '<div style="font-family:var(--font-outfit,\'Outfit\',sans-serif);font-weight:850;font-size:14px;color:var(--text-primary,#f8fafc);">' + totalItems + ' items in closet</div>'
        +     '<div style="font-size:10px;color:var(--text-secondary,#94a3b8);margin-top:2px;">Base ' + _fmtWeight(packWeight) + ' · Worn ' + _fmtWeight(wornWeight) + '</div>'
        +     '<div style="margin-top:6px;">' + ulBadge + '</div>'
        +   '</div>'
        + '</div>'
        // Card 2: Category Breakdown Bars
        + '<div style="padding:12px 14px;background:var(--surface-card,rgba(255,255,255,0.02));border:1px solid var(--border-mockup,rgba(255,255,255,0.06));border-radius:var(--radius-md,12px);">'
        +   '<div style="font-size:10px;font-weight:700;color:var(--text-secondary,#94a3b8);text-transform:uppercase;letter-spacing:0.8px;margin-bottom:8px;">📊 Top Categories</div>';

      var maxCatW = categoryWeight[catByWeight[0]] || 1;
      for (var j = 0; j < Math.min(catByWeight.length, 4); j++) {
        var c = catByWeight[j];
        var pct = Math.round((categoryWeight[c] / maxCatW) * 100);
        var cIco = _getCatIcon(c);
        html += '<div style="display:flex;align-items:center;gap:6px;margin-bottom:6px;font-size:10px;">'
          + '<span style="width:90px;color:var(--text-secondary,#94a3b8);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">' + cIco + ' ' + _esc(c) + '</span>'
          + '<div style="flex:1;height:6px;background:rgba(255,255,255,0.05);border-radius:999px;overflow:hidden;"><div style="width:' + pct + '%;height:100%;background:var(--accent,#06b6d4);border-radius:999px;"></div></div>'
          + '<span style="font-weight:700;color:var(--text-primary,#f8fafc);width:45px;text-align:right;">' + _fmtWeight(categoryWeight[c]) + '</span>'
          + '</div>';
      }
      html += '</div></div>';

      // 5. Main Catalog View Containers (Grid / Table)
      html += '<div id="gc-view-grid-container" style="display:grid;grid-template-columns:repeat(auto-fill, minmax(220px, 1fr));gap:12px;">';
      for (var g = 0; g < items.length; g++) {
        var git = items[g];
        var itemW = (typeof git.weight === 'number' && isFinite(git.weight)) ? git.weight : 0;
        var wLabel = _fmtWeight(itemW);
        var isW = git.isWorn === true || (typeof git.markedAsWeightType === 'number' && git.markedAsWeightType === 1);
        var isC = git.isConsumable === true || (typeof git.markedAsWeightType === 'number' && git.markedAsWeightType === 2);
        var typeLabel = isW ? 'Worn' : (isC ? 'Consumable' : 'Base Pack');
        var typeColor = isW ? '#a78bfa' : (isC ? '#f59e0b' : 'var(--accent,#06b6d4)');
        var catAttr = _esc(git.category || 'Other');
        var gIco = _getCatIcon(git.category);

        html += '<div class="gc-item-card" data-cat="' + catAttr + '" data-type="' + typeLabel + '" style="background:var(--surface-card,rgba(255,255,255,0.03));border:1px solid var(--border-mockup,rgba(255,255,255,0.08));border-radius:var(--radius-md,12px);padding:12px;display:flex;flex-direction:column;justify-content:space-between;transition:all 0.15s;position:relative;" onmouseover="this.style.borderColor=\'rgba(6,182,212,0.4)\'" onmouseout="this.style.borderColor=\'var(--border-mockup,rgba(255,255,255,0.08))\'">'
          + '<div>'
          +   '<div style="display:flex;align-items:flex-start;justify-content:space-between;gap:8px;margin-bottom:8px;">'
          +     '<div style="display:flex;align-items:center;gap:8px;flex:1;min-width:0;">'
          +       '<input type="checkbox" class="gc-item-checkbox" data-idx="' + g + '" style="cursor:pointer;" />'
          +       '<div style="width:32px;height:32px;border-radius:var(--radius-sm,8px);background:rgba(255,255,255,0.05);display:flex;align-items:center;justify-content:center;font-size:16px;flex-shrink:0;">' + gIco + '</div>'
          +       '<div style="flex:1;min-width:0;">'
          +         '<div style="font-family:var(--font-outfit,\'Outfit\',sans-serif);font-weight:800;font-size:13px;color:var(--text-primary,#f8fafc);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">' + _esc(git.name || git.displayName || 'Item') + '</div>'
          +         '<div style="font-size:10px;color:var(--text-secondary,#94a3b8);">' + _esc(git.brand || git.category || 'Gear') + '</div>'
          +       '</div>'
          +     '</div>'
          +   '</div>'
          + '</div>'
          + '<div style="display:flex;align-items:center;justify-content:space-between;padding-top:8px;border-top:1px solid var(--border-mockup,rgba(255,255,255,0.05));margin-top:8px;font-size:11px;">'
          +   '<span style="font-weight:800;color:var(--text-primary,#f8fafc);">' + wLabel + '</span>'
          +   '<div style="display:flex;align-items:center;gap:6px;">'
          +     '<span style="font-size:9px;padding:2px 6px;border-radius:var(--radius-sm,4px);background:rgba(255,255,255,0.05);color:' + typeColor + ';font-weight:700;">' + typeLabel + '</span>'
          +     '<button type="button" class="btn gc-edit-item-btn" data-idx="' + g + '" style="padding:3px 7px;border-radius:var(--radius-sm,6px);font-size:10px;font-weight:700;border:1px solid rgba(6,182,212,0.3);background:rgba(6,182,212,0.1);color:var(--accent,#06b6d4);cursor:pointer;font-family:inherit;">✏️</button>'
          +   '</div>'
          + '</div>'
          + '</div>';
      }
      html += '</div>';

      // Table View Container (Hidden by default)
      html += '<div id="gc-view-table-container" style="display:none;width:100%;overflow-x:auto;">'
        + '<table style="width:100%;border-collapse:collapse;font-size:12px;text-align:left;">'
        + '<thead style="border-bottom:1px solid var(--border-mockup,rgba(255,255,255,0.08));color:var(--text-secondary,#94a3b8);font-size:11px;text-transform:uppercase;">'
        + '<tr>'
        +   '<th style="padding:10px 6px;width:30px;"><input type="checkbox" id="gc-select-all" style="cursor:pointer;" title="Select All" /></th>'
        +   '<th style="padding:10px;">Item / Model</th>'
        +   '<th style="padding:10px;">Brand</th>'
        +   '<th style="padding:10px;">Category</th>'
        +   '<th style="padding:10px;">Weight</th>'
        +   '<th style="padding:10px;">Type</th>'
        +   '<th style="padding:10px;text-align:right;">Actions</th>'
        + '</tr>'
        + '</thead>'
        + '<tbody>';
      for (var m = 0; m < items.length; m++) {
        var gItem = items[m];
        var itemW = (typeof gItem.weight === 'number' && isFinite(gItem.weight)) ? gItem.weight : 0;
        var wLabel = _fmtWeight(itemW);
        var isW = gItem.isWorn === true || (typeof gItem.markedAsWeightType === 'number' && gItem.markedAsWeightType === 1);
        var isC = gItem.isConsumable === true || (typeof gItem.markedAsWeightType === 'number' && gItem.markedAsWeightType === 2);
        var typeLabel = isW ? 'Worn' : (isC ? 'Consumable' : 'Base Pack');
        var typeColor = isW ? '#a78bfa' : (isC ? '#f59e0b' : 'var(--accent,#06b6d4)');
        var catAttr = _esc(gItem.category || 'Other');
        var tIco = _getCatIcon(gItem.category);

        html += '<tr class="gc-table-row" data-cat="' + catAttr + '" data-type="' + typeLabel + '" style="border-bottom:1px solid var(--border-mockup,rgba(255,255,255,0.04));">'
          + '<td style="padding:10px 6px;"><input type="checkbox" class="gc-item-checkbox" data-idx="' + m + '" style="cursor:pointer;" /></td>'
          + '<td style="padding:10px;font-weight:700;color:var(--text-primary,#f8fafc);font-family:var(--font-outfit,\'Outfit\',sans-serif);">' + tIco + ' ' + _esc(gItem.name || gItem.displayName || 'Item') + '</td>'
          + '<td style="padding:10px;color:var(--text-secondary,#94a3b8);">' + _esc(gItem.brand || '—') + '</td>'
          + '<td style="padding:10px;color:var(--accent,#06b6d4);font-weight:600;">' + _esc(gItem.category || 'Other') + '</td>'
          + '<td style="padding:10px;color:var(--text-primary,#f8fafc);font-weight:700;">' + wLabel + '</td>'
          + '<td style="padding:10px;"><span style="font-size:10px;padding:3px 8px;border-radius:var(--radius-sm,6px);background:rgba(255,255,255,0.05);color:' + typeColor + ';font-weight:700;">' + typeLabel + '</span></td>'
          + '<td style="padding:10px;text-align:right;"><button type="button" class="btn gc-edit-item-btn" data-idx="' + m + '" style="padding:4px 8px;border-radius:var(--radius-sm,6px);font-size:10px;font-weight:700;border:1px solid rgba(6,182,212,0.3);background:rgba(6,182,212,0.1);color:var(--accent,#06b6d4);cursor:pointer;font-family:inherit;">✏️ Edit</button></td>'
          + '</tr>';
      }
      html += '</tbody></table></div>';

    } else {
      // Clean Empty State in Full View
      html += '<div style="padding:40px 24px;text-align:center;color:var(--text-secondary,#94a3b8);font-size:13px;line-height:1.6;background:var(--surface-card,rgba(255,255,255,0.02));border:1px solid var(--border-mockup,rgba(255,255,255,0.06));border-radius:var(--radius-md,14px);max-width:540px;margin:20px auto;">'
        + '<div style="width:64px;height:64px;border-radius:50%;background:rgba(6,182,212,0.12);border:1px solid rgba(6,182,212,0.25);display:flex;align-items:center;justify-content:center;font-size:30px;margin:0 auto 14px;">📦</div>'
        + '<strong style="color:var(--text-primary,#f8fafc);font-size:16px;font-weight:800;display:block;margin-bottom:6px;font-family:var(--font-outfit,\'Outfit\',sans-serif);">Your Gear Closet is empty</strong>'
        + '<p style="color:var(--text-secondary,#94a3b8);margin-bottom:20px;font-size:12px;max-width:400px;margin-left:auto;margin-right:auto;">Start building your ultralight gear library by adding items manually, importing a CSV list, or loading pre-populated default gear.</p>'
        + '<div style="display:flex;align-items:center;justify-content:center;gap:10px;flex-wrap:wrap;">'
        +   '<button type="button" class="btn gc-btn-add-item" style="padding:9px 18px;background:rgba(16,185,129,0.18);border:1px solid rgba(16,185,129,0.4);border-radius:var(--radius-sm,8px);color:var(--success,#10b981);font-size:12px;font-weight:700;cursor:pointer;font-family:inherit;">➕ Add New Item</button>'
        +   '<button type="button" class="btn gc-btn-import-csv" style="padding:9px 16px;background:rgba(6,182,212,0.12);border:1px solid rgba(6,182,212,0.3);border-radius:var(--radius-sm,8px);color:var(--accent,#06b6d4);font-size:12px;font-weight:700;cursor:pointer;font-family:inherit;">📥 Import CSV</button>'
        +   '<button type="button" class="btn gc-btn-load-default" style="padding:9px 16px;background:rgba(245,158,11,0.12);border:1px solid rgba(245,158,11,0.3);border-radius:var(--radius-sm,8px);color:var(--warning,#f59e0b);font-size:12px;font-weight:700;cursor:pointer;font-family:inherit;">✨ Load Defaults</button>'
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
      try {
        if (typeof window.globalOpenGearClosetInline === 'function') {
          window.globalOpenGearClosetInline();
        }
        if (typeof window.loadAllGearManager === 'function') {
          window.loadAllGearManager();
        } else if (typeof window.globalShowPanel === 'function') {
          window.globalShowPanel('gear-closet');
        }
      } catch (err) { console.warn('[GearClosetPanel] open-full click threw:', err); }
    };

    var ctas = slotEl.querySelectorAll('#gear-closet-panel-open-full, .gc-open-full-btn');
    ctas.forEach(function (cta) {
      cta.addEventListener('click', openFull);
    });

    // Attach Action Bar Handlers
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

    var moreBtn = slotEl.querySelector('#gc-more-options-btn');
    var moreMenu = slotEl.querySelector('#gc-more-options-menu');
    if (moreBtn && moreMenu) {
      moreBtn.addEventListener('click', function (e) {
        if (e) e.stopPropagation();
        var isHidden = moreMenu.style.display === 'none';
        moreMenu.style.display = isHidden ? 'block' : 'none';
      });
      document.addEventListener('click', function () {
        if (moreMenu) moreMenu.style.display = 'none';
      });
    }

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

    // View Mode Toggle (Grid vs Table)
    var btnGrid = slotEl.querySelector('#gc-btn-grid');
    var btnTable = slotEl.querySelector('#gc-btn-table');
    var gridContainer = slotEl.querySelector('#gc-view-grid-container');
    var tableContainer = slotEl.querySelector('#gc-view-table-container');

    if (btnGrid && btnTable && gridContainer && tableContainer) {
      btnGrid.addEventListener('click', function () {
        btnGrid.classList.add('active');
        btnGrid.style.background = 'rgba(6,182,212,0.18)';
        btnGrid.style.borderColor = 'rgba(6,182,212,0.4)';
        btnGrid.style.color = 'var(--accent,#06b6d4)';

        btnTable.classList.remove('active');
        btnTable.style.background = 'var(--surface-card,rgba(255,255,255,0.04))';
        btnTable.style.borderColor = 'var(--border-mockup,rgba(255,255,255,0.08))';
        btnTable.style.color = 'var(--text-secondary,#94a3b8)';

        gridContainer.style.display = 'grid';
        tableContainer.style.display = 'none';
      });

      btnTable.addEventListener('click', function () {
        btnTable.classList.add('active');
        btnTable.style.background = 'rgba(6,182,212,0.18)';
        btnTable.style.borderColor = 'rgba(6,182,212,0.4)';
        btnTable.style.color = 'var(--accent,#06b6d4)';

        btnGrid.classList.remove('active');
        btnGrid.style.background = 'var(--surface-card,rgba(255,255,255,0.04))';
        btnGrid.style.borderColor = 'var(--border-mockup,rgba(255,255,255,0.08))';
        btnGrid.style.color = 'var(--text-secondary,#94a3b8)';

        tableContainer.style.display = 'block';
        gridContainer.style.display = 'none';
      });
    }

    // Select All & Item Selection Counter
    var selectAllCb = slotEl.querySelector('#gc-select-all');
    var itemCheckboxes = slotEl.querySelectorAll('.gc-item-checkbox');
    var selectedCountEl = slotEl.querySelector('#gc-selected-count');

    var updateSelectedCount = function () {
      var checkedCount = 0;
      itemCheckboxes.forEach(function (cb) {
        if (cb.checked) checkedCount++;
      });
      if (selectedCountEl) selectedCountEl.textContent = checkedCount;
    };

    if (selectAllCb) {
      selectAllCb.addEventListener('change', function () {
        var isChecked = selectAllCb.checked;
        itemCheckboxes.forEach(function (cb) {
          cb.checked = isChecked;
        });
        updateSelectedCount();
      });
    }

    itemCheckboxes.forEach(function (cb) {
      cb.addEventListener('change', updateSelectedCount);
    });

    // Group By Selector
    var groupSelect = slotEl.querySelector('#gc-group-select');
    if (groupSelect && gridContainer && tableContainer) {
      groupSelect.addEventListener('change', function () {
        var groupVal = groupSelect.value;
        var cardsArr = Array.prototype.slice.call(gridContainer.children);
        cardsArr.sort(function (a, b) {
          var attr = groupVal === 'type' ? 'data-type' : (groupVal === 'category' ? 'data-cat' : '');
          if (!attr) return 0;
          var valA = a.getAttribute(attr) || '';
          var valB = b.getAttribute(attr) || '';
          return valA.localeCompare(valB);
        });
        cardsArr.forEach(function (c) { gridContainer.appendChild(c); });

        var tbody = tableContainer.querySelector('tbody');
        if (tbody) {
          var rowsArr = Array.prototype.slice.call(tbody.children);
          rowsArr.sort(function (a, b) {
            var attr = groupVal === 'type' ? 'data-type' : (groupVal === 'category' ? 'data-cat' : '');
            if (!attr) return 0;
            var valA = a.getAttribute(attr) || '';
            var valB = b.getAttribute(attr) || '';
            return valA.localeCompare(valB);
          });
          rowsArr.forEach(function (r) { tbody.appendChild(r); });
        }
      });
    }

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
        catChips.forEach(function (c) {
          c.style.background = 'var(--surface-card,rgba(255,255,255,0.03))';
          c.style.borderColor = 'var(--border-mockup,rgba(255,255,255,0.08))';
          c.style.color = 'var(--text-secondary,#94a3b8)';
        });
        chip.style.background = 'rgba(6,182,212,0.18)';
        chip.style.borderColor = 'rgba(6,182,212,0.4)';
        chip.style.color = 'var(--accent,#06b6d4)';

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
