/**
 * GearCategoryWidget.mjs — V3 Per-Category Summary side card.
 * =============================================================
 *
 * Mounts into the right side panel on the Active Trip view.
 * Shows progress bars per gear category with packed counts.
 *
 * Mount: window.mountGearCategoryWidget(slotEl, props)
 * Window-attached; registered as 'GearCategory' in WidgetRegistry.
 */

  'use strict';

  function _getItems() {
    try {
      if (window.lastApiResult && Array.isArray(window.lastApiResult.totalList)) {
        return window.lastApiResult.totalList.slice();
      }
    } catch (_) {}
    return [];
  }

  function _getPacked() {
    try {
      var raw = window.localStorage && window.localStorage.getItem('td_gear_checklist');
      if (raw !== null && raw !== undefined) {
        var packedLive = JSON.parse(raw);
        // Heal legacy ARRAY-shaped checklists (old toggle stringified a raw
        // array; JSON.stringify drops string-keyed props). Normalize to
        // {name:true} so renders + toggles behave; next toggle writes an object.
        if (Array.isArray(packedLive)) {
          var packedLiveMap = {};
          for (var pli = 0; pli < packedLive.length; pli++) {
            if (packedLive[pli]) packedLiveMap[packedLive[pli]] = true;
          }
          return packedLiveMap;
        }
        if (packedLive && typeof packedLive === 'object') return packedLive;
      }
    } catch (_) {}
    try {
      if (window.lastApiResult && typeof window.lastApiResult.getPackedItems === 'function') {
        var packedFnResult = window.lastApiResult.getPackedItems();
        if (packedFnResult && typeof packedFnResult === 'object') return packedFnResult;
      }
    } catch (_) {}
    try {
      if (window.lastApiResult && window.lastApiResult.packedItems) {
        var packedList = window.lastApiResult.packedItems;
        if (Array.isArray(packedList)) {
          var packedLookup = {};
          for (var pki = 0; pki < packedList.length; pki++) {
            if (packedList[pki]) packedLookup[packedList[pki]] = true;
          }
          return packedLookup;
        }
        if (packedList && typeof packedList === 'object') return packedList;
      }
    } catch (_) {}
    return {};
  }

  var CAT_ICONS = {
    Clothing: '🧥', Companion: '🐕', Sleep: '🛌',
    Nutrition: '🍳', Essentials: '🧭', Other: '📦'
  };

  var CAT_COLORS = {
    Clothing: '#38bdf8', Companion: '#f97316', Sleep: '#a78bfa',
    Nutrition: '#10b981', Essentials: '#f59e0b', Other: '#94a3b8'
  };

  var CAT_ORDER = ['Clothing', 'Companion', 'Sleep', 'Nutrition', 'Essentials', 'Other'];

  function _fmtWt(g) {
    if (g == null || isNaN(g)) return '--';
    if (g >= 1000) return (g / 1000).toFixed(2) + ' kg';
    return Math.round(g) + ' g';
  }

  function mountGearCategoryWidget(slotEl, props) {
    props = props || {};
    if (!slotEl) return;

    var items = _getItems();
    var packed = _getPacked();

    // Categorize and compute weights
    var cats = {};
    var totalCarry = 0;
    for (var i = 0; i < items.length; i++) {
      var item = items[i];
      if (!item) continue;
      var name = item.name || item.item || '';
      if (!name) continue;
      var cat = item.category || 'Other';
      var wt = item.weight != null ? Number(item.weight) : 0;
      var wtType = (item.weightType || item.markedAsWeightType || '').toString().toLowerCase();
      // Canonical weight-type semantics: numeric markedAsWeightType 1 = worn,
      // 2 = consumable (server normalizeSheetWeightType); isWorn/isConsumable
      // booleans are the MissionPlanner plan shape. Map all so closet-worn
      // and plan-worn items read as worn here instead of carry.
      if (wtType === '1') wtType = 'worn';
      else if (wtType === '2') wtType = 'consumable';
      else if (!wtType && item.isWorn === true) wtType = 'worn';
      else if (!wtType && item.isConsumable === true) wtType = 'consumable';

      if (!cats[cat]) cats[cat] = { total: 0, packed: 0, weight: 0 };
      cats[cat].total++;
      cats[cat].weight += wt;
      if (wtType !== 'worn') totalCarry += wt;
      if (packed[name] === true) cats[cat].packed++;
    }

    var html = '<div class="gc-card">' +
      '<div class="gc-head"><span class="gc-title"><span class="gc-emoji">&#128202;</span>Category Distribution</span></div>' +
      '<div class="gc-list">';

    var catNames = Object.keys(cats).sort(function (a, b) {
      return (CAT_ORDER.indexOf(a) + 1 || 99) - (CAT_ORDER.indexOf(b) + 1 || 99);
    });

    for (var ci = 0; ci < catNames.length; ci++) {
      var cn = catNames[ci];
      var c = cats[cn];
      var pct = c.total > 0 ? Math.round((c.packed / c.total) * 100) : 0;
      var sharePct = totalCarry > 0 ? Math.round((c.weight / totalCarry) * 100) : 0;
      var icon = CAT_ICONS[cn] || '📦';
      var color = CAT_COLORS[cn] || '#94a3b8';
      var done = c.packed === c.total && c.total > 0;

      html += '<div class="gc-row">' +
        '<div class="gc-row-meta">' +
          '<span class="gc-name"><span class="gc-icon">' + icon + '</span>' + _esc(cn) + '</span>' +
          '<span class="gc-weight-share">' + _fmtWt(c.weight) + (sharePct > 0 ? ' · ' + sharePct + '%' : '') + '</span>' +
        '</div>' +
        '<div class="gc-bar-wrap">' +
          '<div class="gc-bar"><div class="gc-fill" style="width:' + pct + '%;background:' + color + ';"></div></div>' +
          '<span class="gc-count">' + c.packed + '/' + c.total + (done ? ' ✓' : '') + '</span>' +
        '</div>' +
      '</div>';
    }

    if (catNames.length === 0) {
      html += '<div style="text-align:center;font-size:10px;color:var(--text-tertiary);padding:8px;">No gear data</div>';
    }

    html += '</div></div>';

    slotEl.innerHTML = html;
  }

  function _esc(s) {
    return String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  function unmountGearCategoryWidget(slotEl) {
    if (slotEl) slotEl.innerHTML = '';
  }

  if (typeof document !== 'undefined' && !document.getElementById('gc-styles')) {
    var style = document.createElement('style');
    style.id = 'gc-styles';
    style.textContent =
      '.gc-card { } ' +
      '.gc-head { display:flex; align-items:center; margin-bottom:10px; } ' +
      '.gc-title { display:flex; align-items:center; gap:7px; font-family:Outfit,sans-serif; font-weight:800; font-size:10px; letter-spacing:1.2px; text-transform:uppercase; } ' +
      '.gc-emoji { font-size:14px; } ' +
      '.gc-list { display:flex; flex-direction:column; gap:9px; } ' +
      '.gc-row { display:flex; flex-direction:column; gap:4px; } ' +
      '.gc-row-meta { display:flex; align-items:center; justify-content:space-between; font-size:10px; } ' +
      '.gc-name { display:flex; align-items:center; gap:6px; font-weight:600; color:var(--text-primary,#f8fafc); } ' +
      '.gc-icon { font-size:12px; } ' +
      '.gc-weight-share { font-family:ui-monospace,monospace; font-size:9.5px; font-weight:600; color:var(--text-tertiary,#64748b); } ' +
      '.gc-bar-wrap { display:flex; align-items:center; gap:8px; } ' +
      '.gc-bar { flex:1; height:5px; background:rgba(255,255,255,0.03); border-radius:99px; position:relative; overflow:hidden; } ' +
      '.gc-fill { position:absolute; left:0; top:0; height:100%; border-radius:99px; transition:width 0.4s ease; } ' +
      '.gc-count { font-size:9px; font-weight:700; color:var(--text-tertiary,#64748b); width:34px; text-align:right; flex-shrink:0; } ';

    document.head.appendChild(style);
  }

  if (typeof window !== 'undefined') {
    window.mountGearCategoryWidget = mountGearCategoryWidget;
    window.unmountGearCategoryWidget = unmountGearCategoryWidget;
    if (window.WidgetRegistry && typeof window.WidgetRegistry.register === 'function') {
      window.WidgetRegistry.register('GearCategory', {
        mount: mountGearCategoryWidget,
        unmount: unmountGearCategoryWidget
      });
    }
  }
// PR-R4.5 Slice 1: real ESM module. `window.*` assignments below are a
// compatibility bridge for legacy consumers; the canonical API is the export list.
export { mountGearCategoryWidget, unmountGearCategoryWidget };
