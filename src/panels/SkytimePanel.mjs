/**
 * SkytimePanel — inspector-slot adapter for Skyline (Solar + Lunar).
 * ==============================================================
 * Unified sky trajectory panel:
 *   - Multi-day navigation (prev / today / next)
 *   - Combined 24h elevation chart with sun + moon curves
 *   - Interactive hover cursor with time + elevation tooltip
 *   - Moon phase, moonrise/moonset, lunar transit
 *   - Day-phase bar with night/twilight/golden/day segments
 *   - Clickable event cards (solar + lunar) with detail subpanel
 *   - Calendar export (ICS) for sky events
 *   - Animated sun arc + moon position dot
 *
 * NO `import` statements — GAS include-pipeline gotcha.
 * Tests: src/panels/panel-content.tests.js
 */

(function () {
  'use strict';

  var S = (typeof window !== 'undefined' && window._sharedPanel) || { t: function (_, f) { return f || ''; } };

  function _esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  // Single source of truth: SkyDataService (imported at the top of the shell
  // module block from /js/services/SkyDataService.mjs — shared module scope).
  // Every sky helper — incl. the no-home lat-40 fallback math — lives there
  // so the inspector panel and the dashboard Skyline widget can never drift
  // apart again. Resolved at call time (not module load) so a late-loaded
  // service in a partial shell is still picked up.
  function _skySvc() {
    return (typeof SkyDataService !== 'undefined' && SkyDataService) || null;
  }

  // ── Pure render/math helpers (extracted — docs/skyline-panel-ux-audit.md
  // C1, first slice) ──
  // SkyDataService delegates + the chart / phase-bar / week-strip renderers
  // now live in src/panels/SkytimePanelRender.mjs (GAS-included before this
  // file; preloaded by the test harness). They are aliased onto local names
  // here so every call site — and the panel-content tests that pin those
  // call strings — stays byte-identical. When the render module is absent
  // (partial shell) the panel's other guards fall back gracefully.
  var _render = (typeof window !== 'undefined' && window.__SkytimeRender) || {};
  function _rfn(name) { return (typeof _render[name] === 'function') ? _render[name] : null; }
  var _phaseToEmoji = _rfn('_phaseToEmoji');
  var _parseTimeToHours = _rfn('_parseTimeToHours');
  var _formatTimeFromHours = _rfn('_formatTimeFromHours');
  var _nowPctOfDay = _rfn('_nowPctOfDay');
  var _elevationAt = _rfn('_elevationAt');
  var _buildDayLabel = _rfn('_buildDayLabel');
  var _buildSunArc = _rfn('_buildSunArc');
  var _buildMoonArc = _rfn('_buildMoonArc');
  var _buildElevationChart = _rfn('_buildElevationChart');
  var _buildPhaseBar = _rfn('_buildPhaseBar');

  function _phaseLabel(name) {
    var k = String(name || '').toLowerCase();
    var map = {
      'new moon': S.t('panel.sky.phase.newMoon', 'New Moon'),
      'waxing crescent': S.t('panel.sky.phase.waxingCrescent', 'Waxing Crescent'),
      'first quarter': S.t('panel.sky.phase.firstQuarter', 'First Quarter'),
      'waxing gibbous': S.t('panel.sky.phase.waxingGibbous', 'Waxing Gibbous'),
      'full moon': S.t('panel.sky.phase.fullMoon', 'Full Moon'),
      'waning gibbous': S.t('panel.sky.phase.waningGibbous', 'Waning Gibbous'),
      'last quarter': S.t('panel.sky.phase.lastQuarter', 'Last Quarter'),
      'waning crescent': S.t('panel.sky.phase.waningCrescent', 'Waning Crescent')
    };
    return map[k] || name || '—';
  }


  function _skyUiSvg(name, fallback) {
    var paths = {
      chevronLeft: '<path d="m15 18-6-6 6-6"></path>',
      chevronRight: '<path d="m9 18 6-6-6-6"></path>',
      sun: '<circle cx="12" cy="12" r="4"></circle><path d="M12 2v2"></path><path d="M12 20v2"></path><path d="m4.93 4.93 1.41 1.41"></path><path d="m17.66 17.66 1.41 1.41"></path><path d="M2 12h2"></path><path d="M20 12h2"></path><path d="m6.34 17.66-1.41 1.41"></path><path d="m19.07 4.93-1.41 1.41"></path>',
      moon: '<path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"></path>',
      info: '<circle cx="12" cy="12" r="9"></circle><path d="M12 8v4"></path><path d="M12 16h.01"></path>',
      star: '<path d="M12 3.5l2.6 5.3 5.9.9-4.2 4.1 1 5.8-5.3-2.8-5.3 2.8 1-5.8-4.2-4.1 5.9-.9z"></path>',
      compass: '<circle cx="12" cy="12" r="9"></circle><path d="m14.5 9.5-2 5-5 2 2-5 5-2z"></path>',
      calendar: '<rect x="3" y="5" width="18" height="16" rx="2"></rect><path d="M16 3v4"></path><path d="M8 3v4"></path><path d="M3 10h18"></path>',
      mountain: '<path d="M3 18l6-8 4 5 2-2 6 5"></path><path d="M3 18h18"></path>',
      sunrise: '<path d="M12 3v3"></path><path d="M5.6 6.6l2.1 2.1"></path><path d="M3 13h3"></path><path d="M18 13h3"></path><path d="M16.3 8.7l2.1-2.1"></path><path d="M3 18h18"></path><path d="M7 13a5 5 0 0 1 10 0"></path>',
      sunset: '<path d="M12 3v3"></path><path d="M5.6 6.6l2.1 2.1"></path><path d="M3 13h3"></path><path d="M18 13h3"></path><path d="M16.3 8.7l2.1-2.1"></path><path d="M3 18h18"></path><path d="M7 13a5 5 0 0 1 10 0"></path><path d="M16 21l-4-3-4 3"></path>',
      expand: '<path d="M8 3H5a2 2 0 0 0-2 2v3"></path><path d="M16 3h3a2 2 0 0 1 2 2v3"></path><path d="M8 21H5a2 2 0 0 1-2-2v-3"></path><path d="M16 21h3a2 2 0 0 0 2-2v-3"></path>',
      chevronDown: '<path d="m6 9 6 6 6-6"></path>',
      grid: '<rect x="3" y="3" width="7" height="7" rx="1.5"></rect><rect x="14" y="3" width="7" height="7" rx="1.5"></rect><rect x="3" y="14" width="7" height="7" rx="1.5"></rect><rect x="14" y="14" width="7" height="7" rx="1.5"></rect>',
      cards: '<rect x="3" y="4" width="18" height="6" rx="2"></rect><rect x="3" y="14" width="18" height="6" rx="2"></rect>',
      table: '<rect x="3" y="4" width="18" height="16" rx="2"></rect><path d="M3 9h18"></path><path d="M3 14h18"></path><path d="M9 4v16"></path>',
      dawn: '<path d="M3 18h18"></path><path d="M7 18a5 5 0 0 1 10 0"></path><path d="M12 3v2"></path><path d="M5 9l1.5 1.5"></path><path d="M19 9l-1.5 1.5"></path>',
      dusk: '<path d="M3 18h18"></path><path d="M7 18a5 5 0 0 1 10 0"></path><path d="M12 11v2"></path><path d="M16 21l-4-3-4 3"></path>',
      noon: '<circle cx="12" cy="10" r="4"></circle><path d="M12 2v2"></path><path d="M12 18v2"></path><path d="M4 10H2"></path><path d="M22 10h-2"></path>',
      golden: '<path d="M12 3v2"></path><path d="M12 19v2"></path><path d="M4.9 4.9l1.4 1.4"></path><path d="M17.7 17.7l1.4 1.4"></path><path d="M3 12h2"></path><path d="M19 12h2"></path><circle cx="12" cy="12" r="4"></circle>'
    };
    var p = paths[name];
    if (!p) return fallback || '';
    return '<svg class="sky-ui-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">' + p + '</svg>';
  }


  function _stripLeadEmoji(s) {
    return String(s == null ? '' : s).replace(/^[\s\u2600-\u27BF\ud83c-\ud83f\ufe0f\u200d\u2b50\u23f0-\u23ff\u2190-\u21ff]+/, '').trim();
  }

  function _skyEventIcon(type) {
    var name = 'sun';
    if (type === 'sunrise' || type === 'dawn') name = 'sunrise';
    else if (type === 'sunset' || type === 'dusk') name = 'sunset';
    else if (type === 'golden') name = 'golden';
    else if (type === 'noon') name = 'noon';
    else if (type === 'moonrise' || type === 'moonset') name = 'moon';
    return _skyUiSvg(name, '');
  }

  function _readHomeLocation() {
    var svc = _skySvc();
    return (svc && typeof svc.readHomeLocation === 'function')
      ? svc.readHomeLocation() : { name: '', lat: null, lon: null };
  }

  function _readSkyData() {
    // Delegate to the canonical service (single source of truth). The
    // S.t i18n resolver is passed through so translated stargazing
    // labels keep working exactly as before.
    var svc = _skySvc();
    if (svc && typeof svc.readSkyData === 'function') {
      return svc.readSkyData(typeof S !== 'undefined' ? S.t : null);
    }
    // Defensive boot-contract guard (partial shell / sandbox without the
    // service): never crash — the renderers null-check these fields.
    return {
      sunrise: '—', sunset: '—', goldenHour: '—', moonPhase: '—',
      moonIllum: 0, daylightHrs: '—', dawn: '—', dusk: '—', solarNoon: '—',
      moonrise: '—', moonset: '—', moonEmoji: '🌙',
      stargazingQuality: 0, stargazingLabel: '—',
      stargazingColor: 'var(--text-tertiary, #64748b)',
      hasHome: false, homeName: '', lat: null, lon: null
    };
  }

  /** Format minutes-of-day as a 12h wall clock. */
  function _fmtMins(mins) {
    var m = ((Math.round(mins) % 1440) + 1440) % 1440;
    var hh = Math.floor(m / 60), mm = m % 60;
    var ap = hh >= 12 ? 'PM' : 'AM';
    hh = hh % 12 || 12;
    return hh + ':' + (mm < 10 ? '0' : '') + mm + ' ' + ap;
  }

  function _moonForDate(date) {
    try {
      if (typeof window !== 'undefined' && window.LunarUtils) {
        var LU = window.LunarUtils;
        var frac = LU.lunarFrac(date.getTime());
        var rs = (typeof LU.lunarRiseSet === 'function') ? LU.lunarRiseSet(frac) : null;
        return {
          moonPhase: LU.lunarPhaseName(frac),
          moonIllum: LU.lunarIllum(frac),
          moonEmoji: (typeof LU.lunarGlyph === 'function') ? LU.lunarGlyph(frac) : null,
          moonrise: rs && rs.moonrise ? rs.moonrise : null,
          moonset: rs && rs.moonset ? rs.moonset : null
        };
      }
    } catch (_) {}
    try {
      var synodic = 29.530588853;
      var knownNew = Date.UTC(2000, 0, 6, 18, 14, 0);
      var days = (date.getTime() - knownNew) / 86400000;
      var age = ((days % synodic) + synodic) % synodic;
      var frac2 = age / synodic;
      var illum = Math.round((1 - Math.cos(2 * Math.PI * frac2)) / 2 * 100);
      var phaseName = 'New Moon';
      var emoji = '🌑';
      if (age < 1.84566) { phaseName = 'New Moon'; emoji = '🌑'; }
      else if (age < 5.53699) { phaseName = 'Waxing Crescent'; emoji = '🌒'; }
      else if (age < 9.22831) { phaseName = 'First Quarter'; emoji = '🌓'; }
      else if (age < 12.91963) { phaseName = 'Waxing Gibbous'; emoji = '🌔'; }
      else if (age < 16.61096) { phaseName = 'Full Moon'; emoji = '🌕'; }
      else if (age < 20.30228) { phaseName = 'Waning Gibbous'; emoji = '🌖'; }
      else if (age < 23.99361) { phaseName = 'Last Quarter'; emoji = '🌗'; }
      else if (age < 27.68493) { phaseName = 'Waning Crescent'; emoji = '🌘'; }
      else { phaseName = 'New Moon'; emoji = '🌑'; }
      return { moonPhase: phaseName, moonIllum: illum, moonEmoji: emoji, moonrise: null, moonset: null };
    } catch (_) {}
    return null;
  }

  function _computeDayData(dayOffset) {
    var base = _readSkyData();
    // Offset days used to inherit TODAY's sunrise/sunset, so "Tomorrow" showed
    // today's clock times with tomorrow's moon. Recompute the solar day for
    // the selected date through the canonical place-aware service.
    if (dayOffset !== 0) {
      try {
        var svcDay = _skySvc();
        var targetDate = new Date();
        targetDate.setDate(targetDate.getDate() + dayOffset);
        var lat = (typeof base.lat === 'number') ? base.lat : 40;
        var lon = (typeof base.lon === 'number') ? base.lon : null;
        var st = (svcDay && typeof svcDay.computeSunTimesForDate === 'function')
          ? svcDay.computeSunTimesForDate(lat, targetDate, lon) : null;
        if (st && st.sunrise != null && st.sunset != null) {
          var riseM = st.sunrise, setM = st.sunset;
          var dayM = setM - riseM;
          if (dayM < 0) dayM += 1440;
          base.sunrise = _fmtMins(riseM);
          base.sunset = _fmtMins(setM);
          base.solarNoon = _fmtMins((riseM + setM) / 2);
          base.goldenHour = _fmtMins(setM - 60);
          base.dawn = _fmtMins(riseM - 45);
          base.dusk = _fmtMins(setM + 45);
          base.daylightHrs = Math.floor(dayM / 60) + 'h ' + (dayM % 60 < 10 ? '0' : '') + (dayM % 60) + 'm';
        } else if (st && (st.polarDay || st.polarNight)) {
          base.sunrise = '—'; base.sunset = '—'; base.daylightHrs = st.polarDay ? '24h 00m' : '0h 00m';
        }
      } catch (_) { /* keep today's payload when the service is unavailable */ }
    }
    // Ensure realistic moon phase/illumination/rise-set for the selected day.
    var targetMoonDate = new Date();
    targetMoonDate.setDate(targetMoonDate.getDate() + (dayOffset || 0));
    var moon = _moonForDate(targetMoonDate);
    if (moon) {
      if (moon.moonPhase) base.moonPhase = moon.moonPhase;
      if (typeof moon.moonIllum === 'number') base.moonIllum = moon.moonIllum;
      if (moon.moonEmoji) base.moonEmoji = moon.moonEmoji;
      if (moon.moonrise) base.moonrise = moon.moonrise;
      if (moon.moonset) base.moonset = moon.moonset;
    }
    // Recompute stargazing quality with the offset moon data. The "target
    // hour" must come from the offset day itself (advance now by dayOffset
    // days and reuse its wall-clock time), NOT today's current hour —
    // otherwise "Tomorrow" scores night/day against the wrong clock (M4).
    var targetNow = new Date();
    targetNow.setDate(targetNow.getDate() + (dayOffset || 0));
    var nowH = targetNow.getHours() + targetNow.getMinutes() / 60;
    var sunriseH = _parseTimeToHours(base.sunrise);
    var sunsetH = _parseTimeToHours(base.sunset);
    var isNight = true;
    if (!isNaN(sunriseH) && !isNaN(sunsetH)) {
      isNight = (nowH < sunriseH || nowH > sunsetH);
    }
    var moonScore = 100 - (base.moonIllum || 0);
    var timeBonus = isNight ? 30 : 0;
    var rawScore = Math.round(moonScore * 0.7 + timeBonus);
    base.stargazingQuality = Math.max(0, Math.min(100, rawScore));
    if (base.stargazingQuality >= 85) base.stargazingLabel = S.t('panel.sky.stargazingExcellent', 'Excellent');
    else if (base.stargazingQuality >= 65) base.stargazingLabel = S.t('panel.sky.stargazingGood', 'Good');
    else if (base.stargazingQuality >= 40) base.stargazingLabel = S.t('panel.sky.stargazingFair', 'Fair');
    else base.stargazingLabel = S.t('panel.sky.stargazingPoor', 'Poor');
    base.stargazingColor = base.stargazingLabel === 'Excellent' ? 'var(--success, #10b981)'
      : base.stargazingLabel === 'Good' ? 'var(--accent, #06b6d4)'
      : base.stargazingLabel === 'Fair' ? 'var(--warning, #f59e0b)' : 'var(--critical, #ef4444)';
    return base;
  }

  // PR-TF.6 — live civil-twilight countdown chip for the condensed (today)
  // view. Rendered only when today's sunrise/sunset resolve and the canonical
  // TripTimeAdvisor is present; otherwise returns '' so the panel degrades
  // gracefully in partial shells.
  function _buildTwilightCountdown(sky) {
    try {
      if (typeof window === 'undefined' || !window.TripTimeAdvisor ||
          typeof window.TripTimeAdvisor.civilTwilightCountdown !== 'function') {
        return '';
      }
      var sunriseH = _parseTimeToHours(sky.sunrise);
      var sunsetH = _parseTimeToHours(sky.sunset);
      if (isNaN(sunriseH) || isNaN(sunsetH)) return '';
      var sun = {
        sunrise: Math.round(sunriseH * 60),
        sunset: Math.round(sunsetH * 60)
      };
      var tw = window.TripTimeAdvisor.civilTwilightCountdown(new Date(), sun);
      if (!tw || !tw.label) return '';
      var ico = tw.phase === 'day' ? _skyUiSvg('sun','☀️') : tw.phase === 'dusk' ? _skyUiSvg('sunset','🌆') : tw.phase === 'dawn' ? _skyUiSvg('sunrise','🌄') : _skyUiSvg('moon','🌙');
      // The label is app-generated (no user input) but goes through _esc
      // anyway as an output-boundary habit.
      return '<div class="sky-tw-countdown ' + (tw.cssClass ? _esc(tw.cssClass) : '') + '" role="status" aria-live="polite"><span class="sky-tw-ico" aria-hidden="true">' + ico + '</span><span>' + _esc(tw.label) + '</span></div>';
    } catch (_) {
      return '';
    }
  }

  function _buildDayNav(activeOffset) {
    // Compact inline day control for the hero title row.
    var d = new Date();
    d.setDate(d.getDate() + activeOffset);
    var locale = (typeof window !== 'undefined' && window.localStorage && window.localStorage.getItem('td_locale') === 'es') ? 'es' : 'en';
    var days = locale === 'es' ? ['Dom','Lun','Mar','Mié','Jue','Vie','Sáb'] : ['Sun','Mon','Tue','Wed','Thu','Fri','Sat'];
    var months = locale === 'es' ? ['Ene','Feb','Mar','Abr','May','Jun','Jul','Ago','Sep','Oct','Nov','Dic'] : ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
    var dayLabel = activeOffset === 0 ? S.t('panel.sky.today', 'Today') : activeOffset === 1 ? S.t('panel.sky.tomorrow', 'Tomorrow') : days[d.getDay()];
    var dateLabel = months[d.getMonth()] + ' ' + d.getDate();
    var leftDisabled = activeOffset <= -3;
    return '<span class="lunar-nav-inline sky-nav-inline">'
      + '<button class="lunar-nav-btn sky-nav-bar-btn' + (leftDisabled ? ' sky-nav-bar-btn--disabled' : '') + '" id="sky-nav-prev" type="button" aria-label="' + S.t('panel.sky.prev', 'Previous day') + '"' + (leftDisabled ? ' disabled' : '') + '>' + _skyUiSvg('chevronLeft','‹') + '</button>'
      + '<span class="lunar-hero-day-label sky-nav-bar-label">' + dayLabel + ' · ' + dateLabel + '</span>'
      + '<button class="lunar-nav-btn sky-nav-bar-btn sky-nav-bar-btn--right" id="sky-nav-next" type="button" aria-label="' + S.t('panel.sky.next', 'Next day') + '">' + _skyUiSvg('chevronRight','›') + '</button>'
      + '</span>';
  }

  function _buildSkyStyle() {
    return '';
  }

  /** Day summary — rendered once above the view containers so every view
   *  (Full / Cards / Table) carries the same Daylight · Golden · Moon facts. */
  function _buildCardsSummary(sky) {
    return '<div class="sky-cards-summary" aria-label="' + _esc(S.t('panel.sky.daySummary', 'Day summary')) + '">'
      + '<span class="sky-cs-item"><span class="sky-cs-ico" aria-hidden="true">' + _skyUiSvg('sun','☀️') + '</span> ' + _esc(S.t('panel.sky.daylight', 'Daylight')) + ' <b>' + _esc(sky.daylightHrs) + '</b></span>'
      + '<span class="sky-cs-sep" aria-hidden="true">·</span>'
      + '<span class="sky-cs-item"><span class="sky-cs-ico" aria-hidden="true">' + _skyUiSvg('golden','✨') + '</span> ' + _esc(S.t('panel.sky.goldenHour', 'Golden Hour')) + ' <b>' + _esc(sky.goldenHour) + '</b></span>'
      + '<span class="sky-cs-sep" aria-hidden="true">·</span>'
      + '<span class="sky-cs-item"><span class="sky-cs-ico" aria-hidden="true">' + _skyUiSvg('moon','🌙') + '</span> ' + _esc(S.t('panel.sky.moonrise', 'Moonrise')) + ' <b>' + _esc(sky.moonrise) + '</b></span>'
      + '<span class="sky-cs-sep" aria-hidden="true">·</span>'
      + '<span class="sky-cs-item"><span class="sky-cs-ico" aria-hidden="true">' + _skyUiSvg('moon','🌙') + '</span> ' + _esc(S.t('panel.sky.moonset', 'Moonset')) + ' <b>' + _esc(sky.moonset) + '</b></span>'
      + '</div>';
  }

    function _buildHourlyCards(dayOffset) {
    var sky = _computeDayData(dayOffset || 0);
    var riseH = _parseTimeToHours(sky.sunrise) || 6;
    var setH = _parseTimeToHours(sky.sunset) || 18;
    var moonEmoji = sky.moonPhase ? _phaseToEmoji(sky.moonPhase) : '🌙';
    // A star field earns its place when the moon is dim; the old literal
    // "✦ ✧ ✦" line read as decoration rather than as a night sky.
    var starsAlpha = Math.max(0, Math.min(0.95, ((100 - (sky.moonIllum || 0)) / 100) * 0.95));
    // Determine the current hour for the "NOW" indicator
    var nowHour = new Date().getHours();
    var isToday = (dayOffset || 0) === 0;
    // If showing a different day, no hour is "now"
    var nowHourMark = isToday ? nowHour : -1;

    var html = '<div class="sky-hourly-scroll" id="sky-hourly-scroll" style="--sky-stars-alpha:' + starsAlpha.toFixed(2) + ';">';
    for (var h = 0; h < 24; h++) {
      var isDay = h >= riseH && h <= setH;
      var isTwilight = (h >= riseH - 0.75 && h < riseH) || (h > setH && h <= setH + 0.75);
      var isNight = !isDay && !isTwilight;
      var bgClass = isNight ? 'sky-hr-night' : (isTwilight ? 'sky-hr-twilight' : 'sky-hr-day');

      // Sun elevation at this hour
      var sunElev = _elevationAt(h, riseH, setH, 64);
      var sunPct = Math.max(0, Math.min(100, ((sunElev + 6) / 90) * 100));
      // Moon elevation at this hour
      var moonriseH = _parseTimeToHours(sky.moonrise) || 20;
      var moonsetH = _parseTimeToHours(sky.moonset) || 8;
      if (moonsetH < moonriseH) moonsetH += 24;
      var moonElev = _elevationAt(h, moonriseH, moonsetH, 50);
      var moonPct = Math.max(0, Math.min(100, ((moonElev + 6) / 90) * 100));

      var _tf = (typeof window !== 'undefined' && window.TimeFormat && typeof window.TimeFormat.formatHM === 'function') ? window.TimeFormat
        : ((typeof window !== 'undefined' && window.TripTimeAdvisor && window.TripTimeAdvisor.TimeFormat && typeof window.TripTimeAdvisor.TimeFormat.formatHM === 'function') ? window.TripTimeAdvisor.TimeFormat : null);
      var _hm = (h % 2 === 0 ? 0 : 30);
      var timeStr = _tf ? _tf.formatHM(h, _hm) : ((h % 12 || 12) + (_hm === 0 ? ':00' : ':30') + ' ' + (h < 12 ? 'AM' : 'PM'));

      var period = isNight ? 'night' : (isTwilight ? 'twilight' : 'day');
      var isGoldenHr = (h >= riseH && h < riseH + 0.75) || (h > setH - 0.75 && h <= setH);
      var nowCls = h === nowHourMark ? ' sky-hr-now' : '';
      html += '<div class="sky-hr-card ' + bgClass + (isGoldenHr ? ' sky-hr-golden' : '') + nowCls + '" data-hr-hour="' + h + '" data-hr-sun-elev="' + sunElev + '" data-hr-moon-elev="' + moonElev + '" data-hr-period="' + period + '" data-hr-golden="' + (isGoldenHr ? '1' : '0') + '" role="button" tabindex="0" title="' + timeStr + ' · ' + S.t('panel.sky.tipSun', 'Sun') + ' ' + sunElev + '° · ' + S.t('panel.sky.tipMoon', 'Moon') + ' ' + moonElev + '°' + (isGoldenHr ? ' · ' + S.t('panel.sky.goldenHour', 'Golden hour') : '') + '">';
      // Time label (show on every card)
      html += '<div class="sky-hr-time">' + timeStr + '</div>';
      // Sun indicator
      html += '<div class="sky-hr-body">';
      if (isDay || isTwilight) {
        var sunY = 100 - sunPct;
        html += '<div class="sky-hr-sun" style="bottom:' + sunY + '%;opacity:' + (isTwilight ? 0.4 : (sunElev > 0 ? 1 : 0.3)) + ';">' + _skyUiSvg('sun','☀️') + '</div>';
      }
      // Moon indicator
      var moonY = 100 - moonPct;
      html += '<div class="sky-hr-moon" style="bottom:' + moonY + '%;opacity:' + (moonElev > -6 ? 0.9 : 0.15) + ';">' + moonEmoji + '</div>';
      // Elevation bar
      html += '<div class="sky-hr-elev-bar" style="height:' + Math.max(2, sunPct) + '%;background:' + (isDay ? 'rgba(251,191,36,0.5)' : 'rgba(148,163,184,0.3)') + ';"></div>';
      html += '</div>';
      // Sun/moon elevation numbers
      html += '<div class="sky-hr-elev-label">' + (h === Math.round(riseH) ? _skyUiSvg('sunrise','🌅') : h === Math.round(setH) ? _skyUiSvg('sunset','🌇') : '' ) + '</div>';
      html += '</div>';
    }
    html += '</div>';
    return html;
  }

  function _buildTableView(dayOffset) {
    var sky = _computeDayData(dayOffset || 0);
    var riseH = _parseTimeToHours(sky.sunrise) || 6;
    var setH = _parseTimeToHours(sky.sunset) || 18;
    var moonEmoji = sky.moonPhase ? _phaseToEmoji(sky.moonPhase) : '🌙';
    var nowHourMark = (dayOffset || 0) === 0 ? new Date().getHours() : -1;

    var html = '<div class="sky-table-wrap"><table class="sky-table">'
      + '<thead><tr>'
      + '<th class="sky-tbl-th-time">' + S.t('panel.sky.tableTime', 'Time') + '</th>'
      + '<th class="sky-tbl-th-period">' + S.t('panel.sky.tablePeriod', 'Period') + '</th>'
      + '<th class="sky-tbl-th-elev"><span aria-hidden="true">' + _skyUiSvg('sun','☀️') + '</span><span class="sr-only">' + _esc(S.t('panel.sky.sun','Sun')) + '</span></th>'
      + '<th class="sky-tbl-th-elev"><span aria-hidden="true">' + _skyUiSvg('moon','🌙') + '</span><span class="sr-only">' + _esc(S.t('panel.sky.moon','Moon')) + '</span></th>'
      + '<th class="sky-tbl-th-elev-bar">' + S.t('panel.sky.tableSunArc', 'Sun Arc') + '</th>'
      + '<th class="sky-tbl-th-ev">' + S.t('panel.sky.tableEvent', 'Event') + '</th>'
      + '</tr></thead><tbody>';

    for (var h = 0; h < 24; h++) {
      var isDay = h >= riseH && h <= setH;
      var isTwilight = (h >= riseH - 0.75 && h < riseH) || (h > setH && h <= setH + 0.75);
      var isNight = !isDay && !isTwilight;

      var sunElev = _elevationAt(h, riseH, setH, 64);
      var moonriseH = _parseTimeToHours(sky.moonrise) || 20;
      var moonsetH = _parseTimeToHours(sky.moonset) || 8;
      if (moonsetH < moonriseH) moonsetH += 24;
      var moonElev = _elevationAt(h, moonriseH, moonsetH, 50);

      var _tf2 = (typeof window !== 'undefined' && window.TimeFormat && typeof window.TimeFormat.formatHM === 'function') ? window.TimeFormat
        : ((typeof window !== 'undefined' && window.TripTimeAdvisor && window.TripTimeAdvisor.TimeFormat && typeof window.TripTimeAdvisor.TimeFormat.formatHM === 'function') ? window.TripTimeAdvisor.TimeFormat : null);
      var timeStr = _tf2 ? _tf2.formatHM(h, 0) : ((h % 12 || 12) + ':00 ' + (h < 12 ? 'AM' : 'PM'));
      var period = isNight ? 'night' : (isTwilight ? 'twilight' : 'day');
      var periodLabel = _stripLeadEmoji(isNight ? S.t('panel.sky.periodNight', 'Night') : (isTwilight ? S.t('panel.sky.periodTwilight', 'Twilight') : S.t('panel.sky.periodDay', 'Day')));
      var periodColor = isNight ? 'var(--sky-twilight, #6366f1)' : (isTwilight ? 'var(--accent-purple, #a78bfa)' : 'var(--warning, #f59e0b)');

      // Event marker at matching hours
      var eventIcon = '';
      if (h === Math.round(riseH)) eventIcon = _skyUiSvg('sunrise','🌅');
      else if (h === Math.round(setH)) eventIcon = _skyUiSvg('sunset','🌇');
      else if (h === 12) eventIcon = _skyUiSvg('sun','☀️');
      else if (h === Math.round(moonriseH)) eventIcon = _skyUiSvg('moon','🌙');
      else if (h === Math.round(moonsetH)) eventIcon = _skyUiSvg('moon','🌙');

      // Elevation bar percentage (0-100 for visual fill)
      var sunPct = Math.max(0, Math.min(100, ((sunElev + 6) / 90) * 100));

      var rowCls = 'sky-tbl-row';
      if (isNight) rowCls += ' sky-tbl-row-night';
      else if (isTwilight) rowCls += ' sky-tbl-row-twilight';
      if (h === nowHourMark) rowCls += ' sky-tbl-row-now';

      html += '<tr class="' + rowCls + '" data-hr-hour="' + h + '" data-hr-sun-elev="' + sunElev + '" data-hr-moon-elev="' + moonElev + '" data-hr-period="' + period + '" role="button" tabindex="0">'
        + '<td class="sky-tbl-td-time"><span class="sky-tbl-time-text">' + timeStr + '</span></td>'
        + '<td class="sky-tbl-td-period"><span class="sky-tbl-period"><span class="sky-tbl-period-dot" style="background:' + periodColor + ';"></span><span class="sky-tbl-period-label">' + periodLabel + '</span></span></td>'
        + '<td class="sky-tbl-td-elev"><span class="sky-tbl-elev-val ' + (sunElev > 0 ? 'sky-tbl-elev-up' : 'sky-tbl-evel-down') + '">' + sunElev + '°</span></td>'
        + '<td class="sky-tbl-td-elev"><span class="sky-tbl-elev-val ' + (moonElev > 0 ? 'sky-tbl-elev-up' : 'sky-tbl-evel-down') + '">' + moonElev + '°</span></td>'
        + '<td class="sky-tbl-td-bar"><div class="sky-tbl-bar-track"><span class="sky-tbl-bar-fill" style="height:' + Math.max(2, sunPct) + '%;background:' + (isDay ? 'rgba(251,191,36,0.6)' : 'rgba(148,163,184,0.3)') + ';"></span></div></td>'
        + '<td class="sky-tbl-td-ev">' + (eventIcon ? '<span class="sky-tbl-ev-icon">' + eventIcon + '</span>' : '') + '</td>'
        + '</tr>';
    }

    html += '</tbody></table></div>';
    return html;
  }

  // ── Shared tooltip element (created once, positioned over card on hover) ──
  var _hourlyTooltipEl = null;
  var _tooltipDocHandler = null;
  var _tooltipOwnerCard = null; // card the tooltip currently describes (for aria-describedby)


  function _showHourlyTooltip(cardEl) {
    if (!cardEl) return;
    var hour = parseInt(cardEl.getAttribute('data-hr-hour'), 10);
    if (isNaN(hour)) return;
    var sunElev = cardEl.getAttribute('data-hr-sun-elev') || '—';
    var moonElev = cardEl.getAttribute('data-hr-moon-elev') || '—';
    var period = cardEl.getAttribute('data-hr-period') || 'day';
    var _tf3 = (typeof window !== 'undefined' && window.TimeFormat && typeof window.TimeFormat.formatHM === 'function') ? window.TimeFormat
      : ((typeof window !== 'undefined' && window.TripTimeAdvisor && window.TripTimeAdvisor.TimeFormat && typeof window.TripTimeAdvisor.TimeFormat.formatHM === 'function') ? window.TripTimeAdvisor.TimeFormat : null);
    var timeStr = _tf3 ? _tf3.formatHM(hour, 0) : ((hour % 12 || 12) + ':00 ' + (hour < 12 ? 'AM' : 'PM'));
    var periodLabelText = _stripLeadEmoji(period === 'night' ? S.t('panel.sky.periodNight', 'Night') : period === 'twilight' ? S.t('panel.sky.periodTwilight', 'Twilight') : S.t('panel.sky.periodDay', 'Day'));
    var periodIcon = period === 'night' ? _skyUiSvg('moon','🌙') : (period === 'twilight' ? _skyUiSvg('sunset','🌆') : _skyUiSvg('sun','☀️'));
    // Determine best-for text
    var bestFor = parseInt(sunElev) > 40 ? S.t('panel.sky.hikingNav', 'Great for hiking & navigation')
      : parseInt(sunElev) > 0 ? S.t('panel.sky.morningWalks', 'Good for morning/evening walks')
      : parseInt(moonElev) > 30 ? S.t('panel.sky.moonlitHikes', 'Bright night — fine for moonlit hikes')
      : parseInt(moonElev) > 0 ? S.t('panel.sky.nightHiking', 'Moon visible — fair for night hiking')
      : S.t('panel.sky.excellentStargazing', 'Excellent for stargazing');
    // Period dot color
    var dotColor = period === 'night' ? 'var(--sky-twilight, #6366f1)' : (period === 'twilight' ? 'var(--accent-purple, #a78bfa)' : 'var(--warning, #f59e0b)');

    _hideHourlyTooltip();
    var el = document.createElement('div');
    el.className = 'sky-hr-tooltip';
    // M2: give the tooltip an ARIA role + id, and point the owning card
    // at it via aria-describedby so screen readers announce it instead of
    // relying on hover-only discovery.
    el.setAttribute('role', 'tooltip');
    el.id = 'sky-hr-tooltip-' + hour;
    if (cardEl && cardEl.setAttribute) {
      cardEl.setAttribute('aria-describedby', el.id);
      _tooltipOwnerCard = cardEl;
    }
    el.innerHTML = '<div class="sky-ht-header">'
      + '<span class="sky-ht-icon">' + periodIcon + '</span>'
      + '<span class="sky-ht-time">' + timeStr + '</span>'
      + '<span class="sky-ht-period" style="background:color-mix(in srgb, ' + dotColor + ' 12%, transparent);color:' + dotColor + ';border:1px solid color-mix(in srgb, ' + dotColor + ' 25%, transparent);">' + _esc(periodLabelText) + '</span>'
      + '</div>'
      + '<div class="sky-ht-body">'
      + '<span class="sky-ht-stat sky-ht-sun"><span class="sky-ht-ico">' + _skyUiSvg('sun','☀️') + '</span> <strong>' + sunElev + '°</strong> ' + S.t('panel.sky.elevation', 'elevation') + '</span>'
      + '<span class="sky-ht-stat sky-ht-moon"><span class="sky-ht-ico">' + _skyUiSvg('moon','🌙') + '</span> <strong>' + moonElev + '°</strong> ' + S.t('panel.sky.elevation', 'elevation') + '</span>'
      + '</div>'
      + '<div class="sky-ht-footer">' + bestFor + '</div>';
    // Measure before positioning: temporarily render with visibility:hidden to get true height
    el.style.cssText = 'visibility:hidden;position:fixed;left:-9999px;top:0;';
    document.body.appendChild(el);
    var tipH = el.offsetHeight || 110;
    document.body.removeChild(el);
    // Now render for real at the correct position
    el.style.cssText = '';
    document.body.appendChild(el);
    _hourlyTooltipEl = el;
    // Position the tooltip above or below the card
    var rect = cardEl.getBoundingClientRect();
    var tipW = 220;
    var left = Math.max(8, Math.min(window.innerWidth - tipW - 8, rect.left + rect.width / 2 - tipW / 2));
    var top = rect.top - tipH - 10;
    if (top < 8) top = rect.bottom + 10;
    el.style.left = left + 'px';
    el.style.top = top + 'px';
    el.style.position = 'fixed';
  }

  function _hideHourlyTooltip() {
    if (_hourlyTooltipEl) {
      _hourlyTooltipEl.remove();
      _hourlyTooltipEl = null;
    }
    // Clear the card's aria-describedby now that the tooltip has left.
    if (_tooltipOwnerCard && _tooltipOwnerCard.removeAttribute) {
      _tooltipOwnerCard.removeAttribute('aria-describedby');
    }
    _tooltipOwnerCard = null;
    // Clean up orphaned doc listener
    if (_tooltipDocHandler) {
      document.removeEventListener('click', _tooltipDocHandler);
      _tooltipDocHandler = null;
    }
  }

  function _isNarrowViewport() {
    return typeof window !== 'undefined' && window.innerWidth < 768;
  }

  function _openHourlyDetail(cardEl) {
    if (!cardEl) return;
    var hour = parseInt(cardEl.getAttribute('data-hr-hour'), 10);
    if (isNaN(hour)) return;
    var sunElev = cardEl.getAttribute('data-hr-sun-elev') || '—';
    var moonElev = cardEl.getAttribute('data-hr-moon-elev') || '—';
    var period = cardEl.getAttribute('data-hr-period') || 'day';

    var _tf4 = (typeof window !== 'undefined' && window.TimeFormat && typeof window.TimeFormat.formatHM === 'function') ? window.TimeFormat
      : ((typeof window !== 'undefined' && window.TripTimeAdvisor && window.TripTimeAdvisor.TimeFormat && typeof window.TripTimeAdvisor.TimeFormat.formatHM === 'function') ? window.TripTimeAdvisor.TimeFormat : null);
    var timeStr = _tf4 ? _tf4.formatHM(hour, 0) : ((hour % 12 || 12) + ':00 ' + (hour < 12 ? 'AM' : 'PM'));

    var periodLabelText = _stripLeadEmoji(period === 'night' ? S.t('panel.sky.periodNight', 'Night') : period === 'twilight' ? S.t('panel.sky.periodTwilight', 'Twilight') : S.t('panel.sky.periodDay', 'Day'));
    var periodDesc = period === 'night' ? S.t('panel.sky.descNight', 'Darkness — ideal for stargazing and night hikes.')
      : period === 'twilight' ? S.t('panel.sky.descTwilight', 'Soft transitional light — great for golden hour photography.')
      : S.t('panel.sky.descDay', 'Full daylight — bright conditions for hiking and navigation.');
    var bestFor = parseInt(sunElev) > 40 ? S.t('panel.sky.peakSunlight', 'Peak sunlight — great for hiking, navigation, solar charging')
      : parseInt(sunElev) > 0 ? S.t('panel.sky.lowAngleSun', 'Low-angle sun — good for photography, morning/evening walks')
      : parseInt(moonElev) > 30 ? S.t('panel.sky.highMoon', 'High moon — bright night, good for moonlit hikes')
      : parseInt(moonElev) > 0 ? S.t('panel.sky.moonVisible', 'Moon visible — fair for night hiking')
      : S.t('panel.sky.darkSkies', 'Dark skies — excellent for stargazing and astrophotography');

    var icon = period === 'night' ? _skyUiSvg('moon','🌙') : (period === 'twilight' ? _skyUiSvg('sunset','🌆') : _skyUiSvg('sun','☀️'));
    var detailHtml = '<div class="sky-detail-root sky-detail-hourly">'
      // Header
      + '<div class="sky-detail-header sky-detail-hdr-v2">'
      +   '<div class="pp-flex-1">'
      +     '<div class="sky-detail-title">' + timeStr + '</div>'
      +     '<span class="sky-detail-type-pill">' + periodLabel + '</span>'
      +   '</div>'
      + '</div>'
      // Quick stats grid
      + '<div class="sky-detail-section-label">' + S.t('panel.sky.snapshot', 'At a glance') + '</div>'
      + '<div class="sky-detail-metrics" aria-label="' + S.t('panel.sky.snapshot', 'At a glance') + '">'
      + '<div class="sky-detail-metric sky-detail-metric-sun">'
      +   '<span class="sky-detail-metric-icon" aria-hidden="true">' + _skyUiSvg('sun','☀️') + '</span>'
      +   '<span class="sky-detail-metric-value">' + _esc(sunElev) + '°</span>'
      +   '<span class="sky-detail-metric-label">' + S.t('panel.sky.sunElevation', 'Sun Elevation') + '</span>'
      + '</div>'
      + '<div class="sky-detail-metric sky-detail-metric-moon">'
      +   '<span class="sky-detail-metric-icon" aria-hidden="true">' + _skyUiSvg('moon','🌙') + '</span>'
      +   '<span class="sky-detail-metric-value">' + _esc(moonElev) + '°</span>'
      +   '<span class="sky-detail-metric-label">' + S.t('panel.sky.moonElevation', 'Moon Elevation') + '</span>'
      + '</div>'
      + '</div>'
      // Description
      + '<div class="sky-detail-facts">'
      +   '<div class="sky-detail-fact sky-detail-fact-condition"><span class="sky-detail-fact-icon" aria-hidden="true">' + _skyUiSvg('info','◷') + '</span><div><strong>' + S.t('panel.sky.conditions', 'Conditions:') + '</strong><span>' + _esc(periodDesc) + '</span></div></div>'
      +   '<div class="sky-detail-fact sky-detail-fact-best"><span class="sky-detail-fact-icon" aria-hidden="true">' + _skyUiSvg('star','✦') + '</span><div><strong>' + S.t('panel.sky.bestFor', 'Best for:') + '</strong><span>' + _esc(bestFor) + '</span></div></div>'
      + '</div>'
      // Action buttons — plan trip + calendar, matching the lunar full
      // panel → details pattern (🧭 Plan Trip + 📅 Calendar). The exact
      // hour travels on data-event-date, so the label stays consistent.
      + '<div class="sky-detail-actions">'
      + '<button type="button" data-action="plan-trip" data-event-name="Skyline ' + timeStr + '" data-event-date="' + new Date().toISOString().slice(0, 10) + 'T' + String(hour).padStart(2, '0') + ':00:00Z" class="panel-btn panel-btn-primary panel-btn-sm sky-detail-plan">' + _skyUiSvg('compass','🧭') + ' ' + S.t('panel.sky.planTrip', 'Plan Trip') + '</button>'
      + '<button type="button" data-action="add-calendar" data-event-name="Skyline ' + timeStr + '" data-event-date="' + new Date().toISOString().slice(0, 10) + 'T' + String(hour).padStart(2, '0') + ':00:00Z" class="panel-btn panel-btn-ghost panel-btn-sm sky-detail-cta">' + _skyUiSvg('calendar','📅') + ' ' + S.t('panel.sky.addCalendar', 'Calendar') + '</button>'
      + '</div>'
      + '</div>';

    if (typeof window !== 'undefined' && window.globalRightInspector && typeof window.globalRightInspector.openSubPanel === 'function') {
      window.globalRightInspector.openSubPanel('sky-hourly-detail', {
        title: timeStr,
        icon: icon,
        props: { html: detailHtml }
      });
    } else if (typeof window !== 'undefined' && typeof window.globalShowToast === 'function') {
      window.globalShowToast(icon + ' ' + timeStr + ' — ' + S.t('panel.sky.tipSun', 'Sun') + ' ' + sunElev + '° · ' + S.t('panel.sky.tipMoon', 'Moon') + ' ' + moonElev + '°', 'info');
    }
  }

  function _showSkyDetailImageFallback(container) {
    if (!container) return;
    var noImg = ((typeof window !== 'undefined' && window.globalT && window.globalT('common.noImageAvailable') !== 'common.noImageAvailable') ? window.globalT('common.noImageAvailable') : 'No image available');
    container.innerHTML = '<div class="sky-detail-image-fallback" role="img" aria-label="' + _esc(noImg) + '"><span aria-hidden="true">' + _skyUiSvg('mountain','🌄') + '</span><span>' + _esc(noImg) + '</span></div>';
  }

  function _skyDetailImageId(evtTime) {
    var safeTime = String(evtTime || 'now').replace(/[^A-Za-z0-9_]/g, '');
    return 'sky-detail-img-' + (safeTime || 'now');
  }

  /** Resolve and mount a Skytime detail image after InspectorSlot inserts the subpanel. */
  function _loadSkyDetailImage(evtTitle, evtTime, evtType) {
    if (!evtTitle || typeof document === 'undefined') return;
    var imgId = _skyDetailImageId(evtTime);
    var container = document.getElementById(imgId);
    if (!container) return;

    var setImage = function (url) {
      if (!url || typeof url !== 'string' || !url.trim() || url === 'null' || url === 'undefined') {
        _showSkyDetailImageFallback(container);
        return;
      }
      container.innerHTML = '';
      var image = document.createElement('img');
      image.src = url;
      image.alt = evtTitle;
      image.className = 'sky-detail-image';
      image.loading = 'lazy';
      image.onerror = function () { _showSkyDetailImageFallback(container); };
      container.appendChild(image);
    };

    var helper = typeof window !== 'undefined' && window.EventImageHelper;
    if (helper && typeof helper.resolveEventImage === 'function') {
      // Strip decorative emoji so the coordinate-based image search receives
      // a clean event query (e.g. "Golden Hour", not
      // "✨ Golden Hour"), then fall back to a type-specific term so simple
      // events still resolve a photo. Astral-plane emoji are removed as
      // surrogate pairs; BMP symbol/dingbat ranges are removed separately.
      var cleanTitle = String(evtTitle || '')
        .replace(/[\ud800-\udbff][\udc00-\udfff]/g, '')
        .replace(/[\u2600-\u27bf\ufe0f\u2b50\u2190-\u21ff\u2300-\u23ff\u25a0-\u25ff]/g, '')
        .trim();
      var typeTerm = evtType === 'sunrise' ? 'sunrise'
        : evtType === 'sunset' ? 'sunset'
        : evtType === 'golden' ? 'golden hour sunset'
        : (evtType === 'moonrise' || evtType === 'moonset') ? 'moonrise'
        : evtType === 'dawn' ? 'dawn'
        : evtType === 'dusk' ? 'dusk'
        : (evtType || 'sky');
      var searchQuery = ((cleanTitle ? cleanTitle + ' ' : '') + typeTerm + ' landscape').trim();
      // Sky events are calculated from coordinates, not named astronomical
      // objects. Avoid Wikipedia article lookups for these generic events;
      // use the image provider query directly instead.
      helper.resolveEventImage(null, searchQuery)
        .then(setImage)
        .catch(function () { _showSkyDetailImageFallback(container); });
      return;
    }

    // The helper is loaded before Skytime in index-shell.html. If a partial
    // shell omits it, fail visibly instead of leaving the loading spinner up.
    _showSkyDetailImageFallback(container);
  }

  function _openSkyDetailSubpanel(evtTitle, evtTime, evtDesc, evtType, evtPhase) {
    if (!evtTitle) return;
    // Build an ISO date string for the calendar button using _parseTimeToHours
    var now = new Date();
    var todayStr = now.toISOString().slice(0, 10);
    var hrDecimal = evtTime ? _parseTimeToHours(evtTime) : null;
    var eventHh, eventMm;
    if (hrDecimal != null && !isNaN(hrDecimal)) {
      eventHh = String(Math.floor(hrDecimal)).padStart(2, '0');
      eventMm = String(Math.round((hrDecimal - Math.floor(hrDecimal)) * 60)).padStart(2, '0');
    } else {
      eventHh = '12'; eventMm = '00';
    }
    var eventIso = todayStr + 'T' + eventHh + ':' + eventMm + ':00Z';

    // Map event type → icon + description
    var typeInfo = {
      dawn:     { icon: '🌄', desc: S.t('panel.sky.descDawn', 'First light illuminates the sky — ideal for pre-dawn starts.') },
      sunrise:  { icon: '🌅', desc: S.t('panel.sky.descSunrise', 'Sun disk crests the horizon — golden light for photography.') },
      golden:   { icon: '✨', desc: S.t('panel.sky.descGolden', 'Warm golden hour light — best for landscape photography.') },
      noon:     { icon: '☀️', desc: S.t('panel.sky.descNoon', 'Sun at peak elevation — shortest shadows, harshest light.') },
      sunset:   { icon: '🌇', desc: S.t('panel.sky.descSunset', 'Sun disk dips below horizon — spectacular evening colors.') },
      dusk:     { icon: '🌆', desc: S.t('panel.sky.descDusk', 'Twilight fades to darkness — stars begin to appear.') },
      moonrise: { icon: '🌙', desc: S.t('panel.sky.descMoonrise', 'Moon crests the horizon — plan night hikes around moon phase.') },
      moonset:  { icon: '🌙', desc: S.t('panel.sky.descMoonset', 'Moon dips below horizon — darkest skies for stargazing.') }
    };
    var ti = typeInfo[evtType] || { icon: '🌇', desc: S.t('panel.sky.descDefault', 'Sky transition window for photography and trail navigation.') };
    var desc = evtDesc || ti.desc;
    var icon = ti.icon;

    // Compute type pill label — a clean icon-free tag. The title already
    // carries its emoji, so the pill must NOT repeat it (double-icon bug).
    var titleNoEmoji = String(evtTitle || '').replace(/[🌄🌅✨☀️🌇🌆🌙⏰📅]/g, '').trim();
    var typePill = evtPhase || evtType
      ? (evtType === 'moonrise' || evtType === 'moonset' ? 'Moon' : (titleNoEmoji || (evtType.charAt(0).toUpperCase() + evtType.slice(1))))
      : S.t('panel.sky.skyEvent', 'Sky Event');
    if (!typePill || typePill === ' ') typePill = S.t('panel.sky.skyEvent', 'Sky Event');

    // Resource links
    var wikiQuery = encodeURIComponent((evtTitle || 'Sun') + ' ' + (evtType || 'sunrise') + ' astronomy');
    var resourceLinks = [
      { icon: _skyUiSvg('book','📖'), label: S.t('panel.sky.labelWikipedia', 'Wikipedia'), url: 'https://en.wikipedia.org/w/index.php?search=' + wikiQuery + '&title=Special%3ASearch' },
      { icon: _skyUiSvg('compass','🚀'), label: S.t('panel.sky.labelNASA', 'NASA'), url: 'https://science.nasa.gov/solar-system/skywatching/' },
      { icon: _skyUiSvg('calendar','📅'), label: S.t('panel.sky.labelTimeDate', 'Time & Date'), url: 'https://www.timeanddate.com/sun/' },
      { icon: _skyUiSvg('star','🔭'), label: S.t('panel.sky.labelHeavensAbove', 'Heavens-Above'), url: 'https://www.heavens-above.com/' }
    ];

    var detailHtml = '<div class="sky-detail-root sky-detail-event">'
      // ── Header: avatar + title + time + type pill ──
      + '<div class="sky-detail-header sky-detail-hdr-v2">'
      +   '<div class="pp-flex-1">'
      +     '<div class="sky-detail-title">' + _esc(titleNoEmoji || evtTitle || 'Sky Event') + '</div>'
      +     '<div class="sky-detail-time"><span class="sky-inline-ico" aria-hidden="true">' + _skyUiSvg('calendar','⏰') + '</span> ' + _esc(evtTime || '—') + '</div>'
      +     '<span class="sky-detail-type-pill">' + typePill + '</span>'
      +   '</div>'
      + '</div>'
      // ── Unsplash image (async-filled) ──
      + '<div class="sky-detail-image-wrap"><div class="sky-detail-image-container" id="' + _skyDetailImageId(evtTime) + '"><div class="sky-detail-image-loading">🔄</div></div></div>'
      // ── Description body ──
      + '<div class="sky-detail-section-label">' + S.t('panel.sky.overview', 'Overview') + '</div>'
      + '<div class="sky-detail-facts sky-detail-body-v2">'
      +   '<div class="sky-detail-fact sky-detail-fact-condition"><span class="sky-detail-fact-icon" aria-hidden="true">' + _skyUiSvg('info','◷') + '</span><div><strong>' + _esc(S.t('panel.sky.description', 'Description:')) + '</strong><span>' + _esc(desc) + '</span></div></div>'
      +   '<div class="sky-detail-fact sky-detail-fact-best"><span class="sky-detail-fact-icon" aria-hidden="true">' + _skyUiSvg('star','✦') + '</span><div><strong>' + _esc(S.t('panel.sky.bestFor', 'Best for:')) + '</strong><span>' + _esc(evtType === 'sunrise' || evtType === 'golden' ? S.t('panel.sky.photographyHikes', 'Photography, morning hikes, trail running') : evtType === 'sunset' || evtType === 'dusk' ? S.t('panel.sky.eveningWalks', 'Evening walks, photography, camp setup') : evtType === 'moonrise' ? S.t('panel.sky.nightHikingWildlife', 'Night hiking, lunar photography, nocturnal wildlife') : evtType === 'moonset' ? S.t('panel.sky.stargazingAstro', 'Stargazing, astrophotography, dark-sky observation') : evtType === 'dawn' ? S.t('panel.sky.alpineStarts', 'Alpine starts, pre-dawn navigation, birdwatching') : S.t('panel.sky.outdoorActivities', 'Outdoor activities, navigation planning')) + '</span></div></div>'
      + '</div>'
      // ── Resource links (collapsible) ──
      + '<div class="sky-detail-resources">'
      + '<button class="sky-detail-resources-toggle" data-action="toggle-resources" type="button" aria-expanded="false"><span class="sky-inline-ico" aria-hidden="true">' + _skyUiSvg('book','📚') + '</span> ' + _esc(_stripLeadEmoji(S.t('panel.sky.learnMore', 'Learn more about'))) + ' ' + _esc(titleNoEmoji || 'this event') + '</button>'
      + '<div class="sky-detail-resources-list" hidden>';
    for (var ri = 0; ri < resourceLinks.length; ri++) {
      detailHtml += '<a href="' + resourceLinks[ri].url + '" target="_blank" rel="noopener" class="sky-detail-resource-link">' + resourceLinks[ri].icon + ' ' + resourceLinks[ri].label + '</a>';
    }
    detailHtml += '</div></div>'
      // ── Action buttons ──
      + '<div class="sky-detail-actions">'
      + '<button type="button" data-action="plan-trip" data-event-name="' + _esc(titleNoEmoji || 'Sky Event') + '" data-event-date="' + eventIso + '" class="panel-btn panel-btn-primary panel-btn-sm sky-detail-plan"><span class="sky-inline-ico" aria-hidden="true">' + _skyUiSvg('compass','🧭') + '</span> ' + _esc(_stripLeadEmoji(S.t('panel.sky.planTrip', 'Plan Trip'))) + '</button>'
      + '<button type="button" data-action="add-calendar" data-event-name="' + _esc(titleNoEmoji || 'Sky Event') + '" data-event-date="' + eventIso + '" class="panel-btn panel-btn-ghost panel-btn-sm sky-detail-cta"><span class="sky-inline-ico" aria-hidden="true">' + _skyUiSvg('calendar','📅') + '</span> ' + _esc(_stripLeadEmoji(S.t('panel.sky.addCalendar', 'Calendar'))) + '</button>'
      + '</div>'
      + '</div>';

    if (typeof window !== 'undefined' && window.globalRightInspector && typeof window.globalRightInspector.openSubPanel === 'function') {
      window.globalRightInspector.openSubPanel('sky-event-detail', {
        title: titleNoEmoji || S.t('panel.sky.skyEvent', 'Sky Event'),
        icon: _skyEventIcon(evtType),
        props: { html: detailHtml }
      });
      _loadSkyDetailImage(evtTitle, evtTime, evtType);
    } else if (typeof window !== 'undefined' && typeof window.globalShowToast === 'function') {
      window.globalShowToast(_stripLeadEmoji(evtTitle || 'Sky Event') + ' (' + (evtTime || '') + ')', 'info');
    }
  }

  function _buildHtml(props) {
    var dayOffset = (props && typeof props.dayOffset === 'number') ? props.dayOffset : 0;
    var showView = (props && props.currentView) || 'full';
    // Read saved view mode from localStorage (override props with saved preference)
    try { var svv = window.localStorage && window.localStorage.getItem(SKY_VIEW_KEY); if (svv === 'full' || svv === 'cards' || svv === 'table') showView = svv; } catch (_) {}
    var sky = _readSkyData();

    // ── Condensed view ──
    var html = '<div class="sheet-condensed sky-condensed-simple">'
      // Hero banner header (widget-gallery .wg-hero pattern) — gradient
      // surface, glowing emoji tile, Sora title.
      + '<div class="sky-condensed-hero panel-hero-tinted panel-hero-tint--amber">'
      + '<div class="sky-condensed-hero-ico" aria-hidden="true">' + _skyUiSvg('sunrise','🌅') + '</div>'
      + '<div class="sky-condensed-hero-body">'
      + '<div class="sky-condensed-hero-title">' + S.t('panel.sky.title', 'Skyline') + '</div>'
      + '<div class="sky-condensed-hero-sub">' + _buildDayLabel(dayOffset, true) + ' · ' + S.t('panel.sky.condensedSub', 'Solar & lunar outlook') + '</div>'
      + '</div>'
      + '</div>'
      // User request: the location warning is collapsed-view noise — the
      // sunrise/sunset values already fall back to generic math when no
      // home is set, and the full view carries its own warning. Drop it
      // from the condensed variant only.
      + '<div class="sky-condensed-simple-content">'
      // Shared 3-up metric row (.panel-mini-stats): the digest used to ship a
      // private sky-stat copy of the same tile. The glyph moves into the label
      // so the value keeps the primitive's `.v` slot.
      + '<div class="panel-mini-stats" aria-label="' + _esc(S.t('panel.sky.timesAria', 'Sky times')) + '">'
      + '<div class="panel-mini-stat"><div class="v v--warning">' + _esc(sky.sunrise) + '</div><div class="l"><span class="sky-stat-l-ico" aria-hidden="true">' + _skyUiSvg('sunrise','🌅') + '</span> ' + _esc(S.t('panel.sky.sunrise', 'Sunrise')) + '</div></div>'
      + '<div class="panel-mini-stat"><div class="v v--warning">' + _esc(sky.sunset) + '</div><div class="l"><span class="sky-stat-l-ico" aria-hidden="true">' + _skyUiSvg('sunset','🌇') + '</span> ' + _esc(S.t('panel.sky.sunset', 'Sunset')) + '</div></div>'
      + '<div class="panel-mini-stat"><div class="v">' + _esc(_phaseLabel(sky.moonPhase) || '—') + '</div><div class="l"><span class="sky-stat-l-ico" aria-hidden="true">' + (sky.moonPhase ? _phaseToEmoji(sky.moonPhase) : _skyUiSvg('moon','🌙')) + '</span> ' + _esc(S.t('panel.sky.moon', 'Moon')) + (sky.moonIllum ? ' · ' + sky.moonIllum + '% ' + _esc(S.t('panel.sky.illuminated', 'illuminated')) : '') + '</div></div>'
      + '</div>'
      + '<div class="sky-condensed-phase">'
      + '<div class="sky-section-label">' + S.t('panel.sky.daylight', 'Daylight') + '</div>'
      + _buildPhaseBar(sky, (dayOffset === 0 ? _nowPctOfDay() : null))
      + '<div class="sky-condensed-daylight"><b>' + _esc(sky.daylightHrs) + '</b> ' + _esc(S.t('panel.sky.daylightInline', 'daylight')) + ' · <span class="sky-inline-ico" aria-hidden="true">' + _skyUiSvg('golden','✨') + '</span> ' + _esc(S.t('panel.sky.goldenHour', 'Golden hour')) + ' <b>' + _esc(sky.goldenHour) + '</b></div>'
      + (dayOffset === 0 ? _buildTwilightCountdown(sky) : '')
      + '</div>'
      + '</div>'
      + '<button type="button" class="panel-open-full-btn" id="skytime-panel-open-full"><span class="sky-btn-ico" aria-hidden="true">' + _skyUiSvg('expand','⛶') + '</span> ' + _esc(S.t('panel.sky.openFull', 'Open Full Skyline')) + '</button>'
      + '</div>';

    // ── Full-only view ──
    var home = _readHomeLocation();
    var hasHome = home.lat != null && home.lon != null;
    // Use day-specific data for the selected day's hero/stats
    var daySky = _computeDayData(dayOffset);
    if (daySky) sky = daySky;
    html += '<div class="sheet-full-only sky-full">'
      // Hero card
      + '<div class="sky-hero panel-hero-tinted panel-hero-tint--amber">'
      + '<div class="sky-hero-glyph" aria-hidden="true"><img src="assets/svg/plugins/skyline.svg" alt="" aria-hidden="true" draggable="false"></div>'
      + '<div class="pp-flex-1">'
      + '<div class="sky-hero-title">' + S.t('panel.sky.title', 'Skyline') + ' <span class="sky-hero-day-label">' + _buildDayNav(dayOffset) + '</span></div>'
      + '<div class="sky-hero-subtitle">' + S.t('panel.sky.fullSubtitle', 'Solar and lunar conditions for your selected day.') + '</div>'
      + (hasHome ? '' : '<div class="sky-loc-warning pp-mb8"  role="status" aria-live="polite"><span class="sky-inline-ico" aria-hidden="true">' + _skyUiSvg('info','⚠️') + '</span> ' + _esc(S.t('panel.sky.genericWarning', 'Generic calculation — set home location for accurate sun/moon times')) + '</div>')
      + '<div class="sky-hero-stats">'
      + '<span><span class="sky-inline-ico" aria-hidden="true">' + _skyUiSvg('sunrise','🌅') + '</span> ' + _esc(S.t('panel.sky.rise', 'Rise')) + ' <strong>' + _esc(sky.sunrise) + '</strong></span>'
      + '<span class="sky-hero-stat-sep">·</span>'
      + '<span><span class="sky-inline-ico" aria-hidden="true">' + _skyUiSvg('sunset','🌇') + '</span> ' + _esc(S.t('panel.sky.set', 'Set')) + ' <strong>' + _esc(sky.sunset) + '</strong></span>'
      + '<span class="sky-hero-stat-sep">·</span>'
      + '<span><span class="sky-inline-ico" aria-hidden="true">' + _skyUiSvg('sun','☀️') + '</span> <strong>' + _esc(sky.daylightHrs) + '</strong></span>'
      + '</div>'

      + '</div>'
      + '<div class="sky-hero-tools">'
      + '<div class="sky-view-toggle" role="group" aria-label="' + _esc(S.t('panel.sky.view', 'View')) + '">'
      + '<button type="button" class="sky-view-btn' + (showView === 'full' ? ' active' : '') + '" data-view="full" aria-pressed="' + (showView === 'full') + '" aria-label="' + _esc(S.t('panel.sky.fullWidth', 'Full Width')) + '" title="' + _esc(S.t('panel.sky.fullWidth', 'Full Width')) + '">' + _skyUiSvg('expand','⛶') + '</button>'
      + '<button type="button" class="sky-view-btn' + (showView === 'cards' ? ' active' : '') + '" data-view="cards" aria-pressed="' + (showView === 'cards') + '" aria-label="' + _esc(S.t('panel.sky.cards', 'Cards')) + '" title="' + _esc(S.t('panel.sky.cards', 'Cards')) + '">' + _skyUiSvg('cards','▤') + '</button>'
      + '<button type="button" class="sky-view-btn' + (showView === 'table' ? ' active' : '') + '" data-view="table" aria-pressed="' + (showView === 'table') + '" aria-label="' + _esc(S.t('panel.sky.table', 'Table')) + '" title="' + _esc(S.t('panel.sky.table', 'Table')) + '">' + _skyUiSvg('table','▦') + '</button>'
      + '</div>'
      + '<span class="sky-hero-sep" aria-hidden="true"></span>'
      + '<div class="sky-hero-home' + (hasHome ? '' : ' sky-hero-home-unset') + '" id="sky-hero-home" role="button" tabindex="0" aria-label="' + (hasHome ? S.t('panel.sky.homeBase', 'Home base') + ': ' + (home.name || '') : S.t('panel.sky.setHomeBase', 'Set home base')) + '">'
      + '<div class="sky-hero-home-label">' + S.t('panel.sky.homeBase', 'Home Base') + '</div>' + '<b class="sky-hero-home-val">' + (hasHome
        ? _esc(home.name || ((typeof home.lat === 'number' && typeof home.lon === 'number')
            ? home.lat.toFixed(2) + ', ' + home.lon.toFixed(2) : ''))
        : S.t('panel.sky.setHome', 'Set home →')) + '</b>'
      + '</div>'
      + '</div>' // close .sky-hero-tools
      + '</div>' // close .sky-hero — the summary and views are siblings, not flex items
      + _buildCardsSummary(sky);

    // ── View containers ──
    // Full width view
    html += '<div id="sky-view-full"' + (showView !== 'full' ? ' style="display:none;"' : '') + '>'
      // Interactive elevation chart
      + '<section class="sky-elevation-wrap' + (_getElevationCollapsed() ? ' collapsed' : '') + '" id="sky-elevation-wrap" aria-label="' + S.t('panel.sky.elevationChart', 'Sun and moon elevation chart') + '">'
      + '<div class="sky-elevation-header">'
      + '<h3 class="sky-elevation-title">' + S.t('panel.sky.elevationChart', 'Sun and moon elevation') + '</h3>'
      + '<button type="button" class="sky-elevation-toggle" id="sky-elevation-toggle" aria-expanded="' + (!_getElevationCollapsed()) + '" aria-controls="sky-elevation-chart">'
      + '<span class="sky-elevation-toggle-icon" aria-hidden="true">' + _skyUiSvg('chevronDown','⌄') + '</span><span class="sky-elevation-toggle-label">' + _esc(S.t('panel.sky.toggleElevation', 'Toggle chart')) + '</span>'
      + '</button>'
      + '</div>'
      + '<div class="sky-elevation-chart" id="sky-elevation-chart">'
      + _buildElevationChart(sky, dayOffset)
      + '<div class="sky-cursor" id="sky-cursor"></div>'
      + '<div class="sky-cursor-tip" id="sky-cursor-tip">12:00 · +64°</div>'
      + '</div>'
      + '</section>'
      // Legend
      + '<div class="sky-legend">'
      + '<span><span class="sky-legend-line" style="background:var(--warning, #f59e0b)"></span> <span class="sky-inline-ico" aria-hidden="true">' + _skyUiSvg('sun','☀️') + '</span> ' + _esc(S.t('panel.sky.sun', 'Sun')) + '</span>'
      + '<span><span class="sky-legend-line" style="background:var(--accent-purple, #a78bfa)"></span> <span class="sky-inline-ico" aria-hidden="true">' + _skyUiSvg('moon','🌙') + '</span> ' + _esc(S.t('panel.sky.moon', 'Moon')) + '</span>'
      + '<span><span class="sky-legend-swatch" style="background:var(--sky-night, #1e293b)"></span> <span class="sky-inline-ico" aria-hidden="true">' + _skyUiSvg('moon','🌙') + '</span> ' + _esc(S.t('panel.sky.periodNight', 'Night')) + '</span>'
      + '<span><span class="sky-legend-swatch" style="background:var(--sky-twilight, #6366f1)"></span> <span class="sky-inline-ico" aria-hidden="true">' + _skyUiSvg('dusk','🌆') + '</span> ' + _esc(S.t('panel.sky.twilight', 'Twilight')) + '</span>'
      + '<span><span class="sky-legend-swatch" style="background:var(--warning, #f59e0b)"></span> <span class="sky-inline-ico" aria-hidden="true">' + _skyUiSvg('golden','✨') + '</span> ' + _esc(S.t('panel.sky.golden', 'Golden')) + '</span>'
      + '<span><span class="sky-legend-swatch" style="background:var(--sky-day, #38bdf8)"></span> <span class="sky-inline-ico" aria-hidden="true">' + _skyUiSvg('sun','☀️') + '</span> ' + _esc(S.t('panel.sky.daylight', 'Daylight')) + '</span>'
      + '</div>'
      // Phase bar
      + _buildPhaseBar(sky)
      // Event cards - compact 2-col grid
      + '<div class="sky-event-grid">';
    var rows = [
      [S.t('panel.sky.dawnLabel', '🌄 Dawn'), sky.dawn, 'var(--sky-firstLight, #818cf8)', S.t('panel.sky.firstLight', 'First light'), S.t('panel.sky.below18', '18° below')],
      [S.t('panel.sky.sunriseEvent', '🌅 Sunrise'), sky.sunrise, 'var(--sky-noon, #fbbf24)', S.t('panel.sky.sunUp', 'Sun up'), S.t('panel.sky.atHorizon', '0° horizon')],
      [S.t('panel.sky.goldenHourEvent', '✨ Golden Hour'), sky.goldenHour, 'var(--warning, #f59e0b)', S.t('panel.sky.warmLight', 'Warm light'), S.t('panel.sky.photography', 'Photography')],
      [S.t('panel.sky.solarNoon', '☀️ Solar Noon'), sky.solarNoon, 'var(--sky-day, #38bdf8)', S.t('panel.sky.peakElevation', 'Peak elevation'), '+' + _elevationAt(12, _parseTimeToHours(sky.sunrise), _parseTimeToHours(sky.sunset)) + '°'],
      [S.t('panel.sky.moonriseEvent', '🌙 Moonrise'), sky.moonrise, 'var(--accent-purple, #a78bfa)', S.t('panel.sky.moonUp', 'Moon up'), sky.moonPhase],
      [S.t('panel.sky.sunsetEvent', '🌇 Sunset'), sky.sunset, 'var(--warning, #f59e0b)', S.t('panel.sky.sunDown', 'Sun down'), S.t('panel.sky.atHorizon', '0° horizon')],
      [S.t('panel.sky.duskLabel', '🌆 Dusk'), sky.dusk, 'var(--sky-firstLight, #818cf8)', S.t('panel.sky.darkness', 'Darkness'), S.t('panel.sky.nightStarts', 'Night starts')],
      [S.t('panel.sky.moonsetEvent', '🌙 Moonset'), sky.moonset, 'var(--accent-purple, #a78bfa)', S.t('panel.sky.moonDown', 'Moon down'), S.t('panel.sky.belowHorizon', 'Below horizon')]
    ];
    var skyTypes = ['dawn','sunrise','golden','noon','moonrise','sunset','dusk','moonset'];
    for (var i = 0; i < rows.length; i++) {
      var c = rows[i][2];
      var evtType = skyTypes[i] || '';
      var evtPhase = (i >= 4 && i <= 7) ? (rows[i][4] || '') : '';
      // The icon tile already shows the event glyph, so the name must NOT
      // repeat it (the old card read "✨✨ Golden Hour"). Keep the emoji on
      // data-evt-title — the detail subpanel title is allowed to carry it
      // while its type pill stays clean.
      var evtLabel = rows[i][0].replace(/^\S+\s+/, '') || rows[i][0];
      html += '<div class="sky-ev sky-ev-clickable" data-evt-title="' + _esc(rows[i][0]) + '" data-evt-time="' + _esc(rows[i][1]) + '" data-evt-desc="' + _esc(rows[i][3]) + '" data-evt-type="' + evtType + '" data-evt-phase="' + _esc(evtPhase) + '" style="animation-delay:' + (i * 40) + 'ms;">'
        + '<div class="sky-event-card">'
        + '<div class="sky-event-icon-wrap" style="background:' + c + '20;border:1px solid ' + c + '40;">' + _skyEventIcon(evtType) + '</div>'
        + '<div class="sky-event-body">'
        + '<div class="sky-event-name">' + _esc(evtLabel) + '</div>'
        + '<div class="sky-event-sub">' + _esc(rows[i][4]) + '</div>'
        + '</div></div>'
        + '<div class="sky-event-time" style="color:' + c + '">' + _esc(rows[i][1]) + '</div>'
        + '</div>';
    }
    html += '</div></div>' // end #sky-view-full
    // Cards view (hourly cards, 1 per hour)
    + '<div id="sky-view-cards"' + (showView !== 'cards' ? ' style="display:none;"' : '') + '>'
    + _buildHourlyCards(dayOffset)
    + '</div>'
    // Table view
    + '<div id="sky-view-table"' + (showView !== 'table' ? ' style="display:none;"' : '') + '>'
    + _buildTableView(dayOffset)
    + '</div>';

    html += '</div>';
    return html;
  }

  var SKY_VIEW_KEY = 'td_sky_view';
  var SKY_ELEVATION_COLLAPSED_KEY = 'sky_elevation_collapsed';

  function _getElevationCollapsed() {
    try {
      if (window.TripDialedStorage && typeof window.TripDialedStorage.get === 'function') {
        return window.TripDialedStorage.get(SKY_ELEVATION_COLLAPSED_KEY) === true;
      }
      return window.localStorage && window.localStorage.getItem(SKY_ELEVATION_COLLAPSED_KEY) === 'true';
    } catch (_) { return false; }
  }

  function _setElevationCollapsed(collapsed) {
    try {
      if (window.TripDialedStorage && typeof window.TripDialedStorage.set === 'function') {
        window.TripDialedStorage.set(SKY_ELEVATION_COLLAPSED_KEY, collapsed, { migrate: true });
      } else if (window.localStorage) {
        window.localStorage.setItem(SKY_ELEVATION_COLLAPSED_KEY, String(collapsed));
      }
    } catch (_) {}
  }
  var _locationUnsub = function() {};
  var _currentDayOffset = 0;
  var _currentView = 'full';
  var _setlocStop = null;  // stop() from the canonical location-picker opener
  var _skyDetailDocHandler = null; // document-level delegated detail-action listener

  // Delegated handler for the detail subpanel action buttons. The subpanels
  // are rendered through globalRightInspector.openSubPanel into DOM outside
  // this panel's slot, so inline onclick (C2) cannot be used — instead the
  // buttons carry data-action and a single document-level listener resolves
  // them. Kept alive while the panel is mounted so any open subpanel's
  // buttons stay live, and torn down on unmount (no orphaned listener).
  function _skyDetailAction(e) {
    var btn = e && e.target && e.target.closest ? e.target.closest('.sky-detail-plan, .sky-detail-cta, .sky-detail-resources-toggle') : null;
    if (!btn) return;
    var action = btn.getAttribute('data-action');
    if (action === 'plan-trip') {
      if (typeof window !== 'undefined' && typeof window._planSkyTrip === 'function') {
        e.stopPropagation();
        window._planSkyTrip(btn);
      }
    } else if (action === 'add-calendar') {
      if (typeof window !== 'undefined' && typeof window._openSkyGoogleCalendar === 'function') {
        e.stopPropagation();
        window._openSkyGoogleCalendar(btn);
      }
    } else if (action === 'toggle-resources') {
      e.stopPropagation();
      var list = btn.nextElementSibling;
      if (list) {
        var nowHidden = list.hasAttribute('hidden');
        list.toggleAttribute('hidden');
        btn.setAttribute('aria-expanded', String(!nowHidden));
      }
    }
  }

  function _openSetLocationSubpanel(slotEl, props) {
    if (typeof window === 'undefined' || typeof window.globalOpenSetLocationSubpanel !== 'function') return;
    if (_setlocStop) _setlocStop();
    _setlocStop = window.globalOpenSetLocationSubpanel({
      onHomeChange: function () {
        if (slotEl && slotEl.isConnected) mount(slotEl, props);
      }
    });
  }
  function mount(slotEl, props) {
    if (!slotEl) return;
    _locationUnsub();
    if (typeof window !== 'undefined' && window.globalLocationStore) {
      _locationUnsub = window.globalLocationStore.onChange(function() {
        if (slotEl && slotEl.parentNode) mount(slotEl, props);
      });
    }
    try {
      slotEl.innerHTML = _buildHtml(props);
    } catch (e) {
      console.warn('[Skytime] _buildHtml threw:', e);
      return;
    }

    var cta = slotEl.querySelector('#skytime-panel-open-full');
    if (cta) {
      cta.addEventListener('click', function () {
        var wrapper = slotEl.closest ? slotEl.closest('.rail-sheet-wrapper') : null;
        if (wrapper) wrapper.classList.add('fullscreen');
      });
    }

    // ── Home base CTA → open set-location panel (full hero only) ────
    var homeCtas = slotEl.querySelectorAll('#sky-hero-home');
    for (var h = 0; h < homeCtas.length; h++) {
      (function (homeEl) {
        homeEl.addEventListener('click', function (ev) {
          ev.stopPropagation();
          _openSetLocationSubpanel(slotEl, props);
        });
        homeEl.addEventListener('keydown', function (ev) {
          if (ev.key === 'Enter' || ev.key === ' ') {
            ev.preventDefault();
            ev.stopPropagation();
            _openSetLocationSubpanel(slotEl, props);
          }
        });
      })(homeCtas[h]);
    }

    var evClickables = slotEl.querySelectorAll('.sky-ev-clickable');
    for (var e = 0; e < evClickables.length; e++) {
      (function (item) {
        item.addEventListener('click', function () {
          var t = item.getAttribute('data-evt-title');
          var tm = item.getAttribute('data-evt-time');
          var d = item.getAttribute('data-evt-desc');
          var ty = item.getAttribute('data-evt-type') || '';
          var ph = item.getAttribute('data-evt-phase') || '';
          _openSkyDetailSubpanel(t, tm, d, ty, ph);
        });
      })(evClickables[e]);
    }

    // Wire nav bar prev/next buttons
    var prevBtn = slotEl.querySelector('#sky-nav-prev');
    var nextBtn = slotEl.querySelector('#sky-nav-next');
    if (prevBtn) {
      prevBtn.addEventListener('click', function () {
        try {
          var next = (typeof _currentDayOffset === 'number' ? _currentDayOffset : 0) - 1;
          if (next < -3) next = -3;
          _currentDayOffset = next;
          mount(slotEl, { dayOffset: next, currentView: _currentView || 'full' });
        } catch (e) { console.warn('[Skytime] prev click threw:', e); }
      });
    }
    if (nextBtn) {
      nextBtn.addEventListener('click', function () {
        try {
          var next = (typeof _currentDayOffset === 'number' ? _currentDayOffset : 0) + 1;
          _currentDayOffset = next;
          mount(slotEl, { dayOffset: next, currentView: _currentView || 'full' });
        } catch (e) { console.warn('[Skytime] next click threw:', e); }
      });
    }

    // ── Hourly card: hover tooltip + click → detail (subpanel on wide, tooltip on narrow) ──
    var hrCards = slotEl.querySelectorAll('.sky-hr-card');
    var _tooltipTimer = null;
    for (var hc = 0; hc < hrCards.length; hc++) {
      (function (card) {
        card.addEventListener('mouseenter', function () {
          if (_tooltipTimer) { clearTimeout(_tooltipTimer); _tooltipTimer = null; }
          _showHourlyTooltip(card);
        });
        card.addEventListener('mouseleave', function () {
          _tooltipTimer = setTimeout(function () { _hideHourlyTooltip(); }, 200);
        });
        card.addEventListener('click', function (ev) {
          ev.stopPropagation();
          _hideHourlyTooltip();
          if (_isNarrowViewport()) {
            // On narrow screens, show tooltip instead of subpanel
            _showHourlyTooltip(card);
          } else {
            _openHourlyDetail(card);
          }
        });
        card.addEventListener('keydown', function (ev) {
          if (ev.key === 'Enter' || ev.key === ' ') {
            ev.preventDefault();
            ev.stopPropagation();
            _hideHourlyTooltip();
            if (_isNarrowViewport()) {
              _showHourlyTooltip(card);
            } else {
              _openHourlyDetail(card);
            }
          }
        });
      })(hrCards[hc]);
    }
    // Click outside tooltip to hide (single named handler, cleaned up in _hideHourlyTooltip)
    if (!_tooltipDocHandler) {
      _tooltipDocHandler = function (ev) {
        if (_hourlyTooltipEl && !_hourlyTooltipEl.contains(ev.target)) {
          var card = ev.target.closest('.sky-hr-card');
          if (!card) _hideHourlyTooltip();
        }
      };
      document.addEventListener('click', _tooltipDocHandler);
    }
    // Auto-scroll the hourly scroll to bring the "NOW" card into view
    var nowCard = slotEl.querySelector('.sky-hr-now');
    if (nowCard) {
      setTimeout(function () {
        nowCard.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'center' });
      }, 100);
    }

    // ── Table row click → detail subpanel ──
    var tblRows = slotEl.querySelectorAll('.sky-tbl-row');
    for (var tr = 0; tr < tblRows.length; tr++) {
      (function (row) {
        row.addEventListener('click', function (ev) {
          ev.stopPropagation();
          _openHourlyDetail(row);
        });
        row.addEventListener('keydown', function (ev) {
          if (ev.key === 'Enter' || ev.key === ' ') {
            ev.preventDefault();
            ev.stopPropagation();
            _openHourlyDetail(row);
          }
        });
      })(tblRows[tr]);
    }

    // ── View toggle (hero toolbar, persisted) ──
    var viewBtns = slotEl.querySelectorAll('.sky-view-btn[data-view]');
    for (var vb = 0; vb < viewBtns.length; vb++) {
      (function (btn) {
        btn.addEventListener('click', function (ev) {
          ev.stopPropagation();
          var view = btn.getAttribute('data-view');
          for (var vbi = 0; vbi < viewBtns.length; vbi++) {
            var on = viewBtns[vbi] === btn;
            viewBtns[vbi].classList.toggle('active', on);
            viewBtns[vbi].setAttribute('aria-pressed', String(on));
          }
          _currentView = view;
          try { window.localStorage && window.localStorage.setItem(SKY_VIEW_KEY, view); } catch (_) {}
          var views = ['full', 'cards', 'table'];
          for (var vi = 0; vi < views.length; vi++) {
            var container = slotEl.querySelector('#sky-view-' + views[vi]);
            if (container) container.style.display = views[vi] === view ? '' : 'none';
          }
          if (view === 'cards') {
            var nowCard2 = slotEl.querySelector('.sky-hr-now');
            if (nowCard2) setTimeout(function () { nowCard2.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'center' }); }, 50);
          } else if (view === 'table') {
            var nowRow = slotEl.querySelector('.sky-tbl-row-now');
            if (nowRow) setTimeout(function () { nowRow.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); }, 50);
          }
        });
      })(viewBtns[vb]);
    }

    var elevWrap = slotEl.querySelector('#sky-elevation-wrap');
    if (elevWrap) {
      var elevationToggle = elevWrap.querySelector('#sky-elevation-toggle');
      var elevationChart = elevWrap.querySelector('#sky-elevation-chart');
      if (elevationToggle && elevationChart) {
        elevationToggle.addEventListener('click', function () {
          var collapsed = elevWrap.classList.toggle('collapsed');
          elevationToggle.setAttribute('aria-expanded', String(!collapsed));
          _setElevationCollapsed(collapsed);
        });
      }
      var cursor = elevWrap.querySelector('#sky-cursor');
      var tip = elevWrap.querySelector('#sky-cursor-tip');
      elevWrap.addEventListener('mousemove', function (ev) {
        var rect = elevWrap.getBoundingClientRect();
        var x = ev.clientX - rect.left;
        var pct = x / rect.width;
        var hour = pct * 24;
        var sky2 = _readSkyData();
        var riseH = _parseTimeToHours(sky2.sunrise) || 7.23;
        var setH = _parseTimeToHours(sky2.sunset) || 21.53;
        var elev = _elevationAt(hour, riseH, setH, 64);
        var hh = Math.floor(hour);
        var mm = Math.round((hour - hh) * 60);
        var timeStr = (hh < 10 ? '0' : '') + hh + ':' + (mm < 10 ? '0' : '') + mm;
        if (cursor) {
          cursor.style.left = x + 'px';
          cursor.style.opacity = '1';
        }
        if (tip) {
          tip.textContent = timeStr + ' · ' + elev + '°';
          tip.style.left = (x + 12) + 'px';
          tip.style.opacity = '1';
        }
      });
      elevWrap.addEventListener('mouseleave', function () {
        if (cursor) cursor.style.opacity = '0';
        if (tip) tip.style.opacity = '0';
      });
    }

    // Detail subpanel action buttons (data-action) — delegated document-level
    // listener; removed on unmount so subpanels never leave orphaned globals.
    if (!_skyDetailDocHandler) {
      _skyDetailDocHandler = _skyDetailAction;
      if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
        document.addEventListener('click', _skyDetailDocHandler);
      }
    }
  }

  var SkytimePanel = {
    mount: mount,
    unmount: function () {
      _locationUnsub();
      if (_setlocStop) { _setlocStop(); _setlocStop = null; }
      _hideHourlyTooltip();
      if (_skyDetailDocHandler && typeof document !== 'undefined') {
        document.removeEventListener('click', _skyDetailDocHandler);
        _skyDetailDocHandler = null;
      }
    },
    refresh: mount,
    getContent: function (props) { return _buildHtml(props); }
  };

  if (typeof window !== 'undefined') {
    window.SkytimePanel = SkytimePanel;

    window._openSkyGoogleCalendar = function (btn) {
      if (!btn) return;
      var name = btn.getAttribute('data-event-name') || 'Sky Event';
      var dateStr = btn.getAttribute('data-event-date');
      var dt = new Date(dateStr || Date.now());
      var yyyy = dt.getFullYear();
      var mm = String(dt.getMonth() + 1).padStart(2, '0');
      var dd = String(dt.getDate()).padStart(2, '0');
      var hh = String(dt.getHours()).padStart(2, '0');
      var mi = String(dt.getMinutes()).padStart(2, '0');
      var start = yyyy + mm + dd + 'T' + hh + mi + '00Z';
      var endH = String((dt.getHours() + 1) % 24).padStart(2, '0');
      var end = yyyy + mm + dd + 'T' + endH + mi + '00Z';
      var url = 'https://www.google.com/calendar/render?action=TEMPLATE&text=' + encodeURIComponent(name) + '&dates=' + start + '/' + end + '&details=' + encodeURIComponent('Sky event from Trip Dialed');
      window.open(url, '_blank', 'noopener');
    };

    window._planSkyTrip = function (btn) {
      if (!btn) return;
      var name = btn.getAttribute('data-event-name') || 'Sky Event';
      var eventDate = btn.getAttribute('data-event-date') || '';
      // Extract just the date portion (yyyy-mm-dd) from the ISO string
      var dateStr = eventDate ? eventDate.slice(0, 10) : '';
      var doPlan = function () {
        // Close any open sub-panel first
        if (window.globalRightInspector) {
          if (typeof window.globalRightInspector.closeSubPanel === 'function') {
            try { window.globalRightInspector.closeSubPanel(); } catch (_) {}
          }
          if (typeof window.globalRightInspector.close === 'function') {
            try { window.globalRightInspector.close(); } catch (_) {}
          }
        }
        // Navigate to Trip Designer with the event date as startDateOverride
        // (matching the Lunar Forecast's _planTripFromDate pattern)
        if (typeof window.globalShowToast === 'function') {
          var _skyTripMsg = ((typeof window !== 'undefined' && window.globalT && window.globalT('panel.skytime.settingUpTrip', 'Setting up trip for {name} — {date}…')) || 'Setting up trip for {name} — {date}…')
            .replace('{name}', _stripLeadEmoji(name || ((typeof window !== 'undefined' && window.globalT && window.globalT('panel.skytime.eventFallback', 'Sky Event')) || 'Sky Event')))
            .replace('{date}', dateStr || ((typeof window !== 'undefined' && window.globalT && window.globalT('widget.common.today', 'today')) || 'today'));
          window.globalShowToast(_skyTripMsg, 'info');
        }
        if (window.globalShellMode && typeof window.globalShellMode.set === 'function') {
          window.globalShellMode.set('designing');
          if (dateStr) {
            setTimeout(function () {
              var canvas = document.getElementById('shell-canvas');
              if (canvas && typeof window.globalMountTripDesignerView === 'function') {
                window.globalMountTripDesignerView(canvas, { startDateOverride: dateStr });
              }
            }, 50);
          }
        }
      };
      // Shared create-trip gate: confirm discard of an active trip first.
      if (typeof window.globalConfirmTripCreation === 'function') {
        window.globalConfirmTripCreation(doPlan);
      } else {
        doPlan();
      }
    };
  }
})();
