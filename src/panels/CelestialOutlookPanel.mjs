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
  try {
    var lar = window.lastApiResult;
    var raw = (lar && lar.weather && Array.isArray(lar.weather.astroEvents))
      ? lar.weather.astroEvents : [];
    var now = Date.now();
    for (var i = 0; i < raw.length; i++) {
      var ev = raw[i];
      if (!ev) continue;
      var d = _celDate(ev.date);
      // Keep undated events (they still convey "upcoming"); drop clearly-past ones.
      if (d && d.getTime() < now - 86400000) continue;
      events.push({
        name: ev.name || 'Celestial event',
        type: ev.type || 'star',
        zhr: (typeof ev.zhr === 'number') ? ev.zhr : null,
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
  var html = '<div class="sheet-condensed">';
  html += '<div class="mini-section"><div class="mini-stats">'
    + '<div class="mini-stat"><div class="v">' + events.length + '</div><div class="l">Events</div></div>'
    + '<div class="mini-stat"><div class="v">' + daysToNext + '</div><div class="l">Days to next</div></div>'
    + '<div class="mini-stat"><div class="v">' + meteorCount + '</div><div class="l">Meteor showers</div></div>'
    + '</div></div>';

  html += '<div class="mini-section"><div class="mini-h"><span>Next up</span></div><div class="mini-list">';
  if (hasEvents) {
    for (var i = 0; i < Math.min(events.length, 3); i++) {
      var e = events[i];
      html += '<div class="mini-row">'
        + '<div class="ava" style="background:' + _celAva(e.type) + '">' + _celIcon(e.type) + '</div>'
        + '<div class="mr-body"><div class="mr-title">' + _escCele(e.name) + '</div>'
        + '<div class="mr-sub">' + _escCele(_celDesc(e)) + '</div></div>'
        + (e.date ? '<div class="mr-val">' + _celDateLabel(e.date) + '</div>' : '')
        + '</div>';
    }
  } else {
    html += '<div class="mr-body"><div class="mr-sub">No upcoming celestial events. '
      + 'Plan a trip to sync events to your dates.</div></div>';
  }
  html += '</div></div>';

  // Supplementary sun/moon times (condensed)
  if (sunRows.length) {
    html += '<div class="mini-section"><div class="mini-h"><span>Tonight\u2019s sky</span></div>'
      + '<div style="padding:2px 0">';
    for (var s = 0; s < sunRows.length; s++) {
      html += '<div style="display:flex;justify-content:space-between;padding:5px 0;border-bottom:1px solid rgba(255,255,255,.04)">'
        + '<span style="font-size:12px;color:#94a3b8">' + sunRows[s][0] + '</span>'
        + '<span style="font-size:13px;font-weight:600;color:#f8fafc">' + _escCele(sunRows[s][1]) + '</span></div>';
    }
    html += '</div></div>';
  }

  html += '<button type="button" style="display:block;width:calc(100% - 40px);margin:12px 20px;'
    + 'padding:10px;border:1px solid rgba(6,182,212,.3);border-radius:8px;background:rgba(6,182,212,.08);'
    + 'color:#06b6d4;font-size:12px;font-weight:700;cursor:pointer;text-align:center" '
    + 'id="celestial-panel-open-full">Open Full Outlook</button>'
    + '</div>';

  // ── Full-only view ──
  html += '<div class="sheet-full-only">';
  html += '<div style="display:flex;justify-content:space-between;align-items:center;padding:20px 20px 12px;gap:8px;flex-wrap:wrap;">'
    + '<h3 style="margin:0;color:#f8fafc;font-size:16px;">🔭 Celestial Events · <span style="color:#94a3b8;font-weight:600;">' + events.length + ' upcoming</span></h3>'
    + '<button class="btn btn-secondary" style="font-size:12px;padding:6px 10px;">📅 Add to calendar</button>'
    + '</div>';

  if (hasEvents) {
    // Type filter chips
    html += '<div class="cel-filters" role="group" aria-label="Filter events by type" style="display:flex;gap:6px;padding:0 20px 14px;flex-wrap:wrap;">'
      + '<button class="chip on" style="font-size:12px;padding:5px 12px;border-radius:999px;border:1px solid rgba(255,255,255,0.12);background:var(--accent);color:#04121a;font-weight:700;">All (' + events.length + ')</button>';
    if (moonCount) html += '<button class="chip" style="font-size:12px;padding:5px 12px;border-radius:999px;border:1px solid rgba(255,255,255,0.12);background:transparent;color:#cbd5e1;">🌙 Moon (' + moonCount + ')</button>';
    if (meteorCount) html += '<button class="chip" style="font-size:12px;padding:5px 12px;border-radius:999px;border:1px solid rgba(255,255,255,0.12);background:transparent;color:#cbd5e1;">🌠 Meteors (' + meteorCount + ')</button>';
    if (eclipseCount) html += '<button class="chip" style="font-size:12px;padding:5px 12px;border-radius:999px;border:1px solid rgba(255,255,255,0.12);background:transparent;color:#cbd5e1;">🌑 Eclipses (' + eclipseCount + ')</button>';
    html += '</div>';

    // Timeline
    html += '<div class="cel-timeline" role="list" style="padding:0 20px 16px;">';
    for (var j = 0; j < events.length; j++) {
      var ef = events[j];
      html += '<div class="cel-event" role="listitem" style="padding:12px 0;border-bottom:1px solid rgba(255,255,255,0.06);">'
        + '<div class="cel-event-date" style="font-size:11px;font-weight:700;letter-spacing:0.5px;color:#06b6d4;text-transform:uppercase;">' + (ef.date ? _escCele(_celDateLabel(ef.date)) : 'UPCOMING') + '</div>'
        + '<div class="cel-event-name" style="font-size:14px;font-weight:700;color:#f8fafc;margin-top:3px;">' + _celIcon(ef.type) + ' ' + _escCele(ef.name) + '</div>'
        + '<div class="cel-event-desc" style="font-size:12px;color:#94a3b8;margin-top:3px;line-height:1.5;">' + _escCele(_celDesc(ef)) + '</div>'
        + '</div>';
    }
    html += '</div>';
  } else {
    html += '<div style="padding:12px 20px;color:#94a3b8;font-size:12px;line-height:1.6">'
      + '<p>No upcoming celestial events are cached yet. Plan a trip (or set your home '
      + 'location) to sync sunrise, sunset, moon phases, meteor showers, and eclipses '
      + 'to your coordinates.</p>'
      + '</div>';
  }

  // Supplementary sun/moon times (full)
  if (sunRows.length) {
    html += '<div style="padding:8px 20px 16px"><div style="font-size:10px;font-weight:800;color:#94a3b8;text-transform:uppercase;letter-spacing:1px;margin-bottom:6px;">Tonight\u2019s sky</div>';
    for (var f = 0; f < sunRows.length; f++) {
      html += '<div style="display:flex;justify-content:space-between;padding:6px 0;border-bottom:1px solid rgba(255,255,255,.04)">'
        + '<span style="font-size:12px;color:#94a3b8">' + sunRows[f][0] + '</span>'
        + '<span style="font-size:13px;font-weight:600;color:#f8fafc">' + _escCele(sunRows[f][1]) + '</span></div>';
    }
    html += '</div>';
  }

  html += '</div>';
  return html;
}

/**
 * Mount the Celestial Outlook panel into the inspector slot.
 * @param {HTMLElement} slotEl
 * @param {object} [props]
 */
function celestialPanelMount(slotEl, props) {
  if (!slotEl) return;
  slotEl.innerHTML = _celestialPanelBuildBodyHtml(props);
  var cta = slotEl.querySelector('#celestial-panel-open-full');
  if (cta) {
    cta.addEventListener('click', function () {
      // A.7 — call the real full-view opener directly. The previous
      // A.5 fallback `globalShowPanel('celestial')` was itself a self-loop
      // (the panel ID matches the registerPanel ID) and is dead code in
      // production (the opener always loads via ModalsController.html).
      try {
        if (typeof window.globalOpenAstroEventsInline === 'function') {
          window.globalOpenAstroEventsInline();
        }
      } catch (err) { console.warn('[CelestialOutlookPanel] open-full click threw:', err); }
    });
  }
}

function celestialPanelUnmount() { /* no-op */ }
function celestialPanelRefresh(slotEl, props) { celestialPanelMount(slotEl, props); }
var CelestialOutlookPanel = { mount: celestialPanelMount, unmount: celestialPanelUnmount, refresh: celestialPanelRefresh, getContent: function (props) { return _celestialPanelBuildBodyHtml(props); } };

if (typeof window !== 'undefined') {
  window.CelestialOutlookPanel = CelestialOutlookPanel;
}
