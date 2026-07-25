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

/** Format a Date as a 12-hour clock string ("8:42 PM"). */
function _celTimeLabel(d) {
  if (!d) return '';
  var h = d.getHours();
  var m = d.getMinutes();
  var ampm = h >= 12 ? 'PM' : 'AM';
  var h12 = h % 12;
  if (h12 === 0) h12 = 12;
  return h12 + ':' + (m < 10 ? '0' + m : m) + ' ' + ampm;
}

/**
 * Format a Date for compact display.
 * Returns "APR 12" when the time lands at midnight (00:00:00), otherwise
 * appends the time: "APR 12 · 8:42 PM". Hiding the time at midnight matches
 * the common astro-API convention that an ISO date with no clock time means
 * "all-day event"; rendering "12:00 AM" would be noise.
 */
function _celDateLabel(d) {
  if (!d) return '';
  var base = _CEL_MONTHS[d.getMonth()] + ' ' + d.getDate();
  if (d.getHours() === 0 && d.getMinutes() === 0 && d.getSeconds() === 0) {
    return base;
  }
  return base + ' · ' + _celTimeLabel(d);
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
 * Resolve the canonical location/coordinates for the current mission.
 * Priority: lastApiResult.weather -> localStorage.user_location_coords
 */
function _resolveMissionContext() {
  try {
    var lar = window.lastApiResult;
    if (lar && lar.weather && lar.weather.location) {
      var coord = lar.weather.coord || {};
      return {
        name: lar.weather.location,
        lat: typeof coord.lat === 'number' ? coord.lat : null,
        lon: typeof coord.lon === 'number' ? coord.lon : null
      };
    }
  } catch (_) { /* lastApiResult missing — fine */ }
  try {
    var raw = window.localStorage && window.localStorage.getItem('user_location_coords');
    if (raw && raw !== 'null') {
      var c = JSON.parse(raw);
      return {
        name: window.localStorage.getItem('user_location_name') || '',
        lat: typeof c.lat === 'number' ? c.lat : null,
        lon: typeof c.lon === 'number' ? c.lon : null
      };
    }
  } catch (_) {}
  return { name: '', lat: null, lon: null };
}

/**
  * Fetch real astro events from the API and cache them.
  * Returns a Promise that resolves with the events array.
  */
function _fetchCelestialEvents(forceRefresh) {
  var events = [];
  try {
    if (typeof window !== 'undefined' && window.API && typeof window.API.rpc === 'function') {
      var ctx = _resolveMissionContext();
      var loc = (ctx.lat != null && ctx.lon != null)
        ? { lat: ctx.lat, lon: ctx.lon, name: ctx.name || '' }
        : { name: ctx.name || 'Current Location' };
      return window.cachedRpc('getAstroEventsData', loc, 'live', { forceRefresh: !!forceRefresh })
        .then(function (result) {
          if (result && result.events && Array.isArray(result.events)) {
            events = result.events;
            try {
              window.localStorage.setItem('td_astro_events', JSON.stringify(events));
              if (result.lastUpdated) window.localStorage.setItem('td_astro_events_ts', String(result.lastUpdated));
            } catch (_) {}
          }
          return events;
        })
        .catch(function () {
          return events;
        });
    }
  } catch (_) {}
  return Promise.resolve(events);
}

/** Group events by type, sort each group by name, preserve canonical type order. */
function _groupAndSortEvents(events) {
  var grouped = {};
  for (var i = 0; i < events.length; i++) {
    var type = events[i].type || 'other';
    if (!grouped[type]) grouped[type] = [];
    grouped[type].push(events[i]);
  }
  var typeOrder = ['meteor','moon','eclipse','neo','planet'];
  var result = [];
  for (var t = 0; t < typeOrder.length; t++) {
    if (grouped[typeOrder[t]] && grouped[typeOrder[t]].length > 0) {
      grouped[typeOrder[t]].sort(function (a, b) {
        var na = (a.name || '').toLowerCase();
        var nb = (b.name || '').toLowerCase();
        return na < nb ? -1 : na > nb ? 1 : 0;
      });
      result.push({ type: typeOrder[t], items: grouped[typeOrder[t]] });
    }
  }
  for (var type in grouped) {
    if (typeOrder.indexOf(type) === -1 && grouped[type].length > 0) {
      grouped[type].sort(function (a, b) {
        var na = (a.name || '').toLowerCase();
        var nb = (b.name || '').toLowerCase();
        return na < nb ? -1 : na > nb ? 1 : 0;
      });
      result.push({ type: type, items: grouped[type] });
    }
  }
  return result;
}

/** Group events by month-year, sorted chronologically, with items sorted by date within each month. */
function _groupEventsByMonth(events) {
  var months = {};
  for (var i = 0; i < events.length; i++) {
    var ev = events[i];
    if (!ev.date) continue;
    var d = ev.date;
    var key = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0');
    var label = d.toLocaleString('en-US', { month: 'long', year: 'numeric' });
    if (!months[key]) months[key] = { label: label, year: d.getFullYear(), month: d.getMonth(), items: [] };
    months[key].items.push(ev);
  }
  var sortedKeys = Object.keys(months).sort();
  var result = [];
  for (var k = 0; k < sortedKeys.length; k++) {
    months[sortedKeys[k]].items.sort(function (a, b) {
      var ta = a.date ? a.date.getTime() : 0;
      var tb = b.date ? b.date.getTime() : 0;
      return ta - tb;
    });
    result.push(months[sortedKeys[k]]);
  }
  return result;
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
        + (e.date ? '<div class="mr-val" style="font-size:10px;font-weight:700;color:var(--accent,#06b6d4);flex-shrink:0;white-space:nowrap;">' + _celDateLabel(e.date) + '</div>' : '')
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

html += '<button type="button" class="panel-open-full-btn" id="celestial-panel-open-full"><span style="font-size:15px">⛶</span> Open Celestial Outlook</button>'
    + '</div>';

  // ── Full-only view (Widget Gallery architecture reskin) ──
  html += '<div class="sheet-full-only" style="padding:16px 20px 24px;font-family:\'Inter\',sans-serif;">'
    // Toolbar: Search + View toggle (Grid / Table) + Group toggle + Calendar Export + Refresh
    + '<div style="display:flex;align-items:center;gap:8px;margin-bottom:16px;flex-wrap:wrap;border-bottom:1px solid var(--border-mockup,rgba(255,255,255,0.08));padding-bottom:12px;">'
    +   '<div style="position:relative;flex:1;min-width:180px;">'
    +     '<span style="position:absolute;left:12px;top:50%;transform:translateY(-50%);font-size:13px;color:var(--text-tertiary,#64748b)">🔍</span>'
      +     '<input type="text" id="cel-panel-search" placeholder="Search events, meteors, eclipses…" class="search-input-canonical" />'
    +   '</div>'
    +   '<div style="display:flex;gap:6px;flex-shrink:0;align-items:center;">'
    +     '<button type="button" class="btn cel-view-btn active" id="cel-btn-date" style="padding:7px 12px;border-radius:var(--radius-sm,8px);font-size:11px;font-weight:600;border:1px solid rgba(6,182,212,0.4);background:rgba(6,182,212,0.18);color:var(--accent,#06b6d4);cursor:pointer;">📅 Date</button>'
    +     '<button type="button" class="btn cel-view-btn" id="cel-btn-grid" style="padding:7px 12px;border-radius:var(--radius-sm,8px);font-size:11px;font-weight:600;border:1px solid var(--border-mockup,rgba(255,255,255,0.08));background:rgba(255,255,255,0.04);color:var(--text-secondary,#94a3b8);cursor:pointer;">🧩 Grid</button>'
    +     '<button type="button" class="btn cel-view-btn" id="cel-btn-table" style="padding:7px 12px;border-radius:var(--radius-sm,8px);font-size:11px;font-weight:600;border:1px solid var(--border-mockup,rgba(255,255,255,0.08));background:rgba(255,255,255,0.04);color:var(--text-secondary,#94a3b8);cursor:pointer;">📋 Table</button>'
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
   html += '<div class="cel-filters" style="display:flex;gap:6px;margin-bottom:16px;flex-wrap:nowrap;overflow-x:auto;padding-bottom:4px;">'
    + '<button class="chip cel-filter-btn active" data-cat="all" style="padding:6px 14px;border-radius:999px;border:1px solid rgba(6,182,212,0.4);background:rgba(6,182,212,0.18);color:var(--accent,#06b6d4);font-size:11px;font-weight:700;cursor:pointer;">🌌 All (' + events.length + ')</button>'
    + '<button class="chip cel-filter-btn" data-cat="meteor" style="padding:6px 14px;border-radius:999px;border:1px solid var(--border-mockup,rgba(255,255,255,0.08));background:rgba(255,255,255,0.03);color:var(--text-secondary,#94a3b8);font-size:11px;font-weight:600;cursor:pointer;">🌠 Meteors (' + meteorCount + ')</button>'
    + '<button class="chip cel-filter-btn" data-cat="moon" style="padding:6px 14px;border-radius:999px;border:1px solid var(--border-mockup,rgba(255,255,255,0.08));background:rgba(255,255,255,0.03);color:var(--text-secondary,#94a3b8);font-size:11px;font-weight:600;cursor:pointer;">🌙 Moon (' + moonCount + ')</button>'
    + '<button class="chip cel-filter-btn" data-cat="eclipse" style="padding:6px 14px;border-radius:999px;border:1px solid var(--border-mockup,rgba(255,255,255,0.08));background:rgba(255,255,255,0.03);color:var(--text-secondary,#94a3b8);font-size:11px;font-weight:600;cursor:pointer;">🌑 Eclipses (' + eclipseCount + ')</button>'
    + '</div>';

  // Grid View Container (grouped by month)
  var monthGroups = _groupEventsByMonth(events);
  html += '<div id="cel-view-grid-container" class="cel-card-grid" style="display:none;grid-template-columns:repeat(auto-fill, minmax(280px, 1fr));gap:12px;">';
  for (var mg = 0; mg < monthGroups.length; mg++) {
    var mgrp = monthGroups[mg];
    html += '<div style="grid-column:1 / -1;font-size:11px;font-weight:800;color:var(--text-secondary,#94a3b8);text-transform:uppercase;letter-spacing:0.8px;margin-top:4px;padding-bottom:6px;border-bottom:1px solid var(--border-mockup,rgba(255,255,255,0.08));">📅 ' + _escCele(mgrp.label) + ' (' + mgrp.items.length + ')</div>';
    for (var mj = 0; mj < mgrp.items.length; mj++) {
      var ef = mgrp.items[mj];
      var dateStr = ef.date ? _celDateLabel(ef.date) : 'UPCOMING';
      html += '<div class="cel-card cel-item-clickable" data-event-idx="' + (events.indexOf(ef)) + '" data-cat="' + _escCele(ef.type) + '" style="background:rgba(255,255,255,0.03);border:1px solid var(--border-mockup,rgba(255,255,255,0.08));border-radius:12px;padding:14px;display:flex;flex-direction:column;justify-content:space-between;cursor:pointer;transition:all 0.15s;">'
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
        +   '<span style="font-size:11px;font-weight:700;color:var(--accent,#06b6d4);text-transform:uppercase;letter-spacing:0.5px;white-space:nowrap;">📅 ' + _escCele(dateStr) + '</span>'
        +   (ef.zhr ? '<span style="font-size:10px;font-weight:700;padding:3px 8px;border-radius:12px;background:rgba(245,158,11,0.15);color:#f59e0b;">ZHR ' + ef.zhr + '/hr</span>' : '<span style="font-size:10px;color:var(--success,#10b981);font-weight:700;">● Details →</span>')
        + '</div>'
        + '</div>';
    }
  }
  html += '</div>';

  // Table View Container (grouped by month, hidden by default)
  var tableMonthGroups = _groupEventsByMonth(events);
  html += '<div id="cel-view-table-container" style="display:none;width:100%;overflow-x:auto;">'
    + '<table id="cel-view-table" style="width:100%;border-collapse:collapse;font-size:12px;text-align:left;">'
    + '<thead style="border-bottom:1px solid var(--border-mockup,rgba(255,255,255,0.08));color:var(--text-secondary,#94a3b8);font-size:11px;text-transform:uppercase;">'
    + '<tr>'
    + '<th class="cel-sort-th" data-sort="name" style="padding:10px;width:40px;cursor:pointer;user-select:none;">Icon</th>'
    + '<th class="cel-sort-th" data-sort="name" style="padding:10px;cursor:pointer;user-select:none;">Event Name ⇅</th>'
    + '<th class="cel-sort-th" data-sort="type" style="padding:10px;cursor:pointer;user-select:none;">Category ⇅</th>'
    + '<th class="cel-sort-th" data-sort="date" style="padding:10px;cursor:pointer;user-select:none;">Date ⇅</th>'
    + '<th class="cel-sort-th" data-sort="desc" style="padding:10px;cursor:pointer;user-select:none;">Peak / Info ⇅</th>'
    + '<th style="padding:10px;text-align:right;">Action</th>'
    + '</tr>'
    + '</thead>'
    + '<tbody>';
  for (var tmg = 0; tmg < tableMonthGroups.length; tmg++) {
    var tmgp = tableMonthGroups[tmg];
    html += '<tr><td colspan="6" style="padding:8px 10px;font-size:10px;font-weight:800;color:var(--text-secondary,#94a3b8);text-transform:uppercase;letter-spacing:0.8px;border-bottom:1px solid var(--border-mockup,rgba(255,255,255,0.08));background:rgba(255,255,255,0.01);">📅 ' + _escCele(tmgp.label) + ' (' + tmgp.items.length + ')</td></tr>';
    for (var tmk = 0; tmk < tmgp.items.length; tmk++) {
      var etm = tmgp.items[tmk];
      html += '<tr class="cel-item-clickable" data-event-idx="' + (events.indexOf(etm)) + '" data-cat="' + _escCele(etm.type) + '" style="border-bottom:1px solid rgba(255,255,255,0.04);cursor:pointer;">'
        + '<td style="padding:10px;font-size:18px;">' + _celIcon(etm.type) + '</td>'
        + '<td style="padding:10px;font-weight:700;color:var(--text-primary,#f8fafc);font-family:\'Outfit\',sans-serif;">' + _escCele(etm.name) + '</td>'
        + '<td style="padding:10px;color:var(--text-secondary,#94a3b8);text-transform:capitalize;">' + _escCele(etm.type) + '</td>'
        + '<td style="padding:10px;color:var(--accent,#06b6d4);font-weight:700;white-space:nowrap;">' + (etm.date ? _celDateLabel(etm.date) : 'UPCOMING') + '</td>'
        + '<td style="padding:10px;color:var(--text-secondary,#94a3b8);">' + _escCele(_celDesc(etm)) + '</td>'
        + '<td style="padding:10px;text-align:right;"><button type="button" class="btn" style="padding:4px 8px;border-radius:6px;font-size:10px;font-weight:700;border:1px solid rgba(6,182,212,0.3);background:rgba(6,182,212,0.1);color:var(--accent,#06b6d4);">Inspect</button></td>'
        + '</tr>';
    }
  }
  html += '</tbody></table></div>';

  // Date View Container (default, grouped by month)
  var dateMonthGroups = _groupEventsByMonth(events);
  html += '<div id="cel-view-date-container" style="display:block;width:100%;">';
  for (var dg = 0; dg < dateMonthGroups.length; dg++) {
    var dgrp = dateMonthGroups[dg];
    html += '<div style="margin-bottom:16px;">';
    html += '<div style="font-size:12px;font-weight:800;color:var(--text-secondary,#94a3b8);text-transform:uppercase;letter-spacing:0.8px;margin-bottom:10px;padding-bottom:6px;border-bottom:1px solid var(--border-mockup,rgba(255,255,255,0.08));">📅 ' + _escCele(dgrp.label) + ' (' + dgrp.items.length + ')</div>';
    html += '<div style="display:flex;flex-direction:column;gap:6px;">';
    for (var di = 0; di < dgrp.items.length; di++) {
      var ed = dgrp.items[di];
      var dateStrD = ed.date ? _celDateLabel(ed.date) : 'UPCOMING';
      html += '<div class="cel-item-clickable" data-event-idx="' + (events.indexOf(ed)) + '" data-cat="' + _escCele(ed.type) + '" style="display:flex;align-items:center;gap:12px;padding:10px 12px;background:rgba(255,255,255,0.03);border:1px solid var(--border-mockup,rgba(255,255,255,0.06));border-radius:10px;cursor:pointer;transition:all 0.15s;">'
        + '<div style="width:32px;height:32px;border-radius:8px;display:flex;align-items:center;justify-content:center;font-size:15px;background:' + _celAva(ed.type) + ';flex-shrink:0;">' + _celIcon(ed.type) + '</div>'
        + '<div style="flex:1;min-width:0;">'
        + '<div style="font-size:12px;font-weight:800;color:var(--text-primary,#f8fafc);font-family:\'Outfit\',sans-serif;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">' + _escCele(ed.name) + '</div>'
        + '<div style="font-size:10px;color:var(--text-secondary,#94a3b8);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">' + _escCele(_celDesc(ed)) + '</div></div>'
        + '<div style="font-size:10px;font-weight:700;color:var(--accent,#06b6d4);flex-shrink:0;white-space:nowrap;">' + dateStrD + '</div>'
        + '</div>';
    }
    html += '</div></div>';
  }
  html += '</div>';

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
    + '<button type="button" id="cel-detail-add-cal" data-event-name="' + _escCele(eventObj.name) + '" data-event-type="' + _escCele(eventObj.type) + '" data-event-date="' + (eventObj.date ? eventObj.date.getTime() : '') + '" onclick="_openCelestialGoogleCalendar(this)" style="width:100%;margin-top:20px;padding:12px;border-radius:var(--radius-sm,8px);background:rgba(16,185,129,0.15);border:1px solid rgba(16,185,129,0.3);color:var(--success,#10b981);font-size:12px;font-weight:700;cursor:pointer;">📅 Add to Google Calendar</button>'
    + '<button type="button" id="cel-detail-plan-trip" data-event-name="' + _escCele(eventObj.name) + '" data-event-date="' + (eventObj.date ? eventObj.date.getTime() : '') + '" onclick="_planTripFromEvent(this)" style="width:100%;margin-top:8px;padding:12px;border-radius:var(--radius-sm,8px);background:rgba(6,182,212,0.15);border:1px solid rgba(6,182,212,0.3);color:var(--accent,#06b6d4);font-size:12px;font-weight:700;cursor:pointer;">🧭 Plan Trip</button>'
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

/**
 * Mount the Celestial Outlook panel into the inspector slot.
 * @param {HTMLElement} slotEl
 * @param {object} [props]
 */
function celestialPanelMount(slotEl, props) {
  if (!slotEl) return;
  // Auto-fetch celestial events when no cached data exists.
  // Tries cache first, then API, then renders once (no re-render race).
  var events = _celestialPanelReadEvents();
  if (!events || events.length === 0) {
    events = _fetchCelestialEvents(false);
  }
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

  // Wire Date ⇄ Grid ⇄ Table View Toggle
  var btnDate = slotEl.querySelector('#cel-btn-date');
  var btnGrid = slotEl.querySelector('#cel-btn-grid');
  var btnTable = slotEl.querySelector('#cel-btn-table');
  var dateContainer = slotEl.querySelector('#cel-view-date-container');
  var gridContainer = slotEl.querySelector('#cel-view-grid-container');
  var tableContainer = slotEl.querySelector('#cel-view-table-container');

  function _celSetActiveView(activeBtn, activeContainer, hideContainers) {
    var containers = [dateContainer, gridContainer, tableContainer];
    for (var i = 0; i < containers.length; i++) {
      if (!containers[i]) continue;
      containers[i].style.display = 'none';
    }
    if (activeContainer === gridContainer) activeContainer.style.display = 'grid';
    else if (activeContainer) activeContainer.style.display = 'block';
    var allBtns = [btnDate, btnGrid, btnTable];
    for (var b = 0; b < allBtns.length; b++) {
      if (allBtns[b] === activeBtn) {
        allBtns[b].style.background = 'rgba(6,182,212,0.18)';
        allBtns[b].style.borderColor = 'rgba(6,182,212,0.4)';
        allBtns[b].style.color = 'var(--accent,#06b6d4)';
      } else {
        allBtns[b].style.background = 'rgba(255,255,255,0.04)';
        allBtns[b].style.borderColor = 'var(--border-mockup,rgba(255,255,255,0.08))';
        allBtns[b].style.color = 'var(--text-secondary,#94a3b8)';
      }
    }
  }

  if (btnDate && btnGrid && btnTable && dateContainer && gridContainer && tableContainer) {
    btnDate.addEventListener('click', function () {
      _celSetActiveView(btnDate, dateContainer, [gridContainer, tableContainer]);
    });
    btnGrid.addEventListener('click', function () {
      _celSetActiveView(btnGrid, gridContainer, [dateContainer, tableContainer]);
    });
    btnTable.addEventListener('click', function () {
      _celSetActiveView(btnTable, tableContainer, [dateContainer, gridContainer]);
    });
    _celSetActiveView(btnDate, dateContainer, [gridContainer, tableContainer]);
  }

  // Wire Refresh button
  var syncBtn = slotEl.querySelector('#cel-panel-sync-btn');
  if (syncBtn) {
    syncBtn.addEventListener('click', function () {
      var fresh = _fetchCelestialEvents(true);
      if (fresh && fresh.length > 0) {
        events = fresh;
      } else {
        events = _celestialPanelReadEvents();
      }
      _celSetActiveView(btnDate, dateContainer, [gridContainer, tableContainer]);
      if (window.globalShowToast) window.globalShowToast('Celestial data refreshed', 'success');
    });
  }

  // Wire sortable table headers
  var tableSortState = { column: null, asc: true };
  var sortHeaders = slotEl.querySelectorAll('.cel-sort-th');
  var tableTbody = slotEl.querySelector('#cel-view-table tbody');

  function _sortEventsBy(column) {
    tableSortState.asc = (tableSortState.column === column) ? !tableSortState.asc : true;
    tableSortState.column = column;
    events.sort(function (a, b) {
      var va, vb;
      if (column === 'name') { va = (a.name || '').toLowerCase(); vb = (b.name || '').toLowerCase(); }
      else if (column === 'type') { va = (a.type || '').toLowerCase(); vb = (b.type || '').toLowerCase(); }
      else if (column === 'date') { va = a.date ? a.date.getTime() : 0; vb = b.date ? b.date.getTime() : 0; }
      else if (column === 'desc') { va = _celDesc(a).toLowerCase(); vb = _celDesc(b).toLowerCase(); }
      else { va = 0; vb = 0; }
      if (va < vb) return tableSortState.asc ? -1 : 1;
      if (va > vb) return tableSortState.asc ? 1 : -1;
      return 0;
    });
  }

  function _renderTableBody() {
    if (!tableTbody) return;
    var html = '';
    var groups = _groupEventsByMonth(events);
    for (var g = 0; g < groups.length; g++) {
      var grp = groups[g];
      html += '<tr><td colspan="6" style="padding:8px 10px;font-size:10px;font-weight:800;color:var(--text-secondary,#94a3b8);text-transform:uppercase;letter-spacing:0.8px;border-bottom:1px solid var(--border-mockup,rgba(255,255,255,0.08));background:rgba(255,255,255,0.01);">📅 ' + _escCele(grp.label) + ' (' + grp.items.length + ')</td></tr>';
      for (var i = 0; i < grp.items.length; i++) {
        var et = grp.items[i];
        var idx = events.indexOf(et);
        html += '<tr class="cel-item-clickable" data-event-idx="' + idx + '" data-cat="' + _escCele(et.type) + '" style="border-bottom:1px solid rgba(255,255,255,0.04);cursor:pointer;">'
          + '<td style="padding:10px;font-size:18px;">' + _celIcon(et.type) + '</td>'
          + '<td style="padding:10px;font-weight:700;color:var(--text-primary,#f8fafc);font-family:\'Outfit\',sans-serif;">' + _escCele(et.name) + '</td>'
          + '<td style="padding:10px;color:var(--text-secondary,#94a3b8);text-transform:capitalize;">' + _escCele(et.type) + '</td>'
          + '<td style="padding:10px;color:var(--accent,#06b6d4);font-weight:700;">' + (et.date ? _celDateLabel(et.date) : 'UPCOMING') + '</td>'
          + '<td style="padding:10px;color:var(--text-secondary,#94a3b8);">' + _escCele(_celDesc(et)) + '</td>'
          + '<td style="padding:10px;text-align:right;"><button type="button" class="btn" style="padding:4px 8px;border-radius:6px;font-size:10px;font-weight:700;border:1px solid rgba(6,182,212,0.3);background:rgba(6,182,212,0.1);color:var(--accent,#06b6d4);">Inspect</button></td>'
          + '</tr>';
      }
    }
    tableTbody.innerHTML = html;
    _wireTableRows();
  }

  function _wireTableRows() {
    var rows = tableTbody.querySelectorAll('.cel-item-clickable');
    for (var m = 0; m < rows.length; m++) {
      (function (el) {
        el.addEventListener('click', function (ev) {
          ev.stopPropagation();
          var idx = parseInt(el.getAttribute('data-event-idx'), 10);
          if (!isNaN(idx) && events[idx]) {
            _openCelestialEventDetail(events[idx]);
          }
        });
      })(rows[m]);
    }
  }

  if (sortHeaders.length && tableTbody) {
    for (var s = 0; s < sortHeaders.length; s++) {
      (function (th) {
        th.addEventListener('click', function () {
          var col = th.getAttribute('data-sort');
          if (!col) return;
          _sortEventsBy(col);
          _renderTableBody();
        });
      })(sortHeaders[s]);
    }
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

  window._openCelestialGoogleCalendar = function (btn) {
    if (!btn) return;
    var name = btn.getAttribute('data-event-name') || 'Celestial Event';
    var dateTs = btn.getAttribute('data-event-date');
    var evDate = dateTs ? new Date(parseInt(dateTs, 10)) : new Date();
    var yyyy = evDate.getFullYear();
    var mm = String(evDate.getMonth() + 1).padStart(2, '0');
    var dd = String(evDate.getDate()).padStart(2, '0');
    var hh = String(evDate.getHours()).padStart(2, '0');
    var mi = String(evDate.getMinutes()).padStart(2, '0');
    var start = yyyy + mm + dd + 'T' + hh + mi + '00Z';
    var endMm = new Date(evDate.getTime() + 3600000);
    var endYyyy = endMm.getFullYear();
    var endMmStr = String(endMm.getMonth() + 1).padStart(2, '0');
    var endDd = String(endMm.getDate()).padStart(2, '0');
    var endHh = String(endMm.getHours()).padStart(2, '0');
    var endMi = String(endMm.getMinutes()).padStart(2, '0');
    var end = endYyyy + endMmStr + endDd + 'T' + endHh + endMi + '00Z';
    var url = 'https://calendar.google.com/calendar/render?action=TEMPLATE&text='
      + encodeURIComponent(name)
      + '&dates=' + start + '/' + end
      + '&details=' + encodeURIComponent('Celestial event from UL Trip Planner');
    window.open(url, '_blank');
  };

  window._planTripFromEvent = function (btn) {
    if (!btn || !window.globalShellMode || typeof window.globalShellMode.set !== 'function') return;
    var name = btn.getAttribute('data-event-name') || 'Celestial Trip';
    var dateTs = btn.getAttribute('data-event-date');
    var evDate = dateTs ? new Date(parseInt(dateTs, 10)) : new Date();
    var yyyy = evDate.getFullYear();
    var mm = String(evDate.getMonth() + 1).padStart(2, '0');
    var dd = String(evDate.getDate()).padStart(2, '0');
    var hh = String(evDate.getHours()).padStart(2, '0');
    var mi = String(evDate.getMinutes()).padStart(2, '0');
    var startDate = yyyy + '-' + mm + '-' + dd + 'T' + hh + ':' + mi;

    window.globalShellMode.set('designing');

    setTimeout(function () {
      var canvas = document.getElementById('shell-canvas');
      if (!canvas) return;
      if (typeof window.globalMountTripDesignerView === 'function') {
        window.globalMountTripDesignerView(canvas, { startDateOverride: startDate });
      }
      setTimeout(function () {
        if (typeof window.tdSetField === 'function') {
          window.tdSetField(canvas, 'activity', 'hike');
        }
        if (typeof window.tdSetDuration === 'function') {
          window.tdSetDuration(canvas, 1);
        }
        var nameInput = canvas.querySelector('#td-trip-name');
        if (nameInput) nameInput.value = name;
        if (typeof window.tdSetField === 'function') {
          window.tdSetField(canvas, 'tripName', name);
        }
        if (typeof window.tdRefreshCompletion === 'function') {
          window.tdRefreshCompletion(canvas, window.tdGetState ? window.tdGetState() : null);
        }
        // Keep the Celestial Outlook panel open alongside Trip Designer
        // so the user can see the event date/peak time while planning.
        // designingContext:true paints the "Designing" subtitle in the sheet chrome.
        if (window.globalRightInspector && typeof window.globalRightInspector.mountPanel === 'function') {
          try { window.globalRightInspector.mountPanel('celestial', { designingContext: true }); } catch (_) { /* best-effort */ }
        }
      }, 100);
    }, 50);
  };

  // ── P5.1 — Self-register with the inspector slot so the sidebar rail
  // can open this panel via globalRightInspector.mountPanel('celestial').
  //
  // Load-order: this code runs at module-eval time inside the IIFE. If
  // InspectorSlot.mjs's singleton `globalRightInspector` evaluates LATER
  // in the same <script type="module"> block, the immediate registerIfReady
  // call has nothing to attach to and would be dropped. Defense-in-depth:
  // try immediately, then queue a one-shot retry if InspectorSlot isn't on
  // window yet. (registerIfReady also retries internally when panelLoader
  // returns null — covers the panel-object race independently.)
  // P5.12 — Pending-registration queue strategy (mirrors WidgetPanel.mjs).
  //   1. globalRightInspector IS on window (InspectorSlot loaded first):
  //      register immediately via registerIfReady.
  //   2. globalRightInspector NOT on window (panel loaded first OR
  //      InspectorSlot is still a <script type="module"> being parsed,
  //      so document.readyState is already 'interactive'/'complete' and
  //      a DOMContentLoaded retry would NEVER fire): enqueue
  //      {id, loader} on window.__pendingRegistrations. InspectorSlot's
  //      P5.12 block drains the queue at the end of its module evaluation.
  //   3. document.readyState is still 'loading' (classic <script> order)
  //      AND InspectorSlot isn't yet live: add a DOMContentLoaded retry
  //      that calls _celTryRegister once the event fires.
  function _celPanelLoader() { return window.CelestialOutlookPanel; }
  // P5.18 — _celTryRegister now returns a boolean so the P5.16 polling
  // correctly clears itself the moment registration is attempted. See
  // WidgetPanel.mjs#_wgTryRegister for the full rationale.
  function _celTryRegister() {
    if (window.globalRightInspector &&
        typeof window.globalRightInspector.registerIfReady === 'function') {
      window.globalRightInspector.registerIfReady('celestial', _celPanelLoader);
      return true;  // sync registration attempt made
    }
    if (typeof window !== 'undefined') {
      window.__pendingRegistrations = window.__pendingRegistrations || [];
      var _celExists = false;
      for (var _celi = 0; _celi < window.__pendingRegistrations.length; _celi++) {
        if (window.__pendingRegistrations[_celi] && window.__pendingRegistrations[_celi].id === 'celestial') {
          _celExists = true;
          break;
        }
      }
      if (!_celExists) {
        window.__pendingRegistrations.push({ id: 'celestial', loader: _celPanelLoader });
      }
      return true;  // queued OR already-queued → "I tried" success
    }
    return false;  // no window → true failure (rare)
  }
  _celTryRegister();
  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', _celTryRegister);
    } else if (window.globalRightInspector &&
               typeof window.globalRightInspector.registerIfReady === 'function') {
      _celTryRegister();
    }
  }

  // P5.16 — Polling fallback (mirrors WidgetPanel.mjs#P5.16). Covers the
  // residual load-order case where the document is already past 'loading'
  // AND InspectorSlot hasn't yet exported `globalRightInspector` — neither
  // pending-queue drain nor DOMContentLoaded retry catches that narrow
  // case. Self-clears the moment `_celTryRegister` succeeds; console.warns
  // on the 30×200ms=6s ceiling so the failure mode is loud instead of
  // silent. The Celestial panel ALSO has a parallel direct-registration
  // path via index-shell.html lines 1156, so this is mainly belt-and-
  // suspenders; if BOTH paths fail, this is the last line of defence.
  var _celAttempts = 0;
  var _celMaxAttempts = 30;
  var _celInterval = setInterval(function () {
    if (_celTryRegister()) {
      clearInterval(_celInterval);
      return;
    }
    _celAttempts++;
    if (_celAttempts >= _celMaxAttempts) {
      clearInterval(_celInterval);
      if (typeof console !== 'undefined') {
        console.warn('[CelestialOutlookPanel] failed to register after '
          + _celMaxAttempts + ' attempts ('
          + (Math.round(_celMaxAttempts * 200 / 100) / 10)
          + 's) — sidebar "Celestial" click will not open the panel. '
          + 'Window has globalRightInspector=' + (typeof window.globalRightInspector)
          + ' globalRightInspector.registerIfReady='
          + (typeof (window.globalRightInspector && window.globalRightInspector.registerIfReady))
          + ' window.CelestialOutlookPanel=' + (typeof window.CelestialOutlookPanel) + '.');
      }
    }
  }, 200);
}
