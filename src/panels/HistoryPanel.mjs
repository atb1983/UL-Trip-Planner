/**
 * HistoryPanel — P5.4 / P.1 PR-N — inspector-slot adapter for Trip History.
 * ==========================================================================
 *
 * Renders recent trips from TripLogsRepository into the inspector slot.
 * Shows a list of past trips.
 *
 * P.1: Removed auto-call to globalChangeStep('trip-logs') (opens in the
 * permanently hidden #setup-view). Content now renders in the inspector slot.
 *
 * A.4: Unified with the other panel adapters — extract
 * `_historyPanelBuildBodyHtml()` so `mount()` and `getContent()` both reuse
 * the same HTML builder. Closes the missing-getContent gap.
 *
 * A.4 closeout: removed the "Open Full History" CTA — unlike the other 7
 * panels (CrewEditor, MapView, CelestialDialog, LunarDialog, PreferencesDialog,
 * etc.), HistoryPanel does NOT have a separate full-view destination. The
 * inspector slot IS the full view. Adding a CTA that called globalShowPanel
 * ('trip-history') would loop back to the same panel (a no-op), and no
 * globalOpenPastTripsInline exists. The other panels' CTAs work because
 * they each have a dedicated modal/dialog opener; this one doesn't.
 *
 * NO `import` statements — GAS include-pipeline gotcha.
 * Tests: src/shell/shell.tests.js, src/panels/panel-content.tests.js
 */

var HISTORY_PANEL_ID = 'trip-history';

