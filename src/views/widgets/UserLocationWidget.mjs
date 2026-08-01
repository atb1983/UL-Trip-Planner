/**
 * UserLocationWidget.mjs — dashboard user location widget.
 * ========================================================
 *
 * Shows the user's saved home location (name + coordinates) with a
 * "Set Location" CTA when no location is configured.
 *
 * Mount contract:
 *   window.mountUserLocationWidget(slotEl, props) → fills slot.innerHTML
 *     props.locale: 'en' | 'es' (default: detectLocale())
 *   window.unmountUserLocationWidget(slotEl)     → clears slot
 *
 * Conventions:
 *   - NO `import` / `export` statements
 *   - Window-attached; tests use vm.runInContext
 */

(function () {
  'use strict';

  var EMPTY_TEMPLATE = (function () {
    var h = window.BaseWidget.header('📍', 'My Location', null, { titleId: 'user-location-title', i18nKey: 'widget.title.myLocation' });
    return window.BaseWidget.container(
      h + '<div class="widget-mini-preview">'+
        '<span style="font-size:14px;" aria-hidden="true">📍</span>'+
        '<span style="font-size:11px;font-weight:700;color:var(--text-primary,#f8fafc);">No location set</span>'+
      '</div>'+
      '<div class="widget-body" style="text-align:center;padding:8px 4px 4px;">'+
        '<div style="font-size:28px;margin-bottom:8px;opacity:0.85;">🗺️</div>'+
        '<div style="font-family:\'Outfit\',sans-serif;font-weight:800;font-size:13px;margin-bottom:4px;color:var(--text-primary,#f8fafc);" data-i18n="dashboard.widget.userLocation.empty">No location set</div>'+
        '<div style="font-size:11px;color:var(--text-secondary,#94a3b8);line-height:1.45;margin-bottom:10px;" data-i18n="dashboard.widget.userLocation.emptyDesc">Set your home base for local forecasts and trailheads.</div>'+
        '<button id="user-location-set-btn" type="button" class="widget-cta" style="font-size:11px;">📍 Set Location</button>'+
      '</div>',
      'user-location-widget empty',
      { labelledBy: 'user-location-title' }
    );
  })();

  var POPULATED_TEMPLATE = (function () {var h = window.BaseWidget.header('📍', 'My Location', null,
      { titleId: 'user-location-title', metaHtml: '<span class="w-meta" data-bind="ul-status" style="color:#10b981;background:rgba(16,185,129,0.12);">Set</span>', i18nKey: 'widget.title.myLocation' });
    return window.BaseWidget.container(
      h + '<div class="widget-mini-preview">'+
        '<span style="font-size:14px;" aria-hidden="true">🏠</span>'+
        '<span data-bind="ul-mini-name" style="flex:1;min-width:0;font-size:11px;font-weight:700;color:var(--text-primary,#f8fafc);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">Home</span>'+
        '<span data-bind="ul-mini-coords" style="margin-left:auto;font-size:10px;font-weight:700;color:var(--text-secondary,#94a3b8);font-variant-numeric:tabular-nums;">0.00, 0.00</span>'+
      '</div>'+
      '<div class="widget-body" style="padding:2px 4px 4px;">'+
        '<div style="display:flex;align-items:center;gap:8px;margin-bottom:8px;">'+
          '<span style="font-size:22px;" aria-hidden="true">🏠</span>'+
          '<div style="min-width:0;">'+
            '<div class="ul-name" data-bind="ul-name" style="font-family:\'Outfit\',sans-serif;font-weight:700;font-size:13px;color:var(--text-primary,#f8fafc);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">Home</div>'+
            '<div class="ul-coords" data-bind="ul-coords" style="font-size:10px;color:var(--text-secondary,#94a3b8);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">0.00, 0.00</div>'+
          '</div>'+
        '</div>'+
        '<button id="user-location-change-btn" type="button" class="widget-cta" style="width:100%;padding:6px;font-size:11px;">Change Location</button>'+
      '</div>',
      'user-location-widget',
      { labelledBy: 'user-location-title' }
    );
  })();

  function applyI18n(rootHtml, locale) {
    if (typeof rootHtml !== 'string' || !rootHtml.length) return rootHtml;
    if (typeof window === 'undefined' || !window.i18nDict) return rootHtml;
    var dict = window.i18nDict;
    return rootHtml.replace(
      /<([a-zA-Z][a-zA-Z0-9]*)([^>]*?)data-i18n="([^"]+)"([^>]*)>([\s\S]*?)<\/\1>/gi,
      function (_m, tag, b, key, a, inner) {
        var value = (dict[key] && (dict[key][locale] || dict[key].en)) || inner || '';
        return '<' + tag + b + a + '>' + value + '</' + tag + '>';
      }
    );
  }

  function detectLocale() {
    if (typeof window === 'undefined') return 'en';
    try {
      var s = window.localStorage && window.localStorage.getItem('td_locale');
      if (s === 'en' || s === 'es') return s;
    } catch (_) {}
    if (typeof navigator !== 'undefined' && navigator && navigator.language) {
      var l = String(navigator.language).slice(0, 2).toLowerCase();
      if (l === 'en' || l === 'es') return l;
    }
    return 'en';
  }

  function getHomeLocation() {
    if (typeof window === 'undefined' || !window.globalLocationStore) return null;
    try { return window.globalLocationStore.getHomeLocation(); } catch (_) { return null; }
  }

  function openSetLocationPanel() {
    if (typeof window === 'undefined') return;
    try {
      if (window.globalRightInspector && typeof window.globalRightInspector.mountPanel === 'function') {
        window.globalRightInspector.mountPanel('set-location');
        return;
      }
    } catch (_) {}
    if (typeof window.globalShowPanel === 'function') {
      try { window.globalShowPanel('set-location'); } catch (_) {}
    }
  }

  function mountUserLocationWidget(slotEl, props) {
    props = props || {};
    if (!slotEl) return;
    var locale = props.locale || detectLocale();
    var loc = getHomeLocation();

    if (!loc || !loc.coords) {
      slotEl.innerHTML = applyI18n(EMPTY_TEMPLATE, locale);
      var setBtn = slotEl.querySelector('#user-location-set-btn');
      if (setBtn) {
        setBtn.addEventListener('click', function () {
          openSetLocationPanel();
        });
      }
      return;
    }

    slotEl.innerHTML = applyI18n(POPULATED_TEMPLATE, locale);

    var name = loc.name || 'Home';
    var lat = (typeof loc.coords.lat === 'number') ? loc.coords.lat : 0;
    var lon = (typeof loc.coords.lon === 'number') ? loc.coords.lon : (typeof loc.coords.lng === 'number' ? loc.coords.lng : 0);
    var coordsStr = lat.toFixed(2) + ', ' + lon.toFixed(2);

    var nameEl = slotEl.querySelector('[data-bind="ul-name"]');
    if (nameEl) nameEl.textContent = name;

    var coordsEl = slotEl.querySelector('[data-bind="ul-coords"]');
    if (coordsEl) coordsEl.textContent = coordsStr;

    // Mini-preview (collapsed state) — name + coords
    var miniNameEl = slotEl.querySelector('[data-bind="ul-mini-name"]');
    if (miniNameEl) miniNameEl.textContent = name;
    var miniCoordsEl = slotEl.querySelector('[data-bind="ul-mini-coords"]');
    if (miniCoordsEl) miniCoordsEl.textContent = coordsStr;

    var changeBtn = slotEl.querySelector('#user-location-change-btn');
    if (changeBtn) {
      changeBtn.addEventListener('click', function () {
        openSetLocationPanel();
      });
    }
  }

  function unmountUserLocationWidget(slotEl) {
    if (slotEl) slotEl.innerHTML = '';
  }

  if (typeof window !== 'undefined') {
    window.mountUserLocationWidget = mountUserLocationWidget;
    window.unmountUserLocationWidget = unmountUserLocationWidget;
    if (window.WidgetRegistry && typeof window.WidgetRegistry.register === 'function') {
      window.WidgetRegistry.register('UserLocation', {
        mount: mountUserLocationWidget,
        unmount: unmountUserLocationWidget
      });
    }
  }
})();
