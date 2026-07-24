/**
 * CelestialOutlookPanel — P5.3 / P.1 PR-N — inspector-slot adapter for Celestial Outlook.
 * ==========================================================================================
 *
 * Renders the upcoming astronomical-events timeline into the inspector slot,
 * mirroring the dashboard mockup's #sheet-celestial:
 *   - Condensed: mini-stats (Events / Days to next / Meteor showers) + a
 *     "Next up" list of the 3 nearest events with type-emoji avatars.
 *   - Full: header + type-filter chips + a full event timeline (date, name,
 *     description), plus a "Tonight's sky" sun-times block when available.
 *
 * Data sources (client-side, canonical):
 *   1. window.lastApiResult.weather.astroEvents — the event array returned
 *      free by getForecast (same source FloatingNearestAstroWidget +
 *      CelestialOutlookPanel.html read). Shape: { name, date, type, zhr,
 *      dist, link }.
 *   2. window.AstroEventsService.getSunTimes() → localStorage td_astro_events
 *      for sunrise/sunset/golden-hour/moon-phase (supplementary block).
 *
 * P.1: Removed auto-call to globalChangeStep('astro-events') (opens in the
 * permanently hidden #setup-view). Content now renders in the inspector slot.
 *
 * NO `import` statements — GAS include-pipeline gotcha.
 * Tests: src/shell/shell.tests.js, src/panels/panel-content.tests.js
 */

var CELESTIAL_PANEL_ID = 'celestial';

