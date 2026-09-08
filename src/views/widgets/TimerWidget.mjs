/**
 * TimerWidget.mjs — active trip Trip Timer overview card.
 * ===============================================================
 *
 * Shows the live mission clock plus REAL derived stats: average pace
 * (draft.distance ÷ elapsed) and daylight remaining (weather sunset for
 * today). The old day-badge/day-dots/progress section was removed — it
 * read draft.todayDay / draft.dayLabels, which the designer never writes,
 * and hardcoded fake labels ('Portal', 'Outpost', ...).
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
        '<span class="ov-badge accent" id="ov-state-badge" data-bind="ov-state-badge">--</span>' +
      '</div>' +
      // Mini version (data-widget-state="mini") — compact stat row shown
      // when the widget is collapsed via the ⋯ menu. Hidden by default.
      '<div class="widget-mini-preview timer-mini">' +
        '<span class="mp-ico" aria-hidden="true">🕒</span>' +
        '<span class="mp-v mp-timer" data-bind="ov-mp-timer">--:--</span>' +
        '<span class="mp-sep" aria-hidden="true">·</span>' +
        '<span class="mp-v" data-bind="ov-mp-meta">--</span>' +
      '</div>' +
      '<div class="ov-timer-row">' +
        '<div class="ov-timer-icon" aria-hidden="true">🕒</div>' +
        '<div>' +
          '<div class="ov-timer-clock" id="ov-timer" data-bind="ov-timer">--:--</div>' +
          '<div class="ov-timer-sub" id="ov-timer-sub" data-bind="ov-timer-sub">--</div>' +
        '</div>' +
      '</div>' +
      // Real-data stat rows — hidden until the mount finds live values.
      '<div class="ov-timer-stats" id="ov-timer-stats">' +
        '<div class="ov-timer-stat" id="ov-stat-pace" style="display:none;">' +
          '<span class="ts-ico" aria-hidden="true">⏱️</span>' +
          '<span class="ts-k">Pace</span>' +
          '<span class="ts-v" data-bind="ov-timer-pace">--</span>' +
        '</div>' +
        '<div class="ov-timer-stat" id="ov-stat-daylight" style="display:none;">' +
          '<span class="ts-ico" aria-hidden="true">🌇</span>' +
          '<span class="ts-k">Daylight left</span>' +
          '<span class="ts-v" data-bind="ov-timer-daylight">--</span>' +
        '</div>' +
      '</div>' +
    '</div>';

  function setBind(slotEl, key, value) {
    if (value == null) return;
    var el = slotEl.querySelector('[data-bind="' + key + '"]');
    if (el) el.textContent = value;
  }

  function setShow(slotEl, id, show) {
    var el = slotEl.querySelector('#' + id);
    if (el && el.style) el.style.display = show ? '' : 'none';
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
    // User request (bug fix): a deployed trip must NEVER read "Not started
    // yet" after a reload — if the confirm-state key is missing/stale but
    // the legacy mission flags say the trip started (mission_deployed_at
    // persists in localStorage while the window mirror is gone), fall back
    // to them exactly like atDeriveTripState / TripDialerWidget.detectPhase
    // do. Without this the timer was the ONLY surface that could claim the
    // trip wasn't started while every other surface showed it live.
    try {
      if (window.localStorage && window.localStorage.getItem('mission_completed_at')) return 'complete';
      if (window.localStorage && window.localStorage.getItem('mission_deployed_at')) return 'active';
    } catch (_) {}
    return 'pre-deploy';
  }

  // ── Real-data helpers ─────────────────────────────────────────
  // Pace + daylight use live seams: the shaped weather object
  // (window.__tdLastWeatherData, same source the briefing/forecast
  // surfaces read) for sunset, and the designer draft distance for pace.

  function readWeather() {
    try {
      if (typeof window !== 'undefined' && window.__tdLastWeatherData &&
          typeof window.__tdLastWeatherData === 'object') {
        return window.__tdLastWeatherData;
      }
    } catch (_) {}
    return null;
  }

  // Today's sunset in epoch ms, or null when no real weather is available.
  // Mirrors TripDialerWidget's parsing: raw seconds → *1000, strings → parse.
  function sunsetMs() {
    var wx = readWeather();
    if (!wx) return null;
    var raw = null;
    var d0 = (Array.isArray(wx.days) && wx.days[0] && typeof wx.days[0] === 'object') ? wx.days[0] : null;
    if (d0 && d0.sunsetRaw != null) raw = d0.sunsetRaw;
    else if (d0 && d0.sunset != null) raw = d0.sunset;
    else if (wx.sunset != null) raw = wx.sunset;
    if (raw == null) return null;
    if (typeof raw === 'number') return raw * 1000;
    var ms = Date.parse(String(raw));
    return isNaN(ms) ? null : ms;
  }

  function formatDaylight(msLeft) {
    if (msLeft <= 0) return 'Sunset passed';
    var mins = Math.floor(msLeft / 60000);
    var h = Math.floor(mins / 60);
    var m = mins % 60;
    return h + 'h ' + m + 'm left';
  }

  function formatPace(distKm, seconds) {
    var hours = seconds / 3600;
    if (!(distKm > 0) || hours <= 0) return null;
    return (distKm / hours).toFixed(1) + ' km/h';
  }

  // Parse the mission stamps as epoch ms OR the legacy en-GB locale string
  // ("DD/MM/YYYY HH:MM" — the retired globalExecuteMissionReady writer).
  // Legacy locale strings must be parsed DAY-FIRST or a US-locale browser
  // reads "06/09/2026" as June 9 and the clock shows a wildly wrong elapsed
  // (user report: "Started 30d 0h 0m" after a server restart).
  // ActiveTripView's boot heal rewrites legacy stamps to epoch ms; this is
  // the defensive fallback for direct/mid-session reads.
  function parseStampMs(raw) {
    if (!raw) return null;
    try {
      var s = String(raw).trim();
      if (s === '') return null;
      if (/^\d+$/.test(s)) {
        var n = Number(s);
        return isFinite(n) ? n : null;
      }
      var m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:[ ,]+(\d{1,2}):(\d{2})(?::(\d{2}))?)?/.exec(s);
      if (m) {
        var d = new Date(Number(m[3]), Number(m[2]) - 1, Number(m[1]), Number(m[4] || 0), Number(m[5] || 0), Number(m[6] || 0));
        return isNaN(d.getTime()) ? null : d.getTime();
      }
      var parsed = new Date(s);
      return isNaN(parsed.getTime()) ? null : parsed.getTime();
    } catch (_) {}
    return null;
  }

  function readDeployedMs() {
    try {
      var raw = (typeof window !== 'undefined' && window.mission_deployed_at) ||
        (window.localStorage && window.localStorage.getItem('mission_deployed_at'));
      return parseStampMs(raw);
    } catch (_) {}
    return null;
  }

  function readCompletedMs() {
    try {
      var raw = (typeof window !== 'undefined' && window.mission_completed_at) ||
        (window.localStorage && window.localStorage.getItem('mission_completed_at'));
      return parseStampMs(raw);
    } catch (_) {}
    return null;
  }

  function fmtHms(secs) {
    var h = Math.floor(secs / 3600);
    var m = Math.floor((secs % 3600) / 60);
    var s = secs % 60;
    return (h < 10 ? '0' : '') + h + ':' + (m < 10 ? '0' : '') + m + ':' + (s < 10 ? '0' : '') + s;
  }

  var _timerInterval = null;

  // Recompute the live rows (pace + daylight) from the current state and
  // stamp them into the slot. Returns { pace, daylight } for the mini row.
  function refreshLiveRows(slotEl, draft, state) {
    var pace = null;
    var daylight = null;
    if (state === 'active' || state === 'complete') {
      var deployedMs = readDeployedMs();
      var elapsedSecs = null;
      if (deployedMs != null && state === 'active') {
        elapsedSecs = Math.max(0, Math.floor((Date.now() - deployedMs) / 1000));
      } else if (deployedMs != null && state === 'complete') {
        var completedMs = readCompletedMs();
        if (completedMs != null) elapsedSecs = Math.max(0, Math.floor((completedMs - deployedMs) / 1000));
      }
      if (elapsedSecs != null && elapsedSecs > 0 && draft && draft.distance != null) {
        pace = formatPace(Number(draft.distance), elapsedSecs);
      }
      if (state === 'active') {
        var sun = sunsetMs();
        if (sun != null) daylight = formatDaylight(sun - Date.now());
      }
    }
    var paceShown = !!pace;
    var dayShown = !!daylight;
    setShow(slotEl, 'ov-stat-pace', paceShown);
    setShow(slotEl, 'ov-stat-daylight', dayShown);
    setBind(slotEl, 'ov-timer-pace', pace);
    setBind(slotEl, 'ov-timer-daylight', daylight);
    return { pace: pace, daylight: daylight };
  }

  function mountTimerWidget(slotEl, props) {
    props = props || {};
    if (!slotEl) return;
    var locale = props.locale || detectLocale();
    slotEl.innerHTML = TEMPLATE;

    var draft = props.draft || readTripDraft() || {};

    var state = deriveTripState();
    var timerText = '--:--:--';
    var subText = 'Not started yet';
    var stateBadge = 'Pending';
    if (state === 'active' && readDeployedMs() != null) {
      try {
        var deployed = readDeployedMs();
        timerText = fmtHms(Math.max(0, Math.floor((Date.now() - deployed) / 1000)));
        subText = 'Elapsed since deployment';
        stateBadge = 'Live';
      } catch (_) {}
    } else if (state === 'active') {
      // Live trip but no deploy timestamp (resumed/legacy trip with confirm
      // state only) — must NOT read "Not started yet" beside the Live badge.
      subText = 'Live on Trail';
      stateBadge = 'Live';
    } else if (state === 'complete' && readCompletedMs() != null) {
      try {
        var completed = readCompletedMs();
        var dep = readDeployedMs() || completed;
        var dur = Math.max(0, Math.floor((completed - dep) / 1000));
        timerText = fmtHms(dur);
        subText = 'Total trip duration';
        stateBadge = 'Done';
      } catch (_) {}
    } else if (state === 'pre-deploy' && draft.startDate) {
      try {
        var startMs = new Date(draft.startDate).getTime();
        if (!isNaN(startMs)) {
          var diff = Math.floor((startMs - Date.now()) / 1000);
          // User request: a pre-deploy trip whose planned start time has
          // already passed is stale — show the warning sub instead of a
          // meaningless clamped countdown.
          if (diff < 0) {
            timerText = '00:00:00';
            subText = 'Start time passed';
          } else {
            timerText = fmtHms(diff);
            subText = 'Starts in';
            stateBadge = 'Countdown';
          }
        }
      } catch (_) {}
    }
    setBind(slotEl, 'ov-timer', timerText);
    setBind(slotEl, 'ov-timer-sub', subText);
    setBind(slotEl, 'ov-state-badge', stateBadge);

    // Live stat rows (pace + daylight) — real data only.
    var live = refreshLiveRows(slotEl, draft, state);
    setBind(slotEl, 'ov-mp-timer', timerText);
    setBind(slotEl, 'ov-mp-meta', live.pace || (state === 'active' ? 'Elapsed' : subText));

    // Border accent
    var card = slotEl.querySelector('#ov-timer-card');
    if (card && card.style) card.style.borderLeft = '4px solid #10b981';

    // ── Live interval: tick the elapsed timer every second when active
    if (_timerInterval) clearInterval(_timerInterval);
    if (state === 'active') {
      _timerInterval = setInterval(function () {
        if (!slotEl || !slotEl.querySelector) {
          clearInterval(_timerInterval); _timerInterval = null; return;
        }
        var dep = readDeployedMs();
        if (dep == null) { clearInterval(_timerInterval); _timerInterval = null; return; }
        var el = Math.max(0, Math.floor((Date.now() - dep) / 1000));
        setBind(slotEl, 'ov-timer', fmtHms(el));
        setBind(slotEl, 'ov-timer-sub', 'Elapsed since deployment');
        setBind(slotEl, 'ov-mp-timer', fmtHms(el));
        var liveNow = refreshLiveRows(slotEl, draft, 'active');
        setBind(slotEl, 'ov-mp-meta', liveNow.pace || 'Elapsed');
      }, 1000);
    }
   }

   function unmountTimerWidget(slotEl) {
    if (slotEl) {
      try { slotEl.innerHTML = ''; } catch (_) {}
    }
    if (_timerInterval) {
      clearInterval(_timerInterval);
      _timerInterval = null;
    }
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