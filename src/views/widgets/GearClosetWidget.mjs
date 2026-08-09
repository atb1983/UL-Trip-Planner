/**
 * GearClosetWidget.mjs — reskinned dashboard Gear Closet widget.
 * ==============================================================
 *
 * Shows gear inventory stats: item count, weight breakdown (pack/worn/
 * consumable), top categories as inline chips, and a CTA to open the
 * full gear closet. Empty state provides quick action CTAs.
 *
 * Reads from window.GearRepository.getAll() or td_gear_closet localStorage.
 * Item format: { name, weight (grams), category, weightType (0=pack,1=worn,2=cons), brand }
 *
 * Mount contract:
 *   window.mountGearClosetWidget(slotEl, props) → fills slot.innerHTML
 *     props.locale: 'en' | 'es' (default: detectLocale())
 *   window.unmountGearClosetWidget(slotEl) → clears slot
 *
 * Conventions:
   - Real ESM module (PR-R4.5 Slice 1): explicit `export`s; window bridge kept for legacy callers.
 *   - Window-attached; tests use vm.runInContext
 */

  'use strict';

  var CAT_ICONS = {
    'Pack': '🎒', 'Packs & Bags': '🎒', 'Backpack': '🎒',
    'Shelter': '⛺', 'Shelters': '⛺', 'Tent': '⛺',
    'Sleep': '🛌', 'Sleep System': '🛌', 'Sleeping Bag': '🛌',
    'Clothing': '🧥', 'Apparel': '🧥',
    'Cooking': '🍳', 'Cookware': '🍳', 'Kitchen': '🍳', 'Stove': '🍳',
    'Hydration': '💧', 'Water': '💧',
    'Navigation': '🧭',
    'Electronics': '⚡', 'Tech': '⚡',
    'Safety': '🩺', 'First Aid': '🩺',
    'Hygiene': '🧼', 'Toiletries': '🧼',
    'Tools': '🔧', 'Repair': '🔧',
    'Food': '🍎', 'Nutrition': '🍎',
    'Other': '📦'
  };

  function getCatIcon(cat) {
    if (!cat) return '📦';
    return CAT_ICONS[String(cat).trim()] || '📦';
  }

  // Display-label canonicalization: legacy/CSV gear data may carry the
  // category as "Water" while the rest of the app uses "Hydration"
  // (see proposal/ux-ui-review.md naming item). Unify the visible label;
  // icon lookup stays tolerant of both spellings above.
  function _catLabel(cat) {
    var k = String(cat || '').trim();
    return k === 'Water' ? 'Hydration' : k;
  }

  function _esc(str) {
    if (typeof str !== 'string') return String(str || '');
    return str.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/'/g, '&#39;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }

  function fmtWeight(g) {
    if (typeof g !== 'number' || !isFinite(g) || g <= 0) return '0 g';
    if (g >= 1000) return (g / 1000).toFixed(1) + ' kg';
    return Math.round(g) + ' g';
  }

  function readItems() {
    try {
      var repo = window.GearRepository;
      if (repo && typeof repo.getAll === 'function') {
        var all = repo.getAll();
        if (Array.isArray(all) && all.length) return all;
      }
    } catch (_) {}
    try {
      var raw = window.localStorage && window.localStorage.getItem('td_gear_closet');
      if (raw) {
        var parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch (_) {}
    return [];
  }

  function computeStats(items) {
    var stats = { total: 0, packWt: 0, wornWt: 0, consWt: 0, categories: {}, heaviest: null };
    for (var i = 0; i < items.length; i++) {
      var item = items[i];
      var w = (typeof item.weight === 'number' && isFinite(item.weight)) ? item.weight : 0;
      stats.total += w;
      var wt = item.weightType;
      if (wt === 1 || wt === 'worn') stats.wornWt += w;
      else if (wt === 2 || wt === 'consumable') stats.consWt += w;
      else stats.packWt += w;
      // Normalize the category key at aggregation time so legacy 'Water'
      // and canonical 'Hydration' entries merge into one bucket/chip
      // (display-only spans — safe to merge; see _catLabel below).
      var cat = _catLabel(item.category || 'Other');
      stats.categories[cat] = (stats.categories[cat] || 0) + 1;
      if (!stats.heaviest || w > stats.heaviest.weight) {
        stats.heaviest = { name: item.displayName || item.name || item.title || 'Item', weight: w, category: cat };
      }
    }
    var catKeys = Object.keys(stats.categories);
    catKeys.sort(function (a, b) { return stats.categories[b] - stats.categories[a]; });
    stats.catKeys = catKeys;
    stats.itemCount = items.length;
    stats.catCount = catKeys.length;
    return stats;
  }

  // ── Build HTML ─────────────────────────────────────────────────

  function buildWidgetHtml(stats, locale) {
    var count = stats.itemCount;
    var countText = count + ' item' + (count !== 1 ? 's' : '');

    // Color-coded header badge
    var badgeColor = count === 0
      ? 'color:var(--text-tertiary,#64748b);background:rgba(100,116,139,0.12)'
      : 'color:var(--success,#10b981);background:rgba(16,185,129,0.14)';
    // Note: count badge uses data-bind (not data-i18n) because the count is
    // dynamic and can't be statically translated. applyI18n replaces data-i18n
    // from the dict, which would overwrite the live count with a static value.
    var metaHtml = '<span class="w-meta" data-bind="gc-count" style="' + badgeColor + '">' + countText + '</span>';
    var h = window.BaseWidget.header('🎒', 'Gear Closet', null, { metaHtml: metaHtml, i18nKey: 'widget.title.gearCloset' });

    // Mini-preview (collapsed state) — item count + total weight
    var miniHtml = '<div class="widget-mini-preview" style="gap:8px;">' +
      '<span style="font-size:15px;" aria-hidden="true">🎒</span>' +
      '<span style="font-size:11px;font-weight:700;color:var(--text-primary,#f8fafc);">' + countText + '</span>' +
      '<span style="margin-left:auto;font-size:11px;font-weight:800;color:var(--accent,#06b6d4);font-family:\'Outfit\',sans-serif;">' + (count > 0 ? fmtWeight(stats.total) : '') + '</span>' +
    '</div>';

    var body = miniHtml;

    if (count > 0) {
      // ── Stats summary row (3 mini tiles) ──
      var totalWt = fmtWeight(stats.total);
      body += '<div class="gc-stats-row" style="display:grid;grid-template-columns:repeat(3,1fr);gap:6px;margin-bottom:12px;">';
      body += '<div class="gc-stat-tile"><span class="gc-stat-val">' + count + '</span><span class="gc-stat-lbl">Items</span></div>';
      body += '<div class="gc-stat-tile"><span class="gc-stat-val gc-accent">' + totalWt + '</span><span class="gc-stat-lbl">Total</span></div>';
      body += '<div class="gc-stat-tile"><span class="gc-stat-val">' + stats.catCount + '</span><span class="gc-stat-lbl">Categories</span></div>';
      body += '</div>';

      // ── Weight distribution mini-bar ──
      var maxWt = Math.max(stats.packWt, stats.wornWt, stats.consWt, 1);
      var packPct = Math.round((stats.packWt / maxWt) * 100);
      var wornPct = Math.round((stats.wornWt / maxWt) * 100);
      var consPct = Math.round((stats.consWt / maxWt) * 100);
      body += '<div class="gc-weight-bar-wrap" style="margin-bottom:12px;">';
      body += '<div class="gc-weight-bar-labels" style="display:flex;justify-content:space-between;font-size:9px;color:var(--text-tertiary,#64748b);margin-bottom:3px;font-weight:700;">';
      body += '<span>Weight breakdown</span><span>' + totalWt + '</span></div>';
      body += '<div class="gc-weight-bar" style="display:flex;height:6px;border-radius:99px;overflow:hidden;background:rgba(255,255,255,0.04);">';
      if (stats.packWt > 0) body += '<div style="width:' + packPct + '%;background:var(--accent,#06b6d4);transition:width 0.3s;" title="Pack: ' + fmtWeight(stats.packWt) + '"></div>';
      if (stats.wornWt > 0) body += '<div style="width:' + wornPct + '%;background:var(--accent-purple,#a78bfa);transition:width 0.3s;" title="Worn: ' + fmtWeight(stats.wornWt) + '"></div>';
      if (stats.consWt > 0) body += '<div style="width:' + consPct + '%;background:var(--warning,#f59e0b);transition:width 0.3s;" title="Consumable: ' + fmtWeight(stats.consWt) + '"></div>';
      body += '</div>';
      body += '<div class="gc-weight-legend" style="display:flex;gap:10px;margin-top:4px;font-size:8.5px;color:var(--text-tertiary,#64748b);font-weight:600;">';
      if (stats.packWt > 0) body += '<span><span style="color:var(--accent,#06b6d4);">●</span> Pack ' + fmtWeight(stats.packWt) + '</span>';
      if (stats.wornWt > 0) body += '<span><span style="color:var(--accent-purple,#a78bfa);">●</span> Worn ' + fmtWeight(stats.wornWt) + '</span>';
      if (stats.consWt > 0) body += '<span><span style="color:var(--warning,#f59e0b);">●</span> Consum. ' + fmtWeight(stats.consWt) + '</span>';
      body += '</div></div>';

      // ── Category chips (top 6) ──
      var topCats = stats.catKeys.slice(0, 6);
      body += '<div class="gc-cat-chips" style="display:flex;flex-wrap:wrap;gap:4px;margin-bottom:10px;">';
      for (var j = 0; j < topCats.length; j++) {
        var c = topCats[j];
        var ico = getCatIcon(c);
        body += '<span class="gc-chip">' + ico + ' ' + _esc(_catLabel(c)) + ' <span class="gc-chip-count">' + stats.categories[c] + '</span></span>';
      }
      if (stats.catKeys.length > 6) {
        body += '<span class="gc-chip gc-chip-more">+' + (stats.catKeys.length - 6) + ' more</span>';
      }
      body += '</div>';

      // ── Heaviest item callout ──
      if (stats.heaviest && stats.heaviest.weight > 0) {
        body += '<div class="gc-heaviest" style="display:flex;align-items:center;gap:6px;padding:6px 10px;background:rgba(255,255,255,0.02);border:1px solid rgba(255,255,255,0.05);border-radius:8px;margin-bottom:12px;font-size:10px;">';
        body += '<span style="font-size:12px;">⚖️</span>';
        body += '<span style="color:var(--text-secondary,#94a3b8);flex:1;min-width:0;">Heaviest: <strong style="color:var(--text-primary,#f8fafc);">' + _esc(stats.heaviest.name) + '</strong></span>';
        body += '<span style="color:var(--warning,#f59e0b);font-weight:800;">' + fmtWeight(stats.heaviest.weight) + '</span>';
        body += '</div>';
      }
    } else {
      // ── Empty state ──
      body += '<div class="gc-empty" style="text-align:center;padding:8px 0 4px;">';
      body += '<div style="width:44px;height:44px;border-radius:50%;background:rgba(6,182,212,0.1);border:1px solid rgba(6,182,212,0.2);display:flex;align-items:center;justify-content:center;font-size:22px;margin:0 auto 10px;">🎒</div>';
      body += '<div style="font-size:12px;font-weight:800;color:var(--text-primary,#f8fafc);margin-bottom:3px;" data-i18n="dashboard.widget.gearCloset.emptyTitle">Gear closet is empty</div>';
      body += '<div style="font-size:10px;color:var(--text-secondary,#94a3b8);line-height:1.4;margin-bottom:12px;" data-i18n="dashboard.widget.gearCloset.emptyDesc">Add items to track your pack weight and optimize your loadout for every adventure.</div>';
      body += '<div style="display:flex;flex-direction:column;gap:6px;">';
      body += '<button type="button" class="ul-cta ul-cta--success" id="gc-add-item-btn" style="width:100%;">➕ Add New Item</button>';
      body += '<div style="display:flex;gap:6px;">';
      body += '<button type="button" class="ul-cta ul-cta--primary ul-cta--sm" id="gc-import-csv-btn" style="flex:1;">📥 Import CSV</button>';
      body += '<button type="button" class="ul-cta ul-cta--warning ul-cta--sm" id="gc-load-defaults-btn" style="flex:1;">✨ Defaults</button>';
      body += '</div></div></div>';
    }

    // ── CTA button ──
    body += '<button type="button" class="panel-open-full-btn" id="gc-open-btn"><span data-i18n="dashboard.widget.gearCloset.cta">📦 Open Gear Closet</span></button>';

    return window.BaseWidget.container(h + body);
  }

  function applyI18n(rootHtml, locale) {
    if (typeof rootHtml !== 'string' || !rootHtml.length) return rootHtml;
    if (typeof window === 'undefined' || !window.i18nDict) return rootHtml;
    var dict = window.i18nDict;
    return rootHtml.replace(
      /<([a-zA-Z][a-zA-Z0-9]*)([^>]*?)data-i18n="([^"]+)"([^>]*)>([\s\S]*?)<\/\1>/gi,
      function (_m, tag, b, key, a, inner) {
        var value = (dict[key] && (dict[key][locale] || dict[key].en)) || inner || '';
        return '<' + tag + b + a + '>' + value + '</' + tag + '>';
      }
    );
  }

  function detectLocale() {
    if (typeof window === 'undefined') return 'en';
    try {
      var s = window.localStorage && window.localStorage.getItem('td_locale');
      if (s === 'en' || s === 'es') return s;
    } catch (_) {}
    if (typeof navigator !== 'undefined' && navigator && navigator.language) {
      var l = String(navigator.language).slice(0, 2).toLowerCase();
      if (l === 'en' || l === 'es') return l;
    }
    return 'en';
  }

  /** Phase 3 (reactive badge system): re-sync the visible gear count
   *  from the keyed store notification. Targeted DOM update only — no
   *  re-render — so mini/expanded state and button listeners survive. */
  function _syncGearCount(slotEl) {
    if (!slotEl || typeof slotEl.querySelector !== 'function') return;
    var count = 0;
    try {
      if (typeof window !== 'undefined' && window.appDataStore &&
          typeof window.appDataStore.getGearCount === 'function') {
        count = window.appDataStore.getGearCount();
      } else {
        count = readItems().length;
      }
    } catch (_) {}
    var countText = count + ' item' + (count !== 1 ? 's' : '');
    var badge = slotEl.querySelector('[data-bind="gc-count"]');
    if (badge) badge.textContent = countText;
    var mini = slotEl.querySelector('.widget-mini-preview');
    if (mini && mini.children && mini.children.length >= 2) {
      mini.children[1].textContent = countText;
    }
    var statVal = slotEl.querySelector('.gc-stat-tile .gc-stat-val');
    if (statVal) statVal.textContent = String(count);
  }

  function mountGearClosetWidget(slotEl, props) {
    props = props || {};
    if (!slotEl) return;
    var locale = props.locale || detectLocale();
    var items = props.items || readItems();
    var stats = computeStats(items);

    var html = buildWidgetHtml(stats, locale);
    slotEl.innerHTML = applyI18n(html, locale);

    // ── Phase 3 (reactive badge system): reactive gear count ────────
    // When gear changes (closet add/import/delete, optimizer), the store
    // announces 'gear' and we re-sync the visible counts. Subscribed once
    // per slot; unmount detaches.
    if (typeof window !== 'undefined' && window.appDataStore &&
        typeof window.appDataStore.subscribe === 'function' && !slotEl._storeUnsub) {
      try {
        slotEl._storeUnsub = window.appDataStore.subscribe('gear', function () {
          // The empty (0 items) and populated (>0 items) branches render
          // structurally different bodies — a targeted text sync cannot
          // cross that boundary. If the branch the DOM currently shows no
          // longer matches the fresh count, re-mount (re-render + re-wire
          // buttons). The !slotEl._storeUnsub guard above means this does
          // not stack a second subscription; mini state is re-applied below
          // because a re-render wipes the registry's hidden-children attrs.
          var count = 0;
          try {
            if (typeof window !== 'undefined' && window.appDataStore &&
                typeof window.appDataStore.getGearCount === 'function') {
              count = window.appDataStore.getGearCount();
            } else {
              count = readItems().length;
            }
          } catch (_) {}
          var emptyShown = typeof slotEl.querySelector === 'function' && !!slotEl.querySelector('#gc-add-item-btn');
          if ((count === 0) !== emptyShown) {
            var wasMini = slotEl.getAttribute && slotEl.getAttribute('data-widget-state') === 'mini';
            try { mountGearClosetWidget(slotEl, { locale: detectLocale() }); } catch (_) { /* best-effort */ }
            if (wasMini && typeof window !== 'undefined' && window.WidgetRegistry &&
                typeof window.WidgetRegistry.setWidgetState === 'function') {
              try { window.WidgetRegistry.setWidgetState(slotEl, 'mini'); } catch (_) { /* best-effort */ }
            }
            return;
          }
          _syncGearCount(slotEl);
        });
      } catch (_) { /* best-effort */ }
    }

    // Wire CTA button(s)
    function openGearCloset() {
      if (typeof window !== 'undefined' && window.globalRightInspector &&
          typeof window.globalRightInspector.mountPanel === 'function') {
        try { window.globalRightInspector.mountPanel('gear-closet'); } catch (_) {}
      }
    }
    var cta = slotEl.querySelector('#gc-open-btn');
    if (cta && typeof cta.addEventListener === 'function') {
      cta.addEventListener('click', openGearCloset);
    }
    var addBtn = slotEl.querySelector('#gc-add-item-btn');
    if (addBtn && typeof addBtn.addEventListener === 'function') {
      addBtn.addEventListener('click', function () {
        if (typeof window.globalOpenNewItemEditor === 'function') {
          window.globalOpenNewItemEditor();
        } else { openGearCloset(); }
      });
    }
    var importBtn = slotEl.querySelector('#gc-import-csv-btn');
    if (importBtn && typeof importBtn.addEventListener === 'function') {
      importBtn.addEventListener('click', function () {
        if (typeof window.globalOpenImportDialog === 'function') {
          window.globalOpenImportDialog();
        } else { openGearCloset(); }
      });
    }
    var defaultsBtn = slotEl.querySelector('#gc-load-defaults-btn');
    if (defaultsBtn && typeof defaultsBtn.addEventListener === 'function') {
      defaultsBtn.addEventListener('click', function () {
        if (typeof window.globalLoadSampleGearData === 'function') {
          window.globalLoadSampleGearData();
        } else { openGearCloset(); }
      });
    }
  }

  function unmountGearClosetWidget(slotEl) {
    if (slotEl) {
      if (slotEl._storeUnsub && typeof slotEl._storeUnsub === 'function') {
        try { slotEl._storeUnsub(); } catch (_) { /* best-effort */ }
        slotEl._storeUnsub = null;
      }
      slotEl.innerHTML = '';
    }
  }

  if (typeof window !== 'undefined') {
    window.mountGearClosetWidget = mountGearClosetWidget;
    window.unmountGearClosetWidget = unmountGearClosetWidget;
    if (window.WidgetRegistry && typeof window.WidgetRegistry.register === 'function') {
      window.WidgetRegistry.register('GearCloset', {
        mount: mountGearClosetWidget,
        unmount: unmountGearClosetWidget
      });
    }
  }
// PR-R4.5 Slice 1: real ESM module. `window.*` assignments below are a
// compatibility bridge for legacy consumers; the canonical API is the export list.
export { mountGearClosetWidget, unmountGearClosetWidget };
