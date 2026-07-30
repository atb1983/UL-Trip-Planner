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

    // ── Sorting state ──────────────────────────────────────────────

    var VIEW_KEY = 'td_widget_view';
    var CATEGORY_KEY = 'td_widget_category';
    var SORT_KEY = 'td_widget_sort';
    var COLLAPSE_KEY = 'td_widget_collapsed';

    var _sortField = 'name';
    var _sortDir = 'asc';
    var _collapsedGroups = {};
    var _persistedView = '';
    var _persistedCategory = '';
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
      } catch (_) { }
    })();

    function _saveSortPref() {
      try { localStorage.setItem(SORT_KEY, JSON.stringify({ field: _sortField, dir: _sortDir })); } catch (_) { }
    }
    function _saveCollapsePref() {
      try { localStorage.setItem(COLLAPSE_KEY, JSON.stringify(_collapsedGroups)); } catch (_) { }
    }

    // ── Module-level state (fixes closure staleness in bulk actions) ──

    /** Load visibility from localStorage with widget defaults. */
    function _loadVis() {
      var state = {};
      try { var raw = localStorage.getItem(VIS_KEY); if (raw) state = JSON.parse(raw); } catch (_) { }
      WIDGETS.forEach(function (w) {
        if (!(w.id in state)) state[w.id] = !w.hideDefault;
      });
      return state;
    }

    function _saveVis(state) {
      try { localStorage.setItem(VIS_KEY, JSON.stringify(state)); } catch (_) { }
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
      var vis = _loadVis();
      vis[widgetId] = !vis[widgetId];
      _saveVis(vis);

      // Update all toggle buttons for this widget (grid + table may coexist in stale DOM)
      var btns = container.querySelectorAll('[data-toggle="' + widgetId + '"]');
      for (var i = 0; i < btns.length; i++) {
        var btn = btns[i];
        var on = !!vis[widgetId];
        if (on) { btn.classList.add('on'); btn.setAttribute('aria-checked', 'true'); }
        else { btn.classList.remove('on'); btn.setAttribute('aria-checked', 'false'); }
      }

      _showSavedBadge(container);
      _updateCounts(container);
      _applyFloatingVis(vis);
      // Sync dashboard grid for grid-type widgets only (floating widgets
      // aren't in the dashboard grid, so the arrange call is wasted work).
      if (_isGridWidget(widgetId)) _syncDashboard();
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
      var badge = container.querySelector('#wg-save-badge');
      if (!badge) return;
      badge.classList.add('show');
      // Clear any existing timeout
      if (badge._timeout) clearTimeout(badge._timeout);
      badge._timeout = setTimeout(function () {
        badge.classList.remove('show');
      }, 1500);
    }

    /** Update the visible-count footer text (i18n via S.t()). */
    function _updateCounts(container) {
      var vis = _loadVis();
      var count = WIDGETS.filter(function (w) { return !!vis[w.id]; }).length;
      var cntEl = container.querySelector('#wg-count');
      if (cntEl) cntEl.textContent = count + ' / ' + WIDGETS.length + ' ' + (S && S.t ? S.t('widget.gallery.visible', 'visible') : 'visible');
    }

    /** Apply floating-widget visibility to live DOM. */
    function _applyFloatingVis(vis) {
      WIDGETS.forEach(function (w) {
        if (w.type !== 'floating') return;
        var el = document.getElementById(w.id);
        if (!el) return;
        var visible = !!vis[w.id];
        el.classList.toggle('fw-visible', visible);
        el.classList.toggle('hidden', !visible);
      });
    }

    /** Build dynamic category/plugin list from WIDGETS, respecting the
     *  active group-by mode. When groupBy is 'plugin', chips show plugin
     *  IDs/labels instead of widget categories. When 'none', only 'All'
     *  is shown. Defaults to 'category'. */
    function _buildCategories(groupBy) {
      groupBy = groupBy || 'category';
      // Group-by Off — only 'All' chip
      if (groupBy === 'none') {
        return [{ id: 'all', label: 'All', count: WIDGETS.length }];
      }
      // Group by plugin — build chips from plugin IDs
      if (groupBy === 'plugin') {
        var seenP = {};
        var catsP = [{ id: 'all', label: 'All', count: WIDGETS.length }];
        WIDGETS.forEach(function (w) {
          var key = w.pluginId || 'standalone';
          if (!seenP[key]) {
            seenP[key] = true;
            catsP.push({ id: key, label: PLUGIN_LABELS[key] || key, count: 0 });
          }
        });
        WIDGETS.forEach(function (w) {
          var key = w.pluginId || 'standalone';
          var cat = catsP.find(function (c) { return c.id === key; });
          if (cat) cat.count++;
        });
        return catsP;
      }
      // Default: group by widget category
      var seen = {};
      var cats = [{ id: 'all', label: 'All', count: WIDGETS.length }];
      WIDGETS.forEach(function (w) {
        if (!seen[w.category]) {
          seen[w.category] = true;
          cats.push({ id: w.category, label: CAT_LABELS[w.category] || w.category, count: 0 });
        }
      });
      WIDGETS.forEach(function (w) {
        var cat = cats.find(function (c) { return c.id === w.category; });
        if (cat) cat.count++;
      });
      return cats;
    }

    function _sortWidgets(list, field, dir) {
      return list.slice().sort(function (a, b) {
        var va, vb;
        if (field === 'category') {
          va = (CAT_LABELS[a.category] || a.category).toLowerCase();
          vb = (CAT_LABELS[b.category] || b.category).toLowerCase();
        } else if (field === 'pluginId') {
          va = (PLUGIN_LABELS[a.pluginId] || a.pluginId || '').toLowerCase();
          vb = (PLUGIN_LABELS[b.pluginId] || b.pluginId || '').toLowerCase();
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

      // Sort state (plain values — WidgetsPanel.html copies to locals)
      sortField: _sortField,
      sortDir: _sortDir,
      persistedView: _persistedView,
      persistedCategory: _persistedCategory,
      searchTimer: _searchTimer,
    };

    // Also expose as __wgSort for direct state access (plain values, no
    // getter/setter — WidgetsPanel.html copies to local vars on init).
    window.__wgSort = {
      field: _sortField,
      dir: _sortDir,
      collapsedGroups: _collapsedGroups,
      persistedView: _persistedView,
      persistedCategory: _persistedCategory,
      saveSort: _saveSortPref,
      saveCollapse: _saveCollapsePref,
    };

  })();
</script>
