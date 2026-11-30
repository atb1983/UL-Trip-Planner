/**
 * LunarForecastPanel — P5.4 / P.1 PR-N — inspector-slot adapter for Lunar Forecast.
 * ===================================================================================
 *
 * Renders the moon forecast into the inspector slot, mirroring the dashboard
 * mockup's #sheet-lunar:
 *   - Condensed: hero moon phase card (large animated glyph, illumination, phase
 *     name, next full moon, dark-sky hint) + next-10-nights illumination strip
 *     + best dark-sky window pills.
 *   - Full: hero phase card + 30-day lunar cycle grid with hover animations +
 *     dark-sky callout cards.
 *
 * All values are derived from a synodic-month model via LunarUtils
 * (reference new moon 2024-01-11T11:57Z, period 29.53059 days).
 *
 * P.1: Removed auto-call to globalOpenLunarForecastInline. Content now renders
 * in the inspector slot using the CSS dual-pane pattern.
 * P0: Consolidated math into LunarUtils, removed inline CSS, fixed date sorting,
 *     added moonrise/moonset, replaced inline onmouseenter/onmouseleave.
 *
 * NO `import` statements — GAS include-pipeline gotcha.
 * Tests: src/shell/shell.tests.js, src/panels/panel-content.tests.js
 */

var LUNAR_FORECAST_PANEL_ID = 'lunar';
var LU = function () { return window.LunarUtils; };
var _lunarT = function (key, fallback) {
  try {
    return typeof window.globalT === 'function' ? window.globalT(key, fallback) : fallback;
  } catch (_) { return fallback; }
};var _lunarPhaseT = function (phase) {
  var key = 'lunar.phase.' + String(phase || '').toLowerCase().replace(/\s+/g, '-');
  return _lunarT(key, phase);
};

// ── Pagination state (60-day window, persisted) ────────────────────
var _lunarPageKey = 'lunar_page_offset';
var _lunarDaysKey = 'lunar_page_days';
var _lunarSelectedDayKey = 'lunar_selected_day';
var _setlocStop = null;  // stop() from the canonical location-picker opener
function _getLunarPageOffset() {
  try { return parseInt(localStorage.getItem(_lunarPageKey), 10) || 0; } catch (_) { return 0; }
}
function _setLunarPageOffset(v) {
  try { localStorage.setItem(_lunarPageKey, String(v)); } catch (_) {}
}
function _getLunarDays() {
  try { var v = parseInt(localStorage.getItem(_lunarDaysKey), 10); return (v === 28 || v === 60) ? v : 60; } catch (_) { return 60; }
}
function _setLunarDays(v) {
  try { localStorage.setItem(_lunarDaysKey, String(v)); } catch (_) {}
}
function _getLunarSelectedDay() {
  try {
    var v = parseInt(localStorage.getItem(_lunarSelectedDayKey), 10);
    return isNaN(v) ? 0 : Math.max(0, Math.min(60, v));
  } catch (_) { return 0; }
}
function _setLunarSelectedDay(v) {
  try { localStorage.setItem(_lunarSelectedDayKey, String(Math.max(0, Math.min(60, v)))); } catch (_) {}
}
function _stopSetlocPoll() {
  if (_setlocStop) { _setlocStop(); _setlocStop = null; }
}

