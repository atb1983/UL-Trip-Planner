/**
 * GearChecklistFullWidget.mjs — Extended Gear Checklist inspector panel.
 * Visual reskin with clean card layout.
 */
(function () {
  'use strict';

  function setBind(slotEl, key, value) {
    if (!slotEl || !key || value == null) return;
    try { var el = slotEl.querySelector('[data-bind="' + key + '\"]'); if (el) el.textContent = String(value); } catch (_) {}
  }

  function mountGearChecklistFull(slotEl, props) {
    if (!slotEl) return;
    props = props || {};

    var html =
      '<div style="padding:16px;font-family:\'Inter\',sans-serif;color:var(--text-primary,#f8fafc);">' +
        '<div style="display:flex;align-items:center;gap:10px;margin-bottom:14px;padding-bottom:10px;border-bottom:1px solid var(--border-mockup,rgba(255,255,255,0.08));">' +
          '<span style="font-size:20px;">🎒</span>' +
          '<div style="flex:1;min-width:0;">' +
            '<div style="font-family:\'Outfit\',sans-serif;font-size:15px;font-weight:800;color:var(--text-primary,#f8fafc);">Gear Inventory</div>' +
            '<div style="font-size:10px;color:var(--text-secondary,#94a3b8);margin-top:1px;" data-bind="cfw-location">📦 --</div>' +
          '</div>' +
        '</div>' +
        '<div style="display:grid;grid-template-columns:repeat(2,1fr);gap:6px;margin-bottom:14px;">' +
          '<div style="background:rgba(255,255,255,0.03);border:1px solid var(--border-mockup,rgba(255,255,255,0.06));border-radius:8px;padding:8px;text-align:center;">' +
            '<div style="font-size:8px;color:var(--text-tertiary,#64748b);font-weight:800;text-transform:uppercase;letter-spacing:0.5px;margin-bottom:2px;">Total Items</div>' +
            '<div style="font-size:16px;font-weight:800;color:var(--text-primary,#f8fafc);font-family:\'Outfit\',sans-serif;" data-bind="cfw-total">--</div>' +
          '</div>' +
          '<div style="background:rgba(255,255,255,0.03);border:1px solid var(--border-mockup,rgba(255,255,255,0.06));border-radius:8px;padding:8px;text-align:center;">' +
            '<div style="font-size:8px;color:var(--text-tertiary,#64748b);font-weight:800;text-transform:uppercase;letter-spacing:0.5px;margin-bottom:2px;">Packed</div>' +
            '<div style="font-size:16px;font-weight:800;color:var(--accent,#06b6d4);font-family:\'Outfit\',sans-serif;" data-bind="cfw-packed">--</div>' +
          '</div>' +
          '<div style="background:rgba(255,255,255,0.03);border:1px solid var(--border-mockup,rgba(255,255,255,0.06));border-radius:8px;padding:8px;text-align:center;">' +
            '<div style="font-size:8px;color:var(--text-tertiary,#64748b);font-weight:800;text-transform:uppercase;letter-spacing:0.5px;margin-bottom:2px;">Total Weight</div>' +
            '<div style="font-size:16px;font-weight:800;color:var(--text-primary,#f8fafc);font-family:\'Outfit\',sans-serif;" data-bind="cfw-weight">--</div>' +
          '</div>' +
          '<div style="background:rgba(255,255,255,0.03);border:1px solid var(--border-mockup,rgba(255,255,255,0.06));border-radius:8px;padding:8px;text-align:center;">' +
            '<div style="font-size:8px;color:var(--text-tertiary,#64748b);font-weight:800;text-transform:uppercase;letter-spacing:0.5px;margin-bottom:2px;">Categories</div>' +
            '<div style="font-size:16px;font-weight:800;color:var(--text-primary,#f8fafc);font-family:\'Outfit\',sans-serif;" data-bind="cfw-cats">--</div>' +
          '</div>' +
        '</div>' +
        '<div>' +
          '<div style="font-size:9px;font-weight:800;color:var(--text-secondary,#94a3b8);text-transform:uppercase;letter-spacing:0.8px;margin-bottom:8px;">By Category</div>' +
          '<div id="cfw-categories" style="display:flex;flex-direction:column;gap:6px;"></div>' +
        '</div>' +
      '</div>';

    slotEl.innerHTML = html;

    var gearList = null;
    try {
      if (typeof window !== 'undefined' && window.appDataStore && window.appDataStore.getGearList) {
        gearList = window.appDataStore.getGearList();
      }
    } catch (_) {}

    var catsEl = slotEl.querySelector('#cfw-categories');
    if (!gearList || !gearList.length) {
      setBind(slotEl, 'cfw-total', '0');
      setBind(slotEl, 'cfw-packed', '0');
      setBind(slotEl, 'cfw-weight', '0 g');
      setBind(slotEl, 'cfw-cats', '0');
      if (catsEl) catsEl.innerHTML = '<div style="font-size:11px;color:var(--text-tertiary,#64748b);padding:6px 0;">No gear items loaded. Add gear in the Gear Closet.</div>';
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

    setBind(slotEl, 'cfw-total', String(total));
    setBind(slotEl, 'cfw-packed', String(packed));
    setBind(slotEl, 'cfw-weight', totalWeight > 0 ? totalWeight + ' g' : '0 g');
    setBind(slotEl, 'cfw-cats', String(Object.keys(cats).length));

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
        var pct = items.length > 0 ? Math.round((catPacked / items.length) * 100) : 0;
        ch += '<div style="background:rgba(255,255,255,0.03);border:1px solid var(--border-mockup,rgba(255,255,255,0.06));border-radius:8px;padding:8px 10px;">' +
          '<div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:4px;">' +
            '<span style="font-size:11px;font-weight:800;color:var(--text-primary,#f8fafc);font-family:\'Outfit\',sans-serif;">' + cn + '</span>' +
            '<span style="font-size:9px;color:var(--text-secondary,#94a3b8);">' + catPacked + '/' + items.length + ' · ' + catWt + 'g</span>' +
          '</div>' +
          '<div style="height:4px;border-radius:99px;background:rgba(255,255,255,0.08);overflow:hidden;">' +
            '<div style="height:100%;width:' + pct + '%;border-radius:99px;background:linear-gradient(90deg,#10b981,#06b6d4);transition:width 0.4s ease;"></div>' +
          '</div>' +
        '</div>';
      }
      catsEl.innerHTML = ch;
    }
  }

  function unmountGearChecklistFull(slotEl) {
    if (slotEl) slotEl.innerHTML = '';
  }

  if (typeof window !== 'undefined') {
    window.GearChecklistFullTemplate = null;
    window.mountGearChecklistFull = mountGearChecklistFull;
    window.unmountGearChecklistFull = unmountGearChecklistFull;
    if (window.WidgetRegistry && typeof window.WidgetRegistry.register === 'function') {
      window.WidgetRegistry.register('GearChecklistFull', { mount: mountGearChecklistFull, unmount: unmountGearChecklistFull });
    }
  }
})();
