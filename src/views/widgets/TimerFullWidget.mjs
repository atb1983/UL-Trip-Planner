/**
 * TimerFullWidget.mjs — Trip Timer inspector panel.
 * Extracted from ActiveTripView.mjs AT_INSPECTOR_TIMER_TEMPLATE + hydration.
 *
 * Shows the mission clock plus REAL derived stats (pace from
 * draft.distance ÷ elapsed, daylight remaining from today's weather
 * sunset). The old fabricated day-dots ("Portal/Outpost/Summit/Exit",
 * "Day N of 4") were removed — they read draft fields the designer never
 * writes.
 */

  'use strict';
  function _t(key, fallback) {
    try {
      if (typeof window !== 'undefined' && typeof window.globalT === 'function') {
        var v = window.globalT(key);
        if (v && v !== key) return v;
      }
    } catch (_) {}
    return fallback || key;
  }
  function _tpl() {
    return '<div class="at-insp-panel" data-panel-name="timer" id="at-insp-timer" role="region" aria-labelledby="at-insp-timer-title">' +
      '<div class="at-insp-panel-head">' +
        '<span class="at-insp-panel-icon" aria-hidden="true">\u23F1\uFE0F</span>' +
        '<span class="at-insp-panel-title" id="at-insp-timer-title">' + _t('widget.timer.title', 'Trip Timer') + '</span>' +
        '<span class="at-insp-panel-badge" data-bind="at-insp-timer-badge">--</span>' +
      '</div>' +
      '<div class="at-insp-timer-clock" id="at-insp-timer-clock" data-bind="at-insp-timer-clock">--:--:--</div>' +
      '<div class="at-insp-timer-sub" id="at-insp-timer-sub" data-bind="at-insp-timer-sub">' + _t('widget.timer.loadingTimer', 'Loading timer…') + '</div>' +
      '<div class="at-insp-timer-stats">' +
        '<div class="at-insp-timer-stat" id="at-insp-stat-pace" style="display:none;">' +
          '<span class="ats-ico" aria-hidden="true">\u23F1\uFE0F</span>' +
          '<span class="ats-k">' + _t('widget.timer.pace', 'Pace') + '</span>' +
          '<span class="ats-v" data-bind="at-insp-timer-pace">--</span>' +
        '</div>' +
        '<div class="at-insp-timer-stat" id="at-insp-stat-daylight" style="display:none;">' +
          '<span class="ats-ico" aria-hidden="true">\uD83C\uDF07</span>' +
          '<span class="ats-k">' + _t('widget.timer.daylightLeft', 'Daylight left') + '</span>' +
          '<span class="ats-v" data-bind="at-insp-timer-daylight">--</span>' +
        '</div>' +
      '</div>' +
    '</div>';
  }
  var TEMPLATE = _tpl();

  function setBind(slotEl, key, value) {
    if (!slotEl || !key || value == null) return;
    try { var el = slotEl.querySelector('[data-bind="' + key + '"]'); if (el) el.textContent = String(value); } catch (_) {}
  }

  function setShow(slotEl, id, show) {
    var el = slotEl.querySelector('#' + id);
    if (el && el.style) el.style.display = show ? '' : 'none';
  }

  // ── Real-data helpers (mirror TimerWidget) ──────────────────────
  function readWeather() {
    try {
      if (typeof window !== 'undefined' && window.__tdLastWeatherData &&
          typeof window.__tdLastWeatherData === 'object') {
        return window.__tdLastWeatherData;
      }
    } catch (_) {}
    return null;
  }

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

  // Today's sunrise (same parsing seam as sunsetMs) — keeps the Daylight
  // stat meaningful after sunset (user report: it dead-ended on "Sunset
  // passed" instead of counting down to the next sunrise).
  function sunriseMs() {
    var wx = readWeather();
    if (!wx) return null;
    var raw = null;
    var d0 = (Array.isArray(wx.days) && wx.days[0] && typeof wx.days[0] === 'object') ? wx.days[0] : null;
    if (d0 && d0.sunriseRaw != null) raw = d0.sunriseRaw;
    else if (d0 && d0.sunrise != null) raw = d0.sunrise;
    else if (wx.sunrise != null) raw = wx.sunrise;
    if (raw == null) return null;
    if (typeof raw === 'number') return raw * 1000;
    var ms = Date.parse(String(raw));
    return isNaN(ms) ? null : ms;
  }

  function formatDaylight(msLeft) {
    if (msLeft > 0) {
      var mins = Math.floor(msLeft / 60000);
      return Math.floor(mins / 60) + 'h ' + (mins % 60) + 'm ' + _t('widget.timer.left', 'left');
    }
    var sr = sunriseMs();
    if (sr == null) return _t('widget.timer.sunsetPassed', 'Sunset passed');
    var mins2 = Math.floor((sr - Date.now()) / 60000);
    if (mins2 <= 0) return _t('widget.timer.sunrisePassed', 'Sunrise passed');
    return _t('widget.timer.sunriseIn', 'Sunrise in') + ' ' + Math.floor(mins2 / 60) + 'h ' + (mins2 % 60) + 'm';
  }

  // SUGGESTED pace (user report: elapsed-seconds derived an absurd
  // "407.5 km/h" minutes after deploy). Honest plan suggestion: distance ÷
  // realistic moving time — activity/intensity/weather-adjusted, with a
  // ~10 min break per moving hour and 8h sleep per night on multi-day
  // trips. Never fabricated: no distance → null (row hidden). Mirrors
  // TimerWidget.suggestPace.
  function suggestPace(distKm, draft) {
    if (!(distKm > 0)) return null;
    var act = String((draft && draft.activity) || 'hike').toLowerCase();
    var speed = ({ walk: 4.5, hike: 5.0, run: 10, cycle: 15, custom: 4.5 })[act] || 5.0;
    var intensity = String((draft && draft.intensity) || 'mod');
    if (intensity === 'high') speed *= 0.9;
    else if (intensity === 'low') speed *= 1.05;
    try {
      var wx = readWeather();
      if (wx) {
        var cur = (wx.current && typeof wx.current === 'object') ? wx.current : wx;
        if (Number(cur.rain) >= 60 || Number(cur.wind) >= 25) speed *= 0.85;
      }
    } catch (_) {}
    var movingHours = distKm / speed;
    var breaksHours = movingHours * (10 / 60); // ~10 min break per hour
    var nights = 0;
    try {
      var dur = Number((draft && draft.durationDays) || 1);
      if (isFinite(dur) && dur > 1) nights = Math.max(0, Math.ceil(dur) - 1);
    } catch (_) {}
    var totalHours = movingHours + breaksHours + nights * 8;
    if (!(totalHours > 0)) return null;
    return (distKm / totalHours).toFixed(1) + ' km/h';
  }

  // Epoch ms OR the legacy en-GB locale string ("DD/MM/YYYY HH:MM" — the
  // retired globalExecuteMissionReady writer). The deploy stamp is stored as
  // epoch ms (String(Date.now())) which new Date(str) cannot parse on its
  // own (Date.parse("1712345678901") → NaN); legacy locale strings must be
  // parsed DAY-FIRST or a US-locale browser reads "06/09/2026" as June 9
  // and the clock shows a wildly wrong elapsed (user report: "Started 30d
  // 0h 0m" after a server restart). ActiveTripView's boot heal rewrites
  // legacy stamps to epoch ms; this parser is the defensive fallback.
  function toMs(raw) {
    if (raw == null) return null;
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

  function mountTimerFull(slotEl, props) {
    if (!slotEl) return;
    props = props || {};
    slotEl.innerHTML = _tpl();
    var draft = props.draft;
    if (!draft && typeof window !== 'undefined' && window.atReadTripDraft) {
      try { draft = window.atReadTripDraft(); } catch (_) {}
    }
    if (!draft) draft = {};

    var state = 'pre-deploy';
    try {
      if (typeof window !== 'undefined' && window.atDeriveTripState) state = window.atDeriveTripState();
    } catch (_) {}

    var now = new Date();
    var clockVal = '--:--:--';
    var subVal = '';
    var badgeVal = _t('widget.timer.state.pending', 'Pending');

    if (state === 'pre-deploy' && draft.startDate) {
      var start = new Date(draft.startDate);
      var diff = start - now;
      if (diff > 0) {
        var d = Math.floor(diff / 86400000);
        var h = Math.floor((diff % 86400000) / 3600000);
        var m = Math.floor((diff % 3600000) / 60000);
        var s = Math.floor((diff % 60000) / 1000);
        clockVal = (d > 0 ? d + 'd ' : '') + (h < 10 ? '0' : '') + h + ':' + (m < 10 ? '0' : '') + m + ':' + (s < 10 ? '0' : '') + s;
        subVal = _t('widget.timer.startsIn', 'Starts in') + ' ' + (d > 0 ? d + 'd ' : '') + (h < 10 ? '0' : '') + h + 'h ' + (m < 10 ? '0' : '') + m + 'm ' + (s < 10 ? '0' : '') + s + 's';
        badgeVal = _t('widget.timer.state.countdown', 'Countdown');
      } else {
        clockVal = '00:00:00';
        subVal = _t('widget.timer.readyToStart', 'Ready to start — press Start Trip.');
      }
    } else if (state === 'active') {
      var deployedAt = null;
      try {
        if (typeof window !== 'undefined' && window.atLoadConfirmState) {
          var cs = window.atLoadConfirmState();
          var depMs0 = toMs(cs && cs.mission_deployed_at);
          if (depMs0 != null) deployedAt = new Date(depMs0);
        }
      } catch (_) {}
      if (!deployedAt && draft && draft.startDate) deployedAt = new Date(draft.startDate);
      if (deployedAt && !isNaN(deployedAt.getTime())) {
        var eDiff = now - deployedAt;
        if (eDiff > 0) {
          var eD = Math.floor(eDiff / 86400000);
          var eH = Math.floor((eDiff % 86400000) / 3600000);
          var eM = Math.floor((eDiff % 3600000) / 60000);
          var eS = Math.floor((eDiff % 60000) / 1000);
          clockVal = (eD > 0 ? eD + 'd ' : '') + (eH < 10 ? '0' : '') + eH + ':' + (eM < 10 ? '0' : '') + eM + ':' + (eS < 10 ? '0' : '') + eS;
          subVal = _t('widget.timer.elapsedOnTrail', 'Elapsed on trail');
          badgeVal = _t('widget.timer.state.live', 'Live');
        } else {
          clockVal = '00:00:00';
          subVal = _t('widget.timer.missionInProgress', 'Mission in progress.');
          badgeVal = _t('widget.timer.state.live', 'Live');
        }
      } else {
        clockVal = '00:00:00';
        subVal = _t('widget.timer.missionInProgress', 'Mission in progress.');
        badgeVal = _t('widget.timer.state.live', 'Live');
      }
    } else if (state === 'complete') {
      var completedAt = null;
      var deployedAt2 = null;
      try {
        if (typeof window !== 'undefined' && window.atLoadConfirmState) {
          var cs2 = window.atLoadConfirmState();
          var compMs = toMs(cs2 && cs2.mission_completed_at);
          var depMs2 = toMs(cs2 && cs2.mission_deployed_at);
          if (compMs != null) completedAt = new Date(compMs);
          if (depMs2 != null) deployedAt2 = new Date(depMs2);
        }
      } catch (_) {}
      if (completedAt && deployedAt2 && !isNaN(completedAt.getTime()) && !isNaN(deployedAt2.getTime())) {
        var cDiff = completedAt - deployedAt2;
        if (cDiff > 0) {
          var cD = Math.floor(cDiff / 86400000);
          var cH = Math.floor((cDiff % 86400000) / 3600000);
          var cM = Math.floor((cDiff % 3600000) / 60000);
          var cS = Math.floor((cDiff % 60000) / 1000);
          clockVal = (cD > 0 ? cD + 'd ' : '') + (cH < 10 ? '0' : '') + cH + ':' + (cM < 10 ? '0' : '') + cM + ':' + (cS < 10 ? '0' : '') + cS;
          subVal = _t('widget.timer.tripCompleteTotal', 'Trip complete — total duration') + ' ' + (cD > 0 ? cD + 'd ' : '') + (cH < 10 ? '0' : '') + cH + 'h ' + (cM < 10 ? '0' : '') + cM + 'm';
          badgeVal = _t('widget.timer.state.done', 'Done');
        } else {
          clockVal = '00:00:00';
          subVal = _t('widget.timer.tripComplete', 'Trip complete.');
          badgeVal = _t('widget.timer.state.done', 'Done');
        }
      } else {
        clockVal = '00:00:00';
        subVal = _t('widget.timer.tripComplete', 'Trip complete.');
        badgeVal = _t('widget.timer.state.done', 'Done');
      }
    } else {
      clockVal = '--:--:--';
      subVal = _t('widget.timer.unknownState', 'Unknown trip state.');
    }

    setBind(slotEl, 'at-insp-timer-clock', clockVal);
    setBind(slotEl, 'at-insp-timer-sub', subVal);
    setBind(slotEl, 'at-insp-timer-badge', badgeVal);

    // Real stat rows: SUGGESTED pace (distance ÷ realistic moving time,
    // activity/intensity/weather-adjusted — never elapsed ÷ distance, which
    // read an absurd "407.5 km/h" right after deploy) + daylight remaining
    // (counting to sunrise after sunset).
    var pace = (draft && draft.distance != null)
      ? suggestPace(Number(draft.distance), draft) : null;
    var daylight = null;
    if (state === 'active') {
      var sun = sunsetMs();
      if (sun != null) daylight = formatDaylight(sun - Date.now());
    }
    setShow(slotEl, 'at-insp-stat-pace', !!pace);
    setShow(slotEl, 'at-insp-stat-daylight', !!daylight);
    setBind(slotEl, 'at-insp-timer-pace', pace);
    setBind(slotEl, 'at-insp-timer-daylight', daylight);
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