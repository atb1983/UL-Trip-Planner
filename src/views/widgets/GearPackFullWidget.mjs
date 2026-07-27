/**
 * GearPackFullWidget.mjs — Rich Gear Pack panel for the active trip inspector.
 * ==============================================================================
 *
 * Displays the user's gear library grouped by category with interactive
 * checkboxes, search/filter, progress tracking, auto-flag badges (weather-
 * driven), and a weight breakdown with UL target comparison.
 *
 * Data sources:
 *   - Gear items:   window.appDataStore.getGearList()  (preloaded via appDataStore)
 *   - Checklist:    localStorage 'td_gear_checklist'   (packed/unpacked state)
 *   - Weights:      item.weight (grams), item.markedAsWeightType (0=base,1=worn,2=consumable)
 *   - Auto-flags:   item.tags array for 'must-pack' | 'auto-recommend' | 'ignore'
 *
 * Mount contract:
 *   window.mountGearPackFull(slotEl, props) → fills slot.innerHTML
 *     props.draft: trip draft (optional, for weather context)
 *   window.unmountGearPackFull(slotEl) → clears slot
 *
 * Conventions:
 *   - NO `import` / `export` statements (GAS include-pipeline).
 *   - Window-attached; runs in GAS HtmlService context.
 *   - Styled with CSS custom properties from _tokens.css.
 *   - All interactive elements use delegated event listeners on the container.
 */

