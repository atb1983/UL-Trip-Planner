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
      if (window.lastApiResult && typeof window.lastApiResult.getPackedItems === 'function') {
        return window.lastApiResult.getPackedItems();
      }
    } catch (_) {}
    try {
      if (window.lastApiResult && window.lastApiResult.packedItems) {
        return window.lastApiResult.packedItems;
      }
    } catch (_) {}
    try {
      var raw = window.localStorage && window.localStorage.getItem('td_gear_checklist');
      if (raw) return JSON.parse(raw);
    } catch (_) {}
    return {};
  }

  var CAT_ICONS = {
    Clothing: '🧥', 'Sleep System': '🛌', Shelter: '⛺',
    Cook: '🍳', Hydration: '💧', Nutrition: '🍫', Essentials: '📦',
  };

  var CAT_COLORS = {
    Clothing: '#e67e22', 'Sleep System': '#8b5cf6', Shelter: '#10b981',
    Cook: '#f59e0b', Hydration: '#06b6d4', Nutrition: '#34d399', Essentials: '#94a3b8',
  };

  var CAT_ORDER = ['Clothing', 'Sleep System', 'Shelter', 'Cook', 'Hydration', 'Nutrition', 'Essentials'];

  function mountGearCategoryWidget(slotEl, props) {
    props = props || {};
    if (!slotEl) return;

    var items = _getItems();
    var packed = _getPacked();

    // Categorize
    var cats = {};
    for (var i = 0; i < items.length; i++) {
      var item = items[i];
      if (!item) continue;
      var name = item.name || item.item || '';
      if (!name) continue;
      var cat = item.category || 'Other';
      if (!cats[cat]) cats[cat] = { total: 0, packed: 0 };
      cats[cat].total++;
      if (packed[name] === true) cats[cat].packed++;
    }

    var html = '<div class="gc-card">' +
      '<div class="gc-head"><span class="gc-title"><span class="gc-emoji">&#128202;</span>Per Category</span></div>' +
      '<div class="gc-list">';

    var catNames = Object.keys(cats).sort(function (a, b) {
      return (CAT_ORDER.indexOf(a) + 1 || 99) - (CAT_ORDER.indexOf(b) + 1 || 99);
    });

    for (var ci = 0; ci < catNames.length; ci++) {
      var cn = catNames[ci];
      var c = cats[cn];
      var pct = c.total > 0 ? Math.round((c.packed / c.total) * 100) : 0;
      var icon = CAT_ICONS[cn] || '📦';
      var color = CAT_COLORS[cn] || '#94a3b8';
      var done = c.packed === c.total && c.total > 0;

      html += '<div class="gc-row">' +
        '<span class="gc-icon">' + icon + '</span>' +
        '<div class="gc-bar"><div class="gc-fill" style="width:' + pct + '%;background:' + color + ';"></div></div>' +
        '<span class="gc-count">' + c.packed + '/' + c.total + (done ? ' ✓' : '') + '</span>' +
      '</div>';
    }

    if (catNames.length === 0) {
      html += '<div style="text-align:center;font-size:10px;color:var(--text-tertiary);padding:8px;">No gear data</div>';
    }

    html += '</div></div>';

    slotEl.innerHTML = html;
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
      '.gc-list { display:flex; flex-direction:column; gap:8px; } ' +
      '.gc-row { display:flex; align-items:center; gap:8px; } ' +
      '.gc-icon { font-size:11px; width:18px; text-align:center; } ' +
      '.gc-bar { flex:1; height:5px; background:rgba(255,255,255,0.03); border-radius:99px; position:relative; overflow:hidden; } ' +
      '.gc-fill { position:absolute; left:0; top:0; height:100%; border-radius:99px; transition:width 0.5s ease; } ' +
      '.gc-count { font-size:9px; font-weight:700; color:var(--text-tertiary); width:36px; text-align:right; } ';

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
