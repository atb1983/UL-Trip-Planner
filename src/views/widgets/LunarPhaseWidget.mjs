/**
 * LunarPhaseWidget.mjs — dashboard Lunar Phase grid widget.
 * ============================================================
 *
 * Shows the current moon phase with icon, illumination percentage,
 * and next phase transition.
 *
 * Mount contract:
 *   window.mountLunarPhaseWidget(slotEl, props) → fills slot.innerHTML
 *     props.data: override lunar data (for tests)
 *     props.locale: 'en' | 'es' (default: detectLocale())
 *   window.unmountLunarPhaseWidget(slotEl) → clears slot
 *
 * Conventions:
 *   - NO `import` / `export` statements
 *   - Window-attached; tests use vm.runInContext
 */

(function () {
  'use strict';

  var LUNAR_EMOJI = {
    'new moon': '🌑',
    'waxing crescent': '🌒',
    'first quarter': '🌓',
    'waxing gibbous': '🌔',
    'full moon': '🌕',
    'waning gibbous': '🌖',
    'last quarter': '🌗',
    'waning crescent': '🌘',
  };

  var POPULATED_TEMPLATE =
    '<div class="widget" role="region" style="background:var(--glass,rgba(15,23,42,0.55));border:1px solid var(--border-mockup,rgba(255,255,255,0.08));border-radius:12px;padding:14px;font-family:\'Inter\',sans-serif;color:var(--text-primary,#f8fafc);">'+
      '<div class="w-h" style="display:flex;align-items:center;justify-content:space-between;margin-bottom:10px;">'+
        '<div style="display:flex;align-items:center;gap:8px;">'+
          '<span class="w-emoji" aria-hidden="true" style="font-size:18px;">🌙</span>'+
          '<span class="w-title" data-i18n="dashboard.widget.lunar.title" style="">Lunar Phase</span>'+
        '</div>'+
        '<span class="w-meta" data-bind="lunar-illumination" style="font-size:10px;font-weight:700;color:var(--accent,#06b6d4);background:rgba(6,182,212,0.12);padding:2px 7px;border-radius:999px;">--%</span>'+
      '</div>'+
      '<div style="display:flex;align-items:center;gap:14px;padding:2px 0 6px;">'+
        '<span class="lunar-emoji" data-bind="lunar-emoji" style="font-size:44px;line-height:1;">🌕</span>'+
        '<div style="flex:1;min-width:0;">'+
          '<div class="lunar-phase-name" data-bind="lunar-phase" style="font-family:\'Outfit\',sans-serif;font-weight:800;font-size:18px;color:var(--text-primary,#f8fafc);">Full Moon</div>'+
          '<div class="lunar-next" data-bind="lunar-next" style="font-size:11px;color:var(--text-secondary,#94a3b8);margin-top:2px;">Next: —</div>'+
        '</div>'+
      '</div>'+
    '</div>';

  var EMPTY_TEMPLATE =
    '<div class="widget" role="region" style="background:var(--glass,rgba(15,23,42,0.55));border:1px solid var(--border-mockup,rgba(255,255,255,0.08));border-radius:12px;padding:14px;font-family:\'Inter\',sans-serif;color:var(--text-primary,#f8fafc);text-align:center;">'+
      '<div class="w-h" style="display:flex;align-items:center;justify-content:center;gap:8px;margin-bottom:6px;">'+
        '<span class="w-emoji" aria-hidden="true" style="font-size:18px;">🌙</span>'+
        '<span class="w-title" data-i18n="dashboard.widget.lunar.title" style="">Lunar Phase</span>'+
      '</div>'+
      '<div style="font-size:32px;margin:8px 0;">🌑</div>'+
      '<div style="font-size:11px;color:var(--text-secondary,#94a3b8);" data-i18n="dashboard.widget.lunar.unavailable">Lunar data unavailable</div>'+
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

  function estimateLunarPhase() {
    // Simple lunar phase estimation based on date
    // Returns { phase: string, illumination: number, nextPhase: string, nextDate: string }
    try {
      var now = new Date();
      var knownNewMoon = new Date(2024, 0, 11, 12, 0, 0).getTime();
      var lunarCycle = 29.53058867 * 86400000;
      var daysSince = (now.getTime() - knownNewMoon) / 86400000;
      var raw = ((daysSince % 29.53) + 29.53) % 29.53;
      var illum = 0;
      var phase = '';
      if (raw < 1.845) { phase = 'new moon'; illum = raw / 3.69 * 100; }
      else if (raw < 5.535) { phase = 'waxing crescent'; illum = (raw - 1.845) / 3.69 * 100 + 5; }
      else if (raw < 9.225) { phase = 'first quarter'; illum = (raw - 5.535) / 3.69 * 100 + 30; }
      else if (raw < 12.915) { phase = 'waxing gibbous'; illum = (raw - 9.225) / 3.69 * 100 + 60; }
      else if (raw < 16.605) { phase = 'full moon'; illum = 100 - (raw - 12.915) / 3.69 * 20; }
      else if (raw < 20.295) { phase = 'waning gibbous'; illum = 80 - (raw - 16.605) / 3.69 * 30; }
      else if (raw < 23.985) { phase = 'last quarter'; illum = 40 - (raw - 20.295) / 3.69 * 25; }
      else { phase = 'waning crescent'; illum = 10 - (raw - 23.985) / 3.69 * 10; }
      illum = Math.max(0, Math.min(100, Math.round(illum)));

      // Determine next phase transition
      var phases = ['new moon', 'first quarter', 'full moon', 'last quarter'];
      var nextPhase = '';
      var nextDays = 0;
      for (var p = 0; p < phases.length; p++) {
        var targetRaw = p * 7.3825;
        var diff = ((targetRaw - raw) % 29.53 + 29.53) % 29.53;
        if (diff > 0.5 && diff < nextDays || !nextDays) {
          nextDays = diff;
          nextPhase = phases[(p + 1) % 4];
        }
      }
      var nextDate = new Date(now.getTime() + nextDays * 86400000);
      var months = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
      var nextStr = nextPhase + ' · ' + months[nextDate.getMonth()] + ' ' + nextDate.getDate();
      return { phase: phase, illumination: illum, nextPhase: nextPhase, nextDate: nextStr };
    } catch (_) { return null; }
  }

  function mountLunarPhaseWidget(slotEl, props) {
    props = props || {};
    if (!slotEl) return;
    var locale = props.locale || detectLocale();
    var data = props.data || estimateLunarPhase();

    if (!data) {
      slotEl.innerHTML = applyI18n(EMPTY_TEMPLATE, locale);
      return;
    }

    slotEl.innerHTML = applyI18n(POPULATED_TEMPLATE, locale);

    var emoji = LUNAR_EMOJI[data.phase] || '🌙';
    var setText = function (sel, val) {
      var el = slotEl.querySelector('[data-bind="' + sel + '"]');
      if (el) el.textContent = String(val);
    };
    setText('lunar-emoji', emoji);
    setText('lunar-phase', data.phase.replace(/\b\w/g, function (c) { return c.toUpperCase(); }));
    setText('lunar-illumination', data.illumination + '%');
    setText('lunar-next', data.nextDate);
  }

  function unmountLunarPhaseWidget(slotEl) {
    if (slotEl) slotEl.innerHTML = '';
  }

  if (typeof window !== 'undefined') {
    window.mountLunarPhaseWidget = mountLunarPhaseWidget;
    window.unmountLunarPhaseWidget = unmountLunarPhaseWidget;
    if (window.WidgetRegistry && typeof window.WidgetRegistry.register === 'function') {
      window.WidgetRegistry.register('LunarPhase', {
        mount: mountLunarPhaseWidget,
        unmount: unmountLunarPhaseWidget
      });
    }
  }
})();
