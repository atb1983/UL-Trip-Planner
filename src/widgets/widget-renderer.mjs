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

    var S = window._sharedPanel;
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
      var categories = _buildCategories(groupBy);

      // The gallery shows only widgets whose owning plugin is enabled.
      // Widgets from disabled plugins are hidden entirely (Pro-tier widgets
      // whose plugin IS enabled still render locked for basic users).
      var available = (typeof window.__wg.enabledWidgets === 'function')
        ? window.__wg.enabledWidgets() : WIDGETS;

      // Filter — matching field depends on group-by mode
      var filtered = available.filter(function (w) {
        var matchSearch = !filter || w.label.toLowerCase().indexOf(filter) >= 0 || w.id.toLowerCase().indexOf(filter) >= 0 || (w.desc && w.desc.toLowerCase().indexOf(filter) >= 0) || (w.pluginId && w.pluginId.toLowerCase().indexOf(filter) >= 0);
        var matchCat = activeCat === 'all' || (groupBy === 'plugin' ? (w.pluginId || 'standalone') === activeCat : w.category === activeCat);
        return matchSearch && matchCat;
      });

      // Sort for table view
      var sortField = window.__wgSort.field;
      var sortDir = window.__wgSort.dir;
      if (view === 'table') {
        filtered = _sortWidgets(filtered, sortField, sortDir);
      }

      // ── Category/plugin chips (source depends on group-by mode) ──
      var chipIcons = groupBy === 'plugin' ? PLUGIN_ICONS : CAT_ICONS;
      var catChipsHtml = categories.map(function (cat) {
        var active = cat.id === activeCat ? ' wg-cat-active' : '';
        return '<button type="button" class="wg-cat-chip' + active + '" data-cat="' + cat.id + '">'
          + '<span class="wg-cat-chip-ico">' + (chipIcons[cat.id] || '\u25a6') + '</span> '
          + cat.label + '<span class="wg-cat-count">' + cat.count + '</span></button>';
      }).join('');

      // ── Items ──
      var itemsHtml = '';
      if (filtered.length === 0) {
        itemsHtml = _buildEmptyState(activeCat, filter, groupBy);
      } else if (view === 'table') {
        itemsHtml = _buildTableView(filtered, visState, activeCat, groupBy);
      } else {
        itemsHtml = _buildGridView(filtered, visState, activeCat, groupBy);
      }

      // Visibility is still persisted only for enabled widgets. A stale
      // visibility entry must not make a disabled dependency look enabled.
      var enabled = available;
      var visibleCount = enabled.filter(function (w) { return !!visState[w.id]; }).length;

      container.innerHTML =
        '<div class="wg-gallery">'
        // ── Hero banner ──
        + '<div class="wg-hero">'
        + '<div class="wg-hero-top">'
        + '<div class="wg-hero-icon" aria-hidden="true">\ud83e\udde9</div>'
        + '<div class="wg-hero-title">' + S.t('widget.gallery.title', 'Widget Gallery') + '</div>'
        + '<div class="panel-overflow-wrap" id="wg-overflow-wrap">'
        + '<button class="panel-btn panel-btn-ghost panel-btn-sm panel-overflow-btn" id="wg-overflow-btn" type="button" title="View, sort & filter options" aria-haspopup="true" aria-expanded="false"><span aria-hidden="true">\u22ef</span></button>'
        + '<div class="panel-overflow-popover" id="wg-overflow-popover" role="menu" hidden>'
        + '<div class="panel-overflow-section"><div class="panel-overflow-section-label">' + S.t('widget.gallery.view', 'View') + '</div>'
        + '<div class="panel-overflow-row"><button class="panel-overflow-chk" id="wg-ov-grid" role="menuitemradio" aria-checked="' + (view === 'grid' ? 'true' : 'false') + '">\u229e ' + S.t('widget.gallery.grid', 'Grid') + '</button><button class="panel-overflow-chk" id="wg-ov-table" role="menuitemradio" aria-checked="' + (view === 'table' ? 'true' : 'false') + '">\u2630 ' + S.t('widget.gallery.table', 'Table') + '</button></div>'
        + '</div>'
        + '<div class="panel-overflow-section"><div class="panel-overflow-section-label">' + S.t('widget.gallery.groupBy', 'Group By') + '</div>'
        + '<div class="panel-overflow-row"><button class="panel-overflow-chk" id="wg-ov-grp-cat" role="menuitemradio" aria-checked="' + (groupBy === 'category' ? 'true' : 'false') + '">\ud83d\udcc2 ' + S.t('widget.gallery.category', 'Category') + '</button><button class="panel-overflow-chk" id="wg-ov-grp-plugin" role="menuitemradio" aria-checked="' + (groupBy === 'plugin' ? 'true' : 'false') + '">\ud83d\udd0c ' + S.t('widget.gallery.plugin', 'Plugin') + '</button><button class="panel-overflow-chk" id="wg-ov-grp-none" role="menuitemradio" aria-checked="' + (groupBy === 'none' ? 'true' : 'false') + '">\u229f ' + S.t('widget.gallery.off', 'Off') + '</button></div>'
        + '</div>'
        + '<div class="panel-overflow-divider"></div>'
        + '<button class="panel-overflow-action" id="wg-reset" role="menuitem">\u21ba ' + S.t('widget.gallery.reset', 'Reset') + '</button>'
        + '</div>'
        + '</div>'
        + '</div>'
        + '<p class="wg-hero-desc">' + S.t('widget.gallery.desc', 'Manage dashboard widgets \u2014 toggle visibility, configure plugins, and more.') + '</p>'
        + '<div class="wg-hero-stats">'
        + '<span class="wg-hero-stat">\ud83d\udccb <span class="wg-hero-stat-value">' + available.length + '</span> ' + S.t('widget.gallery.total', 'total') + '</span>'
        + '<span class="wg-hero-stat">\ud83d\udcc1 <span class="wg-hero-stat-value">' + categories.length + '</span> ' + S.t('widget.gallery.categories', 'categories') + '</span>'
        + '<span class="wg-hero-stat">\ud83d\udfe2 <span class="wg-hero-stat-value">' + visibleCount + '</span> ' + S.t('widget.gallery.shown', 'shown') + '</span>'
        + '</div>'
        + '</div>'
        // ── Toolbar: select-all + search ──
        + '<div class="wg-toolbar">'
        + '<label class="panel-select-all-wrap" for="wg-select-all-cb">'
        + '<input type="checkbox" id="wg-select-all-cb">'
        + '<span id="wg-select-all-cb-label">' + S.t('widget.gallery.selectAll', 'Select all') + '</span>'
        + '</label>'
        + '<div class="wg-search-wrap">'
        + '<span class="wg-search-icon">\ud83d\udd0d</span>'
        + '<input type="text" class="search-input-canonical" id="wg-search" placeholder="' + S.t('widget.gallery.searchPlaceholder', 'Filter widgets\u2026') + '" value="' + _escAttr(opts.filter || '') + '" autocomplete="off" />'
        + '<button type="button" class="wg-search-clear is-hidden" id="wg-search-clear" aria-label="' + S.t('widget.gallery.clearSearch', 'Clear search') + '">\u2715</button>'
        + '</div>'
        + '</div>'
        // ── Bulk action bar ──
        // Hidden at 0 selected (no `show` class → .panel-bulk-bar default
        // display:none). _updateBulkBar toggles the `show` class on the
        // first selection; its primary button is state-aware — reads
        // "Select" (disabled hint) at 0 selected, flips to "Hide" once
        // the user picks widgets. Children are aligned via #wg-bulk-bar
        // CSS in WidgetsPanel.html (36px count row matches the buttons).
        + '<div class="panel-bulk-bar" id="wg-bulk-bar">'
        + '<span class="panel-bulk-count"><span class="n" id="wg-bulk-count">0</span> ' + S.t('widget.gallery.selected', 'selected') + '</span>'
        + '<div class="panel-bulk-actions">'
        + '<button class="panel-btn panel-btn-ghost panel-btn-sm" id="wg-bulk-hide" type="button" disabled>'
        + '<span class="wg-bulk-ico" id="wg-bulk-hide-ico" aria-hidden="true">\u2705</span>'
        + '<span id="wg-bulk-hide-label">' + S.t('widget.gallery.select', 'Select') + '</span>'
        + '</button>'
        + '<button class="panel-btn panel-btn-ghost panel-btn-sm" id="wg-bulk-clear" type="button" disabled>\u2715 ' + S.t('widget.gallery.clear', 'Clear') + '</button>'
        + '</div>'
        + '</div>'
        // ── Categories ──
        + '<div class="wg-categories" id="wg-categories">' + catChipsHtml + '</div>'
        // ── Filter-active indicator (icon/label source matches group-by mode) ──
        + (activeCat !== 'all' ? '<div class="wg-filter-indicator" id="wg-filter-indicator"><span class="wg-fi-label">' + S.t('widget.gallery.showing', 'Showing') + '</span> <span class="wg-fi-name">' + (chipIcons[activeCat] || '\u25a6') + ' ' + (groupBy === 'plugin' ? (PLUGIN_LABELS[activeCat] || activeCat) : (CAT_LABELS[activeCat] || activeCat)) + '</span><span class="wg-fi-count">' + filtered.length + '</span><button type="button" class="wg-filter-clear" id="wg-filter-clear" aria-label="' + S.t('widget.gallery.clearFilter', 'Clear filter') + '">\u2715</button></div>' : '')
      // ── Body (flex: gallery main + preview overlay) ──
      + '<div class="wg-body">'
      + '<div class="wg-body-main">'
      + (view === 'table' ? itemsHtml : '<div class="wg-grid" id="wg-grid">' + itemsHtml + '</div>')
      + '</div>'
      + '</div>'
      // ── Footer ──
        + '<div class="wg-footer">'
        + '<span class="wg-count" id="wg-count">' + visibleCount + ' / ' + enabled.length + ' ' + S.t('widget.gallery.visible', 'visible') + '</span>'
        + '<span class="wg-save-badge" id="wg-save-badge">\u2713 ' + S.t('widget.gallery.saved', 'Saved') + '</span>'
        + '</div>'
         + '</div>';

      // These are called by the orchestrator (still in WidgetsPanel.html)
      if (typeof window.__wgRender_postRender === 'function') {
        window.__wgRender_postRender(container, opts);
      }
      // Reconcile the Widgets rail badge whenever the gallery is opened or
      // re-rendered. This covers stale counts from visibility changes made
      // before the rail mounted, in addition to the toggle-time refresh in
      // widget-persistence.mjs.
      try {
        if (typeof window !== 'undefined' &&
            typeof window.globalRefreshSidebarBadges === 'function') {
          window.globalRefreshSidebarBadges();
        }
      } catch (_) { /* rail may not be mounted yet */ }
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
      if (!S) { console.warn('[WidgetGallery] S (window._sharedPanel) is undefined — i18n unavailable.'); return ''; }
      return widgets.map(function (w, i) {
        var on = !!visState[w.id];
        var typeLabel = PLUGIN_LABELS[w.pluginId] || w.pluginId || '';
        // Pro-tier widgets are locked (badge + disabled toggle) for
        // Basic users — shown, not hidden, so the gate is discoverable.
        var tierLocked = (typeof window.__wg.isLocked === 'function')
          ? window.__wg.isLocked(w) : false;
        // The plugin gate lives in _render (available = enabledWidgets), so
        // this only fires for direct window.__wgRender.* API callers that
        // pass widgets outside the gated list.
        var dependencyLocked = (typeof window.__wg.isPluginUnavailable === 'function')
          ? window.__wg.isPluginUnavailable(w) : false;
        var locked = tierLocked || dependencyLocked;
        var lockHint = dependencyLocked
          ? ((PLUGIN_LABELS[w.pluginId] || w.pluginId || 'Required plugin') + ' plugin required')
          : S.t('widget.gallery.proHint', 'Pro feature — upgrade to enable');
        var proBadge = locked
          ? '<span class="wg-pro-badge" title="' + lockHint + '">🔒 ' + (dependencyLocked ? lockHint : S.t('widget.gallery.pro', 'Pro')) + '</span>'
          : '';

        return '<div class="wg-card wg-card-enter' + (locked ? ' wg-card--locked' : '') + '" data-selectable="true" data-widget-id="' + w.id + '" style="--card-accent:' + w.accent + '33;animation-delay:' + (i * 60) + 'ms" tabindex="0" role="button" aria-label="' + _escHtml(w.label) + ' ' + S.t('widget.gallery.widget', 'Widget') + '" title="' + (locked ? lockHint : S.t('widget.gallery.previewHint', 'Click to preview \u2022 Toggle to show/hide')) + '">'
          + '<div class="panel-card-chk" data-chk-id="' + w.id + '"><span class="box">\u2713</span><input type="checkbox" aria-label="' + S.t('widget.gallery.select', 'Select') + ' ' + _escHtml(w.label) + ' ' + S.t('widget.gallery.widget', 'Widget') + '" ' + (locked ? 'disabled' : '') + '></div>'
          + '<div class="wg-card-head">'
          + '<div class="wg-card-icon" style="--card-accent:' + w.accent + '">' + w.icon + '</div>'
          + '<div class="wg-card-info">'
          + '<div class="wg-card-name">' + w.label + proBadge + (typeLabel ? '<span class="wg-plugin-badge">' + typeLabel + '</span>' : '') + '</div>'
          + '<div class="wg-card-desc">' + _escHtml(w.desc) + '</div>'
          + '</div>'           + '<button type="button" class="wg-card-toggle' + (on ? ' on' : '') + '" data-toggle="' + w.id + '" aria-label="' + (locked ? S.t('widget.gallery.pro', 'Pro') + ' ' + w.label : (on ? S.t('widget.gallery.hide', 'Hide') : S.t('widget.gallery.show', 'Show')) + ' ' + w.label) + '" role="switch" aria-checked="' + on + '"' + (locked ? ' disabled aria-disabled="true"' : '') + '>'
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
          + '<th style="width:40px"><span class="sr-only">' + S.t('widget.gallery.select', 'Select') + '</span></th>'
          + '<th class="wg-th-icon" aria-label="' + S.t('widget.gallery.icon', 'Icon') + '"></th>'
          + '<th class="wg-sortable' + (sortField === 'name' ? ' wg-sorted' : '') + '" data-sort="name">' + S.t('widget.gallery.widget', 'Widget') + '<span class="wg-sort-arrow">' + nameArrow + '</span></th>'
          + (showPluginCol ? '<th class="wg-sortable' + (sortField === 'pluginId' ? ' wg-sorted' : '') + '" data-sort="pluginId">' + S.t('widget.gallery.plugin', 'Plugin') + '<span class="wg-sort-arrow">' + pluginArrow + '</span></th>' : '')
          + '<th class="wg-sortable' + (sortField === 'category' ? ' wg-sorted' : '') + '" data-sort="category">' + S.t('widget.gallery.category', 'Category') + '<span class="wg-sort-arrow">' + catArrow + '</span></th>'
          + '<th class="wg-th-on">' + S.t('widget.gallery.on', 'On') + '</th>'
          + '</tr></thead><tbody>' + _buildTableRows(widgets, visState) + '</tbody></table></div>';
      }

      if (groupBy === 'none') {
        return '<div class="wg-table-wrap"><table class="wg-table"><thead><tr>'
          + '<th style="width:40px"><span class="sr-only">' + S.t('widget.gallery.select', 'Select') + '</span></th>'
          + '<th class="wg-th-icon" aria-label="' + S.t('widget.gallery.icon', 'Icon') + '"></th>'
          + '<th class="wg-sortable' + (sortField === 'name' ? ' wg-sorted' : '') + '" data-sort="name">' + S.t('widget.gallery.widget', 'Widget') + '<span class="wg-sort-arrow">' + nameArrow + '</span></th>'
          + (showPluginCol ? '<th class="wg-sortable' + (sortField === 'pluginId' ? ' wg-sorted' : '') + '" data-sort="pluginId">' + S.t('widget.gallery.plugin', 'Plugin') + '<span class="wg-sort-arrow">' + pluginArrow + '</span></th>' : '')
          + '<th class="wg-sortable' + (sortField === 'category' ? ' wg-sorted' : '') + '" data-sort="category">' + S.t('widget.gallery.category', 'Category') + '<span class="wg-sort-arrow">' + catArrow + '</span></th>'
          + '<th class="wg-th-on">' + S.t('widget.gallery.on', 'On') + '</th>'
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
        html += '<tr class="' + groupCls + '" data-group="' + grp.cat + '"><td colspan="' + (showPluginCol ? 6 : 5) + '">'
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
        var tierLocked = (typeof window.__wg.isLocked === 'function')
          ? window.__wg.isLocked(w) : false;
        // The plugin gate lives in _render (available = enabledWidgets), so
        // this only fires for direct window.__wgRender.* API callers that
        // pass widgets outside the gated list.
        var dependencyLocked = (typeof window.__wg.isPluginUnavailable === 'function')
          ? window.__wg.isPluginUnavailable(w) : false;
        var locked = tierLocked || dependencyLocked;
        var lockHint = dependencyLocked
          ? ((PLUGIN_LABELS[w.pluginId] || w.pluginId || 'Required plugin') + ' plugin required')
          : S.t('widget.gallery.proHint', 'Pro feature — upgrade to enable');
        var proBadge = locked
          ? '<span class="wg-pro-badge" title="' + lockHint + '">🔒 ' + (dependencyLocked ? lockHint : S.t('widget.gallery.pro', 'Pro')) + '</span>'
          : '';
        return '<td class="wg-td-chk"><div class="panel-card-chk" data-chk-id="' + w.id + '"><span class="box">\u2713</span><input type="checkbox" aria-label="' + S.t('widget.gallery.select', 'Select') + ' ' + _escHtml(w.label) + ' ' + S.t('widget.gallery.widget', 'Widget') + '" ' + (locked ? 'disabled' : '') + '></div></td>'
          + '<td class="wg-td-icon">' + w.icon + '</td>'
          + '<td class="wg-td-name">' + w.label + proBadge + '</td>'
          + (showPluginCol ? '<td><span class="wg-plugin-label">' + (PLUGIN_LABELS[w.pluginId] || w.pluginId || '') + '</span></td>' : '')
          + '<td><span class="wg-td-cat">' + (CAT_ICONS[w.category] || '') + ' ' + (CAT_LABELS[w.category] || w.category) + '</span></td>'
          + '<td><button type="button" class="wg-card-toggle' + (on ? ' on' : '') + '" data-toggle="' + w.id + '" aria-label="' + (locked ? S.t('widget.gallery.pro', 'Pro') + ' ' + w.label : (on ? S.t('widget.gallery.hide', 'Hide') : S.t('widget.gallery.show', 'Show')) + ' ' + w.label) + '" role="switch" aria-checked="' + on + '"' + (locked ? ' disabled aria-disabled="true"' : '') + '><span class="wg-card-toggle-dot"></span></button></td>';
      }).join('');
    }

    // ── Empty state builder ─────────────────────────────────────────

    function _buildEmptyState(activeCat, filter, groupBy) {
      groupBy = groupBy || 'category';
      var emptyIcons = groupBy === 'plugin' ? PLUGIN_ICONS : CAT_ICONS;
      var emptyLabels = groupBy === 'plugin' ? PLUGIN_LABELS : CAT_LABELS;
      var icon = '\ud83d\udd0d';
      var title = S.t('widget.gallery.empty', 'No widgets found');
      var sub = '';
      var actionLabel = '';

      if (filter) {
        title = S.t('widget.gallery.emptyFilterPrefix', 'No matches for') + ' "' + filter + '"';
        sub = S.t('widget.gallery.emptyFilterSub', 'Try a different search term or clear the filter.');
        actionLabel = '\u2715 ' + S.t('widget.gallery.clearSearch', 'Clear search');
      } else if (activeCat !== 'all') {
        icon = emptyIcons[activeCat] || '\u25a6';
        title = S.t('widget.gallery.emptyCategoryPrefix', 'No widgets in') + ' ' + (emptyLabels[activeCat] || activeCat);
        sub = S.t('widget.gallery.emptyCategorySub', 'All widgets in this category are hidden or this category is empty.');
        actionLabel = '\u25a6 ' + S.t('widget.gallery.showAll', 'Show all');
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
