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

// PR-R1.7: view preferences migrate onto the versioned TripDialedStorage
// namespace (js/trip-dialed-storage.mjs). Falls back to the legacy flat
// keys while the adapter is unavailable so pre-namespace stored values
// keep working, and retires the flat key on the next write via migrate.
// PR-N bugfix: these .mjs panels bundle into ONE <script type="module">,
// which runs in strict mode. Function declarations inside an if-block are
// BLOCK-scoped in strict mode, so the previous `if (typeof _tdsGet ===
// 'undefined') { function _tdsGet... function _tdsSet... }` guard never
// made _tdsGet/_tdsSet visible at module scope → "_tdsSet is not defined"
// ReferenceError when a user changed the view prefs (celestial/history
// group/range toggles). var-assigned function expressions hoist to module
// scope; the typeof guard still lets the first panel define the pair and
// later panels (same concatenated module) reuse them.
var _tdsGet = (typeof _tdsGet === 'undefined')
  ? function (key, fallback) {
      try {
        if (window.TripDialedStorage && typeof window.TripDialedStorage.get === 'function') {
          var v = window.TripDialedStorage.get(key);
          return v === undefined ? fallback : v;
        }
        return window.localStorage.getItem(key) || fallback;
      } catch (_) { return fallback; }
    }
  : _tdsGet;
var _tdsSet = (typeof _tdsSet === 'undefined')
  ? function (key, value) {
      try {
        if (window.TripDialedStorage && typeof window.TripDialedStorage.set === 'function') {
          window.TripDialedStorage.set(key, value, { migrate: true });
        } else {
          window.localStorage.setItem(key, String(value));
        }
      } catch (_) {}
    }
  : _tdsSet;
var S = typeof window !== 'undefined' ? window._sharedPanel : null;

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

/** Compact number formatting for trip stat tiles (1 decimal below 100, rounded above). */
function _historyPanelFmtNum(n) {
  if (n === null || n === undefined || isNaN(n)) return null;
  if (n >= 1000) return Math.round(n).toLocaleString();
  if (n >= 100) return Math.round(n).toString();
  return (Math.round(n * 10) / 10).toString();
}

/** Derive a visual activity emoji from a trip's activity string (deterministic fallback). */
function _historyPanelActivityEmoji(activity, idx) {
  var a = String(activity || '').toLowerCase();
  if (a.indexOf('climb') !== -1 || a.indexOf('mount') !== -1) return '🧗';
  if (a.indexOf('bike') !== -1 || a.indexOf('cycl') !== -1) return '🚵';
  if (a.indexOf('ski') !== -1 || a.indexOf('snow') !== -1) return '🎿';
  if (a.indexOf('paddle') !== -1 || a.indexOf('kayak') !== -1 || a.indexOf('canoe') !== -1) return '🛶';
  if (a.indexOf('trail') !== -1 || a.indexOf('walk') !== -1) return '🥾';
  if (a.indexOf('summit') !== -1 || a.indexOf('peak') !== -1) return '🏔️';
  var pool = ['🥾', '🏔️', '🧭', '🏕️', '⛰️', '🌲', '🚶', '🏞️'];
  return pool[Math.abs(idx || 0) % pool.length];
}

/** Extract a single trip row's display fields. */
function _historyPanelTripFields(t, idx) {
  var name = t.name || t.locationName || 'Trip';
  var ts = t.endTs || t.startTs || t.date || t.timestamp;
  if (typeof ts !== 'number') {
    ts = (typeof ts === 'string' || ts instanceof Date) ? new Date(ts).getTime() : 0;
  }
  var dateObj = ts ? new Date(ts * (ts > 1e11 ? 1 : 1000)) : null;
  var months = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
  var day = dateObj ? String(dateObj.getDate()) : '—';
  var month = dateObj ? months[dateObj.getMonth()] : '';
  var year = dateObj ? String(dateObj.getFullYear()) : '';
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
  if (km !== null) statBits.push('📏 ' + _historyPanelFmtNum(km) + ' km');
  if (elev !== null) statBits.push('⛰️ ' + _historyPanelFmtNum(elev) + ' m');
  if (hrs !== null) statBits.push('⏱️ ' + _historyPanelFmtNum(hrs) + ' hrs');
  var photo = t.photoUrl || t.coverPhoto || t.photo || '';
  return {
    name: name, day: day, month: month, year: year,
    sub: subBits.join(' · '),
    stats: statBits.join(' '),
    km: km, elev: elev, hrs: hrs,
    photo: (typeof photo === 'string') ? photo : '',
    activity: (typeof t.activity === 'string') ? t.activity : '',
    emoji: _historyPanelActivityEmoji(t.activity, idx),
  };
}

// ── Table header sort (user request: click any data header to sort) ──
// Persisted under `td_hist_table_sort` as `"<col>|<dir>"` (col: date|name|
// sub|stats; dir: asc|desc). Deliberately separate from the ⋯ menu's
// `td_hist_sort` (grid ordering) so the two surfaces never fight.
var HIST_TABLE_SORT_KEY = 'td_hist_table_sort';

