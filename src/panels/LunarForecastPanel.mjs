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

// ── Pagination state (60-day window, persisted) ────────────────────
var _lunarPageKey = 'lunar_page_offset';
var _lunarDaysKey = 'lunar_page_days';
var _homePollTimer = null;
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
function _clearHomePoll() {
  if (_homePollTimer) { clearInterval(_homePollTimer); _homePollTimer = null; }
}

function _esc(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;')
    .replace(/>/g, '&gt;').replace(/\"/g, '&quot;');
}

// ── Home location helpers (canonical pattern — mirrors FavouritesPanel) ──
function _readHomeLocation() {
  try {
    var store = window.globalLocationStore;
    if (store && typeof store.getHomeLocationFlat === 'function') {
      var loc = store.getHomeLocationFlat();
      if (loc && loc.lat != null) return { name: loc.name || '', lat: loc.lat, lon: loc.lon };
    }
  } catch (_) {}
  try {
    var raw = window.localStorage && window.localStorage.getItem('td_home_location');
    if (raw) {
      var parsed = JSON.parse(raw);
      if (parsed && parsed.lat != null) return parsed;
    }
  } catch (_) {}
  return { name: '', lat: null, lon: null };
}
function _hasHomeLocation() {
  var h = _readHomeLocation();
  return h.lat != null && h.lon != null;
}

/** Render an SVG illumination curve line chart over the visible date range. */
function _renderIlluminationCurve(days, pageOffset) {
  var L = LU();
  if (!L) return '';
  var now = Date.now();
  var data = [];
  for (var i = 0; i < days; i++) {
    var dayTs = now + (pageOffset + i) * 86400000;
    var f = L.lunarFrac(dayTs);
    var il = L.lunarIllum(f);
    data.push({ ts: dayTs, illum: il, phase: L.lunarCellClass(f), label: new Date(dayTs).getDate() });
  }
  var maxVal = 100;
  var width = 340, height = 70, padLeft = 4, padBottom = 14, padRight = 4, padTop = 4;
  var chartW = width - padLeft - padRight, chartH = height - padBottom - padTop;
  var points = [];
  for (var j = 0; j < data.length; j++) {
    var x = padLeft + (j / (data.length - 1)) * chartW;
    var y = (height - padBottom) - (data[j].illum / maxVal) * chartH;
    points.push({ x: x, y: y, val: data[j].illum, phase: data[j].phase, date: data[j].ts });
  }
  // Smooth bezier curve
  var pathD = 'M ' + points[0].x + ' ' + points[0].y;
  for (var pk = 1; pk < points.length; pk++) {
    var cx = (points[pk - 1].x + points[pk].x) / 2;
    pathD += ' C ' + cx + ' ' + points[pk - 1].y + ', ' + cx + ' ' + points[pk].y + ', ' + points[pk].x + ' ' + points[pk].y;
  }
  var areaD = pathD + ' L ' + points[points.length - 1].x + ' ' + (height - padBottom) + ' L ' + points[0].x + ' ' + (height - padBottom) + ' Z';
  var uid = '_lc' + Math.random().toString(36).slice(2, 6);
  var svg = '<svg viewBox="0 0 ' + width + ' ' + height + '" class="lunar-illum-curve-svg">'
    + '<defs><linearGradient id="g' + uid + '" x1="0" y1="0" x2="0" y2="1">'
    +   '<stop offset="0%" stop-color="var(--accent,#06b6d4)" stop-opacity="0.25"/>'
    +   '<stop offset="100%" stop-color="var(--accent,#06b6d4)" stop-opacity="0.0"/>'
    + '</linearGradient></defs>'
    + '<line x1="' + padLeft + '" y1="' + (height - padBottom) + '" x2="' + (width - padRight) + '" y2="' + (height - padBottom) + '" stroke="rgba(255,255,255,0.06)" stroke-width="1"/>'
    + '<path d="' + areaD + '" fill="url(#g' + uid + ')"/>'
    + '<path d="' + pathD + '" fill="none" stroke="var(--accent,#06b6d4)" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>';
  // Mark new moon and full moon circles
  for (var mk = 0; mk < points.length; mk++) {
    var pt = points[mk];
    var isNew = pt.phase === 'new';
    var isFull = pt.phase === 'full';
    if (!isNew && !isFull) {
      // Check for nearby new/full (halfway markers)
      continue;
    }
    var dotColor = isNew ? 'var(--accent,#06b6d4)' : 'var(--warning,#f59e0b)';
    var dotR = isNew ? 4 : 3.5;
    var dotLabel = isNew ? '🌑' : '🌕';
    svg += '<circle cx="' + pt.x + '" cy="' + pt.y + '" r="' + dotR + '" fill="' + dotColor + '" stroke="var(--card,#111a2e)" stroke-width="1.5" class="lunar-illum-pt" data-illum="' + pt.val + '" data-phase="' + pt.phase + '" style="cursor:pointer;"/>';
    // Only label the first new moon to avoid clutter
    if (mk === 0 || isNew) {
      svg += '<text x="' + pt.x + '" y="' + (pt.y - 8) + '" font-size="7" fill="' + dotColor + '" text-anchor="middle" font-family="Inter,sans-serif" font-weight="600">' + dotLabel + '</text>';
    }
  }
  svg += '</svg>';
  return svg;
}

/**
 * Build the panel body HTML string. Extracted from mount() so `getContent()`
 * can return the same markup without mutating any DOM node.
 * @param {object} [props]
 * @returns {string} HTML markup
 */
function _lunarForecastPanelBuildBodyHtml(props) {
  var L = LU();
  if (!L) return '<div class="sheet-condensed"><div class="panel-condensed"><div class="panel-condensed-title">🌙 Lunar Forecast</div><div class="panel-condensed-sub">Lunar data unavailable</div></div></div>';

  var now = Date.now();
  var frac = L.lunarFrac(now);
  var illum = L.lunarIllum(frac);
  var phase = L.lunarPhaseName(frac);
  var glyph = L.lunarGlyph(frac);
  var nextFull = L.lunarNextFullMoon();
  var newMoons = L.lunarNextNewMoons(2);
  var hint = L.lunarHint(illum);
  var sq = L.stargazingLabel(illum);
  var rs = L.lunarRiseSet(frac);

  function heroPhaseCard(showCalendar, planMoonTs) {
    showCalendar = typeof showCalendar !== 'undefined' ? showCalendar : false;
    var calendarBtn = showCalendar
      ? '<button type="button" class="lunar-calendar-btn lunar-cal-ev-btn" aria-label="Export dark-sky windows as .ics calendar file">📅 Add All Events to Calendar</button>'
      : '';
    var planTripBtn = showCalendar && planMoonTs
      ? '<button type="button" class="lunar-plan-btn lunar-plan-trip" data-newmoon="' + planMoonTs + '" aria-label="Plan a trip during this dark-sky window">🧭 Plan Trip</button>'
      : '';
    // Home base CTA (canonical pattern — matches FavouritesPanel + DiscoveryPanel)
    var home = _readHomeLocation();
    var hasHome = home.lat != null && home.lon != null;
    var homeCTA = showCalendar
      ? '<div class="lunar-hero-home' + (hasHome ? '' : ' lunar-hero-home-unset') + '" id="lunar-hero-home" role="button" tabindex="0" aria-label="' + (hasHome ? 'Change home base: ' + (home.name || '') : 'Set home base') + '">'
        + '<div class="lunar-hero-home-label">Home Base</div>'
        + '<b class="lunar-hero-home-val">' + (hasHome ? _esc(home.name || home.lat.toFixed(2) + ', ' + home.lon.toFixed(2)) : 'Set home →') + '</b>'
      + '</div>'
      : '';
    var circumference = 2 * Math.PI * 24;
    var dashOffset = circumference - (illum / 100) * circumference;
    return '<div class="lunar-hero">'
      + '<div class="lunar-hero-glyph" aria-hidden="true">' + glyph + '</div>'
      + '<div style="flex:1;min-width:0;">'
      + '<div class="lunar-hero-phase">' + phase + '</div>'
      + '<div class="lunar-hero-illum">' + illum + '% Illuminated</div>'
      + '<div class="lunar-hero-meta">Next full moon · ' + L.lunarDateLabel(nextFull) + '</div>'
      + '<div class="lunar-hero-meta lunar-hero-rise-set">🌅 Rise ' + rs.moonrise + ' · 🌇 Set ' + rs.moonset + '</div>'
      + '<div class="lunar-hero-actions">'
      + '<div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap;">'
      + planTripBtn
      + calendarBtn
      + '</div>'
      + '<div class="lunar-hero-hint">' + hint + '</div>'
      + '</div>'
      + '</div>'
      + homeCTA
      + '<div class="lunar-illum-ring" aria-label="' + illum + '% illuminated">'
      + '<svg viewBox="0 0 56 56" role="img" aria-label="Moon illumination: ' + illum + '%">'
      + '<title>Moon illumination: ' + illum + '%</title>'
      + '<circle cx="28" cy="28" r="24" fill="none" stroke="rgba(255,255,255,0.08)" stroke-width="4"/>'
      + '<circle cx="28" cy="28" r="24" fill="none" stroke="var(--accent,#06b6d4)" stroke-width="4" stroke-linecap="round" stroke-dasharray="' + circumference + '" stroke-dashoffset="' + dashOffset + '" style="transition:stroke-dashoffset 1s ease-out"/>'
      + '</svg>'
      + '<div class="lunar-illum-value">' + illum + '%</div>'
      + '</div>'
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
      var pname = L.lunarPhaseName(f);
      var isNew = L.lunarCellClass(f) === 'new';
      var isFull = L.lunarCellClass(f) === 'full';
      var cellBg = isNew ? 'linear-gradient(135deg,rgba(15,23,42,0.9),rgba(30,41,59,0.7))' : (isFull ? 'linear-gradient(135deg,rgba(226,232,240,0.2),rgba(203,213,225,0.15))' : L.lunarCellBg(il));
      var borderColor = isNew ? 'rgba(6,182,212,0.35)' : (isFull ? 'rgba(226,232,240,0.3)' : 'rgba(255,255,255,0.08)');
      var txtColor = (il > 55 || isFull) ? 'var(--lunar-text-dark)' : 'var(--lunar-text-light)';
      var todayClass = (cellIdx === 0 && startDay === 0) ? ' lunar-cell-today' : '';
      var cellSq = L.stargazingLabel(il);
      var barH = Math.max(3, (il / 100) * 10);
      var barOp = 0.4 + (il / 100) * 0.6;
      s += '<div class="lunar-cell lunar-night-clickable ' + L.lunarCellClass(f) + todayClass + '" data-night-idx="' + i + '" data-phase="' + L.lunarCellClass(f) + '" title="' + L.lunarDateLabel(d) + ' · ' + pname + ' · ' + il + '% · Stargazing: ' + cellSq.label + '" '
        + 'style="background:' + cellBg + ';border:1px solid ' + borderColor + ';color:' + txtColor + ';animation:fadeInUp 0.4s ease-out backwards;animation-delay:' + (cellIdx * 25) + 'ms;" '
        + 'aria-label="' + L.lunarDateLabel(d) + ' ' + pname + ' ' + il + '% Stargazing ' + cellSq.label + '" tabindex="0" role="gridcell">'
        + '<span class="lunar-cell-glyph">' + gl + '</span>'
        + '<span class="lunar-sq-dot" style="background:' + cellSq.color + '" title="' + cellSq.label + '"></span>'
        + '<span class="lunar-cell-day">' + d.getDate() + '</span>'
        + '<div class="lunar-cell-bar" style="height:' + barH + 'px;opacity:' + barOp + ';background:' + cellSq.color + '"></div>'
        + '</div>';
    }
    s += '</div>';
    return s;
  }

  var lunarDays = _getLunarDays();
  var pageOffset = (props && typeof props.pageOffset === 'number') ? props.pageOffset : _getLunarPageOffset();
  var lunarCurveShow = true;
  try { lunarCurveShow = localStorage.getItem('lunar_curve_visible') !== 'hide'; } catch (_) {}

  // ── Condensed view ──
  var html = '<div class="sheet-condensed">';
  html += '<div style="padding:14px 16px 8px;position:relative;">'
    + '<div style="font-size:24px;margin-bottom:3px;animation:lunarFloat 4s ease-in-out infinite">🌙</div>'
    + '<div class="panel-condensed-title">Lunar Forecast</div>'
    + '<div class="panel-condensed-sub">' + lunarDays + '-day moon phases, illumination & dark-sky windows</div>'
    + '</div>';

  html += heroPhaseCard();

  html += '<div style="padding:0 16px 8px;"><div class="lunar-section-title"><span>Next 10 Nights</span></div>'
    + illumStrip(10) + '</div>';

  html += '<div style="padding:0 16px 8px;"><div class="lunar-section-title"><span>Dark-Sky Windows</span></div>'
    + '<div style="display:flex;gap:8px;flex-wrap:wrap;">'+ '<div class="lunar-dark-sky-card lunar-dark-sky-card-clickable" data-newmoon="' + newMoons[0].getTime() + '" style="flex:1;min-width:140px;animation-delay:0.1s">'
    + '<div class="lunar-dark-sky-label">🌑 New Moon</div>'
    + '<div class="lunar-dark-sky-range">' + L.lunarWindowLabel(newMoons[0]) + '</div>'
    + '<div class="lunar-dark-sky-desc">±2 night dark-sky window</div>'
    + '</div>'
    + '<div class="lunar-dark-sky-card lunar-dark-sky-card-clickable" data-newmoon="' + newMoons[1].getTime() + '" style="flex:1;min-width:140px;animation-delay:0.2s">'
    + '<div class="lunar-dark-sky-label">🌑 New Moon</div>'
    + '<div class="lunar-dark-sky-range">' + L.lunarWindowLabel(newMoons[1]) + '</div>'
    + '<div class="lunar-dark-sky-desc">±2 night dark-sky window</div>'
    + '</div>'
    + '</div></div>';

  html += '<button type="button" class="panel-open-full-btn" id="lunar-panel-open-full"><span style="font-size:15px">⛶</span> Open Full ' + lunarDays + '-Day Forecast</button>'
    + '</div>';

  // ── Full-only view ──
  html += '<div class="sheet-full-only" style="padding:16px 20px 24px;font-family:\'Inter\',sans-serif;">';

  // Hero phase card (above toolbar — canonical order)
  html += heroPhaseCard(true, newMoons.length > 0 ? newMoons[0].getTime() : null);

  // Location warning chip (only shown when no home base is set)
  if (!_hasHomeLocation()) {
    html += '<div class="lunar-loc-warning" id="lunar-loc-warning" role="status">📍 <span>Set your home base for accurate moonrise/moonset times</span></div>';
  }

  // Toolbar: search + overflow (⋯) menu
  html += '<div class="lunar-full-toolbar">'
    + '<div class="lunar-search-wrap">'
    + '<span class="lunar-search-icon" aria-hidden="true">🔍</span>'
    + '<input type="text" id="lunar-panel-search" placeholder="Filter by date or phase name…" class="search-input-canonical" />'
    + '</div>'
    + '<div class="panel-overflow-wrap" id="lunar-overflow-wrap">'
    + '<button class="panel-btn panel-btn-ghost panel-btn-sm panel-overflow-btn" id="lunar-overflow-btn" type="button" aria-label="More options">⋯</button>'
    + '<div class="panel-overflow-popover" id="lunar-overflow-popover" hidden role="menu">'
+ '<div class="panel-overflow-section">'
+ '<div class="panel-overflow-section-label">View</div>'
+ '<div class="panel-overflow-row">'
+ '<button class="panel-overflow-chk active" data-view="grid" type="button" role="menuitem">🧩 Grid</button>'
+ '<button class="panel-overflow-chk" data-view="table" type="button" role="menuitem">📋 Table</button>'
+ '</div>'
+ '</div>'
+ '<div class="panel-overflow-section">'
+ '<div class="panel-overflow-section-label">Days</div>'
+ '<div class="panel-overflow-row">'
+ '<button class="panel-overflow-chk' + (lunarDays === 28 ? ' active' : '') + '" data-days="28" type="button" role="menuitem">📅 28 Days</button>'
+ '<button class="panel-overflow-chk' + (lunarDays === 60 ? ' active' : '') + '" data-days="60" type="button" role="menuitem">📅 60 Days</button>'
+ '</div>'
+ '</div>'
+ '<div class="panel-overflow-section">'
+ '<div class="panel-overflow-section-label">Curve</div>'
+ '<div class="panel-overflow-row">'
+ '<button class="panel-overflow-chk' + (lunarCurveShow ? ' active' : '') + '" data-curve="show" type="button" role="menuitem">📈 Show Curve</button>'
+ '<button class="panel-overflow-chk' + (lunarCurveShow ? '' : ' active') + '" data-curve="hide" type="button" role="menuitem">📈 Hide Curve</button>'
+ '</div>'
+ '</div>'
+ '</div>'
+ '</div>'
+ '</div>';

  // Illumination curve (toggleable, shown by default)
  html += '<div class="lunar-illum-curve-wrap' + (lunarCurveShow ? '' : ' hidden') + '" id="lunar-illum-curve-wrap">'
    + '<div class="lunar-section-title" style="margin-bottom:6px;"><span>📈 Illumination Curve</span></div>'
    + _renderIlluminationCurve(lunarDays, pageOffset)
    + '</div>';

  // Pagination nav bar
  var navLeftDisabled = pageOffset <= 0;
  html += '<div class="lunar-page-nav">'
    + '<button class="lunar-page-btn' + (navLeftDisabled ? ' lunar-page-btn--disabled' : '') + '" id="lunar-page-prev" type="button"' + (navLeftDisabled ? ' disabled' : '') + '><span aria-hidden="true">◀</span> Prev</button>'
    + '<span class="lunar-page-label"><span aria-hidden="true">📅</span> ' + (pageOffset === 0 ? 'Current Period' : (pageOffset > 0 ? '+' + pageOffset + ' days' : pageOffset + ' days ago')) + '</span>'
    + '<button class="lunar-page-btn lunar-page-btn--right" id="lunar-page-next" type="button">Next <span aria-hidden="true">▶</span></button>'
    + '</div>';

  // Stat pills row
  html += '<div class="lunar-stat-grid">'
    + '<div class="lunar-stat-pill lunar-stat-pill-clickable" data-phase="new" tabindex="0" role="button" aria-label="Show new moon nights"><div class="lunar-stat-icon">🌑</div><div><div class="lunar-stat-label">Next New Moon</div><div class="lunar-stat-value">' + L.lunarDateLabel(newMoons[0]) + '</div></div></div>'
    + '<div class="lunar-stat-pill lunar-stat-pill-clickable" data-phase="full" tabindex="0" role="button" aria-label="Show full moon nights"><div class="lunar-stat-icon">🌕</div><div><div class="lunar-stat-label">Next Full Moon</div><div class="lunar-stat-value">' + L.lunarDateLabel(nextFull) + '</div></div></div>'
    + '<div class="lunar-stat-pill lunar-stat-pill-clickable" data-phase="all" tabindex="0" role="button" aria-label="Show all phases"><div class="lunar-stat-icon">✨</div><div><div class="lunar-stat-label">Current Phase</div><div class="lunar-stat-value" style="font-size:14px">' + phase + '</div></div></div>'
    + '</div>';

  // Filter chips — all 8 phase groups
  html += '<div class="lunar-filters">'
    + '<button class="chip lunar-filter-btn active" data-phase="all">🌑 All ' + lunarDays + ' Nights</button>'
    + '<button class="chip lunar-filter-btn" data-phase="new">🌑 New Moon</button>'
    + '<button class="chip lunar-filter-btn" data-phase="wax-cres">🌒 Waxing Crescent</button>'
    + '<button class="chip lunar-filter-btn" data-phase="first-q">🌓 First Quarter</button>'
    + '<button class="chip lunar-filter-btn" data-phase="wax-gib">🌔 Waxing Gibbous</button>'
    + '<button class="chip lunar-filter-btn" data-phase="full">🌕 Full Moon</button>'
    + '<button class="chip lunar-filter-btn" data-phase="wan-gib">🌖 Waning Gibbous</button>'
    + '<button class="chip lunar-filter-btn" data-phase="last-q">🌗 Last Quarter</button>'
    + '<button class="chip lunar-filter-btn" data-phase="wan-cres">🌘 Waning Crescent</button>'
    + '</div>';

  // Grid
  html += '<div id="lunar-view-grid-container" style="display:block;margin-bottom:16px;">'
    + '<div class="lunar-section-title"><span>' + lunarDays + '-Day Lunar Cycle</span></div>'
    + '<div role="grid" aria-label="' + lunarDays + '-day lunar cycle">' + illumStrip(lunarDays, pageOffset) + '</div>'
    + '</div>';

  // Table
  html += '<div class="lunar-table-wrap" id="lunar-view-table-container">'
    + '<table class="lunar-table">'
    + '<thead>'
    + '<tr><th style="padding:10px;width:36px;"></th>'
    + '<th class="lunar-sort-th" data-sort="date" style="padding:10px;" aria-sort="none">Date ⇅</th>'
    + '<th class="lunar-sort-th" data-sort="phase" style="padding:10px;" aria-sort="none">Phase Name ⇅</th>'
    + '<th class="lunar-sort-th" data-sort="illum" style="padding:10px;" aria-sort="none">Illumination ⇅</th>'
    + '<th class="lunar-sort-th" data-sort="vis" style="padding:10px;" aria-sort="none">Visibility ⇅</th>'
    + '<th style="padding:10px;text-align:right;">Action</th></tr>'
    + '</thead><tbody>';
  for (var k = pageOffset; k < pageOffset + lunarDays; k++) {
    var td = new Date(now + k * 86400000);
    var tf = L.lunarFrac(td.getTime());
    var til = L.lunarIllum(tf);
    var tgl = L.lunarGlyph(tf);
    var tpname = L.lunarPhaseName(tf);
    var trat = til <= 20 ? '🌌 Ideal Stargazing' : (til >= 70 ? '🌕 Bright Moonlight' : '🌓 Moderate Sky');
    var epochMs = td.getTime();
    html += '<tr class="lunar-night-clickable lunar-table-row ' + L.lunarCellClass(tf) + '" data-night-idx="' + k + '" data-phase="' + L.lunarCellClass(tf) + '">'
      + '<td style="padding:10px;font-size:18px;">' + tgl + '</td>'
      + '<td style="padding:10px;font-weight:700;color:var(--text-primary,#f8fafc);font-family:\'Outfit\',sans-serif;" data-epoch-ms="' + epochMs + '">' + L.lunarDateLabel(td) + '</td>'
      + '<td style="padding:10px;color:var(--text-secondary,#94a3b8);">' + tpname + '</td>'
      + '<td style="padding:10px;color:var(--accent,#06b6d4);font-weight:700;">' + til + '%</td>'
      + '<td style="padding:10px;color:' + (til <= 20 ? 'var(--success,#10b981)' : 'var(--text-secondary,#94a3b8)') + ';font-weight:600;">' + trat + '</td>'
      + '<td style="padding:10px;text-align:right;"><button type="button" class="lunar-inspect-btn">Inspect</button></td>'
      + '</tr>';
  }
  html += '</tbody></table></div>';

  // Dark-sky callout
  html += '<div style="margin-top:16px;display:flex;gap:12px;flex-wrap:wrap;">'
    + '<div class="lunar-dark-sky-card lunar-dark-sky-card-clickable" data-newmoon="' + newMoons[0].getTime() + '" style="flex:1;min-width:200px;animation-delay:0.1s">'
    + '<div class="lunar-dark-sky-label">🌑 Upcoming Dark-Sky Window</div>'
    + '<div class="lunar-dark-sky-range">' + L.lunarWindowLabel(newMoons[0]) + '</div>'
    + '<div class="lunar-dark-sky-desc">New moon ±2 nights — best for stargazing</div>'
    + '<div class="lunar-dark-sky-actions"><button type="button" class="lunar-plan-btn lunar-plan-trip" data-newmoon="' + newMoons[0].getTime() + '">🧭 Plan Trip</button></div>'
    + '</div>'
    + '<div class="lunar-dark-sky-card lunar-dark-sky-card-clickable" data-newmoon="' + newMoons[1].getTime() + '" style="flex:1;min-width:200px;animation-delay:0.2s">'
    + '<div class="lunar-dark-sky-label">🌑 Next Dark-Sky Window</div>'
    + '<div class="lunar-dark-sky-range">' + L.lunarWindowLabel(newMoons[1]) + '</div>'
    + '<div class="lunar-dark-sky-desc">New moon ±2 nights — plan astro trips here</div>'
    + '<div class="lunar-dark-sky-actions"><button type="button" class="lunar-plan-btn lunar-plan-trip" data-newmoon="' + newMoons[1].getTime() + '">🧭 Plan Trip</button></div>'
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
  var phase = L.lunarPhaseName(f);
  var glyph = L.lunarGlyph(f);
  var dateStr = L.lunarDateLabel(d);
  var nextFull = L.lunarNextFullMoon();
  var hint = L.lunarHint(illum);
  var rs = L.lunarRiseSet(f);
  var sq = L.stargazingLabel(illum);

  // Compute yyyy-mm-dd for plan trip button
  var pYy = d.getFullYear();
  var pMm = String(d.getMonth() + 1).padStart(2, '0');
  var pDd = String(d.getDate()).padStart(2, '0');
  var planDateStr = pYy + '-' + pMm + '-' + pDd;

  var circumference = 2 * Math.PI * 24;
  var dashOffset = circumference - (illum / 100) * circumference;
  var detailHtml = '<div class="lunar-detail-wrapper" role="dialog" aria-modal="true" aria-label="' + phase + ' (' + dateStr + ')" style="padding:20px;font-family:\'Inter\',sans-serif;color:var(--text-primary,#f8fafc);">'
    + '<div class="lunar-detail-hero">'
    + '<div class="lunar-detail-glyph" aria-hidden="true">' + glyph + '</div>'      + '<div style="flex:1;min-width:0;">'
      + '<div class="lunar-detail-phase">' + phase + '</div>'
      + '<div class="lunar-detail-illum">' + illum + '% Illuminated</div>'
      + '<div class="lunar-detail-meta">📅 ' + dateStr + '<br>Next full moon · ' + L.lunarDateLabel(nextFull) + '<br>🌅 Rise ' + rs.moonrise + ' · 🌇 Set ' + rs.moonset + '<br>👁️ Peak at ' + L.lunarTransitTime(f) + ' local</div>'
      + '<div class="lunar-detail-hint">' + hint + '</div>'
    + '</div>'
    + '<div class="lunar-detail-ring" aria-label="' + illum + '% illuminated">'
    + '<svg viewBox="0 0 56 56">'
    + '<circle cx="28" cy="28" r="24" fill="none" stroke="rgba(255,255,255,0.08)" stroke-width="4"/>'
    + '<circle cx="28" cy="28" r="24" fill="none" stroke="var(--accent,#06b6d4)" stroke-width="4" stroke-linecap="round" stroke-dasharray="' + circumference + '" stroke-dashoffset="' + dashOffset + '" style="transition:stroke-dashoffset 1s ease-out"/>'
    + '</svg>'
    + '<div class="lunar-detail-ring-value">' + illum + '%</div>'
    + '</div>'
    + '</div>'
    + '<div class="lunar-detail-body">'
    + '<p><strong>Visibility & Trail Lighting:</strong> ' + (illum >= 60 ? 'Bright lunar illumination. Minimal headlamp required on open trails.' : 'Low illumination. Full headlamp required for safe navigation.') + '</p>'
    + '<p><strong>Astrophotography Rating:</strong> <span style="color:' + sq.color + ';font-weight:700;">' + sq.label + '</span> ' + (illum <= 20 ? '(Bortle 1–4 dark sky suitability)' : '(Moon glare washes out faint nebulae)') + '</p>'
    + '<p><strong>Moonrise / Moonset:</strong> ⬆️ ' + rs.moonrise + ' · ⬇️ ' + rs.moonset + '</p>'
    + '<p><strong>Peak Viewing Time:</strong> 👁️ ' + L.lunarTransitTime(f) + ' (moon highest in sky)' + '</p>'
    + '<div style="display:flex;gap:8px;margin-top:8px;flex-wrap:wrap;align-items:center;">'
    + '<button type="button" class="lunar-plan-btn" onclick="_planTripFromDate(\'' + planDateStr + '\')">🧭 Plan Trip</button>'
    + '<button type="button" class="lunar-calendar-btn" onclick="_exportLunarICS(new Date(' + d.getTime() + '), \'' + phase + ' \u00B7 ' + dateStr + '\', \'' + _esc(hint) + '\')">📅 Calendar</button>'
    + '</div>'
    + '<div class="lunar-resources">'
    + '<button class="lunar-resources-toggle" onclick="var n=this.nextElementSibling;n.hidden=!n.hidden;this.setAttribute(\'aria-expanded\',!n.hidden)" type="button" aria-expanded="false">📚 Learn more about moon phases</button>'
    + '<div class="lunar-resources-list" hidden>'
    + '<a href="https://en.wikipedia.org/wiki/Lunar_phase" target="_blank" rel="noopener" class="lunar-resource-link">📖 Wikipedia — Lunar Phase</a>'
    + '<a href="https://moon.nasa.gov/" target="_blank" rel="noopener" class="lunar-resource-link">🚀 NASA — Moon Facts</a>'
    + '<a href="https://www.timeanddate.com/moon/phases/" target="_blank" rel="noopener" class="lunar-resource-link">📅 Time & Date — Moon Calendar</a>'
    + '<a href="https://aa.usno.navy.mil/moon" target="_blank" rel="noopener" class="lunar-resource-link">⚓ USNO — Moon Data</a>'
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
  // Close the inspector panel first
  if (window.globalRightInspector && typeof window.globalRightInspector.closeSubPanel === 'function') {
    try { window.globalRightInspector.closeSubPanel(); } catch (_) {}
  }
  if (window.globalRightInspector && typeof window.globalRightInspector.close === 'function') {
    try { window.globalRightInspector.close(); } catch (_) {}
  }
  if (typeof window.globalShowToast === 'function') {
    window.globalShowToast('🧭 Setting up trip for ' + dateStr + '…', 'info');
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
      + '&details=' + encodeURIComponent(eventDesc || 'Lunar event from UL Trip Planner');
    if (typeof window.globalShowToast === 'function') {
      window.globalShowToast('📅 Opening Google Calendar for ' + eventTitle, 'info');
    }
    window.open(url, '_blank');
    return;
  }

  var L = LU();
  if (!L) return;
  var newMoons = L.lunarNextNewMoons(3);
  var icsData = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//UL Trip Planner//Lunar Forecast//EN'];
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
      // data is an array of day entries — find today's entry
      var todayStr = new Date().toISOString().slice(0, 10);
      var todayEntry = null;
      if (Array.isArray(data)) {
        for (var di = 0; di < data.length; di++) {
          var entry = data[di];
          var entryDate = entry.date || entry.timestamp || '';
          if (String(entryDate).slice(0, 10) === todayStr) {
            todayEntry = entry;
            break;
          }
        }
      }
      // Update hero card rise/set if we have location-aware times
      var riseSetEl = slotEl.querySelector('.lunar-hero-rise-set');
      if (!riseSetEl) return;
      if (todayEntry && (todayEntry.moonrise || todayEntry.moonset)) {
        var rise = todayEntry.moonrise || '--:--';
        var set = todayEntry.moonset || '--:--';
        riseSetEl.innerHTML = '🌅 Rise ' + rise + ' · 🌇 Set ' + set + ' <span class="lunar-loc-badge" title="Location-based data">📍</span>';
        // Update the warning chip to show success
        var warnChip = slotEl.querySelector('#lunar-loc-warning');
        if (warnChip) {
          warnChip.className = 'lunar-loc-warning';
          warnChip.innerHTML = '📍 <span>Moon data for your location</span>';
        }
      } else {
        // Data came back but no rise/set — show generic with note
        riseSetEl.innerHTML = riseSetEl.innerHTML + ' <span class="lunar-loc-badge" title="Approximate times">⚙️</span>';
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

  // Wire home base CTA (canonical pattern — matches FavouritesPanel + DiscoveryPanel)
  var homeCta = slotEl.querySelector('#lunar-hero-home');
  if (homeCta) {
    homeCta.addEventListener('click', function (ev) {
      ev.stopPropagation();
      if (window.globalRightInspector && typeof window.globalRightInspector.openSubPanel === 'function') {
        window.globalRightInspector.openSubPanel('set-location', { title: 'Set Home Location', icon: '📍' });
        _clearHomePoll();
        var prevHome = JSON.stringify(_readHomeLocation());
        _homePollTimer = setInterval(function () {
          var curHome = JSON.stringify(_readHomeLocation());
          if (curHome !== prevHome) {
            _clearHomePoll();
            if (slotEl && slotEl.isConnected) lunarForecastPanelMount(slotEl, props);
            return;
          }
          if (!document.querySelector('[data-subpanel="set-location"]')) {
            _clearHomePoll();
          }
        }, 500);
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
    searchInput.addEventListener('input', function () {
      var q = searchInput.value.toLowerCase().trim();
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
        var txt = gridItems[i].textContent.toLowerCase();
        var txtNorm = txt.replace(/\b0+(\d)/g, '$1');
        gridItems[i].style.display = (!q || txt.indexOf(q) !== -1 || (qNorm !== q && txtNorm.indexOf(qNorm) !== -1)) ? '' : 'none';
      }
      for (var j = 0; j < tableRows.length; j++) {
        var txt2 = tableRows[j].textContent.toLowerCase();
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
            window.globalShowToast('🔍 Filtered to: ' + label, 'info');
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
        window.globalShowToast('📅 Dark-sky windows exported as ICS. Open the .ics file to import into your calendar app (Google Calendar, Apple Calendar, Outlook).', 'info', 6000);
      }
      _exportLunarICS();
    });
  }

  // Wire plan trip buttons (dark sky cards + hero)
  var planBtns = slotEl.querySelectorAll('.lunar-plan-trip');
  for (var pt = 0; pt < planBtns.length; pt++) {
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

  // Wire illumination curve toggle from overflow menu
  var curveWrap = slotEl.querySelector('#lunar-illum-curve-wrap');
  var curveChips = slotEl.querySelectorAll('.panel-overflow-chk[data-curve]');
  var _curveVisible = true;
  try { _curveVisible = localStorage.getItem('lunar_curve_visible') !== 'hide'; } catch (_) {}
  if (curveWrap) curveWrap.classList.toggle('hidden', !_curveVisible);
  for (var cv = 0; cv < curveChips.length; cv++) {
    (function (chip) {
      chip.addEventListener('click', function () {
        var val = chip.getAttribute('data-curve');
        var show = val === 'show';
        for (var ck = 0; ck < curveChips.length; ck++) {
          curveChips[ck].classList.toggle('active', curveChips[ck].getAttribute('data-curve') === val);
        }
        _curveVisible = show;
        if (curveWrap) curveWrap.classList.toggle('hidden', !show);
        if (ovPopover) ovPopover.hidden = true;
        try { localStorage.setItem('lunar_curve_visible', show ? 'show' : 'hide'); } catch (_) {}
      });
    })(curveChips[cv]);
  }

  // Wire pagination prev/next buttons
  var prevBtn = slotEl.querySelector('#lunar-page-prev');
  var nextBtn = slotEl.querySelector('#lunar-page-next');
  if (prevBtn) {
    prevBtn.addEventListener('click', function () {
      var curr = _getLunarPageOffset();
      _setLunarPageOffset(Math.max(0, curr - _getLunarDays()));
      var wrapper = slotEl.closest ? slotEl.closest('.rail-sheet-wrapper') : null;
      if (wrapper) wrapper.classList.add('fullscreen');
      lunarForecastPanelMount(slotEl, props);
    });
  }
  if (nextBtn) {
    nextBtn.addEventListener('click', function () {
      var curr = _getLunarPageOffset();
      _setLunarPageOffset(curr + _getLunarDays());
      var wrapper = slotEl.closest ? slotEl.closest('.rail-sheet-wrapper') : null;
      if (wrapper) wrapper.classList.add('fullscreen');
      lunarForecastPanelMount(slotEl, props);
    });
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

function lunarForecastPanelUnmount() { _clearHomePoll(); }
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
