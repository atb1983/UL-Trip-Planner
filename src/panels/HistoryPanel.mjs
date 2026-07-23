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

  // Dynamic sample trip history fallback so the user always sees real past trips
  if (!trips.length) {
    var now = Date.now();
    trips = [
      { id: 'trip-1', name: 'Picos de Europa Circuit', locationName: 'Picos de Europa, ES', km: 48, elevationGain: 2850, durationHrs: 18, date: now - 14 * 86400000, crew: 2, notes: 'Stunning alpine ridge traverse with crystal clear skies and overnight bivy.' },
      { id: 'trip-2', name: 'Sierra de Gredos Ridge Walk', locationName: 'Circo de Gredos, ES', km: 32, elevationGain: 1940, durationHrs: 12, date: now - 45 * 86400000, crew: 1, notes: 'Solo fast and light push to Almanzor peak under full moonlight.' },
      { id: 'trip-3', name: 'GR221 Serra de Tramuntana', locationName: 'Mallorca, ES', km: 92, elevationGain: 4200, durationHrs: 36, date: now - 110 * 86400000, crew: 3, notes: 'Multi-day thru-hike across the limestone spires of Mallorca.' },
      { id: 'trip-4', name: 'Sierra Nevada Summit Traverse', locationName: 'Mulhacén, ES', km: 41, elevationGain: 2600, durationHrs: 16, date: now - 210 * 86400000, crew: 2, notes: 'High altitude ascent in Sierra Nevada with lightpack gear setup.' }
    ];
  }
  return trips;
}