function _historyPanelTableSortKey() {
  var raw = _tdsGet(HIST_TABLE_SORT_KEY, 'date|desc');
  var parts = String(raw || '').split('|');
  var col = parts[0];
  if (col !== 'date' && col !== 'name' && col !== 'sub' && col !== 'stats') col = 'date';
  return { col: col, dir: parts[1] === 'asc' ? 'asc' : 'desc' };
}

/** Sort trips for the table view; rows keep their ORIGINAL index so the
 *  detail click (data-trip-idx → trips[idx]) stays correct after sorting. */
function _historyPanelSortTrips(trips, col, dir) {
  var dirMul = dir === 'asc' ? 1 : -1;
  var idxd = [];
  for (var si = 0; si < trips.length; si++) idxd.push({ trip: trips[si], idx: si });
  function tsVal(t) {
    var ts = t.endTs || t.startTs || t.date || t.timestamp || 0;
    if (typeof ts !== 'number') {
      ts = (typeof ts === 'string' || ts instanceof Date) ? new Date(ts).getTime() : 0;
    }
    return ts * (ts > 1e11 ? 1 : 1000); // seconds → ms, same as the field extractor
  }
  idxd.sort(function (a, b) {
    var cmp = 0;
    if (col === 'date') {
      cmp = (tsVal(a.trip) - tsVal(b.trip)) * dirMul;
    } else if (col === 'name') {
      cmp = String(a.trip.name || a.trip.locationName || 'Trip').toLowerCase()
        .localeCompare(String(b.trip.name || b.trip.locationName || 'Trip').toLowerCase()) * dirMul;
    } else if (col === 'sub') {
      cmp = String(_historyPanelTripFields(a.trip).sub || '').toLowerCase()
        .localeCompare(String(_historyPanelTripFields(b.trip).sub || '').toLowerCase()) * dirMul;
    } else if (col === 'stats') {
      var fa = _historyPanelTripFields(a.trip);
      var fb = _historyPanelTripFields(b.trip);
      cmp = ((fa.km !== null ? fa.km : -1) - (fb.km !== null ? fb.km : -1)) * dirMul;
      if (cmp === 0) cmp = ((fa.elev !== null ? fa.elev : -1) - (fb.elev !== null ? fb.elev : -1)) * dirMul;
      if (cmp === 0) cmp = ((fa.hrs !== null ? fa.hrs : -1) - (fb.hrs !== null ? fb.hrs : -1)) * dirMul;
    }
    if (cmp === 0) cmp = a.idx - b.idx; // stable tiebreak — keep original order
    return cmp;
  });
  return idxd;
}

// ⋯ menu sort options (td_hist_sort) mapped to the shared sort machinery:
// newest → date desc, oldest → date asc, A–Z → name asc, distance → stats desc.
var OVERFLOW_SORT_COLS = {
  'newest': ['date', 'desc'],
  'oldest': ['date', 'asc'],
  'az': ['name', 'asc'],
  'dist': ['stats', 'desc'],
};

/** Apply the ⋯ menu's persisted sort (td_hist_sort) to a trip list. Pure,
 *  idempotent; used by BOTH the mount (so the data-trip-idx click closure
 *  matches the rendered order) and the body builder. */
function _historyPanelApplyOverflowSort(trips) {
  if (!Array.isArray(trips) || !trips.length) return trips;
  var sortOrder = 'newest';
  try { sortOrder = _tdsGet('td_hist_sort', 'newest'); } catch (_) {}
  var os = OVERFLOW_SORT_COLS[sortOrder] || OVERFLOW_SORT_COLS.newest;
  return _historyPanelSortTrips(trips, os[0], os[1]).map(function (r) { return r.trip; });
}

/** Sort indicator for a table header: ↕ idle, ▲/▼ on the active column. */
function _historyPanelSortIndicator(col, activeCol, activeDir) {
  if (col !== activeCol) return '<span class="hist-th-ind" aria-hidden="true">↕</span>';
  return '<span class="hist-th-ind" aria-hidden="true">' + (activeDir === 'asc' ? '▲' : '▼') + '</span>';
}

/**
 * Read trips from TripLogsRepository (preferred), localStorage cache, or
 * rich sample trip logs fallback. Pure function without side effects.
 * @returns {Array}
 */
function _historyPanelReadTrips() {
  var trips = [];
  try {
    var repo = window.TripLogsRepository;
    if (repo && typeof repo.getAll === 'function') {
      var all = repo.getAll();
      if (Array.isArray(all) && all.length > 0) {
        all.sort(function (a, b) {
          return (b.endTs || a.startTs || a.date || 0) - (a.endTs || a.startTs || a.date || 0);
        });
        trips = all;
      }
    }
  } catch (_) { /* fall through */ }

  if (!trips.length) {
    try {
      var raw = window.localStorage && window.localStorage.getItem('trip_dialed_pastLogs_cache');
      if (raw) {
        var parsed = JSON.parse(raw);
        if (Array.isArray(parsed) && parsed.length > 0) trips = parsed;
      }
    } catch (_) { /* fall through */ }
  }

  // No sample fallback — return empty array when no real trips exist
  return trips;
}

