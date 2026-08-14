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

      var now = new Date();
      var clockVal = '--:--:--';
      var subVal = '';
      var badgeVal = dayNum + ' / ' + totalDays + ' days';

      if (state === 'pre-deploy' && draft && draft.startDate) {
        var start = new Date(draft.startDate);
        var diff = start - now;
        if (diff > 0) {
          var d = Math.floor(diff / 86400000);
          var h = Math.floor((diff % 86400000) / 3600000);
          var m = Math.floor((diff % 3600000) / 60000);
          var s = Math.floor((diff % 60000) / 1000);
          clockVal = (d > 0 ? d + 'd ' : '') + (h < 10 ? '0' : '') + h + ':' + (m < 10 ? '0' : '') + m + ':' + (s < 10 ? '0' : '') + s;
          subVal = 'Starts in ' + (d > 0 ? d + 'd ' : '') + (h < 10 ? '0' : '') + h + 'h ' + (m < 10 ? '0' : '') + m + 'm ' + (s < 10 ? '0' : '') + s + 's';
        } else {
          clockVal = '00:00:00';
          subVal = 'Ready to start — press Start Trip.';
        }
      } else if (state === 'active') {
        var deployedAt = null;
        try {
          if (typeof window !== 'undefined' && window.atLoadConfirmState) {
            var cs = window.atLoadConfirmState();
            if (cs && cs.mission_deployed_at) deployedAt = new Date(cs.mission_deployed_at);
          }
        } catch (_) {}
        if (!deployedAt && draft && draft.startDate) deployedAt = new Date(draft.startDate);
        if (deployedAt) {
          var eDiff = now - deployedAt;
          if (eDiff > 0) {
            var eD = Math.floor(eDiff / 86400000);
            var eH = Math.floor((eDiff % 86400000) / 3600000);
            var eM = Math.floor((eDiff % 3600000) / 60000);
            var eS = Math.floor((eDiff % 60000) / 1000);
            clockVal = (eD > 0 ? eD + 'd ' : '') + (eH < 10 ? '0' : '') + eH + ':' + (eM < 10 ? '0' : '') + eM + ':' + (eS < 10 ? '0' : '') + eS;
            subVal = 'Day ' + dayNum + ' of ' + totalDays + ' — elapsed on trail';
          } else {
            clockVal = '00:00:00';
            subVal = 'Mission in progress.';
          }
        } else {
          clockVal = '00:00:00';
          subVal = 'Mission in progress.';
        }
      } else if (state === 'complete') {
        var completedAt = null;
        try {
          if (typeof window !== 'undefined' && window.atLoadConfirmState) {
            var cs2 = window.atLoadConfirmState();
            if (cs2 && cs2.mission_completed_at) completedAt = new Date(cs2.mission_completed_at);
          }
        } catch (_) {}
        var deployedAt2 = null;
        try {
          if (typeof window !== 'undefined' && window.atLoadConfirmState) {
            var cs3 = window.atLoadConfirmState();
            if (cs3 && cs3.mission_deployed_at) deployedAt2 = new Date(cs3.mission_deployed_at);
          }
        } catch (_) {}
        if (completedAt && deployedAt2) {
          var cDiff = completedAt - deployedAt2;
          if (cDiff > 0) {
            var cD = Math.floor(cDiff / 86400000);
            var cH = Math.floor((cDiff % 86400000) / 3600000);
            var cM = Math.floor((cDiff % 3600000) / 60000);
            var cS = Math.floor((cDiff % 60000) / 1000);
            clockVal = (cD > 0 ? cD + 'd ' : '') + (cH < 10 ? '0' : '') + cH + ':' + (cM < 10 ? '0' : '') + cM + ':' + (cS < 10 ? '0' : '') + cS;
            subVal = 'Trip complete — total duration ' + (cD > 0 ? cD + 'd ' : '') + (cH < 10 ? '0' : '') + cH + 'h ' + (cM < 10 ? '0' : '') + cM + 'm';
          } else {
            clockVal = '00:00:00';
            subVal = 'Trip complete.';
          }
        } else {
          clockVal = '00:00:00';
          subVal = 'Trip complete.';
        }
      } else {
        clockVal = '--:--:--';
        subVal = 'Unknown trip state.';
      }

      setBind(slotEl, 'at-insp-timer-clock', clockVal);
      setBind(slotEl, 'at-insp-timer-sub', subVal);
      setBind(slotEl, 'at-insp-timer-badge', badgeVal);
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