function _escH(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;')
    .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

/** Read lifetime aggregate stats (mirrors StatsPanel data source). */
function _historyPanelReadStats(trips) {
  var tripsCount = 0, totalKm = 0, totalElev = 0, totalHrs = 0;
  if (typeof window !== 'undefined' && window.UserStatsRepository) {
    try {
      var data = window.UserStatsRepository.get();
      if (data && typeof data === 'object') {
        tripsCount = data.tripsCount || 0;
        totalKm = data.totalDistance || data.totalKm || 0;
        totalElev = data.totalElevation || 0;
      }
    } catch (_) {}
  }
  // Hours aren't aggregated upstream — sum them from the trip rows directly.
  if (Array.isArray(trips)) {
    if (!tripsCount) tripsCount = trips.length;
    for (var i = 0; i < trips.length; i++) {
      var t = trips[i];
      var k = (typeof t.km === 'number') ? t.km : (typeof t.distanceKm === 'number' ? t.distanceKm : 0);
      var e = (typeof t.elevationGain === 'number') ? t.elevationGain : (typeof t.elevation === 'number' ? t.elevation : 0);
      var h = (typeof t.durationHrs === 'number') ? t.durationHrs
        : (typeof t.hours === 'number' ? t.hours : (typeof t.durationDays === 'number' ? t.durationDays * 24 : 0));
      totalKm += k; totalElev += e; totalHrs += h;
    }
  }
  return {
    trips: tripsCount,
    km: Math.round(totalKm),
    elevation: Math.round(totalElev),
    hours: Math.round(totalHrs),
  };
}

/** Read the per-year trip buckets for the filter chips + distance bars. */
function _historyPanelReadYearBuckets(trips) {
  var byYear = {};
  for (var i = 0; i < trips.length; i++) {
    var t = trips[i];
    var ts = t.endTs || t.startTs || t.date || t.timestamp;
    if (typeof ts !== 'number') {
      ts = (typeof ts === 'string' || ts instanceof Date) ? new Date(ts).getTime() : 0;
    }
    if (!ts) continue;
    var y = new Date(ts * (ts > 1e11 ? 1 : 1000)).getFullYear();
    if (!byYear[y]) byYear[y] = { year: y, count: 0, km: 0 };
    byYear[y].count++;
    var k = (typeof t.km === 'number') ? t.km
      : (typeof t.distanceKm === 'number' ? t.distanceKm : 0);
    byYear[y].km += k;
  }
  var years = [];
  for (var key in byYear) {
    if (Object.prototype.hasOwnProperty.call(byYear, key)) years.push(byYear[key]);
  }
  years.sort(function (a, b) { return b.year - a.year; });
  return years;
}

/** Extract a single trip row's display fields. */
function _historyPanelTripFields(t) {
  var name = t.name || t.locationName || 'Trip';
  var ts = t.endTs || t.startTs || t.date || t.timestamp;
  if (typeof ts !== 'number') {
    ts = (typeof ts === 'string' || ts instanceof Date) ? new Date(ts).getTime() : 0;
  }
  var dateObj = ts ? new Date(ts * (ts > 1e11 ? 1 : 1000)) : null;
  var months = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
  var day = dateObj ? String(dateObj.getDate()) : '—';
  var month = dateObj ? months[dateObj.getMonth()] : '';
  var km = (typeof t.km === 'number') ? t.km
    : (typeof t.distanceKm === 'number' ? t.distanceKm : null);
  var elev = (typeof t.elevationGain === 'number') ? t.elevationGain
    : (typeof t.elevation === 'number' ? t.elevation : null);
  var hrs = (typeof t.durationHrs === 'number') ? t.durationHrs
    : (typeof t.hours === 'number' ? t.hours
      : (typeof t.durationDays === 'number' ? t.durationDays * 24 : null));
  var loc = t.locationName || t.location || t.region || '';
  var crew = t.crew || t.companions || t.partners || '';
  if (typeof crew === 'number') crew = crew === 1 ? 'solo' : (crew + ' people');
  else if (Array.isArray(crew)) crew = crew.join(', ');
  var subBits = [];
  if (loc) subBits.push('📍 ' + loc);
  if (crew) subBits.push('with ' + crew);
  var statBits = [];
  if (km !== null) statBits.push('📏 ' + Math.round(km) + ' km');
  if (elev !== null) statBits.push('⛰️ ' + Math.round(elev) + ' m');
  if (hrs !== null) statBits.push('⏱️ ' + Math.round(hrs) + ' hrs');
  return {
    name: name, day: day, month: month,
    sub: subBits.join(' · '),
    stats: statBits.join(' '),
  };
}

/**
 * Read trips from TripLogsRepository (preferred) or localStorage cache
 * (fallback). Pure function so `getContent()` can reuse without side effects.
 * @returns {Array}
 */
function _historyPanelReadTrips() {
  var trips = [];
  // Primary: TripLogsRepository (MongoDB-refreshed).
  try {
    var repo = window.TripLogsRepository;
    if (repo && typeof repo.getAll === 'function') {
      var all = repo.getAll();
      if (Array.isArray(all)) {
        all.sort(function (a, b) {
          return (b.endTs || a.startTs || a.date || 0) - (a.endTs || a.startTs || a.date || 0);
        });
        trips = all;
      }
    }
  } catch (_) { /* fall through to cache */ }
  // Fallback: localStorage cache (pre-Repository data).
  if (!trips.length) {
    try {
      var raw = window.localStorage && window.localStorage.getItem('trip_dialed_pastLogs_cache');
      if (raw) {
        var parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) trips = parsed;
      }
    } catch (_) { /* fall through — empty array */ }
  }
  return trips;
}

/**
 * Build the panel body HTML string. Extracted from mount() so `getContent()`
 * (called by `globalShowPanel('trip-history')` / globalShowPanel('history'))
 * can return the same markup without mutating any DOM node.
 * @param {object} [props]
 * @returns {string} HTML markup
 */