/** Open the canonical JournalFullWidget trip-detail view for a trip log. */
function _openTripDetailSubpanel(tripObj) {
  if (!tripObj || typeof window === 'undefined') return;
  var insp = window.globalRightInspector;
  // Preferred: nested sub-panel overlay — the history panel (even when
  // fullscreen) stays mounted beneath; the journal details slide over it
  // and closing them reveals the history sheet again (user request).
  if (insp && typeof insp.openSubPanel === 'function') {
    try {
      var opened = insp.openSubPanel('journal', {
        title: 'Trip Details',
        icon: '📓',
        props: { mode: 'summary', readOnly: true, trip: tripObj }
      });
      if (opened) return;
    } catch (_) {}
  }
  // Fallback: replace the current panel (hosts without openSubPanel).
  if (insp && typeof insp.mountPanel === 'function') {
    try {
      insp.mountPanel('journal', { mode: 'summary', readOnly: true, trip: tripObj });
      return;
    } catch (_) {}
  }
  if (S && typeof S.openTripDetail === 'function') {
    S.openTripDetail(tripObj);
    return;
  }
  console.warn('[HistoryPanel] Shared trip-detail view unavailable');
}

/**
 * Build the panel body HTML string.
 * @param {object} [props]
 * @returns {string} HTML markup
 */
