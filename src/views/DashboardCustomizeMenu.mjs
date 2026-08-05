/**
 * DashboardCustomizeMenu.mjs — dashboard widget-visibility popover.
 * =================================================================
 * The ⚙️ Customize pill on the dashboard canvas opens this popover
 * (mirroring the sidebar ⋯ visibility menu in RailContextMenu.mjs):
 * every available dashboard widget is listed in the SAME order and
 * SECTIONS as rendered (🎯 Focus grid then 📂 Everything else grid),
 * each with a visible ✓ toggle. Toggling persists via the existing
 * td_widget_visibility slot-key contract (the same key read by
 * globalArrangeDashboardWidgets) and re-applies the dashboard
 * arrangement in place — no full remount needed.
 *
 * Opened from DashboardView.mjs's globalUpdateCanvasTools customize
 * handler via window.globalOpenDashboardCustomize(anchorEl); returns
 * true when the popover opened, false when the dashboard grids are
 * absent (the caller then falls back to the full Widgets panel).
 *
 * Reuses the global .rail-ctx-* popover chrome (Rail.html) so the
 * menu matches the sidebar visibility popover exactly; only the
 * dashboard-specific section/footer styles (.dwc-*) live in
 * DashboardView.html.
 *
 * NO `import` statements — GAS include-pipeline gotcha.
 * Tests: src/views/DashboardCustomizeMenu.tests.js
 */