function _esc(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;')
    .replace(/>/g, '&gt;').replace(/\"/g, '&quot;');
}

// PR-A11: JS-string-inside-HTML-attribute escaping. `_esc` alone cannot
// protect a single-quoted JS string in an onclick (it leaves `'` and `\`
// untouched, and a literal `&quot;` in the data would double-decode).
// Escape `&` first, then backslash + quote, then the attribute boundary.
function _escJsAttr(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;')
    .replace(/\\/g, '\\\\')
    .replace(/'/g, "\\'")
    .replace(/"/g, '&quot;');
}


function _lunarSvg(name, fallback) {
  var paths = {
    calendar: '<rect x="3" y="5" width="18" height="16" rx="2"></rect><path d="M16 3v4"></path><path d="M8 3v4"></path><path d="M3 10h18"></path>',
    compass: '<circle cx="12" cy="12" r="9"></circle><path d="m14.5 9.5-2 5-5 2 2-5 5-2z"></path>',
    moonUp: '<path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"></path><path d="M17 4v5"></path><path d="m15 6 2-2 2 2"></path>',
    moonDown: '<path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"></path><path d="M17 4v5"></path><path d="m15 7 2 2 2-2"></path>',
    eye: '<path d="M2 12s3.5-6 10-6 10 6 10 6-3.5 6-10 6-10-6-10-6z"></path><circle cx="12" cy="12" r="2.5"></circle>',
    book: '<path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"></path><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"></path>',
    link: '<path d="M10 13a5 5 0 0 0 7.1.2l2.8-2.8a5 5 0 0 0-7.1-7.1L11.2 4.9"></path><path d="M14 11a5 5 0 0 0-7.1-.2L4.1 13.6a5 5 0 0 0 7.1 7.1l1.6-1.6"></path>',
    rocket: '<path d="M14 4c2.5 1 4.5 3 5.5 5.5L13 16l-5-5L14 4z"></path><path d="M9 15l-3 3"></path><path d="M7 13l-2 2"></path><path d="M11 17l-2 2"></path>',
    anchor: '<circle cx="12" cy="5" r="2"></circle><path d="M12 7v13"></path><path d="M5 12H2a10 10 0 0 0 20 0h-3"></path>',
    search: '<circle cx="11" cy="11" r="6.5"></circle><path d="m16 16 4 4"></path>',
    grid: '<rect x="3" y="3" width="7" height="7" rx="1.5"></rect><rect x="14" y="3" width="7" height="7" rx="1.5"></rect><rect x="3" y="14" width="7" height="7" rx="1.5"></rect><rect x="14" y="14" width="7" height="7" rx="1.5"></rect>',
    table: '<rect x="3" y="4" width="18" height="16" rx="2"></rect><path d="M3 9h18"></path><path d="M3 14h18"></path><path d="M9 4v16"></path>',
    expand: '<path d="M8 3H5a2 2 0 0 0-2 2v3"></path><path d="M16 3h3a2 2 0 0 1 2 2v3"></path><path d="M8 21H5a2 2 0 0 1-2-2v-3"></path><path d="M16 21h3a2 2 0 0 0 2-2v-3"></path>',
    pin: '<path d="M12 21s6-5.3 6-10a6 6 0 1 0-12 0c0 4.7 6 10 6 10z"></path><circle cx="12" cy="11" r="2"></circle>'
  };
  var p = paths[name];
  if (!p) return fallback || '';
  return '<svg class="ul-ico-svg lunar-svg lunar-svg-' + name + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">' + p + '</svg>';
}


// ── Home location helpers ─────────────────────────────────────────────
function _readHomeLocation() {
  var loc = window.globalLocationStore && typeof window.globalLocationStore.getHomeLocationFlat === 'function'
    ? window.globalLocationStore.getHomeLocationFlat()
    : null;
  return loc || { name: '', lat: null, lon: null };
}
function _hasHomeLocation() {
  var h = _readHomeLocation();
  return h.lat != null && h.lon != null;
}

/**
 * Build the panel body HTML string. Extracted from mount() so `getContent()`
 * can return the same markup without mutating any DOM node.
 * @param {object} [props]
 * @returns {string} HTML markup
 */
function _lunarForecastPanelBuildBodyHtml(props) {
  var L = LU();
  if (!L) return '<div class="sheet-condensed"><div class="panel-condensed"><div class="panel-condensed-title">🌙 ' + _esc(_lunarT('lunar.forecast', 'Lunar Forecast')) + '</div><div class="panel-condensed-sub">' + _esc(_lunarT('lunar.dataUnavailable', 'Lunar data unavailable')) + '</div></div></div>';

  var now = Date.now();
  // User request: with a base location set, moonrise/moonset hours shift to
  // the base location's approximate timezone (LunarUtils longitude option);
  // the status line also reflects where the data is for. The illumination
  // phase itself is location-independent.
  var home = _readHomeLocation();
  var hasHome = home.lat != null && home.lon != null;
  var riseSetOpts = hasHome ? { longitude: home.lon } : undefined;
  var frac = L.lunarFrac(now);
  var illum = L.lunarIllum(frac);
  var phase = _lunarPhaseT(L.lunarPhaseName(frac));
  var glyph = L.lunarGlyph(frac);
  var nextFull = L.lunarNextFullMoon();
  var newMoons = L.lunarNextNewMoons(2);
  var hint = L.lunarHint(illum);
  var sq = L.stargazingLabel(illum);
  var selectedDay = _getLunarSelectedDay();
  var selectedDate = new Date(now + selectedDay * 86400000);
  var selectedFrac = L.lunarFrac(selectedDate.getTime());
  var selectedIllum = L.lunarIllum(selectedFrac);
  var selectedPhase = _lunarPhaseT(L.lunarPhaseName(selectedFrac));
  var selectedGlyph = L.lunarGlyph(selectedFrac);
  var selectedRs = typeof L.lunarRiseSetForDate === 'function'
    ? L.lunarRiseSetForDate(selectedDate.getTime(), riseSetOpts)
    : L.lunarRiseSet(selectedFrac, riseSetOpts);
  var selectedDateLabel = selectedDay === 0 ? _lunarT('lunar.today', 'Today') : L.lunarDateLabel(selectedDate);

  function heroPhaseCard(showCalendar, planMoonTs, idSuffix) {
    showCalendar = typeof showCalendar !== 'undefined' ? showCalendar : false;
    // Condensed hero shows TODAY's moon only, with no day nav. Full hero keeps
    // the selected-day nav so users can browse days.
    var condensed = !showCalendar;
    // Both the condensed and full heroes render a day nav (‹ today ›). They
    // must use DIFFERENT ids — the shared #lunar-day-next id made the mount
    // wiring bind the click handler to the first (hidden condensed) button,
    // leaving the visible full-view button dead (user report 2026-08).
    idSuffix = idSuffix || '';
    var heroDay = condensed ? 0 : selectedDay;
    var heroFrac = condensed ? frac : selectedFrac;
    var heroIllum = condensed ? illum : selectedIllum;
    var heroPhase = condensed ? phase : selectedPhase;
    var heroGlyph = condensed ? glyph : selectedGlyph;
    var heroRs = condensed
      ? (typeof L.lunarRiseSetForDate === 'function' ? L.lunarRiseSetForDate(now, riseSetOpts) : L.lunarRiseSet(frac, riseSetOpts))
      : selectedRs;
    var heroDateLabel = condensed ? _lunarT('lunar.today', 'Today') : selectedDateLabel;
    var planTripBtn = showCalendar && planMoonTs
      ? '<button type="button" class="lunar-plan-btn lunar-plan-trip" data-newmoon="' + planMoonTs + '" aria-label="' + _esc(_lunarT('lunar.planTripAria', 'Plan a trip during this dark-sky window')) + '"><span class="lunar-btn-ico" aria-hidden="true">' + _lunarSvg('compass','🧭') + '</span> ' + _esc(_lunarT('lunar.planTrip', 'Plan Trip')) + '</button>'
      : '';
    var heroSearch = showCalendar
      ? '<span class="lunar-hero-search">'
        + '<span class="lunar-search-icon" aria-hidden="true">' + _lunarSvg('search','🔍') + '</span>'
        + '<input type="text" id="lunar-panel-search" placeholder="' + _lunarT('lunar.searchPlaceholder', 'Filter by date or phase name…') + '" aria-label="' + _lunarT('lunar.searchAria', 'Filter lunar forecast') + '" class="search-input-canonical" />'
        + '</span>'
      : '';
    var overflowBtn = showCalendar
      ? '<div class="lunar-hero-overflow-wrap panel-overflow-wrap" id="lunar-overflow-wrap">'
        + '<button class="panel-btn panel-btn-ghost panel-btn-sm panel-overflow-btn" id="lunar-overflow-btn" type="button" aria-haspopup="true" aria-expanded="false" aria-label="' + _lunarT('lunar.moreOptions', 'More options') + '">⋯</button>'
        + '<div class="panel-overflow-popover" id="lunar-overflow-popover" hidden role="menu">'
        + '<div class="panel-overflow-section"><div class="panel-overflow-section-label">' + _lunarT('lunar.view', 'View') + '</div><div class="panel-overflow-row">'
        + '<button class="panel-overflow-chk active" data-view="grid" type="button" role="menuitem"><span class="lunar-menu-ico" aria-hidden="true">' + _lunarSvg('grid','') + '</span> ' + _esc(_lunarT('lunar.grid', 'Grid')) + '</button>'
        + '<button class="panel-overflow-chk" data-view="table" type="button" role="menuitem"><span class="lunar-menu-ico" aria-hidden="true">' + _lunarSvg('table','') + '</span> ' + _esc(_lunarT('lunar.table', 'Table')) + '</button>'
        + '</div></div>'
        + '<div class="panel-overflow-section"><div class="panel-overflow-section-label">' + _lunarT('lunar.days', 'Days') + '</div><div class="panel-overflow-row">'
        + '<button class="panel-overflow-chk' + (_getLunarDays() === 28 ? ' active' : '') + '" data-days="28" type="button" role="menuitem"><span class="lunar-menu-ico" aria-hidden="true">' + _lunarSvg('calendar','') + '</span> 28 ' + _esc(_lunarT('lunar.daysLabel', 'Days')) + '</button>'
        + '<button class="panel-overflow-chk' + (_getLunarDays() === 60 ? ' active' : '') + '" data-days="60" type="button" role="menuitem"><span class="lunar-menu-ico" aria-hidden="true">' + _lunarSvg('calendar','') + '</span> 60 ' + _esc(_lunarT('lunar.daysLabel', 'Days')) + '</button>'
        + '</div></div>'
        + '<div class="panel-overflow-section"><div class="panel-overflow-section-label">' + _lunarT('lunar.calendarSection', 'Calendar') + '</div>'
        + '<button type="button" class="panel-overflow-action lunar-cal-ev-btn" role="menuitem" aria-label="' + _esc(_lunarT('lunar.exportCalendarAria', 'Export dark-sky windows as .ics calendar file')) + '"><span class="lunar-menu-ico" aria-hidden="true">' + _lunarSvg('calendar','') + '</span> ' + _esc(_lunarT('lunar.addAllCalendar', 'Export All Events to Calendar')) + '</button>'
        + '</div></div></div>'
      : '';
    // Home base CTA (canonical pattern — matches FavouritesPanel + DiscoveryPanel)
    var home = _readHomeLocation();
    var hasHome = home.lat != null && home.lon != null;
    var homeCTA = showCalendar
      ? '<div class="lunar-hero-home' + (hasHome ? '' : ' lunar-hero-home-unset') + '" id="lunar-hero-home" role="button" tabindex="0" aria-label="' + (hasHome ? _lunarT('lunar.changeHomeBase', 'Change home base') + ': ' + (home.name || '') : _lunarT('lunar.setHomeBase', 'Set home base')) + '">'
        + '<div class="lunar-hero-home-label">' + _lunarT('lunar.homeBase', 'Home Base') + '</div>'
        + '<b class="lunar-hero-home-val">' + (hasHome
          ? _esc(home.name || ((typeof home.lat === 'number' && typeof home.lon === 'number')
              ? home.lat.toFixed(2) + ', ' + home.lon.toFixed(2) : ''))
          : _lunarT('lunar.setHomeArrow', 'Set home →')) + '</b>'
      + '</div>'
      : '';
    // Count dark-sky nights (illumination ≤ 20%) across the current view range.
    var darkSkyCount = 0;
    for (var dsI = pageOffset; dsI < pageOffset + lunarDays; dsI++) {
      if (L.lunarIllum(L.lunarFrac(new Date(now + dsI * 86400000).getTime())) <= 20) darkSkyCount++;
    }
    var dayNav = condensed ? '' : (' <span class="lunar-nav-inline">'
      + '<button class="lunar-nav-btn" id="lunar-day-prev' + idSuffix + '" type="button" aria-label="' + _esc(_lunarT('lunar.prevDayAria', 'Previous lunar day')) + '"' + (heroDay <= 0 ? ' disabled' : '') + '>‹</button>'
      + '<span class="lunar-hero-day-label">' + heroDateLabel + '</span>'
      + '<button class="lunar-nav-btn" id="lunar-day-next' + idSuffix + '" type="button" aria-label="' + _esc(_lunarT('lunar.nextDayAria', 'Next lunar day')) + '">›</button>'
      + '</span>');
    // Gallery-style hero (mirrors WidgetsPanel .wg-hero): a top row with
    // glyph + phase text + home CTA + ⋯ menu, then the stats row and the
    // actions row span the FULL hero width — so the text column never gets
    // squeezed by the right-side furniture at inspector widths.
    return '<div class="lunar-hero panel-hero-tinted panel-hero-tint--indigo">'
      + '<div class="lunar-hero-top">'
      + '<div class="lunar-hero-glyph" aria-hidden="true">' + heroGlyph + '</div>'
      + '<div class="pp-flex-1">'
      + '<div class="lunar-hero-phase">' + _esc(heroPhase) + dayNav + '</div>'
      + '<div class="lunar-hero-illum">' + heroIllum + '% ' + _lunarT('lunar.illuminated', 'Illuminated') + '</div>'
      + '<div class="lunar-hero-meta">'
      + '<span class="lunar-hero-hint">' + _esc(_lunarT('lunar.hint.' + (heroIllum >= 60 ? 'bright' : heroIllum <= 20 ? 'dark' : 'partial'), L.lunarHint(heroIllum))) + '</span>'
      + '</div>'
      + '</div>'
      + homeCTA
      + overflowBtn
      + '</div>'
      + ((showCalendar) ? ('<div class="lunar-hero-summary">'
      + '<div class="lunar-hero-stats">'
      + '<span class="lunar-hero-stat lunar-hero-rise-set"><span class="lunar-rise-icon" aria-hidden="true">' + _lunarSvg('moonUp','🌙↑') + '</span> <span><b>' + _esc(_lunarT('lunar.moonrise', 'Moonrise')) + '</b> ' + _esc(selectedRs.moonrise) + '</span><span class="lunar-set-icon" aria-hidden="true">' + _lunarSvg('moonDown','🌙↓') + '</span> <span><b>' + _esc(_lunarT('lunar.moonset', 'Moonset')) + '</b> ' + _esc(selectedRs.moonset) + '</span></span>'
      + '</div>'
      + '<div class="lunar-hero-plan" aria-label="' + _esc(_lunarT('lunar.tripPlanningAria', 'Trip planning')) + '">' + heroSearch + planTripBtn + '</div>'
      + '</div>') : '')
      + '</div>';
  }

  function illumStrip(days, startDay) {
    startDay = typeof startDay === 'number' ? startDay : 0;
    var s = '<div class="lunar-grid">';
    for (var i = startDay; i < startDay + days; i++) {
      var d = new Date(now + i * 86400000);
      var cellIdx = i - startDay;
      var f = L.lunarFrac(d.getTime());
      var il = L.lunarIllum(f);
      var gl = L.lunarGlyph(f);
      var pname = _lunarPhaseT(L.lunarPhaseName(f));
      var isNew = L.lunarCellClass(f) === 'new';
      var isFull = L.lunarCellClass(f) === 'full';
      var cellBg = isNew ? 'linear-gradient(135deg,rgba(15,23,42,0.9),rgba(30,41,59,0.7))' : (isFull ? 'linear-gradient(135deg,rgba(226,232,240,0.2),rgba(203,213,225,0.15))' : L.lunarCellBg(il));
      var borderColor = isNew ? 'rgba(6,182,212,0.35)' : (isFull ? 'rgba(226,232,240,0.3)' : 'rgba(255,255,255,0.08)');
      var txtColor = (il > 55 || isFull) ? 'var(--lunar-text-dark)' : 'var(--lunar-text-light)';
      var todayClass = (cellIdx === 0 && startDay === 0) ? ' lunar-cell-today' : '';
      var cellSq = L.stargazingLabel(il);
      // Stargazing "darkness" meter: height/opacity grow as illumination
      // DROPS, so size, opacity and the quality color all agree (audit fix —
      // the bar used to grow with illumination, inverting the stargazing
      // meaning: bright moon = tall bar). The moon glyph already shows
      // illumination, so the bar is the dark-sky quality signal.
      var barH = Math.max(3, ((100 - il) / 100) * 10);
      var barOp = 0.4 + ((100 - il) / 100) * 0.6;
      s += '<div class="lunar-cell lunar-night-clickable ' + L.lunarCellClass(f) + todayClass + '" data-night-idx="' + i + '" data-phase="' + L.lunarCellClass(f) + '" title="' + L.lunarDateLabel(d) + ' · ' + pname + ' · ' + il + '% · Stargazing: ' + cellSq.label + '" '
        + 'style="background:' + cellBg + ';border:1px solid ' + borderColor + ';color:' + txtColor + ';animation:fadeInUp 0.4s ease-out backwards;animation-delay:' + (cellIdx * 25) + 'ms;" '
        + 'aria-label="' + L.lunarDateLabel(d) + ' ' + pname + ' ' + il + '% Stargazing ' + cellSq.label + '" tabindex="0" role="gridcell">'
        + '<span class="lunar-cell-glyph">' + gl + '</span>'
        + '<span class="lunar-sq-dot" style="background:' + cellSq.color + '" title="' + cellSq.label + '"></span>'
        + '<span class="lunar-cell-day">' + _esc(L.lunarDateLabel(d)) + '</span>'
        + '<div class="lunar-cell-bar" style="height:' + barH + 'px;opacity:' + barOp + ';background:' + cellSq.color + '"></div>'
        + '</div>';
    }
    s += '</div>';
    return s;
  }

  var lunarDays = _getLunarDays();
  var pageOffset = (props && typeof props.pageOffset === 'number') ? props.pageOffset : _getLunarPageOffset();

  // Keep a deterministic page offset for the 28/60-day menu. The hero day
  // selector is intentionally independent and always reflects the selected
  // forecast date.
  if (pageOffset < 0) pageOffset = 0;

  var statusMsg = hasHome
    ? _lunarT('lunar.offlineStatusLoc', 'Phase data calculated locally; times shown for {name}.')
        .replace('{name}', home.name || _lunarT('lunar.baseLocation', 'your base location'))
    : _lunarT('lunar.offlineStatus', 'Phase data is calculated locally; times use this device timezone.');
  var statusHtml = '<div class="panel-data-status lunar-data-status" role="status" aria-live="polite">' + _esc(statusMsg) + '</div>';

  // ── Condensed view ──
  // Layout lives in .lunar-sheet-condensed (CSS), NOT inline — an inline
  // display:flex would beat the shell's fullscreen rule
  // (.rail-sheet-wrapper.fullscreen .sheet-condensed { display:none })
  // and show BOTH panes when the panel is expanded.
  var html = '<div class="sheet-condensed lunar-sheet-condensed">';

  html += statusHtml;
  html += heroPhaseCard();

  html += '<div><div class="lunar-section-title"><span>' + _lunarT('lunar.next10Nights', 'Next 10 Nights') + '</span></div>'
    + illumStrip(10) + '</div>';

  html += '<div><div class="lunar-section-title"><span>' + _lunarT('lunar.darkSkyWindows', 'Dark-Sky Windows') + '</span></div>'
    + '<div style="display:flex;gap:8px;flex-wrap:wrap;">'+ '<div class="lunar-dark-sky-card lunar-dark-sky-card-clickable" data-newmoon="' + newMoons[0].getTime() + '" style="flex:1;min-width:140px;animation-delay:0.1s">'
    + '<div class="lunar-dark-sky-label">🌑 ' + _lunarT('lunar.newMoon', 'New Moon') + '</div>'
    + '<div class="lunar-dark-sky-range">' + L.lunarWindowLabel(newMoons[0]) + '</div>'
    + '<div class="lunar-dark-sky-desc">' + _lunarT('lunar.twoNightWindow', '±2 night dark-sky window') + '</div>'
    + '</div>'
    + '<div class="lunar-dark-sky-card lunar-dark-sky-card-clickable" data-newmoon="' + newMoons[1].getTime() + '" style="flex:1;min-width:140px;animation-delay:0.2s">'
    + '<div class="lunar-dark-sky-label">🌑 ' + _lunarT('lunar.newMoon', 'New Moon') + '</div>'
    + '<div class="lunar-dark-sky-range">' + L.lunarWindowLabel(newMoons[1]) + '</div>'
    + '<div class="lunar-dark-sky-desc">' + _lunarT('lunar.twoNightWindow', '±2 night dark-sky window') + '</div>'
    + '</div>'
    + '</div></div>';

  html += '<button type="button" class="panel-open-full-btn" id="lunar-panel-open-full"><span class="lunar-menu-ico" aria-hidden="true">' + _lunarSvg('expand','⛶') + '</span> '
    + _esc(_lunarT('lunar.openFullForecast', 'Open Full {n}-Day Forecast').replace('{n}', String(lunarDays)))
    + '</button>'
    + '</div>';

  // ── Full-only view ──
  html += '<div class="sheet-full-only lunar-full-view">';
  html += statusHtml;

  // Hero phase card (above toolbar — canonical order)
  html += heroPhaseCard(true, newMoons.length > 0 ? newMoons[0].getTime() : null, 'Full');

  // Location warning chip (only shown when no home base is set)
  if (!_hasHomeLocation()) {
    html += '<div class="lunar-loc-warning" id="lunar-loc-warning" role="status"><span class="lunar-warn-ico" aria-hidden="true">' + _lunarSvg('pin','📍') + '</span> <span>' + _esc(_lunarT('lunar.setHomeAccuracy', 'Set your home base for accurate moonrise/moonset times')) + '</span></div>';
  }

  // Search moved into hero (left of Plan Trip).

  // Stat pills row — a focus/anchor trio. Current phase leads; the new/full
  // pills are filter shortcuts (their dates live in the hero meta line and
  // the trailing dark-sky cards, so no date is repeated here).
  html += '<div class="lunar-stat-grid">'
    + '<div class="lunar-stat-pill lunar-stat-pill-clickable" data-phase="all" tabindex="0" role="button" aria-label="' + _lunarT('lunar.showCurrent', 'Show current phase') + '"><div class="lunar-stat-icon">✨</div><div><div class="lunar-stat-label">' + _lunarT('lunar.currentPhase', 'Current Phase') + '</div><div class="lunar-stat-value">' + _esc(phase) + '</div></div></div>'
    + '<div class="lunar-stat-pill lunar-stat-pill-clickable" data-phase="new" tabindex="0" role="button" aria-label="' + _lunarT('lunar.showNew', 'Show new moon nights') + '"><div class="lunar-stat-icon">🌑</div><div><div class="lunar-stat-label">' + _lunarT('lunar.nextNewMoon', 'Next New Moon') + '</div></div></div>'
    + '<div class="lunar-stat-pill lunar-stat-pill-clickable" data-phase="full" tabindex="0" role="button" aria-label="' + _lunarT('lunar.showFull', 'Show full moon nights') + '"><div class="lunar-stat-icon">🌕</div><div><div class="lunar-stat-label">' + _lunarT('lunar.nextFullMoonLabel', 'Next Full Moon') + '</div></div></div>'
    + '</div>';

  // Filter chips — all 8 phase groups
  html += '<div class="lunar-filters">'
    + '<button class="chip lunar-filter-btn active" data-phase="all">🌑 ' + _lunarT('lunar.allNights', 'All') + ' ' + lunarDays + '</button>'
    + '<button class="chip lunar-filter-btn" data-phase="new">🌑 ' + _lunarT('lunar.phase.new-moon', 'New Moon') + '</button>'
    + '<button class="chip lunar-filter-btn" data-phase="wax-cres">🌒 ' + _lunarT('lunar.phase.waxing-crescent', 'Waxing Crescent').replace('Waxing Crescent','Wax Cres') + '</button>'
    + '<button class="chip lunar-filter-btn" data-phase="first-q">🌓 ' + _lunarT('lunar.phase.first-quarter', 'First Quarter').replace('First Quarter','First Qtr') + '</button>'
    + '<button class="chip lunar-filter-btn" data-phase="wax-gib">🌔 ' + _lunarT('lunar.phase.waxing-gibbous', 'Waxing Gibbous').replace('Waxing Gibbous','Wax Gibb') + '</button>'
    + '<button class="chip lunar-filter-btn" data-phase="full">🌕 ' + _lunarT('lunar.phase.full-moon', 'Full Moon') + '</button>'
    + '<button class="chip lunar-filter-btn" data-phase="wan-gib">🌖 ' + _lunarT('lunar.phase.waning-gibbous', 'Waning Gibbous').replace('Waning Gibbous','Wan Gibb') + '</button>'
    + '<button class="chip lunar-filter-btn" data-phase="last-q">🌗 ' + _lunarT('lunar.phase.last-quarter', 'Last Quarter').replace('Last Quarter','Last Qtr') + '</button>'
    + '<button class="chip lunar-filter-btn" data-phase="wan-cres">🌘 ' + _lunarT('lunar.phase.waning-crescent', 'Waning Crescent').replace('Waning Crescent','Wan Cres') + '</button>'
    + '</div>';

  // Grid
  html += '<div id="lunar-view-grid-container" style="display:block;margin-bottom:16px;">'
    + '<div class="lunar-section-title"><span>' + lunarDays + ' ' + _esc(_lunarT('lunar.dayCycle', '-Day Lunar Cycle')) + '</span></div>'      + '<div role="grid" aria-label="' + _esc(_lunarT('lunar.cycleGridAria', '{n}-day lunar cycle').replace('{n}', String(lunarDays))) + '">' + illumStrip(lunarDays, pageOffset) + '</div>'
    + '</div>';

  // Table
  html += '<div class="lunar-table-wrap" id="lunar-view-table-container">'
    + '<table class="lunar-table">'
    + '<thead>'
    + '<tr><th class="lunar-th-icon"></th>'
    + '<th class="lunar-sort-th pp-pad10" data-sort="date" aria-sort="none">Date ⇅</th>'
    + '<th class="lunar-sort-th pp-pad10" data-sort="phase" aria-sort="none">' + _lunarT('lunar.phaseName', 'Phase Name') + ' ⇅</th>'
    + '<th class="lunar-sort-th pp-pad10" data-sort="illum" aria-sort="none">' + _lunarT('lunar.illumination', 'Illumination') + ' ⇅</th>'
    + '<th class="lunar-sort-th pp-pad10" data-sort="vis" aria-sort="none">' + _lunarT('lunar.visibility', 'Visibility') + ' ⇅</th>'
    + '<th class="lunar-th-action">' + _lunarT('lunar.action', 'Action') + '</th></tr>'
    + '</thead><tbody>';
  for (var k = pageOffset; k < pageOffset + lunarDays; k++) {
    var td = new Date(now + k * 86400000);
    var tf = L.lunarFrac(td.getTime());
    var til = L.lunarIllum(tf);
    var tgl = L.lunarGlyph(tf);
    var tpname = L.lunarPhaseName(tf);
    var trat = til <= 20 ? '🌌 Ideal Stargazing' : (til >= 70 ? '🌕 Bright Moonlight' : '🌓 Moderate Sky');
    var epochMs = td.getTime();
    // Today anchor in table view (grid equivalent: .lunar-cell-today). k === 0
    // is today by construction — day indices are offsets from `now`.
    var tblToday = (k === 0) ? ' lunar-table-row-today' : '';
    html += '<tr class="lunar-night-clickable lunar-table-row ' + L.lunarCellClass(tf) + tblToday + '" data-night-idx="' + k + '" data-phase="' + L.lunarCellClass(tf) + '">'
      + '<td class="lunar-td-icon">' + tgl + '</td>'
      + '<td class="lunar-td-date" data-epoch-ms="' + epochMs + '">' + L.lunarDateLabel(td) + '</td>'
      + '<td class="lunar-td-phase">' + tpname + '</td>'
      + '<td class="lunar-td-illum">' + til + '%</td>'
      + '<td class="lunar-td-vis ' + (til <= 20 ? 'lunar-td-vis-ideal' : '') + '">' + trat + '</td>'
      + '<td class="lunar-td-action"><button type="button" class="lunar-inspect-btn">' + _lunarT('lunar.inspect', 'Inspect') + '</button></td>'
      + '</tr>';
  }
  html += '</tbody></table></div>';

  // Dark-sky callout
  html += '<div style="margin-top:10px;display:flex;gap:8px;flex-wrap:wrap;">'
    + '<div class="lunar-dark-sky-card lunar-dark-sky-card-clickable" data-newmoon="' + newMoons[0].getTime() + '" style="flex:1;min-width:180px;animation-delay:0.1s">'
    + '<div class="lunar-dark-sky-head"><span class="lunar-dark-sky-label">🌑 ' + _lunarT('lunar.upcomingDarkSky', 'Upcoming Dark-Sky Window') + '</span><span class="lunar-dark-sky-range">' + L.lunarWindowLabel(newMoons[0]) + '</span></div>'
    + '<div class="lunar-dark-sky-foot"><span class="lunar-dark-sky-desc">' + _lunarT('lunar.newMoonWindow', 'New moon ±2 nights — best for stargazing') + '</span><button type="button" class="lunar-plan-btn lunar-plan-trip" data-newmoon="' + newMoons[0].getTime() + '"><span class="lunar-btn-ico" aria-hidden="true">' + _lunarSvg('compass','🧭') + '</span> ' + _esc(_lunarT('lunar.planTrip', 'Plan Trip')) + '</button></div>'
    + '</div>'
    + '</div>';

  html += '</div>';
  return html;
}

/** Open detail subpanel overlay for a selected lunar night. */
function _openLunarNightDetail(nightIndex) {
  var L = LU();
  if (!L) return;
  var now = Date.now();
  var d = new Date(now + nightIndex * 86400000);
  var f = L.lunarFrac(d.getTime());
  var illum = L.lunarIllum(f);
  var phase = _lunarPhaseT(L.lunarPhaseName(f));
  var glyph = L.lunarGlyph(f);
  var dateStr = L.lunarDateLabel(d);
  var nextFull = L.lunarNextFullMoon();
  var hint = L.lunarHint(illum);
  var home = _readHomeLocation();
  var hasHome = home.lat != null && home.lon != null;
  var riseSetOpts = hasHome ? { longitude: home.lon } : undefined;
  var rs = typeof L.lunarRiseSetForDate === 'function'
    ? L.lunarRiseSetForDate(d.getTime(), riseSetOpts)
    : L.lunarRiseSet(f, riseSetOpts);
  var sq = L.stargazingLabel(illum);

  // Compute yyyy-mm-dd for plan trip button
  var pYy = d.getFullYear();
  var pMm = String(d.getMonth() + 1).padStart(2, '0');
  var pDd = String(d.getDate()).padStart(2, '0');
  var planDateStr = pYy + '-' + pMm + '-' + pDd;

  var circumference = 2 * Math.PI * 24;
  var dashOffset = circumference - (illum / 100) * circumference;
  var detailHtml = '<div class="lunar-detail-wrapper" role="dialog" aria-modal="true" aria-label="' + _esc(phase + ' (' + dateStr + ')') + '">'
    + '<div class="lunar-detail-hero">'
      + '<div class="lunar-detail-glyph" aria-hidden="true">' + glyph + '</div>'
      + '<div class="lunar-detail-heading">'
        + '<div class="lunar-detail-phase">' + _esc(phase) + '</div>'
        + '<div class="lunar-detail-illum">' + illum + '% ' + _lunarT('lunar.illuminated', 'Illuminated') + '</div>'
        + '<div class="lunar-detail-meta"><span class="lunar-detail-meta-ico" aria-hidden="true">' + _lunarSvg('calendar','📅') + '</span> ' + _esc(dateStr) + '</div>'
        + '<div class="lunar-detail-hint">' + _esc(_lunarT('lunar.hint.' + (illum >= 60 ? 'bright' : illum <= 20 ? 'dark' : 'partial'), hint)) + '</div>'
      + '</div>'
      + '<div class="lunar-detail-ring" role="img" aria-label="' + illum + '% ' + _lunarT('lunar.illuminated', 'illuminated') + '">'
        + '<svg viewBox="0 0 56 56">'
          + '<circle cx="28" cy="28" r="24" fill="none" stroke="rgba(255,255,255,0.08)" stroke-width="4"/>'
          + '<circle cx="28" cy="28" r="24" fill="none" stroke="var(--accent,#06b6d4)" stroke-width="4" stroke-linecap="round" stroke-dasharray="' + circumference + '" stroke-dashoffset="' + dashOffset + '" style="transition:stroke-dashoffset 1s ease-out"/>'
        + '</svg>'
        + '<div class="lunar-detail-ring-value">' + illum + '%</div>'
      + '</div>'
    + '</div>'
    + '<div class="lunar-detail-content">'
      + '<div class="lunar-detail-section"><div class="lunar-detail-section-title">' + _lunarT('lunar.detailConditions', 'Conditions') + '</div>'
        + '<div class="lunar-detail-kv"><span class="lunar-detail-k">' + _lunarT('lunar.visibilityTrail', 'Visibility & Trail Lighting') + '</span><span class="lunar-detail-v">' + (illum >= 60 ? _lunarT('lunar.brightTrail', 'Bright lunar illumination. Minimal headlamp required on open trails.') : _lunarT('lunar.lowTrail', 'Low illumination. Full headlamp required for safe navigation.')) + '</span></div>'
        + '<div class="lunar-detail-kv"><span class="lunar-detail-k">' + _lunarT('lunar.astroRating', 'Astrophotography Rating') + '</span><span class="lunar-detail-v"><span style="color:' + sq.color + ';font-weight:700;">' + _esc(sq.label) + '</span> ' + (illum <= 20 ? _lunarT('lunar.darkSkySuitability', '(Bortle 1–4 dark sky suitability)') : _lunarT('lunar.moonGlare', '(Moon glare washes out faint nebulae)')) + '</span></div>'
      + '</div>'
      + '<div class="lunar-detail-section"><div class="lunar-detail-section-title">' + _lunarT('lunar.detailTimes', 'Times') + '</div>'
        + '<div class="lunar-detail-times">'
          + '<div class="lunar-detail-time"><span class="lunar-detail-k"><span class="lunar-rise-icon" aria-hidden="true">' + _lunarSvg('moonUp','🌙↑') + '</span> ' + _lunarT('lunar.moonrise', 'Moonrise') + '</span><span class="lunar-detail-v">' + _esc(rs.moonrise) + '</span></div>'
          + '<div class="lunar-detail-time"><span class="lunar-detail-k"><span class="lunar-set-icon" aria-hidden="true">' + _lunarSvg('moonDown','🌙↓') + '</span> ' + _lunarT('lunar.moonset', 'Moonset') + '</span><span class="lunar-detail-v">' + _esc(rs.moonset) + '</span></div>'
          + '<div class="lunar-detail-time"><span class="lunar-detail-k"><span class="lunar-detail-k-ico" aria-hidden="true">' + _lunarSvg('eye','👁️') + '</span> ' + _lunarT('lunar.peakViewingTime', 'Peak Viewing Time') + '</span><span class="lunar-detail-v">' + _esc(L.lunarTransitTime(f)) + ' <span class="lunar-detail-muted">(' + _lunarT('lunar.moonHighest', 'moon highest in sky') + ')</span></span></div>'
        + '</div>'
        + '<div class="lunar-detail-note">' + _lunarT('lunar.nextFullMoon', 'Next full moon') + ' · ' + _esc(L.lunarDateLabel(nextFull)) + '</div>'
      + '</div>'
    + '</div>'
    + '<div class="lunar-detail-footer">'
      + '<div class="lunar-detail-actions">'
        + '<button type="button" class="panel-btn panel-btn-ghost panel-btn-sm" onclick="_exportLunarICS(new Date(' + d.getTime() + '), \'' + _escJsAttr(phase + ' · ' + dateStr) + '\', \'' + _escJsAttr(hint) + '\')"><span class="lunar-btn-ico" aria-hidden="true">' + _lunarSvg('calendar','📅') + '</span> ' + _esc(_lunarT('lunar.calendar', 'Calendar')) + '</button>'
        + '<button type="button" class="panel-btn panel-btn-primary panel-btn-sm" onclick="_planTripFromDate(\'' + planDateStr + '\')"><span class="lunar-btn-ico" aria-hidden="true">' + _lunarSvg('compass','🧭') + '</span> ' + _esc(_lunarT('lunar.planTrip', 'Plan Trip')) + '</button>'
      + '</div>' 
      + '<div class="lunar-resources">'
        + '<button class="lunar-resources-toggle" type="button" aria-expanded="false"><span class="lunar-btn-ico" aria-hidden="true">' + _lunarSvg('book','📚') + '</span> ' + _esc(_lunarT('lunar.learnMore', 'Learn more about moon phases')) + '</button>'
        + '<div class="lunar-resources-list" hidden>'
          + '<a href="https://en.wikipedia.org/wiki/Lunar_phase" target="_blank" rel="noopener" class="lunar-resource-link"><span class="lunar-resource-ico" aria-hidden="true">' + _lunarSvg('book','📖') + '</span> Wikipedia — Lunar Phase</a>'
          + '<a href="https://moon.nasa.gov/" target="_blank" rel="noopener" class="lunar-resource-link"><span class="lunar-resource-ico" aria-hidden="true">' + _lunarSvg('rocket','🚀') + '</span> NASA — Moon Facts</a>'
          + '<a href="https://www.timeanddate.com/moon/phases/" target="_blank" rel="noopener" class="lunar-resource-link"><span class="lunar-resource-ico" aria-hidden="true">' + _lunarSvg('calendar','📅') + '</span> Time &amp; Date — Moon Calendar</a>'
          + '<a href="https://aa.usno.navy.mil/moon" target="_blank" rel="noopener" class="lunar-resource-link"><span class="lunar-resource-ico" aria-hidden="true">' + _lunarSvg('anchor','⚓') + '</span> USNO — Moon Data</a>'
        + '</div>'
      + '</div>'
    + '</div>'
    + '</div>';

  if (typeof window !== 'undefined' && window.globalRightInspector && typeof window.globalRightInspector.openSubPanel === 'function') {
    window.globalRightInspector.openSubPanel('lunar-detail', {
      title: phase + ' (' + dateStr + ')',
      icon: glyph,
      props: { html: detailHtml }
    });
  } else {
    console.warn('[LunarForecastPanel] Inspector subpanel unavailable:', phase, dateStr, illum);
  }
}

/** Open trip designer for a specific date (yyyy-mm-dd). */
function _planTripFromDate(dateStr) {
  var doPlan = function () {
    // Close the inspector panel first
    if (window.globalRightInspector && typeof window.globalRightInspector.closeSubPanel === 'function') {
      try { window.globalRightInspector.closeSubPanel(); } catch (_) {}
    }
    if (window.globalRightInspector && typeof window.globalRightInspector.close === 'function') {
      try { window.globalRightInspector.close(); } catch (_) {}
    }
    if (typeof window.globalShowToast === 'function') {
      window.globalShowToast(_lunarT('lunar.tripSetupToast', '🧭 Setting up trip for {date}…').replace('{date}', dateStr), 'info');
    }
    if (window.globalShellMode && typeof window.globalShellMode.set === 'function') {
      window.globalShellMode.set('designing');
      setTimeout(function () {
        var canvas = document.getElementById('shell-canvas');
        if (canvas && typeof window.globalMountTripDesignerView === 'function') {
          window.globalMountTripDesignerView(canvas, { startDateOverride: dateStr });
        }
      }, 50);
    }
  };
  // Shared create-trip gate: confirm discard of an active trip first.
  if (typeof window.globalConfirmTripCreation === 'function') {
    window.globalConfirmTripCreation(doPlan);
  } else {
    doPlan();
  }
}

/**
 * Add lunar event to calendar.
 * If eventDate/eventTitle/eventDesc are provided, creates a Google Calendar
 * link for that specific event. Otherwise exports dark-sky windows as .ics.
 */
function _exportLunarICS(eventDate, eventTitle, eventDesc) {
  if (eventDate && eventTitle) {
    var yyyy = eventDate.getFullYear();
    var mm = String(eventDate.getMonth() + 1).padStart(2, '0');
    var dd = String(eventDate.getDate()).padStart(2, '0');
    var start = yyyy + mm + dd + 'T220000Z';
    var end = yyyy + mm + dd + 'T230000Z';
    var url = 'https://calendar.google.com/calendar/render?action=TEMPLATE&text='
      + encodeURIComponent(eventTitle)
      + '&dates=' + start + '/' + end
      + '&details=' + encodeURIComponent(eventDesc || _lunarT('lunar.icsDescription', 'Lunar event from Trip Dialer'));
    if (typeof window.globalShowToast === 'function') {
      window.globalShowToast(_lunarT('lunar.calendarOpeningToast', '📅 Opening Google Calendar for {title}').replace('{title}', eventTitle), 'info');
    }
    window.open(url, '_blank');
    return;
  }

  var L = LU();
  if (!L) return;
  var newMoons = L.lunarNextNewMoons(3);
  var icsData = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Trip Dialer//Lunar Forecast//EN'];
  for (var i = 0; i < newMoons.length; i++) {
    var nm = newMoons[i];
    var dtStr = nm.toISOString().replace(/[-:]/g, '').split('.')[0] + 'Z';
    icsData.push('BEGIN:VEVENT');
    icsData.push('SUMMARY:🌑 Dark-Sky Stargazing Window (New Moon)');
    icsData.push('DESCRIPTION:Optimal dark sky conditions for stargazing and photography.');
    icsData.push('DTSTART:' + dtStr);
    icsData.push('DTEND:' + dtStr);
    icsData.push('END:VEVENT');
  }
  icsData.push('END:VCALENDAR');
  var blob = new Blob([icsData.join('\r\n')], { type: 'text/calendar;charset=utf-8;' });
  var link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.setAttribute('download', 'dark_sky_windows.ics');
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}

/**
 * Async-fetch location-aware lunar data and update the hero card's
 * moonrise/moonset display. Falls back silently to generic LunarUtils
 * values if the server is unavailable or no location is set.
 * Relies on cachedRpc's built-in 12h TTL — no local rate limiting needed.
 */
function _fetchLunarLocationData(slotEl) {
  if (!slotEl || !slotEl.isConnected) return;
  var home = _readHomeLocation();
  if (!home || home.lat == null || home.lon == null) return;

  var locInfo = { lat: home.lat, lon: home.lon, name: home.name };
  if (typeof window.cachedRpc !== 'function') return;

  window.cachedRpc('getLunarForecastData', locInfo, 'live', { ttl: 43200 })
    .then(function (data) {
      if (!data || !slotEl.isConnected) return;
      // PR-A8: the RPC now returns the presenter's object shape
      // ({ forecast: [...] , location, weatherMode }) — the server-side
      // LunarPhasePresenter contract (the old legacy bridge never
      // implemented this method, so the pre-migration array shape was
      // never actually served). Accept both shapes defensively.
      var days = Array.isArray(data) ? data : (data.forecast && Array.isArray(data.forecast) ? data.forecast : []);
      // find today's entry
      var todayStr = new Date().toISOString().slice(0, 10);
      var todayEntry = null;
      for (var di = 0; di < days.length; di++) {
        var entry = days[di];
        var entryDate = entry.date || entry.timestamp || '';
        if (String(entryDate).slice(0, 10) === todayStr) {
          todayEntry = entry;
          break;
        }
      }
      // Update hero card rise/set if we have location-aware times
      var riseSetEl = slotEl.querySelector('.lunar-hero-rise-set');
      if (!riseSetEl) return;
      if (todayEntry && (todayEntry.moonrise || todayEntry.moonset)) {
        var rise = todayEntry.moonrise || '--:--';
        var set = todayEntry.moonset || '--:--';
        riseSetEl.innerHTML = '<span class="lunar-rise-icon" aria-hidden="true">' + _lunarSvg('moonUp','🌙↑') + '</span> <span><b>' + _esc(_lunarT('lunar.moonrise', 'Moonrise')) + '</b> ' + _esc(rise) + '</span> <span class="lunar-set-icon" aria-hidden="true">' + _lunarSvg('moonDown','🌙↓') + '</span> <span><b>' + _esc(_lunarT('lunar.moonset', 'Moonset')) + '</b> ' + _esc(set) + '</span>';
        // Update the warning chip to show success
        var warnChip = slotEl.querySelector('#lunar-loc-warning');
        if (warnChip) {
          warnChip.className = 'lunar-loc-warning';
          warnChip.innerHTML = '<span class="lunar-warn-ico" aria-hidden="true">' + _lunarSvg('pin','📍') + '</span> <span>' + _esc(_lunarT('lunar.locationData', 'Moon data for your location')) + '</span>';
        }
      } else {
        // Data came back but no rise/set — show generic with note
        riseSetEl.innerHTML = riseSetEl.innerHTML + '';
      }
    })
    .catch(function () {
      // Silently fall back to generic LunarUtils values
    });
}

if (typeof window !== 'undefined') {
  window._exportLunarICS = _exportLunarICS;
  window._planTripFromDate = _planTripFromDate;
}

/**
 * Mount the Lunar Forecast panel into the inspector slot.
 * @param {HTMLElement} slotEl
 * @param {object} [props]
 */
function lunarForecastPanelMount(slotEl, props) {
  if (!slotEl) return;
  slotEl.innerHTML = _lunarForecastPanelBuildBodyHtml(props);

  var L = LU();
  if (!L) return;

  var cta = slotEl.querySelector('#lunar-panel-open-full');
  if (cta) {
    cta.addEventListener('click', function () {
      var wrapper = slotEl.closest ? slotEl.closest('.rail-sheet-wrapper') : null;
      if (wrapper) wrapper.classList.add('fullscreen');
    });
  }

  // Wire selected-day navigation in the hero. The full hero renders a nav
  // (suffixed ids, see heroPhaseCard); condensed shows today only with no nav.
  // Bind any present nav buttons so the visible control always works.
  function _stepLunarDay(delta) {
    var nextDay = Math.max(0, Math.min(60, _getLunarSelectedDay() + delta));
    _setLunarSelectedDay(nextDay);
    lunarForecastPanelMount(slotEl, props);
  }
  var lunarPrevDays = slotEl.querySelectorAll('#lunar-day-prev, #lunar-day-prevFull');
  var lunarNextDays = slotEl.querySelectorAll('#lunar-day-next, #lunar-day-nextFull');
  for (var pdi = 0; pdi < lunarPrevDays.length; pdi++) {
    lunarPrevDays[pdi].addEventListener('click', function () { _stepLunarDay(-1); });
  }
  for (var ndi = 0; ndi < lunarNextDays.length; ndi++) {
    lunarNextDays[ndi].addEventListener('click', function () { _stepLunarDay(1); });
  }

  // Wire home base CTA (canonical pattern — matches FavouritesPanel + DiscoveryPanel)
  var homeCta = slotEl.querySelector('#lunar-hero-home');
  if (homeCta) {
    homeCta.addEventListener('click', function (ev) {
      ev.stopPropagation();
      if (typeof window !== 'undefined' && typeof window.globalOpenSetLocationSubpanel === 'function') {
        if (_setlocStop) _setlocStop();
        _setlocStop = window.globalOpenSetLocationSubpanel({
          onHomeChange: function () {
            if (slotEl && slotEl.isConnected) lunarForecastPanelMount(slotEl, props);
          }
        });
      }
    });
    homeCta.addEventListener('keydown', function (ev) {
      if (!ev || (ev.key !== 'Enter' && ev.key !== ' ')) return;
      ev.preventDefault();
      ev.stopPropagation();
      homeCta.click();
    });
  }

  // ── Async location-aware lunar data ──
  _fetchLunarLocationData(slotEl);

  // Wire overflow (⋯) menu — view toggle + refresh
  var ovWrap = slotEl.querySelector('#lunar-overflow-wrap');
  var ovPopover = null;
  if (ovWrap) {
    var ovBtn = slotEl.querySelector('#lunar-overflow-btn');
    ovPopover = slotEl.querySelector('#lunar-overflow-popover');
    if (ovBtn && ovPopover) {
      ovBtn.addEventListener('click', function (e) {
        e.stopPropagation();
        ovPopover.hidden = !ovPopover.hidden;
        ovBtn.setAttribute('aria-expanded', !ovPopover.hidden);
      });
      document.addEventListener('click', function closePopover(e) {
        if (ovPopover.hidden) return;
        if (!ovWrap.contains(e.target)) {
          ovPopover.hidden = true;
          ovBtn.setAttribute('aria-expanded', 'false');
        }
      });
    }
  }

  // Wire view chips from overflow menu
  var gridContainer = slotEl.querySelector('#lunar-view-grid-container');
  var tableContainer = slotEl.querySelector('#lunar-view-table-container');
  var viewChips = slotEl.querySelectorAll('.panel-overflow-chk[data-view]');

  function _setLunarView(viewId) {
    var isGrid = viewId === 'grid';
    if (gridContainer) gridContainer.style.display = isGrid ? 'block' : 'none';
    if (tableContainer) tableContainer.style.display = isGrid ? 'none' : 'block';
    for (var vk = 0; vk < viewChips.length; vk++) {
      viewChips[vk].classList.toggle('active', viewChips[vk].getAttribute('data-view') === viewId);
    }
  }

  if (viewChips.length) {
    for (var vk = 0; vk < viewChips.length; vk++) {
      (function (chip) {
        chip.addEventListener('click', function () {
          var viewId = chip.getAttribute('data-view');
          if (viewId) {
            if (ovPopover) ovPopover.hidden = true;
            _setLunarView(viewId);
          }
        });
      })(viewChips[vk]);
    }
  }

  // Wire search filter — with date format + phase-name synonym normalization
  var searchInput = slotEl.querySelector('#lunar-panel-search');
  if (searchInput) {
    // One fold for the field and both views; see `window._sharedPanel.foldSearch`
    // (the inline copy is for a harness mounted without the shell bridge).
    var _lunarFold = function (value) {
      var S = (typeof window !== 'undefined') ? window._sharedPanel : null;
      if (S && typeof S.foldSearch === 'function') return S.foldSearch(value);
      var s = String(value == null ? '' : value);
      try { s = s.normalize('NFD').replace(/[\u0300-\u036f]/g, ''); } catch (_) { /* raw */ }
      return s.toLowerCase().trim();
    };
    searchInput.addEventListener('input', function () {
      // Accent/case-insensitive (user request 2026-11-30): the fold is the
      // shared one, so "luna llena" and "Luna Llena" and "fase" all match.
      var q = _lunarFold(searchInput.value);
      // Normalize query: strip leading zeros from dates, map common synonyms
      var qNorm = q.replace(/\b0+(\d)/g, '$1')  // "08" → "8", "aug 03" → "aug 3"
        .replace(/\bnew\b/g, 'new moon')
        .replace(/\bfull\b/g, 'full moon')
        .replace(/\b1st\b|\bfirst\b/g, 'first quarter')
        .replace(/\b3rd\b|\bthird\b|\blast\b(?!.*quarter)/g, 'last quarter')
        .replace(/\bcres\b/g, 'crescent')
        .replace(/\bgib\b/g, 'gibbous')
        .replace(/\bwaning\b(?!.*gib)/g, 'waning')
        .replace(/\bwaxing\b(?!.*cre)/g, 'waxing');
      var gridItems = slotEl.querySelectorAll('#lunar-view-grid-container .lunar-night-clickable');
      var tableRows = slotEl.querySelectorAll('#lunar-view-table-container .lunar-night-clickable');
      for (var i = 0; i < gridItems.length; i++) {
        var gEl = gridItems[i];
        // Grid cells only expose the glyph + day number in textContent — the
        // phase name / stargazing text lives in aria-label + title. Include
        // both so phase-name + date searches match in grid view too (the
        // table rows already include the phase name in their text).
        var txt = _lunarFold((gEl.getAttribute('aria-label') || '') + ' ' + (gEl.getAttribute('title') || '') + ' ' + gEl.textContent);
        var txtNorm = txt.replace(/\b0+(\d)/g, '$1');
        gEl.style.display = (!q || txt.indexOf(q) !== -1 || (qNorm !== q && txtNorm.indexOf(qNorm) !== -1)) ? '' : 'none';
      }
      for (var j = 0; j < tableRows.length; j++) {
        var txt2 = _lunarFold(tableRows[j].textContent);
        var txt2Norm = txt2.replace(/\b0+(\d)/g, '$1');
        tableRows[j].style.display = (!q || txt2.indexOf(q) !== -1 || (qNorm !== q && txt2Norm.indexOf(qNorm) !== -1)) ? '' : 'none';
      }
    });
  }

  // Wire filter chips
  var filterChips = slotEl.querySelectorAll('.lunar-filter-btn');
  for (var f = 0; f < filterChips.length; f++) {
    (function (btn) {
      btn.addEventListener('click', function () {
        for (var k = 0; k < filterChips.length; k++) {
          filterChips[k].classList.remove('active');
        }
        btn.classList.add('active');

        var phase = btn.getAttribute('data-phase');
        var items = slotEl.querySelectorAll('.lunar-night-clickable');
        for (var i = 0; i < items.length; i++) {
          var itemPhase = items[i].getAttribute('data-phase');
          items[i].style.display = (phase === 'all' || itemPhase === phase) ? '' : 'none';
        }
      });
    })(filterChips[f]);
  }

  // Wire night cell clicks → open detail subpanel (click + keyboard)
  var clickables = slotEl.querySelectorAll('.lunar-night-clickable');
  for (var m = 0; m < clickables.length; m++) {
    (function (el) {
      el.addEventListener('click', function (ev) {
        ev.stopPropagation();
        var idx = parseInt(el.getAttribute('data-night-idx'), 10);
        if (!isNaN(idx)) {
          _openLunarNightDetail(idx);
        }
      });
      el.addEventListener('keydown', function (ev) {
        if (ev.key === 'Enter' || ev.key === ' ') {
          ev.preventDefault();
          ev.stopPropagation();
          var idx = parseInt(el.getAttribute('data-night-idx'), 10);
          if (!isNaN(idx)) {
            _openLunarNightDetail(idx);
          }
        }
      });
    })(clickables[m]);
  }

  // Wire stat pill clicks → activate corresponding filter chip
  var statPills = slotEl.querySelectorAll('.lunar-stat-pill-clickable');
  for (var sp = 0; sp < statPills.length; sp++) {
    (function (pill) {
      var handler = function (ev) {
        var phase = pill.getAttribute('data-phase');
        // Find and click the matching filter chip
        var targetChip = slotEl.querySelector('.lunar-filter-btn[data-phase="' + phase + '"]');
        if (targetChip) {
          if (phase === 'all') {
            // "Current Phase" pill: reset to current period by re-mounting
            _setLunarPageOffset(0);
            lunarForecastPanelMount(slotEl, props);
            return;
          }
          targetChip.click();
          if (typeof window.globalShowToast === 'function') {
            var label = targetChip.textContent.trim();
            window.globalShowToast(_lunarT('lunar.filteredToToast', '🔍 Filtered to: {label}').replace('{label}', label), 'info');
          }
        }
      };
      pill.addEventListener('click', handler);
      pill.addEventListener('keydown', function (ev) {
        if (ev.key === 'Enter' || ev.key === ' ') {
          ev.preventDefault();
          handler(ev);
        }
      });
    })(statPills[sp]);
  }

  // Wire dark-sky card clicks → open detail subpanel for the new moon night
  var darkSkyCards = slotEl.querySelectorAll('.lunar-dark-sky-card-clickable');
  for (var dsc = 0; dsc < darkSkyCards.length; dsc++) {
    (function (card) {
      card.addEventListener('click', function (ev) {
        if (ev.target.closest('.lunar-plan-trip') || ev.target.closest('.lunar-plan-btn')) return;
        var nmTs = card.getAttribute('data-newmoon');
        if (!nmTs) return;
        var now = Date.now();
        var nightIdx = Math.round((parseInt(nmTs, 10) - now) / 86400000);
        if (!isNaN(nightIdx)) {
          _openLunarNightDetail(nightIdx);
        }
      });
    })(darkSkyCards[dsc]);
  }

  // Wire hero calendar button — exports dark-sky windows as .ics file
  var calEvBtns = slotEl.querySelectorAll('.lunar-cal-ev-btn');
  for (var c = 0; c < calEvBtns.length; c++) {
    calEvBtns[c].addEventListener('click', function (ev) {
      ev.stopPropagation();
      if (typeof window.globalShowToast === 'function') {
        window.globalShowToast('📅 ' + _lunarT('lunar.calendarExported', 'Dark-sky windows exported as ICS. Open the .ics file to import into your calendar app (Google Calendar, Apple Calendar, Outlook).'), 'info', 6000);
      }
      _exportLunarICS();
    });
  }

  // Wire detail resource disclosure after the subpanel has been inserted.
  // The detail view uses a class-based handler instead of inline JS.
  var resourceToggle = document.querySelector('[data-subpanel="lunar-detail"] .lunar-resources-toggle');
  if (resourceToggle) {
    resourceToggle.addEventListener('click', function () {
      var resources = resourceToggle.nextElementSibling;
      if (!resources) return;
      resources.hidden = !resources.hidden;
      resourceToggle.setAttribute('aria-expanded', String(!resources.hidden));
    });
  }

  // Wire plan trip buttons (dark sky cards + hero)
  // Lock during active trip: plan-trip buttons override the current trip
  // if clicked, so they must be hidden when a trip is in progress.
  var _hasActiveTrip = false;
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      var _csRaw = window.localStorage.getItem('td_active_trip_confirm_state');
      if (_csRaw) { var _csObj = JSON.parse(_csRaw); _hasActiveTrip = _csObj && (_csObj.tripState === 'active' || _csObj.tripState === 'pre-deploy'); }
    }
  } catch (_) {}
  var planBtns = slotEl.querySelectorAll('.lunar-plan-trip');
  for (var pt = 0; pt < planBtns.length; pt++) {
    if (_hasActiveTrip) {
      planBtns[pt].style.display = 'none';
    } else {
      planBtns[pt].addEventListener('click', function (ev) {
        ev.stopPropagation();
        var newMoonTs = this.getAttribute('data-newmoon');
        if (!newMoonTs) return;
        var startDate = new Date(parseInt(newMoonTs, 10) - 2 * 86400000);
        var yyyy = startDate.getFullYear();
        var mm = String(startDate.getMonth() + 1).padStart(2, '0');
        var dd = String(startDate.getDate()).padStart(2, '0');
        var dateStr = yyyy + '-' + mm + '-' + dd;
        _planTripFromDate(dateStr);
      });
    }
  }
  // Also hide inline onclick Plan Trip buttons in detail panels during active trip.
  if (_hasActiveTrip) {
    var detailPlanBtns = slotEl.querySelectorAll('.lunar-detail-actions button[onclick*="_planTripFromDate"]');
    for (var dp = 0; dp < detailPlanBtns.length; dp++) {
      detailPlanBtns[dp].style.display = 'none';
    }
  }

  // Wire day-range chips from overflow menu
  var dayChips = slotEl.querySelectorAll('.panel-overflow-chk[data-days]');
  for (var dc = 0; dc < dayChips.length; dc++) {
    (function (chip) {
      chip.addEventListener('click', function () {
        var days = parseInt(chip.getAttribute('data-days'), 10);
        if (days === 28 || days === 60) {
          _setLunarDays(days);
          if (ovPopover) ovPopover.hidden = true;
          _setLunarPageOffset(0);
          lunarForecastPanelMount(slotEl, props);
        }
      });
    })(dayChips[dc]);
  }

  // Wire sortable table headers — uses data-epoch-ms for correct numeric date sorting
  var lunarTableBody = slotEl.querySelector('.lunar-table tbody');
  var lunarSortThs = slotEl.querySelectorAll('.lunar-sort-th');

  function _sortLunarTable(column, asc) {
    if (!lunarTableBody) return;
    var rows = Array.prototype.slice.call(lunarTableBody.querySelectorAll('tr'));
    if (!rows.length) return;
    var dataRows = rows.filter(function (r) { return r.querySelector('td') && !r.querySelector('td[colspan]'); });
    dataRows.sort(function (a, b) {
      var va, vb;
      if (column === 'date') {
        // Use data-epoch-ms for reliable numeric date sorting
        va = parseInt(a.cells[1] ? a.cells[1].getAttribute('data-epoch-ms') : '0', 10);
        vb = parseInt(b.cells[1] ? b.cells[1].getAttribute('data-epoch-ms') : '0', 10);
      } else if (column === 'phase') {
        va = a.cells[2] ? a.cells[2].textContent.trim() : '';
        vb = b.cells[2] ? b.cells[2].textContent.trim() : '';
      } else if (column === 'illum') {
        va = parseInt((a.cells[3] ? a.cells[3].textContent.trim() : '0'), 10);
        vb = parseInt((b.cells[3] ? b.cells[3].textContent.trim() : '0'), 10);
      } else if (column === 'vis') {
        va = a.cells[4] ? a.cells[4].textContent.trim() : '';
        vb = b.cells[4] ? b.cells[4].textContent.trim() : '';
      } else { return 0; }

      // Update aria-sort on headers
      for (var si = 0; si < lunarSortThs.length; si++) {
        var col = lunarSortThs[si].getAttribute('data-sort');
        lunarSortThs[si].setAttribute('aria-sort', col === column ? (asc ? 'ascending' : 'descending') : 'none');
      }

      if (column === 'date' || column === 'illum') {
        return asc ? va - vb : vb - va;
      }
      return asc ? (va < vb ? -1 : va > vb ? 1 : 0) : (va < vb ? 1 : va > vb ? -1 : 0);
    });
    for (var sr = 0; sr < dataRows.length; sr++) {
      lunarTableBody.appendChild(dataRows[sr]);
    }
  }

  var _sortAsc = true;
  var _lastSortCol = '';
  for (var st = 0; st < lunarSortThs.length; st++) {
    (function (th) {
      th.addEventListener('click', function () {
        var col = th.getAttribute('data-sort');
        if (!col) return;
        _sortAsc = (col === _lastSortCol) ? !_sortAsc : true;
        _lastSortCol = col;
        _sortLunarTable(col, _sortAsc);
      });
    })(lunarSortThs[st]);
  }
}

function lunarForecastPanelUnmount() { _stopSetlocPoll(); }
function lunarForecastPanelRefresh(slotEl, props) { lunarForecastPanelMount(slotEl, props); }

var LunarForecastPanel = {
  mount: lunarForecastPanelMount,
  unmount: lunarForecastPanelUnmount,
  refresh: lunarForecastPanelRefresh,
  getContent: function (props) { return _lunarForecastPanelBuildBodyHtml(props); }
};

if (typeof window !== 'undefined') {
  window.LunarForecastPanel = LunarForecastPanel;
}