function _historyPanelBuildBodyHtml(props, trips) {
  // Mount passes the already-sorted list (so data-trip-idx stays aligned
  // with the click closure); standalone calls (getContent) sort here.
  // Keep the original array too — table rows store original indices in
  // data-trip-idx, so table lookups must use the unsorted array.
  var allTrips = trips;
  if (!Array.isArray(trips)) {
    allTrips = _historyPanelReadTrips();
    trips = _historyPanelApplyOverflowSort(allTrips);
  }
  var stats = _historyPanelReadStats(trips);
  var years = _historyPanelReadYearBuckets(trips);
  var hasTrips = trips.length > 0;

  // ── Condensed view (drawer) — the emoji/title/sub header block was
  // removed (TODO): the lifetime mini-stats below open the drawer directly. ──
  var html = '<div class="sheet-condensed">';

  // Lifetime mini-stats
  html += '<div class="mini-section hist-pad-0-20-12"><div class="hist-mini-stats">'
    + '<div class="hist-mini-stat"><div class="hist-stat-v hist-stat-v--default">' + stats.trips + '</div><div class="hist-stat-l">Trips</div></div>'
    + '<div class="hist-mini-stat"><div class="hist-stat-v hist-stat-v--accent">' + stats.km + '</div><div class="hist-stat-l">Distance km</div></div>'
    + '<div class="hist-mini-stat"><div class="hist-stat-v hist-stat-v--warn">' + (stats.elevation / 1000).toFixed(1) + 'k</div><div class="hist-stat-l">Elev km</div></div>'
    + '</div></div>'

  // Empty state — no trips logged yet
  + (!hasTrips ? '<div class="hist-empty">'
    + '<div class="hist-empty-icon">🥾</div>'
    + '<div class="hist-empty-title">' + S.t('panel.history.empty', 'No trips yet') + '</div>'
    + '<div class="hist-empty-desc">Your completed adventures will appear here. Plan and finish a trip to start building your history.</div>'
    + '</div>' : '');

  // Compact count hint — the condensed drawer is a digest ONLY. Trip-level
  // data (year grouping, cards, table) lives in the FULL view so nothing is
  // duplicated between the two panes.
  if (hasTrips) {
    html += '<div class="mini-section hist-pad-0-20-12"><div class="hist-drawer-hint">'
      + '<span class="hist-drawer-hint-ico" aria-hidden="true">📚</span>'
      + '<span class="hist-drawer-hint-txt">' + trips.length + ' ' + (trips.length === 1 ? 'trip' : 'trips') + ' logged — open full history for the complete log.</span>'
      + '</div></div>';
  }

  html += '<button type="button" class="panel-open-full-btn" id="hist-panel-open-full"><span class="panel-ico">⛶</span> Open Full Trip History</button>'
    + '</div>';

  // ── Full-only view (expanded sheet) ──
  if (!hasTrips) {
    html += '<div class="sheet-full-only hist-pad-16-20-24">'
      + '<div class="hist-full-empty">'
      + '<div class="hist-full-empty-icon">🥾</div>'
      + '<div class="hist-full-empty-title">No trips yet</div>'
      + '<div class="hist-full-empty-desc">Complete a trip and it will appear here. Your adventure history builds automatically as you plan and finish outings.</div>'
      + '<button type="button" class="hist-full-empty-cta" id="hist-plan-first" data-i18n="panel.history.planFirst">🚀 Plan your first trip</button>'
      + '</div>'
      + '</div>';
  } else {
    html += '<div class="sheet-full-only hist-pad-16-20-24">'
    // ── Hero banner ──────────────────────────────────────────────
    html += '<div class="hist-hero">'
    + '<div class="hist-hero-row">'
    +   '<div class="hist-hero-icon">📚</div>'
    +   '<div class="hist-hero-text">'
    +     '<div class="hist-hero-title">' + S.t('panel.history.title', 'Trip History') + '</div>'
    +     '<div class="hist-hero-sub">Your adventure log — every step tracked</div>'
    +   '</div>'
    + '</div>'
    + '<div class="hist-hero-chips">'
    +   '<span class="hist-chips-sep"><span class="hist-chips-val hist-chips-val--accent">' + stats.trips + '</span> trips</span>'
    +   '<span class="hist-chips-sep"><span class="hist-chips-val hist-chips-val--accent">' + stats.km + '</span> km</span>'
    +   '<span class="hist-chips-sep"><span class="hist-chips-val hist-chips-val--warn">' + (stats.elevation / 1000).toFixed(1) + 'k</span> elev</span>'
    +   '<span class="hist-chips-sep"><span class="hist-chips-val hist-chips-val--success">' + stats.hours + '</span> hrs</span>'
    + '</div>'
    + '</div>'
    + '\n'
    // Single-Row Controls Toolbar (Search + Overflow menu + View toggle)
  html += '<div class="hist-toolbar">'
    +   '<div class="hist-search-wrap">'
    +     '<span class="hist-search-icon">🔍</span>'
      +     '<input type="text" id="hist-panel-search" placeholder="Search past trips by name or location…" class="search-input-canonical" />'
    +   '</div>'
    +   '<div class="panel-overflow-wrap" id="hist-overflow-wrap"><button class="panel-btn panel-btn-ghost panel-btn-sm panel-overflow-btn" id="hist-overflow-btn" type="button" title="View, sort & filter options" aria-haspopup="true" aria-expanded="false"><span aria-hidden="true">⋯</span></button>' +
            '<div class="panel-overflow-popover" id="hist-overflow-popover" role="menu" hidden>' +
              '<div class="panel-overflow-section"><div class="panel-overflow-section-label">Sort</div>' +
                '<div class="panel-overflow-row">' +
                  '<button class="panel-overflow-chk" id="hist-sort-newest" role="menuitemradio" aria-checked="true">📅 Newest</button>' +
                  '<button class="panel-overflow-chk" id="hist-sort-oldest" role="menuitemradio" aria-checked="false">📅 Oldest</button>' +
                '</div>' +
                '<div class="panel-overflow-row">' +
                  '<button class="panel-overflow-chk" id="hist-sort-az" role="menuitemradio" aria-checked="false">🔤 A–Z</button>' +
                  '<button class="panel-overflow-chk" id="hist-sort-dist" role="menuitemradio" aria-checked="false">📏 Distance</button>' +
                '</div>' +
              '</div>' +
              '<div class="panel-overflow-section"><div class="panel-overflow-section-label">View</div>' +
                '<div class="panel-overflow-row">' +
                  '<button class="panel-overflow-chk" id="hist-view-grid" role="menuitemradio" aria-checked="true">▦ Grid</button>' +
                  '<button class="panel-overflow-chk" id="hist-view-table" role="menuitemradio" aria-checked="false">☰ Table</button>' +
                '</div>' +
              '</div>' +
              '<div class="panel-overflow-section"><div class="panel-overflow-section-label">Group</div>' +
                '<div class="panel-overflow-row">' +
                  '<button class="panel-overflow-row panel-overflow-toggle" id="hist-group-toggle" role="menuitemcheckbox" aria-checked="true"><span class="panel-overflow-toggle-track"><span class="panel-overflow-toggle-knob"></span></span> Group by year</button>' +
                '</div>' +
              '</div>' +
            '</div>' +
          '</div>' +
    '</div>';

  // Horizontal Year filter chips (Placed horizontally without wrapping, max-width max-content)
  if (years.length) {
    html += '<div id="hist-cat-chips" class="hist-filters" role="group" aria-label="Filter trips by year">'
      + '<button type="button" class="chip hist-filter-btn hist-chip-active" data-cat="all">All Time (' + trips.length + ')</button>';
    for (var fi = 0; fi < years.length; fi++) {
      var fy = years[fi];
      html += '<button type="button" class="chip hist-filter-btn" data-cat="' + fy.year + '">' + fy.year + ' (' + fy.count + ')</button>';
    }
    html += '</div>';
  }

  // Grid / Cards View Container — grouped by year when "Group by year"
  // is on: full-width year headers (2026 / 2025 / …) sit above their cards
  // in the same CSS grid (headers span all columns via grid-column 1 / -1).
  var groupByOn = false;
  try { groupByOn = _tdsGet('td_hist_group', 'year') === 'year'; } catch (_) {}
  html += '<div class="hist-grid-cont' + (groupByOn ? ' hist-grouping-on' : '') + '" id="hist-view-grid-container">';
  var byYear = {};
  for (var j = 0; j < trips.length; j++) {
    var rf = _historyPanelTripFields(trips[j], j);
    var yrVal = rf.year || (trips[j].date ? new Date(trips[j].date).getFullYear() : '2026');
    var coverStyle = rf.photo
      ? ' style="background-image:url(&quot;' + _escH(rf.photo) + '&quot;);"'
      : '';
    var tiles = '';
    if (rf.km !== null) tiles += '<div class="hist-card-tile"><span class="hct-ico">📏</span><span class="hct-val">' + _escH(_historyPanelFmtNum(rf.km)) + ' km</span></div>';
    if (rf.elev !== null) tiles += '<div class="hist-card-tile"><span class="hct-ico">⛰️</span><span class="hct-val">' + _escH(_historyPanelFmtNum(rf.elev)) + ' m</span></div>';
    if (rf.hrs !== null) tiles += '<div class="hist-card-tile"><span class="hct-ico">⏱️</span><span class="hct-val">' + _escH(_historyPanelFmtNum(rf.hrs)) + ' hrs</span></div>';
    if (!tiles) tiles = '<div class="hist-card-tile hist-card-tile--full"><span class="hct-ico">✓</span><span class="hct-val">Completed</span></div>';
    var cardHtml = '<div class="hist-card trip-item-clickable" data-idx="' + j + '" data-trip-idx="' + j + '" data-year="' + _escH(String(yrVal)) + '" role="button" tabindex="0" aria-label="View details for ' + _escH(rf.name) + '">'
      +   '<div class="hist-card-cover"' + coverStyle + '>'
      +     '<div class="hist-card-cover-shade"></div>'
      +     '<span class="hist-card-cover-emoji" aria-hidden="true">' + rf.emoji + '</span>'
      +     (yrVal ? '<span class="hist-card-cover-year">' + _escH(String(yrVal)) + '</span>' : '')
      +     '<div class="hist-card-date">'
      +       '<span class="hist-card-date-day">' + _escH(rf.day) + '</span>'
      +       '<span class="hist-card-date-mon">' + _escH(rf.month) + '</span>'
      +     '</div>'
      +   '</div>'
      +   '<div class="hist-card-body">'
      +     '<div class="hist-card-title">' + _escH(rf.name) + '</div>'
      +     (rf.sub ? '<div class="hist-card-sub">' + _escH(rf.sub) + '</div>' : '')
      +   '</div>'
      +   '<div class="hist-card-tiles">' + tiles + '</div>'
      +   '<div class="hist-card-footer">'
      +     '<span class="hist-card-status">Completed ✓</span>'
      +     '<span class="hist-card-cta">View details →</span>'
      +   '</div>'
      + '</div>';
    if (!byYear[yrVal]) byYear[yrVal] = [];
    byYear[yrVal].push(cardHtml);
  }
  var groupYears = Object.keys(byYear).sort(function (a, b) { return Number(b) - Number(a); });
  for (var gy = 0; gy < groupYears.length; gy++) {
    var gYear = groupYears[gy];
    var gCount = byYear[gYear].length;
    html += '<div class="hist-group-head" data-group-year="' + _escH(gYear) + '">'
      + '<span class="hgh-year">' + _escH(gYear) + '</span>'
      + '<span class="hgh-count">' + gCount + ' ' + (gCount === 1 ? 'trip' : 'trips') + '</span>'
      + '</div>';
    html += byYear[gYear].join('');
  }
  html += '</div>';

  // Log Table View Container (hidden by default). Headers are sortable
  // (user request): each data column is a full-cell button with an ↕/▲/▼
  // indicator; the active column carries aria-sort. Sorting only affects
  // the table — rows keep their original data-trip-idx for details.
  var tSort = _historyPanelTableSortKey();
  var tRows = _historyPanelSortTrips(trips, tSort.col, tSort.dir);
  function thSortCell(col, label) {
    var ariaSort = tSort.col === col ? (tSort.dir === 'asc' ? 'ascending' : 'descending') : 'none';
    return '<th class="hist-th-sort" data-hist-sort="' + col + '" aria-sort="' + ariaSort + '">'
      + '<button type="button" class="hist-th-btn" data-hist-sort="' + col + '">'
      + label + ' ' + _historyPanelSortIndicator(col, tSort.col, tSort.dir)
      + '</button></th>';
  }
  html += '<div id="hist-view-table-container" class="hist-table-wrap" style="display:none;">'
    + '<table class="hist-table">'
    + '<thead>'
    + '<tr>'
    + thSortCell('date', 'Date')
    + thSortCell('name', 'Trip Name')
    + thSortCell('sub', 'Location / Sub')
    + thSortCell('stats', 'Stats')
    + '<th class="hist-td-action">Action</th>'
    + '</tr>'
    + '</thead>'
    + '<tbody>';
  for (var k = 0; k < tRows.length; k++) {
    var tr = _historyPanelTripFields(tRows[k].trip);
    var yrVal = _historyPanelTripFields(tRows[k].trip).year || '2026';
    html += '<tr class="trip-item-clickable" data-idx="' + tRows[k].idx + '" data-trip-idx="' + tRows[k].idx + '" data-year="' + yrVal + '">'
      + '<td class="hist-td-date">' + _escH(tr.month + ' ' + tr.day) + '</td>'
      + '<td class="hist-td-name">' + _escH(tr.name) + '</td>'
      + '<td class="hist-td-sub">' + _escH(tr.sub) + '</td>'
      + '<td class="hist-td-stats">' + _escH(tr.stats) + '</td>'
      + '<td class="hist-td-action"><button type="button" class="btn" data-trip-idx="' + tRows[k].idx + '">Inspect</button></td>'
      + '</tr>';
  }
  html += '</tbody></table></div>';

  html += '</div>';
  }
  return '<div class="hist-root">' + html + '</div>';
}