function _historyPanelBuildBodyHtml(props) {
  var trips = _historyPanelReadTrips();
  var stats = _historyPanelReadStats(trips);
  var years = _historyPanelReadYearBuckets(trips);
  var hasTrips = trips.length > 0;

  // ── Condensed view (drawer) ──
  var html = '<div class="sheet-condensed">';
  // Lifetime mini-stats
  html += '<div class="mini-section"><div class="mini-stats">'
    + '<div class="mini-stat"><div class="v">' + stats.trips + '</div><div class="l">Trips</div></div>'
    + '<div class="mini-stat"><div class="v">' + stats.km + '<span style="font-size:10px;color:var(--text-tertiary);">km</span></div><div class="l">Distance</div></div>'
    + '<div class="mini-stat"><div class="v">' + (stats.elevation / 1000).toFixed(1) + '<span style="font-size:10px;color:var(--text-tertiary);">km</span></div><div class="l">Elevation</div></div>'
    + '</div></div>';
  // Distance by year
  if (years.length) {
    html += '<div class="mini-section"><div class="mini-h"><span>Distance by year</span></div>';
    var maxYearKm = 0;
    for (var y = 0; y < years.length; y++) {
      if (years[y].km > maxYearKm) maxYearKm = years[y].km;
    }
    for (var yi = 0; yi < years.length; yi++) {
      var yr = years[yi];
      var pct = maxYearKm > 0 ? Math.round((yr.km / maxYearKm) * 100) : 0;
      html += '<div class="bar-row"><span class="bl">' + yr.year + '</span>'
        + '<div class="bar-track"><div class="bar-fill" style="width:' + pct + '%;"></div></div>'
        + '<span class="bv">' + yr.count + ' ' + (yr.count === 1 ? 'trip' : 'trips') + '</span></div>';
    }
    html += '</div>';
  }
  // Recent trips (top 3)
  html += '<div class="mini-section"><div class="mini-h"><span>Recent trips</span></div><div class="mini-list">';
  if (hasTrips) {
    for (var i = 0; i < Math.min(trips.length, 3); i++) {
      var rc = _historyPanelTripFields(trips[i]);
      html += '<div class="mini-row">'
        + '<div class="ava" style="background:rgba(6,182,212,0.15);color:var(--accent);">' + _escH(rc.day) + '</div>'
        + '<div class="mr-body"><div class="mr-title">' + _escH(rc.name) + '</div>'
        + (rc.sub ? '<div class="mr-sub">' + _escH(rc.sub) + '</div>' : '')
        + '</div>'
        + (rc.stats ? '<div class="mr-val">' + _escH(rc.stats) + '</div>' : '')
        + '</div>';
    }
  } else {
    html += '<div class="mr-body"><div class="mr-sub">No trips logged yet.</div></div>';
  }
  html += '</div></div></div>';

  // ── Full-only view (expanded sheet) ──
  html += '<div class="sheet-full-only">';
  if (!hasTrips) {
    html += '<div class="sheet-empty-state" style="padding:40px 20px;text-align:center;">'
      + '<div style="font-size:40px;">📚</div>'
      + '<h3 style="margin:12px 0 6px;color:#f8fafc;">No trips logged yet</h3>'
      + '<p style="color:#94a3b8;font-size:13px;line-height:1.6;">Your completed trips will appear here with stats, routes, and gear used.</p>'
      + '<button class="btn primary" style="margin-top:14px;" onclick="window.globalOpenTripDesigner && window.globalOpenTripDesigner()">+ Plan your first trip</button>'
      + '</div>';
  } else {
    // Header
    html += '<div style="display:flex;justify-content:space-between;align-items:center;padding:20px 20px 12px;flex-wrap:wrap;gap:8px;">'
      + '<h3 style="margin:0;color:#f8fafc;font-size:16px;">📚 Past Trips · <span style="color:#94a3b8;font-weight:600;">' + trips.length + ' logged</span></h3>'
      + '<div style="display:flex;gap:6px;">'
      + '<button class="btn btn-secondary" style="font-size:12px;padding:6px 10px;">📤 Export CSV</button>'
      + '<button class="btn btn-secondary" style="font-size:12px;padding:6px 10px;">🗺️ View on map</button>'
      + '</div></div>';
    // Lifetime stat tiles
    html += '<div class="history-stats" role="group" aria-label="Lifetime stats summary" style="display:flex;gap:10px;padding:0 20px 14px;flex-wrap:wrap;">'
      + '<div class="stat-tile" style="flex:1;min-width:90px;background:rgba(255,255,255,0.04);border-radius:10px;padding:12px 14px;"><div style="font-size:20px;font-weight:800;color:#f8fafc;">' + stats.trips + '</div><div style="font-size:11px;color:#94a3b8;">Total Trips</div></div>'
      + '<div class="stat-tile" style="flex:1;min-width:90px;background:rgba(255,255,255,0.04);border-radius:10px;padding:12px 14px;"><div style="font-size:20px;font-weight:800;color:#f8fafc;">' + stats.km + '<span style="font-size:13px;color:#94a3b8;"> km</span></div><div style="font-size:11px;color:#94a3b8;">Distance</div></div>'
      + '<div class="stat-tile" style="flex:1;min-width:90px;background:rgba(255,255,255,0.04);border-radius:10px;padding:12px 14px;"><div style="font-size:20px;font-weight:800;color:#f8fafc;">' + (stats.elevation / 1000).toFixed(1) + '<span style="font-size:13px;color:#94a3b8;"> km</span></div><div style="font-size:11px;color:#94a3b8;">Elevation</div></div>'
      + '<div class="stat-tile" style="flex:1;min-width:90px;background:rgba(255,255,255,0.04);border-radius:10px;padding:12px 14px;"><div style="font-size:20px;font-weight:800;color:#f8fafc;">' + stats.hours + '<span style="font-size:13px;color:#94a3b8;"> hrs</span></div><div style="font-size:11px;color:#94a3b8;">Time Out</div></div>'
      + '</div>';
    // Year filter chips
    if (years.length) {
      html += '<div class="history-filters" role="group" aria-label="Filter trips by year" style="display:flex;gap:6px;padding:0 20px 14px;flex-wrap:wrap;">'
        + '<button class="chip on" style="font-size:12px;padding:5px 12px;border-radius:999px;border:1px solid rgba(255,255,255,0.12);background:var(--accent);color:#04121a;font-weight:700;">All time</button>';
      for (var fi = 0; fi < years.length; fi++) {
        var fy = years[fi];
        html += '<button class="chip" style="font-size:12px;padding:5px 12px;border-radius:999px;border:1px solid rgba(255,255,255,0.12);background:transparent;color:#cbd5e1;">' + fy.year + ' (' + fy.count + ')</button>';
      }
      html += '</div>';
    }
    // Full trip list
    html += '<div class="history-list" role="list" style="padding:0 12px 16px;">';
    for (var j = 0; j < trips.length; j++) {
      var rf = _historyPanelTripFields(trips[j]);
      html += '<div class="history-trip" role="listitem" style="display:flex;gap:12px;align-items:center;padding:12px 8px;border-bottom:1px solid rgba(255,255,255,0.05);">'
        + '<div class="history-date" style="flex:0 0 auto;width:46px;text-align:center;background:rgba(6,182,212,0.12);border-radius:8px;padding:6px 0;">'
        + '<div class="history-date-d" style="font-size:18px;font-weight:800;color:#f8fafc;line-height:1;">' + _escH(rf.day) + '</div>'
        + '<div class="history-date-m" style="font-size:11px;color:#94a3b8;text-transform:uppercase;">' + _escH(rf.month) + '</div></div>'
        + '<div class="history-info" style="flex:1;min-width:0;">'
        + '<div class="history-name" style="font-size:14px;font-weight:700;color:#f8fafc;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">' + _escH(rf.name) + '</div>'
        + (rf.sub ? '<div class="history-loc" style="font-size:12px;color:#94a3b8;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">' + _escH(rf.sub) + '</div>' : '')
        + '</div>'
        + (rf.stats ? '<div class="history-stats-mini" style="flex:0 0 auto;display:flex;gap:8px;font-size:11px;color:#94a3b8;flex-wrap:wrap;justify-content:flex-end;">' + _escH(rf.stats) + '</div>' : '')
        + '</div>';
    }
    html += '</div>';
  }
  html += '</div>';
  return html;
}

/**
 * Mount the Trip History panel into the inspector slot.
 * @param {HTMLElement} slotEl
 * @param {object} [props]
 */
function historyPanelMount(slotEl, props) {
  if (!slotEl) return;
  slotEl.innerHTML = _historyPanelBuildBodyHtml(props);
}

function historyPanelUnmount() { /* no-op */ }
function historyPanelRefresh(slotEl, props) { historyPanelMount(slotEl, props); }

var HistoryPanel = {
  mount: historyPanelMount,
  unmount: historyPanelUnmount,
  refresh: historyPanelRefresh,
  // A.4 — unified with the other 7 panel adapters. Same HTML as mount(),
  // no DOM mutation. Closes the missing-getContent gap that broke
  // globalShowPanel('trip-history') modal fallback.
  getContent: function (props) { return _historyPanelBuildBodyHtml(props); }
};

if (typeof window !== 'undefined') {
  window.HistoryPanel = HistoryPanel;
}