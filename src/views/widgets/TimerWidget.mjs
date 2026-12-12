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
    return '<div class="ov-card widget span-2" id="ov-timer-card">' +
      '<div class="ov-card-head w-h">' +
        '<div class="ov-card-title"><span aria-hidden="true">⏱️</span> ' + _t('widget.timer.title', 'Trip Timer') + '</div>' +
        '<span class="ov-badge accent" id="ov-state-badge" data-bind="ov-state-badge">--</span>' +
      '</div>' +
      '<div class="widget-mini-preview timer-mini">' +
        '<span class="mp-ico" aria-hidden="true">🕒</span>' +
        '<span class="mp-v mp-timer" data-bind="ov-mp-timer">--:--</span>' +
        '<span class="mp-sep" aria-hidden="true">·</span>' +
        '<span class="mp-v" data-bind="ov-mp-meta">--</span>' +
      '</div>' +
      '<div class="ov-timer-row">' +
        '<div class="ov-timer-icon" aria-hidden="true">🕒</div>' +
        '<div class="ov-timer-col">' +
          '<div class="ov-timer-clock" id="ov-timer" data-bind="ov-timer">--:--</div>' +
          '<div class="ov-timer-sub" id="ov-timer-sub" data-bind="ov-timer-sub">--</div>' +
        '</div>' +
        '<div class="ov-timer-col ov-timer-col--lap" id="ov-timer-lap-col" style="display:none;">' +
          '<div class="ov-timer-clock ov-timer-clock--lap" data-bind="ov-timer-lap">--:--</div>' +
          '<div class="ov-timer-sub ov-timer-sub--lap">' + _t('widget.timer.lapElapsed', 'Lap elapsed') + '</div>' +
        '</div>' +
      '</div>' +
      '<div class="ov-timer-stats" id="ov-timer-stats">' +
        '<div class="ov-timer-stat" id="ov-stat-pace" style="display:none;">' +
          '<span class="ts-ico" aria-hidden="true">⏱️</span>' +
          '<span class="ts-k">' + _t('widget.timer.suggestedPace', 'Suggested pace') + '</span>' +
          '<span class="ts-v" data-bind="ov-timer-pace">--</span>' +
        '</div>' +
        '<div class="ov-timer-stat" id="ov-stat-daylight" style="display:none;">' +
          '<span class="ts-ico" aria-hidden="true" style="color:#f59e0b"><svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M12 10V2"></path><path d="m4.93 10.93 1.41 1.41"></path><path d="M2 18h2"></path><path d="M20 18h2"></path><path d="m19.07 10.93-1.41 1.41"></path><path d="M22 22H2"></path><path d="m16 6-4 4-4-4"></path><path d="M16 18a4 4 0 0 0-8 0"></path></svg></span>' +
          '<span class="ts-k">' + _t('widget.timer.daylightLeft', 'Daylight left') + '</span>' +
          '<span class="ts-v" data-bind="ov-timer-daylight">--</span>' +
        '</div>' +
        '<div class="ov-timer-stat" id="ov-stat-turnaround" style="display:none;">' +
          '<span class="ts-ico" data-bind="ov-timer-turnaround-ico" aria-hidden="true" style="color:#22c55e"><svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><circle cx="12" cy="12" r="8"></circle><path d="M12 8v4l2.5 2.5"></path><path d="M16.5 7.5 19 5"></path><path d="M16 5h3v3"></path></svg></span>' +
          '<span class="ts-k" data-bind="ov-timer-turnaround-k">' + _t('widget.timer.timeLeftToReturn', 'Time left to return') + '</span>' +
          '<span class="ts-v" data-bind="ov-timer-turnaround">--</span>' +
        '</div>' +
      '</div>' +
    '</div>';
  }

  var TEMPLATE = _tpl();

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

  // Canonical trip-draft key (window.__tdDesignerDraftKey pinned by the
  // Trip Designer, mirrored as window.AT_DRAFT_KEY by ActiveTripView) —
  // never hardcode the draft key on a new read.
  function readTripDraft() {
    try {
      var dsKey = (typeof window !== 'undefined' && typeof window.tdDraftKey === 'function')
        ? window.tdDraftKey()
        : (window.__tdDesignerDraftKey || window.AT_DRAFT_KEY || 'td_shell_designer_draft');
      var raw = window.localStorage && window.localStorage.getItem(dsKey);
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

  // Today's sunrise in epoch ms (same parsing seam as sunsetMs) — used to
  // keep the Daylight stat meaningful after the sun has set (user report:
  // it dead-ended on "Sunset passed" instead of showing the next sunrise).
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
      var h = Math.floor(mins / 60);
      var m = mins % 60;
      return h + 'h ' + m + 'm ' + _t('widget.timer.left', 'left');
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
  // trips. Never fabricated: no distance → null (row hidden).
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

  // Elapsed / countdown clock — plain HH:MM:SS under 24h, "4d 8h 58m" past it.
  // The day rollover is NOT optional: `h` is a raw hour count, so a trip left
  // running (or a countdown longer than a day) printed "696:23:25" — an hour
  // figure read as a clock (user report). Delegates to the Active Trip hero's
  // own timer formatter so the timer card, the AT hero and this widget's
  // sibling Trip Status hero cannot disagree about a long trip; the inline
  // copy is the same rule for a boot where the AT module has not loaded.
  function fmtHms(secs) {
    secs = Math.max(0, Math.floor(Number(secs) || 0));
    try {
      if (typeof window !== 'undefined' && typeof window.atFormatHeroTimer === 'function') {
        return window.atFormatHeroTimer(secs);
      }
    } catch (_) { /* AT module partial — use the inline copy */ }
    var d = Math.floor(secs / 86400);
    if (d > 0) {
      var dh = Math.floor((secs % 86400) / 3600);
      var dm = Math.floor((secs % 3600) / 60);
      return d + 'd ' + dh + 'h ' + dm + 'm';
    }
    var h = Math.floor(secs / 3600);
    var m = Math.floor((secs % 3600) / 60);
    var s = secs % 60;
    return (h < 10 ? '0' : '') + h + ':' + (m < 10 ? '0' : '') + m + ':' + (s < 10 ? '0' : '') + s;
  }

  // ── Break awareness ─────────────────────────────────────────────────
  // A break is NOT this widget's data: `WaypointCheckins` owns the records
  // (`td_trip_breaks`, route-scoped buckets) and `RouteUiHelpers.activeRouteKey`
  // owns which bucket this trip is. This module only READS both and says what
  // they state — it must never write a break, or the timer would become a
  // second owner of a store the Trip Route card already writes.
  //
  // Why here at all (user request: "the trip status and the trip timer are aware
  // of it... the active trip's hero banner too"): the mission clock kept
  // counting straight through a logged break with no hint that the user had told
  // the app they were stopped, so the one screen that measures the trip reported
  // the same thing whether the walker was hiking or eating lunch.
  // ONE read, owned by the break store itself: `WaypointCheckins.activeTripBreak`
  // resolves the trip's route key (through RouteUiHelpers, the same derivation
  // the break WRITE uses) and builds the label. This card used to keep its own
  // copy of both, which is how the clock and the hero could describe one pause
  // two different ways.
  function readActiveBreak(draft) {
    try {
      var WC = (typeof window !== 'undefined') ? window.WaypointCheckins : null;
      if (!WC || typeof WC.activeTripBreak !== 'function') return null;
      if (typeof window === 'undefined' || !window.localStorage) return null;
      return WC.activeTripBreak(window.localStorage, draft) || null;
    } catch (_) { return null; }
  }

  function breakClock(ms) {
    try {
      var tf = (typeof window !== 'undefined' && window.TimeFormat) ? window.TimeFormat : null;
      if (tf && typeof tf.formatClock === 'function') return tf.formatClock(Number(ms)) || '';
      return new Date(Number(ms)).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    } catch (_) { return ''; }
  }

  // "☕ On break since 17:41 · 12 min" — or null when no break is running, so a
  // caller can fall back to the plain elapsed copy. The minute count is derived
  // from the record's own stamp, never from the mission clock.
  function breakSubLabel(draft) {
    var b = readActiveBreak(draft);
    if (!b) return null;
    var clock = breakClock(b.startedAt);
    if (!clock) return null;
    var mins = (typeof b.startedAt === 'number') ? Math.max(0, Math.round((Date.now() - b.startedAt) / 60000)) : 0;
    return '☕ ' + _t('widget.timer.onBreakSince', 'On break since') + ' ' + clock + (mins > 0 ? ' · ' + mins + ' ' + _t('common.minShort', 'min') : '');
  }

  var _timerInterval = null;

  function currentLapLabel(draft) {
    try {
      var startMs = readDeployedMs() || 0;
      if (!(startMs > 0)) {
        var rawCs = window.localStorage && window.localStorage.getItem('td_active_trip_confirm_state');
        var cs = rawCs ? JSON.parse(rawCs) : null;
        if (cs && cs.startedAt) startMs = parseStampMs(cs.startedAt) || 0;
      }
      if (!(startMs > 0)) return null;
      var WC = (typeof window !== 'undefined') ? window.WaypointCheckins : null;
      var routeKey = (window.RouteUiHelpers && typeof window.RouteUiHelpers.activeRouteKey === 'function')
        ? window.RouteUiHelpers.activeRouteKey(draft || readTripDraft() || {})
        : String((draft && draft.routeId) || 'default');
      var checkins = [];
      if (WC && window.localStorage) {
        if (typeof WC.loadCheckins === 'function') checkins = WC.loadCheckins(window.localStorage, routeKey) || [];
        else if (typeof WC.list === 'function') checkins = WC.list(routeKey) || [];
      }
      var last = startMs;
      var now = Date.now();
      for (var i = 0; i < checkins.length; i++) {
        var c = checkins[i] || {};
        var ts = parseStampMs(c.timestamp || c.checkedAt || c.at);
        if (ts && ts > last && ts <= now) last = ts;
      }
      // A break start is also a lap boundary (user request): reset when the walker
      // takes a break, not only when they check in a location.
      var breaks = (WC && typeof WC.loadBreaks === 'function' && window.localStorage)
        ? (WC.loadBreaks(window.localStorage, routeKey) || [])
        : [];
      for (var j = 0; j < breaks.length; j++) {
        var b = breaks[j] || {};
        var bts = parseStampMs(b.startedAt);
        if (bts && bts > last && bts <= now) last = bts;
      }
      return fmtHms(Math.max(0, Math.floor((now - last) / 1000)));
    } catch (_) { return null; }
  }

  function isOvernightTrip(draft) {
    try {
      var d = draft || {};
      if (Number(d.totalDays || d.days || (Array.isArray(d.dayLabels) ? d.dayLabels.length : 0) || 1) > 1) return true;
      var rt = String(d.routeType || d.tripType || d.mode || '').toLowerCase();
      if (rt.indexOf('overnight') >= 0 || rt.indexOf('multi') >= 0 || rt.indexOf('thru') >= 0) return true;
      var wps = Array.isArray(d.waypoints) ? d.waypoints : [];
      for (var i = 0; i < wps.length; i++) {
        var wp = wps[i] || {};
        var k = String(wp.kind || wp.type || wp.pointType || '').toLowerCase();
        if (k === 'camp' || k === 'campsite' || k === 'pitch') return true;
      }
    } catch (_) {}
    return false;
  }

  function tripEndMs(draft) {
    try {
      var d = draft || {};
      var end = d.endDate || d.returnDate || d.dateEnd || '';
      if (!end) return null;
      var t = d.endTime || d.returnTime || '';
      var ms = t ? parseStampMs(String(end) + 'T' + String(t)) : 0;
      if (!ms) ms = parseStampMs(String(end) + 'T23:59:59');
      if (!ms) ms = parseStampMs(end);
      return ms || null;
    } catch (_) { return null; }
  }

  function _campTargetMs(draft, now) {
    try {
      if (typeof document !== 'undefined') {
        var el = document.querySelector('.mn-next-row.pin-camp .mn-next-time');
        if (el) {
          var txt = String(el.textContent || '').trim();
          var m = txt.match(/^(\d{1,2}):(\d{2})$/);
          if (m) {
            var d = new Date(now);
            var ms = new Date(d.getFullYear(), d.getMonth(), d.getDate(), Number(m[1]), Number(m[2]), 0, 0).getTime();
            if (ms - now < -6 * 3600000) ms += 86400000;
            return ms;
          }
        }
      }
    } catch (_) {}
    try {
      var d = draft || {};
      var ct = d.campTime || d.plannedCampTime || '';
      if (ct) {
        var m2 = String(ct).match(/(\d{1,2}):(\d{2})/);
        if (m2) {
          var nd = new Date(now);
          return new Date(nd.getFullYear(), nd.getMonth(), nd.getDate(), Number(m2[1]), Number(m2[2]), 0, 0).getTime();
        }
      }
    } catch (_) {}
    return null;
  }

  function timeLeftTarget(draft) {
    try {
      var d = draft || {};
      var overnight = isOvernightTrip(d);
      var endMs = tripEndMs(d);
      var sun = sunsetMs();
      var now = Date.now();
      var lastDay = !overnight;
      if (overnight) {
        var startMs = parseStampMs(d.startDate || d.dateStart || d.start || '');
        var totalDays = Math.max(1, Number(d.totalDays || d.days || (Array.isArray(d.dayLabels) ? d.dayLabels.length : 0) || 1));
        if (startMs && totalDays > 1) {
          var dayIdx = Math.floor((now - new Date(new Date(startMs).getFullYear(), new Date(startMs).getMonth(), new Date(startMs).getDate()).getTime()) / 86400000) + 1;
          lastDay = dayIdx >= totalDays;
        } else if (endMs) {
          lastDay = (endMs - now) <= 86400000;
        } else {
          lastDay = false;
        }
      }
      var kind = (overnight && !lastDay) ? 'camp' : 'return';
      var targetMs = null;
      if (kind === 'camp') {
        targetMs = _campTargetMs(d, now) || sun;
      } else {
        targetMs = endMs || (!overnight ? sun : null);
      }
      if (!targetMs) return null;
      var diff = targetMs - now;
      var label = (kind === 'camp')
        ? _t('widget.timer.timeLeftToCamp', 'Time left to camp')
        : _t('widget.timer.timeLeftToReturn', 'Time left to return');
      var value;
      if (diff <= 0) {
        value = (kind === 'camp') ? _t('widget.timer.campWindowPassed', 'Camp window passed') : _t('widget.timer.returnWindowPassed', 'Return window passed');
      } else {
        var mins = Math.floor(diff / 60000);
        value = Math.floor(mins / 60) + 'h ' + (mins % 60) + 'm';
      }
      return { label: label, value: value, kind: kind, overdue: diff <= 0 };
    } catch (_) { return null; }
  }

  // Recompute the live rows (pace + daylight) from the current state and
  // stamp them into the slot. Returns { pace, daylight } for the mini row.
  //
  // The pace line is a PLAN SUGGESTION (distance ÷ realistic moving time),
  // not a live measurement — so it is computed ONCE per mount/refresh and
  // cached on the slot. The 1s tick passes { skipPace: true } to keep the
  // suggestion stable instead of "re-tracking" an unchanged number every
  // second (user request). Daylight genuinely changes, so it stays live.
  function refreshLiveRows(slotEl, draft, state, opts) {
    opts = opts || {};
    var pace = null;
    var daylight = null;
    if (state === 'active' || state === 'complete') {
      if (!opts.skipPace) {
        // Pace is a PLAN suggestion (distance ÷ realistic moving time), not
        // elapsed ÷ distance — elapsed only produced absurd "speed so far"
        // values right after deploy (user report: 407.5 km/h).
        if (draft && draft.distance != null) {
          pace = suggestPace(Number(draft.distance), draft);
        }
        try { slotEl.__tmrPace = pace; } catch (_) {}
      } else {
        try { pace = slotEl.__tmrPace || null; } catch (_) { pace = null; }
      }
      if (state === 'active') {
        var sun = sunsetMs();
        if (sun != null) daylight = formatDaylight(sun - Date.now());
      }
    }
    var dayShown = !!daylight;
    setShow(slotEl, 'ov-stat-daylight', dayShown);
    setBind(slotEl, 'ov-timer-daylight', daylight);
    var lap = null;
    if (state === 'active') lap = currentLapLabel(draft);
    setShow(slotEl, 'ov-timer-lap-col', !!lap);
    setBind(slotEl, 'ov-timer-lap', lap);
    var tl = (state === 'active') ? timeLeftTarget(draft) : null;
    setShow(slotEl, 'ov-stat-turnaround', !!tl);
    if (tl) {
      setBind(slotEl, 'ov-timer-turnaround-k', tl.label);
      setBind(slotEl, 'ov-timer-turnaround', tl.value);
      var tlIco = slotEl.querySelector('[data-bind="ov-timer-turnaround-ico"]');
      if (tlIco && tlIco.style) tlIco.style.color = tl.overdue ? '#ef4444' : (tl.kind === 'camp' ? '#f59e0b' : '#22c55e');
      if (tlIco) {
        tlIco.innerHTML = tl.kind === 'camp'
          ? '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M3 20h18L12 4 3 20Z"></path><path d="M12 12l-3 8"></path><path d="M12 12l3 8"></path></svg>'
          : '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1z"></path><line x1="4" y1="22" x2="4" y2="15"></line></svg>';
      }
    }
    if (!opts.skipPace) {
      setShow(slotEl, 'ov-stat-pace', !!pace);
      setBind(slotEl, 'ov-timer-pace', pace);
    }
    return { pace: pace, daylight: daylight, lap: lap, turnaround: tl };
  }

  function mountTimerWidget(slotEl, props) {
    props = props || {};
    if (!slotEl) return;
    var locale = props.locale || detectLocale();
    slotEl.innerHTML = _tpl();
    // THE SAME ⋯ MENU AS EVERY OTHER CARD (user report 2026-12-12: "doesn't have
    // the widget options button as the other widgets"). This card is a legacy
    // `ov-card`, not a registry slot, so nothing attached one. The menu is the
    // shared WidgetActionMenu, attached to the card's own host: collapse works
    // because the card already renders `widget-mini-preview`, and Hide is keyed
    // by the card's id.
    try {
      if (typeof window !== 'undefined' && window.widgetActionMenu
        && typeof window.widgetActionMenu.attach === 'function') {
        slotEl.removeAttribute('data-wam-wired');
        // THE CARD ANSWERS TO THE NORMAL WIDGET KEY (user request 2026-12-12:
        // "convert the trip timer that is legacy to our normal system"). The
        // catalogue already names this card `slot-timer-at` ("Timer", trip
        // timer and pace tracking), so Hide stores that canonical key, the
        // dashboard arrange pass honours it on the next load, and the sidebar
        // Widgets panel lists the card to bring it back. The old key was the
        // card's own id, which nothing read on load and no panel listed.
        window.widgetActionMenu.attach(slotEl, 'TripTimer', null, 'slot-timer-at');
      }
    } catch (_) { /* no menu is not a broken card */ }

    // A card the walker hid stays hidden across reloads: the key it hides under
    // is the one the arrange pass and the Widgets panel read.
    try {
      var vis = (typeof window !== 'undefined' && window.WidgetPersistence
        && typeof window.WidgetPersistence.load === 'function')
        ? window.WidgetPersistence.load() : null;
      var cardEl = slotEl.querySelector('#ov-timer-card') || slotEl;
      if (vis && vis['slot-timer-at'] === false) {
        if (cardEl && cardEl.style) cardEl.style.display = 'none';
        return;
      }
      if (cardEl && cardEl.style && !cardEl.style.display) cardEl.style.display = '';
    } catch (_) { /* visibility is a courtesy, not a gate */ }

    var draft = props.draft || readTripDraft() || {};

    var state = deriveTripState();
    var timerText = '--:--:--';
    var subText = _t('widget.timer.notStartedYet', 'Not started yet');
    var stateBadge = _t('widget.timer.state.pending', 'Pending');
    if (state === 'active' && readDeployedMs() != null) {
      try {
        var deployed = readDeployedMs();
        timerText = fmtHms(Math.max(0, Math.floor((Date.now() - deployed) / 1000)));
        subText = _t('widget.timer.elapsedSinceDeployment', 'Elapsed since deployment');
        stateBadge = _t('widget.timer.state.live', 'Live');
      } catch (_) {}
    } else if (state === 'active') {
      subText = _t('widget.timer.liveOnTrail', 'Live on Trail');
      stateBadge = _t('widget.timer.state.live', 'Live');
    } else if (state === 'complete' && readCompletedMs() != null) {
      try {
        var completed = readCompletedMs();
        var dep = readDeployedMs() || completed;
        var dur = Math.max(0, Math.floor((completed - dep) / 1000));
        timerText = fmtHms(dur);
        subText = _t('widget.timer.totalTripDuration', 'Total trip duration');
        stateBadge = _t('widget.timer.state.done', 'Done');
      } catch (_) {}
    } else if (state === 'pre-deploy' && draft.startDate) {
      try {
        var startMs = new Date(draft.startDate).getTime();
        if (!isNaN(startMs)) {
          var diff = Math.floor((startMs - Date.now()) / 1000);
          if (diff < 0) {
            timerText = '00:00:00';
            subText = _t('widget.timer.startTimePassed', 'Start time passed');
          } else {
            timerText = fmtHms(diff);
            subText = _t('widget.timer.startsIn', 'Starts in');
            stateBadge = _t('widget.timer.state.countdown', 'Countdown');
          }
        }
      } catch (_) {}
    }
    var breakLabel = (state === 'active') ? breakSubLabel(draft) : null;
    if (breakLabel) {
      subText = breakLabel;
      stateBadge = _t('widget.timer.state.onBreak', 'On break');
    }

    setBind(slotEl, 'ov-timer', timerText);
    setBind(slotEl, 'ov-timer-sub', subText);
    setBind(slotEl, 'ov-state-badge', stateBadge);

    // Live stat rows (pace + daylight) — real data only.
    var live = refreshLiveRows(slotEl, draft, state);


    setBind(slotEl, 'ov-mp-timer', timerText);
    setBind(slotEl, 'ov-mp-meta', live.pace || (state === 'active' ? _t('widget.timer.elapsed', 'Elapsed') : subText));

    var timerRow = slotEl.querySelector('.ov-timer-row');
    if (timerRow) {
      timerRow.style.cursor = 'pointer';
      timerRow.setAttribute('role', 'button');
      timerRow.setAttribute('tabindex', '0');
      timerRow.setAttribute('aria-label', _t('widget.activeTrip.lap.logsTitle', 'Lap logs'));
      var openLapLogs = function () {
        try {
          if (typeof window !== 'undefined' && typeof window.globalShowLapLogs === 'function') window.globalShowLapLogs();
        } catch (_) {}
      };
      timerRow.addEventListener('click', openLapLogs);
      timerRow.addEventListener('keydown', function (ev) {
        if (!ev || (ev.key !== 'Enter' && ev.key !== ' ')) return;
        if (typeof ev.preventDefault === 'function') ev.preventDefault();
        openLapLogs();
      });
    }

    // NO COLOURED EDGE (user request 2026-12-12: "it got an extra left tint green
    // that needs to be removed"). The card used to paint its own left border
    // green (live) or amber (on break); the state is already stated in words by
    // the badge and the sub line, so the edge was decoration the other cards do
    // not have.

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
        // Resolved per tick, not once at mount: a break can start or end while
        // this card is on screen, and the label has to follow the store —
        // otherwise "on break" would outlive the break until the next remount.
        var tickBreak = breakSubLabel(draft);
        setBind(slotEl, 'ov-timer', fmtHms(el));
        setBind(slotEl, 'ov-timer-sub', tickBreak || _t('widget.timer.elapsedSinceDeployment', 'Elapsed since deployment'));
        setBind(slotEl, 'ov-state-badge', tickBreak ? _t('widget.timer.state.onBreak', 'On break') : _t('widget.timer.state.live', 'Live'));
        setBind(slotEl, 'ov-mp-timer', fmtHms(el));
        var liveNow = refreshLiveRows(slotEl, draft, 'active', { skipPace: true });
        setBind(slotEl, 'ov-mp-meta', liveNow.pace || _t('widget.timer.elapsed', 'Elapsed'));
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