/**
 * LunarPhaseFullWidget.mjs — Extended Lunar Forecast inspector panel.
 * Shows detailed moon phase, illumination, rise/set times, and night-hike advisories.
 */

  'use strict';
  var TEMPLATE =
    '<div class="at-insp-panel" data-panel-name="lunar" id="at-insp-lunar" role="region" aria-labelledby="at-insp-lunar-title">' +
      '<div class="at-insp-panel-head">' +
        '<span class="at-insp-panel-icon" aria-hidden="true">\uD83C\uDF19</span>' +
        '<span class="at-insp-panel-title" id="at-insp-lunar-title">Lunar Forecast</span>' +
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
        '<div class="at-insp-lunar-timecell"><div class="k">Moonrise</div><div class="v" data-bind="at-insp-lunar-rise">--</div></div>' +
        '<div class="at-insp-lunar-timecell"><div class="k">Moonset</div><div class="v" data-bind="at-insp-lunar-set">--</div></div>' +
        '<div class="at-insp-lunar-timecell"><div class="k">Visibility</div><div class="v" data-bind="at-insp-lunar-visibility">--</div></div>' +
      '</div>' +
      '<div class="at-insp-lunar-advisory" id="at-insp-lunar-advisory">' +
        '<span>\uD83D\uDCA1</span><span data-bind="at-insp-lunar-advisory-text">Check moon phase for night hiking conditions.</span>' +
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
    var draft = props.draft;
    if (!draft && typeof window !== 'undefined' && window.atReadTripDraft) {
      try { draft = window.atReadTripDraft(); } catch (_) {}
    }
    var lunar = null;
    if (typeof window !== 'undefined' && window.atComputeLunarPhase) {
      try { lunar = window.atComputeLunarPhase(draft || {}); } catch (_) {}
    }
    if (lunar) {
      setBind(slotEl, 'at-insp-lunar-phase', lunar.phaseName + ' Moon');
      setBind(slotEl, 'at-insp-lunar-illum', lunar.illumination + '% illuminated');
      setBind(slotEl, 'at-insp-lunar-badge', '\uD83C\uDF12 ' + lunar.illumination + '%');
      var vis = lunar.illumination > 70 ? 'Bright \uD83D\uDD0D' : (lunar.illumination > 30 ? 'Moderate \uD83D\uDD0D\uD83D\uDD0D' : 'Dark \uD83C\uDF0C');
      setBind(slotEl, 'at-insp-lunar-visibility', vis);
      setBind(slotEl, 'at-insp-lunar-rise', lunar.riseTime || '\u2014');
      setBind(slotEl, 'at-insp-lunar-set', lunar.setTime || '\u2014');
      var adv = '';
      if (lunar.phaseName === 'New Moon') adv = 'New moon = darkest skies for stargazing. Excellent night-hiking conditions with headlamp.';
      else if (lunar.phaseName === 'Full Moon') adv = 'Full moon provides natural light for night hiking. No headlamp needed on open terrain.';
      else if (lunar.illumination > 50) adv = lunar.phaseName + ' moon provides moderate natural light. Headlamp still recommended for technical sections.';
      else adv = lunar.phaseName + ' moon means limited natural light. Bring a reliable headlamp with fresh batteries.';
      setBind(slotEl, 'at-insp-lunar-advisory-text', adv);
    }
    // Calendar for next 7 days
    var calEl = slotEl.querySelector('#at-insp-lunar-calendar');
    if (calEl) {
      var days = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
      var calHtml = '<div class="at-insp-lunar-cal-header">Next 7 Nights</div><div class="at-insp-lunar-cal-grid">';
      for (var di = 0; di < 7; di++) {
        var d = new Date();
        d.setDate(d.getDate() + di);
        calHtml += '<div class="at-insp-lunar-cal-day"><span class="cd">' + days[d.getDay()] + ' ' + d.getDate() + '</span><span class="ci">\uD83C\uDF12</span></div>';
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
