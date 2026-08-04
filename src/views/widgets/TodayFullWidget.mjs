/**
 * TodayFullWidget.mjs — Today's Plan inspector panel.
 * Extracted from ActiveTripView.mjs AT_INSPECTOR_TODAY_TEMPLATE + hydration.
 */

  'use strict';
  var TEMPLATE =
    '<div class="at-insp-panel" data-panel-name="today" id="at-insp-today" role="region" aria-labelledby="at-insp-today-title">' +
      '<div class="at-insp-panel-head">' +
        '<span class="at-insp-panel-icon" aria-hidden="true">\uD83D\uDCC5</span>' +
        '<span class="at-insp-panel-title" id="at-insp-today-title">Today\u2019s Plan</span>' +
        '<span class="at-insp-panel-badge" data-bind="at-insp-today-badge">Day -- of --</span>' +
      '</div>' +
      '<div class="at-insp-today-hero">' +
        '<div class="at-insp-today-daybadge">' +
          '<span class="dn" data-bind="at-insp-today-daynum">--</span>' +
          '<span class="dl" data-bind="at-insp-today-dayof">of --</span>' +
        '</div>' +
        '<div class="at-insp-today-lead">' +
          '<div class="at-insp-today-seg" data-bind="at-insp-today-seg">Loading segment\u2026</div>' +
          '<div class="at-insp-today-note" data-bind="at-insp-today-note">--</div>' +
        '</div>' +
      '</div>' +
      '<div class="at-insp-today-stats">' +
        '<div class="at-insp-today-stat"><div class="k">Distance</div><div class="v" data-bind="at-insp-today-dist">--</div></div>' +
        '<div class="at-insp-today-stat"><div class="k">Ascent</div><div class="v" data-bind="at-insp-today-asc">--</div></div>' +
        '<div class="at-insp-today-stat"><div class="k">Est. time</div><div class="v" data-bind="at-insp-today-time">--</div></div>' +
        '<div class="at-insp-today-stat"><div class="k">Camp</div><div class="v" data-bind="at-insp-today-camp">--</div></div>' +
      '</div>' +
      '<div class="at-insp-today-note-box" id="at-insp-today-note-box" data-bind="at-insp-today-note-box">' +
        '<span>\u2139\uFE0F</span>' +
        '<span data-bind="at-insp-today-note-text">Loading plan details\u2026</span>' +
      '</div>' +
    '</div>';

  function setBind(slotEl, key, value) {
    if (!slotEl || !key || value == null) return;
    try { var el = slotEl.querySelector('[data-bind="' + key + '"]'); if (el) el.textContent = String(value); } catch (_) {}
  }

  function mountTodayFull(slotEl, props) {
    if (!slotEl) return;
    props = props || {};
    slotEl.innerHTML = TEMPLATE;
    var draft = props.draft;
    if (!draft && typeof window !== 'undefined' && window.atReadTripDraft) {
      try { draft = window.atReadTripDraft(); } catch (_) {}
    }
    if (!draft) return;

    var totalDays = draft.durationDays || 4;
    var dayNum = 1;
    try {
      if (typeof window !== 'undefined' && window.atDeriveTripState) {
        var state = window.atDeriveTripState();
        if (state === 'active') dayNum = 1;
        else if (state === 'complete') dayNum = totalDays;
      }
    } catch (_) {}
    var distNum = Number(draft.distance) || 0;
    var ascNum = Number(draft.ascent) || 0;
    var segments = [
      { seg: 'Start \u2192 Camp 1', note: 'Begin trek, steady climb to first camp', dist: (distNum ? Math.round(distNum / totalDays) : 6) + ' km', asc: (ascNum ? Math.round(ascNum / totalDays * 0.6) : 800) + ' m', time: '4\u20135 h', camp: 'Camp 1' },
      { seg: 'Camp 1 \u2192 Camp 2', note: 'Continue along ridge, scenic viewpoints', dist: (distNum ? Math.round(distNum / totalDays) : 8) + ' km', asc: (ascNum ? Math.round(ascNum / totalDays * 0.7) : 900) + ' m', time: '5\u20136 h', camp: 'Camp 2' },
      { seg: 'Camp 2 \u2192 Summit \u2192 Camp 2', note: 'Summit push! Early start recommended', dist: (distNum ? Math.round(distNum / totalDays * 0.8) : 10) + ' km', asc: (ascNum ? Math.round(ascNum / totalDays * 1.0) : 1100) + ' m', time: '7\u20139 h', camp: 'Camp 2' },
      { seg: 'Camp 2 \u2192 Exit', note: 'Descent day, celebrate at the trailhead', dist: (distNum ? Math.round(distNum / totalDays * 0.6) : 8) + ' km', asc: (ascNum ? Math.round(ascNum / totalDays * 0.2) : 200) + ' m', time: '4\u20135 h', camp: 'Exit' },
    ];
    var plan = segments[Math.min(dayNum - 1, segments.length - 1)];
    setBind(slotEl, 'at-insp-today-badge', 'Day ' + dayNum + ' of ' + totalDays);
    setBind(slotEl, 'at-insp-today-daynum', String(dayNum));
    setBind(slotEl, 'at-insp-today-dayof', 'of ' + totalDays);
    setBind(slotEl, 'at-insp-today-seg', plan.seg);
    setBind(slotEl, 'at-insp-today-note', plan.note);
    setBind(slotEl, 'at-insp-today-dist', plan.dist);
    setBind(slotEl, 'at-insp-today-asc', plan.asc);
    setBind(slotEl, 'at-insp-today-time', plan.time);
    setBind(slotEl, 'at-insp-today-camp', plan.camp);
    setBind(slotEl, 'at-insp-today-note-text', 'Start early to make the most of daylight. ' + plan.note);
  }

  function unmountTodayFull(slotEl) {
    if (slotEl) slotEl.innerHTML = '';
  }

  if (typeof window !== 'undefined') {
    window.TodayFullTemplate = TEMPLATE;
    window.mountTodayFull = mountTodayFull;
    window.unmountTodayFull = unmountTodayFull;
    if (window.WidgetRegistry && typeof window.WidgetRegistry.register === 'function') {
      window.WidgetRegistry.register('TodayFull', {
        mount: mountTodayFull,
        unmount: unmountTodayFull
      });
    }
  }
// PR-R4.5 Slice 1: real ESM module. `window.*` assignments below are a
// compatibility bridge for legacy consumers; the canonical API is the export list.
export { TEMPLATE, mountTodayFull, unmountTodayFull };
