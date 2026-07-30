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
var _lunarPageDays = 60; // Default; overridden by _getLunarDays() at runtime
var _lunarPageKey = 'lunar_page_offset';
var _lunarDaysKey = 'lunar_page_days';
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

function _esc(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;')
    .replace(/>/g, '&gt;').replace(/\"/g, '&quot;');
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
      ? '<button type="button" class="lunar-calendar-btn lunar-cal-ev-btn">📅 Add to Calendar</button>'
      : '';
    var planTripBtn = showCalendar && planMoonTs
      ? '<button type="button" class="lunar-plan-btn lunar-plan-trip" data-newmoon="' + planMoonTs + '">🧭 Plan Trip</button>'
      : '';
    var circumference = 2 * Math.PI * 24;
    var dashOffset = circumference - (illum / 100) * circumference;
    return '<div class="lunar-hero">'
      + '<div class="lunar-hero-glyph" aria-hidden="true">' + glyph + '</div>'
      + '<div style="flex:1;min-width:0;">'
      + '<div class="lunar-hero-phase">' + phase + '</div>'
      + '<div class="lunar-hero-illum">' + illum + '% Illuminated</div>'
      + '<div class="lunar-hero-meta">Next full moon · ' + L.lunarDateLabel(nextFull) + '</div>'
      + '<div class="lunar-hero-meta lunar-hero-rise-set">🌅 Rise ' + rs.moonrise + ' · Set ' + rs.moonset + '</div>'
      + '<div class="lunar-hero-actions">'
      + '<div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap;">'
      + planTripBtn
      + calendarBtn
      + '</div>'
      + '<div class="lunar-hero-hint">' + hint + '</div>'
      + '</div>'
      + '</div>'
      + '<div class="lunar-illum-ring" aria-label="' + illum + '% illuminated">'
      + '<svg viewBox="0 0 56 56">'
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
      s += '<div class="lunar-cell lunar-night-clickable ' + L.lunarCellClass(f) + todayClass + '" data-night-idx="' + i + '" data-phase="' + L.lunarCellClass(f) + '" title="' + L.lunarDateLabel(d) + ' · ' + pname + ' · ' + il + '%" '
        + 'style="background:' + cellBg + ';border:1px solid ' + borderColor + ';color:' + txtColor + ';animation:fadeInUp 0.4s ease-out backwards;animation-delay:' + (cellIdx * 25) + 'ms;" '
        + 'aria-label="' + L.lunarDateLabel(d) + ' ' + pname + ' ' + il + '%" tabindex="0" role="gridcell">'
        + '<span class="lunar-cell-glyph">' + gl + '</span>'
        + '<span class="lunar-cell-day">' + d.getDate() + '</span>'
        + '<div class="lunar-cell-bar" style="height:' + Math.max(3, (il / 100) * 10) + 'px;opacity:' + (0.4 + (il / 100) * 0.6) + '"></div>'
        + '</div>';
    }
    s += '</div>';
    return s;
  }

  var lunarDays = _getLunarDays();
  var pageOffset = (props && typeof props.pageOffset === 'number') ? props.pageOffset : _getLunarPageOffset();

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
    + '<div style="display:flex;gap:8px;flex-wrap:wrap;">'
    + '<div class="lunar-dark-sky-card" style="flex:1;min-width:140px;animation-delay:0.1s">'
    + '<div class="lunar-dark-sky-label">🌑 New Moon</div>'
    + '<div class="lunar-dark-sky-range">' + L.lunarWindowLabel(newMoons[0]) + '</div>'
    + '<div class="lunar-dark-sky-desc">±2 night dark-sky window</div>'
    + '</div>'
    + '<div class="lunar-dark-sky-card" style="flex:1;min-width:140px;animation-delay:0.2s">'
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

  // Toolbar: search + overflow (⋯) menu
  html += '<div class="lunar-full-toolbar">'
    + '<div class="lunar-search-wrap">'
    + '<span class="lunar-search-icon" aria-hidden="true">🔍</span>'
    + '<input type="text" id="lunar-panel-search" placeholder="Filter by date or phase name…" class="search-input-canonical" />'
    + '</div>'
    + '<div class="panel-overflow-wrap" id="lunar-overflow-wrap">'
    + '<button class="panel-btn panel-btn-ghost panel-btn-sm panel-overflow-btn" id="lunar-overflow-btn" type="button" aria-label="More options">⋯</button>'
    + '<div class="panel-overflow-popover" id="lunar-overflow-popover" hidden>'
    + '<div class="panel-overflow-section">'
    + '<div class="panel-overflow-section-label">View</div>'
    + '<div class="panel-overflow-row">'
    + '<button class="panel-overflow-chk active" data-view="grid" type="button">🧩 Grid</button>'
    + '<button class="panel-overflow-chk" data-view="table" type="button">📋 Table</button>'
    + '<div class="panel-overflow-section">'
    + '<div class="panel-overflow-section-label">Days</div>'
    + '<div class="panel-overflow-row">'
    + '<button class="panel-overflow-chk' + (lunarDays === 28 ? ' active' : '') + '" data-days="28" type="button">📅 28 Days</button>'
    + '<button class="panel-overflow-chk' + (lunarDays === 60 ? ' active' : '') + '" data-days="60" type="button">📅 60 Days</button>'
    + '</div>'
    + '</div>'
    + '</div>'
    + '</div>'
    + '</div>';

  // Pagination nav bar
  var navLeftDisabled = pageOffset <= 0;
  var navRightLabel = 'Next ' + lunarDays + ' Days →';
  html += '<div class="lunar-page-nav">'
    + '<button class="lunar-page-btn' + (navLeftDisabled ? ' lunar-page-btn--disabled' : '') + '" id="lunar-page-prev" type="button"' + (navLeftDisabled ? ' disabled' : '') + '>← Prev ' + lunarDays + ' Days</button>'
    + '<span class="lunar-page-label">' + (pageOffset === 0 ? 'Current' : (pageOffset > 0 ? '+' + pageOffset + ' days' : pageOffset + ' days')) + '</span>'
    + '<button class="lunar-page-btn" id="lunar-page-next" type="button">' + navRightLabel + '</button>'
    + '</div>';

  // Stat pills row
  html += '<div class="lunar-stat-grid">'
    + '<div class="lunar-stat-pill"><div class="lunar-stat-icon">🌑</div><div><div class="lunar-stat-label">Next New Moon</div><div class="lunar-stat-value">' + L.lunarDateLabel(newMoons[0]) + '</div></div></div>'
    + '<div class="lunar-stat-pill"><div class="lunar-stat-icon">🌕</div><div><div class="lunar-stat-label">Next Full Moon</div><div class="lunar-stat-value">' + L.lunarDateLabel(nextFull) + '</div></div></div>'
    + '<div class="lunar-stat-pill"><div class="lunar-stat-icon">✨</div><div><div class="lunar-stat-label">Current Phase</div><div class="lunar-stat-value" style="font-size:14px">' + phase + '</div></div></div>'
    + '</div>';

  // Filter chips
  html += '<div class="lunar-filters">'
    + '<button class="chip lunar-filter-btn active" data-phase="all">🌑 All ' + lunarDays + ' Nights</button>'
    + '<button class="chip lunar-filter-btn" data-phase="new">🌑 Dark-Sky Windows</button>'
    + '<button class="chip lunar-filter-btn" data-phase="full">🌕 Full Moons</button>'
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
    + '<div class="lunar-dark-sky-card" style="flex:1;min-width:200px;animation-delay:0.1s">'
    + '<div class="lunar-dark-sky-label">🌑 Upcoming Dark-Sky Window</div>'
    + '<div class="lunar-dark-sky-range">' + L.lunarWindowLabel(newMoons[0]) + '</div>'
    + '<div class="lunar-dark-sky-desc">New moon ±2 nights — best for stargazing</div>'
    + '<div class="lunar-dark-sky-actions"><button type="button" class="lunar-plan-btn lunar-plan-trip" data-newmoon="' + newMoons[0].getTime() + '">🧭 Plan Trip</button></div>'
    + '</div>'
    + '<div class="lunar-dark-sky-card" style="flex:1;min-width:200px;animation-delay:0.2s">'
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
  var detailHtml = '<div class="lunar-detail-wrapper" style="padding:20px;font-family:\'Inter\',sans-serif;color:var(--text-primary,#f8fafc);">'
    + '<div class="lunar-detail-hero">'
    + '<div class="lunar-detail-glyph" aria-hidden="true">' + glyph + '</div>'
    + '<div style="flex:1;min-width:0;">'
    + '<div class="lunar-detail-phase">' + phase + '</div>'
    + '<div class="lunar-detail-illum">' + illum + '% Illuminated</div>'
    + '<div class="lunar-detail-meta">📅 ' + dateStr + '<br>Next full moon · ' + L.lunarDateLabel(nextFull) + '<br>🌅 Rise ' + rs.moonrise + ' · Set ' + rs.moonset + '</div>'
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
    + '<div style="display:flex;gap:8px;margin-top:8px;flex-wrap:wrap;align-items:center;">'
    + '<button type="button" class="lunar-plan-btn" onclick="_planTripFromDate(\'' + planDateStr + '\')">🧭 Plan Trip</button>'
    + '<button type="button" class="lunar-calendar-btn" onclick="_exportLunarICS(new Date(' + d.getTime() + '), \'' + phase + ' \u00B7 ' + dateStr + '\', \'' + _esc(hint) + '\')">📅 Calendar</button>'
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
      });
      document.addEventListener('click', function closePopover(e) {
        if (ovPopover.hidden) return;
        if (!ovWrap.contains(e.target)) ovPopover.hidden = true;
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

  // Wire search filter
  var searchInput = slotEl.querySelector('#lunar-panel-search');
  if (searchInput) {
    searchInput.addEventListener('input', function () {
      var q = searchInput.value.toLowerCase().trim();
      var gridItems = slotEl.querySelectorAll('#lunar-view-grid-container .lunar-night-clickable');
      var tableRows = slotEl.querySelectorAll('#lunar-view-table-container .lunar-night-clickable');
      for (var i = 0; i < gridItems.length; i++) {
        var txt = gridItems[i].textContent.toLowerCase();
        gridItems[i].style.display = (!q || txt.indexOf(q) !== -1) ? '' : 'none';
      }
      for (var j = 0; j < tableRows.length; j++) {
        var txt2 = tableRows[j].textContent.toLowerCase();
        tableRows[j].style.display = (!q || txt2.indexOf(q) !== -1) ? '' : 'none';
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

  // Wire hero calendar buttons (by class, handles re-renders)
  var calEvBtns = slotEl.querySelectorAll('.lunar-cal-ev-btn');
  for (var c = 0; c < calEvBtns.length; c++) {
    calEvBtns[c].addEventListener('click', function (ev) {
      ev.stopPropagation();
      _exportLunarICS();
    });
  }

  // Wire plan trip buttons (dark sky cards)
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
      if (window.globalShellMode && typeof window.globalShellMode.set === 'function') {
        window.globalShellMode.set('designing');
        setTimeout(function () {
          var canvas = document.getElementById('shell-canvas');
          if (canvas && typeof window.globalMountTripDesignerView === 'function') {
            window.globalMountTripDesignerView(canvas, { startDateOverride: dateStr });
          }
        }, 50);
      }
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

  // Wire pagination prev/next buttons
  var prevBtn = slotEl.querySelector('#lunar-page-prev');
  var nextBtn = slotEl.querySelector('#lunar-page-next');
  var _lunarNavDays = _getLunarDays();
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

function lunarForecastPanelUnmount() { /* no-op */ }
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