(function () {
  'use strict';

  var MENU_ID = 'dw-customize-menu';
  var VIS_KEY = 'td_widget_visibility';

  // ── i18n (mirrors MapPanel._t) ───────────────────────────────
  function _t(key, fallback) {
    if (typeof window !== 'undefined' && typeof window.globalT === 'function') {
      return window.globalT(key) || fallback || key;
    }
    return fallback || key;
  }

  // ── Visibility persistence (same contract as WidgetActionMenu) ──
  // PR-R3.1: route through the canonical WidgetPersistence adapter
  // (src/widgets/ids.mjs) when available; fall back to the raw key so
  // test sandboxes and legacy callers keep working.
  function _readVis() {
    try {
      if (typeof window !== 'undefined' && window.WidgetPersistence &&
          typeof window.WidgetPersistence.load === 'function') {
        return window.WidgetPersistence.load();
      }
    } catch (_) {}
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        var raw = window.localStorage.getItem(VIS_KEY);
        if (raw) return JSON.parse(raw) || {};
      }
    } catch (_) {}
    return {};
  }

  function _writeVis(vis) {
    try {
      if (typeof window !== 'undefined' && window.WidgetPersistence &&
          typeof window.WidgetPersistence.save === 'function') {
        window.WidgetPersistence.save(vis);
        return;
      }
    } catch (_) {}
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        window.localStorage.setItem(VIS_KEY, JSON.stringify(vis));
      }
    } catch (_) {}
  }

  // ── Item builder ─────────────────────────────────────────────
  function _buildItem(entry, vis) {
    var meta = null;
    try {
      if (typeof window !== 'undefined' && window.WidgetRegistry &&
          typeof window.WidgetRegistry.getMeta === 'function') {
        meta = window.WidgetRegistry.getMeta(entry.name);
      }
    } catch (_) {}
    var label = (meta && meta.label) || entry.name;
    var icon = (meta && meta.icon) || '🧩';
    var isVisible = vis[entry.slotId] !== false; // absent key = visible

    var item = document.createElement('button');
    item.type = 'button';
    item.className = 'rail-ctx-item';
    item.setAttribute('role', 'menuitemcheckbox');
    item.setAttribute('aria-checked', isVisible ? 'true' : 'false');
    item.setAttribute('data-widget', entry.name);
    item.setAttribute('data-slot', entry.slotId);

    var check = document.createElement('span');
    check.className = 'rail-ctx-check';
    check.setAttribute('aria-hidden', 'true');
    check.textContent = isVisible ? '✓' : '';
    item.appendChild(check);

    var ico = document.createElement('span');
    ico.className = 'rail-ctx-ico';
    ico.setAttribute('aria-hidden', 'true');
    ico.textContent = icon;
    item.appendChild(ico);

    var lbl = document.createElement('span');
    lbl.className = 'rail-ctx-label';
    lbl.textContent = label;
    item.appendChild(lbl);

    item.addEventListener('click', function (ev) {
      if (ev && ev.stopPropagation) ev.stopPropagation();
      _toggle(entry.slotId, item, check);
    });

    return item;
  }

  function _toggle(slotId, item, check) {
    var vis = _readVis();
    var next = vis[slotId] === false; // currently hidden → show; visible → hide
    vis[slotId] = next;
    _writeVis(vis);
    check.textContent = next ? '✓' : '';
    item.setAttribute('aria-checked', next ? 'true' : 'false');
    // Re-apply the dashboard arrangement (same contract as WidgetActionMenu).
    if (typeof window !== 'undefined' && typeof window.globalArrangeDashboardWidgets === 'function') {
      try { window.globalArrangeDashboardWidgets(); } catch (_) {}
    }
  }

  // ── Plugin enablement — mirrors DashboardView._isWidgetPluginEnabled ──
  // The customize list must not show widgets whose owning plugin is
  // disabled (or Pro-locked for the current tier). Relying on slot
  // innerHTML is unreliable: globalArrangeDashboardWidgets empties
  // disabled slots, but mountSlots(secGrid) re-populates them after the
  // visibility loop, so a content check alone lets hidden widgets back
  // into the list. Gating on the plugin id (same contract the arrange
  // function uses to hide them) is the source of truth.
  function _resolvePluginMap() {
    var map = {};
    try {
      var catalog = (typeof window !== 'undefined' && (window.pluginList || (typeof window.globalGetPluginCatalog === 'function' && window.globalGetPluginCatalog()))) || [];
      if (Array.isArray(catalog)) {
        for (var i = 0; i < catalog.length; i++) {
          var p = catalog[i];
          if (p && p.surfaces && Array.isArray(p.surfaces.widget)) {
            for (var j = 0; j < p.surfaces.widget.length; j++) {
              var w = p.surfaces.widget[j];
              if (w && w.slot && p.id) map[w.slot] = p.id;
            }
          }
        }
      }
    } catch (_) {}
    // Secondary: canonical widget catalogue (id → pluginId).
    try {
      if (typeof window !== 'undefined' && Array.isArray(window.__WIDGETS_CATALOGUE)) {
        for (var k = 0; k < window.__WIDGETS_CATALOGUE.length; k++) {
          var wd = window.__WIDGETS_CATALOGUE[k];
          if (wd && wd.id && wd.pluginId && !map[wd.id]) map[wd.id] = wd.pluginId;
        }
      }
    } catch (_) {}
    return map;
  }

  function _isSlotWidgetEnabled(slotId, pluginMap) {
    var pluginId = pluginMap[slotId];
    if (!pluginId) return true;
    try {
      // Canonical shared gate (widget-persistence.mjs) first.
      if (typeof window !== 'undefined' && window.__wg &&
          typeof window.__wg.pluginEnabled === 'function') {
        return window.__wg.pluginEnabled(pluginId);
      }
      if (typeof window !== 'undefined' && typeof window.globalIsPluginEnabled === 'function') {
        return window.globalIsPluginEnabled(pluginId);
      }
      if (typeof window !== 'undefined' && window.localStorage) {
        return window.localStorage.getItem('plugin_' + pluginId) !== 'false';
      }
    } catch (_) {}
    // Pro-tier gate: same rule as the arrange function — a Pro plugin is
    // hidden for non-Pro users even when enabled.
    try {
      if (typeof window !== 'undefined' && typeof window.globalGetUserTier === 'function') {
        var tier = window.globalGetUserTier();
        var cat = (typeof window.globalGetPluginCatalog === 'function')
          ? window.globalGetPluginCatalog().find(function (p) { return p.id === pluginId; })
          : null;
        if (cat && cat.tier === 'pro' && tier !== 'pro') return false;
      }
    } catch (_) {}
    return true;
  }

  // ── Section builder — live DOM order = dashboard display order ──
  function _appendSection(menu, label, grid, vis, isFirstSection, pluginMap) {
    if (!grid || typeof grid.querySelectorAll !== 'function') return 0;
    var slotEls = grid.querySelectorAll('[data-widget]');
    var items = [];
    for (var i = 0; i < slotEls.length; i++) {
      var slot = slotEls[i];
      if (!slot || typeof slot.getAttribute !== 'function') continue;
      var name = slot.getAttribute('data-widget');
      var slotId = slot.getAttribute('id');
      if (!name || !slotId) continue;
      // Plugin-disabled / Pro-locked slots must never appear — checked
      // against the plugin id (see _isSlotWidgetEnabled), NOT innerHTML,
      // because mountSlots re-populates disabled slots after the arrange
      // loop empties them.
      if (pluginMap && !_isSlotWidgetEnabled(slotId, pluginMap)) continue;
      // Secondary guard: genuinely unmounted slots (no content at all)
      // stay out of the list — a disabled plugin that also failed to
      // mount should not be toggleable.
      var hasContent = false;
      try {
        var html = slot.innerHTML || '';
        hasContent = html.trim().length > 0;
      } catch (_) {}
      if (!hasContent) continue;
      items.push({ slotId: slotId, name: name });
    }
    if (!items.length) return 0;

    var head = document.createElement('div');
    head.className = 'dwc-section' + (isFirstSection ? ' dwc-section--first' : '');
    head.textContent = label;
    menu.appendChild(head);
    for (var j = 0; j < items.length; j++) {
      menu.appendChild(_buildItem(items[j], vis));
    }
    return items.length;
  }

  function _appendFooter(menu) {
    var footer = document.createElement('button');
    footer.type = 'button';
    footer.className = 'rail-ctx-item dwc-footer';
    footer.textContent = '⚙️ ' + _t('dashboard.customize.manage', 'Open full Widgets gallery');
    footer.addEventListener('click', function (ev) {
      if (ev && ev.stopPropagation) ev.stopPropagation();
      // Dismiss the popover BEFORE opening the panel so it doesn't leak
      // in the DOM over the freshly-opened Widgets gallery. The outside-click
      // handler can't help here — the footer is inside the menu. Route
      // through the dismiss() returned by _wireDismiss so the document-level
      // outside-click/keydown listeners are unregistered too (no leak).
      // menu._dismiss is always assigned by globalOpenDashboardCustomize
      // before any footer click can occur (the menu only exists after that).
      menu._dismiss();
      _openWidgetsPanel();
    });
    menu.appendChild(footer);
  }

  // Same resolution chain as the ⚙️ pill's pre-popover fallback.
  function _openWidgetsPanel() {
    var opened = false;
    try {
      if (typeof window !== 'undefined' && window.globalRightInspector &&
          typeof window.globalRightInspector.mountPanel === 'function') {
        opened = window.globalRightInspector.mountPanel('widgets');
      }
      if (!opened && typeof window !== 'undefined' && typeof window.globalShowPanel === 'function') {
        window.globalShowPanel('widgets');
        opened = true;
      }
    } catch (_) {}
    return opened;
  }

  function _buildMenu() {
    var vis = _readVis();
    var menu = document.createElement('div');
    menu.id = MENU_ID;
    menu.className = 'rail-ctx-menu';
    menu.setAttribute('role', 'menu');
    menu.setAttribute('aria-label', _t('dashboard.customize.title', 'Customize dashboard'));

    var title = document.createElement('div');
    title.className = 'rail-ctx-title';
    title.textContent = _t('dashboard.customize.title', 'Customize dashboard');
    menu.appendChild(title);

    var focusGrid = document.getElementById('dw-focus-grid');
    var secGrid = document.getElementById('dw-secondary-grid');
    var pluginMap = _resolvePluginMap();
    var focusCount = _appendSection(
      menu, _t('dashboard.customize.focus', '🎯 Focus'), focusGrid, vis, true, pluginMap
    );
    var secCount = _appendSection(
      menu, _t('dashboard.customize.everything', '📂 Everything else'), secGrid, vis, false, pluginMap
    );
    if (!focusCount && !secCount) {
      var empty = document.createElement('div');
      empty.className = 'rail-ctx-title';
      empty.textContent = _t('dashboard.customize.empty', 'No widgets available');
      menu.appendChild(empty);
    }
    _appendFooter(menu);
    return menu;
  }

  // ── Position (anchor below, clamped to viewport) — mirrors RailContextMenu ──
  function _positionMenu(menu, anchorEl) {
    var x = 12, y = 12;
    if (anchorEl && typeof anchorEl.getBoundingClientRect === 'function') {
      try {
        var r = anchorEl.getBoundingClientRect();
        x = r.left;
        y = r.bottom + 6;
      } catch (_) {}
    }
    var mw = menu.offsetWidth || 220;
    var mh = menu.offsetHeight || 300;
    var vw = (typeof window !== 'undefined' && window.innerWidth) || 0;
    var vh = (typeof window !== 'undefined' && window.innerHeight) || 0;
    menu.style.left = Math.max(8, Math.min(x, vw - mw - 8)) + 'px';
    menu.style.top = Math.max(8, Math.min(y, vh - mh - 8)) + 'px';
  }

  // ── Dismiss (outside click / Escape) — mirrors RailContextMenu ──
  function _wireDismiss(menu) {
    function dismiss() {
      if (menu && menu.parentNode) menu.parentNode.removeChild(menu);
      if (typeof document !== 'undefined') {
        document.removeEventListener('click', onDocClick, true);
        document.removeEventListener('keydown', onKey, true);
      }
    }
    function onDocClick(ev) {
      if (!menu.parentNode) { dismiss(); return; }
      if (menu && !menu.contains(ev.target)) dismiss();
    }
    function onKey(ev) {
      if (ev.key === 'Escape') dismiss();
    }
    // Defer so the opening click doesn't immediately dismiss.
    setTimeout(function () {
      if (typeof document !== 'undefined') {
        document.addEventListener('click', onDocClick, true);
        document.addEventListener('keydown', onKey, true);
      }
    }, 0);
    // Expose dismiss so callers (e.g. the footer 'Open full Widgets
    // gallery' button) can close the menu AND unregister the document
    // listeners in one call instead of bypassing cleanup via removeChild.
    return dismiss;
  }

  /**
   * Open the dashboard widget-visibility popover.
   * @param {HTMLElement} [anchorEl] — button to anchor below (the ⚙️ pill)
   * @returns {boolean} true when the popover opened; false when the
   *   dashboard grids are missing (caller falls back to the panel).
   */
  function globalOpenDashboardCustomize(anchorEl) {
    if (typeof document === 'undefined' || !document.body) return false;
    var focusGrid = document.getElementById('dw-focus-grid');
    var secGrid = document.getElementById('dw-secondary-grid');
    if (!focusGrid || !secGrid) return false;

    var stale = document.getElementById(MENU_ID);
    if (stale && stale.parentNode) stale.parentNode.removeChild(stale);

    var menu = _buildMenu();
    document.body.appendChild(menu);
    _positionMenu(menu, anchorEl);
    // Attach the dismiss fn to the menu element so in-menu actions
    // (footer → open Widgets gallery) close it with full listener cleanup.
    menu._dismiss = _wireDismiss(menu);
    return true;
  }

  if (typeof window !== 'undefined') {
    window.globalOpenDashboardCustomize = globalOpenDashboardCustomize;
  }
})();
