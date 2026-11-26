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

  // Canonical taxonomy (src/services/GearTaxonomy.mjs) via the window bridge.
  function _tax() {
    try { return (typeof window !== 'undefined' && window.GearTaxonomy) ? window.GearTaxonomy : null; } catch (_) { return null; }
  }

  function getCatIcon(cat) {
    if (!cat) return '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M21 8l-9-5-9 5v8l9 5 9-5V8z"></path><path d="M3 8l9 5 9-5"></path><path d="M12 13v8"></path></svg>';
    var tx = _tax();
    if (tx) {
      if (typeof tx.iconSvg === 'function') {
        var svg = '';
        try { svg = tx.iconSvg(cat); } catch (_) { svg = ''; }
        if (svg) return svg;
      }
      return tx.icon(cat);
    }
    return '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M21 8l-9-5-9 5v8l9 5 9-5V8z"></path><path d="M3 8l9 5 9-5"></path><path d="M12 13v8"></path></svg>';
  }

  function _catLabel(cat) {
    var tx = _tax();
    var raw = tx ? tx.label(cat) : String(cat || '').trim();
    var key = 'gear.category.' + String(raw || '').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');
    return _t(key, raw);
  }

  function _catColor(cat) {
    var tx = _tax();
    if (tx && typeof tx.color === 'function') return tx.color(cat);
    return '#38bdf8';
  }

  function _esc(str) {
    if (typeof str !== 'string') return String(str || '');
    return str.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/'/g, '&#39;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }

  function fmtWeight(g) {
    if (typeof g !== 'number' || !isFinite(g) || g <= 0) return '0 g';
    if (g >= 1000) return (g / 1000).toFixed(1) + 'kg';
    return Math.round(g) + 'g';
  }

  /** The ONE closet owner (src/stores/gearClosetStore.mjs), when it is loaded. */
  function _closetStore() {
    try {
      return (typeof window !== 'undefined' && window.gearClosetStore) ? window.gearClosetStore : null;
    } catch (_) { return null; }
  }

  function readItems() {
    // Read through the store, not a private copy of its rules. It already
    // resolves in-memory → `td_gear_closet` → the mirror → the legacy key, in
    // the precedence every other surface uses; a second implementation here is
    // how this card disagreed with the closet about which list was current.
    try {
      var store = _closetStore();
      if (store && typeof store.read === 'function') {
        // `readVisible` is the store's own answer to "what may be shown": it
        // omits names whose delete is still owed. Falling back to raw storage
        // after a filtered-EMPTY answer would paint exactly the rows the panel
        // has just stopped showing (the tele cell said "104 Items" beside an
        // empty closet — user report).
        var visible = typeof store.readVisible === 'function';
        var owned = visible ? store.readVisible() : store.read();
        if (Array.isArray(owned) && owned.length) return owned;
        if (visible && Array.isArray(owned)) return owned;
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
    // Compiled from the catalog, not by gluing an English 's' on: a Spanish
    // card read "104 items" while every label beside it was translated.
    var countText = count + ' ' + (count === 1
      ? _t('common.item', 'item')
      : _t('common.items', 'items').toLowerCase());

    // No count badge (gc-count) — header has no metaHtml so the span is not rendered.
    // The closet is a library, not a backpack: use one neutral box mark
    // everywhere on this card (header, mini preview, empty state, CTA).
    var boxSvg = '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M21 8l-9-5-9 5v8l9 5 9-5V8z"></path><path d="M3 8l9 5 9-5"></path><path d="M12 13v8"></path></svg>';
    var h = window.BaseWidget.header(boxSvg, _t('dashboard.widget.gearCloset.title', 'Gear Closet'), null, { metaHtml: '', i18nKey: 'widget.title.gearCloset' });

    // Mini-preview (collapsed state) — item count + total weight
    var miniHtml = '<div class="widget-mini-preview" style="gap:8px;">' +
      '<span style="display:inline-flex;align-items:center;justify-content:center;color:var(--accent,#06b6d4);" aria-hidden="true">' + boxSvg + '</span>' +
      '<span style="font-size:11px;font-weight:700;color:var(--text-primary,#f8fafc);">' + countText + '</span>' +
      '<span style="margin-left:auto;font-size:11px;font-weight:800;color:var(--accent,#06b6d4);font-family:\'Sora\',sans-serif;">' + (count > 0 ? fmtWeight(stats.total) : '') + '</span>' +
    '</div>';

    var body = miniHtml;

    if (count > 0) {
      // ── Stats summary (compact 2 tiles) ──
      var totalWt = fmtWeight(stats.total);
      body += '<div class="gc-stats-row">';
      body += '<div class="gc-stat-tile"><span class="gc-stat-val">' + count + '</span><span class="gc-stat-lbl">' + _t('common.items', 'Items') + '</span></div>';
      body += '<div class="gc-stat-tile"><span class="gc-stat-val gc-accent">' + totalWt + '</span><span class="gc-stat-lbl">' + _t('common.total', 'Total') + '</span></div>';
      body += '</div>';

      // ── Weight breakdown (only when mixed types) ──
      var weightKinds = (stats.packWt > 0 ? 1 : 0) + (stats.wornWt > 0 ? 1 : 0) + (stats.consWt > 0 ? 1 : 0);
      if (weightKinds > 1) {
        var totalForPct = Math.max(stats.packWt + stats.wornWt + stats.consWt, 1);
        body += '<div class="gc-weight-bar-wrap">';
        body += '<div class="gc-weight-bar-labels"><span>' + _t('dashboard.widget.gearCloset.weightBreakdown', 'Weight breakdown') + '</span></div>';
        body += '<div class="gc-weight-bar">';
        if (stats.packWt > 0) body += '<div style="width:' + Math.round((stats.packWt / totalForPct) * 100) + '%;background:var(--accent,#06b6d4);" title="' + _t('panel.gearCloset.carry', 'Pack') + ': ' + fmtWeight(stats.packWt) + '"></div>';
        if (stats.wornWt > 0) body += '<div style="width:' + Math.round((stats.wornWt / totalForPct) * 100) + '%;background:var(--accent-purple,#a78bfa);" title="' + _t('panel.gearCloset.worn', 'Worn') + ': ' + fmtWeight(stats.wornWt) + '"></div>';
        if (stats.consWt > 0) body += '<div style="width:' + Math.round((stats.consWt / totalForPct) * 100) + '%;background:var(--warning,#f59e0b);" title="' + _t('panel.gearCloset.consumed', 'Consumable') + ': ' + fmtWeight(stats.consWt) + '"></div>';
        body += '</div>';
        body += '<div class="gc-weight-legend">';
        if (stats.packWt > 0) body += '<span><span style="color:var(--accent,#06b6d4);">●</span> ' + _t('panel.gearCloset.carry', 'Pack') + ' ' + fmtWeight(stats.packWt) + '</span>';
        if (stats.wornWt > 0) body += '<span><span style="color:var(--accent-purple,#a78bfa);">●</span> ' + _t('panel.gearCloset.worn', 'Worn') + ' ' + fmtWeight(stats.wornWt) + '</span>';
        if (stats.consWt > 0) body += '<span><span style="color:var(--warning,#f59e0b);">●</span> ' + _t('panel.gearCloset.consumed', 'Consum.') + ' ' + fmtWeight(stats.consWt) + '</span>';
        body += '</div></div>';
      }

      // ── Category chips (top 4) ──
      // Backpack is the primary carry and should stay visible even when it has
      // fewer items than other categories (often just 1). Prefer top-by-count,
      // but promote Backpack into the visible set when present.
      var topCats = stats.catKeys.slice(0, 4);
      var backpackKey = null;
      for (var bi = 0; bi < stats.catKeys.length; bi++) {
        if (_catLabel(stats.catKeys[bi]) === 'Backpack' || stats.catKeys[bi] === 'Backpack') {
          backpackKey = stats.catKeys[bi];
          break;
        }
      }
      if (backpackKey && topCats.indexOf(backpackKey) === -1) {
        topCats = topCats.slice(0, 3).concat([backpackKey]);
      }
      // Display in canonical category order (Backpack first) rather than count order.
      var tx = _tax();
      var order = (tx && tx.ORDER) ? tx.ORDER : null;
      if (order) {
        var canonLabel = function (name) {
          if (!name) return '';
          if (tx && typeof tx.label === 'function') return tx.label(name);
          return String(name || '');
        };
        topCats.sort(function (a, b) {
          var la = canonLabel(a), lb = canonLabel(b);
          var ia = -1, ib = -1;
          for (var oi = 0; oi < order.length; oi++) {
            if (canonLabel(order[oi]) === la || order[oi] === la || order[oi] === a) { ia = oi; break; }
          }
          for (var oj = 0; oj < order.length; oj++) {
            if (canonLabel(order[oj]) === lb || order[oj] === lb || order[oj] === b) { ib = oj; break; }
          }
          if (ia === -1 && ib === -1) return 0;
          if (ia === -1) return 1;
          if (ib === -1) return -1;
          return ia - ib;
        });
      }
      body += '<div class="gc-cat-chips">';
      for (var j = 0; j < topCats.length; j++) {
        var c = topCats[j];
        var ico = getCatIcon(c);
        var catC = _catColor(c);
        body += '<span class="gc-chip" style="--cat-c:' + _esc(catC) + ';border-left:2px solid ' + _esc(catC) + ';padding-left:6px;">' + ico + ' ' + _esc(_catLabel(c)) + ' <span class="gc-chip-count">' + stats.categories[c] + '</span></span>';
      }
      var extraCount = stats.catKeys.length - topCats.length;
      if (extraCount > 0) {
        body += '<span class="gc-chip gc-chip-more">+' + extraCount + ' ' + _t('common.more', 'more') + '</span>';
      }
      body += '</div>';
    } else {
      // ── Empty state ──
      body += '<div class="gc-empty" style="text-align:center;padding:8px 0 4px;">';
      body += '<div style="width:44px;height:44px;border-radius:50%;background:rgba(6,182,210,0.1);border:1px solid rgba(6,182,210,0.2);display:flex;align-items:center;justify-content:center;color:var(--accent,#06b6d4);margin:0 auto 10px;">' + '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M21 8l-9-5-9 5v8l9 5 9-5V8z"></path><path d="M3 8l9 5 9-5"></path><path d="M12 13v8"></path></svg>' + '</div>';
      body += '<div style="font-size:12px;font-weight:800;color:var(--text-primary,#f8fafc);margin-bottom:3px;" data-i18n="dashboard.widget.gearCloset.emptyTitle">Gear closet is empty</div>';
      body += '<div style="font-size:10px;color:var(--text-secondary,#94a3b8);line-height:1.4;margin-bottom:12px;" data-i18n="dashboard.widget.gearCloset.emptyDesc">Add items to track your pack weight and optimize your loadout for every adventure.</div>';
      body += '<button type="button" class="gc-open-btn" id="gc-open-closet-btn" style="width:100%;padding:8px 12px;border-radius:8px;background:rgba(6,182,210,0.12);border:1px solid rgba(6,182,210,0.3);color:var(--accent,#06b6d4);font-size:11px;font-weight:700;cursor:pointer;font-family:inherit;">' + _t('dashboard.widget.gearCloset.cta', 'Open Gear Closet') + '</button>';
      body += '</div>';
    }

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

  // Localize through the shared globalT seam, else the flat i18nDict (mirrors
  // every sibling widget). The card used to call `_t(...)` without defining it —
  // it worked only when some OTHER include happened to leave a global behind,
  // which is the include-order dependency the house rules forbid, and it is why
  // this file's own test suite died with `_t is not defined`.
  function _t(key, fallback) {
    try {
      if (typeof window !== 'undefined' && typeof window.globalT === 'function') {
        var v = window.globalT(key);
        if (v && v !== key) return v;
      }
      var dict = typeof window !== 'undefined' && window.i18nDict;
      var entry = dict && dict[key];
      if (entry && typeof entry === 'object') {
        return entry[detectLocale()] || entry.en || fallback || key;
      }
    } catch (_) { /* pre-boot / tests — keep the fallback */ }
    return fallback || key;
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
    // Compiled from the catalog, like the builder: gluing an English 's' on
    // made a Spanish card read "104 items" between translated labels.
    var countText = count + ' ' + (count === 1
      ? _t('common.item', 'item')
      : _t('common.items', 'items').toLowerCase());
    var mini = slotEl.querySelector('.widget-mini-preview');
    if (mini && mini.children && mini.children.length >= 2) {
      mini.children[1].textContent = countText;
    }
    var statVal = slotEl.querySelector('.gc-stat-tile .gc-stat-val');
    if (statVal) statVal.textContent = String(count);
  }

  /** One reaction to "the closet changed", whatever announced it. The plugin
   *  bus and the store's own DOM event both land here, so the card cannot
   *  answer one announcement and ignore the other — which is how its mini
   *  preview sat at "0 items" beside a telemetry strip reading "104 Items"
   *  (user report): a background server resolve writes through the store,
   *  which announces on the DOM, and this card only listened to the bus. */
  function _applyClosetChange(slotEl) {
    if (!slotEl || !slotEl._gcMounted) return;
    var count = 0;
    try {
      if (typeof window !== 'undefined' && window.appDataStore &&
          typeof window.appDataStore.getGearCount === 'function') {
        count = window.appDataStore.getGearCount();
      } else {
        count = readItems().length;
      }
    } catch (_) {}
    var emptyShown = typeof slotEl.querySelector === 'function' && !!slotEl.querySelector('#gc-open-closet-btn');
    if ((count === 0) !== emptyShown) {
      _rerender(slotEl);
      return;
    }
    _syncGearCount(slotEl);
  }

  /** Re-render this slot in place, preserving its mini/expanded state. The
   *  empty and populated bodies are structurally different, so a data arrival
   *  crosses a branch boundary a text sync cannot: re-mount is the honest path
   *  (and the one the store subscription already used). */
  function _rerender(slotEl) {
    if (!slotEl || !slotEl._gcMounted) return;
    var wasMini = slotEl.getAttribute && slotEl.getAttribute('data-widget-state') === 'mini';
    try { mountGearClosetWidget(slotEl, { locale: detectLocale() }); } catch (_) { /* best-effort */ }
    if (wasMini && typeof window !== 'undefined' && window.WidgetRegistry &&
        typeof window.WidgetRegistry.setWidgetState === 'function') {
      try { window.WidgetRegistry.setWidgetState(slotEl, 'mini'); } catch (_) { /* best-effort */ }
    }
  }

  function mountGearClosetWidget(slotEl, props) {
    props = props || {};
    if (!slotEl) return;
    slotEl._gcMounted = true;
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
          // cross that boundary, so the shared handler re-mounts when the
          // branch it shows no longer matches the fresh count.
          _applyClosetChange(slotEl);
        });
      } catch (_) { /* best-effort */ }
    }

    // The closet's OWN announcement. `gearClosetStore.write()` fires
    // `td:gear-closet-changed` on the DOM as well as on the plugin bus, and a
    // background server resolve reaches the card only through the store — so
    // without this listener the card kept the count it painted at mount.
    if (typeof window !== 'undefined' && typeof window.addEventListener === 'function'
        && !slotEl._closetEvtUnsub) {
      try {
        var onClosetChange = function () { _applyClosetChange(slotEl); };
        window.addEventListener('td:gear-closet-changed', onClosetChange);
        slotEl._closetEvtUnsub = function () {
          try { window.removeEventListener('td:gear-closet-changed', onClosetChange); } catch (_) {}
        };
      } catch (_) { /* best-effort */ }
    }

    // The SERVER is the authority for the closet; the local pair is only the
    // device copy, written when some surface asks for it. Every other surface
    // asks on mount — the gear panel fetches `getGearLibraryFull`, the designer
    // reconciles — while this card read the copy and stopped there. So the
    // first thing a signed-in user saw was "Gear closet is empty" beside a
    // closet that had items, until opening the panel wrote the copy (user
    // report). Ask through the store owner: it dedupes an in-flight read, drops
    // tombstoned rows, and writes through the single writer, which announces
    // the change that repaints this card.
    if (!(items && items.length)) {
      try {
        var store = _closetStore();
        if (store && typeof store.refresh === 'function') {
          // A failed read is UNKNOWN, not zero (user report): the telemetry
          // strip beside this card keeps reporting the last-known count, so
          // leaving the mini preview at "0 items" after a network failure made
          // the two surfaces contradict each other. Fall back to the store's
          // count instead of claiming the closet is empty.
          // A REFRESH THAT CHANGES NOTHING MUST NOT RE-RENDER. `refresh()`
          // answers true whenever it wrote the server's list through the store,
          // and an EMPTY closet is a successful answer too — so re-rendering on
          // `ok` alone re-mounted this card into the same empty branch, which
          // fired the same read again: a self-feeding cycle that issued ~100
          // `getGearLibraryFull` requests in a burst and tripped the 300/min
          // RPC limit (429, user report 2026-11-13). The card is ALREADY
          // showing its empty branch, so only a closet with rows to paint is
          // worth a re-mount; anything else is a count sync.
          Promise.resolve(store.refresh()).then(function (ok) {
            if (ok && readItems().length) { _rerender(slotEl); return; }
            _syncGearCount(slotEl);
          }).catch(function () { _syncGearCount(slotEl); });
        }
      } catch (_) { /* best-effort */ }
    }

    // Wire the empty-state CTA (the single "Open Gear Closet" button;
    // the three button-per-action CTAs were consolidated into the panel).
    var openBtn = slotEl.querySelector('#gc-open-closet-btn');
    if (openBtn && typeof openBtn.addEventListener === 'function') {
      openBtn.addEventListener('click', function () {
        if (typeof window !== 'undefined' && window.globalRightInspector &&
            typeof window.globalRightInspector.mountPanel === 'function') {
          try { window.globalRightInspector.mountPanel('gear-closet'); } catch (_) {}
        }
      });
    }
  }

  function unmountGearClosetWidget(slotEl) {
    if (slotEl) {
      slotEl._gcMounted = false;
      if (slotEl._storeUnsub && typeof slotEl._storeUnsub === 'function') {
        try { slotEl._storeUnsub(); } catch (_) { /* best-effort */ }
        slotEl._storeUnsub = null;
      }
      if (slotEl._closetEvtUnsub && typeof slotEl._closetEvtUnsub === 'function') {
        try { slotEl._closetEvtUnsub(); } catch (_) { /* best-effort */ }
        slotEl._closetEvtUnsub = null;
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
