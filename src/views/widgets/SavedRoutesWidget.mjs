/**
 * SavedRoutesWidget.mjs — dashboard saved-routes widget.
 * ======================================================
 *
 * Shows a compact summary of saved routes from localStorage (td_saved_routes).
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
 * NO `import` statements — GAS include-pipeline gotcha.
 */

(function () {
  'use strict';

  var SR_CSS = ''
    + '.sr-widget-root{font-family:Inter,-apple-system,BlinkMacSystemFont,system-ui,sans-serif}'
    + '.sr-widget-root .sr-w-body{padding:4px 2px 6px}'
    + '.sr-route-row{display:flex;align-items:center;gap:7px;padding:5px 6px;border-radius:6px;background:rgba(255,255,255,0.025);border:1px solid rgba(255,255,255,0.05);transition:background 0.15s ease}'
    + '.sr-route-row:hover{background:rgba(6,182,212,0.08);border-color:rgba(6,182,212,0.2)}'
    + '.sr-route-ico{font-size:14px;flex-shrink:0;width:18px;text-align:center}'
    + '.sr-route-name{font-family:Outfit,sans-serif;font-weight:800;font-size:11px;color:var(--text-primary,#f8fafc);flex:1;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}'
    + '.sr-route-meta{font-size:9px;color:var(--text-tertiary,#64748b);font-weight:700;white-space:nowrap}'
    + '.sr-route-badge{font-size:7px;font-weight:800;padding:2px 5px;border-radius:4px;text-transform:uppercase;letter-spacing:0.3px;flex-shrink:0}'
    + '.sr-route-badge.hiking{background:rgba(16,185,129,0.12);color:var(--success,#10b981);border:1px solid rgba(16,185,129,0.25)}'
    + '.sr-route-badge.cycling{background:rgba(6,182,212,0.12);color:var(--accent,#06b6d4);border:1px solid rgba(6,182,212,0.25)}'
    + '.sr-route-badge.running{background:rgba(245,158,11,0.12);color:var(--warning,#f59e0b);border:1px solid rgba(245,158,11,0.25)}'
    + '.sr-route-badge.walking{background:rgba(148,163,184,0.12);color:var(--text-secondary,#94a3b8);border:1px solid rgba(148,163,184,0.25)}'
    + '.sr-mini-preview{display:none;gap:8px}'
    + '[data-widget-state="mini"] .sr-card-strip{display:none!important}'
    + '[data-widget-state="mini"] .sr-mini-preview{display:flex!important}'
    + '.sr-empty-body{padding:6px 0 4px;text-align:center}'
    + '.sr-empty-text{font-size:11px;color:var(--text-secondary,#94a3b8);line-height:1.4;margin:0 0 10px}'
    + '.sr-cta{height:30px;padding:0 12px;border-radius:6px;border:1px solid rgba(6,182,212,0.3);background:rgba(6,182,212,0.12);color:var(--accent,#06b6d4);font-weight:800;font-size:10px;cursor:pointer;display:inline-flex;align-items:center;gap:5px;transition:all 0.15s;font-family:inherit;text-transform:uppercase;letter-spacing:0.3px}'
    + '.sr-cta:hover{background:rgba(6,182,212,0.22);border-color:rgba(6,182,212,0.5);transform:translateY(-1px)}'
    + '@media (prefers-reduced-motion:reduce){.sr-route-row,.sr-cta{transition:none!important}}';

  function _esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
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

  function _activityBadge(act) {
    var cls = (act === 'hiking' || act === 'cycling' || act === 'running' || act === 'walking') ? act : 'walking';
    var label = act.charAt(0).toUpperCase() + act.slice(1);
    return '<span class="sr-route-badge ' + _esc(cls) + '">' + _esc(label) + '</span>';
  }

  var EMPTY_TEMPLATE = (function () {
    var h = window.BaseWidget.header('📂', 'Saved Routes', null, { titleId: 'saved-routes-widget-title', i18nKey: 'widget.title.savedRoutes' });
    return '<style>' + SR_CSS + '</style>' + window.BaseWidget.container(
      '<div class="sr-widget-root">' + h +
        '<div class="sr-empty-body">' +
          '<p class="sr-empty-text">No saved routes yet. Create your first route to see it here.</p>' +
          '<button type="button" class="sr-cta" id="sr-widget-cta"><span aria-hidden="true">＋</span> Create Route</button>' +
        '</div>' +
      '</div>',
      null,
      { labelledBy: 'saved-routes-widget-title' }
    );
  })();

  var POPULATED_TEMPLATE = (function () {
    var h = window.BaseWidget.header('📂', 'Saved Routes', null, { titleId: 'saved-routes-widget-title', i18nKey: 'widget.title.savedRoutes' });

    var miniPreview = '<div class="widget-mini-preview sr-mini-preview" id="sr-mini-preview">' +
      '<span style="font-size:16px;" aria-hidden="true" data-bind="sr-mp-ico">📂</span>' +
      '<span style="font-family:Outfit,sans-serif;font-weight:800;font-size:13px;color:var(--text-primary,#f8fafc);" data-bind="sr-mp-count">0 routes</span>' +
    '</div>';

    var cardsHtml = '<div class="sr-card-strip" id="sr-cards-row">' +
      '<div class="sr-route-row" data-bind="sr-route-0"><span class="sr-route-ico" data-bind="sr-ico-0">📍</span><span class="sr-route-name" data-bind="sr-name-0">--</span><span class="sr-route-meta" data-bind="sr-dist-0">--</span></div>' +
      '<div class="sr-route-row" data-bind="sr-route-1"><span class="sr-route-ico" data-bind="sr-ico-1">📍</span><span class="sr-route-name" data-bind="sr-name-1">--</span><span class="sr-route-meta" data-bind="sr-dist-1">--</span></div>' +
      '<div class="sr-route-row" data-bind="sr-route-2"><span class="sr-route-ico" data-bind="sr-ico-2">📍</span><span class="sr-route-name" data-bind="sr-name-2">--</span><span class="sr-route-meta" data-bind="sr-dist-2">--</span></div>' +
    '</div>';

    return '<style>' + SR_CSS + '</style>' + window.BaseWidget.container(
      '<div class="sr-widget-root">' + h + miniPreview + '<div class="sr-w-body">' + cardsHtml + '</div></div>',
      null,
      { labelledBy: 'saved-routes-widget-title' }
    );
  })();

  function _renderData(slotEl, routes) {
    var setText = function (bind, val) {
      var els = slotEl.querySelectorAll('[data-bind="' + bind + '"]');
      for (var i = 0; i < els.length; i++) { els[i].textContent = String(val == null ? '' : val); }
    };
    var setHtml = function (bind, val) {
      var els = slotEl.querySelectorAll('[data-bind="' + bind + '"]');
      for (var i = 0; i < els.length; i++) { els[i].innerHTML = String(val == null ? '' : val); }
    };

    if (!routes || routes.length === 0) {
      slotEl.innerHTML = EMPTY_TEMPLATE;
      var cta = slotEl.querySelector('#sr-widget-cta');
      if (cta && typeof cta.addEventListener === 'function') {
        cta.addEventListener('click', function () {
          if (typeof window.globalShowPanel === 'function') {
            window.globalShowPanel('saved-routes');
          }
        });
      }
      return;
    }

    var sorted = routes.slice().sort(function (a, b) { return (b.createdAt || 0) - (a.createdAt || 0); });
    var top = sorted.slice(0, 3);

    setText('sr-mp-count', routes.length + ' route' + (routes.length !== 1 ? 's' : ''));

    for (var di = 0; di < 3; di++) {
      if (di < top.length) {
        var r = top[di];
        setHtml('sr-ico-' + di, (r.activity === 'hiking' ? '⛰️' : r.activity === 'cycling' ? '🚴' : r.activity === 'running' ? '🏃' : r.activity === 'walking' ? '🚶' : '📍'));
        setText('sr-name-' + di, r.name || 'Untitled');
        setText('sr-dist-' + di, (r.distance || 0).toFixed(1) + ' km');
      } else {
        setText('sr-name-' + di, '--');
        setText('sr-dist-' + di, '--');
      }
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
})();
