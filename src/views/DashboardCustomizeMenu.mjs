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
 * Sorting: drag the ⠿ grip (or Alt+↑/↓ on a focused row) to reorder
 * widgets within a section. The new order is persisted to the canonical
 * td_widget_order key (WidgetPersistence.loadOrder/saveOrder, see
 * src/widgets/ids.mjs) and re-applied by globalArrangeDashboardWidgets
 * to both grids. Reordering is section-constrained (Focus vs Everything
 * else) because the section split is profile-driven.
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

  // ── Custom order persistence (dashboard widget sorting) ────────
  // Routed through the canonical WidgetPersistence adapter (PR-R3.1
  // contract, extended with loadOrder/saveOrder in src/widgets/ids.mjs);
  // raw-key fallback keeps test sandboxes working. The menu never needs
  // to READ the order — it builds from the live grid DOM (which already
  // reflects the persisted order after arrange).
  function _writeOrder(order) {
    try {
      if (typeof window !== 'undefined' && window.WidgetPersistence &&
          typeof window.WidgetPersistence.saveOrder === 'function') {
        window.WidgetPersistence.saveOrder(order);
        return;
      }
    } catch (_) {}
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        window.localStorage.setItem('td_widget_order', JSON.stringify(order));
      }
    } catch (_) {}
  }

  function _readOrder() {
    try {
      if (typeof window !== 'undefined' && window.WidgetPersistence &&
          typeof window.WidgetPersistence.loadOrder === 'function') {
        var o = window.WidgetPersistence.loadOrder();
        if (Array.isArray(o)) return o;
      }
    } catch (_) {}
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        var raw = window.localStorage.getItem('td_widget_order');
        if (raw) {
          var p = JSON.parse(raw);
          if (Array.isArray(p)) return p;
        }
      }
    } catch (_) {}
    return [];
  }

  // ── Grid resolution + arrange dispatch (dashboard ↔ Active Trip) ──
  // The ⚙️ Customize popover serves BOTH the dashboard grids (#dw-*) and
  // the Active Trip grids (#ov-*) — the canvas-tools bar is reused on the
  // deployed view. The two grid pairs never coexist (dashboard vs deployed
  // canvases), so whichever pair is mounted wins. After a toggle/reorder
  // the arrangement is re-applied by the matching view function:
  // globalArrangeActiveTripWidgets when the ov grids are live, else
  // globalArrangeDashboardWidgets.
  function _resolveGrids() {
    // My Notes (slot-briefing-notes-at) is a regular Active Trip secondary
    // slot — it lives inside #ov-secondary-grid, so no separate briefing
    // grid resolution is needed (the dashboard pair is absent on the trip
    // and vice versa).
    return {
      focus: document.getElementById('dw-focus-grid') || document.getElementById('ov-focus-grid'),
      sec: document.getElementById('dw-secondary-grid') || document.getElementById('ov-secondary-grid')
    };
  }

  function _arrangeAfterToggle() {
    if (typeof window === 'undefined') return;
    try {
      if (document.getElementById('ov-focus-grid') &&
          typeof window.globalArrangeActiveTripWidgets === 'function') {
        window.globalArrangeActiveTripWidgets();
        return;
      }
    } catch (_) {}
    try {
      if (typeof window.globalArrangeDashboardWidgets === 'function') {
        window.globalArrangeDashboardWidgets();
      }
    } catch (_) {}
  }

  // ── Item builder ─────────────────────────────────────────────
  // opts: { menu, section ('focus'|'secondary'), dragState }
  // Drag + Alt+↑/↓ reorder mirrors RailContextMenu.mjs (grip handle,
  // draggable row, menu-level dragover preview). Reordering is
  // constrained to the item's own section: the Focus vs Everything-else
  // split is profile-driven, so dragging across sections would fight
  // globalArrangeDashboardWidgets.
  function _buildItem(entry, vis, opts) {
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
    item.setAttribute('data-dwc-section', opts.section);

    var check = document.createElement('span');
    check.className = 'rail-ctx-check';
    check.setAttribute('aria-hidden', 'true');
    check.textContent = isVisible ? '✓' : '';
    item.appendChild(check);

    var ico = document.createElement('span');
    ico.className = 'rail-ctx-ico';
    ico.setAttribute('aria-hidden', 'true');
    // Plugin-aware SVG (user request 2026-08): matched plugins render the
    // brand SVG; everything else keeps its emoji glyph.
    var svgKey = (meta && meta.pluginId) || entry.name;
    var svgMap = (typeof window !== 'undefined' && window.__WIDGET_PLUGIN_SVG) || null;
    if (svgMap && svgKey && svgMap[svgKey]) {
      var img = document.createElement('img');
      img.className = 'rail-ctx-ico-img';
      img.src = svgMap[svgKey].replace(/ /g, '%20');
      img.alt = '';
      img.draggable = false;
      ico.appendChild(img);
    } else {
      ico.textContent = icon;
    }
    item.appendChild(ico);

    var lbl = document.createElement('span');
    lbl.className = 'rail-ctx-label';
    lbl.textContent = label;
    item.appendChild(lbl);

    // Reorder affordances — drag grip + keyboard Alt+↑/↓ (rail pattern).
    var grip = document.createElement('span');
    grip.className = 'rail-ctx-grip';
    grip.setAttribute('aria-hidden', 'true');
    grip.textContent = '⠿';
    item.appendChild(grip);

    item.draggable = true;
    var _lastDragEnd = 0;

    item.addEventListener('dragstart', function (e) {
      opts.dragState.id = entry.slotId;
      item.classList.add('rail-ctx-dragging');
      try {
        if (e && e.dataTransfer) {
          e.dataTransfer.setData('text/plain', entry.slotId);
          e.dataTransfer.effectAllowed = 'move';
        }
      } catch (_) { /* dataTransfer can be unavailable in some browsers */ }
    });

    item.addEventListener('dragend', function () {
      item.classList.remove('rail-ctx-dragging');
      opts.dragState.id = null;
      _commitReorder(opts.menu);
      // Suppress the synthetic click some browsers fire after a drag.
      _lastDragEnd = Date.now();
    });

    // Keyboard reorder (a11y): Alt+↑ / Alt+↓ moves within the same section.
    item.addEventListener('keydown', function (e) {
      if (!e.altKey) return;
      if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
      e.preventDefault();
      var rows = Array.prototype.filter.call(
        opts.menu.querySelectorAll('.rail-ctx-item[data-slot][data-dwc-section="' + opts.section + '"]'),
        function () { return true; }
      );
      var idx = rows.indexOf(item);
      var nxt = e.key === 'ArrowUp' ? idx - 1 : idx + 1;
      if (nxt < 0 || nxt >= rows.length) return;
      if (e.key === 'ArrowUp') opts.menu.insertBefore(item, rows[nxt]);
      else opts.menu.insertBefore(item, rows[nxt].nextSibling);
      _commitReorder(opts.menu);
      try { item.focus(); } catch (_) {}
    });

    item.addEventListener('click', function (ev) {
      if (ev && ev.stopPropagation) ev.stopPropagation();
      if (Date.now() - _lastDragEnd < 300) return; // post-drag synthetic click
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
    // Re-apply the arrangement for whichever view opened the popover.
    _arrangeAfterToggle();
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
  function _appendSection(menu, label, grid, vis, isFirstSection, pluginMap, sectionKey, dragState) {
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
      menu.appendChild(_buildItem(items[j], vis, {
        menu: menu,
        section: sectionKey,
        dragState: dragState
      }));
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

    // Second footer action: open Preferences from the same Customize
    // button. Routes through the canonical globalOpenPreferencesModal
    // seam (which mounts the inspector Preferences panel); falls back to
    // a direct panel mount when the modal opener is unavailable.
    var prefFooter = document.createElement('button');
    prefFooter.type = 'button';
    prefFooter.className = 'rail-ctx-item dwc-footer';
    prefFooter.textContent = '🎨 ' + _t('dashboard.customize.preferences', 'Open Preferences');
    prefFooter.addEventListener('click', function (ev) {
      if (ev && ev.stopPropagation) ev.stopPropagation();
      menu._dismiss();
      _openPreferences();
    });
    menu.appendChild(prefFooter);
  }

  // Open the Preferences panel via the canonical seam. globalOpenPreferencesModal
  // (PreferencesPanel.mjs) routes to the inspector Preferences panel when the
  // right inspector is available; fall back to a direct mount, then to the
  // global show-panel seam (mirrors the _openWidgetsPanel fallback chain).
  function _openPreferences() {
    try {
      if (typeof window !== 'undefined' && typeof window.globalOpenPreferencesModal === 'function') {
        window.globalOpenPreferencesModal('general');
        return;
      }
      if (typeof window !== 'undefined' && window.globalRightInspector &&
          typeof window.globalRightInspector.mountPanel === 'function') {
        window.globalRightInspector.mountPanel('preferences', { section: 'general' });
        return;
      }
      if (typeof window !== 'undefined' && typeof window.globalShowPanel === 'function') {
        window.globalShowPanel('preferences');
      }
    } catch (_) { /* best-effort */ }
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

  // ── PR-15: glance-mode density dial ─────────────────────────────────────
  // ONE control that acts on every card of BOTH sections, on BOTH surfaces
  // (this popover is shared — the dashboard's ⚙️ pill and the Active Trip's
  // pass their own title). A `menuitemcheckbox` is the correct ARIA for a
  // toggle inside a role="menu", matching the visibility rows below, and the
  // row deliberately does NOT dismiss the popover: the user watches the whole
  // canvas change while the dial is right there to flip back.
  // The state itself is owned by window.GlanceMode (js/glance-mode.mjs), which
  // also owns its persistence — this is only the control.
  function _appendGlanceRow(menu) {
    if (typeof window === 'undefined' || !window.GlanceMode ||
        typeof window.GlanceMode.isEnabled !== 'function' ||
        typeof window.GlanceMode.toggle !== 'function') return false;
    var on = window.GlanceMode.isEnabled() === true;

    var row = document.createElement('button');
    row.type = 'button';
    row.className = 'rail-ctx-item dwc-glance';
    row.setAttribute('role', 'menuitemcheckbox');
    row.setAttribute('aria-checked', on ? 'true' : 'false');
    row.setAttribute('data-dwc-action', 'glance');
    // Plain text on a text attribute — never markup (AGENTS.md §3.6).
    row.title = _t('dashboard.customize.glanceHint', 'Show every card as a one-line summary');

    var check = document.createElement('span');
    check.className = 'rail-ctx-check';
    check.setAttribute('aria-hidden', 'true');
    check.textContent = on ? '✓' : '';
    row.appendChild(check);

    var ico = document.createElement('span');
    ico.className = 'rail-ctx-ico';
    ico.setAttribute('aria-hidden', 'true');
    ico.textContent = '👀';
    row.appendChild(ico);

    var lbl = document.createElement('span');
    lbl.className = 'rail-ctx-label';
    lbl.textContent = _t('dashboard.customize.glance', 'Glance mode');
    row.appendChild(lbl);

    row.addEventListener('click', function (ev) {
      if (ev && ev.stopPropagation) ev.stopPropagation();
      window.GlanceMode.toggle();
      var nowOn = window.GlanceMode.isEnabled() === true;
      row.setAttribute('aria-checked', nowOn ? 'true' : 'false');
      check.textContent = nowOn ? '✓' : '';
    });

    menu.appendChild(row);
    return true;
  }

  function _buildMenu(opts) {
    // Title is context-aware: the dashboard's ⚙️ pill says "Customize
    // dashboard"; the Active Trip's ⚙️ pill passes its own label
    // (activeTrip.customize.title) via globalOpenDashboardCustomize(anchor, opts).
    var titleKey = (opts && opts.titleKey) || 'dashboard.customize.title';
    var titleFallback = (opts && opts.titleFallback) || 'Customize dashboard';
    var vis = _readVis();
    var menu = document.createElement('div');
    menu.id = MENU_ID;
    menu.className = 'rail-ctx-menu';
    menu.setAttribute('role', 'menu');
    menu.setAttribute('aria-label', _t(titleKey, titleFallback));

    var title = document.createElement('div');
    title.className = 'rail-ctx-title';
    title.textContent = _t(titleKey, titleFallback);
    menu.appendChild(title);

    // PR-15: the density dial sits ABOVE the per-widget rows — it is the only
    // control here that acts on every card at once.
    _appendGlanceRow(menu);

    // NOTE: the dashboard Customize popover intentionally carries NO sidebar
    // options — sidebar config lives in the rail ⋯ menu and Preferences →
    // Sidebar (Preferences is reachable from this popover's footer).

    var grids = _resolveGrids();
    var pluginMap = _resolvePluginMap();
    // Shared drag state: the item-level dragstart/dragend handlers and the
    // menu-level dragover preview read/write the same { id } object.
    var dragState = { id: null };
    var focusCount = _appendSection(
      menu, _t('dashboard.customize.focus', '🎯 Focus'), grids.focus, vis, true, pluginMap, 'focus', dragState
    );
    // My Notes (slot-briefing-notes-at) is a regular secondary-grid slot
    // now — it flows through _appendSection with the other Everything else
    // cards, so no separate briefing-grid merge is needed.
    var secCount = _appendSection(
      menu, _t('dashboard.customize.everything', '📂 Everything else'), grids.sec, vis, false, pluginMap, 'secondary', dragState
    );
    if (!focusCount && !secCount) {
      var empty = document.createElement('div');
      empty.className = 'rail-ctx-title';
      empty.textContent = _t('dashboard.customize.empty', 'No widgets available');
      menu.appendChild(empty);
    }
    _appendFooter(menu);
    _attachMenuDrag(menu, dragState);
    return menu;
  }

  // ── Drag-reorder wiring (mirrors RailContextMenu.mjs) ────────────
  // Live preview while dragging over the popover, constrained to the
  // dragging row's own section (see _buildItem). Drop is a no-op —
  // dragend on the source item already commits the reorder.
  function _attachMenuDrag(menu, dragState) {
    if (!menu || typeof menu.addEventListener !== 'function') return;
    menu.addEventListener('dragover', function (e) {
      if (!dragState.id) return;
      e.preventDefault();
      try { if (e.dataTransfer) e.dataTransfer.dropEffect = 'move'; } catch (_) {}
      var target = e.target && e.target.closest ? e.target.closest('.rail-ctx-item') : null;
      if (!target || target.getAttribute('data-slot') === dragState.id) return;
      var dragging = menu.querySelector('.rail-ctx-dragging');
      if (!dragging || dragging === target) return;
      // Section-constrained: never drag across Focus / Everything else.
      if (dragging.getAttribute('data-dwc-section') !== target.getAttribute('data-dwc-section')) return;
      var rect = target.getBoundingClientRect ? target.getBoundingClientRect() : null;
      var before = rect ? (e.clientY < rect.top + rect.height / 2) : false;
      if (before) {
        if (target.previousSibling !== dragging) menu.insertBefore(dragging, target);
      } else {
        if (target.nextSibling !== dragging) menu.insertBefore(dragging, target.nextSibling);
      }
    });
    menu.addEventListener('drop', function (e) {
      e.preventDefault();
    });
  }

  // ── Persist the current popover row order + re-arrange dashboard ──
  // Reads the row order straight from the live menu DOM (which the drag /
  // keyboard handlers keep in sync) and writes the full flat slot list to
  // the canonical td_widget_order key, then re-applies the dashboard
  // arrangement so the grids match the menu.
  function _commitReorder(menu) {
    if (!menu || typeof menu.querySelectorAll !== 'function') return;
    var rows = menu.querySelectorAll('.rail-ctx-item[data-slot]');
    var mine = [];
    for (var r = 0; r < rows.length; r++) {
      var slotId = rows[r].getAttribute('data-slot');
      if (slotId) mine.push(slotId);
    }
    // Merge with the shared order key: dashboard and active-trip both
    // persist to td_widget_order, so replace only THIS view's slots and
    // keep the other view's entries — otherwise reordering on one view
    // silently wipes the other view's custom order.
    var existing = _readOrder();
    var kept = existing.filter(function (id) { return mine.indexOf(id) === -1; });
    _writeOrder(kept.concat(mine));
    _arrangeAfterToggle();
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
   * Open the widget-visibility popover (shared by Dashboard + Active Trip).
   * @param {HTMLElement} [anchorEl] — button to anchor below (the ⚙️ pill)
   * @param {Object} [opts] — optional context overrides:
   *   titleKey / titleFallback — popover title when the caller is not the
   *   dashboard (Active Trip passes activeTrip.customize.title).
   * @returns {boolean} true when the popover opened; false when the
   *   grids are missing (caller falls back to the panel).
   */
  function globalOpenDashboardCustomize(anchorEl, opts) {
    if (typeof document === 'undefined' || !document.body) return false;
    var grids = _resolveGrids();
    if (!grids.focus || !grids.sec) return false;

    var stale = document.getElementById(MENU_ID);
    if (stale && stale.parentNode) stale.parentNode.removeChild(stale);

    var menu = _buildMenu(opts);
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
