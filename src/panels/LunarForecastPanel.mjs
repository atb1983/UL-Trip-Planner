/**
 * LunarForecastPanel — P5.4 / P.1 PR-N — inspector-slot adapter for Lunar Forecast.
 * ===================================================================================
 *
 * Renders the moon forecast into the inspector slot, mirroring the dashboard
 * mockup's #sheet-lunar:
 *   - Condensed: current-phase card (icon, phase + illumination%, moonrise/set
 *     hint) + a 10-night illumination strip + best dark-sky windows.
 *   - Full: same current-phase card + a 20-day phase calendar strip + a
 *     dark-sky callout listing the next New-Moon windows.
 *
 * All values are derived from a synodic-month model (reference new moon
 * 2024-01-11T11:57Z, period 29.53059 days) so the panel is self-contained and
 * needs no server round-trip — the full dialog (globalOpenLunarForecastInline)
 * provides the location-accurate moonrise/moonset times.
 *
 * P.1: Removed auto-call to globalOpenLunarForecastInline (opens in the
 * permanently hidden #setup-view). Content now renders in the inspector slot.
 *
 * NO `import` statements — GAS include-pipeline gotcha.
 * Tests: src/shell/shell.tests.js, src/panels/panel-content.tests.js
 */

var LUNAR_FORECAST_PANEL_ID = 'lunar';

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
    ? '✓ Good for night hiking · bright moonlight'
    : (illum <= 20
      ? '✓ Dark skies · ideal for stargazing & astrophotography'
      : 'Partial moonlight · mixed visibility');

  // Current-phase card (shared between condensed + full)
  function phaseCard() {
    return '<div class="lunar-current" style="display:flex;align-items:center;gap:14px;padding:16px 20px;background:rgba(255,255,255,0.03);border:1px solid var(--border-mockup,rgba(255,255,255,0.08));border-radius:12px;margin-bottom:14px;">'
      + '<div class="lunar-current-icon" aria-hidden="true" style="font-size:42px;line-height:1;width:52px;height:52px;border-radius:12px;display:flex;align-items:center;justify-content:center;background:rgba(6,182,212,0.12);border:1px solid rgba(6,182,212,0.25);">' + glyph + '</div>'
      + '<div class="lunar-current-info" style="min-width:0;flex:1;">'
      + '<div class="lunar-current-phase" style="font-size:16px;font-weight:800;color:var(--text-primary,#f8fafc);font-family:\'Outfit\',sans-serif;">' + phase + ' · <span style="color:var(--accent,#06b6d4);">' + illum + '%</span></div>'
      + '<div class="lunar-current-meta" style="font-size:11px;color:var(--text-secondary,#94a3b8);margin-top:2px;">Next full moon · ' + _lunarDateLabel(nextFull) + '</div>'
      + '<div class="lunar-current-meta hint" style="font-size:11px;color:var(--accent,#06b6d4);font-weight:700;margin-top:4px;">' + hint + '</div>'
      + '</div></div>';
  }

  // Illumination strip for the next `days` nights
  function illumStrip(days) {
    var s = '<div class="lunar-mini" aria-hidden="true" style="display:grid;grid-template-columns:repeat(auto-fill, minmax(32px, 1fr));gap:6px;padding:4px 0;">';
    for (var i = 0; i < days; i++) {
      var d = new Date(now + i * 86400000);
      var f = _lunarFrac(d.getTime());
      var il = _lunarIllum(f);
      var gl = _lunarGlyph(f);
      var pname = _lunarPhaseName(f);
      s += '<div class="lunar-cell lunar-night-clickable ' + _lunarCellClass(f) + '" data-night-idx="' + i + '" title="' + _lunarDateLabel(d) + ' · ' + pname + ' · ' + il + '%" '
        + 'style="border-radius:8px;padding:6px 2px;display:flex;flex-direction:column;align-items:center;justify-content:center;'
        + 'font-size:10px;font-weight:700;color:' + (il > 55 ? '#0f172a' : '#e2e8f0') + ';background:' + _lunarCellBg(il) + ';border:1px solid rgba(255,255,255,0.08);cursor:pointer;transition:transform 0.15s;">'
        + '<span style="font-size:12px;line-height:1;">' + gl + '</span>'
        + '<span style="margin-top:3px;font-size:9px;">' + d.getDate() + '</span>'
        + '</div>';
    }
    s += '</div>';
    return s;
  }

  // ── Condensed view ──
  var html = '<div class="sheet-condensed" style="font-family:\'Inter\',sans-serif;">';
  html += '<div style="padding:18px 20px 10px;">'
    + '<div style="font-size:24px;margin-bottom:6px">🌙</div>'
    + '<div style="font-size:15px;font-weight:800;color:var(--text-primary,#f8fafc);font-family:\'Outfit\',sans-serif">Lunar Forecast</div>'
    + '<div style="font-size:11px;color:var(--text-secondary,#94a3b8);margin-top:3px">Moon phases, illumination & dark-sky windows</div>'
    + '</div>';

  html += phaseCard();

  html += '<div class="mini-section" style="padding:0 20px 10px;"><div class="mini-h" style="font-size:11px;font-weight:700;color:var(--text-secondary,#94a3b8);text-transform:uppercase;letter-spacing:0.8px;margin-bottom:8px;"><span>Next 10 Nights Illumination</span></div>'
    + illumStrip(10) + '</div>';

  html += '<div class="mini-section" style="padding:0 20px;"><div class="mini-h" style="font-size:11px;font-weight:700;color:var(--text-secondary,#94a3b8);text-transform:uppercase;letter-spacing:0.8px;margin-bottom:8px;"><span>Best Dark-Sky Windows</span></div>'
    + '<div class="lunar-callout" style="display:flex;gap:8px;flex-wrap:wrap;">'
    + '<span class="lunar-good-day" style="font-size:11px;font-weight:700;background:rgba(6,182,212,0.12);border:1px solid rgba(6,182,212,0.3);color:var(--accent,#06b6d4);padding:6px 12px;border-radius:999px;cursor:pointer;">🌑 ' + _lunarWindowLabel(newMoons[0]) + '</span>'
    + '<span class="lunar-good-day" style="font-size:11px;font-weight:700;background:rgba(6,182,212,0.12);border:1px solid rgba(6,182,212,0.3);color:var(--accent,#06b6d4);padding:6px 12px;border-radius:999px;cursor:pointer;">🌑 ' + _lunarWindowLabel(newMoons[1]) + '</span>'
    + '</div></div>';

  html += '<button type="button" style="display:flex;align-items:center;justify-content:center;gap:8px;width:calc(100% - 40px);margin:14px 20px;'
    + 'padding:12px;border:1px solid rgba(6,182,212,0.3);border-radius:var(--radius-sm,8px);background:rgba(6,182,212,0.08);'
    + 'color:var(--accent,#06b6d4);font-size:13px;font-weight:700;cursor:pointer;transition:all 0.15s;" '
    + 'id="lunar-panel-open-full"><span style="font-size:15px">⛶</span> Open Full Lunar Forecast</button>'
    + '</div>';

  // ── Full-only view (Widget Gallery architecture reskin) ──
  html += '<div class="sheet-full-only" style="padding:16px 20px 24px;font-family:\'Inter\',sans-serif;">'
    // Header Toolbar
    + '<div style="display:flex;align-items:center;gap:8px;margin-bottom:16px;flex-wrap:wrap;border-bottom:1px solid var(--border-mockup,rgba(255,255,255,0.08));padding-bottom:12px;">'
    +   '<div style="position:relative;flex:1;min-width:180px;">'
    +     '<span style="position:absolute;left:12px;top:50%;transform:translateY(-50%);font-size:13px;color:var(--text-tertiary,#64748b)">🔍</span>'
    +     '<input type="text" id="lunar-panel-search" placeholder="Filter by date or phase name…" style="width:100%;padding:8px 12px 8px 34px;background:rgba(255,255,255,0.04);border:1px solid var(--border-mockup,rgba(255,255,255,0.08));border-radius:var(--radius-sm,8px);color:var(--text-primary,#f8fafc);font-size:12px;outline:none;" />'
    +   '</div>'
    +   '<div style="display:flex;gap:6px;flex-shrink:0;">'
    +     '<button type="button" class="btn lunar-view-btn active" id="lunar-btn-grid" style="padding:7px 12px;border-radius:var(--radius-sm,8px);font-size:11px;font-weight:600;border:1px solid rgba(6,182,212,0.4);background:rgba(6,182,212,0.18);color:var(--accent,#06b6d4);cursor:pointer;">🧩 30-Day Grid</button>'
    +     '<button type="button" class="btn lunar-view-btn" id="lunar-btn-table" style="padding:7px 12px;border-radius:var(--radius-sm,8px);font-size:11px;font-weight:600;border:1px solid var(--border-mockup,rgba(255,255,255,0.08));background:rgba(255,255,255,0.04);color:var(--text-secondary,#94a3b8);cursor:pointer;">📋 Log Table</button>'
    +     '<button type="button" class="btn" id="lunar-btn-calendar" style="padding:7px 12px;border-radius:var(--radius-sm,8px);font-size:11px;font-weight:600;border:1px solid rgba(16,185,129,0.3);background:rgba(16,185,129,0.12);color:var(--success,#10b981);cursor:pointer;white-space:nowrap;">📅 Export Dark-Sky ICS</button>'
    +   '</div>'
    + '</div>';

  html += phaseCard();

  // Category Filter Chips
  html += '<div class="lunar-filters" style="display:flex;gap:6px;margin-bottom:16px;flex-wrap:wrap;">'
    + '<button class="chip lunar-filter-btn active" data-phase="all" style="padding:6px 14px;border-radius:999px;border:1px solid rgba(6,182,212,0.4);background:rgba(6,182,212,0.18);color:var(--accent,#06b6d4);font-size:11px;font-weight:700;cursor:pointer;">🌑 All 30 Nights</button>'
    + '<button class="chip lunar-filter-btn" data-phase="new" style="padding:6px 14px;border-radius:999px;border:1px solid var(--border-mockup,rgba(255,255,255,0.08));background:rgba(255,255,255,0.03);color:var(--text-secondary,#94a3b8);font-size:11px;font-weight:600;cursor:pointer;">🌑 Dark-Sky Windows</button>'
    + '<button class="chip lunar-filter-btn" data-phase="full" style="padding:6px 14px;border-radius:999px;border:1px solid var(--border-mockup,rgba(255,255,255,0.08));background:rgba(255,255,255,0.03);color:var(--text-secondary,#94a3b8);font-size:11px;font-weight:600;cursor:pointer;">🌕 Full Moons</button>'
    + '</div>';

  // 30-Day Grid Container
  html += '<div id="lunar-view-grid-container" style="display:block;margin-bottom:16px;">'
    + '<div style="font-size:11px;font-weight:800;color:var(--text-secondary,#94a3b8);text-transform:uppercase;letter-spacing:0.8px;margin-bottom:8px;">30-Day Lunar Cycle Grid</div>'
    + illumStrip(30)
    + '</div>';

  // Table View Container (hidden by default)
  html += '<div id="lunar-view-table-container" style="display:none;width:100%;overflow-x:auto;">'
    + '<table style="width:100%;border-collapse:collapse;font-size:12px;text-align:left;">'
    + '<thead style="border-bottom:1px solid var(--border-mockup,rgba(255,255,255,0.08));color:var(--text-secondary,#94a3b8);font-size:11px;text-transform:uppercase;">'
    + '<tr><th style="padding:10px;width:36px;"></th><th style="padding:10px;">Date</th><th style="padding:10px;">Phase Name</th><th style="padding:10px;">Illumination</th><th style="padding:10px;">Visibility / Rating</th><th style="padding:10px;text-align:right;">Action</th></tr>'
    + '</thead>'
    + '<tbody>';
  for (var k = 0; k < 30; k++) {
    var td = new Date(now + k * 86400000);
    var tf = _lunarFrac(td.getTime());
    var til = _lunarIllum(tf);
    var tgl = _lunarGlyph(tf);
    var tpname = _lunarPhaseName(tf);
    var trat = til <= 20 ? '🌌 Ideal Stargazing' : (til >= 70 ? '🌕 Bright Moonlight' : '🌓 Moderate Sky');
    html += '<tr class="lunar-night-clickable" data-night-idx="' + k + '" style="border-bottom:1px solid rgba(255,255,255,0.04);cursor:pointer;">'
      + '<td style="padding:10px;font-size:18px;">' + tgl + '</td>'
      + '<td style="padding:10px;font-weight:700;color:var(--text-primary,#f8fafc);font-family:\'Outfit\',sans-serif;">' + _lunarDateLabel(td) + '</td>'
      + '<td style="padding:10px;color:var(--text-secondary,#94a3b8);">' + tpname + '</td>'
      + '<td style="padding:10px;color:var(--accent,#06b6d4);font-weight:700;">' + til + '%</td>'
      + '<td style="padding:10px;color:' + (til <= 20 ? 'var(--success,#10b981)' : 'var(--text-secondary,#94a3b8)') + ';font-weight:600;">' + trat + '</td>'
      + '<td style="padding:10px;text-align:right;"><button type="button" class="btn" style="padding:4px 8px;border-radius:6px;font-size:10px;font-weight:700;border:1px solid rgba(6,182,212,0.3);background:rgba(6,182,212,0.1);color:var(--accent,#06b6d4);">Inspect</button></td>'
      + '</tr>';
  }
  html += '</tbody></table></div>';

  // Dark-Sky Callout Card
  html += '<div style="margin-top:16px;background:rgba(6,182,212,0.06);border:1px solid rgba(6,182,212,0.18);border-radius:12px;padding:14px 16px;">'
    + '<div style="font-size:11px;font-weight:800;color:var(--text-secondary,#94a3b8);text-transform:uppercase;letter-spacing:0.8px;margin-bottom:6px;">Upcoming Dark-Sky Windows</div>'
    + '<div style="display:flex;gap:10px;flex-wrap:wrap;">'
    + '<span style="font-size:12px;color:var(--accent,#06b6d4);font-weight:700;">🌑 ' + _lunarWindowLabel(newMoons[0]) + ' · New Moon Window</span>'
    + '<span style="font-size:12px;color:var(--accent,#06b6d4);font-weight:700;">🌑 ' + _lunarWindowLabel(newMoons[1]) + ' · New Moon Window</span>'
    + '</div></div>';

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

  var detailHtml = '<div style="padding:20px;font-family:\'Inter\',sans-serif;color:var(--text-primary,#f8fafc);">'
    + '<div style="display:flex;align-items:center;gap:14px;margin-bottom:16px;padding-bottom:14px;border-bottom:1px solid var(--border-mockup,rgba(255,255,255,0.08));">'
    +   '<div style="width:48px;height:48px;border-radius:12px;display:flex;align-items:center;justify-content:center;font-size:26px;background:rgba(6,182,212,0.12);border:1px solid rgba(6,182,212,0.3);">' + glyph + '</div>'
    +   '<div>'
    +     '<div style="font-family:\'Outfit\',sans-serif;font-size:18px;font-weight:800;color:var(--text-primary,#f8fafc);">' + phase + '</div>'
    +     '<div style="font-size:12px;color:var(--accent,#06b6d4);font-weight:700;margin-top:2px;">📅 ' + dateStr + ' · Illumination: ' + illum + '%</div>'
    +   '</div>'
    + '</div>'
    + '<div style="display:flex;flex-direction:column;gap:12px;line-height:1.6;font-size:13px;color:var(--text-secondary,#94a3b8);">'
    +   '<p><strong style="color:var(--text-primary,#f8fafc)">Visibility & Trail Lighting:</strong> ' + (illum >= 60 ? 'Bright lunar illumination. Minimal headlamp required on open trails.' : 'Low illumination. Full headlamp required for safe navigation.') + '</p>'
    +   '<p><strong style="color:var(--text-primary,#f8fafc)">Astrophotography Rating:</strong> ' + (illum <= 20 ? '🌟 Excellent (Bortle 1–4 dark sky suitability)' : '🌖 Moderate to Poor (Moon glare washes out faint nebulae)') + '</p>'
    + '</div>'
    + '</div>';

  if (typeof window !== 'undefined' && window.globalRightInspector && typeof window.globalRightInspector.openSubPanel === 'function') {
    window.globalRightInspector.openSubPanel('lunar-detail', {
      title: phase + ' (' + dateStr + ')',
      icon: glyph,
      props: { html: detailHtml }
    });
  } else {
    alert(phase + ' - ' + dateStr + '\nIllumination: ' + illum + '%');
  }
}