/**
 * Mount the Trip History panel into the inspector slot.
 * @param {HTMLElement} slotEl
 * @param {object} [props]
 */
function historyPanelMount(slotEl, props) {
  if (!slotEl) return;
  // Apply the ⋯ menu sort here TOO so the wireCardClicks closure (trips[idx]
  // from data-trip-idx) matches the rendered, sorted order exactly.
  // Keep the original array for table-row lookups: table rows preserve their
  // ORIGINAL index in data-trip-idx, while grid cards use the overflow-sorted
  // index.
  var allTrips = _historyPanelReadTrips();
  var trips = _historyPanelApplyOverflowSort(allTrips);
  slotEl.innerHTML = _historyPanelBuildBodyHtml(props, trips);

  // Update sidebar badge — Phase 1 (reactive badge system): announce on
  // the app event bus; the rail subscribes to trips:changed and re-syncs.
  if (typeof window !== 'undefined' && window.globalAppEventBus &&
      typeof window.globalAppEventBus.emit === 'function') {
    try {
      window.globalAppEventBus.emit('trips:changed', { tabId: 'trip-history', count: trips.length });
    } catch (_) { /* best-effort */ }
  }

  // ── Wire "Plan your first trip" CTA (full empty state) ──────────────
  // Closes the history full panel + right inspector, switches the shell to
  // designing mode and mounts the Trip Designer — the canonical pattern
  // used by FavouritesPanel / DiscoveryPanel / CrewPanel.
  var planFirstBtn = slotEl.querySelector('#hist-plan-first');
  if (planFirstBtn) {
    planFirstBtn.addEventListener('click', function () {
      var wrapper = slotEl.closest ? slotEl.closest('.rail-sheet-wrapper') : null;
      if (wrapper) wrapper.classList.remove('fullscreen');
      if (window.globalRightInspector && typeof window.globalRightInspector.close === 'function') {
        try { window.globalRightInspector.close(); } catch (_) {}
      }
      if (window.globalShellMode && typeof window.globalShellMode.set === 'function') {
        window.globalShellMode.set('designing');
      }
      setTimeout(function () {
        var canvas = document.getElementById('shell-canvas');
        if (canvas && typeof window.globalMountTripDesignerView === 'function') {
          window.globalMountTripDesignerView(canvas);
        }
      }, 50);
    });
  }

  // ── Wire open full button ───────────────────────────────────────────
  if (S && typeof S.wireOpenFullBtn === 'function') {
    S.wireOpenFullBtn(slotEl, 'hist-panel-open-full');
  } else {
    var cta = slotEl.querySelector('#hist-panel-open-full');
    if (cta) {
      cta.addEventListener('click', function () {
        var wrapper = slotEl.closest ? slotEl.closest('.rail-sheet-wrapper') : null;
        if (wrapper) wrapper.classList.add('fullscreen');
      });
    }
  }

  // ── Wire search filter ─────────────────────────────────────────────
  if (S && typeof S.wireSearch === 'function') {
    S.wireSearch(slotEl, 'hist-panel-search', '.sheet-full-only .trip-item-clickable');
    // Keep year-group headers in sync when the search hides whole groups.
    var searchInput = slotEl.querySelector('#hist-panel-search');
    if (searchInput && typeof searchInput.addEventListener === 'function') {
      searchInput.addEventListener('input', function () { _histSyncGroupHeaders(slotEl); });
    }
  }

  // ── Wire year filter chips ─────────────────────────────────────────
  if (S && typeof S.wireCatChips === 'function') {
    S.wireCatChips(slotEl, '.hist-filter-btn', '.sheet-full-only .trip-item-clickable', 'data-year', function () { _histSyncGroupHeaders(slotEl); });
  }

  // ── Wire overflow menu (⋯) — view, sort, group ────────────────────
  // The Grid ⇄ Table switch lives in the ⋯ menu (the toolbar toggle was
  // removed by user request); _wireOverflowMenu applies the persisted view.
  _wireOverflowMenu(slotEl);

  // ── Wire sortable table headers (user request) ─────────────────────
  _wireTableSort(slotEl);

  // ── Wire item click → inspect trip detail ──────────────────────────
  // Explicit buttonSelector (NO [role="button"]): the cards carry
  // role="button" for a11y, and wireCardClicks' default excludes
  // [role="button"] elements — which would swallow the card itself and
  // kill both click and Enter/Space activation.
  if (S && typeof S.wireCardClicks === 'function') {
    S.wireCardClicks(slotEl, '.trip-item-clickable', 'button, a, input, select, label', function (item) {
      var idx = parseInt(item.getAttribute('data-trip-idx'), 10);
      if (!isNaN(idx)) {
        var isTableRow = item.closest && item.closest('#hist-view-table-container');
        var trip = isTableRow ? allTrips[idx] : trips[idx];
        if (trip) _openTripDetailSubpanel(trip);
      }
    });
  }

  // Table Inspect buttons — the row itself opens details via wireCardClicks,
  // but the button is a REAL control (excluded from the row handler by its
  // buttonSelector) and was never wired — a dead button (user request).
  // Each Inspect button carries its own data-trip-idx so the delegated
  // handler is robust in every DOM shape.
  var histTableWrap = slotEl.querySelector('#hist-view-table-container');
  if (histTableWrap && typeof histTableWrap.addEventListener === 'function') {
    histTableWrap.addEventListener('click', function (e) {
      var t = e && e.target;
      var b = t && t.tagName === 'BUTTON' ? t : (t && t.closest ? t.closest('button') : null);
      if (!b) return;
      var bidx = parseInt(b.getAttribute && b.getAttribute('data-trip-idx'), 10);
      if (!isNaN(bidx) && allTrips[bidx]) {
        _openTripDetailSubpanel(allTrips[bidx]);
      }
    });
  }

  // Apply i18n to all [data-i18n] elements in the panel
  if (S && typeof S.applyI18n === 'function') S.applyI18n(slotEl);
}

