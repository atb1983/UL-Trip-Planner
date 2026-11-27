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

  // Category and item names are user/import data. This compact list renders
  // them through innerHTML, so escape at the boundary rather than trusting the
  // closet to hold only safe text.
  function _esc(str) {
    if (typeof str !== 'string') return String(str == null ? '' : str);
    return str.replace(/&/g, '&amp;').replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }

  // ONE category rule for this surface, mirroring the Gear Closet panel (the
  // canonical closet UI): the stored label is canonicalised first, so a legacy
  // 'Cook'/'Nutrition' row shares the bucket the panel shows it in, and the
  // bucket keys are then ordered by the shared taxonomy order rather than
  // alphabetically. A bare `Object.keys(cats).sort()` listed this closet
  // 'Cook & Hydration > Essentials > Other > Shelter > Sleep' while the panel
  // and the pack listed 'Sleep > Shelter > Cook & Hydration > Essentials >
  // Other' — the same closet in two sequences, and a legacy label as a bucket
  // of its own.
  function _closetCatKey(raw) {
    var v = String(raw || '').trim() || 'Uncategorized';
    try {
      var tx = (typeof window !== 'undefined' && window.GearTaxonomy) || null;
      if (tx && typeof tx.normalizeCategory === 'function') return tx.normalizeCategory(v) || v;
    } catch (_) { /* no taxonomy — the raw label is the best answer */ }
    return v;
  }
  // Backpack leads (the pack is the primary carry), then the canonical
  // GearTaxonomy ORDER, then anything the taxonomy does not rank — by count,
  // then by name so the tail is still deterministic.
  function _closetCatSort(a, b, counts) {
    var pa = a === 'Backpack' ? 0 : 1;
    var pb = b === 'Backpack' ? 0 : 1;
    if (pa !== pb) return pa - pb;
    var ord = [];
    try {
      var tx = (typeof window !== 'undefined' && window.GearTaxonomy) || null;
      ord = (tx && tx.ORDER) || [];
    } catch (_) { ord = []; }
    var ia = ord.indexOf(a);
    var ib = ord.indexOf(b);
    if (ia !== -1 && ib !== -1) return ia - ib;
    if (ia !== -1) return -1;
    if (ib !== -1) return 1;
    return (counts[b] - counts[a]) || (a < b ? -1 : (a > b ? 1 : 0));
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
    var _gcT = function (k, fb) { try { var v = window.globalT && window.globalT(k, fb); return (v && v !== k) ? v : fb; } catch (_) { return fb; } };
    if (!gearList || !gearList.length) {
      setBind(slotEl, 'at-insp-gear-closet-cats', '0');
      setBind(slotEl, 'at-insp-gear-closet-items', '0');
      setBind(slotEl, 'at-insp-gear-closet-weight', '0 g');
      if (browseEl) browseEl.innerHTML = '<div class="at-insp-gear-closet-empty">' + _esc(_gcT('widget.gearCloset.empty', 'Your gear closet is empty. Add items to start tracking your pack weight.')) + '</div>';
      return;
    }
    var cats = {};
    var totalWt = 0;
    for (var i = 0; i < gearList.length; i++) {
      var g = gearList[i];
      var catName = _closetCatKey(g && g.category);
      if (!cats[catName]) cats[catName] = [];
      cats[catName].push(g);
      if (g && g.weight != null) totalWt += Number(g.weight);
    }
    setBind(slotEl, 'at-insp-gear-closet-cats', String(Object.keys(cats).length));
    setBind(slotEl, 'at-insp-gear-closet-items', String(gearList.length));
    setBind(slotEl, 'at-insp-gear-closet-weight', totalWt > 0 ? totalWt + 'g' : '0g');
    if (browseEl) {
      var bh = '';
      var catCounts = {};
      var rawKeys = Object.keys(cats);
      for (var ck = 0; ck < rawKeys.length; ck++) catCounts[rawKeys[ck]] = cats[rawKeys[ck]].length;
      var catKeys = rawKeys.sort(function (a, b) { return _closetCatSort(a, b, catCounts); });
      for (var ci = 0; ci < catKeys.length; ci++) {
        var cn = catKeys[ci];
        var items = cats[cn];
        var catWt = 0;
        for (var ii = 0; ii < items.length; ii++) { if (items[ii].weight != null) catWt += Number(items[ii].weight); }
        bh += '<details class="at-insp-gear-closet-category" open>' +
          '<summary><span class="gcc-name">' + _esc(cn) + '</span><span class="gcc-count">' + _esc(_gcT('widget.gearCloset.itemsCount', '{count} items').replace('{count}', String(items.length))) + '</span><span class="gcc-wt">' + catWt + ' g</span></summary>';
        for (var ji = 0; ji < items.length; ji++) {
          var gi = items[ji];
          bh += '<div class="at-insp-gear-closet-item"><span class="gci-name">' + _esc(gi.name || _gcT('widget.gearCloset.itemFallback', 'Item')) + '</span><span class="gci-wt">' + _esc(gi.weight != null ? gi.weight + 'g' : '--') + '</span></div>';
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