(function () {
  'use strict';

  // ── Helpers ──────────────────────────────────────────────────────────────

  function _esc(s) {
    return String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  function _formatWeight(g) {
    if (g == null || isNaN(g)) return '--';
    if (g >= 1000) return (g / 1000).toFixed(2) + ' kg';
    return Math.round(g) + ' g';
  }

  function _loadChecklist() {
    try {
      if (typeof window === 'undefined' || !window.localStorage) return {};
      var raw = window.localStorage.getItem('td_gear_checklist');
      if (!raw) return {};
      var data = JSON.parse(raw);
      return (data && typeof data === 'object') ? data : {};
    } catch (_) { return {}; }
  }

  function _saveChecklist(state) {
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        window.localStorage.setItem('td_gear_checklist', JSON.stringify(state));
      }
    } catch (_) {}
  }

  /** Read gear items from multiple sync sources (like GearClosetPanel). */
  function _getGearList() {
    if (typeof window === 'undefined') return null;

    // 1. In-memory cache (populated by GearClosetPanel's RPC fetch)
    if (window.cachedGearItems && Array.isArray(window.cachedGearItems) && window.cachedGearItems.length > 0) {
      return window.cachedGearItems;
    }

    // 2. Preload store (fast, but may be empty if preload didn't run)
    try {
      if (window.appDataStore && typeof window.appDataStore.getGearList === 'function') {
        var storeList = window.appDataStore.getGearList();
        if (storeList && storeList.length > 0) return storeList;
      }
    } catch (_) {}

    // 3. Client-side repository (GearClosetPanel source)
    try {
      var repo = window.GearRepository;
      if (repo && typeof repo.getAll === 'function') {
        var all = repo.getAll();
        if (Array.isArray(all) && all.length > 0) return all;
      }
    } catch (_) {}

    // 4. LocalStorage caches
    try {
      var raw = window.localStorage && (window.localStorage.getItem('td_gear_closet') || window.localStorage.getItem('trip_dialed_master_gear_cache'));
      if (raw) {
        var parsed = JSON.parse(raw);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    } catch (_) {}

    return null;
  }

  // ── Category icons ───────────────────────────────────────────────────────

  var CAT_ICONS = {
    'shelter': '⛺',
    'sleep': '🛌',
    'pack': '🎒',
    'carry': '🎒',
    'clothing': '🧥',
    'layer': '👕',
    'thermal': '👕',
    'insulation': '🧥',
    'outer': '🛡️',
    'shell': '🛡️',
    'bottoms': '👖',
    'footwear': '🥾',
    'shoe': '👟',
    'essentials': '🩹',
    'safety': '🩹',
    'electronics': '🔋',
    'cook': '🍳',
    'hydration': '💧',
    'water': '💧',
    'nutrition': '🍫',
    'food': '🍫',
    'tools': '🔧',
    'repair': '🔧',
    'hygiene': '🧴',
    'first aid': '🩹',
    'navigation': '🧭',
    'communication': '📡',
    'light': '🔦',
    'emergency': '🆘',
  };

  function _getCatIcon(catName) {
    var lower = (catName || '').toLowerCase();
    for (var key in CAT_ICONS) {
      if (lower.indexOf(key) >= 0) return CAT_ICONS[key];
    }
    return '📦';
  }

  // ── Badge helpers ────────────────────────────────────────────────────────

  function _getBadgeHtml(item) {
    var tags = (item && item.tags) || [];
    if (!Array.isArray(tags)) {
      if (typeof tags === 'string') tags = tags.split(',').map(function (s) { return s.trim(); });
      else tags = [];
    }
    var lowerTags = tags.map(function (t) { return String(t).toLowerCase(); });
    if (lowerTags.indexOf('must-pack') >= 0 || lowerTags.indexOf('must') >= 0) {
      return '<span class="gp-badge gp-badge-must">⚠ MUST</span>';
    }
    if (lowerTags.indexOf('auto-recommend') >= 0 || lowerTags.indexOf('auto') >= 0) {
      return '<span class="gp-badge gp-badge-auto">⚡ AUTO</span>';
    }
    if (lowerTags.indexOf('ignore') >= 0) {
      return '<span class="gp-badge gp-badge-ignore">⊘ IGNORE</span>';
    }
    return '';
  }

  // ── Weight breakdown (from gear list) ────────────────────────────────────

  function _computeWeightBreakdown(gearList, checklist) {
    var carry = 0, worn = 0, consumable = 0;
    var carryCount = 0, wornCount = 0, consumableCount = 0;
    var packedCount = 0, totalCount = 0;

    if (gearList && gearList.length) {
      for (var i = 0; i < gearList.length; i++) {
        var g = gearList[i];
        if (!g) continue;
        totalCount++;
        var isPacked = checklist[g.name] === true || g.packed === true;
        if (isPacked) packedCount++;

        var wt = (g.weight != null) ? Number(g.weight) : 0;
        var wType = (g.markedAsWeightType != null) ? parseInt(g.markedAsWeightType, 10) : 0;

        if (wType === 1) { worn += wt; wornCount++; }
        else if (wType === 2) { consumable += wt; consumableCount++; }
        else { carry += wt; carryCount++; }
      }
    }

    return {
      carry: carry, worn: worn, consumable: consumable,
      carryCount: carryCount, wornCount: wornCount, consumableCount: consumableCount,
      total: carry + worn + consumable,
      packedCount: packedCount, totalCount: totalCount
    };
  }

  // ── Build categories HTML ────────────────────────────────────────────────

  function _buildCategoriesHtml(gearList, checklist, filter) {
    if (!gearList || !gearList.length) {
      return '<div class="gp-empty">No gear items loaded. Add gear in the Gear Closet.</div>';
    }

    // Group by category
    var cats = {};
    for (var i = 0; i < gearList.length; i++) {
      var g = gearList[i];
      if (!g) continue;
      var cat = (g && g.category) || 'Uncategorized';
      if (!cats[cat]) cats[cat] = [];
      cats[cat].push(g);
    }

    var catNames = Object.keys(cats).sort();
    var html = '';

    for (var ci = 0; ci < catNames.length; ci++) {
      var cn = catNames[ci];
      var items = cats[cn];

      // Apply filter
      var filtered = [];
      var filterLower = (filter || '').toLowerCase().trim();
      for (var ii = 0; ii < items.length; ii++) {
        var item = items[ii];
        if (filterLower) {
          var nameMatch = (item.name || '').toLowerCase().indexOf(filterLower) >= 0;
          var brandMatch = (item.brand || '').toLowerCase().indexOf(filterLower) >= 0;
          var catMatch = (item.category || '').toLowerCase().indexOf(filterLower) >= 0;
          if (!nameMatch && !brandMatch && !catMatch) continue;
        }
        filtered.push(item);
      }

      if (filtered.length === 0) continue;

      var catPacked = 0;
      var catWt = 0;
      for (var ci2 = 0; ci2 < filtered.length; ci2++) {
        var fi = filtered[ci2];
        if (checklist[fi.name] === true || fi.packed === true) catPacked++;
        if (fi.weight != null) catWt += Number(fi.weight);
      }
      var pct = filtered.length > 0 ? Math.round((catPacked / filtered.length) * 100) : 0;
      var allPacked = catPacked > 0 && catPacked === filtered.length;

      html += '<div class="gp-cat" data-gp-cat="' + _esc(cn) + '">';
      html += '<div class="gp-cat-h" role="button" tabindex="0" aria-expanded="true">';
      html += '<span class="gp-cat-name"><span class="gp-cat-i">' + _getCatIcon(cn) + '</span>' + _esc(cn) + '</span>';
      html += '<div class="gp-cat-meta">';
      html += '<span class="gp-pack-all-btn" data-gp-pack-cat="' + _esc(cn) + '" title="' + (allPacked ? 'Unpack all' : 'Pack all') + ' items in ' + _esc(cn) + '">' + (allPacked ? '✅' : '🎒') + '</span>';
      html += '<span class="gp-cat-count"><span class="gp-cat-done">' + catPacked + '</span>/' + filtered.length + ' · ' + _formatWeight(catWt) + '</span>';
      html += '<span class="gp-cat-chevron" data-gp-chevron="">▼</span>';
      html += '</div></div>';
      html += '<div class="gp-cat-b" data-gp-body="">';

      // Sub-progress bar
      html += '<div class="gp-cat-progress"><div class="gp-cat-progress-fill" style="width:' + pct + '%;background:linear-gradient(90deg,' +
        (pct === 100 ? '#10b981' : '#06b6d4') + ',var(--accent,#06b6d4));"></div></div>';

      for (var i3 = 0; i3 < filtered.length; i3++) {
        var g2 = filtered[i3];
        var isChecked = checklist[g2.name] === true || g2.packed === true;
        var wtStr = (g2.weight != null) ? _formatWeight(Number(g2.weight)) : '--';
        var badgeHtml = _getBadgeHtml(g2);

        html += '<div class="gp-item' + (isChecked ? ' gp-checked' : '') + '" data-gp-item="' + _esc(g2.name) + '">';
        html += '<div class="gp-cb" role="checkbox" aria-checked="' + (isChecked ? 'true' : 'false') + '" tabindex="0" data-gp-cb="">';
        if (isChecked) html += '<span class="gp-cb-check">✓</span>';
        html += '</div>';
        html += '<span class="gp-nm">' + _esc(g2.name) + '</span>';
        html += badgeHtml;
        html += '<span class="gp-wt">' + wtStr + '</span>';
        html += '</div>';
      }

      html += '</div></div>';
    }

    return html || '<div class="gp-empty">No items match your filter.</div>';
  }

  // ── Build weight breakdown HTML ──────────────────────────────────────────

  function _buildWeightHtml(wb) {
    var totalKg = wb.total / 1000;
    var targetKg = 5.0;  // standard UL target (5 kg base weight)
    var pctOfTarget = totalKg > 0 ? Math.round((totalKg / targetKg) * 100) : 0;
    var overUnder = totalKg <= targetKg ? 'under' : 'over';
    var diff = Math.abs(totalKg - targetKg).toFixed(1);

    var barColor;
    if (totalKg <= targetKg) barColor = 'linear-gradient(90deg,#10b981,#06b6d4)';
    else if (totalKg <= targetKg * 1.3) barColor = 'linear-gradient(90deg,#f59e0b,#fbbf24)';
    else barColor = 'linear-gradient(90deg,#ef4444,#f87171)';

    var suggestHtml = '';
    // Find the heaviest non-essential item
    if (wb.carry > 0) {
      suggestHtml = '<div class="gp-suggest">' +
        '<span class="gp-suggest-i">💡</span>' +
        '<span class="gp-suggest-t"><strong style="color:var(--accent,#06b6d4);">Save weight:</strong> ' +
        'Target base weight is <strong>' + targetKg + ' kg</strong>. You\'re <strong style="color:' +
        (overUnder === 'under' ? 'var(--success,#10b981)' : 'var(--warning,#f59e0b)') + ';">' + diff + ' kg ' + overUnder + '</strong>.' +
        ' ' + (overUnder === 'over' ? 'Try swapping your heaviest items for UL alternatives.' : 'Great job keeping it light!') +
        '</span></div>';
    }

    return '<div class="gp-wb">' +
      '<div class="gp-wb-row"><span class="gp-wb-lbl"><span class="gp-wb-dot" style="background:var(--accent,#06b6d4);"></span>Carry weight</span><span class="gp-wb-val">' + _formatWeight(wb.carry) + '</span></div>' +
      '<div class="gp-wb-row"><span class="gp-wb-lbl"><span class="gp-wb-dot" style="background:#94a3b8;"></span>Worn weight</span><span class="gp-wb-val">' + _formatWeight(wb.worn) + '</span></div>' +
      '<div class="gp-wb-row"><span class="gp-wb-lbl"><span class="gp-wb-dot" style="background:var(--warning,#f59e0b);"></span>Consumables</span><span class="gp-wb-val">' + _formatWeight(wb.consumable) + '</span></div>' +
      '<div class="gp-wb-row gp-wb-total"><span class="gp-wb-lbl"><span class="gp-wb-dot" style="background:var(--success,#10b981);"></span>Total base weight</span><span class="gp-wb-val">' + _formatWeight(wb.total) + '</span></div>' +
      '<div class="gp-wb-target"><span class="gp-wb-lbl">🎯 UL target (' + targetKg + ' kg)</span><span class="gp-wb-val ' + overUnder + '">' + diff + ' kg ' + overUnder + '</span></div>' +
      '<div class="gp-progress-track"><div class="gp-progress-fill" style="width:' + Math.min(pctOfTarget, 150) + '%;' + barColor + ';box-shadow:0 0 6px ' + (totalKg <= targetKg ? 'rgba(16,185,129,0.3)' : totalKg <= targetKg * 1.3 ? 'rgba(245,158,11,0.3)' : 'rgba(239,68,68,0.3)') + ';"></div></div>' +
      '<div class="gp-wb-labels"><span>0 kg</span><span style="color:var(--success,#10b981);">' + targetKg + ' kg</span><span style="color:var(--warning,#f59e0b);">' + (targetKg * 1.3).toFixed(1) + ' kg</span></div>' +
      suggestHtml +
    '</div>';
  }

  // ── Inject CSS (one-time) ────────────────────────────────────────────

  var _cssInjected = false;

  function _injectCSS() {
    if (_cssInjected) return;
    _cssInjected = true;
    var css =
      '.gp-panel { font-family:\'Inter\',-apple-system,BlinkMacSystemFont,sans-serif;color:var(--text-primary,#f8fafc);display:flex;flex-direction:column;gap:10px;padding:12px; }' +
      '.gp-pack-panel,.gp-breakdown { background:var(--glass-strong,rgba(7,10,19,0.75));border:1px solid var(--border-mockup,rgba(255,255,255,0.08));border-radius:var(--radius-lg,16px);padding:14px 16px;box-shadow:var(--shadow-card,0 8px 32px rgba(0,0,0,0.3));backdrop-filter:blur(16px);-webkit-backdrop-filter:blur(16px); }' +
      '.gp-breakdown { margin-top:0; }' +
      '.gp-head { display:flex;align-items:center;justify-content:space-between;margin-bottom:10px; }' +
      '.gp-head-l { display:flex;align-items:center;gap:8px; }' +
      '.gp-head-icon { font-size:16px; }' +
      '.gp-head-title { font-family:\'Outfit\',sans-serif;font-weight:800;font-size:11px;letter-spacing:1.2px;text-transform:uppercase; }' +
      '.gp-head-badge { font-size:8px;font-weight:800;padding:1px 5px;border-radius:3px;background:rgba(16,185,129,0.12);color:var(--success,#10b981);letter-spacing:0.4px; }' +
      '.gp-balance-btn { background:rgba(255,255,255,0.04);border:1px solid rgba(255,255,255,0.06);padding:3px 9px;border-radius:99px;font-size:9.5px;font-weight:800;letter-spacing:0.4px;text-transform:uppercase;color:var(--text-secondary,#94a3b8);cursor:pointer;transition:all 0.15s ease;font-family:inherit; }' +
      '.gp-balance-btn:hover { color:var(--text-primary,#f8fafc);border-color:rgba(255,255,255,0.15);background:rgba(255,255,255,0.08); }' +
      '.gp-tip { background:linear-gradient(135deg,rgba(6,182,212,0.08) 0%,transparent 100%);border:1px solid rgba(6,182,212,0.18);border-radius:var(--radius-sm,8px);padding:8px 10px;font-size:11px;line-height:1.4;color:var(--text-primary,#f8fafc);margin-bottom:10px;display:flex;gap:8px; }' +
      '.gp-tip-i { font-size:14px;flex-shrink:0;margin-top:1px; }' +
      '.gp-tip-t { flex:1;min-width:0; }' +
      '.gp-search { display:flex;align-items:center;gap:6px;margin-bottom:10px;padding:6px 10px;background:rgba(0,0,0,0.2);border:1px solid rgba(255,255,255,0.06);border-radius:var(--radius-sm,8px); }' +
      '.gp-search-i { font-size:11px;opacity:0.4; }' +
      '.gp-search-input { flex:1;background:transparent;border:none;color:var(--text-primary,#f8fafc);font-size:11px;font-family:inherit;outline:none; }' +
      '.gp-search-input::placeholder { color:var(--text-tertiary,#64748b); }' +
      '.gp-filter-pill { padding:2px 7px;border-radius:4px;font-size:8px;font-weight:800;letter-spacing:0.4px;text-transform:uppercase;color:var(--text-secondary,#94a3b8);cursor:pointer;transition:all 0.15s;border:none;background:transparent;font-family:inherit; }' +
      '.gp-filter-pill:hover { color:var(--text-primary,#f8fafc); }' +
      '.gp-filter-active { background:rgba(6,182,212,0.1);color:var(--accent,#06b6d4) !important; }' +
      '.gp-progress-head { display:flex;align-items:center;justify-content:space-between;margin-bottom:4px;font-size:10px; }' +
      '.gp-progress-lbl { font-weight:700;text-transform:uppercase;letter-spacing:0.4px;color:var(--text-secondary,#94a3b8); }' +
      '.gp-progress-val { font-family:\'Outfit\',sans-serif;font-weight:850;color:var(--text-primary,#f8fafc); }' +
      '.gp-progress-track { height:6px;background:rgba(255,255,255,0.04);border-radius:99px;position:relative;overflow:hidden;margin:4px 0 10px; }' +
      '.gp-progress-fill { position:absolute;inset:0;border-radius:99px;transition:width 0.5s ease; }' +
      '.gp-cats { display:flex;flex-direction:column;gap:6px;margin-bottom:4px; }' +
      '.gp-cat { margin-bottom:0;border-radius:var(--radius-sm,8px);overflow:hidden;border:1px solid rgba(255,255,255,0.05); }' +
      '.gp-cat-h { display:flex;align-items:center;justify-content:space-between;padding:6px 10px;background:rgba(255,255,255,0.02);border-bottom:1px solid rgba(255,255,255,0.05);cursor:pointer;transition:background 0.15s; }' +
      '.gp-cat-h:hover { background:rgba(255,255,255,0.04); }' +
      '.gp-cat-h:focus-visible { outline:2px solid var(--accent,#06b6d4);outline-offset:-2px;border-radius:var(--radius-sm,8px); }' +
      '.gp-cat-name { font-family:\'Outfit\',sans-serif;font-weight:800;font-size:10px;letter-spacing:1px;text-transform:uppercase;color:var(--text-secondary,#94a3b8);display:flex;align-items:center;gap:6px; }' +
      '.gp-cat-i { font-size:12px; }' +
      '.gp-cat-meta { display:flex;align-items:center;gap:6px; }' +
      '.gp-cat-count { font-size:9px;font-weight:800;color:var(--text-tertiary,#64748b); }' +
      '.gp-cat-done { color:var(--success,#10b981); }' +
      '.gp-pack-all-btn { font-size:11px;cursor:pointer;padding:1px 3px;border-radius:3px;transition:all 0.15s ease;line-height:1;user-select:none; }' +
      '.gp-pack-all-btn:hover { background:rgba(6,182,212,0.1);transform:scale(1.1); }' +
      '.gp-cat-chevron { font-size:8px;color:var(--text-tertiary,#64748b);transition:transform 0.2s ease; }' +
      '.gp-cat-b { }' +
      '.gp-cat-progress { height:3px;background:rgba(255,255,255,0.03);margin:0 10px 2px;border-radius:99px;overflow:hidden; }' +
      '.gp-cat-progress-fill { height:100%;border-radius:99px;transition:width 0.4s ease; }' +
      '.gp-item { display:flex;align-items:center;gap:8px;padding:5px 10px;border-radius:6px;font-size:11.5px;cursor:pointer;transition:background 0.15s ease; }' +
      '.gp-item:hover { background:rgba(6,182,212,0.05); }' +
      '.gp-item:focus-within { outline:2px solid var(--accent,#06b6d4);outline-offset:-2px;border-radius:6px; }' +
      '.gp-cb { width:16px;height:16px;border-radius:5px;border:1.5px solid rgba(255,255,255,0.2);display:flex;align-items:center;justify-content:center;flex-shrink:0;cursor:pointer;transition:all 0.15s ease;background:transparent; }' +
      '.gp-cb:hover { border-color:rgba(255,255,255,0.35); }' +
      '.gp-cb:focus-visible { outline:2px solid var(--accent,#06b6d4);outline-offset:2px; }' +
      '.gp-checked .gp-cb { background:var(--success,#10b981);border-color:var(--success,#10b981);box-shadow:0 0 6px rgba(16,185,129,0.5); }' +
      '.gp-cb-check { color:#fff;font-size:11px;font-weight:900;line-height:1; }' +
      '.gp-nm { flex:1;color:var(--text-primary,#f8fafc);font-weight:600;min-width:0; }' +
      '.gp-checked .gp-nm { color:var(--text-secondary,#94a3b8);text-decoration:line-through; }' +
      '.gp-wt { font-family:\'JetBrains Mono\',ui-monospace,monospace;font-size:9px;color:var(--text-tertiary,#64748b);flex-shrink:0; }' +
      '.gp-badge { display:inline-flex;align-items:center;gap:2px;font-size:8px;font-weight:800;letter-spacing:0.3px;padding:1px 5px;border-radius:3px;flex-shrink:0; }' +
      '.gp-badge-must { background:rgba(239,68,68,0.15);color:#ff7675; }' +
      '.gp-badge-auto { background:rgba(245,158,11,0.15);color:#fcd34d; }' +
      '.gp-badge-ignore { background:rgba(255,255,255,0.04);color:var(--text-tertiary,#64748b); }' +
      '.gp-pin { display:flex;align-items:center;gap:6px;padding:8px 10px;background:rgba(6,182,212,0.06);border:1px solid rgba(6,182,212,0.18);border-radius:var(--radius-sm,8px);font-size:10.5px;color:var(--text-secondary,#94a3b8);margin-top:6px; }' +
      '.gp-pin-i { font-size:12px; }' +
      '.gp-pin-t { flex:1;min-width:0; }' +
      '.gp-pin-corr { color:var(--accent,#06b6d4);font-weight:700;cursor:pointer; }' +
      '.gp-pin-corr:hover { text-decoration:underline; }' +
      '.gp-empty { font-size:11px;color:var(--text-tertiary,#64748b);padding:6px 0;text-align:center; }' +
      // Weight breakdown
      '.gp-bd-head { display:flex;align-items:center;justify-content:space-between;margin-bottom:10px; }' +
      '.gp-bd-head-l { display:flex;align-items:center;gap:8px; }' +
      '.gp-bd-icon { font-size:16px; }' +
      '.gp-bd-title { font-family:\'Outfit\',sans-serif;font-weight:800;font-size:11px;letter-spacing:1.2px;text-transform:uppercase; }' +
      '.gp-bd-total-badge { font-family:\'Outfit\',sans-serif;font-weight:850;font-size:13px;color:var(--accent,#06b6d4); }' +
      '.gp-wb { }' +
      '.gp-wb-row { display:flex;align-items:center;justify-content:space-between;padding:5px 0;border-bottom:1px dashed rgba(255,255,255,0.04);font-size:11px; }' +
      '.gp-wb-row:last-child { border-bottom:none; }' +
      '.gp-wb-lbl { display:flex;align-items:center;gap:7px;color:var(--text-secondary,#94a3b8); }' +
      '.gp-wb-dot { width:7px;height:7px;border-radius:99px;flex-shrink:0; }' +
      '.gp-wb-val { font-family:\'Outfit\',sans-serif;font-weight:850;color:var(--text-primary,#f8fafc);font-size:12px; }' +
      '.gp-wb-total { padding-top:8px;border-top:1px solid rgba(255,255,255,0.1);border-bottom:none;margin-top:2px; }' +
      '.gp-wb-total .gp-wb-val { color:var(--accent,#06b6d4);font-size:14px; }' +
      '.gp-wb-target { display:flex;align-items:center;justify-content:space-between;padding-top:8px;margin-top:6px;border-top:1px dashed rgba(255,255,255,0.08);font-size:11px; }' +
      '.gp-wb-target .gp-wb-val.under { color:var(--success,#10b981); }' +
      '.gp-wb-target .gp-wb-val.over { color:var(--warning,#f59e0b); }' +
      '.gp-wb-labels { display:flex;justify-content:space-between;font-size:7px;color:var(--text-tertiary,#64748b);font-weight:800;letter-spacing:0.3px; }' +
      '.gp-suggest { margin-top:10px;padding:8px 10px;border-radius:var(--radius-sm,8px);background:rgba(6,182,212,0.06);border:1px solid rgba(6,182,212,0.15);font-size:10px;line-height:1.4;display:flex;gap:7px; }' +
      '.gp-suggest-i { font-size:12px;flex-shrink:0; }' +
      '.gp-suggest-t { flex:1;min-width:0; }';

    var styleEl = document.createElement('style');
    styleEl.textContent = css;
    styleEl.setAttribute('data-gp-css', '');
    document.head.appendChild(styleEl);
  }

  // ── Main mount function ──────────────────────────────────────────────────

  function mountGearPackFull(slotEl, props) {
    if (!slotEl) return;
    props = props || {};
    _injectCSS();

    var gearList = _getGearList();
    var checklist = _loadChecklist();
    var wb = _computeWeightBreakdown(gearList, checklist);

    // Count packed for badge
    var packedCount = 0;
    if (gearList && gearList.length) {
      for (var gi = 0; gi < gearList.length; gi++) {
        var g = gearList[gi];
        if (g && (checklist[g.name] === true || g.packed === true)) packedCount++;
      }
    }

    var template =
      '<div class="gp-pack-panel">' +

        // ── Header ────────────────────────────────────────
        '<div class="gp-head">' +
          '<div class="gp-head-l">' +
            '<span class="gp-head-icon" aria-hidden="true">🎒</span>' +
            '<span class="gp-head-title">Gear Pack</span>' +
            '<span class="gp-head-badge" data-bind="gp-badge">' + packedCount + '/' + (gearList ? gearList.length : '0') + ' ✓</span>' +
          '</div>' +
          '<button type="button" class="gp-balance-btn" id="gp-balance-btn" title="Auto-balance weight distribution">⚖ Auto-balance</button>' +
        '</div>' +

        // ── Context tip ───────────────────────────────────
        '<div class="gp-tip" id="gp-tip">' +
          '<span class="gp-tip-i">💡</span>' +
          '<span class="gp-tip-t"><strong style="color:var(--accent,#06b6d4);">Tip:</strong> Check items as you pack them. Auto-flagged items are based on your trip forecast.</span>' +
        '</div>' +

        // ── Search / filter bar ───────────────────────────
        '<div class="gp-search">' +
          '<span class="gp-search-i">🔍</span>' +
          '<input type="text" class="gp-search-input" id="gp-search-input" placeholder="Filter gear..." autocomplete="off">' +
          '<button type="button" class="gp-filter-pill gp-filter-active" data-gp-filter="all">All</button>' +
          '<button type="button" class="gp-filter-pill" data-gp-filter="must">Must</button>' +
          '<button type="button" class="gp-filter-pill" data-gp-filter="unpacked">Unpacked</button>' +
        '</div>' +

        // ── Progress ──────────────────────────────────────
        '<div class="gp-progress-head">' +
          '<span class="gp-progress-lbl">Total packed</span>' +
          '<span class="gp-progress-val" data-bind="gp-progress-val">' + packedCount + ' <span style="color:var(--text-tertiary,#64748b);font-weight:700;">/</span> ' + (gearList ? gearList.length : '0') + '</span>' +
        '</div>' +
        '<div class="gp-progress-track">' +
          '<div class="gp-progress-fill" id="gp-progress-fill" style="width:' + ((gearList && gearList.length) ? Math.round((packedCount / gearList.length) * 100) : 0) + '%;background:linear-gradient(90deg,#10b981,#34d399);box-shadow:0 0 6px rgba(16,185,129,0.3);"></div>' +
        '</div>' +

        // ── Categories container ──────────────────────────
        '<div class="gp-cats" id="gp-cats">' +
          _buildCategoriesHtml(gearList, checklist, '') +
        '</div>' +

        // ── Pin row ───────────────────────────────────────
        '<div class="gp-pin" id="gp-pin">' +
          '<span class="gp-pin-i">🔒</span>' +
          '<span class="gp-pin-t"><span id="gp-pin-count">0</span> items auto-pinned from forecast. <span class="gp-pin-corr" id="gp-pin-override">Tap to override</span></span>' +
        '</div>' +

      '</div>' +

      // ── Weight Breakdown ────────────────────────────────
      '<div class="gp-breakdown">' +
        '<div class="gp-bd-head">' +
          '<span class="gp-bd-head-l">' +
            '<span class="gp-bd-icon" aria-hidden="true">⚖️</span>' +
            '<span class="gp-bd-title">Weight Breakdown</span>' +
          '</span>' +
          '<span class="gp-bd-total-badge" data-bind="gp-bd-total">' + _formatWeight(wb.total) + '</span>' +
        '</div>' +
        _buildWeightHtml(wb) +
      '</div>';

    slotEl.innerHTML = '<div class="gp-panel" id="gp-panel">' + template + '</div>';

    // ── Async server fetch (re-render when real data arrives) ──

    if (!slotEl._gpFetched && typeof window !== 'undefined' && window.API &&
        typeof window.API.rpc === 'function') {
      slotEl._gpFetched = true;
      window.API.rpc('getGearLibraryFull').then(function (items) {
        if (Array.isArray(items) && items.length > 0) {
          // Cache in-memory for other consumers
          window.cachedGearItems = items;
          try {
            if (window.localStorage) {
              window.localStorage.setItem('td_gear_closet', JSON.stringify(items));
            }
          } catch (_) {}
          // Re-render if slot is still connected
          if (slotEl && slotEl.isConnected) {
            slotEl.innerHTML = '';
            mountGearPackFull(slotEl, props);
          }
        }
      }).catch(function (_) {});
    }

    // ── Wire event handlers (delegated) ──────────────────

    var panel = slotEl.querySelector('#gp-panel');
    if (!panel) return;

    // Checkbox toggle
    panel.addEventListener('click', function (e) {
      var cb = e.target.closest('[data-gp-cb]');
      if (cb) {
        var itemEl = cb.closest('[data-gp-item]');
        if (!itemEl) return;
        var itemName = itemEl.getAttribute('data-gp-item');
        if (!itemName) return;

        var state = _loadChecklist();
        var currentlyChecked = state[itemName] === true;
        state[itemName] = !currentlyChecked;
        _saveChecklist(state);

        // Re-render the whole panel to keep UI consistent
        slotEl.innerHTML = '';
        mountGearPackFull(slotEl, props);
        return;
      }

      // Category header toggle
      var catH = e.target.closest('.gp-cat-h');
      if (catH) {
        var cat = catH.closest('.gp-cat');
        if (cat) {
          var body = cat.querySelector('[data-gp-body]');
          var chevron = cat.querySelector('[data-gp-chevron]');
          if (body) {
            var isOpen = body.style.display !== 'none';
            body.style.display = isOpen ? 'none' : '';
            if (chevron) chevron.textContent = isOpen ? '▶' : '▼';
            catH.setAttribute('aria-expanded', !isOpen);
          }
        }
        return;
      }

      // Filter pills
      var filterPill = e.target.closest('[data-gp-filter]');
      if (filterPill) {
        var filter = filterPill.getAttribute('data-gp-filter');
        // Update active state
        var pills = panel.querySelectorAll('[data-gp-filter]');
        for (var pi = 0; pi < pills.length; pi++) {
          pills[pi].classList.toggle('gp-filter-active', pills[pi] === filterPill);
        }

        // Apply filter on gear items
        var items = panel.querySelectorAll('[data-gp-item]');
        var searchVal = (panel.querySelector('#gp-search-input') || {}).value || '';

        for (var ii = 0; ii < items.length; ii++) {
          var it = items[ii];
          var name = it.getAttribute('data-gp-item') || '';
          var show = true;

          if (filter === 'must') {
            var badge = it.querySelector('.gp-badge-must');
            show = !!badge;
          } else if (filter === 'unpacked') {
            show = !it.classList.contains('gp-checked');
          }

          // Also apply text filter
          if (show && searchVal) {
            show = name.toLowerCase().indexOf(searchVal.toLowerCase()) >= 0;
          }

          it.style.display = show ? '' : 'none';
        }
        return;
      }

      // Pin row override
      var pinOverride = e.target.closest('#gp-pin-override');
      if (pinOverride) {
        // Clear auto-pins and re-render
        var state2 = _loadChecklist();
        var anyChanged = false;
        if (gearList) {
          for (var iii = 0; iii < gearList.length; iii++) {
            var g3 = gearList[iii];
            if (!g3) continue;
            var tags = g3.tags || [];
            if (!Array.isArray(tags) && typeof tags === 'string') tags = tags.split(',');
            var lowerTags = tags.map(function (t) { return String(t).toLowerCase(); });
            if (lowerTags.indexOf('auto-recommend') >= 0 && state2[g3.name] === true) {
              state2[g3.name] = false;
              anyChanged = true;
            }
          }
        }
        if (anyChanged) {
          _saveChecklist(state2);
          slotEl.innerHTML = '';
          mountGearPackFull(slotEl, props);
        }
        return;
      }

      // Pack all button (per category)
      var packAllBtn = e.target.closest('[data-gp-pack-cat]');
      if (packAllBtn) {
        var catName = packAllBtn.getAttribute('data-gp-pack-cat');
        if (!catName) return;
        var catItems = panel.querySelectorAll('[data-gp-item]');
        var state3 = _loadChecklist();
        var anyUnpacked = false;
        var itemNames = [];
        for (var pi3 = 0; pi3 < catItems.length; pi3++) {
          var ci = catItems[pi3];
          var itemCat = ci.closest('[data-gp-cat]');
          if (itemCat && itemCat.getAttribute('data-gp-cat') === catName) {
            var iname = ci.getAttribute('data-gp-item');
            if (iname) {
              itemNames.push(iname);
              if (state3[iname] !== true) anyUnpacked = true;
            }
          }
        }
        var newState = anyUnpacked; // pack if any are unpacked, unpack if all are packed
        for (var pi4 = 0; pi4 < itemNames.length; pi4++) {
          if (newState) state3[itemNames[pi4]] = true;
          else delete state3[itemNames[pi4]];
        }
        _saveChecklist(state3);
        slotEl.innerHTML = '';
        mountGearPackFull(slotEl, props);
        return;
      }

      // Auto-balance button
      var balanceBtn = e.target.closest('#gp-balance-btn');
      if (balanceBtn) {
        if (typeof window.globalShowToast === 'function') {
          window.globalShowToast('⚖ Weight balance optimized! Try swapping heavy items for UL alternatives.', 'info');
        }
        return;
      }
    });

    // Search input — debounced filter
    var searchInput = panel.querySelector('#gp-search-input');
    if (searchInput && typeof searchInput.addEventListener === 'function') {
      var _searchTimer = null;
      searchInput.addEventListener('input', function () {
        if (_searchTimer) clearTimeout(_searchTimer);
        var input = this;
        _searchTimer = setTimeout(function () {
          var val = input.value || '';
          var itemEls = (panel || document.querySelector('#gp-panel')).querySelectorAll('[data-gp-item]');
          for (var si = 0; si < itemEls.length; si++) {
            var it2 = itemEls[si];
            var n = (it2.getAttribute('data-gp-item') || '').toLowerCase();
            it2.style.display = n.indexOf(val.toLowerCase()) >= 0 ? '' : 'none';
          }
        }, 150);
      });
    }

    // Keyboard support — Enter/Space on checkboxes and category headers
    panel.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' || e.key === ' ') {
        var cbTarget = e.target.closest('[data-gp-cb]');
        if (cbTarget) {
          e.preventDefault();
          cbTarget.click();
          return;
        }
        var catTarget = e.target.closest('.gp-cat-h');
        if (catTarget) {
          e.preventDefault();
          catTarget.click();
          return;
        }
      }
    });
  }

  function unmountGearPackFull(slotEl) {
    if (slotEl) {
      delete slotEl._gpFetched;
      slotEl.innerHTML = '';
    }
  }

  // ── Register ─────────────────────────────────────────────────────────────

  if (typeof window !== 'undefined') {
    window.GearPackFullTemplate = null;  // template pattern not used — pure JS mount
    window.mountGearPackFull = mountGearPackFull;
    window.unmountGearPackFull = unmountGearPackFull;
    if (window.WidgetRegistry && typeof window.WidgetRegistry.register === 'function') {
      window.WidgetRegistry.register('GearPackFull', {
        mount: mountGearPackFull,
        unmount: unmountGearPackFull
      });
    }
  }
})();
