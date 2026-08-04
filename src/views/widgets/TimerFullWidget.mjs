/**
 * TimerFullWidget.mjs — Trip Timer inspector panel.
 * Extracted from ActiveTripView.mjs AT_INSPECTOR_TIMER_TEMPLATE + hydration.
 */

  'use strict';
  var TEMPLATE =
    '<div class="at-insp-panel" data-panel-name="timer" id="at-insp-timer" role="region" aria-labelledby="at-insp-timer-title">' +
      '<div class="at-insp-panel-head">' +
        '<span class="at-insp-panel-icon" aria-hidden="true">\u23F1\uFE0F</span>' +
        '<span class="at-insp-panel-title" id="at-insp-timer-title">Trip Timer</span>' +
        '<span class="at-insp-panel-badge" data-bind="at-insp-timer-badge">-- / -- days</span>' +
      '</div>' +
      '<div class="at-insp-timer-clock" id="at-insp-timer-clock" data-bind="at-insp-timer-clock">--:--:--</div>' +
      '<div class="at-insp-timer-sub" id="at-insp-timer-sub" data-bind="at-insp-timer-sub">Loading timer\u2026</div>' +
      '<div class="at-insp-timer-dots" id="at-insp-timer-dots"></div>' +
      '<div class="at-insp-timer-note" id="at-insp-timer-note">' +
        '<span>\u2139\uFE0F</span>' +
        '<span>Day dots fill in as you complete each leg. The clock starts at trip start and pauses at camp.</span>' +
      '</div>' +
    '</div>';

  function setBind(slotEl, key, value) {
    if (!slotEl || !key || value == null) return;
    try { var el = slotEl.querySelector('[data-bind="' + key + '"]'); if (el) el.textContent = String(value); } catch (_) {}
  }

  function mountTimerFull(slotEl, props) {
    if (!slotEl) return;
    props = props || {};
    slotEl.innerHTML = TEMPLATE;
    var draft = props.draft;
    if (!draft && typeof window !== 'undefined' && window.atReadTripDraft) {
      try { draft = window.atReadTripDraft(); } catch (_) {}
    }
    var timerDots = slotEl.querySelector('#at-insp-timer-dots');
    if (timerDots) {
      var state = 'pre-deploy';
      try {
        if (typeof window !== 'undefined' && window.atDeriveTripState) state = window.atDeriveTripState();
      } catch (_) {}
      var dayNum = state === 'pre-deploy' ? 1 : (state === 'active' ? 1 : 4);
      var totalDays = 4;
      var dotLabels = ['Portal', 'Outpost', 'Summit', 'Exit'];
      var html = '';
      for (var di = 0; di < totalDays; di++) {
        var day = di + 1;
        var cls = '';
        if (state === 'complete') cls = 'done';
        else if (state === 'active' && day < dayNum) cls = 'done';
        else if (state === 'active' && day === dayNum) cls = 'current';
        html += '<div class="ov-daydot ' + cls + '" data-day="' + day + '"><span class="dot">' + day + '</span><span class="dl">' + (dotLabels[di] || 'Day ' + day) + '</span></div>';
      }
      timerDots.innerHTML = '<div class="ov-daydots">' + html + '</div>';
      var clockVal = state === 'pre-deploy' ? '00:00:00' : (state === 'active' ? '02:34:18' : '96:00:00');
      var subVal = state === 'pre-deploy' ? 'Not started yet \u2014 press Start Trip to begin the clock.' : (state === 'active' ? 'Day ' + dayNum + ' of ' + totalDays + ' \u2014 elapsed on trail' : 'Trip complete \u2014 total duration 4 days');
      setBind(slotEl, 'at-insp-timer-clock', clockVal);
      setBind(slotEl, 'at-insp-timer-sub', subVal);
      setBind(slotEl, 'at-insp-timer-badge', dayNum + ' / ' + totalDays + ' days');
    }
  }

  function unmountTimerFull(slotEl) {
    if (slotEl) slotEl.innerHTML = '';
  }

  if (typeof window !== 'undefined') {
    window.TimerFullTemplate = TEMPLATE;
    window.mountTimerFull = mountTimerFull;
    window.unmountTimerFull = unmountTimerFull;
    if (window.WidgetRegistry && typeof window.WidgetRegistry.register === 'function') {
      window.WidgetRegistry.register('TimerFull', {
        mount: mountTimerFull,
        unmount: unmountTimerFull
      });
    }
  }
// PR-R4.5 Slice 1: real ESM module. `window.*` assignments below are a
// compatibility bridge for legacy consumers; the canonical API is the export list.
export { TEMPLATE, mountTimerFull, unmountTimerFull };
