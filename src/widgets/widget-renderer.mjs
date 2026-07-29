<!--
  src/widgets/widget-renderer.mjs
  ─────────────────────────────────────────────────────────────────────
  Phase 165+ PR-N — extracted from WidgetsPanel.html (god-file split, round 3).

  Pure render functions: HTML string builders for the widget gallery.
  No DOM side effects, no event bindings, no preview modal logic.

  Depends on: widget-catalogue.mjs (window.__WIDGETS_CATALOGUE, etc.)
              widget-persistence.mjs (window.__wg, window.__wgSort)

  Included by src/views/index-shell.html via:
    <?!= include('src/widgets/widget-renderer.mjs'); ?>
-->

<script>
  (function () {
    'use strict';

    var WIDGETS = window.__WIDGETS_CATALOGUE || [];
    var CAT_LABELS = window.__WIDGET_CAT_LABELS || {};
    var CAT_ICONS = window.__WIDGET_CAT_ICONS || {};
    var PLUGIN_LABELS = window.__WIDGET_PLUGIN_LABELS || {};
    var PLUGIN_ICONS = window.__WIDGET_PLUGIN_ICONS || {};

    var _loadVis = window.__wg.loadVis;
    var _buildCategories = window.__wg.buildCategories;
    var _sortWidgets = window.__wg.sortWidgets;

    // Utility helpers (local copies, also exist in WidgetsPanel.html)
    function _escHtml(s) { return String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;'); }
    function _escAttr(s) { return String(s).replace(/&/g,'&amp;').replace(/"/g,'&quot;').replace(/</g,'&lt;').replace(/>/g,'&gt;'); }

    // ── Render ───────────────────────────────────────────────────────

    /**
     * Render the full widget gallery into a container element.
     * Full re-render is used for: initial mount, search, category change,
     * view toggle, bulk actions. Soft-refresh is used for individual toggle/place clicks.
     */
    function _render(container, opts) {
      opts = opts || {};
      // P5.20 — Normalize opts.view + opts.category onto opts itself so
      // _bindEvents (which reads `opts.view` and `opts.category` directly)
      // never sees undefined regardless of how the caller invokes
      // globalRenderWidgetGallery.
      var persistedView = window.__wgSort.persistedView;
      var persistedCategory = window.__wgSort.persistedCategory;
      opts.view = opts.view || persistedView || 'grid';
      opts.category = opts.category || persistedCategory || 'all';
      if (!container) return;

      var visState = _loadVis();
      var filter = (opts.filter || '').toLowerCase();
      var view = opts.view || persistedView || 'grid';
      var activeCat = opts.category || persistedCategory || 'all';
      var groupBy = opts.groupBy || window._wgGroupBy || 'category';
      window._wgGroupBy = groupBy;
      var categories = _buildCategories();

      // Filter
      var filtered = WIDGETS.filter(function (w) {
        var matchSearch = !filter || w.label.toLowerCase().indexOf(filter) >= 0 || w.id.toLowerCase().indexOf(filter) >= 0 || (w.desc && w.desc.toLowerCase().indexOf(filter) >= 0) || (w.pluginId && w.pluginId.toLowerCase().indexOf(filter) >= 0);
        var matchCat = activeCat === 'all' || w.category === activeCat;
        return matchSearch && matchCat;
      });

      // Sort for table view
      var sortField = window.__wgSort.field;
      var sortDir = window.__wgSort.dir;
      if (view === 'table') {
        filtered = _sortWidgets(filtered, sortField, sortDir);
      }

      // ── Category chips ──
      var catChipsHtml = categories.map(function (cat) {
        var active = cat.id === activeCat ? ' wg-cat-active' : '';
        return '<button type="button" class="wg-cat-chip' + active + '" data-cat="' + cat.id + '">'
          + '<span class="wg-cat-chip-ico">' + (CAT_ICONS[cat.id] || '\u25a6') + '</span> '
          + cat.label + '<span class="wg-cat-count">' + cat.count + '</span></button>';
      }).join('');

      // ── Items ──
      var itemsHtml = '';
      if (filtered.length === 0) {
        itemsHtml = _buildEmptyState(activeCat, filter);
      } else if (view === 'table') {
        itemsHtml = _buildTableView(filtered, visState, activeCat, groupBy);
      } else {
        itemsHtml = _buildGridView(filtered, visState, activeCat, groupBy);
      }

      var visibleCount = WIDGETS.filter(function (w) { return !!visState[w.id]; }).length;

      container.innerHTML =
        '<div class="wg-gallery">'
        // ── Canonical Header: Hero + Actions ──
        + '<div class="wp-v2-header">'
        + '<div class="wp-v2-hero">'
        + '<div class="wp-v2-hero-ico" aria-hidden="true">\ud83e\udde9</div>'
        + '<div class="wp-v2-hero-body">'
        + '<div class="wp-v2-hero-title">Widget Gallery</div>'
        + '<div class="wp-v2-hero-stats">'
        + '<span>\ud83d\udccb <strong>' + WIDGETS.length + '</strong> total</span>'
        + '<span>\ud83d\udcc1 <strong class="wp-v2-hero-accent">' + categories.length + '</strong> categories</span>'
        + '<span>\ud83d\udfe2 <strong class="wp-v2-hero-accent">' + visibleCount + '</strong> shown</span>'
        + '</div>'
        + '</div>'
        + '</div>'
        + '<div class="wp-v2-header-actions">'
        + '<div class="wp-v2-overflow-wrap" id="wg-overflow-wrap">'
        + '<button class="panel-btn panel-btn-ghost panel-btn-sm" id="wg-overflow-btn" type="button" aria-label="More options">\u22ef</button>'
        + '<div class="wp-v2-overflow-popover" id="wg-overflow-popover" hidden>'
        + '<div class="wp-v2-overflow-section">'
        + '<div class="wp-v2-overflow-label">View</div>'
        + '<button type="button" class="wp-v2-overflow-action' + (view === 'grid' ? ' active' : '') + '" data-wg-view-action="grid">\u229e Grid</button>'
        + '<button type="button" class="wp-v2-overflow-action' + (view === 'table' ? ' active' : '') + '" data-wg-view-action="table">\u2630 Table</button>'
        + '</div>'
        + '<div class="wp-v2-overflow-divider"></div>'
        + '<div class="wp-v2-overflow-section">'
        + '<div class="wp-v2-overflow-label">Group By</div>'
        + '<button type="button" class="wp-v2-overflow-action' + (groupBy === 'category' ? ' active' : '') + '" data-wg-group-action="category">\ud83d\udcc2 Category</button>'
        + '<button type="button" class="wp-v2-overflow-action' + (groupBy === 'plugin' ? ' active' : '') + '" data-wg-group-action="plugin">\ud83d\udd0c Plugin</button>'
        + '<button type="button" class="wp-v2-overflow-action' + (groupBy === 'none' ? ' active' : '') + '" data-wg-group-action="none">\u229f Off</button>'
        + '</div>'
        + '<div class="wp-v2-overflow-divider"></div>'
        + '<div class="wp-v2-overflow-section">'
        + '<button type="button" class="wp-v2-overflow-action" id="wg-select-all">\u2611 Select All</button>'
        + '<button type="button" class="wp-v2-overflow-action" id="wg-reset">\u21ba Reset</button>'
        + '<button type="button" class="wp-v2-overflow-action" id="wg-unselect-all">\u2610 Unselect All</button>'
        + '</div>'
        + '</div>'
        + '</div>'
        + '</div>'
        + '</div>'
        // ── Search bar ──
        + '<div class="wg-search-bar">'
        + '<div class="wg-search-wrap">'
        + '<span class="wg-search-icon">\ud83d\udd0d</span>'
        + '<input type="text" class="search-input-canonical" id="wg-search" placeholder="Filter widgets\u2026" value="' + _escAttr(opts.filter || '') + '" autocomplete="off" />'
        + '<button type="button" class="wg-search-clear is-hidden" id="wg-search-clear" aria-label="Clear search">\u2715</button>'
        + '</div>'
        + '</div>'
        // ── Categories ──
        + '<div class="wg-categories" id="wg-categories">' + catChipsHtml + '</div>'
        // ── Filter-active indicator ──
        + (activeCat !== 'all' ? '<div class="wg-filter-indicator" id="wg-filter-indicator"><span class="wg-fi-label">Showing</span> <span class="wg-fi-name">' + (CAT_ICONS[activeCat] || '\u25a6') + ' ' + (CAT_LABELS[activeCat] || activeCat) + '</span><span class="wg-fi-count">' + filtered.length + '</span><button type="button" class="wg-filter-clear" id="wg-filter-clear" aria-label="Clear filter">\u2715</button></div>' : '')
      // ── Body (flex: gallery main + preview overlay) ──
      + '<div class="wg-body">'
      + '<div class="wg-body-main">'
      + (view === 'table' ? itemsHtml : '<div class="wg-grid" id="wg-grid">' + itemsHtml + '</div>')
      + '</div>'
      + '</div>'
      // ── Footer ──
        + '<div class="wg-footer">'
        + '<span class="wg-count" id="wg-count">' + visibleCount + ' / ' + WIDGETS.length + ' visible</span>'
        + '<span class="wg-save-badge" id="wg-save-badge">\u2713 Saved</span>'
        + '</div>'
         + '</div>';

      // These are called by the orchestrator (still in WidgetsPanel.html)
      if (typeof window.__wgRender_postRender === 'function') {
        window.__wgRender_postRender(container, opts);
      }
    }

    // ── Grid view builder (grouped by category) ────────────────────

    function _buildGridView(widgets, visState, activeCat, groupBy) {
      if (activeCat !== 'all') {
        return _buildGridCards(widgets, visState);
      }
      if (groupBy === 'none') {
        return _buildGridCards(widgets, visState);
      }

      var groups = [];
      var groupMap = {};

      if (groupBy === 'plugin') {
        widgets.forEach(function (w) {
          var key = w.pluginId || 'standalone';
          var label = PLUGIN_LABELS[key] || (key.charAt(0).toUpperCase() + key.slice(1));
          if (!groupMap[key]) {
            groupMap[key] = { cat: key, label: label, icon: PLUGIN_ICONS[key] || '\ud83d\udd0c', widgets: [] };
            groups.push(groupMap[key]);
          }
          groupMap[key].widgets.push(w);
        });
      } else {
        widgets.forEach(function (w) {
          var cat = w.category;
          if (!groupMap[cat]) {
            groupMap[cat] = { cat: cat, label: CAT_LABELS[cat] || cat, icon: CAT_ICONS[cat] || '\u25a6', widgets: [] };
            groups.push(groupMap[cat]);
          }
          groupMap[cat].widgets.push(w);
        });
      }

      var collapsedGroups = window.__wgSort.collapsedGroups;
      var html = '';
      groups.forEach(function (grp) {
        var collapsed = !!collapsedGroups[grp.cat];
        html += '<div class="wg-grid-section' + (collapsed ? ' collapsed' : '') + '" data-grid-group="' + grp.cat + '">'
          + '<div class="wg-grid-section-head" data-grid-group-head="' + grp.cat + '">'
          + '<span class="gs-ico">' + grp.icon + '</span>'
          + '<span class="gs-label">' + grp.label + '</span>'
          + '<span class="gs-cnt">' + grp.widgets.length + '</span>'
          + '<span class="wg-sec-chevron" aria-hidden="true">\u25be</span>'
          + '</div>'
          + '<div class="wg-grid-section-cards">'
          + _buildGridCards(grp.widgets, visState)
          + '</div>'
          + '</div>';
      });
      return html;
    }

    function _buildGridCards(widgets, visState) {
      return widgets.map(function (w, i) {
        var on = !!visState[w.id];
        var typeLabel = PLUGIN_LABELS[w.pluginId] || w.pluginId || '';

        return '<div class="wg-card wg-card-enter" data-widget-id="' + w.id + '" style="--card-accent:' + w.accent + '33;animation-delay:' + (i * 60) + 'ms" tabindex="0" role="button" aria-label="' + _escHtml(w.label) + ' widget" title="Click to preview \u2022 Toggle to show/hide">'
          + '<div class="wg-card-head">'
          + '<div class="wg-card-icon" style="--card-accent:' + w.accent + '">' + w.icon + '</div>'
          + '<div class="wg-card-info">'
          + '<div class="wg-card-name">' + w.label + (typeLabel ? '<span class="wg-plugin-badge">' + typeLabel + '</span>' : '') + '</div>'
          + '<div class="wg-card-desc">' + _escHtml(w.desc) + '</div>'
          + '</div>'
          + '<button type="button" class="wg-card-toggle' + (on ? ' on' : '') + '" data-toggle="' + w.id + '" aria-label="' + (on ? 'Hide' : 'Show') + ' ' + w.label + '" role="switch" aria-checked="' + on + '">'
          + '<span class="wg-card-toggle-dot"></span>'
          + '</button>'
          + '</div>'
          + '</div>';
      }).join('');
    }

    // ── Table view builder (grouped by category, sortable) ────────

    function _buildTableView(widgets, visState, activeCat, groupBy) {
      var sortField = window.__wgSort.field;
      var sortDir = window.__wgSort.dir;
      var nameArrow = '', catArrow = '', pluginArrow = '';
      if (sortField === 'name') nameArrow = sortDir === 'asc' ? ' \u25b2' : ' \u25bc';
      if (sortField === 'category') catArrow = sortDir === 'asc' ? ' \u25b2' : ' \u25bc';

      var showPluginCol = true;

      if (activeCat !== 'all') {
        return '<div class="wg-table-wrap"><table class="wg-table"><thead><tr>'
          + '<th class="wg-th-icon"></th>'
          + '<th class="wg-sortable' + (sortField === 'name' ? ' wg-sorted' : '') + '" data-sort="name">Widget<span class="wg-sort-arrow">' + nameArrow + '</span></th>'
          + (showPluginCol ? '<th class="wg-sortable' + (sortField === 'pluginId' ? ' wg-sorted' : '') + '" data-sort="pluginId">Plugin<span class="wg-sort-arrow">' + pluginArrow + '</span></th>' : '')
          + '<th>Category</th>'
          + '<th class="wg-th-on">On</th>'
          + '</tr></thead><tbody>' + _buildTableRows(widgets, visState) + '</tbody></table></div>';
      }

      if (groupBy === 'none') {
        return '<div class="wg-table-wrap"><table class="wg-table"><thead><tr>'
          + '<th class="wg-th-icon"></th>'
          + '<th class="wg-sortable' + (sortField === 'name' ? ' wg-sorted' : '') + '" data-sort="name">Widget<span class="wg-sort-arrow">' + nameArrow + '</span></th>'
          + (showPluginCol ? '<th class="wg-sortable' + (sortField === 'pluginId' ? ' wg-sorted' : '') + '" data-sort="pluginId">Plugin<span class="wg-sort-arrow">' + pluginArrow + '</span></th>' : '')
          + '<th class="wg-sortable' + (sortField === 'category' ? ' wg-sorted' : '') + '" data-sort="category">Category<span class="wg-sort-arrow">' + catArrow + '</span></th>'
          + '<th class="wg-th-on">On</th>'
          + '</tr></thead><tbody>' + _buildTableRows(widgets, visState) + '</tbody></table></div>';
      }

      var groups = [];
      var groupMap = {};

      if (groupBy === 'plugin') {
        widgets.forEach(function (w) {
          var key = w.pluginId || 'standalone';
          if (!groupMap[key]) {
            groupMap[key] = { cat: key, label: PLUGIN_LABELS[key] || key, icon: PLUGIN_ICONS[key] || '\ud83d\udd0c', widgets: [] };
            groups.push(groupMap[key]);
          }
          groupMap[key].widgets.push(w);
        });
      } else {
        widgets.forEach(function (w) {
          var cat = w.category;
          if (!groupMap[cat]) {
            groupMap[cat] = { cat: cat, label: CAT_LABELS[cat] || cat, icon: CAT_ICONS[cat] || '\u25a6', widgets: [] };
            groups.push(groupMap[cat]);
          }
          groupMap[cat].widgets.push(w);
        });
      }

      var collapsedGroups = window.__wgSort.collapsedGroups;
      var html = '';
      groups.forEach(function (grp) {
        var collapsed = !!collapsedGroups[grp.cat];
        var groupCls = 'wg-group-head' + (collapsed ? ' collapsed' : '');
        html += '<tr class="' + groupCls + '" data-group="' + grp.cat + '"><td colspan="' + (showPluginCol ? 5 : 4) + '">'
          + '<span class="wg-group-ico">' + grp.icon + '</span>'
          + '<span class="wg-group-label">' + grp.label + '</span>'
          + '<span class="wg-group-cnt">' + grp.widgets.length + '</span>'
          + '<span class="wg-sec-chevron" aria-hidden="true">\u25be</span>'
          + '</td></tr>';
        grp.widgets.forEach(function (w) {
          html += '<tr data-widget-id="' + w.id + '" class="wg-group-row' + (collapsed ? ' hidden' : '') + '" data-group-row="' + grp.cat + '">' + _buildTableRows([w], visState, true) + '</tr>';
        });
      });
      return '<div class="wg-table-wrap"><table class="wg-table">' + html + '</table></div>';
    }

    function _buildTableRows(widgets, visState, isGrouped) {
      var showPluginCol = !isGrouped;
      return widgets.map(function (w) {
        var on = !!visState[w.id];
        return '<td class="wg-td-icon">' + w.icon + '</td>'
          + '<td class="wg-td-name">' + w.label + '</td>'
          + (showPluginCol ? '<td><span class="wg-plugin-label">' + (PLUGIN_LABELS[w.pluginId] || w.pluginId || '') + '</span></td>' : '')
          + '<td><span class="wg-td-cat">' + (CAT_ICONS[w.category] || '') + ' ' + (CAT_LABELS[w.category] || w.category) + '</span></td>'
          + '<td><button type="button" class="wg-card-toggle' + (on ? ' on' : '') + '" data-toggle="' + w.id + '" aria-label="' + (on ? 'Hide' : 'Show') + ' ' + w.label + '" role="switch" aria-checked="' + on + '"><span class="wg-card-toggle-dot"></span></button></td>';
      }).join('');
    }

    // ── Empty state builder ─────────────────────────────────────────

    function _buildEmptyState(activeCat, filter) {
      var icon = '\ud83d\udd0d';
      var title = 'No widgets found';
      var sub = '';
      var actionLabel = '';

      if (filter) {
        title = 'No matches for "' + filter + '"';
        sub = 'Try a different search term or clear the filter.';
        actionLabel = '\u2715 Clear search';
      } else if (activeCat !== 'all') {
        icon = CAT_ICONS[activeCat] || '\u25a6';
        title = 'No widgets in ' + (CAT_LABELS[activeCat] || activeCat);
        sub = 'All widgets in this category are hidden or this category is empty.';
        actionLabel = '\u25a6 Show all';
      }

      var actionHtml = '';
      if (actionLabel) {
        actionHtml = '<button type="button" class="wg-empty-action" id="wg-empty-action">' + actionLabel + '</button>';
      }

      return '<div class="wg-empty">'
        + '<span class="wg-empty-icon">' + icon + '</span>'
        + '<h3 class="wg-empty-title">' + title + '</h3>'
        + (sub ? '<p class="wg-empty-sub">' + sub + '</p>' : '')
        + actionHtml
        + '</div>';
    }

    // ── Expose to window ──────────────────────────────────────────

    window.__wgRender = {
      render: _render,
      buildGridView: _buildGridView,
      buildGridCards: _buildGridCards,
      buildTableView: _buildTableView,
      buildTableRows: _buildTableRows,
      buildEmptyState: _buildEmptyState,
    };

  })();
</script>