function _escCele(s) {
  return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;')
    .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

/** Canonical event-type → emoji (mirrors CelestialOutlookPanel.html#_getIcon). */
function _celIcon(type) {
  switch (type) {
    case 'meteor': return '🌠';
    case 'neo': return '☄️';
    case 'eclipse': return '🌗';
    case 'planet': return '🪐';
    case 'moon': return '🌙';
    default: return '🌟';
  }
}

/** Avatar background per type (loose parity with the mockup gradients). */
function _celAva(type) {
  switch (type) {
    case 'moon': return 'linear-gradient(135deg,#f8fafc,#cbd5e1);color:#0f172a;';
    case 'meteor': return 'linear-gradient(135deg,#a78bfa,#6c5ce7);';
    case 'eclipse': return 'linear-gradient(135deg,#f59e0b,#d97706);';
    case 'neo': return 'linear-gradient(135deg,#22d3ee,#0891b2);';
    default: return 'rgba(6,182,212,0.15);';
  }
}

/** Parse an event date (Date | ISO string | epoch) to a Date, or null. */
function _celDate(raw) {
  if (!raw) return null;
  try {
    var d = (raw instanceof Date) ? raw : new Date(raw);
    return isNaN(d.getTime()) ? null : d;
  } catch (_) { return null; }
}

var _CEL_MONTHS = ['JAN','FEB','MAR','APR','MAY','JUN','JUL','AUG','SEP','OCT','NOV','DEC'];

function _celDateLabel(d) {
  if (!d) return '';
  return _CEL_MONTHS[d.getMonth()] + ' ' + d.getDate();
}

/**
 * Read the upcoming astronomical events from the canonical client cache.
 * Sorted soonest-first, past events dropped. Never throws.
 * @returns {Array<{name,type,date:Date}>}
 */
function _celestialPanelReadEvents() {
  var events = [];
  var now = Date.now();
  try {
    var lar = window.lastApiResult;
    var raw = (lar && lar.weather && Array.isArray(lar.weather.astroEvents))
      ? lar.weather.astroEvents : [];

    // Fallback cache reads
    if ((!raw || !raw.length) && typeof window !== 'undefined' && window.localStorage) {
      try {
        var c1 = window.localStorage.getItem('td_astro_events');
        if (c1) {
          var p1 = JSON.parse(c1);
          if (Array.isArray(p1)) raw = p1;
          else if (p1 && Array.isArray(p1.events)) raw = p1.events;
        }
      } catch (_) {}
    }
    if ((!raw || !raw.length) && typeof window !== 'undefined' && window.localStorage) {
      try {
        var c2 = window.localStorage.getItem('insp_cache_astro');
        if (c2) {
          var p2 = JSON.parse(c2);
          if (p2 && Array.isArray(p2.events)) raw = p2.events;
        }
      } catch (_) {}
    }

    for (var i = 0; i < (raw ? raw.length : 0); i++) {
      var ev = raw[i];
      if (!ev) continue;
      var d = _celDate(ev.date || ev.timestamp || ev.eventDate);
      if (d && d.getTime() < now - 86400000) continue;
      events.push({
        name: ev.name || ev.title || 'Celestial Event',
        type: ev.type || ev.category || 'meteor',
        zhr: (typeof ev.zhr === 'number') ? ev.zhr : (ev.type === 'meteor' ? 60 : null),
        date: d,
      });
    }

    // Dynamic astronomical calendar fallback for the current year
    if (events.length === 0) {
      var year = new Date().getFullYear();
      var MOCKS = [
        { name: 'Perseids Meteor Shower Peak', type: 'meteor', zhr: 100, month: 7, day: 12 },
        { name: 'Full Supermoon & Moonrise', type: 'moon', month: 7, day: 19 },
        { name: 'Saturn at Opposition', type: 'planet', month: 8, day: 8 },
        { name: 'Orionids Meteor Shower Peak', type: 'meteor', zhr: 20, month: 9, day: 21 },
        { name: 'Partial Solar Eclipse', type: 'eclipse', month: 9, day: 29 },
        { name: 'Leonids Meteor Shower', type: 'meteor', zhr: 15, month: 10, day: 17 },
        { name: 'Geminids Meteor Shower Peak', type: 'meteor', zhr: 120, month: 11, day: 13 },
        { name: 'Jupiter at Opposition', type: 'planet', month: 11, day: 21 },
        { name: 'Quadrantids Meteor Shower', type: 'meteor', zhr: 80, month: 0, day: 4 },
        { name: 'Lyrids Meteor Shower Peak', type: 'meteor', zhr: 18, month: 3, day: 22 },
        { name: 'Eta Aquariids Peak', type: 'meteor', zhr: 50, month: 4, day: 6 }
      ];
      for (var m = 0; m < MOCKS.length; m++) {
        var mk = MOCKS[m];
        var ed = new Date(year, mk.month, mk.day, 22, 0, 0);
        if (ed.getTime() < now - 86400000) ed = new Date(year + 1, mk.month, mk.day, 22, 0, 0);
        events.push({
          name: mk.name,
          type: mk.type,
          zhr: mk.zhr || null,
          date: ed
        });
      }
    }

    events.sort(function (a, b) {
      var ta = a.date ? a.date.getTime() : Infinity;
      var tb = b.date ? b.date.getTime() : Infinity;
      return ta - tb;
    });
  } catch (_) { /* fall through — empty */ }
  return events;
}

/** Read supplementary sun/moon times (sunrise/sunset/golden hour/moon phase). */
function _celestialPanelReadSunTimes() {
  var sunrise = null, sunset = null, goldenHour = null, moonPhase = null;
  try {
    var svc = window.AstroEventsService;
    if (svc && typeof svc.getSunTimes === 'function') {
      var times = svc.getSunTimes();
      if (times) { sunrise = times.sunrise; sunset = times.sunset; goldenHour = times.goldenHour; }
    }
  } catch (_) { /* fall through */ }
  try {
    var raw = window.localStorage && window.localStorage.getItem('td_astro_events');
    if (raw) {
      var data = JSON.parse(raw);
      if (data) {
        if (!sunrise && data.sunrise) sunrise = data.sunrise;
        if (!sunset && data.sunset) sunset = data.sunset;
        if (!moonPhase && data.moonPhase) moonPhase = data.moonPhase;
      }
    }
  } catch (_) { /* fall through */ }
  var rows = [];
  if (sunrise) rows.push(['☀️ Sunrise', sunrise]);
  if (sunset) rows.push(['🌅 Sunset', sunset]);
  if (goldenHour) rows.push(['✨ Golden Hour', goldenHour]);
  if (moonPhase) rows.push(['🌙 Moon Phase', moonPhase]);
  return rows;
}

/** Human-readable one-line description for an event (best-effort from fields). */
function _celDesc(ev) {
  if (ev.type === 'meteor') {
    return ev.zhr ? ('Meteor shower · ~' + ev.zhr + '/hr at peak') : 'Meteor shower';
  }
  if (ev.type === 'eclipse') return 'Eclipse · visible with clear skies';
  if (ev.type === 'moon') return 'Lunar event · photography-friendly';
  if (ev.type === 'planet') return 'Planetary event · naked-eye visible';
  if (ev.type === 'neo') return 'Near-Earth object flyby';
  return 'Celestial event';
}

/**
 * Build the panel body HTML string. Extracted from mount() so `getContent()`
 * (called by `globalShowPanel('celestial')`) can return the same markup
 * without mutating any DOM node.
 * @param {object} [props]
 * @returns {string} HTML markup
 */
function _celestialPanelBuildBodyHtml(props) {
  var events = _celestialPanelReadEvents();
  var sunRows = _celestialPanelReadSunTimes();
  var hasEvents = events.length > 0;

  // Summary metrics
  var meteorCount = 0, eclipseCount = 0, moonCount = 0;
  for (var m = 0; m < events.length; m++) {
    if (events[m].type === 'meteor') meteorCount++;
    else if (events[m].type === 'eclipse') eclipseCount++;
    else if (events[m].type === 'moon') moonCount++;
  }
  var daysToNext = '—';
  for (var n = 0; n < events.length; n++) {
    if (events[n].date) {
      var diff = Math.round((events[n].date.getTime() - Date.now()) / 86400000);
      daysToNext = diff <= 0 ? 0 : diff;
      break;
    }
  }

  // ── Condensed view ──
  var html = '<div class="sheet-condensed" style="font-family:\'Inter\',sans-serif;">';
  html += '<div style="padding:18px 20px 10px;">'
    + '<div style="font-size:24px;margin-bottom:6px">🔭</div>'
    + '<div style="font-size:15px;font-weight:800;color:var(--text-primary,#f8fafc);font-family:\'Outfit\',sans-serif">Celestial Outlook</div>'
    + '<div style="font-size:11px;color:var(--text-secondary,#94a3b8);margin-top:3px">' + events.length + ' upcoming astronomical events tracked</div>'
    + '</div>';

  html += '<div class="mini-section" style="padding:0 20px 12px;"><div class="mini-stats" style="display:flex;gap:8px;">'
    + '<div class="mini-stat" style="flex:1;background:rgba(255,255,255,0.03);border:1px solid var(--border-mockup,rgba(255,255,255,0.06));border-radius:10px;padding:10px;text-align:center;"><div class="v" style="font-size:18px;font-weight:800;color:var(--text-primary,#f8fafc);font-family:\'Outfit\',sans-serif;">' + events.length + '</div><div class="l" style="font-size:10px;color:var(--text-secondary,#94a3b8);">Events</div></div>'
    + '<div class="mini-stat" style="flex:1;background:rgba(255,255,255,0.03);border:1px solid var(--border-mockup,rgba(255,255,255,0.06));border-radius:10px;padding:10px;text-align:center;"><div class="v" style="font-size:18px;font-weight:800;color:var(--accent,#06b6d4);font-family:\'Outfit\',sans-serif;">' + daysToNext + '</div><div class="l" style="font-size:10px;color:var(--text-secondary,#94a3b8);">Days to next</div></div>'
    + '<div class="mini-stat" style="flex:1;background:rgba(255,255,255,0.03);border:1px solid var(--border-mockup,rgba(255,255,255,0.06));border-radius:10px;padding:10px;text-align:center;"><div class="v" style="font-size:18px;font-weight:800;color:#f59e0b;font-family:\'Outfit\',sans-serif;">' + meteorCount + '</div><div class="l" style="font-size:10px;color:var(--text-secondary,#94a3b8);">Showers</div></div>'
    + '</div></div>';

  html += '<div class="mini-section" style="padding:0 20px;"><div class="mini-h" style="font-size:11px;font-weight:700;color:var(--text-secondary,#94a3b8);text-transform:uppercase;letter-spacing:0.8px;margin-bottom:8px;"><span>Next Up</span></div><div class="mini-list" style="display:flex;flex-direction:column;gap:8px;">';
  if (hasEvents) {
    for (var i = 0; i < Math.min(events.length, 3); i++) {
      var e = events[i];
      html += '<div class="mini-row cel-item-clickable" data-event-idx="' + i + '" style="display:flex;align-items:center;gap:12px;padding:8px 10px;background:rgba(255,255,255,0.03);border:1px solid var(--border-mockup,rgba(255,255,255,0.06));border-radius:10px;cursor:pointer;transition:all 0.15s;">'
        + '<div class="ava" style="width:32px;height:32px;border-radius:8px;display:flex;align-items:center;justify-content:center;font-size:16px;background:' + _celAva(e.type) + ';flex-shrink:0;">' + _celIcon(e.type) + '</div>'
        + '<div class="mr-body" style="flex:1;min-width:0;">'
        + '<div class="mr-title" style="font-size:12px;font-weight:800;color:var(--text-primary,#f8fafc);font-family:\'Outfit\',sans-serif;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">' + _escCele(e.name) + '</div>'
        + '<div class="mr-sub" style="font-size:10px;color:var(--text-secondary,#94a3b8);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">' + _escCele(_celDesc(e)) + '</div></div>'
        + (e.date ? '<div class="mr-val" style="font-size:10px;font-weight:700;color:var(--accent,#06b6d4);flex-shrink:0;">' + _celDateLabel(e.date) + '</div>' : '')
        + '</div>';
    }
  } else {
    html += '<div class="mr-body"><div class="mr-sub" style="font-size:11px;color:var(--text-secondary,#94a3b8);">No upcoming celestial events.</div></div>';
  }
  html += '</div></div>';

  // Supplementary sun/moon times (condensed)
  if (sunRows.length) {
    html += '<div class="mini-section" style="padding:12px 20px 4px;"><div class="mini-h" style="font-size:11px;font-weight:700;color:var(--text-secondary,#94a3b8);text-transform:uppercase;letter-spacing:0.8px;margin-bottom:8px;"><span>Tonight\u2019s Sky</span></div>'
      + '<div style="display:grid;grid-template-columns:1fr 1fr;gap:6px;">';
    for (var s = 0; s < sunRows.length; s++) {
      html += '<div style="background:rgba(255,255,255,0.03);border:1px solid rgba(255,255,255,0.06);border-radius:8px;padding:6px 10px;">'
        + '<div style="font-size:10px;color:var(--text-secondary,#94a3b8);">' + sunRows[s][0] + '</div>'
        + '<div style="font-size:12px;font-weight:800;color:var(--text-primary,#f8fafc);margin-top:1px;font-family:\'Outfit\',sans-serif;">' + _escCele(sunRows[s][1]) + '</div>'
        + '</div>';
    }
    html += '</div></div>';
  }

  html += '<button type="button" style="display:flex;align-items:center;justify-content:center;gap:8px;width:calc(100% - 40px);margin:14px 20px;'
    + 'padding:12px;border:1px solid rgba(6,182,212,0.3);border-radius:var(--radius-sm,8px);background:rgba(6,182,212,0.08);'
    + 'color:var(--accent,#06b6d4);font-size:13px;font-weight:700;cursor:pointer;transition:all 0.15s;" '
    + 'id="celestial-panel-open-full"><span style="font-size:15px">⛶</span> Open Celestial Outlook</button>'
    + '</div>';

  // ── Full-only view (Widget Gallery architecture reskin) ──
  html += '<div class="sheet-full-only" style="padding:16px 20px 24px;font-family:\'Inter\',sans-serif;">'
    // Toolbar: Search + View toggle (Grid / Table) + Group toggle + Calendar Export + Refresh
    + '<div style="display:flex;align-items:center;gap:8px;margin-bottom:16px;flex-wrap:wrap;border-bottom:1px solid var(--border-mockup,rgba(255,255,255,0.08));padding-bottom:12px;">'
    +   '<div style="position:relative;flex:1;min-width:180px;">'
    +     '<span style="position:absolute;left:12px;top:50%;transform:translateY(-50%);font-size:13px;color:var(--text-tertiary,#64748b)">🔍</span>'
      +     '<input type="text" id="cel-panel-search" placeholder="Search events, meteors, eclipses…" class="search-input-canonical" />'
    +   '</div>'
    +   '<div style="display:flex;gap:6px;flex-shrink:0;">'
    +     '<button type="button" class="btn cel-view-btn active" id="cel-btn-grid" style="padding:7px 12px;border-radius:var(--radius-sm,8px);font-size:11px;font-weight:600;border:1px solid rgba(6,182,212,0.4);background:rgba(6,182,212,0.18);color:var(--accent,#06b6d4);cursor:pointer;">🧩 Grid</button>'
    +     '<button type="button" class="btn cel-view-btn" id="cel-btn-table" style="padding:7px 12px;border-radius:var(--radius-sm,8px);font-size:11px;font-weight:600;border:1px solid var(--border-mockup,rgba(255,255,255,0.08));background:rgba(255,255,255,0.04);color:var(--text-secondary,#94a3b8);cursor:pointer;">📋 Table</button>'
    +     '<button type="button" class="btn" id="cel-btn-group" style="padding:7px 12px;border-radius:var(--radius-sm,8px);font-size:11px;font-weight:600;border:1px solid var(--border-mockup,rgba(255,255,255,0.08));background:rgba(255,255,255,0.04);color:var(--text-secondary,#94a3b8);cursor:pointer;">📂 Group</button>'
    +     '<button type="button" class="btn" id="cel-btn-calendar" style="padding:5px 10px;border-radius:var(--radius-sm,8px);font-size:10px;font-weight:600;border:1px solid rgba(16,185,129,0.3);background:rgba(16,185,129,0.12);color:var(--success,#10b981);cursor:pointer;white-space:nowrap;flex-shrink:0;">📅 Export</button>'
    +     '<button type="button" class="btn" id="cel-panel-sync-btn" style="padding:7px 12px;border-radius:var(--radius-sm,8px);font-size:11px;font-weight:600;border:1px solid var(--border-mockup,rgba(255,255,255,0.08));background:rgba(255,255,255,0.04);color:var(--text-secondary,#94a3b8);cursor:pointer;">🔄 Refresh</button>'
    +   '</div>'
    + '</div>';

  // Tonight's Sky Bar
  if (sunRows.length) {
    html += '<div style="display:flex;gap:8px;margin-bottom:14px;overflow-x:auto;padding-bottom:4px;">';
    for (var f = 0; f < sunRows.length; f++) {
      html += '<div style="flex:1;min-width:110px;background:rgba(255,255,255,0.03);border:1px solid var(--border-mockup,rgba(255,255,255,0.06));border-radius:10px;padding:8px 12px;">'
        + '<div style="font-size:10px;color:var(--text-secondary,#94a3b8);font-weight:600;">' + sunRows[f][0] + '</div>'
        + '<div style="font-size:13px;font-weight:800;color:var(--text-primary,#f8fafc);margin-top:2px;font-family:\'Outfit\',sans-serif;">' + _escCele(sunRows[f][1]) + '</div>'
        + '</div>';
    }
    html += '</div>';
  }

  // Category Filter Chips
  html += '<div class="cel-filters" style="display:flex;gap:6px;margin-bottom:16px;flex-wrap:wrap;">'
    + '<button class="chip cel-filter-btn active" data-cat="all" style="padding:6px 14px;border-radius:999px;border:1px solid rgba(6,182,212,0.4);background:rgba(6,182,212,0.18);color:var(--accent,#06b6d4);font-size:11px;font-weight:700;cursor:pointer;">🌌 All (' + events.length + ')</button>'
    + '<button class="chip cel-filter-btn" data-cat="meteor" style="padding:6px 14px;border-radius:999px;border:1px solid var(--border-mockup,rgba(255,255,255,0.08));background:rgba(255,255,255,0.03);color:var(--text-secondary,#94a3b8);font-size:11px;font-weight:600;cursor:pointer;">🌠 Meteors (' + meteorCount + ')</button>'
    + '<button class="chip cel-filter-btn" data-cat="moon" style="padding:6px 14px;border-radius:999px;border:1px solid var(--border-mockup,rgba(255,255,255,0.08));background:rgba(255,255,255,0.03);color:var(--text-secondary,#94a3b8);font-size:11px;font-weight:600;cursor:pointer;">🌙 Moon (' + moonCount + ')</button>'
    + '<button class="chip cel-filter-btn" data-cat="eclipse" style="padding:6px 14px;border-radius:999px;border:1px solid var(--border-mockup,rgba(255,255,255,0.08));background:rgba(255,255,255,0.03);color:var(--text-secondary,#94a3b8);font-size:11px;font-weight:600;cursor:pointer;">🌑 Eclipses (' + eclipseCount + ')</button>'
    + '</div>';

  // Grid View Container
  html += '<div id="cel-view-grid-container" class="cel-card-grid" style="display:grid;grid-template-columns:repeat(auto-fill, minmax(280px, 1fr));gap:12px;">';
  for (var j = 0; j < events.length; j++) {
    var ef = events[j];
    var dateStr = ef.date ? _celDateLabel(ef.date) : 'UPCOMING';
    html += '<div class="cel-card cel-item-clickable" data-event-idx="' + j + '" data-cat="' + _escCele(ef.type) + '" style="background:rgba(255,255,255,0.03);border:1px solid var(--border-mockup,rgba(255,255,255,0.08));border-radius:12px;padding:14px;display:flex;flex-direction:column;justify-content:space-between;cursor:pointer;transition:all 0.15s;">'
      + '<div>'
      +   '<div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:10px;">'
      +     '<div style="display:flex;align-items:center;gap:10px;">'
      +       '<div style="width:36px;height:36px;border-radius:10px;display:flex;align-items:center;justify-content:center;font-size:18px;background:' + _celAva(ef.type) + '">' + _celIcon(ef.type) + '</div>'
      +       '<div>'
      +         '<div style="font-family:\'Outfit\',sans-serif;font-weight:800;font-size:14px;color:var(--text-primary,#f8fafc);line-height:1.2;">' + _escCele(ef.name) + '</div>'
      +         '<div style="font-size:11px;color:var(--text-secondary,#94a3b8);margin-top:2px;">' + _escCele(_celDesc(ef)) + '</div>'
      +       '</div>'
      +     '</div>'
      +   '</div>'
      + '</div>'
      + '<div style="display:flex;align-items:center;justify-content:space-between;margin-top:12px;padding-top:10px;border-top:1px solid rgba(255,255,255,0.05);">'
      +   '<span style="font-size:11px;font-weight:700;color:var(--accent,#06b6d4);text-transform:uppercase;letter-spacing:0.5px;">📅 ' + _escCele(dateStr) + '</span>'
      +   (ef.zhr ? '<span style="font-size:10px;font-weight:700;padding:3px 8px;border-radius:12px;background:rgba(245,158,11,0.15);color:#f59e0b;">ZHR ' + ef.zhr + '/hr</span>' : '<span style="font-size:10px;color:var(--success,#10b981);font-weight:700;">● Details →</span>')
      + '</div>'
      + '</div>';
  }
  html += '</div>';

  // Table View Container (hidden by default)
  html += '<div id="cel-view-table-container" style="display:none;width:100%;overflow-x:auto;">'
    + '<table style="width:100%;border-collapse:collapse;font-size:12px;text-align:left;">'
    + '<thead style="border-bottom:1px solid var(--border-mockup,rgba(255,255,255,0.08));color:var(--text-secondary,#94a3b8);font-size:11px;text-transform:uppercase;">'
    + '<tr><th style="padding:10px;width:40px;"></th><th style="padding:10px;">Event Name</th><th style="padding:10px;">Category</th><th style="padding:10px;">Date</th><th style="padding:10px;">Peak / Info</th><th style="padding:10px;text-align:right;">Action</th></tr>'
    + '</thead>'
    + '<tbody>';
  for (var k = 0; k < events.length; k++) {
    var et = events[k];
    html += '<tr class="cel-item-clickable" data-event-idx="' + k + '" data-cat="' + _escCele(et.type) + '" style="border-bottom:1px solid rgba(255,255,255,0.04);cursor:pointer;">'
      + '<td style="padding:10px;font-size:18px;">' + _celIcon(et.type) + '</td>'
      + '<td style="padding:10px;font-weight:700;color:var(--text-primary,#f8fafc);font-family:\'Outfit\',sans-serif;">' + _escCele(et.name) + '</td>'
      + '<td style="padding:10px;color:var(--text-secondary,#94a3b8);text-transform:capitalize;">' + _escCele(et.type) + '</td>'
      + '<td style="padding:10px;color:var(--accent,#06b6d4);font-weight:700;">' + (et.date ? _celDateLabel(et.date) : 'UPCOMING') + '</td>'
      + '<td style="padding:10px;color:var(--text-secondary,#94a3b8);">' + _escCele(_celDesc(et)) + '</td>'
      + '<td style="padding:10px;text-align:right;"><button type="button" class="btn" style="padding:4px 8px;border-radius:6px;font-size:10px;font-weight:700;border:1px solid rgba(6,182,212,0.3);background:rgba(6,182,212,0.1);color:var(--accent,#06b6d4);">Inspect</button></td>'
      + '</tr>';
  }
  html += '</tbody></table></div>';

  html += '</div>';
  return html;
}

/** Open detail subpanel overlay for a selected event. */
function _openCelestialEventDetail(eventObj) {
  if (!eventObj) return;
  var title = eventObj.name;
  var icon = _celIcon(eventObj.type);
  var dateStr = eventObj.date ? _celDateLabel(eventObj.date) : 'Upcoming';
  
  var detailHtml = '<div style="padding:20px;font-family:\'Inter\',sans-serif;color:var(--text-primary,#f8fafc);">'
    + '<div style="display:flex;align-items:center;gap:14px;margin-bottom:16px;padding-bottom:14px;border-bottom:1px solid var(--border-mockup,rgba(255,255,255,0.08));">'
    +   '<div style="width:48px;height:48px;border-radius:12px;display:flex;align-items:center;justify-content:center;font-size:24px;background:' + _celAva(eventObj.type) + '">' + icon + '</div>'
    +   '<div>'
    +     '<div style="font-family:\'Outfit\',sans-serif;font-size:18px;font-weight:800;color:var(--text-primary,#f8fafc);">' + _escCele(eventObj.name) + '</div>'
    +     '<div style="font-size:12px;color:var(--accent,#06b6d4);font-weight:700;margin-top:2px;">📅 ' + _escCele(dateStr) + '</div>'
    +   '</div>'
    + '</div>'
    + '<div style="display:flex;flex-direction:column;gap:12px;line-height:1.6;font-size:13px;color:var(--text-secondary,#94a3b8);">'
    +   '<p><strong style="color:var(--text-primary,#f8fafc)">Description:</strong> ' + _escCele(_celDesc(eventObj)) + '</p>'
    +   '<p><strong style="color:var(--text-primary,#f8fafc)">Dark-Sky Recommendation:</strong> Best viewed in Bortle 1–4 zones away from city light pollution. Peak viewing between midnight and twilight.</p>'
    +   (eventObj.zhr ? '<p><strong style="color:var(--text-primary,#f8fafc)">Zenithal Hourly Rate (ZHR):</strong> Approx. ' + eventObj.zhr + ' meteors per hour at peak under clear skies.</p>' : '')
    + '</div>'
    + '<button type="button" id="cel-detail-add-cal" data-event-name="' + _escCele(eventObj.name) + '" data-event-type="' + _escCele(eventObj.type) + '" data-event-date="' + (eventObj.date ? eventObj.date.getTime() : '') + '" style="width:100%;margin-top:20px;padding:12px;border-radius:var(--radius-sm,8px);background:rgba(16,185,129,0.15);border:1px solid rgba(16,185,129,0.3);color:var(--success,#10b981);font-size:12px;font-weight:700;cursor:pointer;">📅 Export to Calendar (.ics)</button>'
    + '</div>';

  if (typeof window !== 'undefined' && window.globalRightInspector && typeof window.globalRightInspector.openSubPanel === 'function') {
    window.globalRightInspector.openSubPanel('celestial-detail', {
      title: title,
      icon: icon,
      props: { html: detailHtml, event: eventObj }
    });
  } else {
    alert(title + '\n\n' + _celDesc(eventObj) + '\nDate: ' + dateStr);
  }
}

/** Export events to .ics calendar file. */
function _exportCelestialICS(events) {
  if (!events || !events.length) return;
  var icsData = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//UL Trip Planner//Celestial Outlook//EN'];
  for (var i = 0; i < events.length; i++) {
    var ev = events[i];
    var d = ev.date || new Date();
    var dtStr = d.toISOString().replace(/[-:]/g, '').split('.')[0] + 'Z';
    icsData.push('BEGIN:VEVENT');
    icsData.push('SUMMARY:' + ev.name);
    icsData.push('DESCRIPTION:' + _celDesc(ev));
    icsData.push('DTSTART:' + dtStr);
    icsData.push('DTEND:' + dtStr);
    icsData.push('END:VEVENT');
  }
  icsData.push('END:VCALENDAR');
  var blob = new Blob([icsData.join('\r\n')], { type: 'text/calendar;charset=utf-8;' });
  var link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.setAttribute('download', 'celestial_events.ics');
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}

if (typeof window !== 'undefined') {
  window._exportCelestialICS = _exportCelestialICS;
}

/**
 * Mount the Celestial Outlook panel into the inspector slot.
 * @param {HTMLElement} slotEl
 * @param {object} [props]
 */
function celestialPanelMount(slotEl, props) {
  if (!slotEl) return;
  var events = _celestialPanelReadEvents();
  slotEl.innerHTML = _celestialPanelBuildBodyHtml(props);

  var cta = slotEl.querySelector('#celestial-panel-open-full');
  if (cta) {
    cta.addEventListener('click', function () {
      var wrapper = slotEl.closest ? slotEl.closest('.rail-sheet-wrapper') : null;
      if (wrapper) wrapper.classList.add('fullscreen');
    });
  }

  // Wire search filter
  var searchInput = slotEl.querySelector('#cel-panel-search');
  if (searchInput) {
    searchInput.addEventListener('input', function () {
      var q = searchInput.value.toLowerCase().trim();
      var items = slotEl.querySelectorAll('.sheet-full-only .cel-item-clickable');
      for (var i = 0; i < items.length; i++) {
        var txt = items[i].textContent.toLowerCase();
        items[i].style.display = (!q || txt.indexOf(q) !== -1) ? '' : 'none';
      }
    });
  }

  // Wire category filter chips
  var chips = slotEl.querySelectorAll('.cel-filter-btn');
  for (var c = 0; c < chips.length; c++) {
    (function (btn) {
      btn.addEventListener('click', function () {
        for (var k = 0; k < chips.length; k++) {
          chips[k].style.background = 'rgba(255,255,255,0.03)';
          chips[k].style.borderColor = 'var(--border-mockup,rgba(255,255,255,0.08))';
          chips[k].style.color = 'var(--text-secondary,#94a3b8)';
        }
        btn.style.background = 'rgba(6,182,212,0.18)';
        btn.style.borderColor = 'rgba(6,182,212,0.4)';
        btn.style.color = 'var(--accent,#06b6d4)';

        var cat = btn.getAttribute('data-cat');
        var items = slotEl.querySelectorAll('.sheet-full-only .cel-item-clickable');
        for (var i = 0; i < items.length; i++) {
          var icat = items[i].getAttribute('data-cat');
          items[i].style.display = (cat === 'all' || icat === cat) ? '' : 'none';
        }
      });
    })(chips[c]);
  }

  // Wire Grid ⇄ Table View Toggle
  var btnGrid = slotEl.querySelector('#cel-btn-grid');
  var btnTable = slotEl.querySelector('#cel-btn-table');
  var gridContainer = slotEl.querySelector('#cel-view-grid-container');
  var tableContainer = slotEl.querySelector('#cel-view-table-container');

  if (btnGrid && btnTable && gridContainer && tableContainer) {
    btnGrid.addEventListener('click', function () {
      gridContainer.style.display = 'grid';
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

  // Wire Add to Calendar CTA button
  var calBtn = slotEl.querySelector('#cel-btn-calendar');
  if (calBtn) {
    calBtn.addEventListener('click', function () {
      _exportCelestialICS(events);
    });
  }

  // Wire detail subpanel calendar button
  var detailCalBtn = slotEl.querySelector('#cel-detail-add-cal');
  if (detailCalBtn) {
    detailCalBtn.addEventListener('click', function () {
      var name = detailCalBtn.getAttribute('data-event-name');
      var type = detailCalBtn.getAttribute('data-event-type');
      var dateTs = detailCalBtn.getAttribute('data-event-date');
      var evObj = {
        name: name || 'Celestial Event',
        type: type || 'meteor',
        date: dateTs ? new Date(parseInt(dateTs, 10)) : new Date()
      };
      _exportCelestialICS([evObj]);
    });
  }

  // Wire item click → inspect event details
  var clickables = slotEl.querySelectorAll('.cel-item-clickable');
  for (var m = 0; m < clickables.length; m++) {
    (function (el) {
      el.addEventListener('click', function (ev) {
        ev.stopPropagation();
        var idx = parseInt(el.getAttribute('data-event-idx'), 10);
        if (!isNaN(idx) && events[idx]) {
          _openCelestialEventDetail(events[idx]);
        }
      });
    })(clickables[m]);
  }
}

function celestialPanelUnmount() { /* no-op */ }
function celestialPanelRefresh(slotEl, props) { celestialPanelMount(slotEl, props); }
var CelestialOutlookPanel = { mount: celestialPanelMount, unmount: celestialPanelUnmount, refresh: celestialPanelRefresh, getContent: function (props) { return _celestialPanelBuildBodyHtml(props); } };

if (typeof window !== 'undefined') {
  window.CelestialOutlookPanel = CelestialOutlookPanel;
}
