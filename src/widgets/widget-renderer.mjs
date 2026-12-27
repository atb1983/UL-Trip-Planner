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
    // Render an icon value: if it is an SVG path (contains '/') emit an
    // <img>, otherwise emit the raw emoji glyph. Spaces in SVG filenames
    // are percent-encoded for the URL.
    function _iconHtml(v) {
      if (v && v.indexOf('/') >= 0) {
        var src = v.replace(/ /g, '%20');
        return '<img class="wg-ico-img" src="' + _escAttr(src) + '" alt="" draggable="false">';
      }
      return v || '';
    }
    // Plugin-aware icon: prefer a widget-level SVG override, then the brand
    // SVG for the owning plugin (keyed by pluginId / category id); fall back
    // to the plain emoji glyph otherwise.
    function _pluginIconHtml(icon, key, widgetId) {
      var widMap = (typeof window !== 'undefined' && window.__WIDGET_ICON_SVG) || null;
      if (widgetId && widMap && widMap[widgetId]) {
        return '<img class="wg-ico-img" src="' + _escAttr(widMap[widgetId].replace(/ /g, '%20')) + '" alt="" aria-hidden="true" draggable="false">';
      }
      var wmap = (typeof window !== 'undefined' && window.__WIDGET_PLUGIN_SVG) || null;
      var pmap = (typeof window !== 'undefined' && window.__PANEL_ICON_SVG) || null;
      var src = (key && wmap && wmap[key]) || (key && pmap && pmap[key]) || null;
      if (src) {
        return '<img class="wg-ico-img" src="' + _escAttr(src.replace(/ /g, '%20')) + '" alt="" aria-hidden="true" draggable="false">';
      }
      return _iconHtml(icon);
    }

    // Full-gallery localization (user request): widget labels/descs and the
    // category/plugin names come from the data catalogue (English). Route
    // every user-visible string through S.t with the English value as the
    // fallback so the gallery renders in the active locale.
    function _wLabel(w) { return S.t('widget.gallery.w.' + w.id + '.label', w.label); }
    function _wDesc(w) { return S.t('widget.gallery.w.' + w.id + '.desc', w.desc || ''); }
    function _catLabel(cat) { return S.t('widget.gallery.cat.' + cat, CAT_LABELS[cat] || cat); }
    function _pluginLabel(pluginId) { return S.t('widget.gallery.plugin.' + pluginId, PLUGIN_LABELS[pluginId] || pluginId || ''); }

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
      var filterRaw = (opts.filter || '').trim();
      // Accent- and case-insensitive matching (user request 2026-11-30: "when
      // filtering ignore accents … any search input"). The fold is the app's
      // ONE rule (`window._sharedPanel.foldSearch`); the inline copy covers a
      // harness that mounts the gallery without the shell bridge. The RAW term
      // is kept for the empty-state copy, which has to quote what was typed.
      var _wgFold = function (value) {
        var S0 = (typeof window !== 'undefined') ? window._sharedPanel : null;
        if (S0 && typeof S0.foldSearch === 'function') return S0.foldSearch(value);
        var s = String(value == null ? '' : value);
        try { s = s.normalize('NFD').replace(/[\u0300-\u036f]/g, ''); } catch (_) { /* raw */ }
        return s.toLowerCase().trim();
      };
      var filter = _wgFold(filterRaw);
      var view = opts.view || persistedView || 'grid';
      var activeCat = opts.category || persistedCategory || 'all';
      var surface = opts.surface || 'all'; // 'all' | 'dash' | 'trip' | 'hidden'
      // Group-by preference: explicit opts > session-sticky _wgGroupBy >
      // persisted td_widget_groupby > default 'plugin' (user request:
      // group by plugin is the default value).
      var persistedGroupBy = window.__wgSort.persistedGroupBy;
      var groupBy = opts.groupBy || window._wgGroupBy || persistedGroupBy || 'plugin';
      window._wgGroupBy = groupBy;
      var categories = _buildCategories(groupBy);

      // The gallery shows only widgets whose owning plugin is enabled.
      // Widgets from disabled plugins are hidden entirely (Pro-tier widgets
      // whose plugin IS enabled still render locked for basic users).
      var available = (typeof window.__wg.enabledWidgets === 'function')
        ? window.__wg.enabledWidgets() : WIDGETS;

      // Filter — matching field depends on group-by mode, plus the
      // per-surface scope filter (All / On Dashboard / In Active Trip /
      // Hidden everywhere).
      var filtered = available.filter(function (w) {
        var matchSearch = !filter || _wgFold(w.label).indexOf(filter) >= 0 || _wgFold(w.id).indexOf(filter) >= 0 || (w.desc && _wgFold(w.desc).indexOf(filter) >= 0) || (w.pluginId && _wgFold(w.pluginId).indexOf(filter) >= 0);
        var matchCat = activeCat === 'all' || (groupBy === 'plugin' ? (w.pluginId || 'standalone') === activeCat : w.category === activeCat);
        var matchSurface = _matchSurface(w, visState, surface);
        return matchSearch && matchCat && matchSurface;
      });

      // Sort for table view (visState enables Dash/Trip column sorting by
      // the widget's visibility on that surface).
      var sortField = window.__wgSort.field;
      var sortDir = window.__wgSort.dir;
      if (view === 'table') {
        filtered = _sortWidgets(filtered, sortField, sortDir, visState);
      }

      // ── Category/plugin chips (source depends on group-by mode) ──
      var chipIcons = groupBy === 'plugin' ? PLUGIN_ICONS : CAT_ICONS;
      var catChipsHtml = categories.map(function (cat) {
        var active = cat.id === activeCat ? ' wg-cat-active' : '';
        // Chip labels come from the data catalogue (English); route them
        // through the locale-aware helpers so chips render in the active
        // language (group headers already do this).
        var chipLabel = cat.id === 'all'
          ? S.t('widget.gallery.all', 'All')
          : (groupBy === 'plugin' ? _pluginLabel(cat.id) : _catLabel(cat.id));
        return '<button type="button" class="wg-cat-chip' + active + '" data-cat="' + cat.id + '">'
           + '<span class="wg-cat-chip-ico">' + _pluginIconHtml(chipIcons[cat.id] || '\u25a6', cat.id) + '</span> '
          + chipLabel + '<span class="wg-cat-count">' + cat.count + '</span></button>';
      }).join('');

      // ── Items ──
      var itemsHtml = '';
      if (filtered.length === 0) {
        itemsHtml = _buildEmptyState(activeCat, filterRaw, groupBy, surface);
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
        + '<div class="hero-icon hero-icon--sm wg-hero-robot-tile" aria-hidden="true"><img class="wg-hero-robot" src="assets/svg/plugins/widget.svg" alt="" draggable="false"></div>'
        + '<div class="wg-hero-head">'
        + '<div class="wg-hero-title">' + S.t('widget.gallery.title', 'Widget Gallery') + '</div>'
        + '<p class="wg-hero-desc">' + S.t('widget.gallery.desc', 'Manage dashboard widgets \u2014 toggle visibility, configure plugins, and more.') + '</p>'
        + '</div>'
        + '<div class="panel-overflow-wrap" id="wg-overflow-wrap">'
        + '<button class="panel-btn panel-btn-ghost panel-btn-sm panel-overflow-btn" id="wg-overflow-btn" type="button" title="View, group & visibility options" aria-haspopup="true" aria-expanded="false"><span aria-hidden="true">\u22ef</span></button>'
        + '<div class="panel-overflow-popover" id="wg-overflow-popover" role="menu" hidden>'
        + '<div class="panel-overflow-section"><div class="panel-overflow-section-label">' + S.t('widget.gallery.view', 'View') + '</div>'
        + '<div class="panel-overflow-row"><button class="panel-overflow-chk" id="wg-ov-grid" role="menuitemradio" aria-checked="' + (view === 'grid' ? 'true' : 'false') + '"><svg class="ul-ico-svg" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><rect x="3" y="3" width="7" height="7"></rect><rect x="14" y="3" width="7" height="7"></rect><rect x="14" y="14" width="7" height="7"></rect><rect x="3" y="14" width="7" height="7"></rect></svg> ' + S.t('widget.gallery.grid', 'Grid') + '</button><button class="panel-overflow-chk" id="wg-ov-table" role="menuitemradio" aria-checked="' + (view === 'table' ? 'true' : 'false') + '"><svg class="ul-ico-svg" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M4 6h16"></path><path d="M4 12h16"></path><path d="M4 18h16"></path></svg> ' + S.t('widget.gallery.table', 'Table') + '</button></div>'
        + '</div>'
        + '<div class="panel-overflow-section"><div class="panel-overflow-section-label">' + S.t('widget.gallery.groupBy', 'Group By') + '</div>'
        + '<div class="panel-overflow-row"><button class="panel-overflow-chk" id="wg-ov-grp-cat" role="menuitemradio" aria-checked="' + (groupBy === 'category' ? 'true' : 'false') + '"><svg class="ul-ico-svg" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M3 7h5l2 2h11v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"></path><path d="M3 7V5a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2"></path></svg> ' + S.t('widget.gallery.category', 'Category') + '</button><button class="panel-overflow-chk" id="wg-ov-grp-plugin" role="menuitemradio" aria-checked="' + (groupBy === 'plugin' ? 'true' : 'false') + '"><svg class="ul-ico-svg" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M9 3v3a3 3 0 0 0 6 0V3"></path><path d="M9 21v-3a3 3 0 0 1 6 0v3"></path><rect x="7" y="7" width="10" height="10" rx="2"></rect></svg> ' + S.t('widget.gallery.plugin', 'Plugin') + '</button><button class="panel-overflow-chk" id="wg-ov-grp-none" role="menuitemradio" aria-checked="' + (groupBy === 'none' ? 'true' : 'false') + '"><svg class="ul-ico-svg" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><circle cx="12" cy="12" r="9"></circle><path d="M8 12h8"></path></svg> ' + S.t('widget.gallery.off', 'Off') + '</button></div>'
        + '</div>'
        + '<div class="panel-overflow-divider"></div>'
        + '<button class="panel-overflow-action" id="wg-reset" role="menuitem" title="' + S.t('widget.gallery.resetHint', 'Restore widget visibility to default values') + '">\u21ba ' + S.t('widget.gallery.reset', 'Reset visibility') + '</button>'
        + '</div>'
        + '</div>'
        + '</div>'
        + '<div class="wg-hero-stats">'
        + '<div class="wg-hero-stats-left">'
        + '<span class="wg-hero-stat"><span class="wg-hero-stat-value">' + available.length + '</span> ' + S.t('widget.gallery.total', 'total') + '</span>'
        + '<span class="wg-hero-stat"><span class="wg-hero-stat-value">' + visibleCount + '</span> ' + S.t('widget.gallery.shown', 'shown') + '</span>'
        + '</div>'
        + '<div class="wg-search-wrap wg-hero-search">'
        + '<span class="wg-search-icon" aria-hidden="true"><svg class="ul-ico-svg" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><circle cx="11" cy="11" r="7"></circle><path d="m20 20-3.5-3.5"></path></svg></span>'
        + '<input type="text" class="search-input-canonical" id="wg-search" placeholder="' + S.t('widget.gallery.searchPlaceholder', 'Filter widgets\u2026') + '" value="' + _escAttr(opts.filter || '') + '" autocomplete="off" />'
        + '<button type="button" class="wg-search-clear is-hidden" id="wg-search-clear" aria-label="' + S.t('widget.gallery.clearSearch', 'Clear search') + '"><svg class="ul-ico-svg" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M6 6l12 12"></path><path d="M18 6 6 18"></path></svg></button>'
        + '</div>'
        + '</div>'
        + '</div>'
        // ── Category / plugin filter (chips group by the current Group By
        // mode, so the header names the active grouping) ──
        + '<div class="wg-filter-label">' + (groupBy === 'plugin' ? S.t('widget.gallery.plugin', 'Plugin') : S.t('widget.gallery.category', 'Category')) + '</div>'
        + '<div class="wg-categories" id="wg-categories">' + catChipsHtml + '</div>'
        // ── Surface scope filter (mockup: widget-gallery-v2) ──
        // One chip per surface + a "hidden in both" chip. Filtering by
        // surface never persists — it is a view filter like search.
        + '<div class="wg-filter-label">' + S.t('widget.gallery.surfaces', 'Surfaces') + '</div>'
        + '<div class="wg-surface-chips" id="wg-surface-chips" role="group" aria-label="' + S.t('widget.gallery.surfaces', 'Surfaces') + '">' + _buildSurfaceChips(surface) + '</div>'
        // ── Filter-active indicator (icon/label source matches group-by mode) ──
        + (activeCat !== 'all' ? '<div class="wg-filter-indicator" id="wg-filter-indicator"><span class="wg-fi-label">' + S.t('widget.gallery.showing', 'Showing') + '</span> <span class="wg-fi-name">' + (chipIcons[activeCat] || '\u25a6') + ' ' + (groupBy === 'plugin' ? _pluginLabel(activeCat) : _catLabel(activeCat)) + '</span><span class="wg-fi-count">' + filtered.length + '</span><button type="button" class="wg-filter-clear" id="wg-filter-clear" aria-label="' + S.t('widget.gallery.clearFilter', 'Clear filter') + '"><svg class="ul-ico-svg" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M6 6l12 12"></path><path d="M18 6 6 18"></path></svg></button></div>' : '')
      // ── Body (flex: gallery main + preview overlay) ──
      + '<div class="wg-body">'
      + '<div class="wg-body-main">'
      + (view === 'table' ? itemsHtml : '<div class="wg-grid" id="wg-grid">' + itemsHtml + '</div>')
      + '</div>'
      + '</div>'
      // ── Selection actions (sticky bottom bulk bar) ──
        + '<div class="wg-toolbar wg-toolbar--selection wg-toolbar--bottom">'
        + '<div class="panel-bulk-bar gc-bulk-bar wg-bulk-bar show" id="gc-bulk-bar" aria-live="polite">'
        + '<span class="panel-bulk-count wg-bulk-count"><span class="n" id="wg-sel-count-num">0</span> ' + S.t('widget.gallery.selected', 'selected') + '</span>'
        + '<div class="panel-bulk-actions wg-bulk-actions">'
        + '<button type="button" class="panel-btn panel-btn-sm panel-btn-ghost" id="wg-select-all-visible" title="' + S.t('widget.gallery.selectAllVisible', 'Select all') + '">' + S.t('widget.gallery.selectAllVisible', 'Select all') + '</button>'
        + '<button type="button" class="panel-btn panel-btn-sm panel-btn-accent" id="wg-show-selected" disabled>' + S.t('widget.gallery.showSelected', 'Show selected') + '</button>'
        + '<button type="button" class="panel-btn panel-btn-sm panel-btn-danger" id="wg-hide-selected" disabled>' + S.t('widget.gallery.hideSelected', 'Hide selected') + '</button>'
        + '<span class="wg-bulk-sep" aria-hidden="true"></span>'
        + '<button type="button" class="panel-btn panel-btn-sm panel-btn-ghost" id="wg-clear-selection" title="' + S.t('widget.gallery.clearSelection', 'Clear selection') + '">' + S.t('widget.gallery.clearSelection', 'Clear selection') + '</button>'
        + '</div>'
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
          if (!groupMap[key]) {
            groupMap[key] = { cat: key, label: _pluginLabel(key), icon: PLUGIN_ICONS[key] || '\ud83d\udd0c', widgets: [] };
            groups.push(groupMap[key]);
          }
          groupMap[key].widgets.push(w);
        });
      } else {
        widgets.forEach(function (w) {
          var cat = w.category;
          if (!groupMap[cat]) {
            groupMap[cat] = { cat: cat, label: _catLabel(cat), icon: CAT_ICONS[cat] || '\u25a6', widgets: [] };
            groups.push(groupMap[cat]);
          }
          groupMap[cat].widgets.push(w);
        });
      }

      var collapsedGroups = window.__wgSort.collapsedGroups;
      var html = '';
      groups.forEach(function (grp) {
        var collapsed = !!collapsedGroups[grp.cat];
        // Group header tint mirrors the canonical per-widget accent
        // (the owning plugin/widget tint family from the catalogue, e.g.
        // weather=sky blue, gear=red, insights=teal). Keeps the header in
        // sync with the plugin's real tint instead of the shared blue accent.
        var accent = (grp.widgets[0] && grp.widgets[0].accent) || '';
        var accentStyle = accent ? ' style="--gs-accent:' + accent + '"' : '';
        html += '<div class="wg-grid-section' + (collapsed ? ' collapsed' : '') + '" data-grid-group="' + grp.cat + '">'
          + '<div class="wg-grid-section-head" data-grid-group-head="' + grp.cat + '"' + accentStyle + '>'
          + '<span class="gs-ico">' + _pluginIconHtml(grp.icon, grp.cat) + '</span>'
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
        var typeLabel = _pluginLabel(w.pluginId);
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
          ? (_pluginLabel(w.pluginId) + ' ' + S.t('widget.gallery.pluginRequired', 'plugin required'))
          : S.t('widget.gallery.proHint', 'Advanced feature — upgrade to enable');
        var proBadge = locked
          ? '<span class="wg-pro-badge" title="' + lockHint + '">🔒 ' + (dependencyLocked ? lockHint : S.t('widget.gallery.pro', 'Pro')) + '</span>'
          : '';

        // Card opens preview; explicit switches control visibility; checkbox selects for bulk actions.
        var _wgSel = (typeof window !== 'undefined' && window._wgSelected) || null;
        var isSelected = !!(_wgSel && _wgSel.has(w.id));
        return '<div class="wg-card wg-card-enter' + (locked ? ' wg-card--locked' : '') + (isSelected ? ' wg-card--selected' : '') + '" data-widget-id="' + w.id + '" style="--card-accent:' + w.accent + '33;animation-delay:' + (i * 60) + 'ms" tabindex="' + (locked ? '-1' : '0') + '" role="button" aria-label="' + _escHtml(_wLabel(w)) + ' — ' + S.t('widget.gallery.clickToPreview', 'Click to preview') + '">'
          + '<div class="wg-card-head">'
          // The selection control leads the row (user request) and is revealed
          // on hover, so the widget's icon is still the first thing read at
          // rest. It keeps its slot while hidden (see .wg-card .wg-select-check)
          // so showing it never shifts the icon.
          + '<button type="button" class="wg-select-check' + (isSelected ? ' is-selected' : '') + '" data-select-widget="' + w.id + '" aria-pressed="' + (isSelected ? 'true' : 'false') + '" aria-label="' + S.t('widget.gallery.select', 'Select') + ' ' + _escHtml(_wLabel(w)) + '" title="' + S.t('widget.gallery.select', 'Select') + '"' + (locked ? ' disabled' : '') + '><span class="wg-select-check-box" aria-hidden="true"></span></button>'
           + '<div class="wg-card-icon" style="--card-accent:' + w.accent + '">' + _pluginIconHtml(w.icon, w.pluginId, w.id) + '</div>'
          + '<div class="wg-card-info">'
          + '<div class="wg-card-name">' + _wLabel(w) + proBadge + (typeLabel ? '<span class="wg-plugin-badge">' + typeLabel + '</span>' : '') + '</div>'
          + '<div class="wg-card-desc">' + _escHtml(_wDesc(w)) + '</div>'
          + '<div class="wg-card-preview-hint" aria-hidden="true"><span class="wg-card-preview-ico">' + ((window.UL_ICONS || {}).svgEye || '') + '</span> ' + S.t('widget.gallery.clickToPreview', 'Click to preview') + '</div>'
          + '</div>'
          + '</div>'
          + _buildScopesBlock(w, visState, locked)
          + '</div>';
      }).join('');
    }

    // ── Table view builder (grouped by category, sortable) ────────

    function _buildTableView(widgets, visState, activeCat, groupBy) {
      var sortField = window.__wgSort.field;
      var sortDir = window.__wgSort.dir;
      var nameArrow = '', catArrow = '', pluginArrow = '', dashArrow = '', tripArrow = '';
      if (sortField === 'name') nameArrow = sortDir === 'asc' ? ' \u25b2' : ' \u25bc';
      if (sortField === 'pluginId') pluginArrow = sortDir === 'asc' ? ' \u25b2' : ' \u25bc';
      if (sortField === 'category') catArrow = sortDir === 'asc' ? ' \u25b2' : ' \u25bc';
      if (sortField === 'dash') dashArrow = sortDir === 'asc' ? ' \u25b2' : ' \u25bc';
      if (sortField === 'trip') tripArrow = sortDir === 'asc' ? ' \u25b2' : ' \u25bc';

      var showPluginCol = true;

      if (activeCat !== 'all') {
        return '<div class="wg-table-wrap"><table class="wg-table"><thead><tr>'
          + '<th class="wg-th-sel" aria-label="' + S.t('widget.gallery.select', 'Select') + '"></th>'
          + '<th class="wg-th-icon" aria-label="' + S.t('widget.gallery.icon', 'Icon') + '"></th>'
          + '<th class="wg-sortable' + (sortField === 'name' ? ' wg-sorted' : '') + '" data-sort="name">' + S.t('widget.gallery.widget', 'Widget') + '<span class="wg-sort-arrow">' + nameArrow + '</span></th>'
          + (showPluginCol ? '<th class="wg-sortable' + (sortField === 'pluginId' ? ' wg-sorted' : '') + '" data-sort="pluginId">' + S.t('widget.gallery.plugin', 'Plugin') + '<span class="wg-sort-arrow">' + pluginArrow + '</span></th>' : '')
          + '<th class="wg-sortable' + (sortField === 'category' ? ' wg-sorted' : '') + '" data-sort="category">' + S.t('widget.gallery.category', 'Category') + '<span class="wg-sort-arrow">' + catArrow + '</span></th>'
          + '<th class="wg-sortable wg-th-dash' + (sortField === 'dash' ? ' wg-sorted' : '') + '" data-sort="dash">' + S.t('widget.gallery.dashShort', 'Dash') + '<span class="wg-sort-arrow">' + dashArrow + '</span></th>'
          + '<th class="wg-sortable wg-th-trip' + (sortField === 'trip' ? ' wg-sorted' : '') + '" data-sort="trip">' + S.t('widget.gallery.tripShort', 'Trip') + '<span class="wg-sort-arrow">' + tripArrow + '</span></th>'
          + '</tr></thead><tbody>' + _buildTableRows(widgets, visState) + '</tbody></table></div>';
      }

      if (groupBy === 'none') {
        return '<div class="wg-table-wrap"><table class="wg-table"><thead><tr>'
          + '<th class="wg-th-sel" aria-label="' + S.t('widget.gallery.select', 'Select') + '"></th>'
          + '<th class="wg-th-icon" aria-label="' + S.t('widget.gallery.icon', 'Icon') + '"></th>'
          + '<th class="wg-sortable' + (sortField === 'name' ? ' wg-sorted' : '') + '" data-sort="name">' + S.t('widget.gallery.widget', 'Widget') + '<span class="wg-sort-arrow">' + nameArrow + '</span></th>'
          + (showPluginCol ? '<th class="wg-sortable' + (sortField === 'pluginId' ? ' wg-sorted' : '') + '" data-sort="pluginId">' + S.t('widget.gallery.plugin', 'Plugin') + '<span class="wg-sort-arrow">' + pluginArrow + '</span></th>' : '')
          + '<th class="wg-sortable' + (sortField === 'category' ? ' wg-sorted' : '') + '" data-sort="category">' + S.t('widget.gallery.category', 'Category') + '<span class="wg-sort-arrow">' + catArrow + '</span></th>'
          + '<th class="wg-sortable wg-th-dash' + (sortField === 'dash' ? ' wg-sorted' : '') + '" data-sort="dash">' + S.t('widget.gallery.dashShort', 'Dash') + '<span class="wg-sort-arrow">' + dashArrow + '</span></th>'
          + '<th class="wg-sortable wg-th-trip' + (sortField === 'trip' ? ' wg-sorted' : '') + '" data-sort="trip">' + S.t('widget.gallery.tripShort', 'Trip') + '<span class="wg-sort-arrow">' + tripArrow + '</span></th>'
          + '</tr></thead><tbody>' + _buildTableRows(widgets, visState) + '</tbody></table></div>';
      }

      var groups = [];
      var groupMap = {};

      if (groupBy === 'plugin') {
        widgets.forEach(function (w) {
          var key = w.pluginId || 'standalone';
          if (!groupMap[key]) {
            groupMap[key] = { cat: key, label: _pluginLabel(key), icon: PLUGIN_ICONS[key] || '\ud83d\udd0c', widgets: [] };
            groups.push(groupMap[key]);
          }
          groupMap[key].widgets.push(w);
        });
      } else {
        widgets.forEach(function (w) {
          var cat = w.category;
          if (!groupMap[cat]) {
            groupMap[cat] = { cat: cat, label: _catLabel(cat), icon: CAT_ICONS[cat] || '\u25a6', widgets: [] };
            groups.push(groupMap[cat]);
          }
          groupMap[cat].widgets.push(w);
        });
      }

      var collapsedGroups = window.__wgSort.collapsedGroups;
      var html = '<thead><tr>'
        + '<th class="wg-th-sel" aria-label="' + S.t('widget.gallery.select', 'Select') + '"></th>'
        + '<th class="wg-th-icon" aria-label="' + S.t('widget.gallery.icon', 'Icon') + '"></th>'
        + '<th class="wg-sortable' + (sortField === 'name' ? ' wg-sorted' : '') + '" data-sort="name">' + S.t('widget.gallery.widget', 'Widget') + '<span class="wg-sort-arrow">' + nameArrow + '</span></th>'
        + '<th class="wg-sortable' + (sortField === 'category' ? ' wg-sorted' : '') + '" data-sort="category">' + S.t('widget.gallery.category', 'Category') + '<span class="wg-sort-arrow">' + catArrow + '</span></th>'
        + '<th class="wg-sortable wg-th-dash' + (sortField === 'dash' ? ' wg-sorted' : '') + '" data-sort="dash">' + S.t('widget.gallery.dashShort', 'Dash') + '<span class="wg-sort-arrow">' + dashArrow + '</span></th>'
        + '<th class="wg-sortable wg-th-trip' + (sortField === 'trip' ? ' wg-sorted' : '') + '" data-sort="trip">' + S.t('widget.gallery.tripShort', 'Trip') + '<span class="wg-sort-arrow">' + tripArrow + '</span></th>'
        + '</tr></thead><tbody>';
      groups.forEach(function (grp) {
        var collapsed = !!collapsedGroups[grp.cat];
        var accent = (grp.widgets[0] && grp.widgets[0].accent) || '';
        var accentStyle = accent ? ' style="--gs-accent:' + accent + '"' : '';
        var groupCls = 'wg-group-head' + (collapsed ? ' collapsed' : '');
        html += '<tr class="' + groupCls + '" data-group="' + grp.cat + '"' + accentStyle + '><td colspan="6">'
          + '<div class="wg-group-head-inner">'
           + '<span class="wg-group-ico">' + _iconHtml(grp.icon) + '</span>'
          + '<span class="wg-group-label">' + grp.label + '</span>'
          + '<span class="wg-group-cnt">' + grp.widgets.length + '</span>'
          + '<span class="wg-sec-chevron" aria-hidden="true">\u25be</span>'
          + '</div>'
          + '</td></tr>';
        grp.widgets.forEach(function (w) {
          html += '<tr data-widget-id="' + w.id + '" class="wg-group-row' + (collapsed ? ' hidden' : '') + '" data-group-row="' + grp.cat + '">' + _buildTableRows([w], visState, true) + '</tr>';
        });
      });
      html += '</tbody>';
      return '<div class="wg-table-wrap"><table class="wg-table">' + html + '</table></div>';
    }

    function _buildTableRows(widgets, visState, isGrouped) {
      var showPluginCol = !isGrouped;
      var _wgSel = (typeof window !== 'undefined' && window._wgSelected) || null;
      return widgets.map(function (w) {
        var tierLocked = (typeof window.__wg.isLocked === 'function')
          ? window.__wg.isLocked(w) : false;
        var dependencyLocked = (typeof window.__wg.isPluginUnavailable === 'function')
          ? window.__wg.isPluginUnavailable(w) : false;
        var locked = tierLocked || dependencyLocked;
        var lockHint = dependencyLocked
          ? (_pluginLabel(w.pluginId) + ' ' + S.t('widget.gallery.pluginRequired', 'plugin required'))
          : S.t('widget.gallery.proHint', 'Advanced feature — upgrade to enable');
        var proBadge = locked
          ? '<span class="wg-pro-badge" title="' + lockHint + '">🔒 ' + (dependencyLocked ? lockHint : S.t('widget.gallery.pro', 'Pro')) + '</span>'
          : '';
        var isSelected = !!(_wgSel && _wgSel.has(w.id));
        var selCell = '<td class="wg-td-sel"><button type="button" class="wg-select-check' + (isSelected ? ' is-selected' : '') + '" data-select-widget="' + w.id + '" aria-pressed="' + (isSelected ? 'true' : 'false') + '" aria-label="' + S.t('widget.gallery.select', 'Select') + ' ' + _escHtml(_wLabel(w)) + '" title="' + S.t('widget.gallery.select', 'Select') + '"' + (locked ? ' disabled' : '') + '><span class="wg-select-check-box" aria-hidden="true"></span></button></td>';
        return selCell
          + '<td class="wg-td-icon">' + _pluginIconHtml(w.icon, w.pluginId) + '</td>'
          + '<td class="wg-td-name"><span class="wg-td-name-main">' + _wLabel(w) + proBadge + '</span><span class="wg-td-preview-hint">' + S.t('widget.gallery.clickToPreview', 'Click to preview') + '</span></td>'
          + (showPluginCol ? '<td><span class="wg-plugin-label">' + _pluginLabel(w.pluginId) + '</span></td>' : '')
          + '<td><span class="wg-td-cat">' + (CAT_ICONS[w.category] || '') + ' ' + _catLabel(w.category) + '</span></td>'
          + '<td>' + _surfaceSwitchHtml(w, visState, 'dash', locked) + '</td>'
          + '<td>' + _surfaceSwitchHtml(w, visState, 'trip', locked) + '</td>';
      }).join('');
    }

    // ── Empty state builder ─────────────────────────────────────────

    function _buildEmptyState(activeCat, filter, groupBy, surface) {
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
      } else if (surface && surface !== 'all') {
        title = S.t('widget.gallery.emptySurfacePrefix', 'No widgets match this surface filter');
        sub = S.t('widget.gallery.emptySurfaceSub', 'Try another surface, or toggle a widget on to show it there.');
        actionLabel = '\u25a6 ' + S.t('widget.gallery.surfaceAll', 'All');
      } else if (activeCat !== 'all') {
        icon = emptyIcons[activeCat] || '\u25a6';
        var catName = (groupBy === 'plugin') ? _pluginLabel(activeCat) : _catLabel(activeCat);
        title = S.t('widget.gallery.emptyCategoryPrefix', 'No widgets in') + ' ' + catName;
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

    // ── Surface scope helpers ──────────────────────────────────────

    /** True when a widget matches the surface scope filter. 'hidden'
     *  matches widgets that are not shown on ANY surface they support
     *  (unavailable surfaces count as hidden). */
    function _matchSurface(w, visState, surface) {
      if (surface === 'all') return true;
      var wg = window.__wg;
      var isDash = wg.isVisibleOnSurface(w, 'dash', visState);
      var isTrip = wg.isVisibleOnSurface(w, 'trip', visState);
      if (surface === 'dash') return isDash === true;
      if (surface === 'trip') return isTrip === true;
      return isDash !== true && isTrip !== true;
    }

    /** The four surface filter chips (All / On Dashboard / In Active Trip /
     *  Hidden everywhere). */
    function _buildSurfaceChips(surface) {
      var chips = [
        { id: 'all', label: S.t('widget.gallery.surfaceAll', 'All') },
        { id: 'dash', label: '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><rect x="3" y="3" width="8" height="8" rx="1.5"></rect><rect x="13" y="3" width="8" height="5" rx="1.5"></rect><rect x="13" y="10" width="8" height="11" rx="1.5"></rect><rect x="3" y="13" width="8" height="8" rx="1.5"></rect></svg> ' + S.t('widget.gallery.surfaceDash', 'Only Dashboard') },
        { id: 'trip', label: '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><circle cx="12" cy="12" r="9"></circle><path d="M12 3v18"></path><path d="M3 12h18"></path><path d="M12 7l3 5-3 5-3-5z"></path></svg> ' + S.t('widget.gallery.surfaceTrip', 'Only Active Trip') },
        { id: 'hidden', label: '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M3 3l18 18"></path><path d="M10.6 6.2A9.9 9.9 0 0 1 12 6c6.5 0 10 7 10 7a17 17 0 0 1-3.2 4.1"></path><path d="M6.2 6.2A16.6 16.6 0 0 0 2 13s3.5 7 10 7a10 10 0 0 0 4.3-.9"></path><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2"></path></svg> ' + S.t('widget.gallery.surfaceHidden', 'Hidden in both') },
      ];
      return chips.map(function (c) {
        var active = c.id === surface ? ' wg-surface-active' : '';
        return '<button type="button" class="wg-surface-chip' + active + '" data-surface="' + c.id + '" aria-pressed="' + (c.id === surface) + '">' + c.label + '</button>';
      }).join('');
    }

    /** The grid card's two-surface scopes block. */
    function _buildScopesBlock(w, visState, locked) {
      return '<div class="wg-scopes">'
        + '<div class="wg-scope-grid">'
        + '<div class="wg-scope wg-scope--dash"><span class="wg-scope-label"><span class="si" aria-hidden="true"><svg class="ul-ico-svg" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><rect x="3" y="3" width="8" height="8" rx="1.5"></rect><rect x="13" y="3" width="8" height="5" rx="1.5"></rect><rect x="13" y="10" width="8" height="11" rx="1.5"></rect><rect x="3" y="13" width="8" height="8" rx="1.5"></rect></svg></span> ' + S.t('widget.gallery.dash', 'Home') + '</span>' + _surfaceSwitchHtml(w, visState, 'dash', locked) + '</div>'
        + '<div class="wg-scope wg-scope--trip"><span class="wg-scope-label"><span class="si" aria-hidden="true"><svg class="ul-ico-svg" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><circle cx="12" cy="12" r="9"></circle><path d="M12 3v18"></path><path d="M3 12h18"></path><path d="M12 7l3 5-3 5-3-5z"></path></svg></span> ' + S.t('widget.gallery.trip', 'Active Trip') + '</span>' + _surfaceSwitchHtml(w, visState, 'trip', locked) + '</div>'
        + '</div>'
        + '</div>';
    }

    /** One availability-aware surface switch ('dash' | 'trip'). Renders a
     *  greyed n/a chip when the widget has no slot on that surface. */
    function _surfaceSwitchHtml(w, visState, surface, locked) {
      var wg = window.__wg;
      var avail = wg.surfaceKeys(w, surface).length > 0;
      if (!avail) {
        return '<span class="wg-scope-na" aria-hidden="true">' + S.t('widget.gallery.na', 'n/a') + '</span>';
      }
      var on = wg.isVisibleOnSurface(w, surface, visState);
      var attr = surface === 'trip' ? 'data-toggle-trip' : 'data-toggle-dash';
      var label = surface === 'trip' ? S.t('widget.gallery.trip', 'Active Trip') : S.t('widget.gallery.dash', 'Home');
      return '<button type="button" class="wg-scope-switch' + (on ? ' on' : '') + '" ' + attr + '="' + w.id + '" role="switch" aria-checked="' + on + '" aria-label="' + label + ' \u00b7 ' + _wLabel(w) + '" title="' + label + '"' + (locked ? ' disabled aria-disabled="true"' : '') + '><span class="wg-scope-switch-dot"></span></button>';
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
