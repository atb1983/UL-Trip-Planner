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

  function _fmtKg(g) {
    if (g == null || isNaN(g)) return '--';
    return (g / 1000).toFixed(1) + ' kg';
  }

  function mountGearCategoryWidget(slotEl, props) {
    props = props || {};
    if (!slotEl) return;

    var items = _getItems();
    var packed = _getPacked();

    // Categorize and compute weights. The distribution is by TOTAL weight
    // (carry + worn + consumables) so the shares always sum to 100% — the
    // bar IS the percentage shown next to it (reskin: the old card showed
    // packed-progress bars next to weight-share labels — two mismatched
    // semantics that read as broken). Packed progress moved to a chip.
    var cats = {};
    var totalWeight = 0;
    for (var i = 0; i < items.length; i++) {
      var item = items[i];
      if (!item) continue;
      var name = item.name || item.item || '';
      if (!name) continue;
      var cat = item.category || 'Other';
      var wt = item.weight != null ? Number(item.weight) : 0;
      if (!cats[cat]) cats[cat] = { total: 0, packed: 0, weight: 0 };
      cats[cat].total++;
      cats[cat].weight += wt;
      totalWeight += wt;
      if (packed[name] === true) cats[cat].packed++;
    }

    var html = '<div class="gc-card">' +
      '<div class="gc-head">' +
        '<span class="gc-title"><span class="gc-emoji">&#128202;</span>Category Distribution</span>' +
        '<span class="gc-total">' + _fmtKg(totalWeight) + '</span>' +
      '</div>' +
      '<div class="gc-list">';

    var catNames = Object.keys(cats).sort(function (a, b) {
      return (CAT_ORDER.indexOf(a) + 1 || 99) - (CAT_ORDER.indexOf(b) + 1 || 99);
    });

    for (var ci = 0; ci < catNames.length; ci++) {
      var cn = catNames[ci];
      var c = cats[cn];
      var sharePct = totalWeight > 0 ? Math.round((c.weight / totalWeight) * 100) : 0;
      var icon = CAT_ICONS[cn] || '📦';
      var color = CAT_COLORS[cn] || '#94a3b8';
      var done = c.packed === c.total && c.total > 0;

      html += '<div class="gc-row">' +
        '<div class="gc-row-meta">' +
          '<span class="gc-name"><span class="gc-icon">' + icon + '</span>' + _esc(cn) + '</span>' +
          '<span class="gc-count-chip' + (done ? ' done' : '') + '">' + c.packed + '/' + c.total + (done ? ' &#10003;' : '') + '</span>' +
        '</div>' +
        '<div class="gc-bar-wrap">' +
          '<div class="gc-bar"><div class="gc-fill" style="width:' + sharePct + '%;background:linear-gradient(90deg,' + color + ',' + color + 'cc);box-shadow:0 0 8px ' + color + '44;"></div></div>' +
          '<span class="gc-weight-share">' + _fmtWt(c.weight) + (sharePct > 0 ? ' &middot; ' + sharePct + '%' : '') + '</span>' +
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
      '.gc-head { display:flex; align-items:center; justify-content:space-between; margin-bottom:10px; } ' +
      '.gc-title { display:flex; align-items:center; gap:7px; font-family:Outfit,sans-serif; font-weight:800; font-size:10px; letter-spacing:1.2px; text-transform:uppercase; } ' +
      '.gc-emoji { font-size:14px; } ' +
      '.gc-total { font-family:Outfit,sans-serif; font-weight:850; font-size:13px; color:var(--accent,#06b6d4); } ' +
      '.gc-list { display:flex; flex-direction:column; gap:9px; } ' +
      '.gc-row { display:flex; flex-direction:column; gap:4px; } ' +
      '.gc-row-meta { display:flex; align-items:center; justify-content:space-between; font-size:10px; } ' +
      '.gc-name { display:flex; align-items:center; gap:6px; font-weight:600; color:var(--text-primary,#f8fafc); } ' +
      '.gc-icon { font-size:12px; } ' +
      '.gc-count-chip { font-size:8.5px; font-weight:800; letter-spacing:0.3px; color:var(--text-tertiary,#64748b); background:rgba(255,255,255,0.05); border:1px solid rgba(255,255,255,0.06); padding:1px 7px; border-radius:99px; } ' +
      '.gc-count-chip.done { color:var(--success,#10b981); background:rgba(16,185,129,0.10); border-color:rgba(16,185,129,0.22); } ' +
      '.gc-bar-wrap { display:flex; align-items:center; gap:10px; } ' +
      '.gc-bar { flex:1; height:6px; background:rgba(255,255,255,0.04); border-radius:99px; position:relative; overflow:hidden; } ' +
      '.gc-fill { position:absolute; left:0; top:0; height:100%; border-radius:99px; transition:width 0.4s ease; } ' +
      '.gc-weight-share { font-family:ui-monospace,monospace; font-size:9.5px; font-weight:700; color:var(--text-secondary,#94a3b8); flex-shrink:0; min-width:70px; text-align:right; } ';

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
