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

/** Open detail subpanel overlay for a selected trip log. */
function _openTripDetailSubpanel(tripObj) {
  if (!tripObj) return;
  var f = _historyPanelTripFields(tripObj);
  var title = f.name;

  var detailHtml = '<div class="hist-detail-wrap">'
    + '<div class="hist-detail-hero">'
    +   '<div class="hist-detail-ico">📚</div>'
    +   '<div class="hist-detail-info">'
    +     '<div class="hist-detail-trip-name">' + _escH(f.name) + '</div>'
    +     '<div class="hist-detail-trip-meta">📅 ' + _escH(f.month + ' ' + f.day) + ' · ' + _escH(f.sub) + '</div>'
    +   '</div>'
    + '</div>'
    + '<div class="hist-detail-stats">'
    +   '<div class="hist-detail-stat-card"><div class="hist-detail-stat-v">' + (tripObj.km || 0) + ' km</div><div class="hist-detail-stat-l">Distance</div></div>'
    +   '<div class="hist-detail-stat-card"><div class="hist-detail-stat-v hist-stat-v--accent">' + (tripObj.elevationGain || 0) + ' m</div><div class="hist-detail-stat-l">Elevation Gain</div></div>'
    + '</div>'
    + '<div class="hist-detail-body">'
    +   '<p><strong class="hist-detail-label">Route Notes:</strong> ' + _escH(tripObj.notes || 'Thru-hike completed with dialed ultralight gear system.') + '</p>'
    +   '<p><strong class="hist-detail-label">Duration:</strong> ' + (tripObj.durationHrs || 12) + ' hours total trail time.</p>'
    + '</div>'
    + '</div>';

  if (typeof window !== 'undefined' && window.globalRightInspector && typeof window.globalRightInspector.openSubPanel === 'function') {
    window.globalRightInspector.openSubPanel('trip-detail', {
      title: title,
      icon: '📚',
      props: { html: detailHtml, trip: tripObj }
    });
  } else {
    console.warn('[HistoryPanel] Inspector subpanel unavailable:', title, f.sub, f.stats);
  }
}

/**
 * Build the panel body HTML string.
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
  html += '<div class="hist-pad-18-20-10">'
    + '<div class="panel-condensed-emoji">📚</div>'
    + '<div class="panel-condensed-title">' + S.t('panel.history.title', 'Trip History') + '</div>'
    + '<div class="panel-condensed-sub">' + stats.trips + ' completed adventure logs tracked</div>'
    + '</div>';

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

  // Distance by year
  if (years.length) {
    html += '<div class="mini-section hist-pad-0-20-10"><div class="hist-mini-h"><span>Distance by year</span></div>';
    var maxYearKm = 0;
    for (var y = 0; y < years.length; y++) {
      if (years[y].km > maxYearKm) maxYearKm = years[y].km;
    }
    for (var yi = 0; yi < years.length; yi++) {
      var yr = years[yi];
      var pct = maxYearKm > 0 ? Math.round((yr.km / maxYearKm) * 100) : 0;
      html += '<div class="hist-bar-row"><span class="hist-bar-label">' + yr.year + '</span>'
        + '<div class="hist-bar-track"><div class="hist-bar-fill" style="width:' + pct + '%;"></div></div>'
        + '<span class="hist-bar-val">' + yr.count + ' ' + (yr.count === 1 ? 'trip' : 'trips') + '</span></div>';
    }
    html += '</div>';
  }

  // Recent trips (top 3)
  html += '<div class="mini-section hist-pad-0-20"><div class="hist-mini-h"><span>Recent Trips</span></div><div class="hist-mini-list">';
  for (var i = 0; i < Math.min(trips.length, 3); i++) {
    var rc = _historyPanelTripFields(trips[i]);
    html += '<div class="hist-trip-row" data-idx="' + i + '" data-trip-idx="' + i + '">'
      + '<div class="hist-trip-day">' + _escH(rc.day) + '</div>'
      + '<div class="hist-trip-body">'
      + '<div class="hist-trip-name">' + _escH(rc.name) + '</div>'
      + (rc.sub ? '<div class="hist-trip-sub">' + _escH(rc.sub) + '</div>' : '')
      + '</div>'
      + (rc.stats ? '<div class="hist-trip-stats">' + _escH(rc.stats) + '</div>' : '')
      + '</div>';
  }
  html += '</div></div>';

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
    +   (S ? S.buildViewToggle('▦ Grid', '☰ Table', 'grid') : '<div class="panel-view-toggle">'
      +     '<button class="panel-view-chip active" data-view="grid" type="button">▦ Grid</button>'
      +     '<button class="panel-view-chip" data-view="table" type="button">☰ Table</button></div>') +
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
              '<div class="panel-overflow-section"><div class="panel-overflow-section-label">Group</div>' +
                '<div class="panel-overflow-row">' +
                  '<label class="panel-overflow-toggle-label"><input type="checkbox" class="panel-overflow-toggle-cb" id="hist-group-toggle" checked><span class="panel-overflow-toggle-slider"></span> Group by year</label>' +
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

  // Grid / Cards View Container
  html += '<div class="hist-grid-cont" id="hist-view-grid-container">';
  for (var j = 0; j < trips.length; j++) {
    var rf = _historyPanelTripFields(trips[j]);
    var yrVal = trips[j].date ? new Date(trips[j].date).getFullYear() : '2026';
    html += '<div class="hist-card trip-item-clickable" data-idx="' + j + '" data-trip-idx="' + j + '" data-year="' + yrVal + '">'
      + '<div>'
      +   '<div class="hist-card-row">'
      +     '<div class="hist-card-date">'
      +       '<span class="hist-card-date-day">' + _escH(rf.day) + '</span>'
      +       '<span class="hist-card-date-mon">' + _escH(rf.month) + '</span>'
      +     '</div>'
      +     '<div class="hist-card-info">'
      +       '<div class="hist-card-title">' + _escH(rf.name) + '</div>'
      +       (rf.sub ? '<div class="hist-card-sub">' + _escH(rf.sub) + '</div>' : '')
      +     '</div>'
      +   '</div>'
      + '</div>'
      + '<div class="hist-card-footer">'
      +   '<span class="hist-card-stats">' + _escH(rf.stats || 'Completed') + '</span>'
      +   '<span class="hist-card-cta">● Details →</span>'
      + '</div>'
      + '</div>';
  }
  html += '</div>';

  // Log Table View Container (hidden by default)
  html += '<div id="hist-view-table-container" class="hist-table-wrap" style="display:none;">'
    + '<table class="hist-table">'
    + '<thead>'
    + '<tr><th>Date</th><th>Trip Name</th><th>Location / Sub</th><th>Stats</th><th class="hist-td-action">Action</th></tr>'
    + '</thead>'
    + '<tbody>';
  for (var k = 0; k < trips.length; k++) {
    var tr = _historyPanelTripFields(trips[k]);
    var tyr = trips[k].date ? new Date(trips[k].date).getFullYear() : '2026';
    html += '<tr class="trip-item-clickable" data-idx="' + k + '" data-trip-idx="' + k + '" data-year="' + tyr + '">'
      + '<td class="hist-td-date">' + _escH(tr.month + ' ' + tr.day) + '</td>'
      + '<td class="hist-td-name">' + _escH(tr.name) + '</td>'
      + '<td class="hist-td-sub">' + _escH(tr.sub) + '</td>'
      + '<td class="hist-td-stats">' + _escH(tr.stats) + '</td>'
      + '<td class="hist-td-action"><button type="button" class="btn">Inspect</button></td>'
      + '</tr>';
  }
  html += '</tbody></table></div>';

  html += '</div>';
  }
  return html;
}

/**
 * Mount the Trip History panel into the inspector slot.
 * @param {HTMLElement} slotEl
 * @param {object} [props]
 */
