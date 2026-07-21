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

  var TEMPLATE =
    '<div class="widget" role="region" style="background:var(--glass,rgba(15,23,42,0.55));border:1px solid var(--border-mockup,rgba(255,255,255,0.08));border-radius:12px;padding:14px;font-family:\'Inter\',sans-serif;color:var(--text-primary,#f8fafc);">'+
      '<div class="w-h" style="display:flex;align-items:center;justify-content:space-between;margin-bottom:10px;">'+
        '<div style="display:flex;align-items:center;gap:8px;">'+
          '<span class="w-emoji" aria-hidden="true" style="font-size:18px;">🎒</span>'+
          '<span class="w-title" data-i18n="dashboard.widget.gearCloset.title" style="">Gear Closet</span>'+
        '</div>'+
        '<span class="w-meta" data-bind="gc-count" style="font-size:10px;font-weight:700;color:var(--accent,#06b6d4);background:rgba(6,182,212,0.12);padding:2px 7px;border-radius:999px;">0 items</span>'+
      '</div>'+
      '<div style="display:flex;align-items:center;gap:12px;padding:4px 0;">'+
        '<div style="width:40px;height:40px;flex-shrink:0;background:linear-gradient(135deg,rgba(6,182,212,0.2),rgba(59,130,246,0.1));border:1px solid rgba(6,182,212,0.2);border-radius:8px;display:flex;align-items:center;justify-content:center;font-size:20px;">🎒</div>'+
        '<div style="flex:1;min-width:0;">'+
          '<div style="font-family:\'Outfit\',sans-serif;font-weight:700;font-size:13px;color:var(--text-primary,#f8fafc);" data-i18n="dashboard.widget.gearCloset.body">Your personal gear catalog</div>'+
          '<div style="font-size:11px;color:var(--text-secondary,#94a3b8);margin-top:2px;" data-bind="gc-sub">Add your gear to track pack weight</div>'+
        '</div>'+
      '</div>'+
      '<button type="button" class="gc-cta" id="gc-open-btn" style="width:100%;margin-top:10px;padding:8px;border-radius:8px;border:1px solid rgba(6,182,212,0.4);background:rgba(6,182,212,0.12);color:var(--accent,#06b6d4);font-size:12px;font-weight:700;cursor:pointer;font-family:inherit;">'+
        '<span data-i18n="dashboard.widget.gearCloset.cta">📥 Open Gear Closet</span>'+
      '</button>'+
    '</div>';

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