/** Hide year-group headers whose cards are all filtered out (search or
 *  year chips) so an empty group never leaves a dangling header. */
function _histSyncGroupHeaders(slotEl) {
  if (!slotEl || typeof slotEl.querySelectorAll !== 'function') return;
  var heads = slotEl.querySelectorAll('.hist-group-head');
  for (var i = 0; i < heads.length; i++) {
    var h = heads[i];
    var year = h.getAttribute('data-group-year');
    var cards = year ? slotEl.querySelectorAll('.hist-grid-cont .trip-item-clickable[data-year="' + year + '"]') : [];
    var visible = false;
    for (var c = 0; c < cards.length; c++) {
      if (cards[c].style.display !== 'none') { visible = true; break; }
    }
    h.style.display = visible ? '' : 'none';
  }
}

/** Sortable table headers — click a data column to sort (toggle direction
 *  on repeat clicks), persist under HIST_TABLE_SORT_KEY, re-mount to apply
 *  (mirrors the ⋯ overflow sort). Action column is intentionally inert. */
function _wireTableSort(slotEl) {
  if (!slotEl || typeof slotEl.querySelector !== 'function') return;
  var table = slotEl.querySelector('#hist-view-table-container .hist-table');
  if (!table || typeof table.addEventListener !== 'function') return;
  if (table.getAttribute('data-wired-table-sort') !== null) return;
  table.setAttribute('data-wired-table-sort', '');
  table.addEventListener('click', function (e) {
    var btn = e.target && e.target.closest ? e.target.closest('[data-hist-sort]') : null;
    if (!btn) return;
    var col = btn.getAttribute('data-hist-sort');
    if (col !== 'date' && col !== 'name' && col !== 'sub' && col !== 'stats') return;
    var cur = _historyPanelTableSortKey();
    var dir = cur.col === col ? (cur.dir === 'asc' ? 'desc' : 'asc') : (col === 'date' ? 'desc' : 'asc');
    _tdsSet(HIST_TABLE_SORT_KEY, col + '|' + dir);
    if (typeof slotEl !== 'undefined' && slotEl.isConnected) {
      historyPanelMount(slotEl, {});
    }
  });
}

