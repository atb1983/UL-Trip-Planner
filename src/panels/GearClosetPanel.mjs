/**
 * GearClosetPanel — PR-G.1 — inspector-slot adapter for Gear Closet.
 * ===================================================================
 *
 * Renders gear closet inventory summary into the inspector slot.
 * Reads live data from window.GearRepository.getAll() — same source
 * as GearOptimizerPanel. Shows Pack/Worn/Consumable/Total weight
 * breakdown + category distribution in condensed view, full category
 * table in fullscreen.
 *
 * NO `import` statements — GAS include-pipeline gotcha.
 */

(function () {
  'use strict';

  function _esc(s) {
    return String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  /** Read items from GearRepository (defensive — never throws). */
  function _readItems() {
    if (typeof window === 'undefined') return [];
    try {
      var repo = window.GearRepository;
      if (repo && typeof repo.getAll === 'function') {
        var all = repo.getAll();
        if (Array.isArray(all)) return all;
      }
    } catch (_) { /* fall through */ }
    return [];
  }

  /** Format grams → readable string (g or kg depending on magnitude). */
  function _fmtWeight(g) {
    if (g >= 1000) return (g / 1000).toFixed(1) + ' kg';
    return Math.round(g) + ' g';
  }

  function _buildHtml(props) {
    var items = _readItems();
    var totalItems = items.length;

    // ── Weight breakdown by type ──
    var packWeight = 0, wornWeight = 0, consumableWeight = 0;
    var categories = {};
    for (var i = 0; i < items.length; i++) {
      var it = items[i];
      var w = (typeof it.weight === 'number' && isFinite(it.weight)) ? it.weight : 0;
      var cat = (it.category || 'Other').toString().trim();
      categories[cat] = (categories[cat] || 0) + 1;
      if (it.isWorn === true || (typeof it.markedAsWeightType === 'number' && it.markedAsWeightType === 1)) wornWeight += w;
      else if (it.isConsumable === true || (typeof it.markedAsWeightType === 'number' && it.markedAsWeightType === 2)) consumableWeight += w;
      else packWeight += w;
    }
    var totalWeight = packWeight + wornWeight + consumableWeight;

    // Sort categories by count desc
    var catList = Object.keys(categories).sort(function (a, b) {
      return categories[b] - categories[a];
    });

    // ── Condensed view ──
    var html = '<div class="sheet-condensed">'
      + '<div style="padding:16px 20px 8px">'
      + '<div style="font-size:22px;margin-bottom:6px">📦</div>'
      + '<div style="font-size:14px;font-weight:800;color:#f8fafc">Gear Closet</div>'
      + '<div style="font-size:11px;color:#94a3b8;margin-top:2px">'
      + totalItems + ' item' + (totalItems !== 1 ? 's' : '') + ' · ' + _fmtWeight(totalWeight)
      + '</div></div>';

    if (totalItems > 0) {
      // ── Base-weight summary strip (Pack / Worn / Consumable / Total) ──
      html += '<div class="gc-summary" style="display:grid;grid-template-columns:1fr 1fr 1fr 1fr;gap:8px;padding:0 20px 12px;border-bottom:1px solid rgba(255,255,255,0.06)">'
        + '<div class="gc-stat" style="text-align:center">'
        + '<div class="gc-stat-val" style="font-family:\'Outfit\',sans-serif;font-weight:850;font-size:15px;color:#f8fafc">' + _fmtWeight(packWeight) + '</div>'
        + '<div class="gc-stat-lbl" style="font-size:9px;color:var(--text-tertiary,#64748b);font-weight:700;letter-spacing:0.5px;text-transform:uppercase;margin-top:2px">Pack</div>'
        + '</div>'
        + '<div class="gc-stat" style="text-align:center">'
        + '<div class="gc-stat-val" style="font-family:\'Outfit\',sans-serif;font-weight:850;font-size:15px;color:#a78bfa">' + _fmtWeight(wornWeight) + '</div>'
        + '<div class="gc-stat-lbl" style="font-size:9px;color:var(--text-tertiary,#64748b);font-weight:700;letter-spacing:0.5px;text-transform:uppercase;margin-top:2px">Worn</div>'
        + '</div>'
        + '<div class="gc-stat" style="text-align:center">'
        + '<div class="gc-stat-val" style="font-family:\'Outfit\',sans-serif;font-weight:850;font-size:15px;color:#f59e0b">' + _fmtWeight(consumableWeight) + '</div>'
        + '<div class="gc-stat-lbl" style="font-size:9px;color:var(--text-tertiary,#64748b);font-weight:700;letter-spacing:0.5px;text-transform:uppercase;margin-top:2px">Consum.</div>'
        + '</div>'
        + '<div class="gc-stat" style="text-align:center">'
        + '<div class="gc-stat-val" style="font-family:\'Outfit\',sans-serif;font-weight:850;font-size:15px;color:#06b6d4">' + _fmtWeight(totalWeight) + '</div>'
        + '<div class="gc-stat-lbl" style="font-size:9px;color:var(--text-tertiary,#64748b);font-weight:700;letter-spacing:0.5px;text-transform:uppercase;margin-top:2px">Total</div>'
        + '</div>'
        + '</div>';

      // ── Top categories (condensed: first 5) ──
      html += '<div style="padding:8px 20px">'
        + '<div style="font-size:10px;font-weight:800;color:var(--text-secondary,#94a3b8);text-transform:uppercase;letter-spacing:1px;margin-bottom:6px">Top Categories</div>';
      for (var j = 0; j < Math.min(catList.length, 5); j++) {
        var c = catList[j];
        var pct = Math.round(categories[c] / totalItems * 100);
        html += '<div style="display:flex;align-items:center;justify-content:space-between;padding:5px 0;border-bottom:1px solid rgba(255,255,255,0.04)">'
          + '<span style="font-size:12px;color:#f8fafc;font-weight:600">' + _esc(c) + '</span>'
          + '<span style="font-size:11px;color:#94a3b8">' + categories[c] + ' (' + pct + '%)</span>'
          + '</div>';
      }
      html += '</div>';
    } else {
      html += '<div style="padding:24px 20px;text-align:center;color:#94a3b8;font-size:12px;line-height:1.6">'
        + '<span style="font-size:30px;display:block;margin-bottom:8px;opacity:0.5">📦</span>'
        + '<strong style="color:#f8fafc;font-size:13px;font-weight:800;display:block;margin-bottom:4px">Gear closet is empty</strong>'
        + 'Import gear from a CSV file or add items manually to start building your inventory.</div>';
    }

    // CTA — always visible in condensed
    html += '<button type="button" style="display:block;width:calc(100% - 40px);margin:12px 20px;'
      + 'padding:10px;border:1px solid rgba(6,182,212,.3);border-radius:8px;background:rgba(6,182,212,.08);'
      + 'color:#06b6d4;font-size:12px;font-weight:700;cursor:pointer;text-align:center" '
      + 'id="gear-closet-panel-open-full">Open Full Gear Closet</button>'
      + '</div>';

    // ── Full-only view ──
    html += '<div class="sheet-full-only">'
      + '<div style="padding:24px 20px 8px"><div style="font-size:22px;margin-bottom:6px">📦</div>'
      + '<div style="font-size:14px;font-weight:800;color:#f8fafc">Gear Closet</div>'
      + '<div style="font-size:11px;color:#94a3b8;margin-top:2px">Full inventory breakdown — expanded mode</div></div>';

    if (totalItems > 0) {
      // Weight summary in fullscreen
      html += '<div style="padding:12px 20px;display:grid;grid-template-columns:1fr 1fr;gap:8px;border-bottom:1px solid rgba(255,255,255,0.06);margin-bottom:12px">'
        + '<div style="padding:8px 12px;background:rgba(255,255,255,0.03);border-radius:8px"><span style="font-size:10px;color:#94a3b8">Items</span><div style="font-size:20px;font-weight:850;color:#f8fafc;font-family:\'Outfit\',sans-serif">' + totalItems + '</div></div>'
        + '<div style="padding:8px 12px;background:rgba(255,255,255,0.03);border-radius:8px"><span style="font-size:10px;color:#94a3b8">Total Weight</span><div style="font-size:20px;font-weight:850;color:#06b6d4;font-family:\'Outfit\',sans-serif">' + _fmtWeight(totalWeight) + '</div></div>'
        + '<div style="padding:8px 12px;background:rgba(6,182,212,0.05);border-radius:8px"><span style="font-size:10px;color:#94a3b8">Pack</span><div style="font-size:16px;font-weight:850;color:#f8fafc;font-family:\'Outfit\',sans-serif">' + _fmtWeight(packWeight) + '</div></div>'
        + '<div style="padding:8px 12px;background:rgba(167,139,250,0.05);border-radius:8px"><span style="font-size:10px;color:#94a3b8">Worn</span><div style="font-size:16px;font-weight:850;color:#a78bfa;font-family:\'Outfit\',sans-serif">' + _fmtWeight(wornWeight) + '</div></div>'
        + '</div>';

      // All categories
      html += '<div style="padding:0 20px">'
        + '<div style="font-size:10px;font-weight:800;color:var(--text-secondary,#94a3b8);text-transform:uppercase;letter-spacing:1px;margin-bottom:8px">All Categories (' + catList.length + ')</div>';
      for (var k = 0; k < catList.length; k++) {
        var cat = catList[k];
        var catPct = Math.round(categories[cat] / totalItems * 100);
        html += '<div style="display:flex;align-items:center;justify-content:space-between;padding:6px 0;border-bottom:1px solid rgba(255,255,255,0.04)">'
          + '<span style="font-size:13px;color:#f8fafc;font-weight:600">' + _esc(cat) + '</span>'
          + '<div style="display:flex;align-items:center;gap:8px">'
          + '<div style="height:4px;width:' + Math.max(catPct * 0.8, 8) + 'px;background:rgba(6,182,212,0.4);border-radius:99px"></div>'
          + '<span style="font-size:11px;color:#94a3b8;min-width:50px;text-align:right">' + categories[cat] + ' (' + catPct + '%)</span>'
          + '</div></div>';
      }
      html += '</div>';

      html += '<div style="padding:12px 20px;color:#94a3b8;font-size:12px;line-height:1.6;margin-top:8px">'
        + '<p>Click "Open Full Gear Closet" to launch the complete inventory table with column filters, '
        + 'weight-unit toggles, and item detail editing.</p>'
        + '</div>';
    } else {
      html += '<div style="padding:24px 20px;text-align:center;color:#94a3b8;font-size:12px;line-height:1.6">'
        + '<p>Your gear closet is empty. Import gear from a CSV file or add items manually '
        + 'to start building your inventory for weight analysis and trip planning.</p>'
        + '</div>';
    }

    html += '</div>';

    return html;
  }

  function mount(slotEl, props) {
    if (!slotEl) return;
    slotEl.innerHTML = _buildHtml(props);
    var cta = slotEl.querySelector('#gear-closet-panel-open-full');
    if (cta) {
      cta.addEventListener('click', function () {
        try {
          if (typeof window.globalOpenGearClosetInline === 'function') {
            window.globalOpenGearClosetInline();
          }
        } catch (err) { console.warn('[GearClosetPanel] open-full click threw:', err); }
      });
    }
  }

  var GearClosetPanel = {
    mount: mount,
    unmount: function() {},
    refresh: mount,
    getContent: function(props) { return _buildHtml(props); }
  };

  if (typeof window !== 'undefined') {
    window.GearClosetPanel = GearClosetPanel;
  }
})();
