/**
 * SavedRoutesWidget.mjs — dashboard saved-routes widget.
 * ======================================================
 *
 * Shows a compact summary of saved routes from localStorage (td_saved_routes):
 * a 3-chip stats strip (routes / total km / activities), up to 3 recent
 * route rows, and a "View all" footer. Clicking any row opens the Saved
 * Routes right panel with that route pre-selected (deep-link via
 * globalRightInspector.mountPanel('saved-routes', { routeId })); clicking
 * the footer/CTA opens the panel directly.
 *
 * Mirrors the ForecastWidget pattern: BaseWidget chrome, mini-preview for
 * collapsed state, empty state CTA, and PluginEventBus re-render on updates.
 *
 * Mount contract:
 *   window.mountSavedRoutesWidget(slotEl, props)
 *   window.unmountSavedRoutesWidget(slotEl)
 *   window.refreshSavedRoutesWidget(slotEl, data)
 *
 * Data source: localStorage key `td_saved_routes` (same as SavedRoutesPanel).
 *
 * ESM module (PR-R4.5 Slice 1) — real exports, imported by index-shell
 */

  'use strict';

  var SR_CSS = ''
    + '.sr-widget-root{font-family:Inter,-apple-system,BlinkMacSystemFont,system-ui,sans-serif}'
    + '.sr-widget-root .sr-w-body{padding:4px 2px 6px}'
    // ── Summary chips strip ──
    + '.sr-summary-strip{display:flex;gap:6px;margin-bottom:8px}'
    + '.sr-sum-chip{flex:1;min-width:0;background:rgba(255,255,255,0.03);border:1px solid rgba(255,255,255,0.06);border-radius:8px;padding:6px 4px;text-align:center;transition:border-color 0.15s ease}'
    + '.sr-sum-chip:hover{border-color:rgba(6,182,212,0.25)}'
    + '.sr-sum-val{font-family:Sora,sans-serif;font-weight:850;font-size:13px;color:var(--text-primary,#f8fafc);line-height:1.1;font-variant-numeric:tabular-nums}'
    + '.sr-sum-val.accent{color:var(--accent,#06b6d4)}'
    + '.sr-sum-val.green{color:var(--success,#10b981)}'
    + '.sr-sum-lbl{font-size:7.5px;font-weight:800;color:var(--text-tertiary,#64748b);text-transform:uppercase;letter-spacing:0.5px;margin-top:2px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}'
    // ── Route rows (clickable) ──
    + '.sr-route-row{display:flex;align-items:center;gap:8px;padding:6px 8px;border-radius:8px;background:rgba(255,255,255,0.025);border:1px solid rgba(255,255,255,0.05);cursor:pointer;transition:background 0.15s ease,border-color 0.15s ease,transform 0.15s ease}'
    + '.sr-route-row:hover{background:rgba(6,182,212,0.08);border-color:rgba(6,182,212,0.25);transform:translateX(2px)}'
    + '.sr-route-row:focus-visible{outline:2px solid var(--accent,#06b6d4);outline-offset:2px}'
    + '.sr-route-ico{font-size:15px;flex-shrink:0;width:26px;height:26px;border-radius:7px;background:rgba(6,182,212,0.10);border:1px solid rgba(6,182,212,0.18);display:flex;align-items:center;justify-content:center}'
    + '.sr-route-name{font-family:Sora,sans-serif;font-weight:800;font-size:11px;color:var(--text-primary,#f8fafc);flex:1;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}'
    + '.sr-route-meta{font-size:9px;color:var(--text-tertiary,#64748b);font-weight:700;white-space:nowrap;font-variant-numeric:tabular-nums}'
    + '.sr-route-badge{font-size:7px;font-weight:800;padding:2px 6px;border-radius:4px;text-transform:uppercase;letter-spacing:0.3px;flex-shrink:0}'
    + '.sr-route-badge.hiking{background:rgba(16,185,129,0.12);color:var(--success,#10b981);border:1px solid rgba(16,185,129,0.25)}'
    + '.sr-route-badge.cycling{background:rgba(6,182,212,0.12);color:var(--accent,#06b6d4);border:1px solid rgba(6,182,212,0.25)}'
    + '.sr-route-badge.running{background:rgba(245,158,11,0.12);color:var(--warning,#f59e0b);border:1px solid rgba(245,158,11,0.25)}'
    + '.sr-route-badge.walking{background:rgba(148,163,184,0.12);color:var(--text-secondary,#94a3b8);border:1px solid rgba(148,163,184,0.25)}'
    + '.sr-route-list{display:flex;flex-direction:column;gap:5px}'
    // ── View-all footer ──
    + '.sr-view-all{display:flex;align-items:center;justify-content:center;gap:5px;margin-top:8px;padding:6px 8px;border-radius:8px;border:1px dashed rgba(6,182,212,0.3);background:rgba(6,182,212,0.05);color:var(--accent,#06b6d4);font-size:9.5px;font-weight:800;text-transform:uppercase;letter-spacing:0.5px;cursor:pointer;transition:all 0.15s ease;font-family:inherit}'
    + '.sr-view-all:hover{background:rgba(6,182,212,0.12);border-color:rgba(6,182,212,0.5)}'
    + '.sr-view-all:focus-visible{outline:2px solid var(--accent,#06b6d4);outline-offset:2px}'
    // ── Mini preview ──
    + '.sr-mini-preview{display:none;gap:8px;align-items:center}'
    // Collapsed-card fit (user request: "offset top and bottom, reduce a bit
    // those elements"). This card's 28px icon did not fit the 26px the shared
    // box once left it, so it reclaimed 10px of the CARD's padding and its own
    // row gap — three `:has(.sr-mini-preview)` rules that made this the one card
    // in the grid with a different interior. They are withdrawn: the box is
    // 84px = 12 + 30 + 30 + 12 (src/styles/styles/_widgets.css), the row is 30px
    // and the 28px icon fits it with 1px of slack, so the icon can stay its size
    // and this card's interior is the same as every neighbour's.
    + '[data-widget-state="mini"] .sr-card-strip{display:none!important}'
    + '[data-widget-state="mini"] .sr-summary-strip{display:none!important}'
    + '[data-widget-state="mini"] .sr-view-all{display:none!important}'
    + '[data-widget-state="mini"] .sr-mini-preview{display:flex!important}'
    + '.sr-mp-ico{width:28px;height:28px;border-radius:8px;background:linear-gradient(135deg,rgba(16,185,129,0.16),rgba(6,182,212,0.10));border:1px solid rgba(16,185,129,0.3);display:flex;align-items:center;justify-content:center;font-size:13px;flex-shrink:0}'
    + '.sr-mp-count{font-family:Sora,sans-serif;font-weight:800;font-size:11px;line-height:1.2;color:var(--text-primary,#f8fafc)}'
    + '.sr-mp-sub{font-size:8.5px;line-height:1.2;color:var(--text-tertiary,#64748b);font-weight:700;margin-top:0}'
    // ── Empty state ──
    + '.sr-empty-body{padding:8px 0 4px;text-align:center}'
    + '.sr-empty-ico{display:inline-flex;align-items:center;justify-content:center;font-size:30px;margin-bottom:6px;opacity:0.9;color:var(--text-secondary,#94a3b8)}'
    + '.sr-empty-ico .ul-ico-svg,.sr-empty-ico svg{width:30px;height:30px;stroke:currentColor;fill:none}'
    + '.sr-empty-text{font-size:11px;color:var(--text-secondary,#94a3b8);line-height:1.45;margin:0 0 10px}'
    + '.sr-cta{height:34px;padding:0 14px;border-radius:8px;border:1px solid rgba(6,182,212,0.3);background:linear-gradient(135deg,rgba(6,182,212,0.16),rgba(6,182,212,0.08));color:var(--accent,#06b6d4);font-weight:800;font-size:10px;cursor:pointer;display:inline-flex;align-items:center;gap:5px;transition:all 0.15s;font-family:inherit;text-transform:uppercase;letter-spacing:0.3px}'
    + '.sr-cta:hover{background:rgba(6,182,212,0.22);border-color:rgba(6,182,212,0.5);transform:translateY(-1px);box-shadow:0 4px 14px rgba(6,182,212,0.25)}'
    + '.sr-cta:focus-visible{outline:2px solid var(--accent,#06b6d4);outline-offset:2px}'
    + '@media (prefers-reduced-motion:reduce){.sr-route-row,.sr-sum-chip,.sr-view-all,.sr-cta{transition:none!important}.sr-route-row:hover{transform:none}.sr-cta:hover{transform:none}}';

  function _esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  // RT-4: route.distance is contractually a number (km), but the store boundary
  // does not enforce it. `totalKm += (r.distance || 0)` string-concatenated a
  // non-numeric value ('12.4' + 45 → '12.445') and the following `.toFixed(1)`
  // then threw a TypeError, blanking the whole widget. Coerce once, here, so
  // every reader in this widget gets a finite number.
  function _km(v) {
    var n = (typeof v === 'number') ? v : parseFloat(v);
    return (typeof n === 'number' && isFinite(n)) ? n : 0;
  }

  // RT-4: distances honour the ``pref_dist_unit`` preference through the
  // canonical Units module (the same formatter the panel / map card use), so
  // an imperial user no longer reads 'total km' over a kilometres figure.
  function _unitSuffix() {
    try {
      if (typeof window !== 'undefined' && window.Units
          && typeof window.Units.isImperial === 'function' && window.Units.isImperial()) return 'mi';
    } catch (_) { /* fall through to metric */ }
    return 'km';
  }

  function _fmtKm(km) {
    var n = _km(km);
    if (typeof window !== 'undefined' && window.Units
        && typeof window.Units.formatDistance === 'function') {
      try { return window.Units.formatDistance(n, { inKm: true }); } catch (_) { /* fall through */ }
    }
    return (Math.round(n * 10) / 10).toFixed(1) + ' km';
  }

  function _i18n(key, fallback) {
    try {
      if (typeof window !== 'undefined' && typeof window.globalT === 'function') {
        return window.globalT(key) || fallback;
      }
    } catch (_) { /* dict unavailable */ }
    return fallback;
  }

  function _loadRoutes() {
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        var raw = window.localStorage.getItem('td_saved_routes');
        if (raw) {
          var arr = JSON.parse(raw);
          if (Array.isArray(arr)) return arr;
        }
      }
    } catch (_) {}
    return [];
  }

  // Open the Saved Routes panel. When routeId is provided, pre-select that
  // route (deep-link). Falls back to the legacy globalShowPanel path when the
  // right inspector isn't available.
  //
  // A row tap names ONE route, so that mount must be forced full: a plain
  // top-level mountPanel collapses the sheet, and SavedRoutesPanel derives its
  // view from the wrapper class (`fullscreen` → 'full', else 'condensed'). The
  // condensed view renders the recent-routes list only, so the deep-link
  // silently landed the user back on the very rows they tapped. `fullscreen:
  // true` is the shell's documented force-expand option, applied before the
  // panel mounts (see the designer/gear-optimizer/discovery callers).
  // "View all"/empty-state mounts keep the collapsed sheet they always had.
  function _openPanel(routeId) {
    if (typeof window === 'undefined') return;
    var props = routeId ? { routeId: routeId } : null;
    var opts = routeId ? { fullscreen: true } : null;
    try {
      if (window.globalRightInspector && typeof window.globalRightInspector.mountPanel === 'function') {
        if (window.globalRightInspector.mountPanel('saved-routes', props, opts) !== false) return;
      }
    } catch (_) {}
    try {
      if (typeof window.globalShowPanel === 'function') window.globalShowPanel('saved-routes', props);
    } catch (_) {}
  }

  function _activityBadge(act, customName) {
    // Routes imported from a file (or written before the activity field
    // existed) can carry no activity. Default it here instead of throwing on
    // act.charAt — the throw aborted the whole widget mount (user report:
    // "mount \"SavedRoutes\" threw: Cannot read properties of undefined
    // (reading 'charAt')").
    act = act ? String(act) : 'hiking';
    if (act === 'custom') {
      var customLabel = (customName && String(customName).trim()) ? String(customName).trim() : 'Custom';
      return '<span class="sr-route-badge walking">' + _esc(customLabel) + '</span>';
    }
    var cls = (act === 'hiking' || act === 'cycling' || act === 'running' || act === 'walking') ? act : 'walking';
    var label = act.charAt(0).toUpperCase() + act.slice(1);
    return '<span class="sr-route-badge ' + _esc(cls) + '">' + _esc(label) + '</span>';
  }

  function _activityIco(act) {
    if (act === 'custom') return '✏️';
    return (act === 'hiking' ? '⛰️' : act === 'cycling' ? '🚴' : act === 'running' ? '🏃' : act === 'walking' ? '🚶' : '📍');
  }

  var EMPTY_TEMPLATE = (function () {
    var h = window.BaseWidget.header('🗺️', 'Routes', null, { titleId: 'saved-routes-widget-title', i18nKey: 'widget.title.savedRoutes' });
    // Collapse preview must be a DIRECT child of the .widget wrapper (the
    // registry hides every other direct child in mini mode — the empty
    // state was blank when collapsed because it shipped no preview at all).
    var _icons = (typeof window !== 'undefined' && window.UL_ICONS) || {};
    var _globeSvg = _icons.svgGlobe || '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><circle cx="12" cy="12" r="9"></circle><path d="M3 12h18"></path><path d="M12 3a14 14 0 0 1 0 18"></path><path d="M12 3a14 14 0 0 0 0 18"></path></svg>';
    var _plusSvg = _icons.svgPlus || '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M12 5v14"></path><path d="M5 12h14"></path></svg>';
    var miniPreview = '<div class="widget-mini-preview sr-mini-preview">' +
      '<div class="sr-mp-ico" aria-hidden="true">' + (_icons.svgMap || '') + '</div>' +
      '<div><div class="sr-mp-count">0 routes</div>' +
      '<div class="sr-mp-sub">Create your first route</div></div>' +
    '</div>';
    return '<style>' + SR_CSS + '</style>' + window.BaseWidget.container(
      h + miniPreview +
      '<div class="sr-widget-root">' +
        '<div class="sr-empty-body">' +
          '<div class="sr-empty-ico" aria-hidden="true">' + _globeSvg + '</div>' +
          '<p class="sr-empty-text" data-i18n="widget.savedRoutes.emptyText">No routes yet. Create your first route to see it here.</p>' +
          '<button type="button" class="ul-cta ul-cta--primary" id="sr-widget-cta" data-i18n="widget.savedRoutes.createRoute"><span aria-hidden="true">' + _plusSvg + '</span> Create Route</button>' +
        '</div>' +
      '</div>',
      null,
      { labelledBy: 'saved-routes-widget-title' }
    );
  })();

  var POPULATED_TEMPLATE = (function () {
    var h = window.BaseWidget.header('🗺️', 'Routes', null, { titleId: 'saved-routes-widget-title', i18nKey: 'widget.title.savedRoutes' });

    var miniPreview = '<div class="widget-mini-preview sr-mini-preview" id="sr-mini-preview">' +
      '<div class="sr-mp-ico" aria-hidden="true">' + ((window.UL_ICONS || {}).svgMap || '') + '</div>' +
      '<div><div class="sr-mp-count" data-bind="sr-mp-count">0 routes</div>' +
      '<div class="sr-mp-sub" data-bind="sr-mp-sub">--</div></div>' +
    '</div>';

    var summaryStrip = '<div class="sr-summary-strip">' +
      '<div class="sr-sum-chip"><div class="sr-sum-val" data-bind="sr-sum-routes">0</div><div class="sr-sum-lbl" data-i18n="widget.savedRoutes.routes">routes</div></div>' +
      '<div class="sr-sum-chip"><div class="sr-sum-val accent" data-bind="sr-sum-km">0</div><div class="sr-sum-lbl" data-bind="sr-sum-km-lbl" data-i18n="widget.savedRoutes.totalKm">total km</div></div>' +
      '<div class="sr-sum-chip"><div class="sr-sum-val green" data-bind="sr-sum-act">0</div><div class="sr-sum-lbl" data-i18n="widget.savedRoutes.activities">activities</div></div>' +
    '</div>';

    var cardsHtml = '<div class="sr-route-list sr-card-strip" id="sr-cards"></div>';

    var viewAll = '<button type="button" class="sr-view-all" id="sr-view-all" data-i18n="widget.savedRoutes.viewAll">View all routes →</button>';

    // miniPreview is a DIRECT child of the .widget wrapper (registry keeps
    // header + preview in mini mode); the verbose body stays inside
    // .sr-widget-root so collapse hides only the summary/cards/footer.
    return '<style>' + SR_CSS + '</style>' + window.BaseWidget.container(
      h + miniPreview + '<div class="sr-widget-root"><div class="sr-w-body">' + summaryStrip + cardsHtml + viewAll + '</div></div>',
      null,
      { labelledBy: 'saved-routes-widget-title' }
    );
  })();

  function _renderData(slotEl, routes) {
    var setText = function (bind, val) {
      var els = slotEl.querySelectorAll('[data-bind="' + bind + '"]');
      for (var i = 0; i < els.length; i++) { els[i].textContent = String(val == null ? '' : val); }
    };

    if (!routes || routes.length === 0) {
      slotEl.innerHTML = EMPTY_TEMPLATE;
      var cta = slotEl.querySelector('#sr-widget-cta');
      if (cta && typeof cta.addEventListener === 'function') {
        cta.addEventListener('click', function (ev) {
          if (ev && ev.stopPropagation) ev.stopPropagation();
          _openPanel();
        });
      }
      return;
    }

    slotEl.innerHTML = POPULATED_TEMPLATE;

    var sorted = routes.slice().sort(function (a, b) { return (b.createdAt || 0) - (a.createdAt || 0); });
    var top = sorted.slice(0, 3);

    // ── Summary chips ──
    var totalKm = 0;
    var actSet = {};
    for (var ri = 0; ri < routes.length; ri++) {
      totalKm += _km(routes[ri].distance);
      actSet[routes[ri].activity || 'hiking'] = true;
    }
    // The chip value stays the bare number (the label carries the unit) so the
    // numeral column stays tabular; only the label swaps to mi/ft users.
    var imperial = _unitSuffix() === 'mi';
    setText('sr-sum-routes', routes.length);
    setText('sr-sum-km', totalKm > 0
      ? (Math.round(totalKm * 10) / 10).toFixed(1)
      : '0');
    setText('sr-sum-km-lbl', imperial
      ? _i18n('widget.savedRoutes.totalMi', 'total mi')
      : _i18n('widget.savedRoutes.totalKm', 'total km'));
    setText('sr-sum-act', Object.keys(actSet).length);
    // Plural forms come from the dict (an English-only "route(s)" suffix is
    // untranslatable): singular + plural keys, each falling back to English.
    setText('sr-mp-count', routes.length + ' ' + (routes.length === 1
      ? _i18n('widget.savedRoutes.route', 'route')
      : _i18n('widget.savedRoutes.routes', 'routes')));
    setText('sr-mp-sub', (totalKm > 0 ? _fmtKm(totalKm) : '') + ' · '
      + Object.keys(actSet).length + ' ' + _i18n('widget.savedRoutes.activities', 'activities'));

    // ── Route rows (up to 3, clickable → deep-link) ──
    var listEl = slotEl.querySelector('#sr-cards');
    if (listEl) {
      var rowsHtml = '';
      for (var di = 0; di < 3; di++) {
        if (di < top.length) {
          var r = top[di];
          // One normalized activity feeds both the row icon and the badge, so
          // a route with no activity reads as Hiking in both (not 📍 + Hiking).
          var rAct = r.activity ? String(r.activity) : 'hiking';
          // Accessible name resolved through the dict (interpolated, THEN
          // escaped) — the row's only text is the route name + stats, so this
          // label is what a screen reader announces.
          var rowAria = _i18n('panel.savedRoutes.openRouteAria', 'Open route {name}')
            .replace('{name}', r.name || 'Untitled');
          rowsHtml += '<div class="sr-route-row" data-route-id="' + _esc(r.id || '') + '" role="button" tabindex="0" aria-label="' + _esc(rowAria) + '">' +
            '<span class="sr-route-ico" aria-hidden="true">' + _activityIco(rAct) + '</span>' +
            '<span class="sr-route-name">' + _esc(r.name || 'Untitled') + '</span>' +
            '<span class="sr-route-meta">' + (r.distance != null && r.distance !== '' ? _esc(_fmtKm(r.distance)) : '--') + '</span>' +
            _activityBadge(rAct, r.customActivityName) +
          '</div>';
        }
      }
      listEl.innerHTML = rowsHtml;

      // Wire row clicks + keyboard activation
      var rows = listEl.querySelectorAll ? listEl.querySelectorAll('.sr-route-row') : [];
      for (var ci = 0; ci < rows.length; ci++) {
        (function (row) {
          var open = function (ev) {
            if (ev && ev.stopPropagation) ev.stopPropagation();
            _openPanel(row.getAttribute('data-route-id'));
          };
          if (typeof row.addEventListener === 'function') {
            row.addEventListener('click', open);
            row.addEventListener('keydown', function (ev) {
              if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); open(); }
            });
          }
        })(rows[ci]);
      }
    }

    // ── View-all footer → open panel ──
    var viewAllBtn = slotEl.querySelector('#sr-view-all');
    if (viewAllBtn && typeof viewAllBtn.addEventListener === 'function') {
      viewAllBtn.addEventListener('click', function (ev) {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        _openPanel();
      });
    }
  }

  function mountSavedRoutesWidget(slotEl, props) {
    props = props || {};
    if (!slotEl) return;

    var routes = props.routes || _loadRoutes();
    slotEl.innerHTML = POPULATED_TEMPLATE;
    _renderData(slotEl, routes);

    if (typeof window !== 'undefined' && typeof window.PluginEventBus === 'object' &&
        typeof window.PluginEventBus.on === 'function') {
      try { window.PluginEventBus.on('saved-routes', 'data:updated', _handleUpdate); } catch (_) {}
    }
  }

  function unmountSavedRoutesWidget(slotEl) {
    if (slotEl) {
      if (typeof window !== 'undefined' && window.PluginEventBus &&
          typeof window.PluginEventBus.off === 'function') {
        try { window.PluginEventBus.off('saved-routes', 'data:updated', _handleUpdate); } catch (_) {}
      }
      slotEl.innerHTML = '';
    }
  }

  function _handleUpdate(evt) {
    try {
      var slots = document.querySelectorAll('[data-widget="SavedRoutes"]');
      var routes = _loadRoutes();
      for (var si = 0; si < slots.length; si++) {
        _renderData(slots[si], routes);
      }
    } catch (_) {}
  }

  function refreshSavedRoutesWidget(slotEl, data) {
    if (!slotEl) return;
    var props = {};
    if (data && data.routes) props.routes = data.routes;
    props.forceRefresh = true;
    mountSavedRoutesWidget(slotEl, props);
  }

  if (typeof window !== 'undefined') {
    window.mountSavedRoutesWidget = mountSavedRoutesWidget;
    window.unmountSavedRoutesWidget = unmountSavedRoutesWidget;
    window.refreshSavedRoutesWidget = refreshSavedRoutesWidget;
    if (window.WidgetRegistry && typeof window.WidgetRegistry.register === 'function') {
      window.WidgetRegistry.register('SavedRoutes', {
        mount: mountSavedRoutesWidget,
        unmount: unmountSavedRoutesWidget
      });
    }
  }
// PR-R4.5 Slice 1: real ESM module. `window.*` assignments below are a
// compatibility bridge for legacy consumers; the canonical API is the export list.
export { mountSavedRoutesWidget, refreshSavedRoutesWidget, unmountSavedRoutesWidget };
