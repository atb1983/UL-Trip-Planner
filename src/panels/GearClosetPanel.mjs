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
    var categories = {};       // count per category
    var categoryWeight = {};   // base weight (g) per category
    for (var i = 0; i < items.length; i++) {
      var it = items[i];
      var w = (typeof it.weight === 'number' && isFinite(it.weight)) ? it.weight : 0;
      var cat = (it.category || 'Other').toString().trim();
      categories[cat] = (categories[cat] || 0) + 1;
      var isWorn = it.isWorn === true || (typeof it.markedAsWeightType === 'number' && it.markedAsWeightType === 1);
      var isConsumable = it.isConsumable === true || (typeof it.markedAsWeightType === 'number' && it.markedAsWeightType === 2);
      if (isWorn) wornWeight += w;
      else if (isConsumable) consumableWeight += w;
      else { packWeight += w; categoryWeight[cat] = (categoryWeight[cat] || 0) + w; }
    }
    var totalWeight = packWeight + wornWeight + consumableWeight;

    // Sort categories by count desc (for the category list)
    var catList = Object.keys(categories).sort(function (a, b) {
      return categories[b] - categories[a];
    });
    // Sort categories by BASE WEIGHT desc (for the mockup's weight bars)
    var catByWeight = Object.keys(categoryWeight).sort(function (a, b) {
      return categoryWeight[b] - categoryWeight[a];
    });
    // Heaviest individual items (base + worn + consumable all considered).
    var heaviest = items.slice().filter(function (x) {
      return typeof x.weight === 'number' && isFinite(x.weight) && x.weight > 0;
    }).sort(function (a, b) { return b.weight - a.weight; }).slice(0, 3);

    // Donut split percentages.
    var basePct = totalWeight > 0 ? Math.round((packWeight / totalWeight) * 100) : 0;
    var wornPct = totalWeight > 0 ? Math.round((wornWeight / totalWeight) * 100) : 0;
    var baseKg = (packWeight / 1000).toFixed(2);

    // ── Condensed view ──
    var html = '<div class="sheet-condensed">'
      + '<div style="padding:16px 20px 8px">'
      + '<div style="font-size:22px;margin-bottom:6px">📦</div>'
      + '<div style="font-size:14px;font-weight:800;color:#f8fafc">Gear Closet</div>'
      + '<div style="font-size:11px;color:#94a3b8;margin-top:2px">'
      + totalItems + ' item' + (totalItems !== 1 ? 's' : '') + ' · ' + _fmtWeight(totalWeight)
      + '</div></div>';

    // Quick Action Bar
    var actionBar = '<div style="padding:0 20px 12px;display:flex;gap:6px;flex-wrap:wrap;">'
      + '<button type="button" class="gc-btn-import-csv" style="flex:1;min-width:90px;padding:7px 10px;background:rgba(6,182,212,0.12);border:1px solid rgba(6,182,212,0.3);border-radius:8px;color:#06b6d4;font-size:11px;font-weight:700;cursor:pointer;display:inline-flex;align-items:center;justify-content:center;gap:4px;transition:all 0.15s ease;">📥 Import CSV</button>'
      + '<button type="button" class="gc-btn-add-item" style="flex:1;min-width:90px;padding:7px 10px;background:rgba(16,185,129,0.12);border:1px solid rgba(16,185,129,0.3);border-radius:8px;color:#10b981;font-size:11px;font-weight:700;cursor:pointer;display:inline-flex;align-items:center;justify-content:center;gap:4px;transition:all 0.15s ease;">➕ Add Item</button>'
      + '<button type="button" class="gc-btn-load-default" style="flex:1;min-width:90px;padding:7px 10px;background:rgba(245,158,11,0.12);border:1px solid rgba(245,158,11,0.3);border-radius:8px;color:#f59e0b;font-size:11px;font-weight:700;cursor:pointer;display:inline-flex;align-items:center;justify-content:center;gap:4px;transition:all 0.15s ease;">✨ Defaults</button>'
      + '</div>';

    html += actionBar;

    if (totalItems > 0) {
      // ── Donut + legend (mockup .donut-wrap) ──
      html += '<div class="mini-section" style="display:flex;align-items:center;gap:16px;padding:8px 20px 12px;">'
        + '<div class="mini-donut" style="flex:0 0 auto;width:84px;height:84px;border-radius:50%;display:flex;align-items:center;justify-content:center;'
        + 'background:conic-gradient(#06b6d4 0% ' + basePct + '%, #a78bfa ' + basePct + '% ' + (basePct + wornPct) + '%, #f59e0b ' + (basePct + wornPct) + '% 100%);">'
        + '<div style="width:60px;height:60px;border-radius:50%;background:#0b1220;display:flex;flex-direction:column;align-items:center;justify-content:center;">'
        + '<div style="font-family:\'Outfit\',sans-serif;font-weight:850;font-size:16px;color:#f8fafc;">' + baseKg + '</div>'
        + '<div style="font-size:9px;color:#94a3b8;">kg base</div></div></div>'
        + '<div style="flex:1;min-width:0;">'
        + '<div style="font-family:\'Outfit\',sans-serif;font-weight:850;font-size:15px;color:#f8fafc;">' + totalItems + ' items in closet</div>'
        + '<div style="font-size:11px;color:#94a3b8;margin-top:2px;">Base ' + _fmtWeight(packWeight) + ' · Worn ' + _fmtWeight(wornWeight) + ' · Consum. ' + _fmtWeight(consumableWeight) + '</div>'
        + '<div style="display:flex;gap:6px;margin-top:8px;flex-wrap:wrap;">'
        + (packWeight > 0 && packWeight < 5000 ? '<span class="chip on" style="font-size:10px;padding:3px 9px;border-radius:999px;background:rgba(16,185,129,0.15);border:1px solid rgba(16,185,129,0.3);color:#34d399;">🟢 Sub-5kg base</span>' : '')
        + '<span class="chip" style="font-size:10px;padding:3px 9px;border-radius:999px;border:1px solid rgba(255,255,255,0.12);color:#cbd5e1;">' + catList.length + ' categories</span>'
        + '</div></div></div>';

      // ── Base weight by category (grams, mockup parity) ──
      if (catByWeight.length) {
        html += '<div class="mini-section"><div class="mini-h"><span>Base weight by category</span></div>';
        var maxCatW = categoryWeight[catByWeight[0]] || 1;
        for (var j = 0; j < Math.min(catByWeight.length, 5); j++) {
          var c = catByWeight[j];
          var pct = Math.round((categoryWeight[c] / maxCatW) * 100);
          html += '<div class="bar-row"><span class="bl">' + _esc(c) + '</span>'
            + '<div class="bar-track"><div class="bar-fill" style="width:' + pct + '%;"></div></div>'
            + '<span class="bv">' + _fmtWeight(categoryWeight[c]) + '</span></div>';
        }
        html += '</div>';
      }

      // ── Heaviest items mini-table ──
      if (heaviest.length) {
        html += '<div class="mini-section"><div class="mini-h"><span>Heaviest items</span></div>'
          + '<div style="padding:2px 0;">';
        for (var h = 0; h < heaviest.length; h++) {
          html += '<div style="display:flex;justify-content:space-between;padding:5px 0;border-bottom:1px solid rgba(255,255,255,.04);font-size:12px;">'
            + '<span style="color:#f8fafc;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:70%;">' + _esc(heaviest[h].name || heaviest[h].title || 'Item') + '</span>'
            + '<span style="color:#94a3b8;font-weight:600;">' + _fmtWeight(heaviest[h].weight) + '</span></div>';
        }
        html += '</div></div>';
      }
    } else {
      html += '<div style="padding:24px 20px;text-align:center;color:#94a3b8;font-size:12px;line-height:1.6">'
        + '<span style="font-size:30px;display:block;margin-bottom:8px;opacity:0.5">📦</span>'
        + '<strong style="color:#f8fafc;font-size:13px;font-weight:800;display:block;margin-bottom:4px">Gear closet is empty</strong>'
        + 'Import gear from a CSV file, add items manually, or load default sample gear to start building your inventory.</div>';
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
      + '<div style="font-size:11px;color:#94a3b8;margin-top:2px">Full inventory breakdown — expanded mode</div></div>'
      + actionBar;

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
        + '<p>Your gear closet is empty. Import gear from a CSV file, add items manually, '
        + 'or load default sample gear to start building your inventory for weight analysis and trip planning.</p>'
        + '</div>';
    }

    html += '</div>';

    return html;
  }

  function mount(slotEl, props) {
    if (!slotEl) return;
    slotEl.innerHTML = _buildHtml(props);
    var openFull = function (e) {
      if (e) e.preventDefault();
      var wrapper = slotEl.closest ? (slotEl.closest('.rail-sheet-wrapper') || slotEl.closest('#shell-inspector') || slotEl.closest('.inspector-slot') || slotEl.closest('.rail-sheet') || slotEl.parentElement) : null;
      if (wrapper) wrapper.classList.add('fullscreen');
      try {
        if (typeof window.globalOpenGearClosetInline === 'function') {
          window.globalOpenGearClosetInline();
        }
        if (typeof window.loadAllGearManager === 'function') {
          window.loadAllGearManager();
        } else if (typeof window.globalShowPanel === 'function') {
          window.globalShowPanel('gear-closet');
        }
      } catch (err) { console.warn('[GearClosetPanel] open-full click threw:', err); }
    };

    var ctas = slotEl.querySelectorAll('#gear-closet-panel-open-full, .gc-open-full-btn');
    ctas.forEach(function(cta) {
      cta.addEventListener('click', openFull);
    });

    // Attach Action Bar Handlers
    var importBtns = slotEl.querySelectorAll('.gc-btn-import-csv');
    importBtns.forEach(function(b) {
      b.addEventListener('click', function() {
        if (typeof window.globalOpenOnboardingImportDialog === 'function') {
          window.globalOpenOnboardingImportDialog({ expectedType: 'gear' });
        } else if (typeof window.globalShowImportDialog === 'function') {
          window.globalShowImportDialog();
        } else if (typeof window.globalClickSelectFile === 'function') {
          window.globalClickSelectFile();
        }
      });
    });

    var addItemBtns = slotEl.querySelectorAll('.gc-btn-add-item');
    addItemBtns.forEach(function(b) {
      b.addEventListener('click', function() {
        if (typeof window.globalOpenGearClosetInline === 'function') {
          window.globalOpenGearClosetInline();
        }
      });
    });

    var loadDefaultBtns = slotEl.querySelectorAll('.gc-btn-load-default');
    loadDefaultBtns.forEach(function(b) {
      b.addEventListener('click', function() {
        if (typeof window.globalImportDefaultGear === 'function') {
          window.globalImportDefaultGear().then(function() {
            mount(slotEl, props);
          });
        }
      });
    });

    var wrapper = slotEl.closest ? slotEl.closest('.rail-sheet-wrapper') : null;
    if (wrapper && wrapper.classList.contains('fullscreen')) {
      try {
        if (typeof window.globalOpenGearClosetInline === 'function') {
          window.globalOpenGearClosetInline();
        }
      } catch (_) {}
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
