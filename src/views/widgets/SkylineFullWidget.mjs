/**
 * SkylineFullWidget.mjs — Extended Skyline inspector panel.
 * Shows detailed sky events, transit times, and viewing conditions.
 */

  'use strict';
  var TEMPLATE =
    '<div class="at-insp-panel" data-panel-name="skyline" id="at-insp-skyline" role="region" aria-labelledby="at-insp-skyline-title">' +
      '<div class="at-insp-panel-head">' +
        '<span class="at-insp-panel-icon" aria-hidden="true">\uD83C\uDF0C</span>' +
        '<span class="at-insp-panel-title" id="at-insp-skyline-title">Sky Timeline</span>' +
        '<span class="at-insp-panel-badge" data-bind="at-insp-skyline-badge">-- events</span>' +
      '</div>' +
      '<div class="at-insp-skyline-hero">' +
        '<span class="at-insp-skyline-icon" aria-hidden="true">\uD83C\uDF03</span>' +
        '<div>' +
          '<div class="at-insp-skyline-cond" data-bind="at-insp-skyline-cond">Good viewing</div>' +
          '<div class="at-insp-skyline-sub" data-bind="at-insp-skyline-sub">--</div>' +
        '</div>' +
      '</div>' +
      '<div class="at-insp-skyline-events" id="at-insp-skyline-events">' +
        '<div class="at-insp-skyline-events-title">Upcoming Celestial Events</div>' +
        '<div class="at-insp-skyline-events-list" id="at-insp-skyline-events-list"></div>' +
      '</div>' +
      '<div class="at-insp-skyline-times">' +
        '<div class="at-insp-skyline-timecell"><div class="k">Astro Twilight</div><div class="v" data-bind="at-insp-skyline-twilight">--</div></div>' +
        '<div class="at-insp-skyline-timecell"><div class="k">Best Viewing</div><div class="v" data-bind="at-insp-skyline-best">--</div></div>' +
        '<div class="at-insp-skyline-timecell"><div class="k">Moon Phase</div><div class="v" data-bind="at-insp-skyline-moon">--</div></div>' +
      '</div>' +
    '</div>';

  function setBind(slotEl, key, value) {
    if (!slotEl || !key || value == null) return;
    try { var el = slotEl.querySelector('[data-bind="' + key + '"]'); if (el) el.textContent = String(value); } catch (_) {}
  }

  function mountSkylineFull(slotEl, props) {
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
    var moonPhase = lunar ? lunar.phaseName + ' (' + lunar.illumination + '%)' : '--';
    setBind(slotEl, 'at-insp-skyline-moon', moonPhase);
    var viewingCond = 'Good';
    if (lunar && lunar.illumination > 80) viewingCond = 'Reduced (bright moon)';
    else if (lunar && lunar.illumination < 20) viewingCond = 'Excellent (new moon)';
    setBind(slotEl, 'at-insp-skyline-cond', viewingCond);
    setBind(slotEl, 'at-insp-skyline-sub', 'Best viewing after midnight, away from light pollution');
    setBind(slotEl, 'at-insp-skyline-twilight', 'Astronomical: 30 min after sunset');
    setBind(slotEl, 'at-insp-skyline-best', 'Midnight \u2013 3 AM');
    setBind(slotEl, 'at-insp-skyline-badge', '2 events');
    var eventsList = slotEl.querySelector('#at-insp-skyline-events-list');
    if (eventsList) {
      eventsList.innerHTML =
        '<div class="at-insp-skyline-event"><span class="se-icon">\uD83C\uDF1B</span><div><span class="se-name">Crescent Moon</span><span class="se-time">Visible after sunset</span></div></div>' +
        '<div class="at-insp-skyline-event"><span class="se-icon">\uD83D\uDD2D</span><div><span class="se-name">Stargazing Window</span><span class="se-time">Opens 21:00, peak 00:30</span></div></div>';
    }
  }

  function unmountSkylineFull(slotEl) {
    if (slotEl) slotEl.innerHTML = '';
  }

  if (typeof window !== 'undefined') {
    window.SkylineFullTemplate = TEMPLATE;
    window.mountSkylineFull = mountSkylineFull;
    window.unmountSkylineFull = unmountSkylineFull;
    if (window.WidgetRegistry && typeof window.WidgetRegistry.register === 'function') {
      window.WidgetRegistry.register('SkylineFull', { mount: mountSkylineFull, unmount: unmountSkylineFull });
    }
  }
// PR-R4.5 Slice 1: real ESM module. `window.*` assignments below are a
// compatibility bridge for legacy consumers; the canonical API is the export list.
export { TEMPLATE, mountSkylineFull, unmountSkylineFull };
