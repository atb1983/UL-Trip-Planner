import { isPluginEnabled } from '/js/plugin-enabled.mjs';
/**
 * PitchWidget.mjs — dashboard grid card for Pitch Guide.
 * ======================================================
 *
 * Compact pitch-widget card for the dashboard grid. Shows:
 *   - Mini preview: quality score + wind emoji
 *   - Expanded: score ring, wind direction with simplified compass,
 *     key conditions (temp/rain), top tent-orientation tip
 *   - CTA to open full Pitch Guide inspector panel
 *
 * Mount contract:
 *   window.mountPitchWidget(slotEl, props) → fills slot.innerHTML
 *     props.locale: 'en' | 'es'
 *   window.unmountPitchWidget(slotEl) → clears slot
 *
 * Conventions:
 *   - Real ESM module (PR-R4.5 Slice 1): explicit `export`s; window bridge assignments kept for legacy callers.
 *   - Window-attached; tests use vm.runInContext.
 *   - Uses BaseWidget.header() + BaseWidget.container() for consistent chrome.
 */

  'use strict';

  // ─── Self-contained widget CSS ───────────────────────────────────
  var PITCH_CSS = ''
    + '.widget.pitch-widget .w-h .w-title{color:var(--accent,#06b6d4)}'
    + '.pw-hero{display:flex;align-items:center;gap:14px;margin:4px 0 10px}'
    + '.pw-score-ring{position:relative;width:64px;height:64px;flex-shrink:0;display:flex;align-items:center;justify-content:center}'
    + '.pw-score-ring .hr-ring{--hr-size:64px}'
    + '.pw-score-ring svg{width:64px;height:64px;transform:rotate(-90deg)}'
    + '.pw-score-ring .pw-ring-bg{fill:none;stroke:rgba(255,255,255,0.06);stroke-width:5}'
    + '.pw-score-ring .pw-ring-fg{fill:none;stroke-width:5;stroke-linecap:round;transition:stroke-dashoffset 0.6s ease}'
    + '.pw-score-center{position:absolute;display:flex;flex-direction:column;align-items:center;gap:1px}'
    + '.pw-score-num{font-family:Sora,sans-serif;font-weight:850;font-size:20px;line-height:1;letter-spacing:-0.3px}'
    + '.pw-score-label{font-size:7px;font-weight:700;text-transform:uppercase;letter-spacing:0.4px;opacity:0.7}'
    + '.pw-info{flex:1;min-width:0}'
    + '.pw-wind-row{display:flex;align-items:center;gap:8px;margin-bottom:4px}'
    + '.pw-wind-badge{display:inline-flex;align-items:center;gap:3px;padding:2px 8px;border-radius:6px;font-size:10px;font-weight:700}'
    + '.pw-wind-val{font-family:Sora,sans-serif;font-weight:800;font-size:13px;color:var(--text-primary,#f8fafc)}'
    + '.pw-wind-unit{font-size:9px;color:var(--text-tertiary,#64748b);font-weight:600}'
    + '.pw-wind-dir{font-size:10px;color:var(--text-secondary,#94a3b8);font-weight:600}'
    + '.pw-cond-row{display:flex;gap:6px;flex-wrap:wrap}'
    + '.pw-cond-chip{display:inline-flex;align-items:center;gap:3px;padding:2px 8px;border-radius:6px;font-size:10px;font-weight:600;color:var(--text-secondary,#94a3b8);background:rgba(255,255,255,0.03);border:1px solid rgba(255,255,255,0.06)}'
    + '.pw-tip{display:flex;align-items:flex-start;gap:8px;padding:8px 10px;margin:8px 0 10px;border-radius:8px;background:rgba(6,182,212,0.06);border:1px solid rgba(6,182,212,0.12)}'
    + '.pw-tip-ico{font-size:14px;line-height:1.2;flex-shrink:0}'
    + '.pw-tip-ico svg{width:14px;height:14px;stroke:currentColor;fill:none;display:block}'
    + '.pw-tip-body{flex:1;min-width:0}'
    + '.pw-tip-title{font-size:10px;font-weight:700;color:var(--text-primary,#f8fafc);line-height:1.2}'
    + '.pw-tip-desc{font-size:9px;color:var(--text-secondary,#94a3b8);line-height:1.3;margin-top:2px}'
    + '.pw-open-btn{margin:0;width:100%;padding:8px;border-radius:8px;border:1px solid rgba(6,182,212,0.3);background:rgba(6,182,212,0.10);color:var(--accent,#06b6d4);font-size:11px;font-weight:700;cursor:pointer;font-family:inherit;transition:all 0.15s ease;display:flex;align-items:center;justify-content:center;gap:6px;margin-top:2px}'
    + '.pw-open-btn:hover{background:rgba(6,182,212,0.18);border-color:rgba(6,182,212,0.5)}'
    + '.pw-open-btn:focus-visible{outline:2px solid var(--accent,#06b6d4);outline-offset:2px}'
    + '.pw-empty{padding:14px;text-align:center}'
    + '.pw-empty-text{font-size:11px;color:var(--text-secondary,#94a3b8);line-height:1.4;margin:0 0 10px}'
    + '.pw-days{display:flex;gap:6px;margin-bottom:10px;background:rgba(255,255,255,0.03);border:1px solid rgba(255,255,255,0.07);border-radius:8px;padding:4px}'
    + '.pw-day{margin:0;flex:1;padding:6px 4px;min-height:36px;justify-content:center;text-align:center;border-radius:6px;cursor:pointer;border:1px solid transparent;background:transparent;color:var(--text-secondary,#94a3b8);font-family:inherit;transition:all 0.15s;display:flex;flex-direction:column;align-items:center;gap:1px}'
    + '.pw-day:hover{background:rgba(255,255,255,0.05)}'
    + '.pw-day.active{background:rgba(6,182,212,0.12);border-color:rgba(6,182,212,0.4)}'
    + '.pw-day:focus-visible{outline:2px solid var(--accent,#06b6d4);outline-offset:2px}'
    + '.pw-day-name{font-size:10px;font-weight:800}'
    + '.pw-day.active .pw-day-name{color:var(--accent,#06b6d4)}'
    + '.pw-day-score{font-size:9px;font-family:var(--font-mono,monospace);font-weight:700}'
    + '.pw-mini-box{display:flex;align-items:center;gap:10px;padding:8px 10px;margin:8px 0 10px;border-radius:8px;background:rgba(255,255,255,0.02);border:1px solid rgba(255,255,255,0.06)}'
    + '.pw-mini-svg{width:52px;height:52px;flex-shrink:0;background:#0a1120;border-radius:6px;border:1px solid rgba(255,255,255,0.08);display:flex;align-items:center;justify-content:center}'
    + '.pw-mini-svg-lift{font-size:22px}'
    + '.pw-mini-desc{flex:1;min-width:0}'
    + '.pw-mini-title{font-size:10px;font-weight:700;color:var(--text-primary,#f8fafc);display:flex;align-items:center;gap:4px}'
    + '.pw-mini-text{font-size:9px;color:var(--text-secondary,#94a3b8);line-height:1.3;margin-top:2px}'
    + '.pw-actions{display:flex;gap:8px}'
    + '.pw-btn{margin:0;flex:1;padding:8px 7px;min-height:34px;border-radius:8px;border:1px solid rgba(6,182,212,0.3);background:rgba(6,182,212,0.10);color:var(--accent,#06b6d4);font-size:10px;font-weight:700;cursor:pointer;font-family:inherit;transition:all 0.15s;display:flex;align-items:center;justify-content:center;gap:5px}'
    + '.pw-btn-full{flex:1.4}'
    + '.pw-btn:hover{background:rgba(6,182,212,0.18);border-color:rgba(6,182,212,0.5)}'
    + '.pw-btn:focus-visible{outline:2px solid var(--accent,#06b6d4);outline-offset:2px}'
    + '.pw-lift-info{margin:6px 0 2px;padding:8px 10px;border-radius:8px;background:rgba(245,158,11,0.08);border:1px solid rgba(245,158,11,0.22);display:flex;flex-direction:column;gap:8px}'
    + '.pw-lift-row{display:flex;align-items:flex-start;gap:8px}'
    + '.pw-lift-row-main{align-items:flex-start}'
    + '.pw-lift-ico{display:inline-flex;font-size:14px;line-height:1;flex-shrink:0;margin-top:1px}'
    + '.pw-lift-copy{flex:1;min-width:0}'
    + '.pw-lift-title{font-size:11px;font-weight:800;color:var(--text-primary,#f8fafc);line-height:1.2}'
    + '.pw-lift-desc{font-size:9.5px;color:var(--text-secondary,#94a3b8);line-height:1.3;margin-top:2px}'
    + '.pw-lift-depart{align-items:center;padding-top:6px;border-top:1px solid rgba(255,255,255,0.06)}'
    + '.pw-lift-k{font-size:10px;font-weight:700;color:var(--text-secondary,#94a3b8)}'
    + '.pw-lift-v{margin-left:auto;font-family:Sora,Inter,sans-serif;font-size:12px;font-weight:800;color:var(--warning,#f59e0b);font-variant-numeric:tabular-nums}'
    + '@media (prefers-reduced-motion:reduce){.pw-ring-fg,.pw-day,.pw-btn,.pw-open-btn,.pw-mini-box{transition:none!important}}'
    + '.wt-mn-tabs{display:flex;gap:4px;background:rgba(255,255,255,0.03);border:1px solid rgba(255,255,255,0.07);border-radius:8px;padding:4px}'
    + '.wt-mn-tab{margin:0;flex:1;padding:6px 4px;min-height:36px;justify-content:center;text-align:center;border-radius:6px;cursor:pointer;border:1px solid transparent;background:transparent;color:var(--text-secondary,#94a3b8);font-family:inherit;transition:all 0.15s;display:flex;flex-direction:column;align-items:center;gap:1px}'
    + '.wt-mn-tab:hover{background:rgba(255,255,255,0.05)}'
    + '.wt-mn-tab.active{background:rgba(6,182,212,0.12);border-color:rgba(6,182,212,0.4)}'
    + '.wt-mn-tab:focus-visible{outline:2px solid var(--accent,#06b6d4);outline-offset:2px}'
    + '.pw-campnote{margin:6px 0 2px;padding:6px 8px;border-radius:7px;background:rgba(167,139,250,0.10);border:1px solid rgba(167,139,250,0.28);color:#c4b5fd;font-size:10px;font-weight:700;display:flex;align-items:center;gap:6px}'
    + '.pw-campnote--none{background:rgba(148,163,184,0.08);border-color:rgba(148,163,184,0.22);color:var(--text-secondary,#94a3b8)}'
    + '.pw-campnote-ico{display:inline-flex;font-size:12px}'
    + '.pw-inline-ico{display:inline-flex;vertical-align:middle;line-height:1}'
    + '.pw-inline-ico svg{width:1em;height:1em;stroke:currentColor;fill:none}'
    + '@media (prefers-reduced-motion:reduce){.wt-mn-tab{transition:none!important}}';

  // ─── Wind direction helpers ─────────────────────────────────────
  var WIND_DIR_NAMES = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE',
    'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'];

  function _windDirName(deg) {
    if (deg == null) return '—';
    var index = Math.round(deg / 22.5) % 16;
    return WIND_DIR_NAMES[index];
  }

  // ── Camp checklist ────────────────────────────────────────────────
  // The checklist lives in js/camp-checklist.mjs (ONE implementation).
  // `mode` is 'setup' (camp night) or 'lift' (break camp / depart day).
  function _openCampChecklist(trigger, opts) {
    var api = (typeof window !== 'undefined') ? window.CampChecklist : null;
    if (!api || typeof api.open !== 'function') return false;
    var from = trigger || null;
    if (!from) {
      try {
        from = (typeof document !== 'undefined' && document.activeElement) ? document.activeElement : null;
      } catch (_) { from = null; }
    }
    var o = opts || {};
    // Allow button data attrs to drive mode/day (used by delegated/document fallback).
    try {
      if (from && from.getAttribute) {
        if (!o.mode) o.mode = from.getAttribute('data-cc-mode') || 'setup';
        if (o.day == null) {
          var dAttr = from.getAttribute('data-cc-day');
          if (dAttr != null && dAttr !== '') o.day = parseInt(dAttr, 10);
        }
      }
    } catch (_) {}
    try {
      return api.open({ trigger: from, mode: o.mode || 'setup', day: o.day, draft: o.draft });
    } catch (_) {
      return false;
    }
  }

  function _pwIcon(name, fallbackEmoji) {
    var ico = (typeof window !== 'undefined' && window.UL_ICONS && window.UL_ICONS[name]) ? window.UL_ICONS[name] : '';
    return ico || (fallbackEmoji || '');
  }

  function _pwCampDaySet(draft) {
    var camps = (draft && draft.itinerarySchedule && Array.isArray(draft.itinerarySchedule.overnightCamps))
      ? draft.itinerarySchedule.overnightCamps : null;
    if (!camps || !camps.length) return null;
    var set = {};
    for (var i = 0; i < camps.length; i++) {
      var c = camps[i]; if (!c) continue;
      var day = Number(c.dayIndex);
      if (!isFinite(day)) day = Number(c.nightIndex);
      if (isFinite(day)) set[day] = true;
    }
    return set;
  }

  function _pwIsCampDay(draft, dayIndex) {
    var set = _pwCampDaySet(draft);
    if (!set) return true; // unknown schedule: preserve camp-night behavior
    return !!set[dayIndex];
  }

  function _pwFormatTimeFromIso(iso) {
    if (!iso) return '';
    try {
      if (typeof window !== 'undefined' && window.TripItinerarySchedule && typeof window.TripItinerarySchedule.formatScheduleTime === 'function') {
        var f = window.TripItinerarySchedule.formatScheduleTime(iso);
        if (f) return String(f);
      }
      var d = new Date(iso);
      if (!isNaN(d.getTime())) {
        return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false });
      }
      var m = String(iso).match(/T(\d{2}:\d{2})/);
      return m ? m[1] : '';
    } catch (_) { return ''; }
  }

  function _pwRecommendedDepartTime(draft, dayIndex) {
    var t = '';
    try {
      var sched = (draft && draft.itinerarySchedule && Array.isArray(draft.itinerarySchedule.stops))
        ? draft.itinerarySchedule
        : ((typeof window !== 'undefined' && window.TripItinerarySchedule && typeof window.TripItinerarySchedule.readTripItinerarySchedule === 'function')
          ? window.TripItinerarySchedule.readTripItinerarySchedule(draft || {}) : null);
      var stops = (sched && Array.isArray(sched.stops)) ? sched.stops : [];
      var camps = (sched && Array.isArray(sched.overnightCamps)) ? sched.overnightCamps : [];
      var candidates = [];

      // Break-camp morning: previous night's planned departure/start for this day.
      if (dayIndex > 0) {
        for (var ci = 0; ci < camps.length; ci++) {
          var c = camps[ci]; if (!c) continue;
          var cni = Number(c.nightIndex); var cdi = Number(c.dayIndex);
          if (cni === dayIndex - 1 || cdi === dayIndex - 1) {
            var cdep = c.plannedDepartAt || c.plannedDepartureAt || null;
            if (cdep) candidates.push(String(cdep));
          }
        }
      }

      // Timeline/stop departures for this day (prefer explicit day start/departure).
      var bestStop = null;
      for (var i = 0; i < stops.length; i++) {
        var s = stops[i]; if (!s) continue;
        var di = Number(s.dayIndex);
        if (isFinite(di) && di !== dayIndex) continue;
        var dep = s.plannedDepartureAt || s.departureAt || null;
        if (!dep) continue;
        if (!bestStop || String(dep) < String(bestStop)) bestStop = dep;
      }
      if (bestStop) candidates.push(String(bestStop));

      // Pick earliest timeline-derived start for the day.
      if (candidates.length) {
        candidates.sort();
        t = _pwFormatTimeFromIso(candidates[0]);
      }
    } catch (_) {}
    if (!t && dayIndex === 0 && draft && draft.startTime) t = String(draft.startTime).trim();
    return t;
  }

  function _renderLiftInfo(dayIndex, draft) {
    var n = (Number(dayIndex) || 0) + 1;
    var dep = _pwRecommendedDepartTime(draft, dayIndex);
    var depLabel = dep || _t('widget.pitch.departureStart.planned', 'Planned start');
    return '' +
      '<div class="pw-lift-info" role="status">' +
        '<div class="pw-lift-row pw-lift-row-main">' +
          '<span class="pw-lift-ico" aria-hidden="true" style="color:var(--accent,#06b6d4);">' + _pwIcon('svgBox', '') + '</span>' +
          '<div class="pw-lift-copy">' +
            '<div class="pw-lift-title">' + _esc(_t('widget.pitch.lift.title', 'Lift camp and depart')) + '</div>' +
            '<div class="pw-lift-desc">' + _esc(_t('widget.pitch.lift.desc', 'No camp night {n}. Pack up and start at the recommended time.', { n: n })) + '</div>' +
          '</div>' +
        '</div>' +
        '<div class="pw-lift-row pw-lift-depart">' +
          '<span class="pw-lift-ico" aria-hidden="true" style="color:var(--warning,#f59e0b);">' + _pwIcon('svgClock', '') + '</span>' +
          '<span class="pw-lift-k">' + _esc(_t('widget.pitch.departureStart', 'Recommended departure')) + '</span>' +
          '<strong class="pw-lift-v">' + _esc(depLabel) + '</strong>' +
        '</div>' +
      '</div>';
  }

  // ─── Score color / grade ────────────────────────────────────────

  function _scoreColor(score) {
    if (score >= 80) return '#10b981';
    if (score >= 55) return '#f59e0b';
    return '#ef4444';
  }

  function _gradeSpec(score) {
    if (score >= 80) return { key: 'widget.pitch.grade.excellent', fb: 'Excellent' };
    if (score >= 65) return { key: 'widget.pitch.grade.good', fb: 'Good' };
    if (score >= 45) return { key: 'widget.pitch.grade.fair', fb: 'Fair' };
    return { key: 'widget.pitch.grade.poor', fb: 'Poor' };
  }

  function _scoreLabel(score) {
    var spec = _gradeSpec(score);
    return _t(spec.key, spec.fb);
  }

  function _esc(s) {
    return String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  // Overnight gate: Pitch Guide is overnight-only. A day trip has none of
  // the standard overnight signals (explicit flag, durationDays > 1,
  // durationHours >= 18, nights > 0).
  function _pwIsOvernightTrip(draft) {
    if (!draft) return false;
    if (draft.isOvernight || draft.stayOvernight || draft.overnight) return true;
    if (draft.tripType === 'overnight' || draft.duration === 'overnight') return true;
    if (typeof draft.nights === 'number' && draft.nights > 0) return true;
    if (typeof draft.durationDays === 'number' && draft.durationDays > 1) return true;
    if (typeof draft.durationHours === 'number' && draft.durationHours >= 18) return true;
    return false;
  }

  // ── Multiday itinerary (weather-backed only) ──────────────────────
  var _pwActiveDay = 0;

  function _pitchConditionsFromCurrent(current) {
    if (!current || typeof current !== 'object') return null;
    var windSpeed = typeof current.wind === 'number' ? current.wind : null;
    var windDeg = typeof current.windDeg === 'number' ? current.windDeg :
      (typeof current.windDirection === 'number' ? current.windDirection : null);
    var temp = typeof current.temp === 'number' ? current.temp : null;
    var rain = typeof current.rain === 'number' ? current.rain : null;
    // A pitch assessment needs real wind speed/direction, temperature, and
    // precipitation values. Do not fill missing fields with mock conditions.
    if (windSpeed === null || windDeg === null || temp === null || rain === null) return null;
    return {
      windSpeed: Math.round(windSpeed),
      windDeg: windDeg,
      gust: typeof current.gust === 'number' ? Math.round(current.gust) : null,
      temp: Math.round(temp),
      rain: Math.round(rain)
    };
  }

  function _fetchPitchWeather() {
    var draft = null;
    if (typeof window !== 'undefined' && window.atReadTripDraft) {
      try { draft = window.atReadTripDraft(); } catch (_) {}
    }
    if (!draft && typeof window !== 'undefined' && window.localStorage) {
      try {
        var dRaw = window.localStorage.getItem('td_shell_designer_draft');
        if (dRaw) draft = JSON.parse(dRaw);
      } catch (_) {}
    }
    var wx = null;
    // Route through the canonical AT weather accessor when loaded (same as
    // the drawer + full panel): it installs/re-claims the live bridge (real
    // server forecast with a valid key; honest unavailable otherwise) and
    // never silently serves mock through a legacy keyless service left on
    // the seam. Legacy chain only as the standalone-sandbox fallback.
    var ws = null;
    if (typeof window !== 'undefined') {
      try {
        if (typeof window.atWxService === 'function') ws = window.atWxService();
      } catch (_) { /* fall through to the legacy chain */ }
    }
    if (!ws && typeof window !== 'undefined') {
      ws = window.__tdWeatherService || window.WeatherInteractor || (typeof window.WeatherService === 'function' ? new window.WeatherService(new window.MockWeatherProvider()) : null);
    }
    if (ws && typeof ws.getWeatherData === 'function') {
      try { wx = ws.getWeatherData((draft && draft.origin) || 'Current Location', false, 'live'); } catch (_) {}
    }
    return { draft: draft, weather: wx };
  }

  // Minute-of-day (0-1439) of a forecast row timestamp.
  function _pwMinutesOfDay(date) {
    return date.getHours() * 60 + date.getMinutes();
  }

  // Sunset of a forecast day in minutes-of-day (sunsetRaw epoch seconds or
  // "HH:MM" string). Null when the day has no sun data.
  function _pwSunsetMin(day) {
    try {
      if (!day) return null;
      var set = null;
      if (typeof day.sunsetRaw === 'number') set = _pwMinutesOfDay(new Date(day.sunsetRaw * 1000));
      else if (typeof day.sunset === 'string') {
        var p = day.sunset.split(':').map(Number);
        if (p.length === 2 && !isNaN(p[0]) && !isNaN(p[1]) && p[0] >= 0 && p[0] < 24) set = p[0] * 60 + p[1];
      }
      return (set == null || !isFinite(set)) ? null : set;
    } catch (_) { return null; }
  }

  // Hourly row nearest to a target minute-of-day (round-the-clock distance).
  function _pwNearestHourly(hourly, targetMin) {
    if (!Array.isArray(hourly) || !hourly.length) return null;
    var best = null;
    var bestDist = Infinity;
    for (var i = 0; i < hourly.length; i++) {
      var hs = hourly[i];
      if (!hs || typeof hs.dt !== 'number') continue;
      var slotMin = _pwMinutesOfDay(new Date(hs.dt * 1000));
      var dist = Math.min(Math.abs(slotMin - targetMin), 1440 - Math.abs(slotMin - targetMin));
      if (dist < bestDist) { bestDist = dist; best = hs; }
    }
    return best;
  }

  // Camp-hour preference (parity with the full modal + trip-score blend):
  // grade the night you pitch — the hourly row nearest sunset + 30' (19:00
  // fallback) — never the hot daytime peak, so a 35° afternoon does not
  // ding a cool 21:00 campout (user reports: heat double-counted, surfaces
  // disagreeing). Falls back to the daily summary when the payload has no
  // usable hourly coverage (legacy behavior preserved).
  function _pitchConditionsFromDay(day) {
    if (!day || typeof day !== 'object') return null;
    if (Array.isArray(day.hourly) && day.hourly.length) {
      var setMin = _pwSunsetMin(day);
      var target = (setMin != null) ? (setMin + 30) % 1440 : 19 * 60;
      var slotRow = _pwNearestHourly(day.hourly, target);
      var slot = slotRow && (slotRow.slot || slotRow);
      if (slot) {
        var c = {};
        if (typeof slot.wind === 'number') c.wind = slot.wind;
        if (typeof slot.windDeg === 'number') c.windDeg = slot.windDeg;
        else if (typeof slot.windDirection === 'number') c.windDirection = slot.windDirection;
        if (typeof slot.temp === 'number') c.temp = slot.temp;
        if (typeof slot.rain === 'number') c.rain = slot.rain;
        if (typeof slot.gust === 'number') c.gust = slot.gust;
        var cc = _pitchConditionsFromCurrent(c);
        if (cc) return cc;
      }
    }
    return _pitchConditionsFromCurrent(day.current || day.peak || day.start);
  }

  // Trip-window scoping (user report: "Pitch widget shows multiple days
  // but the trip is only a 1 day trip"): the day scrubber must only offer
  // forecast days that fall INSIDE the trip's own range. Uses the SAME
  // canonical calendar-day window the Trip Score + advisories use —
  // atTripWindowDays (duration = max(1, round(durationDays)), aligned to
  // local midnight of the start date), so a 1-day trip shows exactly one
  // day and a sub-day trip shows its single calendar day. When the
  // canonical seam isn't loaded (standalone sandboxes) or the draft has no
  // usable start date, every forecast day is kept — legacy behavior.
  function _fetchPitchDays(weather, draft) {
    var days = [];
    if (!weather || !Array.isArray(weather.days)) return days;
    var windowed = weather.days;
    try {
      if (typeof window !== 'undefined' && typeof window.atTripWindowDays === 'function') {
        windowed = window.atTripWindowDays(weather.days, draft || null) || weather.days;
      }
    } catch (_) { windowed = weather.days; }
    for (var i = 0; i < windowed.length; i++) {
      var conditions = _pitchConditionsFromDay(windowed[i]);
      if (!conditions) continue;
      // Per-day moon (celestial-gated) so day chips + the selected day's
      // score share the SAME lunar input (parity with the full panel).
      if (isPluginEnabled('celestial')) {
        var moon = _moonAt(draft, i);
        if (moon && moon.illumination != null) conditions.moonIllum = moon.illumination;
      }
      conditions.score = _computePitchScore(conditions);
      days.push(conditions);
    }
    return days;
  }

  // A place as a NAME, never a bare coordinate pair (user request: "if we have
  // the location name, it is better if we try to show it"). Same rule as the
  // full drawer: the designer's name candidates first (originName →
  // cityInput → origin), formatted through the canonical tdFormatLocation seam
  // (home coords → "My location", raw pair → 2 decimals). Seam absent
  // (standalone) → the raw value, which is what this module always did.
  function _pwPlaceLabel(draft, fallback) {
    var fb = fallback || 'Current Location';
    var candidates = draft ? [draft.originName, draft.cityInput, draft.origin] : [];
    for (var i = 0; i < candidates.length; i++) {
      var raw = candidates[i] == null ? '' : String(candidates[i]).trim();
      if (!raw) continue;
      if (typeof window !== 'undefined' && typeof window.tdFormatLocation === 'function') {
        try {
          var out = window.tdFormatLocation(raw);
          if (out) return String(out);
        } catch (_) { /* keep the raw value */ }
      }
      return raw;
    }
    return fb;
  }

  function _fetchPitchData(dayIndex) {
    var fetched = _fetchPitchWeather();
    var draft = fetched.draft;
    var wx = fetched.weather;
    var current = _pitchConditionsFromCurrent(wx && wx.current);
    var locName = _pwPlaceLabel(draft);

    // Single source of truth: atActiveTripOverdue() derives from the
    // planned window (startDate + durationDays) + 60-min grace in
    // ActiveTripView.mjs — never hand-roll the window math here.
    var isOverdue = false;
    try {
      if (typeof window !== 'undefined' && window.atActiveTripOverdue) {
        isOverdue = window.atActiveTripOverdue();
      }
    } catch (_) {}

    if (!current || isOverdue) {
      return {
        draft: draft,
        windDeg: null,
        windSpeed: null,
        windDirName: '—',
        gust: null,
        temp: null,
        rain: null,
        moonIllum: null,
        locName: locName,
        hasWeather: false,
        weather: wx,
        outOfRange: !!isOverdue
      };
    }

    var result = {
      draft: draft,
      windDeg: current.windDeg,
      windSpeed: current.windSpeed,
      windDirName: _windDirName(current.windDeg),
      gust: current.gust,
      temp: current.temp,
      rain: current.rain,
      moonIllum: null,
      locName: locName,
      hasWeather: true,
      weather: wx
    };

    // Moon data — celestial-plugin gated (user request).
    if (isPluginEnabled('celestial') && typeof window !== 'undefined' && window.atComputeLunarPhase) {
      try {
        var moon = window.atComputeLunarPhase(draft);
        if (moon) result.moonIllum = moon.illumination;
      } catch (_) {}
    }

    // Day scrubber parity: use only forecast days that contain real pitch
    // conditions AND fall inside the trip window (1-day trip → one day).
    // If the selected day is unavailable, retain current data.
    var days = _fetchPitchDays(wx, draft);
    var day = days[dayIndex];
    if (day) {
      result.windSpeed = day.windSpeed;
      result.windDeg = day.windDeg;
      result.windDirName = _windDirName(day.windDeg);
      result.gust = day.gust;
      result.temp = day.temp;
      result.rain = day.rain;
      if (day.moonIllum != null) result.moonIllum = day.moonIllum;
    }

    return result;
  }

  // ── Day scrubber + mini campsite visual (mockup parity) ─────────
  // Tabstrip-style day selector with score-colored dot indicator.
  function _dayWeekdayLabel(draft, dayIndex) {
    if (!draft || !draft.startDate) return '';
    try {
      var start = new Date(draft.startDate);
      if (isNaN(start.getTime())) return '';
      var d = new Date(start.getTime() + dayIndex * 86400000);
      var days = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
      return days[d.getDay()];
    } catch (_) { return ''; }
  }

  // An overnight trip that camps D1 and not D2 must say so here too.
  // Absent schedule → no note at all (preserve camp-night behavior).
  function _renderCampNote(dayIndex, draft) {
    var set = _pwCampDaySet(draft);
    if (!set) return '';
    if (!set[dayIndex]) return _renderLiftInfo(dayIndex, draft);
    var n = (Number(dayIndex) || 0) + 1;
    var tint = _pwTipTint('camp');
    return '<div class="pw-campnote" role="status" data-pw-camp-note="1" style="background:' + tint.bg + ';border-color:' + tint.bd + ';color:' + tint.fg + ';">'
      + '<span class="pw-campnote-ico" aria-hidden="true" style="color:' + tint.fg + ';">' + _pwIcon('svgCamp', '') + '</span> '
      + _esc(_t('widget.pitch.campNightNote', 'Camp night {n} — pitch before sunset', { n: n }))
      + '</div>';
  }

  function _renderDayScrubber(days, activeIdx, draft) {
    var html = '<div class="wt-mn-tabs" role="tablist" aria-label="' + _esc(_t('widget.pitch.daysAria', 'Trekking Day')) + '">';
    for (var i = 0; i < days.length; i++) {
      var dd = days[i] || {};
      var wd = _dayWeekdayLabel(draft, i);
      // No day dot (user request: "remove the dots"): the tab is a day SELECTOR
      // — its label is the day — and the score's own colour is already on screen
      // twice (the ring and the badge), so a 6px dot was a third, unlabelled copy
      // of it. The day's score still exists, LABELLED: the tab carries it as a
      // tooltip (and as data-wt-score, the same number that colours the ring),
      // which is information the dot only implied with a colour.
      var dayScore = Math.round(Number(dd.score) || 0);
      var dayTip = _t('widget.pitch.dayScoreTip', 'Pitch score {n}/100', { n: dayScore });
      // The tab states the NIGHT's status in its tooltip; the visible note
      // under the strip (below) is what a touch reader gets.
      var campSet = _pwCampDaySet(draft);
      var campsThisDay = campSet ? !!campSet[i] : null;
      if (campsThisDay === false) dayTip += ' · ' + _t('widget.pitch.tabNoCamp', 'no camp');
      html += '<button type="button" class="wt-mn-tab' + (i === activeIdx ? ' active' : '') + '" data-wt-day="' + (i + 1) + '" data-wt-score="' + dayScore + '" data-pw-camp="' + (campsThisDay === false ? '0' : (campsThisDay ? '1' : '')) + '" title="' + _esc(dayTip) + '" role="tab" aria-selected="' + (i === activeIdx ? 'true' : 'false') + '">' +
        'D' + (i + 1) + (wd ? ' &middot; ' + _esc(wd) : '') +
      '</button>';
    }
    return html + '</div>';
  }

  function _renderMiniCampsite(d, opts) {
    opts = opts || {};
    if (opts.lift) {
      var dep = opts.departureLabel || _t('widget.pitch.departureStart.planned', 'Planned start');
      return '' +
        '<div class="pw-mini-box pw-mini-box-lift">' +
          '<div class="pw-mini-svg pw-mini-svg-lift" aria-hidden="true" style="color:var(--warning,#f59e0b);font-size:22px;">' + _pwIcon('svgSunrise', _pwIcon('svgClock', '')) + '</div>' +
          '<div class="pw-mini-desc">' +
            '<div class="pw-mini-title"><span aria-hidden="true" style="color:var(--accent,#06b6d4);margin-right:4px;">' + _pwIcon('svgBox', '') + '</span><span>' + _esc(_t('widget.pitch.lift.miniTitle', 'Break camp')) + '</span></div>' +
            '<div class="pw-mini-text">' + _esc(_t('widget.pitch.lift.miniDesc', 'Depart around {time}. Pack shelter, check the site, and start on time.', { time: dep })) + '</div>' +
          '</div>' +
        '</div>';
    }
    var optimal = Math.round(((d.windDeg + 180) % 360 + 360) % 360);
    var optName = _windDirName(optimal);
    var tipVars = { dir: d.windDirName || '—', opt: optName, deg: optimal };
    var tip = d.windSpeed > 25
      ? _t('widget.pitch.tip.highWind', 'High wind: align door to {opt} ({deg}°) and guy out the windward side.', tipVars)
      : _t('widget.pitch.tip.tail', 'Tail pegged into {dir} wind. Door sheltered facing {opt} ({deg}°).', tipVars);
    return '' +
      '<div class="pw-mini-box">' +
        '<div class="pw-mini-svg">' +
          '<svg width="44" height="44" viewBox="0 0 60 60" role="img" aria-label="' + _esc(_t('widget.pitch.previewAria', 'Campsite preview with tent orientation')) + '">' +
            '<defs><marker id="pw-m-wind" markerWidth="6" markerHeight="6" refX="5" refY="3" orient="auto"><path d="M0,1 L5,3 L0,5" fill="#f87171"/></marker></defs>' +
            '<circle cx="16" cy="18" r="8" fill="rgba(16,185,129,0.22)" stroke="#10b981" stroke-width="1"/>' +
            '<path d="M16 11c2 2 3 4 2 7-2-1-4-3-5-6 1 0 2 0 3-1z" fill="#34d399" opacity="0.9"/>' +
            '<g id="pwMiniTent" transform="translate(30,34) rotate(' + optimal + ')">' +
              '<polygon points="0,-12 -8,8 8,8" fill="rgba(6,182,212,0.35)" stroke="#06b6d4" stroke-width="1.5"/>' +
              '<line x1="0" y1="-12" x2="0" y2="8" stroke="#22d3ee" stroke-width="1"/>' +
            '</g>' +
            '<path d="M5,8 Q20,14 35,8" fill="none" stroke="#f87171" stroke-width="1.5" marker-end="url(#pw-m-wind)"/>' +
          '</svg>' +
        '</div>' +
        '<div class="pw-mini-desc">' +
          '<div class="pw-mini-title"><span aria-hidden="true" style="color:var(--accent,#06b6d4);margin-right:4px;">' + _pwIcon('svgCamp', '') + '</span><span>' + _esc(_t('widget.pitch.aeroTitle', 'Pitch Aerodynamics')) + '</span></div>' +
          '<div class="pw-mini-text">' + _esc(tip) + '</div>' +
        '</div>' +
      '</div>';
  }

  function _computePitchScore(d) {
    var score = 100;
    if (d.windSpeed > 25) score -= Math.min(30, (d.windSpeed - 25) * 2);
    else if (d.windSpeed > 15) score -= 8;
    if (d.rain > 50) score -= 20;
    else if (d.rain > 30) score -= 10;
    else if (d.rain > 15) score -= 4;
    if (d.moonIllum != null && d.moonIllum > 85) score -= 12;
    else if (d.moonIllum != null && d.moonIllum > 65) score -= 5;
    if (d.temp < 0) score -= 15;
    else if (d.temp < 5) score -= 8;
    // Hot-night penalty (sleep quality): a warm night in a tent is never a
    // perfect pitch — >28°C already costs comfort, >36°C is oppressive.
    if (d.temp > 36) score -= 22;
    else if (d.temp > 32) score -= 14;
    else if (d.temp > 28) score -= 7;
    return Math.max(15, Math.min(100, Math.round(score)));
  }

  function _scoreAria(score) {
    return _t('widget.pitch.scoreAria', 'Pitch quality score {n} of 100', { n: score });
  }

  function _renderScoreRing(score, demoReason) {
    var color = _scoreColor(score);
    var aria = _scoreAria(score);
    if (typeof window !== 'undefined' && window.HeroRing && typeof window.HeroRing.html === 'function') {
      return '<div class="pw-score-ring">' + window.HeroRing.html({
        idPrefix: 'pw-score',
        value: 0,
        total: null,
        ariaLabel: aria,
        title: aria
      }) + '</div>';
    }
    var label = demoReason ? _t('widget.pitch.preview', 'Preview') : _scoreLabel(score);
    var circum = 2 * Math.PI * 24;
    var offset = circum * (1 - score / 100);
    return '<div class="pw-score-ring">' +
      '<svg viewBox="0 0 72 72" role="img" aria-label="' + _esc(aria) + '">' +
        '<circle class="pw-ring-bg" cx="36" cy="36" r="24"/>' +
        '<circle class="pw-ring-fg" cx="36" cy="36" r="24" stroke="' + color + '" ' +
          'stroke-dasharray="' + circum + '" stroke-dashoffset="' + offset + '" ' +
          'style="filter:drop-shadow(0 0 6px ' + color + '80);"/>' +
      '</svg>' +
      '<div class="pw-score-center">' +
        '<div class="pw-score-num" style="color:' + color + ';">' + score + '</div>' +
        '<div class="pw-score-label" style="color:' + color + ';">' + label + '</div>' +
      '</div>' +
    '</div>';
  }

  function _renderWindBadge(windSpeed, windDeg, windDirName) {
    var _WG = (typeof window !== 'undefined' && window.WeatherGrades) || {};
    var windColor = _WG.windColor ? _WG.windColor(windSpeed)
      : (windSpeed > 25 ? '#ef4444' : windSpeed > 15 ? '#f59e0b' : '#10b981');
    var windIntensity = windSpeed > 25
      ? _t('widget.pitch.windHigh', 'High')
      : windSpeed > 15 ? _t('widget.pitch.windModerate', 'Moderate') : _t('widget.pitch.windLight', 'Light');

    return '' +
      '<div class="pw-wind-row">' +
        '<span class="pw-wind-badge" style="background:' + windColor + '20;border:1px solid ' + windColor + '40;color:' + windColor + ';">' +
          _esc(windIntensity) +
        '</span>' +
        '<span class="pw-wind-val">' + (windSpeed != null ? Math.round(windSpeed) : '--') + '</span>' +
        '<span class="pw-wind-unit">km/h</span>' +
        '<span class="pw-wind-dir">' + _esc(windDirName) + ' ' + (windDeg != null ? Math.round(windDeg) + '°' : '') + '</span>' +
      '</div>';
  }

  function _renderCondChips(d) {
    var _WG = (typeof window !== 'undefined' && window.WeatherGrades) || {};
    var windColor = _WG.windColor ? _WG.windColor(d.windSpeed)
      : (d.windSpeed > 25 ? '#ef4444' : d.windSpeed > 15 ? '#f59e0b' : '#10b981');
    var tempColor = _WG.tempColor ? _WG.tempColor(d.temp)
      : ((window.GearKit && window.GearKit.tempColorForDisplay)
        ? window.GearKit.tempColorForDisplay(d.temp)
        : (d.temp < 0 ? '#7dd3fc' : d.temp < 10 ? '#60a5fa' : d.temp > 30 ? '#f87171' : '#2dd4bf'));
    var rainColor = _WG.rainColor ? _WG.rainColor(d.rain)
      : (d.rain > 50 ? '#ef4444' : d.rain > 30 ? '#f59e0b' : '#10b981');

    return '' +
      '<div class="pw-cond-row">' +
        '<span class="pw-cond-chip"><span style="color:' + windColor + ';" aria-hidden="true">' + _pwIcon('svgWind', '') + '</span> ' + Math.round(d.windSpeed) + ' km/h</span>' +
        '<span class="pw-cond-chip"><span style="color:' + tempColor + ';" aria-hidden="true">' + _pwIcon('svgThermometer', '') + '</span> ' + Math.round(d.temp) + '°C</span>' +
        '<span class="pw-cond-chip"><span style="color:' + rainColor + ';" aria-hidden="true">' + _pwIcon('svgCloudRain', '') + '</span> ' + Math.round(d.rain) + '%</span>' +
      '</div>';
  }

  function _pwTipTint(cat) {
    var map = {
      wind:  { fg: '#38bdf8', bg: 'rgba(56,189,248,0.12)', bd: 'rgba(56,189,248,0.28)' },
      rain:  { fg: '#60a5fa', bg: 'rgba(96,165,250,0.12)', bd: 'rgba(96,165,250,0.28)' },
      moon:  { fg: '#a78bfa', bg: 'rgba(167,139,250,0.12)', bd: 'rgba(167,139,250,0.28)' },
      clear: { fg: '#34d399', bg: 'rgba(52,211,153,0.12)',  bd: 'rgba(52,211,153,0.28)' },
      camp:  { fg: '#06b6d4', bg: 'rgba(6,182,212,0.12)',   bd: 'rgba(6,182,212,0.28)' },
      default:{ fg: '#06b6d4', bg: 'rgba(6,182,212,0.10)',  bd: 'rgba(6,182,212,0.20)' }
    };
    return map[cat] || map.default;
  }

  function _renderTopTip(d) {
    var tip = {};
    if (d.windSpeed > 25) {
      tip = { cat: 'wind', icon: _pwIcon('svgWind', '🌬️'), title: _t('widget.pitch.tip.secure.title', 'Secure camp'), desc: _t('widget.pitch.tip.secure.desc', 'High wind — use all guylines, stake at 45°, pitch low.') };
    } else if (d.windSpeed > 15) {
      tip = { cat: 'wind', icon: _pwIcon('svgCamp', '⛺'), title: _t('widget.pitch.tip.face.title', 'Face opening away'), desc: _t('widget.pitch.tip.face.desc', 'Orient tent opening {dir} (downwind).', { dir: _windDirName((d.windDeg + 180) % 360) }) };
    } else if (d.rain > 30) {
      tip = { cat: 'rain', icon: _pwIcon('svgCloudRain', '💧'), title: _t('widget.pitch.tip.rain.title', 'Rain protection'), desc: _t('widget.pitch.tip.rain.desc', 'Avoid low ground. Keep rainfly deployed and sealed.') };
    } else if (d.moonIllum != null && d.moonIllum > 80) {
      tip = { cat: 'moon', icon: _pwIcon('svgMoon', '🌕'), title: _t('widget.pitch.tip.moon.title', 'Bright moon'), desc: _t('widget.pitch.tip.moon.desc', 'Pack eye mask for sleep. Great for night visibility.') };
    } else {
      tip = { cat: 'clear', icon: _pwIcon('svgSparkle', '✨'), title: _t('widget.pitch.tip.clear.title', 'Clear skies'), desc: _t('widget.pitch.tip.clear.desc', 'Excellent stargazing — pitch with unobstructed sky view.') };
    }
    var tint = _pwTipTint(tip.cat);
    var iconHtml = '<span class="pw-tip-ico" aria-hidden="true" style="color:' + tint.fg + ';display:inline-flex;align-items:center;justify-content:center;width:22px;height:22px;border-radius:6px;background:' + tint.bg + ';flex-shrink:0;">' + tip.icon + '</span>';
    return '' +
      '<div class="pw-tip" style="background:' + tint.bg + ';border-color:' + tint.bd + ';border-left:3px solid ' + tint.fg + ';">' +
        iconHtml +
        '<div class="pw-tip-body">' +
          '<div class="pw-tip-title">' + _esc(tip.title) + '</div>' +
          '<div class="pw-tip-desc">' + _esc(tip.desc) + '</div>' +
        '</div>' +
      '</div>';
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

  function _t(key, fallback, vars) {
    var s = fallback || key;
    try {
      if (typeof window !== 'undefined' && typeof window.globalT === 'function') {
        var g = window.globalT(key);
        if (g) s = g;
      } else if (typeof window !== 'undefined' && window.i18nDict && window.i18nDict[key]) {
        s = window.i18nDict[key][detectLocale()] || window.i18nDict[key].en || fallback || key;
      }
    } catch (_) {}
    if (vars) {
      for (var vk in vars) {
        if (Object.prototype.hasOwnProperty.call(vars, vk)) {
          s = s.split('{' + vk + '}').join(String(vars[vk]));
        }
      }
    }
    return s;
  }

  // Per-day lunar phase (celestial-gated) — mirrors the full panel's
  // day-0 + offset so each scrubber day carries ITS night's moon, keeping
  // the day-chip score and the ring consistent. Returns null without a
  // usable start date or when the lunar seam isn't loaded.
  function _moonAt(draft, dayOffset) {
    if (!draft || !draft.startDate || typeof window === 'undefined' || typeof window.atComputeLunarPhase !== 'function') return null;
    try {
      var start = new Date(draft.startDate);
      if (isNaN(start.getTime())) return null;
      var d = new Date(start.getTime() + dayOffset * 86400000);
      var iso = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
      var moon = window.atComputeLunarPhase({ startDate: iso + 'T12:00' });
      return moon || null;
    } catch (_) { return null; }
  }

  // ── Demo / API-key strategy (mirrors InsightsWidget / ScoreWidget) ──
  // The pitch guide is only trustworthy with live weather. When the weather
  // provider key is missing, the card badge reads "Demo data" and doubles
  // as the API-key setup CTA; without any live data it reads "Limited
  // data". Pitch shares Weather's OpenWeather key (GlobalCore PLUGIN_KEYS).
  function _demoReason(wData) {
    // Delegate isDemo detection to WeatherDemoState (single source of truth).
    try {
      if (typeof window !== 'undefined' && window.WeatherDemoState &&
          typeof window.WeatherDemoState.isWeatherDemo === 'function' &&
          window.WeatherDemoState.isWeatherDemo()) {
        return 'api-key';
      }
      if (typeof window !== 'undefined' && window.PluginKeyAvailability &&
          typeof window.PluginKeyAvailability.computeStatus === 'function') {
        var st = window.PluginKeyAvailability.computeStatus('weather');
        if (st && st.available === false) return 'api-key';
      }
    } catch (_) {}
    if (!wData || !wData.current) return 'unavailable';
    return null;
  }

  function _openApiKeys() {
    // User request: "Add API key" lands the user directly on the relevant
    // API-key configuration right panel (Preferences → API Keys → provider
    // form). The shared DemoDataDialog module owns that deep-link; fall back
    // to the legacy modal path when the module isn't loaded.
    if (typeof window !== 'undefined' && window.DemoDataDialog &&
        typeof window.DemoDataDialog.openApiKeyConfig === 'function') {
      window.DemoDataDialog.openApiKeyConfig('openweather');
      return;
    }
    try {
      if (typeof window !== 'undefined' && typeof window.globalOpenPreferencesModal === 'function') {
        window.globalOpenPreferencesModal('apikeys');
        return;
      }
      if (typeof window !== 'undefined' && window.globalRightInspector &&
          typeof window.globalRightInspector.mountPanel === 'function') {
        window.globalRightInspector.mountPanel('preferences', { section: 'sec-apikeys' });
      }
    } catch (_) {}
  }

  // Shared demo dialog — the "Demo data" badge opens the SAME visual
  // explainer + API-key deep link as every other demo badge (universality
  // request). Uses the generic widget.demoData.* copy.
  function _openDemoDialog() {
    if (typeof window === 'undefined') return;
    if (typeof window.DemoDataDialog === 'object' && typeof window.DemoDataDialog.open === 'function') {
      window.DemoDataDialog.open({
        providerKey: 'openweather',
        icon: '🏕️',
        accent: '#f59e0b',
        accent2: '#d97706',
        accentSoft: 'rgba(245,158,11,0.16)',
        accentBorder: 'rgba(245,158,11,0.4)',
        titleKey: 'widget.demoData.dialog.title',
        titleFallback: 'Demo data',
        bodyKey: 'widget.demoData.dialog.body',
        bodyFallback: 'This is a preview, not live data, because an API key isn\u2019t connected yet. Add your free key to unlock real conditions at your destination.'
      });
      return;
    }
    _openApiKeys();
  }

  // ─── Card actions: ONE delegated owner per SLOT ─────────────────
  // Every render path rewrites the card markup, which destroys listeners
  // attached to the nodes inside it: a re-render left the Camp Checklist
  // button VISIBLE, focusable and completely inert ("this is not working";
  // measured in the served app — a real click after a markup rewrite
  // appended nothing). The SLOT element is the node the shell owns and never
  // rebuilds, so a listener on it cannot be orphaned: whatever markup
  // currently sits in the card answers the click. Same contract as the full
  // drawer's _bindFullGuideCta. `slotEl._pwProps` carries the latest props so
  // a re-mount cannot leave a stale closure behind, and the bind flag keeps
  // re-mounts from stacking handlers.
  function _openPitchDrawer() {
    if (typeof window === 'undefined') return;
    if (typeof window.openWidgetSubPanel === 'function') {
      window.openWidgetSubPanel('pitch', {
        title: _t('widget.title.pitchGuide', 'Pitch Guide'),
        icon: '🏕️',
        mount: window.mountPitchSubPanel,
        unmount: window.unmountPitchSubPanel
      });
    } else if (typeof window.globalShowPanel === 'function') {
      window.globalShowPanel('pitch');
    }
  }

  function _openPitchFullGuide() {
    if (typeof window === 'undefined') return;
    if (typeof window.globalShowPanel === 'function') {
      window.globalShowPanel('pitch-guide');
    } else {
      _openPitchDrawer();
    }
  }

  function _bindPitchCardActions(slotEl, props, opts) {
    if (!slotEl || typeof slotEl.addEventListener !== 'function') return;
    slotEl._pwProps = props || {};
    slotEl._pwCardClick = !(opts && opts.cardClick === false);
    // The card-level affordance advertises itself, and the flag above is the
    // only thing that decides it — so the cursor follows every mount, not
    // just the one that first bound the listener.
    try {
      var pwCardEl = slotEl.querySelector('.widget');
      if (pwCardEl) pwCardEl.style.cursor = slotEl._pwCardClick ? 'pointer' : '';
    } catch (_) { /* non-fatal */ }
    if (slotEl._pwClickBound) return;
    slotEl._pwClickBound = true;
    slotEl.addEventListener('click', function (ev) {
      var t = ev && ev.target;
      if (!t || typeof t.closest !== 'function') return;
      var stop = function () {
        if (ev && typeof ev.stopPropagation === 'function') ev.stopPropagation();
      };
      if (t.closest('#pwBtnCampChecklist')) { stop(); _openCampChecklist(t.closest('#pwBtnCampChecklist')); return; }
      if (t.closest('#pwBtnFullGuide')) { stop(); _openPitchFullGuide(); return; }
      var dayBtn = t.closest('[data-wt-day]');
      if (dayBtn) {
        stop();
        _pwActiveDay = (parseInt(dayBtn.getAttribute('data-wt-day'), 10) || 1) - 1;
        mountPitchWidget(slotEl, slotEl._pwProps);
        // The re-render replaced the buttons, so the day to keep in view is
        // the freshly rendered one (the clicked node is detached by now).
        var current = slotEl.querySelector('[data-wt-day="' + (_pwActiveDay + 1) + '"]');
        if (current && typeof current.scrollIntoView === 'function') {
          current.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        }
        return;
      }
      // The Demo badge is an action only when it carries role="button" (the
      // API-key CTA); the plain badge stays inert.
      if (t.closest('[data-bind="pw-demo-cta"][role="button"]')) { stop(); _openDemoDialog(); return; }
      // Card-level affordance: a click anywhere in THIS card opens the guide
      // drawer. The owner is the slot, which can outlive the widget it holds,
      // so the click has to prove it landed in the pitch card.
      if (!slotEl._pwCardClick) return;
      if (!t.closest('.pitch-widget')) return;
      if (t.closest('button, input, a, select, textarea, [data-bind="pw-demo-cta"]')) return;
      _openPitchDrawer();
    });
    // ONE document-level fallback owner for the two card actions. The slot
    // above is the primary owner and it STOPS propagation when it handles a
    // press, so this only ever fires for a card whose slot owner is gone: a
    // render path that copies the card markup into a NEW node without
    // re-mounting leaves the buttons on screen with no listener anywhere in
    // between — visually identical to a dead button (user report, third time:
    // "I click there and nothing happens", on an overnight trip with the
    // plugin on, where both gates are satisfied). Installed once per document,
    // so a dozen re-renders still have exactly one fallback.
    try {
      var pwDoc = (typeof window !== 'undefined') ? window.document : null;
      if (pwDoc && typeof pwDoc.addEventListener === 'function' && !pwDoc.__pwCardFallbackBound) {
        pwDoc.__pwCardFallbackBound = true;
        pwDoc.addEventListener('click', function (ev) {
          var t = ev && ev.target;
          if (!t || typeof t.closest !== 'function') return;
          var cc = t.closest('#pwBtnCampChecklist');
          if (cc) { _openCampChecklist(cc); return; }
          if (t.closest('#pwBtnFullGuide')) _openPitchFullGuide();
        });
      }
    } catch (_) { /* pre-DOM host — the slot owner still covers the mounted card */ }

    // The Demo badge is a <span role="button">, so it needs the keyboard
    // activation a real <button> gets for free.
    slotEl.addEventListener('keydown', function (ev) {
      if (!ev || (ev.key !== 'Enter' && ev.key !== ' ')) return;
      var t = ev.target;
      if (!t || typeof t.closest !== 'function') return;
      if (!t.closest('[data-bind="pw-demo-cta"][role="button"]')) return;
      if (ev.preventDefault) ev.preventDefault();
      if (typeof ev.stopPropagation === 'function') ev.stopPropagation();
      _openDemoDialog();
    });
  }

  function mountPitchWidget(slotEl, props) {
    props = props || {};
    if (!slotEl) return;

    // Pitch Guide is overnight-only: refuse to render on day trips.
    var pwDraft = (typeof window !== 'undefined' && window.atReadTripDraft) ? window.atReadTripDraft() : null;
    if (pwDraft && !_pwIsOvernightTrip(pwDraft)) {
      slotEl.innerHTML = '';
      return;
    }

    var data = props.pitchData || _fetchPitchData(_pwActiveDay);
    var hasLiveData = data.hasWeather === true;
    var isCampDay = _pwIsCampDay(data.draft || pwDraft, _pwActiveDay);
    var departureTime = _pwRecommendedDepartTime(data.draft || pwDraft, _pwActiveDay);
    var departureLabel = departureTime || _t('widget.pitch.departureStart.planned', 'Planned start');
    var score = hasLiveData ? _computePitchScore(data) : null;
    var scoreColor = hasLiveData ? _scoreColor(score) : '#fbbf24';
    var scoreLabel = hasLiveData ? _scoreLabel(score) : _t('widget.pitch.demo.label', 'Demo data');

    var demoReason = data.hasWeather === false ? _demoReason(data.weather) : null;
    var badgeTxt = scoreLabel;
    var badgeBg = scoreColor + '20';
    var badgeColor = scoreColor;
    var badgeBorder = scoreColor + '40';
    var badgeCtaAttrs = '';
    if (demoReason) {
      badgeTxt = _t('widget.pitch.demo.label', 'Demo data');
      badgeBg = 'rgba(245,158,11,0.15)';
      badgeColor = '#fbbf24';
      badgeBorder = 'rgba(245,158,11,0.45)';
      if (demoReason === 'api-key') {
        badgeCtaAttrs = ' role="button" tabindex="0" aria-label="' + _esc(_t('widget.pitch.demo.ctaAria', 'Demo data — add API key')) + '"';
      }
    }

    var metaHtml = '<span class="w-meta" data-bind="pw-demo-cta" style="background:' + badgeBg + ';border:1px solid ' + badgeBorder + ';color:' + badgeColor + ';font-weight:700;' + (demoReason === 'api-key' ? 'cursor:pointer;' : '') + '"' + badgeCtaAttrs + '>' + badgeTxt + '</span>';
    var headerMetaHtml = isCampDay ? metaHtml : '';
    var headerIcon = '<span aria-hidden="true" style="color:var(--accent,#06b6d4);display:inline-flex;">' + _pwIcon('svgCamp', '') + '</span>';
    var headerHtml = window.BaseWidget.header(headerIcon, 'Pitch Guide', null, {
      titleId: 'pitch-widget-title',
      metaHtml: headerMetaHtml,
      i18nKey: 'widget.title.pitchGuide'
    });

    if (!hasLiveData) {
      var isOverdue = data.outOfRange === true;
      var emptyTitle = isOverdue ? _t('widget.pitch.stale.title', 'Pitch unavailable — trip window has passed') : _t('widget.pitch.noData.title', 'Live pitch conditions unavailable');
      var emptyBody = isOverdue ? _t('widget.pitch.stale.body', 'Forecast data is from the original trip window.') : _t('widget.pitch.noData.body', 'Connect live weather data to evaluate wind, rain, and temperature at camp.');
      slotEl.innerHTML = '<style>' + PITCH_CSS + '</style>' +
        window.BaseWidget.container(
          headerHtml + '<div class="pw-empty" role="status" aria-live="polite">' +
            '<div class="pw-empty-text">' + _esc(emptyTitle) + '</div>' +
            '<div class="pw-empty-text">' + _esc(emptyBody) + '</div>' +
          '</div>',
          'pitch-widget',
          { labelledBy: 'pitch-widget-title' }
        );
      // The API-key badge CTA rides the slot's ONE delegated owner (see
      // _bindPitchCardActions) so a re-render cannot orphan it. The card
      // itself stays inert in the no-data state (nothing to open).
      _bindPitchCardActions(slotEl, props, { cardClick: false });
      if (typeof window.BaseWidget !== 'undefined' && typeof window.BaseWidget.wireCollapse === 'function') {
        window.BaseWidget.wireCollapse(slotEl, { storageKey: 'td_pitch_widget_collapsed' });
      }
      return;
    }

    var miniIco = isCampDay ? _pwIcon('svgCamp', '') : _pwIcon('svgBox', '');
    var miniPreviewHtml = '<div class="widget-mini-preview" style="gap:10px;">' +
      '<span style="font-size:20px;display:inline-flex;color:var(--accent,#06b6d4);" aria-hidden="true">' + miniIco + '</span>' +
      (isCampDay
        ? '<span data-bind="pw-mini-score" style="font-family:Sora,sans-serif;font-weight:850;font-size:18px;color:' + scoreColor + ';">' + score + '</span>' +
          '<span data-bind="pw-mini-badge" style="font-size:10px;font-weight:700;padding:2px 8px;border-radius:6px;background:' + badgeBg + ';color:' + badgeColor + ';">' + badgeTxt + '</span>'
        : '') +
      '<span style="margin-left:auto;font-size:12px;color:var(--text-secondary,#94a3b8);">' + _esc(isCampDay ? data.windDirName : departureLabel) + '</span>' +
    '</div>';

    var days = _fetchPitchDays(data.weather, data.draft);
    var checklistLabel = isCampDay
      ? _t('widget.pitch.campChecklist', 'Camp Checklist')
      : _t('widget.pitch.liftChecklist', 'Break Camp Checklist');
    var checklistIco = isCampDay ? _pwIcon('svgCamp', '') : _pwIcon('svgBox', '');
    var checklistMode = isCampDay ? 'setup' : 'lift';
    var actionsHtml = '<div class="pw-actions">' +
      '<button type="button" class="pw-btn" id="pwBtnCampChecklist" data-cc-mode="' + checklistMode + '" data-cc-day="' + _pwActiveDay + '">' +
        '<span aria-hidden="true" style="display:inline-flex;">' + checklistIco + '</span> ' + _esc(checklistLabel) +
      '</button>' +
      (isCampDay
        ? '<button type="button" class="pw-btn pw-btn-full" id="pwBtnFullGuide"><span aria-hidden="true" style="display:inline-flex;">' + _pwIcon('svgCamp', '') + '</span> ' + _esc(_t('widget.pitch.fullGuide', 'Full Guide')) + '</button>'
        : '') +
    '</div>';

    var bodyHtml = '' +
      _renderDayScrubber(days, _pwActiveDay, data.draft) +
      _renderCampNote(_pwActiveDay, data.draft) +
      (isCampDay
        ? '<div class="pw-hero">' +
            _renderScoreRing(score, demoReason) +
            '<div class="pw-info">' +
              _renderWindBadge(data.windSpeed, data.windDeg, data.windDirName) +
              _renderCondChips(data) +
            '</div>' +
          '</div>'
        : '') +
      _renderMiniCampsite(data, isCampDay ? {} : { lift: true, departureLabel: departureLabel }) +
      actionsHtml;

    slotEl.innerHTML = '<style>' + PITCH_CSS + '</style>' +
      window.BaseWidget.container(
        headerHtml + miniPreviewHtml + bodyHtml,
        'pitch-widget',
        { labelledBy: 'pitch-widget-title' }
      );

    if (typeof window.BaseWidget !== 'undefined' && typeof window.BaseWidget.wireCollapse === 'function') {
      window.BaseWidget.wireCollapse(slotEl, { storageKey: 'td_pitch_widget_collapsed' });
    }

    var ringEl = slotEl.querySelector('#pw-score');
    if (ringEl && typeof window !== 'undefined' && window.HeroRing && typeof window.HeroRing.sync === 'function') {
      window.HeroRing.sync(ringEl, score, {
        total: null,
        color: scoreColor,
        ariaLabel: _scoreAria(score),
        title: _scoreAria(score)
      });
    }

    // Card actions (drawer, day scrubber, Full Guide, Camp Checklist and the
    // API-key badge) are owned by the SLOT — see _bindPitchCardActions.
    _bindPitchCardActions(slotEl, props);
  }

  function unmountPitchWidget(slotEl) {
    if (slotEl) slotEl.innerHTML = '';
  }

  if (typeof window !== 'undefined') {
    window._computePitchScore = _computePitchScore;
    window.mountPitchWidget = mountPitchWidget;
    window.unmountPitchWidget = unmountPitchWidget;
    if (window.WidgetRegistry && typeof window.WidgetRegistry.register === 'function') {
      window.WidgetRegistry.register('Pitch', {
        mount: mountPitchWidget,
        unmount: unmountPitchWidget
      });
    }
  }
// PR-R4.5 Slice 1: real ESM module. `window.*` assignments below are a
// compatibility bridge for legacy consumers; the canonical API is the export list.
export { mountPitchWidget, unmountPitchWidget };
