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
      if (window.lastApiResult && Array.isArray(window.lastApiResult.totalList) && window.lastApiResult.totalList.length > 0) {
        return window.lastApiResult.totalList.slice();
      }
    } catch (_) {}
    try {
      if (window.GearRepository && typeof window.GearRepository.getAll === 'function') {
        var all = window.GearRepository.getAll();
        if (Array.isArray(all) && all.length > 0) return all.slice();
      }
    } catch (_) {}
    try {
      var raw = window.localStorage && (window.localStorage.getItem('td_gear_closet') || window.localStorage.getItem('td_all_gear'));
      if (raw) {
        var closet = JSON.parse(raw);
        if (Array.isArray(closet) && closet.length > 0) return closet;
      }
    } catch (_) {}
    return [];
  }

  // Canonical taxonomy lives in src/services/GearTaxonomy.mjs, reached via
  // the `window.GearTaxonomy` bridge (this window-attached widget cannot
  // `import`). `_tax()` returns the bridge or null; a null bridge degrades to
  // a raw-label pass-through so the widget never throws (tests that don't
  // inject the taxonomy, or a failed load). The enum is NOT duplicated here.
  function _tax() {
    try { return (typeof window !== 'undefined' && window.GearTaxonomy) ? window.GearTaxonomy : null; } catch (_) { return null; }
  }
  function _normalizeCat(c) {
    var tx = _tax();
    if (tx) return tx.normalizeCategory(c);
    var raw = String(c || '').trim();
    return raw || 'Other';
  }
  function _catOfItem(item) {
    var tx = _tax();
    if (tx) return tx.resolveCategory(item);
    return String((item && item.category) || '').trim() || 'Other';
  }

  // Unit sits directly against the amount (user request): '61g', '1.5kg'.
  function _fmtWt(g) {
    if (g == null || isNaN(g)) return '--';
    if (g >= 1000) return (g / 1000).toFixed(2) + 'kg';
    return Math.round(g) + 'g';
  }

  function _fmtKg(g) {
    if (g == null || isNaN(g)) return '--';
    return (g / 1000).toFixed(1) + 'kg';
  }

  // Packed-state lookup — mirrors GearWeightWidget's implementation. The
  // canonical source is the td_gear_checklist object ({name:true}); legacy
  // ARRAY-shaped checklists are healed to an object so renders + toggles
  // behave. This was missing from the widget, which made mount throw a
  // ReferenceError and left the side card blank (swallowed by
  // atMountGearSideWidgets' try/catch).
  function _getPacked() {
    try {
      var raw = window.localStorage && window.localStorage.getItem('td_gear_checklist');
      if (raw !== null && raw !== undefined) {
        var packedLive = JSON.parse(raw);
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
      var cat = _catOfItem(item);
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
      var tx = _tax();
      var ord = (tx && tx.ORDER) ? tx.ORDER : [];
      var ia = ord.indexOf(a);
      var ib = ord.indexOf(b);
      return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
    });

    for (var ci = 0; ci < catNames.length; ci++) {
      var cn = catNames[ci];
      var c = cats[cn];
      var sharePct = totalWeight > 0 ? Math.round((c.weight / totalWeight) * 100) : 0;
      var tx = _tax();
      var icon = tx ? tx.icon(cn) : '📦';
      var color = tx ? tx.color(cn) : '#94a3b8';
      var done = c.packed === c.total && c.total > 0;

      html += '<div class="gc-row" data-gc-cat="' + _esc(cn) + '">' +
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

    // Click row to scroll to category group in canvas
    var rows = slotEl.querySelectorAll('.gc-row');
    for (var ri = 0; ri < rows.length; ri++) {
      rows[ri].addEventListener('click', function () {
        var catName = this.getAttribute('data-gc-cat');
        if (!catName) return;
        var targetGrp = document.querySelector('.gp-group[data-gp-cat="' + catName + '"]') ||
                        document.querySelector('.gp-group[data-gp-cat^="' + catName.split(' ')[0] + '"]');
        if (targetGrp) {
          targetGrp.scrollIntoView({ behavior: 'smooth', block: 'center' });
          targetGrp.classList.add('gp-group-highlight');
          setTimeout(function () { targetGrp.classList.remove('gp-group-highlight'); }, 1200);
        }
      });
    }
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
      '.gc-card { background:linear-gradient(170deg,rgba(20,26,46,0.92) 0%,rgba(13,17,32,0.96) 100%); border:1px solid rgba(255,255,255,0.10); border-radius:var(--radius-lg,16px); padding:16px 18px; box-shadow:0 16px 36px rgba(0,0,0,0.45); border-top:3px solid var(--warning,#f59e0b); position:relative; overflow:hidden; } ' +
      '.gc-head { display:flex; align-items:center; justify-content:space-between; margin-bottom:12px; } ' +
      '.gc-title { display:flex; align-items:center; gap:8px; font-family:Outfit,sans-serif; font-weight:850; font-size:11px; letter-spacing:1.2px; text-transform:uppercase; color:var(--text-primary,#f8fafc); } ' +
      '.gc-emoji { font-size:14px; } ' +
      '.gc-total { font-family:Outfit,sans-serif; font-weight:900; font-size:15px; color:#fbbf24; text-shadow:0 0 14px rgba(245,158,11,0.35); } ' +
      '.gc-list { display:flex; flex-direction:column; gap:10px; } ' +
      '.gc-row { display:flex; flex-direction:column; gap:5px; padding:6px 8px; border-radius:8px; transition:all 0.15s ease; cursor:pointer; } ' +
      '.gc-row:hover { background:rgba(255,255,255,0.04); transform:translateX(2px); } ' +
      '.gc-row-meta { display:flex; align-items:center; justify-content:space-between; font-size:11px; } ' +
      '.gc-name { display:flex; align-items:center; gap:7px; font-weight:700; color:var(--text-primary,#f8fafc); } ' +
      '.gc-icon { font-size:13px; } ' +
      '.gc-count-chip { font-size:8.5px; font-weight:800; letter-spacing:0.4px; color:var(--text-secondary,#94a3b8); background:rgba(255,255,255,0.06); border:1px solid rgba(255,255,255,0.08); padding:2px 8px; border-radius:99px; font-family:ui-monospace,monospace; transition:all 0.15s; } ' +
      '.gc-count-chip.done { color:#34d399; background:rgba(16,185,129,0.14); border-color:rgba(16,185,129,0.35); box-shadow:0 0 8px rgba(16,185,129,0.2); } ' +
      '.gc-bar-wrap { display:flex; align-items:center; gap:10px; } ' +
      '.gc-bar { flex:1; height:7px; background:rgba(255,255,255,0.05); border-radius:99px; position:relative; overflow:hidden; box-shadow:inset 0 1px 2px rgba(0,0,0,0.5); } ' +
      '.gc-fill { position:absolute; left:0; top:0; height:100%; border-radius:99px; transition:width 0.35s ease; } ' +
      '.gc-weight-share { font-family:ui-monospace,monospace; font-size:10px; font-weight:700; color:var(--text-secondary,#94a3b8); flex-shrink:0; min-width:78px; text-align:right; } ' +
      '.gc-row.gc-row-highlight { background:rgba(6,182,212,0.22) !important; border:1px solid rgba(6,182,212,0.6) !important; box-shadow:0 0 16px rgba(6,182,212,0.45) !important; transform:translateX(4px); animation:catPulse 1.6s ease-in-out infinite; } ' +
      '.gp-group.gp-group-highlight { outline:2px solid var(--accent,#06b6d4); box-shadow:0 0 20px rgba(6,182,212,0.25); border-radius:var(--radius-sm,8px); background:rgba(6,182,212,0.04); animation:groupGlow 1.2s ease-in-out infinite; } ' +
      '@keyframes catPulse { 0%,100% { box-shadow:0 0 12px rgba(6,182,212,0.15); } 50% { box-shadow:0 0 24px rgba(6,182,212,0.35); } } ' +
      '@keyframes groupGlow { 0%,100% { box-shadow:0 0 16px rgba(6,182,212,0.2), inset 0 0 0 1px rgba(6,182,212,0.25); } 50% { box-shadow:0 0 32px rgba(6,182,212,0.45), inset 0 0 0 1px rgba(6,182,212,0.45); } } ';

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
