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

  // ── Self-contained widget CSS + starfield animation ─────────────
  var LUNAR_CSS = ''
    + '.lunar-row{display:flex;align-items:center;gap:14px}'
    + '.lunar-emoji-wrap{position:relative;display:flex;align-items:center;justify-content:center;width:72px;height:72px;flex-shrink:0;border-radius:50%;overflow:hidden}'
    // Starfield canvas — animated pseudo-elements + multi-layered box-shadows
    + '.lunar-emoji-wrap::before' + String.fromCharCode(123) + 'content:' + String.fromCharCode(39,39) + ';position:absolute;inset:0;border-radius:50%;background:radial-gradient(ellipse at center,rgba(10,20,40,0.85) 0%,rgba(5,10,25,0.95) 100%)}'
    // Stars layer 1 — slow twinkle (12 small dots)
    + '.lunar-emoji-wrap .lunar-stars{position:absolute;inset:0;border-radius:50%;overflow:hidden}'
    // Rotating glow halo — orbital ring behind the moon
    + '.lunar-emoji-wrap::after' + String.fromCharCode(123) + 'content:' + String.fromCharCode(39,39) + ';position:absolute;inset:3px;z-index:1;border-radius:50%;border:1.5px solid transparent;border-top-color:rgba(167,139,250,0.35);border-right-color:rgba(167,139,250,0.18);border-bottom-color:rgba(167,139,250,0.08);border-left-color:rgba(167,139,250,0.08);box-shadow:inset 0 0 12px rgba(167,139,250,0.12),0 0 8px rgba(167,139,250,0.1);animation:lunar-halo-spin 8s linear infinite}'
    + '.lunar-emoji-wrap .lunar-stars::before' + String.fromCharCode(123) + 'content:' + String.fromCharCode(39,39) + ';position:absolute;inset:-10px;background:transparent;box-shadow:'
      + '8px 12px 0 0 rgba(255,255,255,0.5),'
      + '52px 18px 0 0 rgba(255,255,255,0.3),'
      + '14px 48px 0 0 rgba(255,255,255,0.45),'
      + '60px 55px 0 0 rgba(255,255,255,0.35),'
      + '32px 8px 0 0 rgba(255,255,255,0.25),'
      + '40px 38px 0 0 rgba(255,255,255,0.4),'
      + '4px 32px 0 0 rgba(255,255,255,0.3),'
      + '22px 60px 0 0 rgba(255,255,255,0.35),'
      + '50px 8px 0 0 rgba(255,255,255,0.2),'
      + '66px 42px 0 0 rgba(255,255,255,0.3),'
      + '10px 18px 0 0 rgba(255,255,255,0.28),'
      + '36px 50px 0 0 rgba(255,255,255,0.22);'
      + 'border-radius:50%;animation:lunar-stars-drift 12s linear infinite}'
    // Stars layer 2 — faster, offset twinkle for depth
    + '.lunar-emoji-wrap .lunar-stars::after' + String.fromCharCode(123) + 'content:' + String.fromCharCode(39,39) + ';position:absolute;inset:-10px;background:transparent;box-shadow:'
      + '20px 6px 0 0 rgba(255,255,255,0.35),'
      + '6px 44px 0 0 rgba(255,255,255,0.25),'
      + '44px 30px 0 0 rgba(255,255,255,0.3),'
      + '58px 10px 0 0 rgba(255,255,255,0.2),'
      + '28px 54px 0 0 rgba(255,255,255,0.35),'
      + '12px 8px 0 0 rgba(255,255,255,0.25),'
      + '48px 48px 0 0 rgba(255,255,255,0.28),'
      + '34px 28px 0 0 rgba(255,255,255,0.22);'
      + 'border-radius:50%;animation:lunar-stars-drift 8s linear infinite reverse}'
    // Moon emoji — sits on top with glow
    + '.lunar-emoji-wrap .lunar-emoji{position:relative;z-index:2;font-size:38px;line-height:1;filter:drop-shadow(0 0 8px rgba(167,139,250,0.4)) drop-shadow(0 0 2px rgba(255,255,255,0.6));transition:filter 0.3s ease,opacity 0.35s ease;animation:lunar-glow-pulse 3s ease-in-out infinite}'
    + '@keyframes lunar-stars-drift{0%{transform:rotate(0deg)}100%{transform:rotate(360deg)}}'
    + '@keyframes lunar-halo-spin{0%{transform:rotate(0deg)}100%{transform:rotate(360deg)}}'
    + '@keyframes lunar-glow-pulse{0%,100%{filter:drop-shadow(0 0 8px rgba(167,139,250,0.4)) drop-shadow(0 0 2px rgba(255,255,255,0.6))}50%{filter:drop-shadow(0 0 14px rgba(167,139,250,0.55)) drop-shadow(0 0 4px rgba(255,255,255,0.8))}}'
    // Phase name + next transition
    + '.lunar-phase-name{font-family:Outfit,sans-serif;font-weight:800;font-size:14px;color:var(--text-primary,#f8fafc);line-height:1.2;margin-bottom:2px}'
    + '.lunar-next{font-size:10px;color:var(--text-secondary,#94a3b8);font-weight:600}'
    // Empty state
    + '.lunar-empty-emoji{font-size:48px;margin:8px 0 4px;opacity:0.4}'
    + '.lunar-empty-text{font-size:11px;color:var(--text-tertiary,#64748b)}'
    // Reduced-motion: kill animations
    + '@media (prefers-reduced-motion:reduce){.lunar-emoji-wrap .lunar-stars::before,.lunar-emoji-wrap .lunar-stars::after,.lunar-emoji-wrap .lunar-emoji,.lunar-emoji-wrap::after{animation:none!important;transition:none!important}}';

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

  var POPULATED_TEMPLATE = (function () {
    var h = window.BaseWidget.header('🌙', 'Lunar Phase',
      '<span data-bind="lunar-illumination" style="color:var(--accent,#06b6d4);background:rgba(6,182,212,0.12);">--%</span>');
    return '<style>' + LUNAR_CSS + '</style>' + window.BaseWidget.container(
      h +
      '<div class="widget-mini-preview" style="gap:10px;">'+
        '<span data-bind="lunar-emoji" style="font-size:22px;" aria-hidden="true">🌕</span>'+
        '<span data-bind="lunar-phase" style="font-family:Outfit,sans-serif;font-weight:800;font-size:12px;color:var(--text-primary,#f8fafc);">Full Moon</span>'+
        '<span data-bind="lunar-illumination" style="margin-left:auto;font-family:Outfit,sans-serif;font-weight:800;font-size:14px;color:var(--text-secondary,#94a3b8);">--%</span>'+
      '</div>' +
      '<div class="lunar-row">'+
        '<div class="lunar-emoji-wrap">'+
          '<div class="lunar-stars" aria-hidden="true"></div>'+
          '<span class="lunar-emoji" data-bind="lunar-emoji">🌕</span>'+
        '</div>'+
        '<div class="gc-body">'+
          '<div class="lunar-phase-name" data-bind="lunar-phase">Full Moon</div>'+
          '<div class="lunar-next" data-bind="lunar-next">Next: —</div>'+
        '</div>'+
      '</div>'
    );
  })();

  var EMPTY_TEMPLATE = (function () {
    var h = window.BaseWidget.header('🌙', 'Lunar Phase');
    return '<style>' + LUNAR_CSS + '</style>' + window.BaseWidget.container(
      h +
      '<div class="lunar-empty-emoji">🌑</div>'+
      '<div class="lunar-empty-text" data-i18n="dashboard.widget.lunar.unavailable">Lunar data unavailable</div>',
      null,
      { style: 'text-align:center;' }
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
    // Fade transition between moon phases — fade out → swap → fade in
    var emojiEl = slotEl.querySelector('[data-bind="lunar-emoji"]');
    if (emojiEl && emojiEl.textContent !== emoji) {
      emojiEl.style.opacity = '0';
      setTimeout(function () {
        emojiEl.textContent = emoji;
        emojiEl.style.opacity = '';
      }, 180); // matches half the CSS transition duration
    } else {
      setText('lunar-emoji', emoji);
    }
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