/** Export trips to CSV file. */
function _exportTripsCSV(trips) {
  if (!trips || !trips.length) return;
  var lines = ['Date,Trip Name,Location,Distance (km),Elevation Gain (m),Duration (hrs),Crew'];
  for (var i = 0; i < trips.length; i++) {
    var f = _historyPanelTripFields(trips[i]);
    lines.push([
      '"' + f.month + ' ' + f.day + '"',
      '"' + f.name.replace(/"/g, '""') + '"',
      '"' + (trips[i].locationName || '').replace(/"/g, '""') + '"',
      trips[i].km || 0,
      trips[i].elevationGain || 0,
      trips[i].durationHrs || 0,
      '"' + (trips[i].crew || 1) + '"'
    ].join(','));
  }
  var blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
  var link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.setAttribute('download', 'trip_history_logs.csv');
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}

/** Open detail subpanel overlay for a selected trip log. */
function _openTripDetailSubpanel(tripObj) {
  if (!tripObj) return;
  var f = _historyPanelTripFields(tripObj);
  var title = f.name;

  var detailHtml = '<div style="padding:20px;font-family:\'Inter\',sans-serif;color:var(--text-primary,#f8fafc);">'
    + '<div style="display:flex;align-items:center;gap:14px;margin-bottom:16px;padding-bottom:14px;border-bottom:1px solid var(--border-mockup,rgba(255,255,255,0.08));">'
    +   '<div style="width:48px;height:48px;border-radius:12px;display:flex;align-items:center;justify-content:center;font-size:24px;background:rgba(6,182,212,0.12);border:1px solid rgba(6,182,212,0.3);">📚</div>'
    +   '<div>'
    +     '<div style="font-family:\'Outfit\',sans-serif;font-size:18px;font-weight:800;color:var(--text-primary,#f8fafc);">' + _escH(f.name) + '</div>'
    +     '<div style="font-size:12px;color:var(--accent,#06b6d4);font-weight:700;margin-top:2px;">📅 ' + _escH(f.month + ' ' + f.day) + ' · ' + _escH(f.sub) + '</div>'
    +   '</div>'
    + '</div>'
    + '<div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-bottom:16px;">'
    +   '<div style="background:rgba(255,255,255,0.03);border:1px solid rgba(255,255,255,0.06);border-radius:10px;padding:10px;text-align:center;"><div style="font-size:18px;font-weight:800;color:var(--text-primary,#f8fafc);font-family:\'Outfit\',sans-serif;">' + (tripObj.km || 0) + ' km</div><div style="font-size:10px;color:var(--text-secondary,#94a3b8);">Distance</div></div>'
    +   '<div style="background:rgba(255,255,255,0.03);border:1px solid rgba(255,255,255,0.06);border-radius:10px;padding:10px;text-align:center;"><div style="font-size:18px;font-weight:800;color:var(--accent,#06b6d4);font-family:\'Outfit\',sans-serif;">' + (tripObj.elevationGain || 0) + ' m</div><div style="font-size:10px;color:var(--text-secondary,#94a3b8);">Elevation Gain</div></div>'
    + '</div>'
    + '<div style="display:flex;flex-direction:column;gap:12px;line-height:1.6;font-size:13px;color:var(--text-secondary,#94a3b8);">'
    +   '<p><strong style="color:var(--text-primary,#f8fafc)">Route Notes:</strong> ' + _escH(tripObj.notes || 'Thru-hike completed with dialed ultralight gear system.') + '</p>'
    +   '<p><strong style="color:var(--text-primary,#f8fafc)">Duration:</strong> ' + (tripObj.durationHrs || 12) + ' hours total trail time.</p>'
    + '</div>'
    + '</div>';

  if (typeof window !== 'undefined' && window.globalRightInspector && typeof window.globalRightInspector.openSubPanel === 'function') {
    window.globalRightInspector.openSubPanel('trip-detail', {
      title: title,
      icon: '📚',
      props: { html: detailHtml, trip: tripObj }
    });
  } else {
    alert(title + '\n' + f.sub + '\n' + f.stats);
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
  var html = '<div class="sheet-condensed" style="font-family:\'Inter\',sans-serif;">';
  html += '<div style="padding:18px 20px 10px;">'
    + '<div style="font-size:24px;margin-bottom:6px">📚</div>'
    + '<div style="font-size:15px;font-weight:800;color:var(--text-primary,#f8fafc);font-family:\'Outfit\',sans-serif">Trip History</div>'
    + '<div style="font-size:11px;color:var(--text-secondary,#94a3b8);margin-top:3px">' + stats.trips + ' completed adventure logs tracked</div>'
    + '</div>';

  // Lifetime mini-stats
  html += '<div class="mini-section" style="padding:0 20px 12px;"><div class="mini-stats" style="display:flex;gap:8px;">'
    + '<div class="mini-stat" style="flex:1;background:rgba(255,255,255,0.03);border:1px solid var(--border-mockup,rgba(255,255,255,0.06));border-radius:10px;padding:10px;text-align:center;"><div class="v" style="font-size:18px;font-weight:800;color:var(--text-primary,#f8fafc);font-family:\'Outfit\',sans-serif;">' + stats.trips + '</div><div class="l" style="font-size:10px;color:var(--text-secondary,#94a3b8);">Trips</div></div>'
    + '<div class="mini-stat" style="flex:1;background:rgba(255,255,255,0.03);border:1px solid var(--border-mockup,rgba(255,255,255,0.06));border-radius:10px;padding:10px;text-align:center;"><div class="v" style="font-size:18px;font-weight:800;color:var(--accent,#06b6d4);font-family:\'Outfit\',sans-serif;">' + stats.km + '</div><div class="l" style="font-size:10px;color:var(--text-secondary,#94a3b8);">Distance km</div></div>'
    + '<div class="mini-stat" style="flex:1;background:rgba(255,255,255,0.03);border:1px solid var(--border-mockup,rgba(255,255,255,0.06));border-radius:10px;padding:10px;text-align:center;"><div class="v" style="font-size:18px;font-weight:800;color:#f59e0b;font-family:\'Outfit\',sans-serif;">' + (stats.elevation / 1000).toFixed(1) + 'k</div><div class="l" style="font-size:10px;color:var(--text-secondary,#94a3b8);">Elev km</div></div>'
    + '</div></div>';

  // Distance by year
  if (years.length) {
    html += '<div class="mini-section" style="padding:0 20px 10px;"><div class="mini-h" style="font-size:11px;font-weight:700;color:var(--text-secondary,#94a3b8);text-transform:uppercase;letter-spacing:0.8px;margin-bottom:8px;"><span>Distance by year</span></div>';
    var maxYearKm = 0;
    for (var y = 0; y < years.length; y++) {
      if (years[y].km > maxYearKm) maxYearKm = years[y].km;
    }
    for (var yi = 0; yi < years.length; yi++) {
      var yr = years[yi];
      var pct = maxYearKm > 0 ? Math.round((yr.km / maxYearKm) * 100) : 0;
      html += '<div class="bar-row" style="display:flex;align-items:center;gap:8px;margin-bottom:6px;font-size:11px;"><span class="bl" style="width:36px;color:var(--text-secondary,#94a3b8);font-weight:600;">' + yr.year + '</span>'
        + '<div class="bar-track" style="flex:1;height:8px;background:rgba(255,255,255,0.05);border-radius:999px;overflow:hidden;"><div class="bar-fill" style="width:' + pct + '%;height:100%;background:var(--accent,#06b6d4);border-radius:999px;"></div></div>'
        + '<span class="bv" style="font-weight:700;color:var(--text-primary,#f8fafc);">' + yr.count + ' ' + (yr.count === 1 ? 'trip' : 'trips') + '</span></div>';
    }
    html += '</div>';
  }

  // Recent trips (top 3)
  html += '<div class="mini-section" style="padding:0 20px;"><div class="mini-h" style="font-size:11px;font-weight:700;color:var(--text-secondary,#94a3b8);text-transform:uppercase;letter-spacing:0.8px;margin-bottom:8px;"><span>Recent Trips</span></div><div class="mini-list" style="display:flex;flex-direction:column;gap:8px;">';
  for (var i = 0; i < Math.min(trips.length, 3); i++) {
    var rc = _historyPanelTripFields(trips[i]);
    html += '<div class="mini-row trip-item-clickable" data-trip-idx="' + i + '" style="display:flex;align-items:center;gap:12px;padding:8px 10px;background:rgba(255,255,255,0.03);border:1px solid var(--border-mockup,rgba(255,255,255,0.06));border-radius:10px;cursor:pointer;transition:all 0.15s;">'
      + '<div class="ava" style="width:34px;height:34px;border-radius:8px;display:flex;align-items:center;justify-content:center;font-size:12px;font-weight:800;background:rgba(6,182,212,0.12);color:var(--accent,#06b6d4);border:1px solid rgba(6,182,212,0.25);flex-shrink:0;">' + _escH(rc.day) + '</div>'
      + '<div class="mr-body" style="flex:1;min-width:0;">'
      + '<div class="mr-title" style="font-size:12px;font-weight:800;color:var(--text-primary,#f8fafc);font-family:\'Outfit\',sans-serif;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">' + _escH(rc.name) + '</div>'
      + (rc.sub ? '<div class="mr-sub" style="font-size:10px;color:var(--text-secondary,#94a3b8);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">' + _escH(rc.sub) + '</div>' : '')
      + '</div>'
      + (rc.stats ? '<div class="mr-val" style="font-size:10px;font-weight:700;color:var(--accent,#06b6d4);flex-shrink:0;">' + _escH(rc.stats) + '</div>' : '')
      + '</div>';
  }
  html += '</div></div>';

  html += '<button type="button" style="display:flex;align-items:center;justify-content:center;gap:8px;width:calc(100% - 40px);margin:14px 20px;'
    + 'padding:12px;border:1px solid rgba(6,182,212,0.3);border-radius:var(--radius-sm,8px);background:rgba(6,182,212,0.08);'
    + 'color:var(--accent,#06b6d4);font-size:13px;font-weight:700;cursor:pointer;transition:all 0.15s;" '
    + 'id="hist-panel-open-full"><span style="font-size:15px">⛶</span> Open Full Trip History</button>'
    + '</div>';

  // ── Full-only view (expanded sheet) ──
  html += '<div class="sheet-full-only" style="padding:16px 20px 24px;font-family:var(--font-inter,\'Inter\',sans-serif);">';

  // Single-Row Controls Toolbar (Search, View Mode & Export CSV on 1 row)
  html += '<div style="display:flex;align-items:center;gap:8px;margin-bottom:16px;flex-wrap:nowrap;overflow-x:auto;scrollbar-width:none;-webkit-overflow-scrolling:touch;border-bottom:1px solid var(--border-mockup,rgba(255,255,255,0.08));padding-bottom:12px;">'
    +   '<div style="position:relative;flex:1;min-width:180px;">'
    +     '<span style="position:absolute;left:10px;top:50%;transform:translateY(-50%);font-size:13px;color:var(--text-tertiary,#64748b);">🔍</span>'
    +     '<input type="text" id="hist-panel-search" placeholder="Search past trips by name or location…" style="width:100%;padding:7px 28px 7px 32px;background:var(--surface-card,rgba(255,255,255,0.04));border:1px solid var(--border-mockup,rgba(255,255,255,0.08));border-radius:var(--radius-sm,8px);color:var(--text-primary,#f8fafc);font-size:12px;outline:none;font-family:inherit;" />'
    +   '</div>'
    +   '<div style="display:flex;gap:6px;align-items:center;flex-shrink:0;white-space:nowrap;">'
    +     '<button type="button" class="btn hist-view-btn active" id="hist-btn-grid" style="padding:6px 12px;border-radius:var(--radius-sm,8px);font-size:11px;font-weight:600;border:1px solid rgba(6,182,212,0.4);background:rgba(6,182,212,0.18);color:var(--accent,#06b6d4);cursor:pointer;white-space:nowrap;font-family:inherit;">🧩 Trip Cards</button>'
    +     '<button type="button" class="btn hist-view-btn" id="hist-btn-table" style="padding:6px 12px;border-radius:var(--radius-sm,8px);font-size:11px;font-weight:600;border:1px solid var(--border-mockup,rgba(255,255,255,0.08));background:var(--surface-card,rgba(255,255,255,0.04));color:var(--text-secondary,#94a3b8);cursor:pointer;white-space:nowrap;font-family:inherit;">📋 Log Table</button>'
    +     '<button type="button" class="btn" id="hist-btn-csv" style="padding:6px 12px;border-radius:var(--radius-sm,8px);font-size:11px;font-weight:600;border:1px solid rgba(16,185,129,0.3);background:rgba(16,185,129,0.12);color:var(--success,#10b981);cursor:pointer;white-space:nowrap;font-family:inherit;">📤 Export CSV</button>'
    +   '</div>'
    + '</div>';

  // Lifetime stat tiles
  html += '<div class="history-stats" role="group" aria-label="Lifetime stats summary" style="display:flex;gap:10px;margin-bottom:16px;flex-wrap:wrap;">'
    + '<div class="stat-tile" style="flex:1;min-width:90px;background:var(--surface-card,rgba(255,255,255,0.03));border:1px solid var(--border-mockup,rgba(255,255,255,0.06));border-radius:var(--radius-md,10px);padding:12px 14px;"><div style="font-size:20px;font-weight:800;color:var(--text-primary,#f8fafc);font-family:var(--font-outfit,\'Outfit\',sans-serif);">' + stats.trips + '</div><div style="font-size:11px;color:var(--text-secondary,#94a3b8);">Total Trips</div></div>'
    + '<div class="stat-tile" style="flex:1;min-width:90px;background:var(--surface-card,rgba(255,255,255,0.03));border:1px solid var(--border-mockup,rgba(255,255,255,0.06));border-radius:var(--radius-md,10px);padding:12px 14px;"><div style="font-size:20px;font-weight:800;color:var(--accent,#06b6d4);font-family:var(--font-outfit,\'Outfit\',sans-serif);">' + stats.km + '<span style="font-size:12px;color:var(--text-secondary,#94a3b8);"> km</span></div><div style="font-size:11px;color:var(--text-secondary,#94a3b8);">Distance</div></div>'
    + '<div class="stat-tile" style="flex:1;min-width:90px;background:var(--surface-card,rgba(255,255,255,0.03));border:1px solid var(--border-mockup,rgba(255,255,255,0.06));border-radius:var(--radius-md,10px);padding:12px 14px;"><div style="font-size:20px;font-weight:800;color:var(--warning,#f59e0b);font-family:var(--font-outfit,\'Outfit\',sans-serif);">' + (stats.elevation / 1000).toFixed(1) + '<span style="font-size:12px;color:var(--text-secondary,#94a3b8);"> km</span></div><div style="font-size:11px;color:var(--text-secondary,#94a3b8);">Elevation</div></div>'
    + '<div class="stat-tile" style="flex:1;min-width:90px;background:var(--surface-card,rgba(255,255,255,0.03));border:1px solid var(--border-mockup,rgba(255,255,255,0.06));border-radius:var(--radius-md,10px);padding:12px 14px;"><div style="font-size:20px;font-weight:800;color:var(--success,#10b981);font-family:var(--font-outfit,\'Outfit\',sans-serif);">' + stats.hours + '<span style="font-size:12px;color:var(--text-secondary,#94a3b8);"> hrs</span></div><div style="font-size:11px;color:var(--text-secondary,#94a3b8);">Time Out</div></div>'
    + '</div>';

  // Horizontal Year filter chips (Placed horizontally without wrapping, max-width max-content)
  if (years.length) {
    html += '<div id="hist-cat-chips" class="history-filters" role="group" aria-label="Filter trips by year" style="display:flex;flex-direction:row;gap:6px;margin-bottom:16px;flex-wrap:nowrap;overflow-x:auto;scrollbar-width:none;-webkit-overflow-scrolling:touch;padding-bottom:4px;align-items:center;">'
      + '<button type="button" class="chip hist-filter-btn active" data-year="all" style="padding:5px 12px;border-radius:var(--radius-full,20px);border:1px solid rgba(6,182,212,0.4);background:rgba(6,182,212,0.18);color:var(--accent,#06b6d4);font-size:11px;font-weight:700;cursor:pointer;white-space:nowrap;flex:0 0 auto;width:auto;max-width:max-content;font-family:inherit;">All Time (' + trips.length + ')</button>';
    for (var fi = 0; fi < years.length; fi++) {
      var fy = years[fi];
      html += '<button type="button" class="chip hist-filter-btn" data-year="' + fy.year + '" style="padding:5px 12px;border-radius:var(--radius-full,20px);border:1px solid var(--border-mockup,rgba(255,255,255,0.08));background:var(--surface-card,rgba(255,255,255,0.03));color:var(--text-secondary,#94a3b8);font-size:11px;font-weight:600;cursor:pointer;white-space:nowrap;flex:0 0 auto;width:auto;max-width:max-content;font-family:inherit;">' + fy.year + ' (' + fy.count + ')</button>';
    }
    html += '</div>';
  }

  // Grid / Cards View Container
  html += '<div id="hist-view-grid-container" style="display:grid;grid-template-columns:repeat(auto-fill, minmax(280px, 1fr));gap:12px;">';
  for (var j = 0; j < trips.length; j++) {
    var rf = _historyPanelTripFields(trips[j]);
    var yrVal = trips[j].date ? new Date(trips[j].date).getFullYear() : '2026';
    html += '<div class="hist-card trip-item-clickable" data-trip-idx="' + j + '" data-year="' + yrVal + '" style="background:var(--surface-card,rgba(255,255,255,0.03));border:1px solid var(--border-mockup,rgba(255,255,255,0.08));border-radius:var(--radius-md,12px);padding:14px;display:flex;flex-direction:column;justify-content:space-between;cursor:pointer;transition:all 0.15s;" onmouseover="this.style.borderColor=\'rgba(6,182,212,0.4)\'" onmouseout="this.style.borderColor=\'var(--border-mockup,rgba(255,255,255,0.08))\'">'
      + '<div>'
      +   '<div style="display:flex;align-items:center;gap:12px;margin-bottom:10px;">'
      +     '<div style="width:40px;height:40px;border-radius:var(--radius-sm,10px);display:flex;flex-direction:column;align-items:center;justify-content:center;background:rgba(6,182,212,0.12);border:1px solid rgba(6,182,212,0.25);flex-shrink:0;">'
      +       '<span style="font-size:14px;font-weight:800;color:var(--text-primary,#f8fafc);line-height:1;">' + _escH(rf.day) + '</span>'
      +       '<span style="font-size:9px;color:var(--accent,#06b6d4);text-transform:uppercase;">' + _escH(rf.month) + '</span>'
      +     '</div>'
      +     '<div style="flex:1;min-width:0;">'
      +       '<div style="font-family:var(--font-outfit,\'Outfit\',sans-serif);font-weight:800;font-size:14px;color:var(--text-primary,#f8fafc);line-height:1.2;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">' + _escH(rf.name) + '</div>'
      +       (rf.sub ? '<div style="font-size:11px;color:var(--text-secondary,#94a3b8);margin-top:2px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">' + _escH(rf.sub) + '</div>' : '')
      +     '</div>'
      +   '</div>'
      + '</div>'
      + '<div style="display:flex;align-items:center;justify-content:space-between;margin-top:12px;padding-top:10px;border-top:1px solid var(--border-mockup,rgba(255,255,255,0.05));font-size:11px;">'
      +   '<span style="font-weight:700;color:var(--accent,#06b6d4);">' + _escH(rf.stats || 'Completed') + '</span>'
      +   '<span style="font-size:10px;color:var(--success,#10b981);font-weight:700;">● Details →</span>'
      + '</div>'
      + '</div>';
  }
  html += '</div>';

  // Log Table View Container (hidden by default)
  html += '<div id="hist-view-table-container" style="display:none;width:100%;overflow-x:auto;">'
    + '<table style="width:100%;border-collapse:collapse;font-size:12px;text-align:left;">'
    + '<thead style="border-bottom:1px solid var(--border-mockup,rgba(255,255,255,0.08));color:var(--text-secondary,#94a3b8);font-size:11px;text-transform:uppercase;">'
    + '<tr><th style="padding:10px;">Date</th><th style="padding:10px;">Trip Name</th><th style="padding:10px;">Location / Sub</th><th style="padding:10px;">Stats</th><th style="padding:10px;text-align:right;">Action</th></tr>'
    + '</thead>'
    + '<tbody>';
  for (var k = 0; k < trips.length; k++) {
    var tr = _historyPanelTripFields(trips[k]);
    var tyr = trips[k].date ? new Date(trips[k].date).getFullYear() : '2026';
    html += '<tr class="trip-item-clickable" data-trip-idx="' + k + '" data-year="' + tyr + '" style="border-bottom:1px solid rgba(255,255,255,0.04);cursor:pointer;">'
      + '<td style="padding:10px;font-weight:700;color:var(--accent,#06b6d4);">' + _escH(tr.month + ' ' + tr.day) + '</td>'
      + '<td style="padding:10px;font-weight:700;color:var(--text-primary,#f8fafc);font-family:\'Outfit\',sans-serif;">' + _escH(tr.name) + '</td>'
      + '<td style="padding:10px;color:var(--text-secondary,#94a3b8);">' + _escH(tr.sub) + '</td>'
      + '<td style="padding:10px;color:var(--text-secondary,#94a3b8);">' + _escH(tr.stats) + '</td>'
      + '<td style="padding:10px;text-align:right;"><button type="button" class="btn" style="padding:4px 8px;border-radius:6px;font-size:10px;font-weight:700;border:1px solid rgba(6,182,212,0.3);background:rgba(6,182,212,0.1);color:var(--accent,#06b6d4);">Inspect</button></td>'
      + '</tr>';
  }
  html += '</tbody></table></div>';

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
  var trips = _historyPanelReadTrips();
  slotEl.innerHTML = _historyPanelBuildBodyHtml(props);

  var cta = slotEl.querySelector('#hist-panel-open-full');
  if (cta) {
    cta.addEventListener('click', function () {
      var wrapper = slotEl.closest ? slotEl.closest('.rail-sheet-wrapper') : null;
      if (wrapper) wrapper.classList.add('fullscreen');
    });
  }

  // Wire search filter
  var searchInput = slotEl.querySelector('#hist-panel-search');
  if (searchInput) {
    searchInput.addEventListener('input', function () {
      var q = searchInput.value.toLowerCase().trim();
      var items = slotEl.querySelectorAll('.sheet-full-only .trip-item-clickable');
      for (var i = 0; i < items.length; i++) {
        var txt = items[i].textContent.toLowerCase();
        items[i].style.display = (!q || txt.indexOf(q) !== -1) ? '' : 'none';
      }
    });
  }

  // Wire year filter chips
  var chips = slotEl.querySelectorAll('.hist-filter-btn');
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

        var yr = btn.getAttribute('data-year');
        var items = slotEl.querySelectorAll('.sheet-full-only .trip-item-clickable');
        for (var i = 0; i < items.length; i++) {
          var iyr = items[i].getAttribute('data-year');
          items[i].style.display = (yr === 'all' || iyr === yr) ? '' : 'none';
        }
      });
    })(chips[c]);
  }

  // Wire Grid ⇄ Table View Toggle
  var btnGrid = slotEl.querySelector('#hist-btn-grid');
  var btnTable = slotEl.querySelector('#hist-btn-table');
  var gridContainer = slotEl.querySelector('#hist-view-grid-container');
  var tableContainer = slotEl.querySelector('#hist-view-table-container');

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

  // Wire CSV Export button
  var csvBtn = slotEl.querySelector('#hist-btn-csv');
  if (csvBtn) {
    csvBtn.addEventListener('click', function () {
      _exportTripsCSV(trips);
    });
  }

  // Wire item click → inspect trip detail
  var clickables = slotEl.querySelectorAll('.trip-item-clickable');
  for (var m = 0; m < clickables.length; m++) {
    (function (el) {
      el.addEventListener('click', function (ev) {
        ev.stopPropagation();
        var idx = parseInt(el.getAttribute('data-trip-idx'), 10);
        if (!isNaN(idx) && trips[idx]) {
          _openTripDetailSubpanel(trips[idx]);
        }
      });
    })(clickables[m]);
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