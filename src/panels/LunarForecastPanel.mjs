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
 * All values are derived from a synodic-month model (reference new moon
 * 2024-01-11T11:57Z, period 29.53059 days) so the panel is self-contained and
 * needs no server round-trip.
 *
 * P.1: Removed auto-call to globalOpenLunarForecastInline. Content now renders
 * in the inspector slot using the CSS dual-pane pattern.
 *
 * NO `import` statements — GAS include-pipeline gotcha.
 * Tests: src/shell/shell.tests.js, src/panels/panel-content.tests.js
 */

var LUNAR_FORECAST_PANEL_ID = 'lunar';

function _esc(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;')
    .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

var _LUNAR_MONTHS = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
var _LUNAR_REF_NEW_MOON = Date.UTC(2024, 0, 11, 11, 57, 0); // 2024-01-11T11:57Z
var _LUNAR_SYNODIC_MS = 29.53059 * 24 * 3600 * 1000;

/** Fractional age (0..1) of the moon at a given epoch ms. 0 = new, 0.5 = full. */
function _lunarFrac(ms) {
  var f = ((ms - _LUNAR_REF_NEW_MOON) % _LUNAR_SYNODIC_MS) / _LUNAR_SYNODIC_MS;
  if (f < 0) f += 1;
  return f;
}

/** Illumination percent (0..100) for a fractional age. */
function _lunarIllum(frac) {
  return Math.round((1 - Math.cos(2 * Math.PI * frac)) / 2 * 100);
}

/** Phase name for a fractional age. */
function _lunarPhaseName(frac) {
  var names = ['New Moon', 'Waxing Crescent', 'First Quarter', 'Waxing Gibbous',
    'Full Moon', 'Waning Gibbous', 'Last Quarter', 'Waning Crescent'];
  return names[Math.round(frac * 8) % 8];
}

/** Emoji glyph for a fractional age. */
function _lunarGlyph(frac) {
  var glyphs = ['🌑', '🌒', '🌓', '🌔', '🌕', '🌖', '🌗', '🌘'];
  return glyphs[Math.round(frac * 8) % 8];
}

/** Short CSS-ish phase class name for the mini strip cells. */
function _lunarCellClass(frac) {
  var classes = ['new', 'wax-cres', 'first-q', 'wax-gib', 'full', 'wan-gib', 'last-q', 'wan-cres'];
  return classes[Math.round(frac * 8) % 8];
}

/** Background tint for a strip cell based on illumination. */
function _lunarCellBg(illum) {
  // brighter = lighter fill; new-moon = dark accent.
  var a = 0.10 + (illum / 100) * 0.55;
  return 'rgba(226,232,240,' + a.toFixed(2) + ')';
}

/**
 * Compute the next N New-Moon dates from now (best dark-sky windows).
 * @returns {Array<Date>}
 */
function _lunarNextNewMoons(count) {
  var out = [];
  var cyclesSince = (Date.now() - _LUNAR_REF_NEW_MOON) / _LUNAR_SYNODIC_MS;
  var nextCycle = Math.ceil(cyclesSince);
  for (var i = 0; i < count; i++) {
    out.push(new Date(_LUNAR_REF_NEW_MOON + (nextCycle + i) * _LUNAR_SYNODIC_MS));
  }
  return out;
}

/** Next full-moon date from now. */
function _lunarNextFullMoon() {
  var cyclesSince = (Date.now() - _LUNAR_REF_NEW_MOON) / _LUNAR_SYNODIC_MS;
  var cycleFrac = cyclesSince - Math.floor(cyclesSince);
  var nextFullCycle = Math.floor(cyclesSince) + (cycleFrac > 0.5 ? 1.5 : 0.5);
  return new Date(_LUNAR_REF_NEW_MOON + nextFullCycle * _LUNAR_SYNODIC_MS);
}

function _lunarDateLabel(d) {
  return _LUNAR_MONTHS[d.getMonth()] + ' ' + d.getDate();
}

/** Range label for a dark-sky window centred on a new moon (±2 nights). */
function _lunarWindowLabel(newMoon) {
  var start = new Date(newMoon.getTime() - 2 * 86400000);
  var end = new Date(newMoon.getTime() + 2 * 86400000);
  if (start.getMonth() === end.getMonth()) {
    return _LUNAR_MONTHS[start.getMonth()] + ' ' + start.getDate() + '\u2013' + end.getDate();
  }
  return _lunarDateLabel(start) + ' \u2013 ' + _lunarDateLabel(end);
}

/**
 * Build the panel body HTML string. Extracted from mount() so `getContent()`
 * can return the same markup without mutating any DOM node.
 * @param {object} [props]
 * @returns {string} HTML markup
 */
function _lunarForecastPanelBuildBodyHtml(props) {
  var now = Date.now();
  var frac = _lunarFrac(now);
  var illum = _lunarIllum(frac);
  var phase = _lunarPhaseName(frac);
  var glyph = _lunarGlyph(frac);
  var nextFull = _lunarNextFullMoon();
  var newMoons = _lunarNextNewMoons(2);

  var hint = illum >= 60
    ? 'Bright moonlight — great for night hiking'
    : (illum <= 20
      ? 'Dark skies — ideal for stargazing & astrophotography'
      : 'Partial moonlight — mixed visibility conditions');

  var lunarStyle = '<style>'
    + '@keyframes lunarPulse{0%,100%{box-shadow:0 0 20px rgba(6,182,212,0.25),0 0 60px rgba(6,182,212,0.1)}50%{box-shadow:0 0 30px rgba(6,182,212,0.45),0 0 80px rgba(6,182,212,0.2)}}'
    + '@keyframes lunarFloat{0%,100%{transform:translateY(0)}50%{transform:translateY(-6px)}}'
    + '@keyframes fadeInUp{from{opacity:0;transform:translateY(12px)}to{opacity:1;transform:translateY(0)}}'
    + '@keyframes shimmer{0%{background-position:-200% 0}100%{background-position:200% 0}}'
    + '@keyframes starTwinkle{0%,100%{opacity:0.4}50%{opacity:1}}'
    + '.lunar-hero{position:relative;display:flex;align-items:center;gap:20px;padding:24px;background:linear-gradient(135deg,rgba(6,182,212,0.08),rgba(99,102,241,0.06));border:1px solid rgba(6,182,212,0.2);border-radius:16px;margin-bottom:18px;animation:fadeInUp 0.5s ease-out}'
    + '.lunar-hero-glyph{font-size:72px;line-height:1;width:88px;height:88px;border-radius:20px;display:flex;align-items:center;justify-content:center;background:rgba(6,182,212,0.12);border:1px solid rgba(6,182,212,0.3);animation:lunarPulse 3s ease-in-out infinite, lunarFloat 4s ease-in-out infinite;position:relative;flex-shrink:0}'
    + '.lunar-hero-glyph::after{content:"";position:absolute;inset:-8px;border-radius:24px;background:radial-gradient(circle,rgba(6,182,212,0.15),transparent 70%);z-index:-1;animation:lunarPulse 3s ease-in-out infinite}'
    + '.lunar-hero-phase{font-size:22px;font-weight:800;color:var(--text-primary,#f8fafc);font-family:"Outfit",sans-serif;line-height:1.2}'
    + '.lunar-hero-illum{font-size:32px;font-weight:800;color:var(--accent,#06b6d4);font-family:"Outfit",sans-serif;margin-top:2px}'
    + '.lunar-hero-meta{font-size:12px;color:var(--text-secondary,#94a3b8);margin-top:6px;line-height:1.5}'
    + '.lunar-hero-hint{font-size:12px;color:var(--success,#10b981);font-weight:700;padding:4px 10px;background:rgba(16,185,129,0.1);border:1px solid rgba(16,185,129,0.25);border-radius:999px;display:inline-block}'
    + '.lunar-hero-actions{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-top:10px;flex-wrap:wrap}'
    + '.lunar-calendar-btn{padding:4px 8px;border-radius:var(--radius-sm,8px);font-size:10px;font-weight:600;border:1px solid rgba(16,185,129,0.3);background:rgba(16,185,129,0.12);color:var(--success,#10b981);cursor:pointer;transition:all 0.2s;white-space:nowrap;line-height:1.2;width:auto;flex-shrink:0}'
    + '.lunar-calendar-btn:hover{background:rgba(16,185,129,0.2)}'
    + '.lunar-section-title{font-size:11px;font-weight:800;color:var(--text-secondary,#94a3b8);text-transform:uppercase;letter-spacing:1px;margin-bottom:10px;display:flex;align-items:center;gap:8px}'
    + '.lunar-section-title::before{content:"";display:inline-block;width:3px;height:12px;background:var(--accent,#06b6d4);border-radius:2px}'
    + '.lunar-cell{position:relative;border-radius:10px;padding:8px 4px;display:flex;flex-direction:column;align-items:center;justify-content:center;cursor:pointer;transition:all 0.25s cubic-bezier(0.4,0,0.2,1);overflow:hidden}'
    + '.lunar-cell::before{content:"";position:absolute;inset:0;background:linear-gradient(135deg,transparent,rgba(255,255,255,0.03));opacity:0;transition:opacity 0.25s}'
    + '.lunar-cell:hover{transform:translateY(-3px) scale(1.05);box-shadow:0 8px 24px rgba(0,0,0,0.3)}'
    + '.lunar-cell:hover::before{opacity:1}'
    + '.lunar-cell.new{background:linear-gradient(135deg,rgba(15,23,42,0.9),rgba(30,41,59,0.7));border:1px solid rgba(6,182,212,0.35)}'
    + '.lunar-cell.full{background:linear-gradient(135deg,rgba(226,232,240,0.2),rgba(203,213,225,0.15));border:1px solid rgba(226,232,240,0.3)}'
    + '.lunar-cell .lunar-cell-glyph{font-size:18px;line-height:1;transition:transform 0.3s}'
    + '.lunar-cell:hover .lunar-cell-glyph{transform:scale(1.2)}'
    + '.lunar-cell .lunar-cell-day{font-size:9px;font-weight:700;margin-top:3px;opacity:0.8}'
    + '.lunar-cell .lunar-cell-bar{position:absolute;bottom:0;left:0;right:0;height:3px;background:var(--accent,#06b6d4);border-radius:0 0 10px 10px;opacity:0.7;transition:height 0.3s}'
    + '.lunar-cell:hover .lunar-cell-bar{height:5px;opacity:1}'
    + ':root{--lunar-text-dark:#0f172a;--lunar-text-light:#e2e8f0}'
    + '.lunar-dark-sky-card{position:relative;padding:14px 16px;background:linear-gradient(135deg,rgba(6,182,212,0.1),rgba(99,102,241,0.06));border:1px solid rgba(6,182,212,0.25);border-radius:12px;overflow:hidden;animation:fadeInUp 0.6s ease-out backwards;cursor:pointer;transition:all 0.3s}'
    + '.lunar-dark-sky-card:hover{transform:translateY(-2px);box-shadow:0 8px 24px rgba(6,182,212,0.15);border-color:rgba(6,182,212,0.4)}'
    + '.lunar-dark-sky-card::before{content:"";position:absolute;top:-50%;right:-30%;width:120px;height:120px;background:radial-gradient(circle,rgba(6,182,212,0.2),transparent 70%);border-radius:50%;pointer-events:none}'
    + '.lunar-dark-sky-card .lunar-dark-sky-label{font-size:10px;font-weight:800;color:var(--accent,#06b6d4);text-transform:uppercase;letter-spacing:0.8px;margin-bottom:4px}'
    + '.lunar-dark-sky-card .lunar-dark-sky-range{font-size:14px;font-weight:800;color:var(--text-primary,#f8fafc);font-family:"Outfit",sans-serif}'
    + '.lunar-dark-sky-card .lunar-dark-sky-desc{font-size:11px;color:var(--text-secondary,#94a3b8);margin-top:2px}'
    + '.lunar-star{position:absolute;width:2px;height:2px;background:#fff;border-radius:50%;animation:starTwinkle 2s ease-in-out infinite}'
    + '.lunar-illum-ring{position:relative;width:56px;height:56px;flex-shrink:0}'
    + '.lunar-illum-ring svg{width:100%;height:100%;transform:rotate(-90deg)}'
    + '.lunar-illum-ring .lunar-illum-value{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;font-size:11px;font-weight:800;color:var(--text-primary,#f8fafc);font-family:"Outfit",sans-serif}'     // View toggle CSS now uses shared .panel-view-toggle from _panel-primitives.css
    + '.lunar-stat-pill{display:flex;align-items:center;gap:10px;padding:12px 16px;background:rgba(255,255,255,0.03);border:1px solid rgba(255,255,255,0.08);border-radius:12px;transition:all 0.25s}'
    + '.lunar-stat-pill:hover{background:rgba(255,255,255,0.05);border-color:rgba(6,182,212,0.2);transform:translateY(-1px)}'
    + '.lunar-stat-pill .lunar-stat-icon{font-size:22px;width:36px;height:36px;border-radius:10px;display:flex;align-items:center;justify-content:center;background:rgba(6,182,212,0.1);border:1px solid rgba(6,182,212,0.2);flex-shrink:0}'
    + '.lunar-stat-pill .lunar-stat-label{font-size:10px;font-weight:700;color:var(--text-secondary,#94a3b8);text-transform:uppercase;letter-spacing:0.6px}'
    + '.lunar-stat-pill .lunar-stat-value{font-size:16px;font-weight:800;color:var(--text-primary,#f8fafc);font-family:"Outfit",sans-serif;margin-top:1px}'
    
    + '</style>';

  function heroPhaseCard(showCalendar, planMoonTs) {
    showCalendar = typeof showCalendar !== 'undefined' ? showCalendar : false;
    var calendarBtn = showCalendar
      ? '<button type="button" class="lunar-calendar-btn" onclick="_exportLunarICS()">📅 Add to Calendar</button>'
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
      + '<div class="lunar-hero-meta">Next full moon · ' + _lunarDateLabel(nextFull) + '</div>'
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

  function illumStrip(days) {
    var s = '<div class="lunar-grid">';
    for (var i = 0; i < days; i++) {
      var d = new Date(now + i * 86400000);
      var f = _lunarFrac(d.getTime());
      var il = _lunarIllum(f);
      var gl = _lunarGlyph(f);
      var pname = _lunarPhaseName(f);
      var isNew = _lunarCellClass(f) === 'new';
      var isFull = _lunarCellClass(f) === 'full';
      var cellBg = isNew ? 'linear-gradient(135deg,rgba(15,23,42,0.9),rgba(30,41,59,0.7))' : (isFull ? 'linear-gradient(135deg,rgba(226,232,240,0.2),rgba(203,213,225,0.15))' : _lunarCellBg(il));
      var borderColor = isNew ? 'rgba(6,182,212,0.35)' : (isFull ? 'rgba(226,232,240,0.3)' : 'rgba(255,255,255,0.08)');
      var txtColor = (il > 55 || isFull) ? 'var(--lunar-text-dark)' : 'var(--lunar-text-light)';
      s += '<div class="lunar-cell lunar-night-clickable ' + _lunarCellClass(f) + (i === 0 ? ' lunar-cell-today' : '') + '" data-night-idx="' + i + '" data-phase="' + _lunarCellClass(f) + '" title="' + _lunarDateLabel(d) + ' · ' + pname + ' · ' + il + '%" '
        + 'style="background:' + cellBg + ';border:1px solid ' + borderColor + ';color:' + txtColor + ';animation:fadeInUp 0.4s ease-out backwards;animation-delay:' + (i * 25) + 'ms;" '
        + 'aria-label="' + _lunarDateLabel(d) + ' ' + pname + ' ' + il + '%">'
        + '<span class="lunar-cell-glyph">' + gl + '</span>'
        + '<span class="lunar-cell-day">' + d.getDate() + '</span>'
        + '<div class="lunar-cell-bar" style="height:' + Math.max(3, (il / 100) * 10) + 'px;opacity:' + (0.4 + (il / 100) * 0.6) + '"></div>'
        + '</div>';
    }
    s += '</div>';
    return s;
  }

  // ── Condensed view ──
  var html = '<div class="sheet-condensed">';
  html += lunarStyle;
  html += '<div style="padding:14px 16px 8px;position:relative;">'
    + '<div style="font-size:24px;margin-bottom:3px;animation:lunarFloat 4s ease-in-out infinite">🌙</div>'
    + '<div class="panel-condensed-title">Lunar Forecast</div>'
    + '<div class="panel-condensed-sub">28-day moon phases, illumination & dark-sky windows</div>'
    + '</div>';

  html += heroPhaseCard();

  html += '<div style="padding:0 16px 8px;"><div class="lunar-section-title"><span>Next 10 Nights</span></div>'
    + illumStrip(10) + '</div>';

  html += '<div style="padding:0 16px 8px;"><div class="lunar-section-title"><span>Dark-Sky Windows</span></div>'
    + '<div style="display:flex;gap:8px;flex-wrap:wrap;">'
    + '<div class="lunar-dark-sky-card" style="flex:1;min-width:140px;animation-delay:0.1s">'
    + '<div class="lunar-dark-sky-label">🌑 New Moon</div>'
    + '<div class="lunar-dark-sky-range">' + _lunarWindowLabel(newMoons[0]) + '</div>'
    + '<div class="lunar-dark-sky-desc">±2 night dark-sky window</div>'
    + '</div>'
    + '<div class="lunar-dark-sky-card" style="flex:1;min-width:140px;animation-delay:0.2s">'
    + '<div class="lunar-dark-sky-label">🌑 New Moon</div>'
    + '<div class="lunar-dark-sky-range">' + _lunarWindowLabel(newMoons[1]) + '</div>'
    + '<div class="lunar-dark-sky-desc">±2 night dark-sky window</div>'
    + '</div>'
    + '</div></div>';

  html += '<button type="button" class="panel-open-full-btn" id="lunar-panel-open-full"><span style="font-size:15px">⛶</span> Open Full 28-Day Forecast</button>'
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
    + '</div>'
    + '</div>'
    + '</div>'
    + '</div>'
    + '</div>';

  // Stat pills row
  html += '<div class="lunar-stat-grid">'
    + '<div class="lunar-stat-pill"><div class="lunar-stat-icon">🌑</div><div><div class="lunar-stat-label">Next New Moon</div><div class="lunar-stat-value">' + _lunarDateLabel(newMoons[0]) + '</div></div></div>'
    + '<div class="lunar-stat-pill"><div class="lunar-stat-icon">🌕</div><div><div class="lunar-stat-label">Next Full Moon</div><div class="lunar-stat-value">' + _lunarDateLabel(nextFull) + '</div></div></div>'
    + '<div class="lunar-stat-pill"><div class="lunar-stat-icon">✨</div><div><div class="lunar-stat-label">Current Phase</div><div class="lunar-stat-value" style="font-size:14px">' + phase + '</div></div></div>'
    + '</div>';

  // Filter chips
  html += '<div class="lunar-filters" style="display:flex;gap:6px;margin-bottom:16px;flex-wrap:nowrap;overflow-x:auto;">'
    + '<button class="chip lunar-filter-btn active" data-phase="all" style="padding:6px 14px;border-radius:999px;border:1px solid rgba(6,182,212,0.4);background:rgba(6,182,212,0.18);color:var(--accent,#06b6d4);font-size:11px;font-weight:700;cursor:pointer;white-space:nowrap;">🌑 All 28 Nights</button>'
    + '<button class="chip lunar-filter-btn" data-phase="new" style="padding:6px 14px;border-radius:999px;border:1px solid var(--border-mockup,rgba(255,255,255,0.08));background:rgba(255,255,255,0.03);color:var(--text-secondary,#94a3b8);font-size:11px;font-weight:600;cursor:pointer;white-space:nowrap;">🌑 Dark-Sky Windows</button>'
    + '<button class="chip lunar-filter-btn" data-phase="full" style="padding:6px 14px;border-radius:999px;border:1px solid var(--border-mockup,rgba(255,255,255,0.08));background:rgba(255,255,255,0.03);color:var(--text-secondary,#94a3b8);font-size:11px;font-weight:600;cursor:pointer;white-space:nowrap;">🌕 Full Moons</button>'
    + '</div>';

  // 28-Day Grid
  html += '<div id="lunar-view-grid-container" style="display:block;margin-bottom:16px;">'
    + '<div class="lunar-section-title"><span>28-Day Lunar Cycle</span></div>'
    + illumStrip(28)
    + '</div>';

  // Table
  html += '<div class="lunar-table-wrap" id="lunar-view-table-container">'
    + '<table class="lunar-table">'
    + '<thead>'
    + '<tr><th style="padding:10px;width:36px;"></th><th class="lunar-sort-th" data-sort="date" style="padding:10px;">Date ⇅</th><th class="lunar-sort-th" data-sort="phase" style="padding:10px;">Phase Name ⇅</th><th class="lunar-sort-th" data-sort="illum" style="padding:10px;">Illumination ⇅</th><th class="lunar-sort-th" data-sort="vis" style="padding:10px;">Visibility ⇅</th><th style="padding:10px;text-align:right;">Action</th></tr>'
    + '</thead><tbody>';
  for (var k = 0; k < 28; k++) {
    var td = new Date(now + k * 86400000);
    var tf = _lunarFrac(td.getTime());
    var til = _lunarIllum(tf);
    var tgl = _lunarGlyph(tf);
    var tpname = _lunarPhaseName(tf);
    var trat = til <= 20 ? '🌌 Ideal Stargazing' : (til >= 70 ? '🌕 Bright Moonlight' : '🌓 Moderate Sky');
    html += '<tr class="lunar-night-clickable ' + _lunarCellClass(tf) + '" data-night-idx="' + k + '" data-phase="' + _lunarCellClass(tf) + '" style="border-bottom:1px solid rgba(255,255,255,0.04);cursor:pointer;transition:background 0.2s;" onmouseenter="this.style.background=\'rgba(255,255,255,0.03)\'" onmouseleave="this.style.background=\'transparent\'">'
      + '<td style="padding:10px;font-size:18px;">' + tgl + '</td>'
      + '<td style="padding:10px;font-weight:700;color:var(--text-primary,#f8fafc);font-family:\'Outfit\',sans-serif;">' + _lunarDateLabel(td) + '</td>'
      + '<td style="padding:10px;color:var(--text-secondary,#94a3b8);">' + tpname + '</td>'
      + '<td style="padding:10px;color:var(--accent,#06b6d4);font-weight:700;">' + til + '%</td>'
      + '<td style="padding:10px;color:' + (til <= 20 ? 'var(--success,#10b981)' : 'var(--text-secondary,#94a3b8)') + ';font-weight:600;">' + trat + '</td>'
      + '<td style="padding:10px;text-align:right;"><button type="button" class="btn" style="padding:4px 10px;border-radius:6px;font-size:10px;font-weight:700;border:1px solid rgba(6,182,212,0.3);background:rgba(6,182,212,0.1);color:var(--accent,#06b6d4);cursor:pointer;transition:all 0.2s;" onmouseenter="this.style.background=\'rgba(6,182,212,0.2)\'" onmouseleave="this.style.background=\'rgba(6,182,212,0.1)\'">Inspect</button></td>'
      + '</tr>';
  }
  html += '</tbody></table></div>';

  // Dark-sky callout
  html += '<div style="margin-top:16px;display:flex;gap:12px;flex-wrap:wrap;">'
    + '<div class="lunar-dark-sky-card" style="flex:1;min-width:200px;animation-delay:0.1s">'
    + '<div class="lunar-dark-sky-label">🌑 Upcoming Dark-Sky Window</div>'
    + '<div class="lunar-dark-sky-range">' + _lunarWindowLabel(newMoons[0]) + '</div>'
    + '<div class="lunar-dark-sky-desc">New moon ±2 nights — best for stargazing</div>'
    + '<div class="lunar-dark-sky-actions"><button type="button" class="lunar-plan-btn lunar-plan-trip" data-newmoon="' + newMoons[0].getTime() + '">🧭 Plan Trip</button></div>'
    + '</div>'
    + '<div class="lunar-dark-sky-card" style="flex:1;min-width:200px;animation-delay:0.2s">'
    + '<div class="lunar-dark-sky-label">🌑 Next Dark-Sky Window</div>'
    + '<div class="lunar-dark-sky-range">' + _lunarWindowLabel(newMoons[1]) + '</div>'
    + '<div class="lunar-dark-sky-desc">New moon ±2 nights — plan astro trips here</div>'
    + '<div class="lunar-dark-sky-actions"><button type="button" class="lunar-plan-btn lunar-plan-trip" data-newmoon="' + newMoons[1].getTime() + '">🧭 Plan Trip</button></div>'
    + '</div>'
    + '</div>';

  html += '</div>';
  return html;
}

/** Open detail subpanel overlay for a selected lunar night. */
function _openLunarNightDetail(nightIndex) {
  var now = Date.now();
  var d = new Date(now + nightIndex * 86400000);
  var f = _lunarFrac(d.getTime());
  var illum = _lunarIllum(f);
  var phase = _lunarPhaseName(f);
  var glyph = _lunarGlyph(f);
  var dateStr = _lunarDateLabel(d);
  var nextFull = _lunarNextFullMoon();

  var hint = illum >= 60
    ? 'Bright moonlight — great for night hiking'
    : (illum <= 20
      ? 'Dark skies — ideal for stargazing & astrophotography'
      : 'Partial moonlight — mixed visibility conditions');

  var detailStyle = '<style>'
    + '@keyframes lunarPulse{0%,100%{box-shadow:0 0 20px rgba(6,182,212,0.25),0 0 60px rgba(6,182,212,0.1)}50%{box-shadow:0 0 30px rgba(6,182,212,0.45),0 0 80px rgba(6,182,212,0.2)}}'
    + '@keyframes lunarFloat{0%,100%{transform:translateY(0)}50%{transform:translateY(-6px)}}'
    + '@keyframes fadeInUp{from{opacity:0;transform:translateY(12px)}to{opacity:1;transform:translateY(0)}}'
    + '.lunar-detail-hero{position:relative;display:flex;align-items:center;gap:20px;padding:24px;background:linear-gradient(135deg,rgba(6,182,212,0.08),rgba(99,102,241,0.06));border:1px solid rgba(6,182,212,0.2);border-radius:16px;margin-bottom:18px;animation:fadeInUp 0.5s ease-out}'
    + '.lunar-detail-glyph{font-size:72px;line-height:1;width:88px;height:88px;border-radius:20px;display:flex;align-items:center;justify-content:center;background:rgba(6,182,212,0.12);border:1px solid rgba(6,182,212,0.3);animation:lunarPulse 3s ease-in-out infinite, lunarFloat 4s ease-in-out infinite;position:relative;flex-shrink:0}'
    + '.lunar-detail-glyph::after{content:"";position:absolute;inset:-8px;border-radius:24px;background:radial-gradient(circle,rgba(6,182,212,0.15),transparent 70%);z-index:-1;animation:lunarPulse 3s ease-in-out infinite}'
    + '.lunar-detail-phase{font-size:22px;font-weight:800;color:var(--text-primary,#f8fafc);font-family:"Outfit",sans-serif;line-height:1.2}'
    + '.lunar-detail-illum{font-size:32px;font-weight:800;color:var(--accent,#06b6d4);font-family:"Outfit",sans-serif;margin-top:2px}'
    + '.lunar-detail-meta{font-size:12px;color:var(--text-secondary,#94a3b8);margin-top:6px;line-height:1.5}'
    + '.lunar-detail-hint{font-size:12px;color:var(--success,#10b981);font-weight:700;margin-top:8px;padding:6px 12px;background:rgba(16,185,129,0.1);border:1px solid rgba(16,185,129,0.25);border-radius:999px;display:inline-block}'
    + '.lunar-detail-ring{position:relative;width:56px;height:56px;flex-shrink:0}'
    + '.lunar-detail-ring svg{width:100%;height:100%;transform:rotate(-90deg)}'
    + '.lunar-detail-ring .lunar-detail-ring-value{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;font-size:11px;font-weight:800;color:var(--text-primary,#f8fafc);font-family:"Outfit",sans-serif}'
    + '.lunar-detail-body{display:flex;flex-direction:column;gap:12px;line-height:1.6;font-size:13px;color:var(--text-secondary,#94a3b8);margin-top:4px}'
    + '.lunar-detail-body p{margin:0}'
    + '.lunar-detail-body strong{color:var(--text-primary,#f8fafc)}'
    + '</style>';

  var circumference = 2 * Math.PI * 24;
  var dashOffset = circumference - (illum / 100) * circumference;
  var detailHtml = detailStyle
    + '<div style="padding:20px;font-family:\'Inter\',sans-serif;color:var(--text-primary,#f8fafc);">'
    + '<div class="lunar-detail-hero">'
    + '<div class="lunar-detail-glyph" aria-hidden="true">' + glyph + '</div>'
    + '<div style="flex:1;min-width:0;">'
    + '<div class="lunar-detail-phase">' + phase + '</div>'
    + '<div class="lunar-detail-illum">' + illum + '% Illuminated</div>'
    + '<div class="lunar-detail-meta">📅 ' + dateStr + '<br>Next full moon · ' + _lunarDateLabel(nextFull) + '</div>'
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
    + '<p><strong>Astrophotography Rating:</strong> ' + (illum <= 20 ? '🌟 Excellent (Bortle 1–4 dark sky suitability)' : '🌖 Moderate to Poor (Moon glare washes out faint nebulae)') + '</p>'
    + '<button type="button" class="lunar-calendar-btn" onclick="_exportLunarICS(new Date(' + d.getTime() + '), \'' + phase + ' · ' + dateStr + '\', \'' + _esc(hint) + '\')" style="align-self:flex-end;">📅 Calendar</button>'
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

  var newMoons = _lunarNextNewMoons(3);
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
}

/**
 * Mount the Lunar Forecast panel into the inspector slot.
 * @param {HTMLElement} slotEl
 * @param {object} [props]
 */
function lunarForecastPanelMount(slotEl, props) {
  if (!slotEl) return;
  slotEl.innerHTML = _lunarForecastPanelBuildBodyHtml(props);

  var cta = slotEl.querySelector('#lunar-panel-open-full');
  if (cta) {
    cta.addEventListener('click', function () {
      var wrapper = slotEl.closest ? slotEl.closest('.rail-sheet-wrapper') : null;
      if (wrapper) wrapper.classList.add('fullscreen');
    });
  }

  // Wire overflow (⋯) menu — view toggle + refresh
  var ovWrap = slotEl.querySelector('#lunar-overflow-wrap');
  if (ovWrap) {
    var ovBtn = slotEl.querySelector('#lunar-overflow-btn');
    var ovPopover = slotEl.querySelector('#lunar-overflow-popover');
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
          filterChips[k].style.background = 'rgba(255,255,255,0.03)';
          filterChips[k].style.borderColor = 'var(--border-mockup,rgba(255,255,255,0.08))';
          filterChips[k].style.color = 'var(--text-secondary,#94a3b8)';
        }
        btn.style.background = 'rgba(6,182,212,0.18)';
        btn.style.borderColor = 'rgba(6,182,212,0.4)';
        btn.style.color = 'var(--accent,#06b6d4)';

        var phase = btn.getAttribute('data-phase');
        var items = slotEl.querySelectorAll('.lunar-night-clickable');
        for (var i = 0; i < items.length; i++) {
          var itemPhase = items[i].getAttribute('data-phase');
          items[i].style.display = (phase === 'all' || itemPhase === phase) ? '' : 'none';
        }
      });
    })(filterChips[f]);
  }

  // Wire night cell clicks → open detail subpanel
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
    })(clickables[m]);
  }

  // Wire hero calendar buttons
  var calBtns = slotEl.querySelectorAll('.lunar-calendar-btn');
  for (var c = 0; c < calBtns.length; c++) {
    calBtns[c].addEventListener('click', function (ev) {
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

  // Wire sortable table headers
  var lunarTableBody = slotEl.querySelector('.lunar-table tbody');
  var lunarSortThs = slotEl.querySelectorAll('.lunar-sort-th');

  function _sortLunarTable(column, asc) {
    if (!lunarTableBody) return;
    var rows = Array.prototype.slice.call(lunarTableBody.querySelectorAll('tr'));
    if (!rows.length) return;
    // Remove any group-header rows (they span all columns)
    var dataRows = rows.filter(function (r) { return r.querySelector('td') && !r.querySelector('td[colspan]'); });
    dataRows.sort(function (a, b) {
      var va, vb;
      if (column === 'date') {
        va = a.cells[1] ? a.cells[1].textContent.trim() : '';
        vb = b.cells[1] ? b.cells[1].textContent.trim() : '';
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
      if (column === 'illum') {
        return asc ? va - vb : vb - va;
      }
      return asc ? (va < vb ? -1 : va > vb ? 1 : 0) : (va < vb ? 1 : va > vb ? -1 : 0);
    });
    // Re-append sorted rows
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
