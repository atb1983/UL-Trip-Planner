<!--
  src/widgets/widget-persistence.mjs
  ─────────────────────────────────────────────────────────────────────
  Phase 165+ PR-N — extracted from WidgetsPanel.html (god-file split, round 2).

  Persistence helpers for the widget gallery: localStorage read/write,
  soft-toggle DOM updates, dashboard sync, and sort/collapse preferences.

  Depends on: widget-catalogue.mjs (window.__WIDGETS_CATALOGUE etc.)

  Included by src/views/index-shell.html via:
    <?!= include('src/widgets/widget-persistence.mjs'); ?>
-->

<script>
  (function () {
    'use strict';

    var WIDGETS = window.__WIDGETS_CATALOGUE || [];
    var CAT_LABELS = window.__WIDGET_CAT_LABELS || {};
    var PLUGIN_LABELS = window.__WIDGET_PLUGIN_LABELS || {};
    var S = window._sharedPanel;

    var VIS_KEY = 'td_widget_visibility';
    window.__WG_VIS_KEY = VIS_KEY;

    // ── Plugin enablement + tier gates (shared by persistence + renderer) ──

    /** True when a plugin is not explicitly disabled via plugin_<id>. */
    function _pluginEnabled(pluginId) {
      if (!pluginId) return true;
      try {
        if (typeof window.globalIsPluginEnabled === 'function') {
          return window.globalIsPluginEnabled(pluginId);
        }
        return localStorage.getItem('plugin_' + pluginId) !== 'false';
      } catch (_) { return true; }
    }

    /** True when the current user is on the Pro tier (default: basic). */
    function _isProUser() {
      try {
        if (typeof window !== 'undefined' && typeof window.globalGetUserTier === 'function') {
          return window.globalGetUserTier() === 'pro';
        }
      } catch (_) {}
      return false;
    }

    /** True when a Pro-tier widget is locked for the current user. */
    function _isLocked(w) {
      return !!w && w.tier === 'pro' && !_isProUser();
    }

    /** The catalogue restricted to widgets whose owning plugin is enabled. */
    function _enabledWidgets() {
      return WIDGETS.filter(function (w) { return _pluginEnabled(w.pluginId); });
    }

    /** The full catalogue, ignoring plugin enablement. The gallery itself is
     *  plugin-gated (enabledWidgets); this stays as the opt-in escape hatch
     *  for non-gallery surfaces that still need every catalogue entry. */
    function _galleryWidgets() {
      return WIDGETS.slice();
    }

    /** True when a widget's owning plugin is unavailable to this user. */
    function _isPluginUnavailable(w) {
      return !!(w && w.pluginId && !_pluginEnabled(w.pluginId));
    }

    // ── Sorting state ──────────────────────────────────────────────

    var VIEW_KEY = 'td_widget_view';
    var CATEGORY_KEY = 'td_widget_category';
    var SORT_KEY = 'td_widget_sort';
    var COLLAPSE_KEY = 'td_widget_collapsed';
    var GROUPBY_KEY = 'td_widget_groupby';

    var _sortField = 'name';
    var _sortDir = 'asc';
    var _collapsedGroups = {};
    var _persistedView = '';
    var _persistedCategory = '';
    var _persistedGroupBy = '';
    var _searchTimer = null;

    // Load persisted preferences on init.
    (function _loadPrefs() {
      try {
        var sortRaw = localStorage.getItem(SORT_KEY);
        if (sortRaw) { var s = JSON.parse(sortRaw); if (s.field) _sortField = s.field; if (s.dir) _sortDir = s.dir; }
        var collapseRaw = localStorage.getItem(COLLAPSE_KEY);
        if (collapseRaw) _collapsedGroups = JSON.parse(collapseRaw) || {};
        _persistedView = localStorage.getItem(VIEW_KEY) || '';
        _persistedCategory = localStorage.getItem(CATEGORY_KEY) || '';
        _persistedGroupBy = localStorage.getItem(GROUPBY_KEY) || '';
      } catch (_) { }
    })();

    function _saveSortPref() {
      try { localStorage.setItem(SORT_KEY, JSON.stringify({ field: _sortField, dir: _sortDir })); } catch (_) { }
    }
    function _saveCollapsePref() {
      try { localStorage.setItem(COLLAPSE_KEY, JSON.stringify(_collapsedGroups)); } catch (_) { }
    }
    function _saveViewPref(val) {
      _persistedView = val;
      try { localStorage.setItem(VIEW_KEY, val); } catch (_) { }
    }
    function _saveCategoryPref(val) {
      _persistedCategory = val;
      try { localStorage.setItem(CATEGORY_KEY, val); } catch (_) { }
    }
    function _saveGroupByPref(val) {
      _persistedGroupBy = val;
      try { localStorage.setItem(GROUPBY_KEY, val); } catch (_) { }
    }

    // ── Module-level state (fixes closure staleness in bulk actions) ──

    /** Load visibility from localStorage with widget defaults.
     *  Defaults are seeded only for widgets whose owning plugin is enabled
     *  — a disabled plugin's widgets stay out of the map so counts and the
     *  dashboard never surface them as available. */
    function _loadVis() {
      var state = {};
      try { var raw = localStorage.getItem(VIS_KEY); if (raw) state = JSON.parse(raw); } catch (_) { }
      _enabledWidgets().forEach(function (w) {
        if (!(w.id in state)) state[w.id] = !w.hideDefault;
      });
      return state;
    }

    function _saveVis(state, explicitAtKeys, opts) {
      explicitAtKeys = explicitAtKeys || [];
      opts = opts || {};
      var clean = {};
      for (var k in state) {
        if (!Object.prototype.hasOwnProperty.call(state, k)) continue;
        // Active Trip slots (`slot-*-at`) are only persisted when the user
        // explicitly toggled them (or they were already persisted). The
        // gallery seeds AT defaults from the catalogue for display; saving
        // those seeds would turn template-default AT slots into explicit
        // force-shows that override the AT step layout.
        if (_isAtSlot(k) && explicitAtKeys.indexOf(k) === -1) continue;
        clean[k] = !!state[k];
      }
      // Preserve previously persisted AT entries (explicit pins) that this
      // state map didn't carry (e.g. a dashboard-only toggle path). Reset
      // opts.clearAt to forget them (restore template defaults).
      if (!opts.clearAt) {
        try {
          var raw = localStorage.getItem(VIS_KEY);
          if (raw) {
            var prev = JSON.parse(raw) || {};
            for (var pk in prev) {
              if (!Object.prototype.hasOwnProperty.call(prev, pk)) continue;
              if (_isAtSlot(pk) && !(pk in clean)) clean[pk] = !!prev[pk];
            }
          }
        } catch (_) {}
      }
      if (typeof window !== 'undefined' && window.WidgetPersistence && typeof window.WidgetPersistence.save === 'function') {
        window.WidgetPersistence.save(clean);
      } else {
        try { localStorage.setItem(VIS_KEY, JSON.stringify(clean)); } catch (_) { }
        try {
          if (typeof fetch === 'function') {
            fetch('/api/auth/preferences', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ preferences: { td_widget_visibility: clean } })
            }).catch(function () {});
          }
        } catch (_) {}
      }
    }

    /** True for Active Trip grid slot ids (`slot-*-at`). */
    function _isAtSlot(id) {
      return typeof id === 'string' && id.indexOf('-at') !== -1;
    }

    /** The slot id(s) a widget maps to on a surface ('dash' | 'trip'). */
    function _surfaceKeys(w, surface) {
      if (!w) return [];
      if (surface === 'trip') {
        var ts = w.tripSlot;
        if (ts == null) return [];
        return Array.isArray(ts) ? ts.slice() : [ts];
      }
      // dashboard
      if (w.dashboardSlot === null) return [];
      return [(w.dashboardSlot || w.id)];
    }

    /**
     * Whether a widget is currently visible on a surface.
     * Returns null when the widget is NOT AVAILABLE on that surface (n/a).
     * Dashboard: read the persisted map (defaults seeded by _loadVis).
     * Active Trip: template-visible by default — an explicit false hides it,
     * and an absent key follows the catalogue's hideDefault (the Insights card
     * starts hidden). Every other absent AT key keeps the step layout default.
     */
    function _isVisibleOnSurface(w, surface, vis) {
      var keys = _surfaceKeys(w, surface);
      if (!keys.length) return null;
      vis = vis || {};
      if (surface === 'trip') {
        return keys.every(function (k) {
          if (k in vis) return !!vis[k];
          return !w.hideDefault;
        });
      }
      // An ABSENT dashboard key means the catalogue default, not "off".
      // `_loadVis` only seeds entries for widgets whose plugin was enabled when
      // it ran, and every raw-map path (early boot, a server-synced map written
      // before the plugin was on) can therefore reach a card with no key at all
      // — `!!vis[key]` rendered that as a disabled switch, which is how the
      // Travel Tips carousel (no `hideDefault`) appeared OFF under an enabled
      // `travelHelper` plugin. Same rule as `_loadVis`'s seeding: visible unless
      // the catalogue hides it. An explicit persisted true/false still wins.
      if (keys[0] in vis) return !!vis[keys[0]];
      return !w.hideDefault;
    }

    function _scrollGalleryToTop(container) {
      try {
        var body = container.querySelector('.wg-body');
        if (body) body.scrollTop = 0;
        container.scrollTop = 0;
      } catch (_) { }
    }

    // ── Soft-refresh helpers (DOM-only updates, no full re-render) ──

    /** Toggle a single widget on/off — DOM mutation + save + dashboard sync. */
    function _softToggle(container, widgetId) {
      var w = WIDGETS.find(function (d) { return d.id === widgetId; });
      // Defense-in-depth: never toggle a Pro-locked or unavailable widget.
      if (_isLocked(w) || _isPluginUnavailable(w)) return;
      // Active-Trip-only entries (dashboardSlot: null) surface through the
      // condensed panel's flat list; their catalogue id IS the AT slot, so
      // route the toggle to the trip surface — a flat vis[w.id] write would
      // be dropped by _saveVis's AT guard and never persist.
      if (w && w.dashboardSlot === null && _surfaceKeys(w, 'trip').length) {
        _softToggleSurface(container, widgetId, 'trip');
        return;
      }
      var vis = _loadVis();
      vis[widgetId] = !vis[widgetId];
      _saveVis(vis);

      // The gallery's quick on-dashboard toggle was removed (user request),
      // so there are no [data-toggle] buttons to sync here — the condensed
      // widget panel re-renders via refresh() and the per-surface scope
      // switches are updated by _softToggleSurface.
      if (container) _showSavedBadge(container);
      _updateCounts(container);
      _applyFloatingVis(vis);
      // Sync dashboard grid for grid-type widgets only (floating widgets
      // aren't in the dashboard grid, so the arrange call is wasted work).
      if (_isGridWidget(widgetId)) _syncDashboard();
      // Keep the Widgets rail badge in sync with the same visibility change.
      // The bridge is optional during early boot; the next sidebar refresh
      // will reconcile the count once the rail has mounted.
      try {
        if (typeof window !== 'undefined' &&
            typeof window.globalRefreshSidebarBadges === 'function') {
          window.globalRefreshSidebarBadges();
        }
      } catch (_) { /* sidebar may not be mounted yet */ }
    }

    /**
     * Toggle a single widget's visibility on ONE surface ('dash' | 'trip')
     * — the mockup's two-switch gallery card. Persists only the touched
     * surface slot(s), updates the card switches in place, and re-syncs
     * both the dashboard grid and the Active Trip canvas.
     */
    function _softToggleSurface(container, widgetId, surface) {
      var w = WIDGETS.find(function (d) { return d.id === widgetId; });
      // Defense-in-depth: never toggle a Pro-locked or unavailable widget.
      if (_isLocked(w) || _isPluginUnavailable(w)) return;
      var keys = _surfaceKeys(w, surface);
      if (!keys.length) return; // not available on this surface
      var vis = _loadVis();
      var newOn = !_isVisibleOnSurface(w, surface, vis);
      for (var i = 0; i < keys.length; i++) vis[keys[i]] = newOn;
      _saveVis(vis, keys);

      // Update the surface switches for this widget (grid + table may
      // coexist in stale DOM).
      if (container && typeof container.querySelectorAll === 'function') {
        var attr = surface === 'trip' ? 'data-toggle-trip' : 'data-toggle-dash';
        var btns = container.querySelectorAll('[' + attr + '="' + widgetId + '"]');
        for (var j = 0; j < btns.length; j++) {
          var btn = btns[j];
          if (newOn) { btn.classList.add('on'); btn.setAttribute('aria-checked', 'true'); }
          else { btn.classList.remove('on'); btn.setAttribute('aria-checked', 'false'); }
        }
      }

      if (container) _showSavedBadge(container);
      _updateCounts(container);
      _applyFloatingVis(vis);
      if (_isGridWidget(widgetId)) _syncDashboard();
      // The AT canvas reads the same persisted map — re-arrange it so the
      // toggle applies immediately (no-op outside the Active Trip screen).
      try {
        if (typeof window !== 'undefined' && typeof window.globalArrangeActiveTripWidgets === 'function') {
          window.globalArrangeActiveTripWidgets();
        }
      } catch (_) { /* best-effort */ }
      try {
        if (typeof window !== 'undefined' &&
            typeof window.globalRefreshSidebarBadges === 'function') {
          window.globalRefreshSidebarBadges();
        }
      } catch (_) { /* rail may not be mounted yet */ }
    }

    /** Check if a widget ID belongs to a dashboard grid slot. */
    function _isGridWidget(widgetId) {
      var w = WIDGETS.find(function (d) { return d.id === widgetId; });
      return w && w.type === 'grid';
    }

    /** Call globalArrangeDashboardWidgets if available (cross-module bridge). */
    function _syncDashboard() {
      try {
        if (typeof window !== 'undefined' && typeof window.globalArrangeDashboardWidgets === 'function') {
          window.globalArrangeDashboardWidgets();
        }
      } catch (_) { /* best-effort */ }
    }

    /** Show a "✓ Saved" badge that auto-fades after 1.5s. */
    function _showSavedBadge(container) {
      if (!container || typeof container.querySelector !== 'function') return;
      var badge = container.querySelector('#wg-save-badge');
      if (!badge) return;
      badge.classList.add('show');
      // Clear any existing timeout
      if (badge._timeout) clearTimeout(badge._timeout);
      badge._timeout = setTimeout(function () {
        badge.classList.remove('show');
      }, 1500);
    }

    /** Update the visible-count footer text (i18n via S.t()). Counts only
     *  widgets whose owning plugin is enabled. */
    function _updateCounts(container) {
      if (!container || typeof container.querySelector !== 'function') return;
      var vis = _loadVis();
      var enabled = _enabledWidgets();
      var count = enabled.filter(function (w) { return !!vis[w.id]; }).length;
      var cntEl = container.querySelector('#wg-count');
      if (cntEl) cntEl.textContent = count + ' / ' + enabled.length + ' ' + (S && S.t ? S.t('widget.gallery.visible', 'visible') : 'visible');
    }

    /** Apply floating-widget visibility to live DOM. Only touches widgets
     *  whose owning plugin is enabled — a disabled plugin's floating widget
     *  must not be re-shown by a stale visibility entry. */
    function _applyFloatingVis(vis) {
      _enabledWidgets().forEach(function (w) {
        if (w.type !== 'floating') return;
        var el = document.getElementById(w.id);
        if (!el) return;
        var visible = !!vis[w.id];
        el.classList.toggle('fw-visible', visible);
        el.classList.toggle('hidden', !visible);
      });
    }

    /** Build dynamic category/plugin list, respecting the active group-by mode.
     *  Always plugin-gated by default; callers may pass includeUnavailable to
     *  also count widgets owned by disabled plugins (non-gallery surfaces). */
    function _buildCategories(groupBy, includeUnavailable) {
      groupBy = groupBy || 'category';
      var enabled = includeUnavailable ? _galleryWidgets() : _enabledWidgets();
      // Group-by Off — only 'All' chip
      if (groupBy === 'none') {
        return [{ id: 'all', label: 'All', count: enabled.length }];
      }
      // Group by plugin — build chips from plugin IDs
      if (groupBy === 'plugin') {
        var seenP = {};
        var catsP = [{ id: 'all', label: 'All', count: enabled.length }];
        enabled.forEach(function (w) {
          var key = w.pluginId || 'standalone';
          if (!seenP[key]) {
            seenP[key] = true;
            catsP.push({ id: key, label: PLUGIN_LABELS[key] || key, count: 0 });
          }
        });
        enabled.forEach(function (w) {
          var key = w.pluginId || 'standalone';
          var cat = catsP.find(function (c) { return c.id === key; });
          if (cat) cat.count++;
        });
        return catsP;
      }
      // Default: group by widget category
      var seen = {};
      var cats = [{ id: 'all', label: 'All', count: enabled.length }];
      enabled.forEach(function (w) {
        if (!seen[w.category]) {
          seen[w.category] = true;
          cats.push({ id: w.category, label: CAT_LABELS[w.category] || w.category, count: 0 });
        }
      });
      enabled.forEach(function (w) {
        var cat = cats.find(function (c) { return c.id === w.category; });
        if (cat) cat.count++;
      });
      return cats;
    }

    /** Sort rank for the Dash/Trip surface columns: unavailable (n/a)
     *  first, then hidden, then shown. */
    function _surfaceSortRank(w, surface, vis) {
      var on = _isVisibleOnSurface(w, surface, vis);
      if (on === null) return -1;
      return on ? 1 : 0;
    }

    function _sortWidgets(list, field, dir, visState) {
      return list.slice().sort(function (a, b) {
        var va, vb;
        if (field === 'category') {
          va = (CAT_LABELS[a.category] || a.category).toLowerCase();
          vb = (CAT_LABELS[b.category] || b.category).toLowerCase();
        } else if (field === 'pluginId') {
          va = (PLUGIN_LABELS[a.pluginId] || a.pluginId || '').toLowerCase();
          vb = (PLUGIN_LABELS[b.pluginId] || b.pluginId || '').toLowerCase();
        } else if (field === 'dash' || field === 'trip') {
          va = _surfaceSortRank(a, field, visState);
          vb = _surfaceSortRank(b, field, visState);
        } else {
          va = a.label.toLowerCase();
          vb = b.label.toLowerCase();
        }
        if (va < vb) return dir === 'asc' ? -1 : 1;
        if (va > vb) return dir === 'asc' ? 1 : -1;
        return 0;
      });
    }

    // Expose to window for WidgetsPanel.html

    window.__wg = {
      loadVis: _loadVis,
      saveVis: _saveVis,
      softToggle: _softToggle,
      softToggleSurface: _softToggleSurface,
      surfaceKeys: _surfaceKeys,
      isVisibleOnSurface: _isVisibleOnSurface,
      isAtSlot: _isAtSlot,
      isGridWidget: _isGridWidget,
      syncDashboard: _syncDashboard,
      showSavedBadge: _showSavedBadge,
      updateCounts: _updateCounts,
      applyFloatingVis: _applyFloatingVis,
      buildCategories: _buildCategories,
      sortWidgets: _sortWidgets,
      scrollGalleryToTop: _scrollGalleryToTop,
      saveSortPref: _saveSortPref,
      saveCollapsePref: _saveCollapsePref,
      saveViewPref: _saveViewPref,
      saveCategoryPref: _saveCategoryPref,
      saveGroupByPref: _saveGroupByPref,

      // Plugin enablement + tier gates (shared with the renderer)
      pluginEnabled: _pluginEnabled,
      enabledWidgets: _enabledWidgets,
      galleryWidgets: _galleryWidgets,
      isPluginUnavailable: _isPluginUnavailable,
      isProUser: _isProUser,
      isLocked: _isLocked,

      // Sort state (plain values — WidgetsPanel.html copies to locals)
      sortField: _sortField,
      sortDir: _sortDir,
      persistedView: _persistedView,
      persistedCategory: _persistedCategory,
      persistedGroupBy: _persistedGroupBy,
      searchTimer: _searchTimer,
    };

    // Also expose as __wgSort for direct state access. The persisted-*
    // fields are getters so reads always reflect the current module state
    // (the save helpers update the module-level vars, and the renderer
    // reads __wgSort.persistedGroupBy on every render).
    window.__wgSort = {
      field: _sortField,
      dir: _sortDir,
      collapsedGroups: _collapsedGroups,
      get persistedView() { return _persistedView; },
      get persistedCategory() { return _persistedCategory; },
      get persistedGroupBy() { return _persistedGroupBy; },
      saveSort: _saveSortPref,
      saveCollapse: _saveCollapsePref,
      saveView: _saveViewPref,
      saveCategory: _saveCategoryPref,
      saveGroupBy: _saveGroupByPref,
    };

  })();
</script>
