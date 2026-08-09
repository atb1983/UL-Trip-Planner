/**
 * GearClosetFullWidget.mjs — Extended Gear Closet inspector panel.
 * Shows expanded gear catalog with categories, search, and detailed stats.
 */

  'use strict';
  var TEMPLATE =
    '<div class="at-insp-panel" data-panel-name="gear-closet" id="at-insp-gear-closet" role="region" aria-labelledby="at-insp-gear-closet-title">' +
      '<div class="at-insp-panel-head">' +
        '<span class="at-insp-panel-icon" aria-hidden="true">\uD83D\uDCE6</span>' +
        '<span class="at-insp-panel-title" id="at-insp-gear-closet-title">Gear Closet</span>' +
        '<span class="at-insp-panel-badge" data-bind="at-insp-gear-closet-badge">All items</span>' +
      '</div>' +
      '<div class="at-insp-gear-closet-summary">' +
        '<div class="at-insp-gear-closet-stat"><span class="k">Categories</span><span class="v" data-bind="at-insp-gear-closet-cats">--</span></div>' +
        '<div class="at-insp-gear-closet-stat"><span class="k">Total Items</span><span class="v" data-bind="at-insp-gear-closet-items">--</span></div>' +
        '<div class="at-insp-gear-closet-stat"><span class="k">Total Weight</span><span class="v" data-bind="at-insp-gear-closet-weight">--</span></div>' +
      '</div>' +
      '<div class="at-insp-gear-closet-browse" id="at-insp-gear-closet-browse"></div>' +
    '</div>';

  function setBind(slotEl, key, value) {
    if (!slotEl || !key || value == null) return;
    try { var el = slotEl.querySelector('[data-bind="' + key + '"]'); if (el) el.textContent = String(value); } catch (_) {}
  }

  /** Re-render the whole gear-catalog grid from the store without a full
   *  mount. Shared by mount() and the Phase 3 keyed-store subscription
   *  callback (reactive badge system). Only the summary binds + browse
   *  container are touched, so inspector chrome survives. */
  function _renderCloset(slotEl) {
    if (!slotEl) return;
    var gearList = null;
    try {
      if (typeof window !== 'undefined' && window.appDataStore && window.appDataStore.getGearList) {
        gearList = window.appDataStore.getGearList();
      }
    } catch (_) {}
    var browseEl = slotEl.querySelector('#at-insp-gear-closet-browse');
    if (!gearList || !gearList.length) {
      setBind(slotEl, 'at-insp-gear-closet-cats', '0');
      setBind(slotEl, 'at-insp-gear-closet-items', '0');
      setBind(slotEl, 'at-insp-gear-closet-weight', '0 g');
      if (browseEl) browseEl.innerHTML = '<div class="at-insp-gear-closet-empty">Your gear closet is empty. Add items to start tracking your pack weight.</div>';
      return;
    }
    var cats = {};
    var totalWt = 0;
    for (var i = 0; i < gearList.length; i++) {
      var g = gearList[i];
      var catName = (g && g.category) || 'Uncategorized';
      if (!cats[catName]) cats[catName] = [];
      cats[catName].push(g);
      if (g && g.weight != null) totalWt += Number(g.weight);
    }
    setBind(slotEl, 'at-insp-gear-closet-cats', String(Object.keys(cats).length));
    setBind(slotEl, 'at-insp-gear-closet-items', String(gearList.length));
    setBind(slotEl, 'at-insp-gear-closet-weight', totalWt > 0 ? totalWt + ' g' : '0 g');
    if (browseEl) {
      var bh = '';
      var catKeys = Object.keys(cats).sort();
      for (var ci = 0; ci < catKeys.length; ci++) {
        var cn = catKeys[ci];
        var items = cats[cn];
        var catWt = 0;
        for (var ii = 0; ii < items.length; ii++) { if (items[ii].weight != null) catWt += Number(items[ii].weight); }
        bh += '<details class="at-insp-gear-closet-category" open>' +
          '<summary><span class="gcc-name">' + cn + '</span><span class="gcc-count">' + items.length + ' items</span><span class="gcc-wt">' + catWt + ' g</span></summary>';
        for (var ji = 0; ji < items.length; ji++) {
          var gi = items[ji];
          bh += '<div class="at-insp-gear-closet-item"><span class="gci-name">' + (gi.name || 'Item') + '</span><span class="gci-wt">' + (gi.weight != null ? gi.weight + ' g' : '--') + '</span></div>';
        }
        bh += '</details>';
      }
      browseEl.innerHTML = bh;
    }
  }

  function mountGearClosetFull(slotEl, props) {
    if (!slotEl) return;
    props = props || {};
    slotEl.innerHTML = TEMPLATE;
    _renderCloset(slotEl);

    // ── Phase 3 (reactive badge system): reactive gear catalog ───────────
    // When gear data changes (closet add/import/delete, optimizer), the
    // store announces 'gear' and we re-render the full catalog in place.
    // Subscribed once per slot; unmount detaches.
    if (typeof window !== 'undefined' && window.appDataStore &&
        typeof window.appDataStore.subscribe === 'function' && !slotEl._storeUnsub) {
      try {
        slotEl._storeUnsub = window.appDataStore.subscribe('gear', function () {
          _renderCloset(slotEl);
        });
      } catch (_) { /* best-effort */ }
    }
  }

  function unmountGearClosetFull(slotEl) {
    if (slotEl) {
      if (slotEl._storeUnsub && typeof slotEl._storeUnsub === 'function') {
        try { slotEl._storeUnsub(); } catch (_) { /* best-effort */ }
        slotEl._storeUnsub = null;
      }
      slotEl.innerHTML = '';
    }
  }

  if (typeof window !== 'undefined') {
    window.GearClosetFullTemplate = TEMPLATE;
    window.mountGearClosetFull = mountGearClosetFull;
    window.unmountGearClosetFull = unmountGearClosetFull;
    if (window.WidgetRegistry && typeof window.WidgetRegistry.register === 'function') {
      window.WidgetRegistry.register('GearClosetFull', { mount: mountGearClosetFull, unmount: unmountGearClosetFull });
    }
  }
// PR-R4.5 Slice 1: real ESM module. `window.*` assignments below are a
// compatibility bridge for legacy consumers; the canonical API is the export list.
export { TEMPLATE, mountGearClosetFull, unmountGearClosetFull };
