/**
 * GearClosetPanel — PR-G.1 — inspector-slot adapter for Gear Closet.
 * ===================================================================
 *
 * Renders gear closet inventory summary into the inspector slot.
 * Reads live data from window.GearRepository.getAll() — same source
 * as GearOptimizerPanel. Shows Pack/Worn/Consumable/Total weight
 * breakdown + category distribution in condensed view, full category
 * table in fullscreen.
 * NO `import` statements — GAS include-pipeline gotcha.
 */

(function () {
  'use strict';

  function _esc(s) {
    return String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  /** Read items from cache, repository, or localStorage (defensive). */
  function _readItems() {
    if (typeof window === 'undefined') return [];

    // 1. In-memory cache
    if (window.cachedGearItems && Array.isArray(window.cachedGearItems) && window.cachedGearItems.length > 0) {
      return window.cachedGearItems;
    }

    // 2. Repository
    try {
      var repo = window.GearRepository;
      if (repo && typeof repo.getAll === 'function') {
        var all = repo.getAll();
        if (Array.isArray(all) && all.length > 0) return all;
      }
    } catch (_) { /* fall through */ }

    // 3. LocalStorage caches
    try {
      var raw = window.localStorage && (window.localStorage.getItem('td_gear_closet') || window.localStorage.getItem('trip_dialed_master_gear_cache'));
      if (raw) {
        var parsed = JSON.parse(raw);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    } catch (_) { }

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
    // Sort categories by BASE WEIGHT desc
    var catByWeight = Object.keys(categoryWeight).sort(function (a, b) {
      return categoryWeight[b] - categoryWeight[a];
    });
    // Heaviest individual items
    var heaviest = items.slice().filter(function (x) {
      return typeof x.weight === 'number' && isFinite(x.weight) && x.weight > 0;
    }).sort(function (a, b) { return b.weight - a.weight; }).slice(0, 3);

    // Donut split percentages
    var basePct = totalWeight > 0 ? Math.round((packWeight / totalWeight) * 100) : 0;
    var wornPct = totalWeight > 0 ? Math.round((wornWeight / totalWeight) * 100) : 0;
    var baseKg = (packWeight / 1000).toFixed(2);

    // ── Condensed view ──
    var html = '<div class="sheet-condensed" style="font-family:var(--font-inter,\'Inter\',sans-serif);">';
    html += '<div style="padding:16px 20px 8px">'
      + '<div style="font-size:22px;margin-bottom:6px">📦</div>'
      + '<div style="font-size:15px;font-weight:800;color:var(--text-primary,#f8fafc);font-family:var(--font-outfit,\'Outfit\',sans-serif);">Gear Closet</div>'
      + '<div style="font-size:11px;color:var(--text-secondary,#94a3b8);margin-top:2px">'
      + totalItems + ' item' + (totalItems !== 1 ? 's' : '') + ' · ' + _fmtWeight(totalWeight)
      + '</div></div>';

    // Quick Action Bar (Single horizontal row)
    var actionBar = '<div style="padding:0 20px 12px;display:flex;gap:6px;flex-wrap:nowrap;overflow-x:auto;scrollbar-width:none;-webkit-overflow-scrolling:touch;">'
      + '<button type="button" class="gc-btn-import-csv" style="flex:0 0 auto;white-space:nowrap;padding:7px 12px;background:rgba(6,182,212,0.12);border:1px solid rgba(6,182,212,0.3);border-radius:var(--radius-sm,8px);color:var(--accent,#06b6d4);font-size:11px;font-weight:700;cursor:pointer;display:inline-flex;align-items:center;justify-content:center;gap:4px;font-family:inherit;">📥 Import CSV</button>'
      + '<button type="button" class="gc-btn-add-item" style="flex:0 0 auto;white-space:nowrap;padding:7px 12px;background:rgba(16,185,129,0.12);border:1px solid rgba(16,185,129,0.3);border-radius:var(--radius-sm,8px);color:var(--success,#10b981);font-size:11px;font-weight:700;cursor:pointer;display:inline-flex;align-items:center;justify-content:center;gap:4px;font-family:inherit;">➕ Add Item</button>'
      + '<button type="button" class="gc-btn-load-default" style="flex:0 0 auto;white-space:nowrap;padding:7px 12px;background:rgba(245,158,11,0.12);border:1px solid rgba(245,158,11,0.3);border-radius:var(--radius-sm,8px);color:var(--warning,#f59e0b);font-size:11px;font-weight:700;cursor:pointer;display:inline-flex;align-items:center;justify-content:center;gap:4px;font-family:inherit;">✨ Defaults</button>'
      + '</div>';

    html += actionBar;

    if (totalItems > 0) {
      // Donut + legend
      html += '<div class="mini-section" style="display:flex;align-items:center;gap:16px;padding:8px 20px 12px;">'
        + '<div class="mini-donut" style="flex:0 0 auto;width:84px;height:84px;border-radius:50%;display:flex;align-items:center;justify-content:center;'
        + 'background:conic-gradient(#06b6d4 0% ' + basePct + '%, #a78bfa ' + basePct + '% ' + (basePct + wornPct) + '%, #f59e0b ' + (basePct + wornPct) + '% 100%);">'
        + '<div style="width:60px;height:60px;border-radius:50%;background:rgba(15,23,42,0.9);display:flex;flex-direction:column;align-items:center;justify-content:center;">'
        + '<div style="font-family:var(--font-outfit,\'Outfit\',sans-serif);font-weight:850;font-size:16px;color:var(--text-primary,#f8fafc);">' + baseKg + '</div>'
        + '<div style="font-size:9px;color:var(--text-secondary,#94a3b8);">kg base</div></div></div>'
        + '<div style="flex:1;min-width:0;">'
        + '<div style="font-family:var(--font-outfit,\'Outfit\',sans-serif);font-weight:850;font-size:15px;color:var(--text-primary,#f8fafc);">' + totalItems + ' items in closet</div>'
        + '<div style="font-size:11px;color:var(--text-secondary,#94a3b8);margin-top:2px;">Base ' + _fmtWeight(packWeight) + ' · Worn ' + _fmtWeight(wornWeight) + ' · Consum. ' + _fmtWeight(consumableWeight) + '</div>'
        + '<div style="display:flex;gap:6px;margin-top:8px;flex-wrap:nowrap;overflow-x:auto;">'
        + (packWeight > 0 && packWeight < 5000 ? '<span class="chip on" style="font-size:10px;padding:3px 9px;border-radius:var(--radius-full,20px);background:rgba(16,185,129,0.15);border:1px solid rgba(16,185,129,0.3);color:var(--success,#10b981);white-space:nowrap;flex:0 0 auto;">🟢 Sub-5kg base</span>' : '')
        + '<span class="chip" style="font-size:10px;padding:3px 9px;border-radius:var(--radius-full,20px);border:1px solid var(--border-mockup,rgba(255,255,255,0.12));color:var(--text-secondary,#cbd5e1);white-space:nowrap;flex:0 0 auto;">' + catList.length + ' categories</span>'
        + '</div></div></div>';

      // Base weight by category
      if (catByWeight.length) {
        html += '<div class="mini-section" style="padding:0 20px 10px;"><div class="mini-h" style="font-size:11px;font-weight:700;color:var(--text-secondary,#94a3b8);text-transform:uppercase;letter-spacing:0.8px;margin-bottom:8px;"><span>Base weight by category</span></div>';
        var maxCatW = categoryWeight[catByWeight[0]] || 1;
        for (var j = 0; j < Math.min(catByWeight.length, 5); j++) {
          var c = catByWeight[j];
          var pct = Math.round((categoryWeight[c] / maxCatW) * 100);
          html += '<div class="bar-row" style="display:flex;align-items:center;gap:8px;margin-bottom:6px;font-size:11px;"><span class="bl" style="width:100px;color:var(--text-secondary,#94a3b8);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">' + _esc(c) + '</span>'
            + '<div class="bar-track" style="flex:1;height:8px;background:rgba(255,255,255,0.05);border-radius:999px;overflow:hidden;"><div class="bar-fill" style="width:' + pct + '%;height:100%;background:var(--accent,#06b6d4);border-radius:999px;"></div></div>'
            + '<span class="bv" style="font-weight:700;color:var(--text-primary,#f8fafc);">' + _fmtWeight(categoryWeight[c]) + '</span></div>';
        }
        html += '</div>';
      }

      // Heaviest items mini-table
      if (heaviest.length) {
        html += '<div class="mini-section" style="padding:0 20px 12px;"><div class="mini-h" style="font-size:11px;font-weight:700;color:var(--text-secondary,#94a3b8);text-transform:uppercase;letter-spacing:0.8px;margin-bottom:8px;"><span>Heaviest items</span></div>'
          + '<div style="padding:2px 0;">';
        for (var h = 0; h < heaviest.length; h++) {
          html += '<div style="display:flex;justify-content:space-between;padding:5px 0;border-bottom:1px solid var(--border-mockup,rgba(255,255,255,.04));font-size:12px;">'
            + '<span style="color:var(--text-primary,#f8fafc);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:70%;">' + _esc(heaviest[h].name || heaviest[h].title || 'Item') + '</span>'
            + '<span style="color:var(--text-secondary,#94a3b8);font-weight:600;">' + _fmtWeight(heaviest[h].weight) + '</span></div>';
        }
        html += '</div></div>';
      }
    } else {
      html += '<div style="padding:24px 20px;text-align:center;color:var(--text-secondary,#94a3b8);font-size:12px;line-height:1.6">'
        + '<span style="font-size:30px;display:block;margin-bottom:8px;opacity:0.5">📦</span>'
        + '<strong style="color:var(--text-primary,#f8fafc);font-size:13px;font-weight:800;display:block;margin-bottom:4px">Gear closet is empty</strong>'
        + 'Import gear from a CSV file, add items manually, or load default sample gear to start building your inventory.</div>';
    }

    // CTA
    html += '<button type="button" style="display:block;width:calc(100% - 40px);margin:12px 20px;'
      + 'padding:10px;border:1px solid rgba(6,182,212,.3);border-radius:var(--radius-sm,8px);background:rgba(6,182,212,.08);'
      + 'color:var(--accent,#06b6d4);font-size:12px;font-weight:700;cursor:pointer;text-align:center;font-family:inherit;" '
      + 'id="gear-closet-panel-open-full">Open Full Gear Closet</button>'
      + '</div>';

    // ── Full-only view ──
    html += '<div class="sheet-full-only" style="padding:16px 20px 24px;font-family:var(--font-inter,\'Inter\',sans-serif);">';
    html += '<div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:12px;padding-bottom:12px;border-bottom:1px solid var(--border-mockup,rgba(255,255,255,0.08));">'
      + '<div>'
      + '<div style="font-size:16px;font-weight:800;color:var(--text-primary,#f8fafc);font-family:var(--font-outfit,\'Outfit\',sans-serif);">📦 Gear Inventory</div>'
      + '<div style="font-size:11px;color:var(--text-secondary,#94a3b8);margin-top:2px;">' + totalItems + ' items registered in MongoDB database</div>'
      + '</div>'
      + '</div>';

    html += actionBar;

    if (totalItems > 0) {
      // Weight summary in fullscreen
      html += '<div style="padding:12px 0;display:grid;grid-template-columns:repeat(auto-fit, minmax(100px, 1fr));gap:8px;border-bottom:1px solid var(--border-mockup,rgba(255,255,255,0.06));margin-bottom:14px;">'
        + '<div style="padding:10px;background:var(--surface-card,rgba(255,255,255,0.03));border:1px solid var(--border-mockup,rgba(255,255,255,0.06));border-radius:var(--radius-md,10px);"><span style="font-size:10px;color:var(--text-secondary,#94a3b8);">Total Items</span><div style="font-size:18px;font-weight:850;color:var(--text-primary,#f8fafc);font-family:var(--font-outfit,\'Outfit\',sans-serif);">' + totalItems + '</div></div>'
        + '<div style="padding:10px;background:var(--surface-card,rgba(255,255,255,0.03));border:1px solid var(--border-mockup,rgba(255,255,255,0.06));border-radius:var(--radius-md,10px);"><span style="font-size:10px;color:var(--text-secondary,#94a3b8);">Total Weight</span><div style="font-size:18px;font-weight:850;color:var(--accent,#06b6d4);font-family:var(--font-outfit,\'Outfit\',sans-serif);">' + _fmtWeight(totalWeight) + '</div></div>'
        + '<div style="padding:10px;background:rgba(6,182,212,0.05);border:1px solid rgba(6,182,212,0.2);border-radius:var(--radius-md,10px);"><span style="font-size:10px;color:var(--text-secondary,#94a3b8);">Base Pack</span><div style="font-size:18px;font-weight:850;color:var(--text-primary,#f8fafc);font-family:var(--font-outfit,\'Outfit\',sans-serif);">' + _fmtWeight(packWeight) + '</div></div>'
        + '<div style="padding:10px;background:rgba(167,139,250,0.05);border:1px solid rgba(167,139,250,0.2);border-radius:var(--radius-md,10px);"><span style="font-size:10px;color:var(--text-secondary,#94a3b8);">Worn Weight</span><div style="font-size:18px;font-weight:850;color:#a78bfa;font-family:var(--font-outfit,\'Outfit\',sans-serif);">' + _fmtWeight(wornWeight) + '</div></div>'
        + '</div>';

      // Category Chips
      if (catList.length) {
        html += '<div style="display:flex;gap:6px;margin-bottom:14px;flex-wrap:nowrap;overflow-x:auto;scrollbar-width:none;-webkit-overflow-scrolling:touch;padding-bottom:4px;">'
          + '<span style="padding:5px 12px;border-radius:var(--radius-full,20px);border:1px solid rgba(6,182,212,0.4);background:rgba(6,182,212,0.18);color:var(--accent,#06b6d4);font-size:11px;font-weight:700;white-space:nowrap;flex:0 0 auto;">All Items (' + totalItems + ')</span>';
        for (var k = 0; k < catList.length; k++) {
          var cName = catList[k];
          html += '<span style="padding:5px 12px;border-radius:var(--radius-full,20px);border:1px solid var(--border-mockup,rgba(255,255,255,0.08));background:var(--surface-card,rgba(255,255,255,0.03));color:var(--text-secondary,#94a3b8);font-size:11px;font-weight:600;white-space:nowrap;flex:0 0 auto;">' + _esc(cName) + ' (' + categories[cName] + ')</span>';
        }
        html += '</div>';
      }

      // Gear Items Full Inventory Table
      html += '<div style="width:100%;overflow-x:auto;">'
        + '<table style="width:100%;border-collapse:collapse;font-size:12px;text-align:left;">'
        + '<thead style="border-bottom:1px solid var(--border-mockup,rgba(255,255,255,0.08));color:var(--text-secondary,#94a3b8);font-size:11px;text-transform:uppercase;">'
        + '<tr><th style="padding:10px;">Item / Model</th><th style="padding:10px;">Brand</th><th style="padding:10px;">Category</th><th style="padding:10px;">Weight</th><th style="padding:10px;">Type</th><th style="padding:10px;text-align:right;">Actions</th></tr>'
        + '</thead>'
        + '<tbody>';
      for (var m = 0; m < items.length; m++) {
        var gItem = items[m];
        var itemW = (typeof gItem.weight === 'number' && isFinite(gItem.weight)) ? gItem.weight : 0;
        var wLabel = _fmtWeight(itemW);
        var isW = gItem.isWorn === true || (typeof gItem.markedAsWeightType === 'number' && gItem.markedAsWeightType === 1);
        var isC = gItem.isConsumable === true || (typeof gItem.markedAsWeightType === 'number' && gItem.markedAsWeightType === 2);
        var typeLabel = isW ? 'Worn' : (isC ? 'Consumable' : 'Base Pack');
        var typeColor = isW ? '#a78bfa' : (isC ? '#f59e0b' : 'var(--accent,#06b6d4)');

        html += '<tr style="border-bottom:1px solid var(--border-mockup,rgba(255,255,255,0.04));">'
          + '<td style="padding:10px;font-weight:700;color:var(--text-primary,#f8fafc);font-family:var(--font-outfit,\'Outfit\',sans-serif);">' + _esc(gItem.name || gItem.displayName || 'Item') + '</td>'
          + '<td style="padding:10px;color:var(--text-secondary,#94a3b8);">' + _esc(gItem.brand || '—') + '</td>'
          + '<td style="padding:10px;color:var(--accent,#06b6d4);font-weight:600;">' + _esc(gItem.category || 'Other') + '</td>'
          + '<td style="padding:10px;color:var(--text-primary,#f8fafc);font-weight:700;">' + wLabel + '</td>'
          + '<td style="padding:10px;"><span style="font-size:10px;padding:3px 8px;border-radius:var(--radius-sm,6px);background:rgba(255,255,255,0.05);color:' + typeColor + ';font-weight:700;">' + typeLabel + '</span></td>'
          + '<td style="padding:10px;text-align:right;"><button type="button" class="btn gc-edit-item-btn" data-idx="' + m + '" style="padding:4px 8px;border-radius:var(--radius-sm,6px);font-size:10px;font-weight:700;border:1px solid rgba(6,182,212,0.3);background:rgba(6,182,212,0.1);color:var(--accent,#06b6d4);cursor:pointer;font-family:inherit;">✏️ Edit</button></td>'
          + '</tr>';
      }
      html += '</tbody></table></div>';

    } else {
      html += '<div style="padding:24px 20px;text-align:center;color:var(--text-secondary,#94a3b8);font-size:12px;line-height:1.6">'
        + '<p>Your gear closet is empty in MongoDB database. Import gear from a CSV file, add items manually, '
        + 'or load default sample gear to start building your inventory for weight analysis and trip planning.</p>'
        + '</div>';
    }

    html += '</div>';

    return html;
  }

  function mount(slotEl, props) {
    if (!slotEl) return;
    slotEl.innerHTML = _buildHtml(props);

    var updateWithItems = function(items) {
      if (Array.isArray(items) && items.length > 0) {
        window.cachedGearItems = items;
        try {
          if (window.localStorage) {
            window.localStorage.setItem('td_gear_closet', JSON.stringify(items));
          }
        } catch (_) {}
        if (slotEl.isConnected) {
          slotEl.innerHTML = _buildHtml(props);
          bindEvents(slotEl, props);
        }
      }
    };

    if (typeof window !== 'undefined' && !slotEl._gearFetched) {
      slotEl._gearFetched = true;

      // 1. Fetch server-rendered AllGearManager HTML via getAllGearHtml RPC
      if (window.API && typeof window.API.rpc === 'function') {
        window.API.rpc('getAllGearHtml', 'list', 'g').then(function(htmlStr) {
          if (typeof htmlStr === 'string' && htmlStr.length > 50) {
            slotEl._allGearHtml = htmlStr;
            if (slotEl.isConnected) {
              slotEl.innerHTML = _buildHtml(props);
              bindEvents(slotEl, props);
            }
          }
        }).catch(function(_) {});

        // 2. Fetch raw items via getGearLibraryFull RPC
        window.API.rpc('getGearLibraryFull').then(function(items) {
          updateWithItems(items);
        }).catch(function(_) {});
      }

      // 3. Check IndexedDB via GearDataImporter (222 items instant load)
      if (window.GearDataImporter && typeof window.GearDataImporter.getCachedData === 'function') {
        window.GearDataImporter.getCachedData('Master Gear').then(function(cached) {
          if (Array.isArray(cached) && cached.length > 0) {
            updateWithItems(cached);
          }
        }).catch(function(_) {});
      }
    }

    bindEvents(slotEl, props);
  }

  function bindEvents(slotEl, props) {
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
    ctas.forEach(function (cta) {
      cta.addEventListener('click', openFull);
    });

    // Attach Action Bar Handlers
    var importBtns = slotEl.querySelectorAll('.gc-btn-import-csv');
    importBtns.forEach(function (b) {
      b.addEventListener('click', function () {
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
    addItemBtns.forEach(function (b) {
      b.addEventListener('click', function (e) {
        if (e) e.stopPropagation();
        if (typeof window.globalShowAddGearModal === 'function') {
          window.globalShowAddGearModal();
        } else if (typeof window.globalShowAddGearModalWithPrefilledCategory === 'function') {
          window.globalShowAddGearModalWithPrefilledCategory('');
        } else if (typeof window.globalOpenGearClosetInline === 'function') {
          window.globalOpenGearClosetInline();
        }
      });
    });

    var loadDefaultBtns = slotEl.querySelectorAll('.gc-btn-load-default');
    loadDefaultBtns.forEach(function (b) {
      b.addEventListener('click', function () {
        if (typeof window.globalImportDefaultGear === 'function') {
          window.globalImportDefaultGear().then(function () {
            slotEl._gearFetched = false;
            mount(slotEl, props);
          });
        }
      });
    });

    var editBtns = slotEl.querySelectorAll('.gc-edit-item-btn');
    editBtns.forEach(function (b) {
      b.addEventListener('click', function (e) {
        if (e) e.stopPropagation();
        var idx = parseInt(b.getAttribute('data-idx'), 10);
        var items = _readItems();
        var item = items[idx];
        if (item && typeof window.globalShowEditGearModal === 'function') {
          window.globalShowEditGearModal(item, function () {
            slotEl._gearFetched = false;
            mount(slotEl, props);
          });
        } else if (typeof window.globalShowAddGearModal === 'function') {
          window.globalShowAddGearModal();
        }
      });
    });

    var wrapper = slotEl.closest ? slotEl.closest('.rail-sheet-wrapper') : null;
    if (wrapper && wrapper.classList.contains('fullscreen')) {
      try {
        if (typeof window.globalOpenGearClosetInline === 'function') {
          window.globalOpenGearClosetInline();
        }
      } catch (_) { }
    }
  }

  var GearClosetPanel = {
    mount: mount,
    unmount: function () { },
    refresh: mount,
    getContent: function (props) { return _buildHtml(props); }
  };

  if (typeof window !== 'undefined') {
    window.GearClosetPanel = GearClosetPanel;
  }
})();
