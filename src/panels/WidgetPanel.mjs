/**
 * WidgetPanel — P5.4 / P.1+ PR-N — inspector-slot adapter for Widget Gallery.
 * ===========================================================================
 * Visual pass following Widget Panel & UIKit design tokens:
 *   - Sora headings (font-weight: 800) & Inter body text
 *   - Glassmorphic widget cards with category gradient avatars
 *   - Mini stats: Active Widgets, Available Catalogue
 *   - Subpanel Inspector Overlay on Card Click (globalRightInspector.openSubPanel)
 *
 * NO `import` statements — GAS include-pipeline gotcha.
 * Tests: src/shell/shell.tests.js, src/panels/panel-content.tests.js
 */

var WIDGET_PANEL_ID = 'widgets';

(function () {
  'use strict';

  function _esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  // i18n helper (mirrors WidgetsPanel.html's _s contract): route through
  // window._sharedPanel.t with an English fallback so the condensed panel
  // picks up the active locale when the shared helper is loaded.
  function _t(key, fallback) {
    return (typeof window !== 'undefined' && window._sharedPanel &&
            typeof window._sharedPanel.t === 'function')
      ? window._sharedPanel.t(key, fallback)
      : fallback;
  }

  // ── C2: Delegate ALL persistence to the shared __wg API ────────────
  // widget-persistence.mjs sets window.__wg (loadVis, saveVis, softToggle,
  // syncDashboard, etc.) and window.__wgSort. This panel no longer reads
  // localStorage directly — it goes through __wg so the full gallery and
  // condensed panel share one source of truth.
  //
  // Fallback: if __wg hasn't loaded yet (race condition), read
  // td_widget_visibility directly. The condensed panel will catch up
  // once the full gallery mounts.

  /** Return the canonical visibility map. */
  function _getVis() {
    try {
      if (typeof window !== 'undefined' && window.__wg &&
          typeof window.__wg.loadVis === 'function') {
        return window.__wg.loadVis();
      }
    } catch (_) {}
    // PR-R3.1: prefer the canonical WidgetPersistence adapter before the
    // raw localStorage read (same key __wg uses).
    try {
      if (typeof window !== 'undefined' && window.WidgetPersistence &&
          typeof window.WidgetPersistence.load === 'function') {
        return window.WidgetPersistence.load();
      }
    } catch (_) {}
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        var raw = window.localStorage.getItem('td_widget_visibility');
        return raw ? JSON.parse(raw) : {};
      }
    } catch (_) {}
    return {};
  }

  /** Delegate category labels to the shared catalogue module. */
  var _CAT_LABELS = (typeof window !== 'undefined' && window.__WIDGET_CAT_LABELS)
    ? window.__WIDGET_CAT_LABELS
    : {};

  /** Build a flat active-catalogue snapshot from the shared catalogue. */
  function _buildCatalogue() {
    var shared = (typeof window !== 'undefined' && window.__WIDGETS_CATALOGUE)
      ? window.__WIDGETS_CATALOGUE : [];
    var vis = _getVis();
    var cat = [];
    for (var i = 0; i < shared.length; i++) {
      var w = shared[i];
      var active = vis.hasOwnProperty(w.id) ? !!vis[w.id]
        : !w.hideDefault;
      cat.push({
        id: w.id,
        emoji: w.icon,
        name: (function(){ try{ if(typeof window!=='undefined'&&window.globalT&&w&&w.id){ var k='widget.catalogue.'+w.id; var v=window.globalT(k); if(v&&v!==k) return v; } }catch(_){} return w.label; })(),
        categoryId: w.category || '',
        category: _CAT_LABELS[w.category] || w.category || '',
        type: w.type,
        desc: w.desc,
        active: active,
        bg: w.accent,
        pluginId: w.pluginId || null,
        tier: w.tier || 'basic',
        galleryFeatured: w.galleryFeatured === true
      });
    }
    return cat;
  }

  /** Return catalogue items whose owning plugin is enabled. */
  function _getEnabledCatalogue(catalogue) {
    return catalogue.filter(function (w) {
      if (!w.pluginId) return true;
      try {
        // Use the same tier + preference gate as the full gallery whenever
        // the shared persistence module is available. The localStorage
        // fallback keeps early boot resilient but is not the authority.
        if (typeof window !== 'undefined' && window.__wg &&
            typeof window.__wg.pluginEnabled === 'function') {
          return window.__wg.pluginEnabled(w.pluginId);
        }
        return localStorage.getItem('plugin_' + w.pluginId) !== 'false';
      } catch (_) { return true; }
    });
  }

  /** True when the item cannot be enabled in the current account state. */
  function _isLockedWidget(wObj) {
    if (!wObj) return false;
    // Keep the tier gate fail-closed during the brief boot window before
    // widget-persistence.mjs exposes __wg.
    if (wObj.tier === 'pro' &&
        (typeof window === 'undefined' || !window.__wg ||
         typeof window.__wg.isLocked !== 'function')) {
      return true;
    }
    if (typeof window === 'undefined' || !window.__wg) return false;
    if (typeof window.__wg.isLocked === 'function' && window.__wg.isLocked(wObj)) return true;
    return typeof window.__wg.isPluginUnavailable === 'function' &&
      window.__wg.isPluginUnavailable(wObj);
  }

  /** Toggle a widget and sync to dashboard via shared __wg API. */
  function _toggleWidget(wObj) {
    // Pro-tier and unavailable-plugin widgets stay discoverable but cannot
    // be enabled from the condensed panel.
    if (_isLockedWidget(wObj)) return;
    try {
      if (typeof window !== 'undefined' && window.__wg &&
          typeof window.__wg.softToggle === 'function') {
        // softToggle(container, widgetId) — null container = no DOM update
        // needed here (the condensed list re-renders via refresh()).
        window.__wg.softToggle(null, wObj.id);
        wObj.active = !wObj.active;
        return;
      }
      // Fallback — canonical adapter write (or raw localStorage) + dashboard sync
      wObj.active = !wObj.active;
      var vis = _getVis();
      vis[wObj.id] = wObj.active;
      try {
        if (typeof window !== 'undefined' && window.WidgetPersistence &&
            typeof window.WidgetPersistence.save === 'function') {
          window.WidgetPersistence.save(vis);
        } else if (typeof window !== 'undefined' && window.localStorage) {
          window.localStorage.setItem('td_widget_visibility', JSON.stringify(vis));
        }
      } catch (_) {}
      if (typeof window !== 'undefined' &&
          typeof window.globalArrangeDashboardWidgets === 'function') {
        window.globalArrangeDashboardWidgets();
      }
    } catch (_) {}
  }

  function _openWidgetDetailSubpanel(wObj) {
    if (!wObj) return;
    var title = wObj.name;
    var ico = wObj.emoji || '🧩';

    // C3: icon background set via CSS custom property — no hardcoded color
    var detailHtml = '<div class="wg-detail-root">'
      + '<div class="wg-detail-header">'
      +   '<div class="wg-detail-header-row">'
      +     '<div class="wp-item-icon wp-item-icon--lg" style="--icon-bg:' + _esc(wObj.bg) + '">' + ico + '</div>'
      +     '<div>'
      +       '<div class="wg-detail-title">' + _esc(wObj.name) + '</div>'
      +       '<div class="wg-detail-meta">🧩 ' + _esc(wObj.category) + ' Widget (' + _esc(wObj.type || 'grid') + ')</div>'
      +     '</div>'
      +   '</div>'
      + '</div>'
      + '<div class="wg-detail-body">'
      +   '<p>' + _esc(wObj.desc) + '</p>'
      + '</div>'
      + '<div class="wg-detail-footer">'
      +   '<div class="wg-detail-footer-row">'
      +     '<span class="wg-detail-badge ' + (wObj.active ? 'wg-detail-badge--active' : '') + '">' + (wObj.active ? '🟢 Active' : '⚪ Hidden') + '</span>'
      +     '<span class="wg-detail-badge wg-detail-badge--type">' + _esc(wObj.type || 'grid') + '</span>'
      +   '</div>'
      + '</div>'
      + '</div>';

    var res = null;
    if (typeof window !== 'undefined' && window.globalRightInspector && typeof window.globalRightInspector.openSubPanel === 'function') {
      res = window.globalRightInspector.openSubPanel('widget-detail', {
        title: title,
        icon: ico,
        props: { html: detailHtml }
      });
    }

    if (!res && typeof document !== 'undefined') {
      var existingModal = document.getElementById('wg-inspect-modal');
      if (existingModal && existingModal.parentNode) existingModal.parentNode.removeChild(existingModal);

      var modal = document.createElement('div');
      modal.id = 'wg-inspect-modal';
      modal.className = 'wg-inspect-modal';
      modal.innerHTML = '<div class="wg-inspect-modal-inner">'
        + detailHtml
        + '<button type="button" id="wg-modal-close-btn" class="wg-inspect-modal-close" aria-label="' + _esc(_t('common.close', 'Close')) + '">✕</button>'
        + '</div>';
      document.body.appendChild(modal);

      var closeBtn = modal.querySelector('#wg-modal-close-btn');
      if (closeBtn) closeBtn.onclick = function() { modal.remove(); };
      modal.onclick = function(e) { if (e.target === modal) modal.remove(); };
    }
  }

  function _buildCondensedHtml(props) {
    var catalogue = _buildCatalogue();
    var enabledCat = _getEnabledCatalogue(catalogue);
    // Widgets from disabled plugins are hidden from the gallery entirely.
    // Pro-tier widgets whose plugin IS enabled still render (locked) below.
    var discoverableCat = enabledCat;
    var activeCount = enabledCat.filter(function(w){ return w.active; }).length;
    var totalCount = discoverableCat.length;

    // Count categories represented by this catalogue, not every label in
    // the shared dictionary (which also contains the synthetic "all" chip).
    // This keeps the condensed summary honest when a deployment exposes a
    // smaller or filtered catalogue.
    var categoryIds = {};
    discoverableCat.forEach(function (item) {
      if (item.categoryId || item.category) {
        categoryIds[item.categoryId || item.category] = true;
      }
    });
    var catCount = Object.keys(categoryIds).length;

    // Keep the compact summary useful: active widgets first, then locked
    // discovery items. This guarantees unavailable Pro widgets are visible
    // without turning the condensed panel into the full gallery.
    var featured = enabledCat.slice(0, 2);
    // Keep important dashboard surfaces discoverable in the compact preview
    // even when they are not among the first active catalogue entries. The
    // full gallery remains exhaustive; this flag only controls which items
    // receive one of the five compact highlight slots.
    var priorityItems = discoverableCat.filter(function (item) {
      return item.galleryFeatured === true && featured.indexOf(item) === -1;
    });
    // Locked items are now Pro-tier widgets with an ENABLED plugin
    // (disabled-plugin widgets were filtered out above).
    var lockedItems = discoverableCat.filter(function (item) {
      return _isLockedWidget(item) && featured.indexOf(item) === -1 && priorityItems.indexOf(item) === -1;
    });
    featured = featured.concat(priorityItems).concat(lockedItems);
    // Preserve the compact five-item contract while ensuring priority items
    // win over generic locked discovery entries.
    featured = featured.slice(0, 5);

    // ── Canonical condensed view — matches panel-condensed-* pattern ──
    // The compact list is a preview, not the full catalogue. Say so
    // explicitly instead of making the top-level totals look like row count.
    var activeLabel = _t('widget.gallery.active', 'Active');
    var catalogueLabel = _t('widget.gallery.catalogue', 'Catalogue');
    var categoriesLabel = _t('widget.gallery.categoriesLabel', 'Categories');
    var featuredTitle = _t('widget.gallery.featuredHighlights', 'Featured highlights · {shown} of {total}')
      .replace('{shown}', String(featured.length)).replace('{total}', String(totalCount));
    var summary = _t('widget.gallery.summary', '🟢 {active} active · {total} total widgets')
      .replace('{active}', String(activeCount)).replace('{total}', String(totalCount));
    var html = '<div class="sheet-condensed">' +
      '<div class="panel-data-status wp-data-status" role="status" aria-live="polite">' + _esc(_t('panel.widgets.offlineReady', 'Widget gallery available offline on this device')) + '</div>' +
      '<div class="panel-condensed panel-hero-tint--slate">' +
        '<div class="panel-condensed-header">' +
          '<div class="panel-condensed-emoji wp-condensed-emoji">' + (typeof window !== 'undefined' && window.__renderPanelIcon ? window.__renderPanelIcon('widgets', '🧩') : '🧩') + '</div>' +
          '<div class="panel-condensed-header-body">' +
            '<div class="panel-condensed-title">' + _esc(_t('shell.sheet.title.widgets', 'Widget Gallery')) + '</div>' +
            '<div class="panel-condensed-sub">' + _esc(summary) + '</div>' +
          '</div>' +
        '</div>' +
        '<div class="panel-mini-stats">' +
          '<div class="panel-mini-stat"><div class="v v--accent">' + activeCount + '</div><div class="l">' + _esc(activeLabel) + '</div></div>' +
          '<div class="panel-mini-stat"><div class="v">' + totalCount + '</div><div class="l">' + _esc(catalogueLabel) + '</div></div>' +
          '<div class="panel-mini-stat"><div class="v v--warning">' + catCount + '</div><div class="l">' + _esc(categoriesLabel) + '</div></div>' +
        '</div>' +
        '<div class="panel-featured">' +
          '<div class="panel-featured-title">' + _esc(featuredTitle) + '</div>';
    for (var i = 0; i < featured.length; i++) {
      var w = featured[i];
      var realIdx = catalogue.findIndex(function(item){ return item.id === w.id; });
      var wLocked = _isLockedWidget(w);
      // Locked items in the condensed list are ALWAYS Pro-tier widgets with
      // an ENABLED plugin (disabled-plugin widgets were filtered out above,
      // and _isPluginUnavailable is purely the plugin-disabled gate) — so
      // the lock is a Pro-tier gate, never a missing plugin. Label the badge
      // "Pro" (same as the full gallery) instead of the plugin name, which
      // would wrongly imply the owning plugin is disabled.
      var lockLabel = _t('widget.gallery.proHint', 'Advanced feature — upgrade to enable');
      html += '<div class="panel-featured-item wg-item-clickable' + (wLocked ? ' is-pro-locked' : '') + '" data-wg-idx="' + realIdx + '" tabindex="0" role="button" aria-label="' + _esc(w.name) + '" title="' + (wLocked ? lockLabel : '') + '">' +
        '<div class="panel-featured-ico" style="background:' + _esc(w.bg) + '22;border-color:' + _esc(w.bg) + '55">' + w.emoji + '</div>' +
        '<div class="panel-featured-body">' +
          '<div class="panel-featured-name">' + _esc(w.name) + (wLocked ? '<span class="wg-pro-badge">🔒 ' + _t('widget.gallery.pro', 'Pro') + '</span>' : '') + '</div>' +
          '<div class="panel-featured-cat">' + _esc(w.category) + ' · ' + _esc(w.type) + '</div>' +
        '</div>' +
        '<span class="panel-featured-dist">' + (w.active ? '🟢' : (wLocked ? '🔒' : '⚪')) + '</span>' +
      '</div>';
    }
    var openFull = _t('widget.gallery.openFull', 'Open Full Widget Gallery ({count})').replace('{count}', String(totalCount));
    html += '</div>' +
      '<button type="button" class="panel-open-full-btn" id="widget-panel-open-full"><span class="panel-condensed-open-full-ico" aria-hidden="true">⛶</span> ' + _esc(openFull) + '</button>' +
    '</div>' +
    '</div>';

    return html;
  }

  function mount(slotEl, props) {
    if (typeof console !== 'undefined' && window.__tdDiagPanel === true) {
      globalThis._Logger?.info('[WidgetPanel.mount] called', {
        slotElExists: !!slotEl,
        slotElTag: slotEl && slotEl.tagName,
        slotElId: slotEl && slotEl.id,
        slotElParentTag: slotEl && slotEl.parentNode && slotEl.parentNode.tagName,
        slotElParentClass: slotEl && slotEl.parentNode && slotEl.parentNode.className,
        catalogueLength: (window.__WIDGETS_CATALOGUE || []).length,
        catalogueIsArray: Array.isArray(window.__WIDGETS_CATALOGUE),
        renderGalleryFnExists: typeof window.globalRenderWidgetGallery === 'function'
      });
    }
    if (!slotEl) return;
    if (!props) props = {};

    var html = _buildCondensedHtml(props) + '<div class="sheet-full-only"><div id="widget-panel-full-body" class="wp-full-body"></div></div>';
    slotEl.innerHTML = html;

    var cta = slotEl.querySelector('#widget-panel-open-full');
    if (cta) {
      cta.addEventListener('click', function () {
        var wrapper = slotEl.closest('.rail-sheet-wrapper');
        if (wrapper) wrapper.classList.add('fullscreen');
      });
    }

    // ── Overflow (⋯) menu wiring ──────────────────────────────
    var ovWrap = slotEl.querySelector('#wp-overflow-wrap');
    if (ovWrap) {
      var ovBtn = slotEl.querySelector('#wp-overflow-btn');
      var ovPopover = slotEl.querySelector('#wp-overflow-popover');
      if (ovBtn && ovPopover) {
        ovBtn.addEventListener('click', function (e) {
          e.stopPropagation();
          var isOpen = !ovPopover.hidden;
          ovPopover.hidden = isOpen;
        });
        document.addEventListener('click', function closePopover(e) {
          if (ovPopover.hidden) return;
          if (!ovWrap.contains(e.target)) ovPopover.hidden = true;
        });

        // Refresh button
        var refreshBtn = slotEl.querySelector('#wp-refresh-btn');
        if (refreshBtn) {
          refreshBtn.addEventListener('click', function (e) {
            e.stopPropagation();
            ovPopover.hidden = true;
            mount(slotEl, props);
          });
        }
      }
    }

    // C2: use the same catalogue instance the list was built from
    var catalogue = _buildCatalogue();
    var clickables = slotEl.querySelectorAll('.wg-item-clickable');
    for (var c = 0; c < clickables.length; c++) {
      (function (item) {
        item.addEventListener('click', function () {
          var idx = parseInt(item.getAttribute('data-wg-idx'), 10);
          if (!isNaN(idx) && catalogue[idx]) {
            _openWidgetDetailSubpanel(catalogue[idx]);
          }
        });
      })(clickables[c]);
    }

    var fullSlot = slotEl.querySelector('#widget-panel-full-body');
    if (fullSlot && typeof window.globalRenderWidgetGallery === 'function') {
      // No hard-coded view/category here — the gallery resolves the
      // persisted (or default) view/group-by/category itself.
      window.globalRenderWidgetGallery(fullSlot, {});
    }
  }

  var WidgetPanel = {
    mount: mount,
    unmount: function () {},
    refresh: mount,
    getContent: function (props) { return _buildCondensedHtml(props); }
  };

  if (typeof window !== 'undefined') {
    window.WidgetPanel = WidgetPanel;

    // ── P5.1 — Self-register with the inspector slot so the sidebar rail
    // opening "Widgets" actually mounts this panel. Without this call,
    // InspectorSlot.mountPanel('widgets') logs "panel not registered" and
    // returns false — the sidebar click silently does nothing.
    //
    // Load-order handling: the IIFE in this file is inlined into a
    // <script type="module"> block. If InspectorSlot.mjs's `globalRightInspector`
    // singleton export evaluates LATER in the same block, window doesn't
    // have it yet on the synchronous registerIfReady call below.
    //
    // We attempt the immediate registration; if that fails (InspectorSlot
    // singleton not yet on window), we queue a DOMContentLoaded retry that
    // re-runs the same registration step. registerIfReady itself also retries
    // on a `panelLoader` returning null (defense-in-depth: either InspectorSlot
    // or the panel object can race-load after IIFE-time).
    // P5.12 — Pending-registration queue strategy. The canonical flow:
    //   1. globalRightInspector IS on window (InspectorSlot loaded first):
    //      register immediately via registerIfReady.
    //   2. globalRightInspector NOT on window (panel loaded first OR
    //      InspectorSlot is still a <script type="module"> being parsed,
    //      so document.readyState is already 'interactive'/'complete' and
    //      a DOMContentLoaded retry would NEVER fire): enqueue
    //      {id, loader} on window.__pendingRegistrations. InspectorSlot's
    //      P5.12 block drains the queue at the end of its module evaluation.
    //   3. document.readyState is still 'loading' (classic <script> order)
    //      AND InspectorSlot isn't yet live: add a DOMContentLoaded retry
    //      that calls _wgTryRegister once the event fires.
    function _wgPanelLoader() { return window.WidgetPanel; }
    // P5.18 — _wgTryRegister now returns a boolean so the P5.16 polling
    // correctly clears itself the moment registration succeeds (sync call,
    // pending-queue push, OR already queued). Without this explicit return
    // value, `if (_wgTryRegister())` was always falsy (the function ended
    // with bare `return;` returning undefined) → the polling spun for 6s
    // and emitted the spurious `[WidgetPanel] failed to register` warning
    // AFTER the first sync registration had already succeeded.
    function _wgTryRegister() {
      if (window.globalRightInspector &&
          typeof window.globalRightInspector.registerIfReady === 'function') {
        window.globalRightInspector.registerIfReady('widgets', _wgPanelLoader);
        return true;  // sync registration attempt made (success or idempotent no-op)
      }
      if (typeof window !== 'undefined') {
        window.__pendingRegistrations = window.__pendingRegistrations || [];
        var _wgExists = false;
        for (var _wgi = 0; _wgi < window.__pendingRegistrations.length; _wgi++) {
          if (window.__pendingRegistrations[_wgi] && window.__pendingRegistrations[_wgi].id === 'widgets') {
            _wgExists = true;
            break;
          }
        }
        if (!_wgExists) {
          window.__pendingRegistrations.push({ id: 'widgets', loader: _wgPanelLoader });
        }
        return true;  // either newly queued OR already queued → "I tried" success
      }
      return false;  // no window → true failure (rare; only in test envs)
    }
    _wgTryRegister();
    if (typeof document !== 'undefined') {
      if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', _wgTryRegister);
      } else if (window.globalRightInspector &&
                 typeof window.globalRightInspector.registerIfReady === 'function') {
        // InspectorSlot is live + past-loading: no DOMContentLoaded ever
        // fires; the queue+immediate re-call above is all we get.
        _wgTryRegister();
      }
    }

    // P5.16 — Polling fallback for the load-order case that beats BOTH
    // the pending-queue/drain (P5.12) AND the DOMContentLoaded retry: the
    // document is already past 'loading' AND InspectorSlot hasn't yet
    // exported `globalRightInspector` to window. In that residual case
    // neither pending-queue push gets drained nor DOMContentLoaded ever
    // fires, leaving the widgets panel unregistered. The polling loop
    // self-clears the moment `_wgTryRegister` succeeds (its internal
    // deduplication keeps subsequent calls idempotent), and on the
    // ceiling (30 attempts × 200ms = 6s) it console.warns loudly so the
    // user sees a real diagnostic instead of a silent failure. Costs
    // nothing once registration succeeds — clearInterval runs on the
    // first success call.
    var _wgAttempts = 0;
    var _wgMaxAttempts = 30;
    var _wgInterval = setInterval(function () {
      if (_wgTryRegister()) {
        clearInterval(_wgInterval);
        return;
      }
      _wgAttempts++;
      if (_wgAttempts >= _wgMaxAttempts) {
        clearInterval(_wgInterval);
        if (typeof console !== 'undefined') {
          console.warn('[WidgetPanel] failed to register after '
            + _wgMaxAttempts + ' attempts ('
            + (Math.round(_wgMaxAttempts * 200 / 100) / 10)
            + 's) — sidebar "Widgets" click will not open the panel. '
            + 'Window has globalRightInspector=' + (typeof window.globalRightInspector)
            + ' globalRightInspector.registerIfReady='
            + (typeof (window.globalRightInspector && window.globalRightInspector.registerIfReady))
            + ' window.WidgetPanel=' + (typeof window.WidgetPanel) + '.');
        }
      }
    }, 200);
  }
})();