function historyPanelMount(slotEl, props) {
  if (!slotEl) return;
  var trips = _historyPanelReadTrips();
  slotEl.innerHTML = _historyPanelBuildBodyHtml(props);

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
  }

  // ── Wire year filter chips ─────────────────────────────────────────
  if (S && typeof S.wireCatChips === 'function') {
    S.wireCatChips(slotEl, '.hist-filter-btn', '.sheet-full-only .trip-item-clickable', 'data-year');
  }

  // ── Wire Grid ⇄ Table View Toggle ──────────────────────────────────
  if (S && typeof S.wireViewToggle === 'function') {
    S.wireViewToggle(slotEl, function (view) {
      var grid = slotEl.querySelector('#hist-view-grid-container');
      var table = slotEl.querySelector('#hist-view-table-container');
      if (grid) grid.style.display = view === 'grid' ? '' : 'none';
      if (table) table.style.display = view === 'table' ? '' : 'none';
    });
  }

  // ── Wire overflow menu (⋯) ─────────────────────────────────────────
  _wireOverflowMenu(slotEl);

  // ── Wire item click → inspect trip detail ──────────────────────────
  if (S && typeof S.wireCardClicks === 'function') {
    S.wireCardClicks(slotEl, '.trip-item-clickable', null, function (item) {
      var idx = parseInt(item.getAttribute('data-trip-idx'), 10);
      if (!isNaN(idx) && trips[idx]) {
        _openTripDetailSubpanel(trips[idx]);
      }
    });
  }

  // Apply i18n to all [data-i18n] elements in the panel
  if (S && typeof S.applyI18n === 'function') S.applyI18n(slotEl);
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
  try {
    sortOrder = _tdsGet('td_hist_sort', 'newest');
    groupBy = _tdsGet('td_hist_group', 'year');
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
  var sortBtns = popover.querySelectorAll('[id^="hist-sort-"]');
  for (var si = 0; si < sortBtns.length; si++) {
    (function (sb) {
      sb.addEventListener('click', function (e) {
        e.stopPropagation();
        // Uncheck all
        for (var j = 0; j < sortBtns.length; j++) { sortBtns[j].setAttribute('aria-checked', 'false'); }
        sb.setAttribute('aria-checked', 'true');
        var val = sb.id.replace('hist-sort-', '');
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

  // Set initial checked state
  for (var sj = 0; sj < sortBtns.length; sj++) {
    if (sortBtns[sj].id === 'hist-sort-' + sortOrder) {
      sortBtns[sj].setAttribute('aria-checked', 'true');
    }
  }

  // ── Group by year toggle ───────────────────────────────────────────
  var groupToggle = slotEl.querySelector('#hist-group-toggle');
  if (groupToggle) {
    groupToggle.checked = groupBy === 'year';
    groupToggle.addEventListener('change', function () {
      var val = groupToggle.checked ? 'year' : 'none';
      _tdsSet('td_hist_group', val);
      if (typeof slotEl !== 'undefined' && slotEl.isConnected) {
        historyPanelMount(slotEl, {});
      }
    });
  }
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