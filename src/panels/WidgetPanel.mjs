/**
 * WidgetPanel — P5.4 / P.1+ PR-N — inspector-slot adapter for Widget Gallery.
 * ===========================================================================
 * Visual pass following Widget Panel & UIKit design tokens:
 *   - Outfit headings (font-weight: 800) & Inter body text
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

  var WIDGET_CATALOGUE = [];
  var _WIDGETS_MAP = {};
  var _CAT_LABELS = {
    'cond': 'Weather',
    'activity': 'Activity',
    'gear': 'Gear & Crew',
    'trip': 'Trip',
    'system': 'System'
  };

  function _initCatalogue() {
    var shared = (typeof window !== 'undefined' && window.__WIDGETS_CATALOGUE) ? window.__WIDGETS_CATALOGUE : [];
    if (shared.length === 0) return;
    WIDGET_CATALOGUE.length = 0;
    _WIDGETS_MAP = {};
    shared.forEach(function (w) {
      _WIDGETS_MAP[w.id] = w;
      var active = _computeActive(w.id, w.hideDefault);
      WIDGET_CATALOGUE.push({
        id: w.id,
        emoji: w.icon,
        name: w.label,
        category: _CAT_LABELS[w.category] || w.category,
        type: w.type,
        desc: w.desc,
        active: active,
        bg: w.accent,
        pluginId: w.pluginId || null
      });
    });
  }

  function _computeActive(widgetId, hideDefault) {
    try {
      if (typeof window === 'undefined' || !window.localStorage) return !hideDefault;
      var raw = window.localStorage.getItem('td_widget_visibility');
      var vis = raw ? JSON.parse(raw) : {};
      if (vis.hasOwnProperty(widgetId)) return !!vis[widgetId];
      return !hideDefault;
    } catch (_) { return true; }
  }

  // ── Load / Save visibility state ───────────────────────────────
  function _visKeys(widgetId) {
    return [widgetId];
  }

  function _initVisibilityFromStorage() {
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        var raw = window.localStorage.getItem('td_widget_visibility');
        if (raw) {
          var vis = JSON.parse(raw) || {};
          WIDGET_CATALOGUE.forEach(function (w) {
            var keys = _visKeys(w.id);
            for (var i = 0; i < keys.length; i++) {
              if (vis.hasOwnProperty(keys[i])) {
                w.active = !!vis[keys[i]];
                break;
              }
            }
          });
        }
      }
    } catch (_) {}
  }

  function _saveVisibility() {
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        var vis = {};
        WIDGET_CATALOGUE.forEach(function (w) {
          var keys = _visKeys(w.id);
          for (var i = 0; i < keys.length; i++) {
            vis[keys[i]] = !!w.active;
          }
        });
        window.localStorage.setItem('td_widget_visibility', JSON.stringify(vis));
      }
    } catch (_) {}
  }

  function _applyVisibilityToDashboard() {
    if (typeof window !== 'undefined' && typeof window.globalArrangeDashboardWidgets === 'function') {
      window.globalArrangeDashboardWidgets();
    }
  }

  // ── Return only catalogue items whose owning plugin is enabled ────
  function _getEnabledCatalogue() {
    return WIDGET_CATALOGUE.filter(function (w) {
      if (!w.pluginId) return true;
      try {
        return localStorage.getItem('plugin_' + w.pluginId) !== 'false';
      } catch (_) { return true; }
    });
  }

  function _openWidgetDetailSubpanel(wObj) {
    if (!wObj) return;
    var title = wObj.name;
    var ico = wObj.emoji || '🧩';

    var detailHtml = '<div class="wg-detail-root">'
      + '<div class="wg-detail-header">'
      +   '<div class="wg-detail-header-row">'
      +     '<div class="wp-item-icon wp-item-icon--lg" style="background:' + _esc(wObj.bg) + '">' + ico + '</div>'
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
        + '<button type="button" id="wg-modal-close-btn" class="wg-inspect-modal-close" aria-label="Close">✕</button>'
        + '</div>';
      document.body.appendChild(modal);

      var closeBtn = modal.querySelector('#wg-modal-close-btn');
      if (closeBtn) closeBtn.onclick = function() { modal.remove(); };
      modal.onclick = function(e) { if (e.target === modal) modal.remove(); };
    }
  }

  function _buildCondensedHtml(props) {
    _initCatalogue();
    var enabledCat = _getEnabledCatalogue();
    var activeCount = enabledCat.filter(function(w){ return w.active; }).length;
    var totalCount = enabledCat.length;

    var html = '<div class="sheet-condensed wp-sheet">';
    html += '<div class="wp-header">'
      + '<div class="wp-header-icon">🧩</div>'
      + '<div class="wp-header-title">Widget Gallery</div>'
      + '<div class="wp-header-sub">Dashboard widgets & floating interactive cards</div>'
      + '</div>';

    // Mini Stats
    html += '<div class="wp-mini-stats"><div class="wp-mini-stat">'
      + '<div class="wp-mini-stat-value">' + activeCount + '</div>'
      + '<div class="wp-mini-stat-label">Active</div>'
      + '</div><div class="wp-mini-stat">'
      + '<div class="wp-mini-stat-value wp-mini-stat-value--accent">' + totalCount + '</div>'
      + '<div class="wp-mini-stat-label">Available</div>'
      + '</div><div class="wp-mini-stat">'
      + '<div class="wp-mini-stat-value wp-mini-stat-value--success">6</div>'
      + '<div class="wp-mini-stat-label">Categories</div>'
      + '</div></div>';

    // Widget list
    html += '<div class="wp-list-section"><div class="wp-list-title">Active Widgets</div>'
      + '<div class="wp-list">';
    for (var i = 0; i < Math.min(enabledCat.length, 5); i++) {
      var w = enabledCat[i];
      var realIdx = WIDGET_CATALOGUE.findIndex(function(item){ return item.id === w.id; });
      html += '<div class="wp-list-item wg-item-clickable" data-wg-idx="' + realIdx + '" tabindex="0" role="button" aria-label="' + _esc(w.name) + '">'
        + '<div class="wp-item-icon" style="background:' + _esc(w.bg) + '">' + w.emoji + '</div>'
        + '<div class="wp-item-body">'
        +   '<div class="wp-item-name">' + _esc(w.name) + '</div>'
        +   '<div class="wp-item-desc">' + _esc(w.desc) + '</div>'
        + '</div>'
        + '<span class="wp-item-status ' + (w.active ? 'wp-item-status--active' : 'wp-item-status--hidden') + '">' + (w.active ? '🟢 Active' : '⚪ Hidden') + '</span>'
        + '</div>';
    }
    html += '</div></div>';

    html += '<button type="button" class="panel-open-full-btn" id="widget-panel-open-full">'
      + '<span style="font-size:15px">⛶</span> Open Full Widget Gallery (' + totalCount + ')'
      + '</button>'
      + '</div>';

    return html;
  }

  function mount(slotEl, props) {
    if (typeof console !== 'undefined' && window.__tdDiagPanel === true) {
      console.info('[WidgetPanel.mount] called', {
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

    var html = _buildCondensedHtml(props) + '<div class="sheet-full-only"><div id="widget-panel-full-body" style="min-height:100%"></div></div>';
    slotEl.innerHTML = html;

    var cta = slotEl.querySelector('#widget-panel-open-full');
    if (cta) {
      cta.addEventListener('click', function () {
        var wrapper = slotEl.closest('.rail-sheet-wrapper');
        if (wrapper) wrapper.classList.add('fullscreen');
      });
    }

    var clickables = slotEl.querySelectorAll('.wg-item-clickable');
    for (var c = 0; c < clickables.length; c++) {
      (function (item) {
        item.addEventListener('click', function () {
          var idx = parseInt(item.getAttribute('data-wg-idx'), 10);
          if (!isNaN(idx) && WIDGET_CATALOGUE[idx]) {
            _openWidgetDetailSubpanel(WIDGET_CATALOGUE[idx]);
          }
        });
      })(clickables[c]);
    }

    var fullSlot = slotEl.querySelector('#widget-panel-full-body');
    if (fullSlot && typeof window.globalRenderWidgetGallery === 'function') {
      // P5.20 — mirror DashboardView.mjs's call signature. Replaces the
      // P5.18 try/catch band-aid after WidgetsPanel.html#_bindEvents's
      // bare `view` reference was fixed (see ARCHITECTURE.md §11.1 P5.20).
      window.globalRenderWidgetGallery(fullSlot, { view: 'grid', category: 'all' });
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
