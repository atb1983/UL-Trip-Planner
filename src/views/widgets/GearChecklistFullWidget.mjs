/**
 * GearChecklistFullWidget.mjs — Extended Gear Checklist inspector panel.
 * Shows full gear inventory with categories, weights, and packed status.
 */
(function () {
  'use strict';
  var TEMPLATE =
    '<div class="at-insp-panel" data-panel-name="gear-checklist" id="at-insp-gear-checklist" role="region" aria-labelledby="at-insp-gear-checklist-title">' +
      '<div class="at-insp-panel-head">' +
        '<span class="at-insp-panel-icon" aria-hidden="true">\uD83C\uDF92</span>' +
        '<span class="at-insp-panel-title" id="at-insp-gear-checklist-title">Gear Inventory</span>' +
        '<span class="at-insp-panel-badge" data-bind="at-insp-gear-checklist-badge">--/--</span>' +
      '</div>' +
      '<div class="at-insp-gear-checklist-summary">' +
        '<div class="at-insp-gear-checklist-stat"><span class="k">Total Items</span><span class="v" data-bind="at-insp-gear-checklist-total">--</span></div>' +
        '<div class="at-insp-gear-checklist-stat"><span class="k">Packed</span><span class="v" data-bind="at-insp-gear-checklist-packed">--</span></div>' +
        '<div class="at-insp-gear-checklist-stat"><span class="k">Total Weight</span><span class="v" data-bind="at-insp-gear-checklist-weight">--</span></div>' +
        '<div class="at-insp-gear-checklist-stat"><span class="k">Categories</span><span class="v" data-bind="at-insp-gear-checklist-cats">--</span></div>' +
      '</div>' +
      '<div class="at-insp-gear-checklist-categories" id="at-insp-gear-checklist-categories"></div>' +
    '</div>';

  function setBind(slotEl, key, value) {
    if (!slotEl || !key || value == null) return;
    try { var el = slotEl.querySelector('[data-bind="' + key + '\"]'); if (el) el.textContent = String(value); } catch (_) {}
  }

  function mountGearChecklistFull(slotEl, props) {
    if (!slotEl) return;
    props = props || {};
    slotEl.innerHTML = TEMPLATE;
    var gearList = null;
    try {
      if (typeof window !== 'undefined' && window.appDataStore && window.appDataStore.getGearList) {
        gearList = window.appDataStore.getGearList();
      }
    } catch (_) {}
    var catsEl = slotEl.querySelector('#at-insp-gear-checklist-categories');
    if (!gearList || !gearList.length) {
      setBind(slotEl, 'at-insp-gear-checklist-badge', '0/0');
      setBind(slotEl, 'at-insp-gear-checklist-total', '0');
      setBind(slotEl, 'at-insp-gear-checklist-packed', '0');
      setBind(slotEl, 'at-insp-gear-checklist-weight', '0 g');
      setBind(slotEl, 'at-insp-gear-checklist-cats', '0');
      if (catsEl) catsEl.innerHTML = '<div class="at-insp-gear-checklist-empty">No gear items loaded. Add gear in the Gear Closet.</div>';
      return;
    }
    var total = gearList.length;
    var packed = 0;
    var totalWeight = 0;
    var cats = {};
    for (var i = 0; i < total; i++) {
      var g = gearList[i];
      if (g && g.packed) packed++;
      if (g && g.weight != null) totalWeight += Number(g.weight);
      var cat = (g && g.category) || 'Uncategorized';
      if (!cats[cat]) cats[cat] = [];
      cats[cat].push(g);
    }
    setBind(slotEl, 'at-insp-gear-checklist-badge', packed + '/' + total);
    setBind(slotEl, 'at-insp-gear-checklist-total', String(total));
    setBind(slotEl, 'at-insp-gear-checklist-packed', String(packed));
    setBind(slotEl, 'at-insp-gear-checklist-weight', totalWeight > 0 ? totalWeight + ' g' : '0 g');
    setBind(slotEl, 'at-insp-gear-checklist-cats', String(Object.keys(cats).length));
    if (catsEl) {
      var ch = '';
      var catNames = Object.keys(cats).sort();
      for (var ci = 0; ci < catNames.length; ci++) {
        var cn = catNames[ci];
        var items = cats[cn];
        var catPacked = 0;
        var catWt = 0;
        for (var ii = 0; ii < items.length; ii++) {
          if (items[ii].packed) catPacked++;
          if (items[ii].weight != null) catWt += Number(items[ii].weight);
        }
        ch += '<details class="at-insp-gear-checklist-category" ' + (catPacked === items.length ? 'open' : '') + '>' +
          '<summary><span class="gc-name">' + cn + '</span><span class="gc-count">' + catPacked + '/' + items.length + '</span><span class="gc-wt">' + catWt + ' g</span></summary>';
        for (var ji = 0; ji < items.length; ji++) {
          var gi = items[ji];
          ch += '<div class="at-insp-gear-checklist-item' + (gi.packed ? ' packed' : '') + '">' +
            '<span class="gi-check">' + (gi.packed ? '\u2713' : '\u25CB') + '</span>' +
            '<span class="gi-name">' + (gi.name || 'Item') + '</span>' +
            '<span class="gi-wt">' + (gi.weight != null ? gi.weight + ' g' : '--') + '</span>' +
          '</div>';
        }
        ch += '</details>';
      }
      catsEl.innerHTML = ch;
    }
  }

  function unmountGearChecklistFull(slotEl) {
    if (slotEl) slotEl.innerHTML = '';
  }

  if (typeof window !== 'undefined') {
    window.GearChecklistFullTemplate = TEMPLATE;
    window.mountGearChecklistFull = mountGearChecklistFull;
    window.unmountGearChecklistFull = unmountGearChecklistFull;
    if (window.WidgetRegistry && typeof window.WidgetRegistry.register === 'function') {
      window.WidgetRegistry.register('GearChecklistFull', { mount: mountGearChecklistFull, unmount: unmountGearChecklistFull });
    }
  }
})();
