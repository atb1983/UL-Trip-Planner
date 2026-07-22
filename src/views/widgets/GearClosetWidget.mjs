/**
 * GearClosetWidget.mjs — dashboard Gear Closet status widget.
 * ============================================================
 *
 * Shows gear closet item count and a CTA to fill your closet.
 * Reads from the canonical td_gear_closet localStorage key.
 *
 * Mount contract:
 *   window.mountGearClosetWidget(slotEl, props) → fills slot.innerHTML
 *     props.locale: 'en' | 'es' (default: detectLocale())
 *   window.unmountGearClosetWidget(slotEl) → clears slot
 *
 * Conventions:
 *   - NO `import` / `export` statements
 *   - Window-attached; tests use vm.runInContext
 */

(function () {
  'use strict';

  var TEMPLATE = (function () {
    var h = window.BaseWidget.header('🎒', 'Gear Closet',
      '<span data-bind="gc-count" style="color:var(--accent,#06b6d4);background:rgba(6,182,212,0.12);">0 items</span>');
    return window.BaseWidget.container(
      h +
      '<div class="gc-row">'+
        '<div class="gc-icon">🎒</div>'+
        '<div class="gc-body">'+
          '<div data-i18n="dashboard.widget.gearCloset.body">Your personal gear catalog</div>'+
          '<div data-bind="gc-sub">Add your gear to track pack weight</div>'+
        '</div>'+
      '</div>'+
      '<button type="button" class="gc-cta" id="gc-open-btn">'+
        '<span data-i18n="dashboard.widget.gearCloset.cta">📥 Open Gear Closet</span>'+
      '</button>'
    );
  })();

  function applyI18n(rootHtml, locale) {
    if (typeof rootHtml !== 'string' || !rootHtml.length) return rootHtml;
    if (typeof window === 'undefined' || !window.i18nDict) return rootHtml;
    var dict = window.i18nDict;
    return rootHtml.replace(
      /<([a-z0-9]+)([^>]*?)data-i18n=\"([^\"]+)\"([^>]*)>([\s\S]*?)<\/\1>/gi,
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

  function getGearCount() {
    try {
      if (typeof window === 'undefined' || !window.localStorage) return 0;
      var raw = window.localStorage.getItem('td_gear_closet');
      if (!raw) return 0;
      var items = JSON.parse(raw);
      return Array.isArray(items) ? items.length : 0;
    } catch (_) { return 0; }
  }

  function mountGearClosetWidget(slotEl, props) {
    props = props || {};
    if (!slotEl) return;
    var locale = props.locale || detectLocale();
    slotEl.innerHTML = applyI18n(TEMPLATE, locale);

    var count = getGearCount();
    var countEl = slotEl.querySelector('[data-bind="gc-count"]');
    if (countEl) countEl.textContent = count + ' item' + (count !== 1 ? 's' : '');

    var subEl = slotEl.querySelector('[data-bind="gc-sub"]');
    if (subEl) {
      subEl.textContent = count > 0
        ? (count + ' items tracked — manage your gear')
        : 'Add your gear to track pack weight';
    }

    var cta = slotEl.querySelector('#gc-open-btn');
    if (cta && typeof cta.addEventListener === 'function') {
      cta.addEventListener('click', function () {
        if (typeof window !== 'undefined' && window.globalRightInspector &&
            typeof window.globalRightInspector.mountPanel === 'function') {
          try { window.globalRightInspector.mountPanel('gear-closet'); } catch (_) {}
        }
      });
    }
  }

  function unmountGearClosetWidget(slotEl) {
    if (slotEl) slotEl.innerHTML = '';
  }

  if (typeof window !== 'undefined') {
    window.mountGearClosetWidget = mountGearClosetWidget;
    window.unmountGearClosetWidget = unmountGearClosetWidget;
    if (window.WidgetRegistry && typeof window.WidgetRegistry.register === 'function') {
      window.WidgetRegistry.register('GearCloset', {
        mount: mountGearClosetWidget,
        unmount: unmountGearClosetWidget
      });
    }
  }
})();
