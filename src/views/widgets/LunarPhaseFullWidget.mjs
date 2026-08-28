/**
 * LunarPhaseFullWidget.mjs — Extended Lunar Forecast inspector panel.
 * Shows detailed moon phase, illumination, rise/set times, and night-hike advisories.
 */

  'use strict';
  // Minimal grid styling for the next-7-nights strip (the widget ships no
  // dedicated CSS; sibling widgets carry their styles inline, see
  // AchievementsWidget). The strip was previously unstyled + decorative.
  var LUNAR_FULL_CSS =
    '.at-insp-lunar-cal-header{font-size:10px;font-weight:800;letter-spacing:0.6px;text-transform:uppercase;color:var(--text-secondary,#94a3b8);margin:12px 0 8px}' +
    '.at-insp-lunar-cal-grid{display:grid;grid-template-columns:repeat(7,1fr);gap:4px}' +
    '.at-insp-lunar-cal-day{display:flex;flex-direction:column;align-items:center;gap:3px;padding:6px 2px;border-radius:8px;background:rgba(255,255,255,0.03);border:1px solid rgba(255,255,255,0.06)}' +
    '.at-insp-lunar-cal-day .cd{font-size:8.5px;font-weight:700;color:var(--text-secondary,#94a3b8);white-space:nowrap}' +
    '.at-insp-lunar-cal-day .ci{font-size:16px;line-height:1}' +
    '.at-insp-lunar-cal-day .cp{font-size:8.5px;font-weight:800;color:var(--accent,#06b6d4)}' +
    '.at-insp-lunar-cal-day .csq{width:5px;height:5px;border-radius:50%;display:inline-block}' +
    '.at-insp-lunar-cal-today{outline:1px solid var(--accent,#06b6d4);outline-offset:-1px;background:rgba(6,182,212,0.08)}';
  var TEMPLATE =
    '<style>' + LUNAR_FULL_CSS + '</style>' +
    '<div class="at-insp-panel" data-panel-name="lunar" id="at-insp-lunar" role="region" aria-labelledby="at-insp-lunar-title">' +
      '<div class="at-insp-panel-head">' +
        '<span class="at-insp-panel-icon" aria-hidden="true">\uD83C\uDF19</span>' +
        '<span class="at-insp-panel-title" id="at-insp-lunar-title" data-i18n="lunar.forecast">Lunar Forecast</span>' +
        '<span class="at-insp-panel-badge" data-bind="at-insp-lunar-badge">--</span>' +
      '</div>' +
      '<div class="at-insp-lunar-hero">' +
        '<span class="at-insp-lunar-icon" aria-hidden="true">\uD83C\uDF12</span>' +
        '<div>' +
          '<div class="at-insp-lunar-phase" data-bind="at-insp-lunar-phase">--</div>' +
          '<div class="at-insp-lunar-illum" data-bind="at-insp-lunar-illum">--</div>' +
        '</div>' +
      '</div>' +
      '<div class="at-insp-lunar-times">' +
        '<div class="at-insp-lunar-timecell"><div class="k" data-i18n="lunar.moonrise">Moonrise</div><div class="v" data-bind="at-insp-lunar-rise">--</div></div>' +
        '<div class="at-insp-lunar-timecell"><div class="k" data-i18n="lunar.moonset">Moonset</div><div class="v" data-bind="at-insp-lunar-set">--</div></div>' +
        '<div class="at-insp-lunar-timecell"><div class="k" data-i18n="lunar.visibility">Visibility</div><div class="v" data-bind="at-insp-lunar-visibility">--</div></div>' +
      '</div>' +
      '<div class="at-insp-lunar-advisory" id="at-insp-lunar-advisory">' +
        '<span>\uD83D\uDCA1</span><span data-bind="at-insp-lunar-advisory-text" data-i18n="lunar.advisory">Check moon phase for night hiking conditions.</span>' +
      '</div>' +
      '<div class="at-insp-lunar-calendar" id="at-insp-lunar-calendar"></div>' +
    '</div>';

  function setBind(slotEl, key, value) {
    if (!slotEl || !key || value == null) return;
    try { var el = slotEl.querySelector('[data-bind="' + key + '"]'); if (el) el.textContent = String(value); } catch (_) {}
  }

  function mountLunarPhaseFull(slotEl, props) {
    if (!slotEl) return;
    props = props || {};
    slotEl.innerHTML = TEMPLATE;
    var locale = (typeof window !== 'undefined' && window.localStorage && window.localStorage.getItem('td_locale') === 'es') ? 'es' : 'en';
    if (typeof window !== 'undefined' && typeof window.globalReapplyI18n === 'function') window.globalReapplyI18n(slotEl, locale);
    var draft = props.draft;
    if (!draft && typeof window !== 'undefined' && window.atReadTripDraft) {
      try { draft = window.atReadTripDraft(); } catch (_) {}
    }
    var lunar = null;
    if (typeof window !== 'undefined' && window.atComputeLunarPhase) {
      try { lunar = window.atComputeLunarPhase(draft || {}); } catch (_) {}
    }
    if (lunar) {
      var phaseName = lunar.phaseName + ' Moon';
      if (typeof window !== 'undefined' && window.i18nDict) {
        var phaseKey = 'lunar.phase.' + String(lunar.phaseName || '').toLowerCase().replace(/\s+/g, '-');
        phaseName = (window.i18nDict[phaseKey] && (window.i18nDict[phaseKey][locale] || window.i18nDict[phaseKey].en)) || phaseName;
      }
      setBind(slotEl, 'at-insp-lunar-phase', phaseName);
      setBind(slotEl, 'at-insp-lunar-illum', lunar.illumination + '% ' + (locale === 'es' ? 'iluminada' : 'illuminated'));
      setBind(slotEl, 'at-insp-lunar-badge', '\uD83C\uDF12 ' + lunar.illumination + '%');
      var vis = lunar.illumination > 70
        ? (locale === 'es' ? 'Brillante 🔍' : 'Bright 🔍')
        : (lunar.illumination > 30
          ? (locale === 'es' ? 'Moderada 🔍🔍' : 'Moderate 🔍🔍')
          : (locale === 'es' ? 'Oscura 🌌' : 'Dark 🌌'));
      setBind(slotEl, 'at-insp-lunar-visibility', vis);
      setBind(slotEl, 'at-insp-lunar-rise', lunar.riseTime || '\u2014');
      setBind(slotEl, 'at-insp-lunar-set', lunar.setTime || '\u2014');
      var adv = '';
      if (lunar.phaseName === 'New Moon') adv = locale === 'es' ? 'La luna nueva ofrece el cielo más oscuro para observar estrellas. Excelentes condiciones para caminar de noche con linterna.' : 'New moon = darkest skies for stargazing. Excellent night-hiking conditions with headlamp.';
      else if (lunar.phaseName === 'Full Moon') adv = locale === 'es' ? 'La luna llena proporciona luz natural para caminar de noche. No necesitas linterna en terreno abierto.' : 'Full moon provides natural light for night hiking. No headlamp needed on open terrain.';
      else if (lunar.illumination > 50) adv = (locale === 'es' ? 'La luna ' : '') + phaseName + (locale === 'es' ? ' proporciona luz natural moderada. Se recomienda llevar linterna en tramos técnicos.' : ' moon provides moderate natural light. Headlamp still recommended for technical sections.');
      else adv = (locale === 'es' ? 'La luna ' : '') + phaseName + (locale === 'es' ? ' ofrece poca luz natural. Lleva una linterna fiable con pilas nuevas.' : ' moon means limited natural light. Bring a reliable headlamp with fresh batteries.');
      setBind(slotEl, 'at-insp-lunar-advisory-text', adv);
    }
    // Calendar for the next 7 nights — bound to real per-day moon data
    // (P-R4.5 audit fix: every night previously rendered the same hard-coded
    // 🌒 glyph with no illumination / phase / stargazing info, so the strip
    // was decorative only). Uses LunarUtils (the same synodic model as the
    // Lunar Forecast panel) and falls back to the old static glyph when it
    // is unavailable.
    var calEl = slotEl.querySelector('#at-insp-lunar-calendar');
    if (calEl) {
      var days = locale === 'es' ? ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'] : ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
      var nextNights = locale === 'es' ? 'Próximas 7 noches' : 'Next 7 Nights';
      var LU = (typeof window !== 'undefined' && window.LunarUtils) ? window.LunarUtils : null;
      var calHtml = '<div class="at-insp-lunar-cal-header">' + nextNights + '</div><div class="at-insp-lunar-cal-grid">';
      for (var di = 0; di < 7; di++) {
        var d = new Date();
        d.setDate(d.getDate() + di);
        var cell = '<div class="at-insp-lunar-cal-day' + (di === 0 ? ' at-insp-lunar-cal-today' : '') + '">'
          + '<span class="cd">' + days[d.getDay()] + ' ' + d.getDate() + '</span>';
        if (LU) {
          try {
            var frac = LU.lunarFrac(d.getTime());
            var il = LU.lunarIllum(frac);
            var sq = LU.stargazingLabel(il);
            cell += '<span class="ci" title="' + LU.lunarPhaseName(frac) + ' · ' + il + '%">' + LU.lunarGlyph(frac) + '</span>'
              + '<span class="cp">' + il + '%</span>'
              + '<span class="csq" style="background:' + sq.color + '" title="' + sq.label + '"></span>';
          } catch (_) {
            cell += '<span class="ci">\uD83C\uDF12</span>';
          }
        } else {
          cell += '<span class="ci">\uD83C\uDF12</span>';
        }
        cell += '</div>';
        calHtml += cell;
      }
      calHtml += '</div>';
      calEl.innerHTML = calHtml;
    }
  }

  function unmountLunarPhaseFull(slotEl) {
    if (slotEl) slotEl.innerHTML = '';
  }

  if (typeof window !== 'undefined') {
    window.LunarPhaseFullTemplate = TEMPLATE;
    window.mountLunarPhaseFull = mountLunarPhaseFull;
    window.unmountLunarPhaseFull = unmountLunarPhaseFull;
    if (window.WidgetRegistry && typeof window.WidgetRegistry.register === 'function') {
      window.WidgetRegistry.register('LunarPhaseFull', { mount: mountLunarPhaseFull, unmount: unmountLunarPhaseFull });
    }
  }
// PR-R4.5 Slice 1: real ESM module. `window.*` assignments below are a
// compatibility bridge for legacy consumers; the canonical API is the export list.
export { TEMPLATE, mountLunarPhaseFull, unmountLunarPhaseFull };