/** Export dark sky windows to .ics file. */
function _exportLunarICS() {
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
      try {
        if (typeof window.globalOpenLunarForecastInline === 'function') {
          window.globalOpenLunarForecastInline();
        }
      } catch (err) { console.warn('[LunarForecastPanel] open-full click threw:', err); }
    });
  }

  // Wire Grid ⇄ Table View Toggle
  var btnGrid = slotEl.querySelector('#lunar-btn-grid');
  var btnTable = slotEl.querySelector('#lunar-btn-table');
  var gridContainer = slotEl.querySelector('#lunar-view-grid-container');
  var tableContainer = slotEl.querySelector('#lunar-view-table-container');

  if (btnGrid && btnTable && gridContainer && tableContainer) {
    btnGrid.addEventListener('click', function () {
      gridContainer.style.display = 'block';
      tableContainer.style.display = 'none';
      btnGrid.style.background = 'rgba(6,182,212,0.18)';
      btnGrid.style.borderColor = 'rgba(6,182,212,0.4)';
      btnGrid.style.color = 'var(--accent,#06b6d4)';
      btnTable.style.background = 'rgba(255,255,255,0.04)';
      btnTable.style.borderColor = 'var(--border-mockup,rgba(255,255,255,0.08))';
      btnTable.style.color = 'var(--text-secondary,#94a3b8)';
    });
    btnTable.addEventListener('click', function () {
      gridContainer.style.display = 'none';
      tableContainer.style.display = 'block';
      btnTable.style.background = 'rgba(6,182,212,0.18)';
      btnTable.style.borderColor = 'rgba(6,182,212,0.4)';
      btnTable.style.color = 'var(--accent,#06b6d4)';
      btnGrid.style.background = 'rgba(255,255,255,0.04)';
      btnGrid.style.borderColor = 'var(--border-mockup,rgba(255,255,255,0.08))';
      btnGrid.style.color = 'var(--text-secondary,#94a3b8)';
    });
  }

  // Wire Add to Calendar ICS export button
  var calBtn = slotEl.querySelector('#lunar-btn-calendar');
  if (calBtn) {
    calBtn.addEventListener('click', function () {
      _exportLunarICS();
    });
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