/** Overflow menu (⋯) — view toggle, sort, group by year. */
function _wireOverflowMenu(slotEl) {
  var wrap = slotEl.querySelector('#hist-overflow-wrap');
  if (!wrap) return;
  var btn = slotEl.querySelector('#hist-overflow-btn');
  var popover = slotEl.querySelector('#hist-overflow-popover');
  if (!btn || !popover) return;

  // Read persisted state
  var sortOrder = 'newest';
  var groupBy = 'year';
  var viewMode = 'grid';
  try {
    sortOrder = _tdsGet('td_hist_sort', 'newest');
    groupBy = _tdsGet('td_hist_group', 'year');
    viewMode = _tdsGet('td_hist_view', 'grid');
  } catch (_) {}

  // Toggle popover open/close
  btn.addEventListener('click', function (e) {
    e.stopPropagation();
    var isOpen = popover.hasAttribute('hidden') === false;
    if (isOpen) {
      popover.setAttribute('hidden', '');
      btn.setAttribute('aria-expanded', 'false');
    } else {
      popover.removeAttribute('hidden');
      btn.setAttribute('aria-expanded', 'true');
    }
  });

  // Close popover on outside click
  document.addEventListener('click', function (e) {
    if (!wrap.contains(e.target)) {
      popover.setAttribute('hidden', '');
      btn.setAttribute('aria-expanded', 'false');
    }
  });

  // Close popover on Escape
  popover.addEventListener('keydown', function (e) {
    if (e.key === 'Escape') {
      popover.setAttribute('hidden', '');
      btn.setAttribute('aria-expanded', 'false');
      btn.focus();
    }
  });

  // ── Sort options ───────────────────────────────────────────────────
  // Queried from slotEl (not popover) — same elements in the real DOM, and
  // keeps the radio wiring testable in harnesses whose mock DOM flattens
  // nesting.
  var sortBtns = slotEl.querySelectorAll('[id^="hist-sort-"]');
  for (var si = 0; si < sortBtns.length; si++) {
    (function (sb) {
      sb.addEventListener('click', function (e) {
        e.stopPropagation();
        // Uncheck all
        for (var j = 0; j < sortBtns.length; j++) { sortBtns[j].setAttribute('aria-checked', 'false'); }
        sb.setAttribute('aria-checked', 'true');
        var val = (sb.getAttribute ? (sb.getAttribute('id') || sb.id) : sb.id) || '';
        val = String(val).replace('hist-sort-', '');
        _tdsSet('td_hist_sort', val);
        // Close popover
        popover.setAttribute('hidden', '');
        btn.setAttribute('aria-expanded', 'false');
        // Refresh to apply sort
        if (typeof slotEl !== 'undefined' && slotEl.isConnected) {
          historyPanelMount(slotEl, {});
        }
      });
    })(sortBtns[si]);
  }

  // Set initial checked state — EVERY option is set explicitly. The
  // template hardcodes aria-checked="true" on Newest, so only touching the
  // matched option left a second radio checked whenever a different sort
  // was persisted (user report: the menu "allows selecting both").
  for (var sj = 0; sj < sortBtns.length; sj++) {
    var sbId = sortBtns[sj].getAttribute ? (sortBtns[sj].getAttribute('id') || sortBtns[sj].id) : sortBtns[sj].id;
    sortBtns[sj].setAttribute('aria-checked', sbId === 'hist-sort-' + sortOrder ? 'true' : 'false');
  }

  // ── Group by year toggle (canonical .panel-overflow-toggle button) ─
  var groupToggle = slotEl.querySelector('#hist-group-toggle');
  if (groupToggle) {
    groupToggle.setAttribute('aria-checked', groupBy === 'year' ? 'true' : 'false');
    groupToggle.addEventListener('click', function (e) {
      e.stopPropagation();
      var val = groupToggle.getAttribute('aria-checked') === 'true' ? 'none' : 'year';
      groupToggle.setAttribute('aria-checked', val === 'year' ? 'true' : 'false');
      _tdsSet('td_hist_group', val);
      if (typeof slotEl !== 'undefined' && slotEl.isConnected) {
        historyPanelMount(slotEl, {});
      }
    });
  }

  // ── View (Grid ⇄ Table) ───────────────────────────────────────────
  // NOTE: the prefix selector [id^="hist-view-"] ALSO matches the grid +
  // table CONTAINERS (#hist-view-grid-container / #hist-view-table-
  // container), which would attach the view handler to the containers and
  // hide BOTH views when a button inside them is clicked (e.g. Inspect).
  // Filter to the two exact view-button ids.
  var viewBtns = [];
  var viewCands = slotEl.querySelectorAll('[id^="hist-view-"]');
  for (var vc = 0; vc < viewCands.length; vc++) {
    var vcId = viewCands[vc].getAttribute ? (viewCands[vc].getAttribute('id') || viewCands[vc].id) : viewCands[vc].id;
    if (vcId === 'hist-view-grid' || vcId === 'hist-view-table') viewBtns.push(viewCands[vc]);
  }
  var applyView = function (view) {
    var grid = slotEl.querySelector('#hist-view-grid-container');
    var table = slotEl.querySelector('#hist-view-table-container');
    if (grid) grid.style.display = view === 'grid' ? '' : 'none';
    if (table) table.style.display = view === 'table' ? '' : 'none';
    for (var v = 0; v < viewBtns.length; v++) {
      var vbId = viewBtns[v].getAttribute ? (viewBtns[v].getAttribute('id') || viewBtns[v].id) : viewBtns[v].id;
      var isActive = vbId === 'hist-view-' + view;
      viewBtns[v].setAttribute('aria-checked', isActive ? 'true' : 'false');
      if (isActive) viewBtns[v].classList.add('active');
      else viewBtns[v].classList.remove('active');
    }
  };
  for (var vi = 0; vi < viewBtns.length; vi++) {
    (function (vb) {
      vb.addEventListener('click', function (e) {
        e.stopPropagation();
        var vbId = vb.getAttribute ? (vb.getAttribute('id') || vb.id) : vb.id;
        var view = String(vbId || '').replace('hist-view-', '');
        _tdsSet('td_hist_view', view);
        applyView(view);
        popover.setAttribute('hidden', '');
        btn.setAttribute('aria-expanded', 'false');
      });
    })(viewBtns[vi]);
  }
  applyView(viewMode);
}

function historyPanelUnmount() { /* no-op */ }
function historyPanelRefresh(slotEl, props) { historyPanelMount(slotEl, props); }

var HistoryPanel = {
  mount: historyPanelMount,
  unmount: historyPanelUnmount,
  refresh: historyPanelRefresh,
  getContent: function (props) { return _historyPanelBuildBodyHtml(props); }
};

if (typeof window !== 'undefined') {
  window.HistoryPanel = HistoryPanel;
}