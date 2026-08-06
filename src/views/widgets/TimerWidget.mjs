/**
 * TimerWidget.mjs — active trip Trip Timer overview card.
 * ===============================================================
 *
 * Shows elapsed timer, day badge, day-dots progress, and progress bar.
 * Reads draft + deployment state from localStorage.
 *
 * Mount contract:
 *   window.mountTimerWidget(slotEl, props) → fills slot.innerHTML
 *     props.locale: 'en' | 'es'
 *   window.unmountTimerWidget(slotEl) → clears slot
 *
 * Conventions:
   - Real ESM module (PR-R4.5 Slice 1): explicit `export`s; window bridge kept for legacy callers.
 *   - Window-attached; tests use vm.runInContext
 */

  'use strict';

  var TEMPLATE =
    '<div class="ov-card widget span-2" id="ov-timer-card">' +
      '<div class="ov-card-head w-h">' +
        '<div class="ov-card-title"><span aria-hidden="true">⏱️</span> Trip Timer</div>' +
        '<span class="ov-badge accent" id="ov-day-badge" data-bind="ov-day-badge">--</span>' +
      '</div>' +
      // Mini version (data-widget-state="mini") — compact stat row shown
      // when the widget is collapsed via the ⋯ menu. Hidden by default.
      '<div class="widget-mini-preview timer-mini">' +
        '<span class="mp-ico" aria-hidden="true">🕒</span>' +
        '<span class="mp-v mp-timer" data-bind="ov-mp-timer">--:--</span>' +
        '<span class="mp-sep" aria-hidden="true">·</span>' +
        '<span class="mp-k">Day</span><span class="mp-v" data-bind="ov-mp-day">--</span>' +
      '</div>' +
      '<div class="ov-timer-row">' +
        '<div class="ov-timer-icon" aria-hidden="true">🕒</div>' +
        '<div>' +
          '<div class="ov-timer-clock" id="ov-timer" data-bind="ov-timer">--:--</div>' +
          '<div class="ov-timer-sub" id="ov-timer-sub" data-bind="ov-timer-sub">--</div>' +
        '</div>' +
      '</div>' +
      '<div class="ov-progress-head">' +
        '<span style="font-size:9px;font-weight:800;color:var(--text-tertiary);text-transform:uppercase;letter-spacing:0.5px;">Trip progress</span>' +
        '<span style="font-size:10px;font-weight:800;color:var(--text-secondary);"><span id="ov-day-num" data-bind="ov-day-num">0</span> / <span id="ov-day-total" data-bind="ov-day-total">?</span> days</span>' +
      '</div>' +
      '<div class="ov-daydots" id="ov-daydots">' +
        '<!-- Populated by mount -->' +
      '</div>' +
      '<div class="ov-progress" id="ov-day-progress" style="display:none;">' +
        '<div class="fill success" id="ov-day-fill" style="width:0%;"></div>' +
      '</div>' +
      '<button type="button" class="ov-open-link" id="ov-timer-expand">' +
        'Open trip timer <span class="arw" aria-hidden="true">→</span>' +
      '</button>' +
    '</div>';

  function setBind(slotEl, key, value) {
    if (value == null) return;
    var el = slotEl.querySelector('[data-bind="' + key + '"]');
    if (el) el.textContent = value;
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

  function readTripDraft() {
    try {
      var raw = window.localStorage && window.localStorage.getItem('td_shell_designer_draft');
      if (raw) return JSON.parse(raw);
    } catch (_) {}
    return null;
  }

  function deriveTripState() {
    try {
      var raw = window.localStorage && window.localStorage.getItem('td_active_trip_confirm_state');
      if (raw) {
        var cs = JSON.parse(raw);
        if (cs && cs.tripState) return cs.tripState;
      }
    } catch (_) {}
    return 'pre-deploy';
  }

  function mountTimerWidget(slotEl, props) {
    props = props || {};
    if (!slotEl) return;
    var locale = props.locale || detectLocale();
    slotEl.innerHTML = TEMPLATE;

    var draft = props.draft || readTripDraft() || {};

    // Timer display
    var state = deriveTripState();
    var isActive = state === 'active';
    var timerText = '--:--';
    var subText = isActive ? 'Mission in progress' : 'Not started yet';
    if (isActive && window.mission_deployed_at) {
      try {
        var deployed = new Date(window.mission_deployed_at);
        if (!isNaN(deployed.getTime())) {
          var elapsed = Math.floor((Date.now() - deployed.getTime()) / 1000);
          var h = Math.floor(elapsed / 3600);
          var m = Math.floor((elapsed % 3600) / 60);
          timerText = (h < 10 ? '0' : '') + h + ':' + (m < 10 ? '0' : '') + m;
          subText = 'Elapsed since deployment';
        }
      } catch (_) {}
    }
    setBind(slotEl, 'ov-timer', timerText);
    setBind(slotEl, 'ov-timer-sub', subText);

    // Day badge
    var dayNum = draft.todayDay != null ? draft.todayDay : 0;
    setBind(slotEl, 'ov-day-badge', 'Day ' + dayNum);
    setBind(slotEl, 'ov-mp-timer', timerText);
    setBind(slotEl, 'ov-mp-day', String(dayNum));

    // Progress head
    var totalDays = draft.duration || draft.totalDays || 4;
    setBind(slotEl, 'ov-day-num', dayNum);
    setBind(slotEl, 'ov-day-total', totalDays);

    // Day-dots
    var dotsEl = slotEl.querySelector('#ov-daydots');
    if (dotsEl && typeof dotsEl.innerHTML !== 'undefined') {
      var labels = draft.dayLabels || ['Portal', 'Outpost', 'Summit', 'Exit'];
      var html = '';
      for (var i = 1; i <= totalDays; i++) {
        var cls = i < dayNum ? 'done' : (i === dayNum ? 'current' : '');
        html += '<div class="ov-daydot' + (cls ? ' ' + cls : '') + '" data-day="' + i + '">' +
          '<span class="dot">' + i + '</span>' +
          '<span class="dl">' + (labels[i - 1] || 'D' + i) + '</span>' +
        '</div>';
      }
      dotsEl.innerHTML = html;
    }

    // Progress bar
    var pct = totalDays > 0 ? Math.min(100, Math.round((dayNum / totalDays) * 100)) : 0;
    var fillEl = slotEl.querySelector('#ov-day-fill');
    var progEl = slotEl.querySelector('#ov-day-progress');
    if (progEl && progEl.style) {
      progEl.style.display = pct > 0 ? '' : 'none';
    }
    if (fillEl && fillEl.style) fillEl.style.width = pct + '%';

    // Border accent
    var card = slotEl.querySelector('#ov-timer-card');
    if (card && card.style) card.style.borderLeft = '4px solid #10b981';

    // ── Wire: Open trip timer button ────────────────────────────────
    var expandBtn = slotEl.querySelector('#ov-timer-expand');
    if (expandBtn && typeof expandBtn.getAttribute === 'function' && expandBtn.getAttribute('data-wired-timer') === null) {
      expandBtn.setAttribute('data-wired-timer', '');
      expandBtn.addEventListener('click', function () {
        try {
          if (typeof window.globalShowPanel === 'function') window.globalShowPanel('timer');
        } catch (_) {}
      });
    }
  }

  function unmountTimerWidget(slotEl) {
    if (slotEl) slotEl.innerHTML = '';
  }

  if (typeof window !== 'undefined') {
    window.mountTimerWidget = mountTimerWidget;
    window.unmountTimerWidget = unmountTimerWidget;
    if (window.WidgetRegistry && typeof window.WidgetRegistry.register === 'function') {
      window.WidgetRegistry.register('Timer', {
        mount: mountTimerWidget,
        unmount: unmountTimerWidget
      });
    }
  }
// PR-R4.5 Slice 1: real ESM module. `window.*` assignments below are a
// compatibility bridge for legacy consumers; the canonical API is the export list.
export { mountTimerWidget, unmountTimerWidget };
