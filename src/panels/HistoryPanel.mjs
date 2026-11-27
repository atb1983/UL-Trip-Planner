/**
 * HistoryPanel — P5.4 / P.1 PR-N — inspector-slot adapter for Trip History.
 * ==========================================================================
 *
 * Renders past trips from TripLogsRepository into the inspector slot with
 * a canonical 3D card grid view, sortable table view, year filters, and search.
 *
 * NO `import` statements — GAS include-pipeline gotcha.
 * Tests: src/shell/shell.tests.js, src/panels/panel-content.tests.js
 */

var HISTORY_PANEL_ID = 'trip-history';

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
  return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;')
    .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function _histSvg(name, fallback) {
  var b = 'class="ul-ico-svg hist-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"';
  var p = {
    search: '<circle cx="11" cy="11" r="7"></circle><path d="M21 21l-4.35-4.35"></path>',
    bolt: '<path d="M13 2 4 14h6l-1 8 9-12h-6z"></path>',
    compass: '<circle cx="12" cy="12" r="9"></circle><path d="m15 9-2 6-6 2 2-6 6-2z"></path>',
    expand: '<path d="M15 3h6v6"></path><path d="M9 21H3v-6"></path><path d="M21 3l-7 7"></path><path d="M3 21l7-7"></path>',
    rocket: '<path d="M14 4c3 0 6 3 6 6l-4 4-6-6 4-4z"></path><path d="M10 8 6 12"></path><path d="M14 12 10 16"></path><path d="M7 17c-2 0-3 1-3 3 2 0 3-1 3-3z"></path><path d="M9 15l-2 2"></path>',
    calendar: '<rect x="3" y="5" width="18" height="16" rx="2"></rect><path d="M16 3v4"></path><path d="M8 3v4"></path><path d="M3 10h18"></path>',
    sortAz: '<path d="M4 7h8"></path><path d="M4 12h6"></path><path d="M4 17h4"></path><path d="M17 6v12"></path><path d="m14 15 3 3 3-3"></path>',
    distance: '<path d="M4 12h16"></path><path d="M8 8l-4 4 4 4"></path><path d="M16 8l4 4-4 4"></path>',
    clock: '<circle cx="12" cy="12" r="9"></circle><path d="M12 7v5l3 2"></path>',
    mountain: '<path d="M3 20 10 9l4 5 2-2 5 8H3z"></path>',
    pin: '<path d="M12 21s6-5.3 6-10a6 6 0 1 0-12 0c0 4.7 6 10 6 10z"></path><circle cx="12" cy="11" r="2"></circle>',
    history: '<path d="M3 12a9 9 0 1 0 3-6.7"></path><path d="M3 4v5h5"></path><path d="M12 7v5l3 2"></path>'
  };
  if (p[name]) return '<svg ' + b + '>' + p[name] + '</svg>';
  return fallback || '';
}

/** Read lifetime aggregate stats (mirrors StatsPanel data source). */
// Trip distance in km — ONE resolver for the alias family (js/trip-distance.mjs),
// reached through its frozen bridge because this file is an INLINED include and
// cannot import (PR-SEP-91). The precedence (km → distanceKm → distance →
// missionParams.distanceKm → missionParams.distance) used to be re-derived at
// three sites here, in one order, while four other files used three others — and
// two of the repository copies used `||`, so a stored `km: 0` was read as absent
// here and present there. The guard below is a LOOKUP, not a second copy of the
// rule: with no bridge it answers the caller's fallback and nothing else.
function _hpTripKm(rec, fallback) {
  // Both, because the two repositories this replaces are dual-published (they
  // attach to `globalThis` AND `window` precisely so they run under Node in tests),
  // and a window-only lookup answers "no bridge" in every Node-hosted suite — which
  // reads as "every trip is 0 km" rather than as a missing module.
  var api = (typeof window !== 'undefined' && window.TripDistance) ? window.TripDistance
    : ((typeof globalThis !== 'undefined' && globalThis.TripDistance) ? globalThis.TripDistance : null);
  if (!api || typeof api.km !== 'function') return fallback;
  return api.km(rec, { fallback: fallback });
}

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
  if (Array.isArray(trips)) {
    if (!tripsCount) tripsCount = trips.length;
    for (var i = 0; i < trips.length; i++) {
      var t = trips[i];
      var k = _hpTripKm(t, 0);
      var e = (typeof t.elevationGain === 'number') ? t.elevationGain
        : (typeof t.elevation === 'number' ? t.elevation
          : (t.missionParams && typeof t.missionParams.elevationGain === 'number' ? t.missionParams.elevationGain
            : (t.missionParams && typeof t.missionParams.elevation === 'number' ? t.missionParams.elevation : 0)));
      var h = (typeof t.durationHrs === 'number') ? t.durationHrs
        : (typeof t.hours === 'number' ? t.hours
          : (typeof t.durationDays === 'number' ? t.durationDays * 24
            : (t.missionParams && typeof t.missionParams.durationDays === 'number' ? t.missionParams.durationDays * 24 : 0)));
      if (typeof k === 'number' && !isNaN(k)) totalKm += k;
      if (typeof e === 'number' && !isNaN(e)) totalElev += e;
      if (typeof h === 'number' && !isNaN(h)) totalHrs += h;
    }
  }
  return {
    trips: tripsCount || 0,
    km: Math.round(isNaN(totalKm) ? 0 : totalKm),
    elevation: Math.round(isNaN(totalElev) ? 0 : totalElev),
    hours: Math.round(isNaN(totalHrs) ? 0 : totalHrs),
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
    var k = _hpTripKm(t, 0);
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

/** Canonical pill emoji per activity id — matches the trip designer's
 *  activity grid (walk 🚶 / hike 🏔️ / run 🏃 / cycle 🚴 / custom ✏️). */
var HIST_ACT_EMOJI = { walk: '🚶', hike: '🏔️', run: '🏃', cycle: '🚴', custom: '✏️' };
function _historyPanelActivityPillEmoji(key, idx) {
  if (HIST_ACT_EMOJI[key]) return HIST_ACT_EMOJI[key];
  return _historyPanelActivityEmoji(key, idx || 0);
}

/** Activities are a core feature (the Activities Customisation extension was
 *  retired), so the activity filter pills are always offered. Kept as one named
 *  seam so the mount cannot grow a second copy of that decision. */
function _historyPanelActivitiesOn() {
  return true;
}

/** Distinct activities present in the trips, keyed by lowercase value with
 *  a display label + count — like the year buckets. 'custom' resolves to
 *  the user's defined activity name when available. */
function _historyPanelActivityBuckets(trips) {
  var byAct = {};
  for (var i = 0; i < trips.length; i++) {
    var t = trips[i];
    var a = (t && typeof t.activity === 'string') ? t.activity.trim() : '';
    if (!a) continue;
    var key = a.toLowerCase();
    if (!byAct[key]) byAct[key] = { key: key, label: _historyPanelActivityLabel(key, a), count: 0 };
    byAct[key].count++;
  }
  var out = [];
  for (var k in byAct) {
    if (Object.prototype.hasOwnProperty.call(byAct, k)) out.push(byAct[k]);
  }
  out.sort(function (x, y) {
    if (y.count !== x.count) return y.count - x.count;
    return x.label < y.label ? -1 : (x.label > y.label ? 1 : 0);
  });
  return out;
}

/** Display label for an activity pill: canonical names for the designer's
 *  activity ids; the user's custom name for 'custom'; otherwise the stored
 *  value capitalized (legacy entries may carry free-form labels). */
function _historyPanelActivityLabel(key, raw) {
  if (key === 'custom') {
    // The ONE owner (js/custom-activity.mjs), reached through its frozen bridge —
    // this panel is an INLINED include and cannot `import` (PR-SEP-91). Read at
    // CALL TIME.
    //
    // This block consulted BOTH stores in order, which is the shape that hid D20:
    // a two-store reader is self-consistent, so the drift between the stores was
    // invisible from here while a single-store reader (the designer) saw a
    // different answer. The owner resolves the precedence, including the migration
    // off the legacy pair.
    if (typeof window !== 'undefined' && window.CustomActivity
        && typeof window.CustomActivity.read === 'function') {
      var custom = window.CustomActivity.read();
      if (custom && String(custom.name || '').trim()) return String(custom.name).trim();
    }
    return 'Custom';
  }
  if (key === 'walk') return 'Walk';
  if (key === 'hike') return 'Hike';
  if (key === 'run') return 'Run';
  if (key === 'cycle') return 'Cycle';
  var s = String(raw).trim();
  return s.charAt(0).toUpperCase() + s.slice(1);
}

// Format a raw "lat, lon" coordinate string to a 2-decimal display label
// ('' when not coordinates) — coords-only trips must never show raw
// 4-decimal coords as the trip name or an empty location line.
function _hpCoordLabel(value) {
  if (value == null || typeof value !== 'string') return '';
  var s = String(value).trim();
  var m = s.match(/^(-?\d{1,2}\.?\d*)\s*[,;]\s*(-?\d{1,3}\.?\d*)\s*$/);
  if (!m) return '';
  var lat = parseFloat(m[1]);
  var lon = parseFloat(m[2]);
  if (isNaN(lat) || isNaN(lon)) return '';
  return lat.toFixed(2) + ', ' + lon.toFixed(2);
}

/** Locale-aware short month name (mirrors the mini widget's _fmtMonthShort). */
function _historyPanelMonthShort(dateObj) {
  try {
    var locale = 'en-US';
    var stored = (typeof window !== 'undefined' && window.localStorage && window.localStorage.getItem('td_locale')) || '';
    if (stored === 'es') locale = 'es-ES';
    var s = dateObj.toLocaleDateString(locale, { month: 'short' });
    if (s) return s;
  } catch (_) {}
  var fallbackMonths = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
  return fallbackMonths[dateObj.getMonth()] || '';
}

/** Extract a single trip row's display fields. */
function _historyPanelTripFields(t, idx) {
  var name = t.name || t.title || t.locationName || (S && S.t ? S.t('widget.trip.trip', 'Trip') : 'Trip');
  var nameCoords = _hpCoordLabel(name);
  if (nameCoords) name = t.activity ? String(t.activity) + ' · ' + nameCoords : nameCoords;
  var ts = t.endTs || t.startTs || t.date || t.timestamp;
  if (typeof ts !== 'number') {
    ts = (typeof ts === 'string' || ts instanceof Date) ? new Date(ts).getTime() : 0;
  }
  var dateObj = ts ? new Date(ts * (ts > 1e11 ? 1 : 1000)) : null;
  var day = dateObj ? String(dateObj.getDate()) : '—';
  var month = dateObj ? _historyPanelMonthShort(dateObj) : '';
  var year = dateObj ? String(dateObj.getFullYear()) : '';
  var time = '';
  if (dateObj) {
    var hh = dateObj.getHours();
    var mm = dateObj.getMinutes();
    time = (hh < 10 ? '0' : '') + hh + ':' + (mm < 10 ? '0' : '') + mm;
  }
  var km = _hpTripKm(t, null);
  var elev = (typeof t.elevationGain === 'number') ? t.elevationGain
    : (typeof t.elevation === 'number' ? t.elevation
      : (t.missionParams && typeof t.missionParams.elevationGain === 'number' ? t.missionParams.elevationGain
        : (t.missionParams && typeof t.missionParams.elevation === 'number' ? t.missionParams.elevation : null)));
  var hrs = (typeof t.durationHrs === 'number') ? t.durationHrs
    : (typeof t.hours === 'number' ? t.hours
      : (typeof t.durationDays === 'number' ? t.durationDays * 24
        : (t.missionParams && typeof t.missionParams.durationDays === 'number' ? t.missionParams.durationDays * 24 : null)));
  // The sub line is the trip's PLACE, and a coordinate pair is not a place: a
  // trip archived with nothing but a position printed "📍 38.9838, -3.9307"
  // under its card (user report 2026-11-27). No name means no pin line — the
  // title still carries the (rounded, activity-prefixed) position.
  var loc = t.locationName || t.location || t.region || '';
  if (loc && _hpCoordLabel(loc)) loc = '';
  var crew = t.crew || t.companions || t.partners || '';
  if (typeof crew === 'number') {
    crew = crew === 1
      ? (S && S.t ? S.t('panel.history.crewSolo', 'solo') : 'solo')
      : ((S && S.t ? S.t('panel.history.crewPeople', '{n} people').replace('{n}', crew) : (crew + ' people')));
  } else if (Array.isArray(crew)) crew = crew.join(', ');
  var subBits = [];
  if (loc) subBits.push('<span class="hist-inline-ico" aria-hidden="true">' + _histSvg('pin','📍') + '</span> ' + _escH(loc));
  // Escaped HERE, because `sub` is markup by design (the pin/distance icons are
  // inline SVG) and its consumers render it as such — an unescaped name or crew
  // member would therefore be live HTML on the card.
  if (crew) subBits.push(_escH(S && S.t ? S.t('panel.history.crewWith', 'with {crew}').replace('{crew}', crew) : ('with ' + crew)));
  var statBits = [];
  if (km !== null) statBits.push('<span class="hist-inline-ico" aria-hidden="true">' + _histSvg('distance','📏') + '</span> ' + _historyPanelFmtNum(km) + ' ' + (S && S.t ? S.t('panel.history.unitKm', 'km') : 'km'));
  if (elev !== null) statBits.push('<span class="hist-inline-ico" aria-hidden="true">' + _histSvg('mountain','⛰️') + '</span> ' + _historyPanelFmtNum(elev) + ' ' + (S && S.t ? S.t('panel.history.unitM', 'm') : 'm'));
  if (hrs !== null) statBits.push('<span class="hist-inline-ico" aria-hidden="true">' + _histSvg('clock','⏱️') + '</span> ' + _historyPanelFmtNum(hrs) + ' ' + (S && S.t ? S.t('panel.history.unitHrs', 'hrs') : 'hrs'));
  var photo = t.photoUrl || t.coverPhoto || t.photo || t.image || t.heroPhoto || (Array.isArray(t.photos) && t.photos[0]) || '';
  return {
    name: name, day: day, month: month, year: year, time: time,
    sub: subBits.join(' · '),
    stats: statBits.join(' '),
    km: km, elev: elev, hrs: hrs,
    photo: (typeof photo === 'string') ? photo : '',
    activity: (typeof t.activity === 'string') ? t.activity : '',
    emoji: _historyPanelActivityEmoji(t.activity, idx),
  };
}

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
    return ts * (ts > 1e11 ? 1 : 1000);
  }
  idxd.sort(function (a, b) {
    var cmp = 0;
    if (col === 'date') {
      cmp = (tsVal(a.trip) - tsVal(b.trip)) * dirMul;
    } else if (col === 'name') {
      var aName = a.trip.name || a.trip.title || a.trip.locationName || (S && S.t ? S.t('widget.trip.trip', 'Trip') : 'Trip');
      var bName = b.trip.name || b.trip.title || b.trip.locationName || (S && S.t ? S.t('widget.trip.trip', 'Trip') : 'Trip');
      cmp = String(aName).toLowerCase()
        .localeCompare(String(bName).toLowerCase()) * dirMul;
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
    if (cmp === 0) cmp = a.idx - b.idx;
    return cmp;
  });
  return idxd;
}

var OVERFLOW_SORT_COLS = {
  'newest': ['date', 'desc'],
  'oldest': ['date', 'asc'],
  'az': ['name', 'asc'],
  'dist': ['stats', 'desc'],
};

function _historyPanelApplyOverflowSort(trips) {
  if (!Array.isArray(trips) || !trips.length) return trips;
  var sortOrder = 'newest';
  try { sortOrder = _tdsGet('td_hist_sort', 'newest'); } catch (_) {}
  var os = OVERFLOW_SORT_COLS[sortOrder] || OVERFLOW_SORT_COLS.newest;
  return _historyPanelSortTrips(trips, os[0], os[1]).map(function (r) { return r.trip; });
}

function _historyPanelSortIndicator(col, activeCol, activeDir) {
  if (col !== activeCol) return '<span class="hist-th-ind" aria-hidden="true">↕</span>';
  return '<span class="hist-th-ind" aria-hidden="true">' + (activeDir === 'asc' ? '▲' : '▼') + '</span>';
}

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
  } catch (_) {}

  if (!trips.length) {
    try {
      var raw = window.localStorage && window.localStorage.getItem('trip_dialed_pastLogs_cache');
      if (raw) {
        var parsed = JSON.parse(raw);
        if (Array.isArray(parsed) && parsed.length > 0) trips = parsed;
      }
    } catch (_) {}
  }

  // Feed the app's own 14-day climate memory: each archived trip's weather
  // snapshot is real, dated exposure, which is what the effective-temperature
  // acclimatization term needs. Bridge-guarded and best-effort — a missing
  // module or a malformed entry never affects the history list itself.
  try {
    if (typeof window !== 'undefined' && window.ClimateHistory &&
        typeof window.ClimateHistory.ingestTripLogs === 'function' && trips.length) {
      window.ClimateHistory.ingestTripLogs(trips);
    }
  } catch (_) { /* climate history is best-effort */ }

  return trips;
}

/**
 * Open ONE archived trip's details.
 *
 * `tab` is how a per-trip door lands on the record it names: Trip Details is
 * one surface with four tabs, and its `gear` / `hnp` tabs read the entry's own
 * finish record (`trip.review`). Passing the tab means the Pack button opens
 * THIS trip's pack rather than the Briefing tab the user would then have to
 * find. No tab = the surface's default, i.e. every existing caller unchanged.
 */
function _openTripDetailSubpanel(tripObj, tab) {
  if (!tripObj || typeof window === 'undefined') return;
  var props = { mode: 'summary', readOnly: true, trip: tripObj };
  if (tab === 'gear' || tab === 'hnp') props.tab = tab;
  var insp = window.globalRightInspector;
  if (insp && typeof insp.openSubPanel === 'function') {
    try {
      var opened = insp.openSubPanel('journal', {
        title: S && S.t ? S.t('widget.trip.detailsTitle', 'Trip Details') : 'Trip Details',
        icon: '📓',
        props: props
      });
      if (opened) return;
    } catch (_) {}
  }
  if (insp && typeof insp.mountPanel === 'function') {
    try {
      insp.mountPanel('journal', props);
      return;
    } catch (_) {}
  }
  if (S && typeof S.openTripDetail === 'function') {
    S.openTripDetail(tripObj);
    return;
  }
  console.warn('[HistoryPanel] Shared trip-detail view unavailable');
}

/* THE PER-TRIP REVIEW DOORS WERE REMOVED (user request 2026-11: "remove the
   pack and hydratation buttons, those aren't needed"). A history row now has
   ONE door — View details / Inspect — and Trip Details owns its own tab
   switching, so the row no longer repeats two of its tabs as buttons. The
   review records themselves are untouched: the drawer's Pack and
   Hydration & Nutrition tabs still read them. */
/** Build the panel body HTML string. */
function _historyPanelBuildBodyHtml(props, trips) {
  var allTrips = trips;
  if (!Array.isArray(trips)) {
    allTrips = _historyPanelReadTrips();
    trips = _historyPanelApplyOverflowSort(allTrips);
  }
  var stats = _historyPanelReadStats(trips);
  var years = _historyPanelReadYearBuckets(trips);
  // Activity filter pills only make sense with the activities-customization
  // plugin enabled (user request) — otherwise the row (and the data-activity
  // attributes it filters on) is omitted entirely, keeping the plugin-off
  // output identical to before this feature.
  var actsEnabled = _historyPanelActivitiesOn();
  var actBuckets = actsEnabled ? _historyPanelActivityBuckets(trips) : [];
  var hasTrips = trips.length > 0;
  // Defense-in-depth NaN guards: ensure every rendered stat is a valid
  // number so the HTML never leaks "NaN" text into the panel.
  var _sTrips = (typeof stats.trips === 'number' && !isNaN(stats.trips)) ? stats.trips : 0;
  var _sKm = (typeof stats.km === 'number' && !isNaN(stats.km)) ? stats.km : 0;
  var _sElev = (typeof stats.elevation === 'number' && !isNaN(stats.elevation)) ? stats.elevation : 0;
  var _sHrs = (typeof stats.hours === 'number' && !isNaN(stats.hours)) ? stats.hours : 0;

  var html = '<div class="sheet-condensed"><div class="panel-condensed panel-hero-tint--slate">'
    // `_escH` is this panel's escaper; `_esc` only exists as a legacy global
    // in the full bundle, so a sandboxed/partial mount threw ReferenceError
    // before it could paint the digest.
    + '<div class="panel-data-status hist-data-status" role="status" aria-live="polite">' + _escH(S && S.t ? S.t('panel.history.offlineReady', 'Trip history available offline from this device') : 'Trip history available offline from this device') + '</div>';

  // Hero header — mirrors the full hero's slate tint + title (same
  // panel-condensed-header pattern as Favourites/Celestial).
  html += '<div class="panel-condensed-header">'
    + '<div class="panel-condensed-emoji">' + (typeof window !== 'undefined' && window.__renderPanelIcon ? window.__renderPanelIcon('trip-history', '📜') : '📜') + '</div>'
    + '<div class="panel-condensed-header-body">'
      + '<div class="panel-condensed-title">' + (S && S.t ? S.t('panel.history.title', 'Trip History') : 'Trip History') + '</div>'
      + '<div class="panel-condensed-sub">' + S.t('panel.history.heroSub', 'Your complete adventure log — every trail, peak & journey') + '</div>'
    + '</div>'
  + '</div>';

  // Lifetime mini-stats grid
  html += '<div class="mini-section hist-pad-16-20-12">'
    + '<div class="hist-mini-h"><span class="hist-mini-h-ico" aria-hidden="true">' + _histSvg('bolt','⚡') + '</span> ' + S.t('panel.history.lifetimePerformance', 'Lifetime Performance') + '</div>'
    // Shared 3-up metric row (.panel-mini-stats) — one primitive for the
    // drawer digest, instead of a history-private copy of the same tile.
    + '<div class="panel-mini-stats">'
    +   '<div class="panel-mini-stat"><div class="v">' + _sTrips + '</div><div class="l">' + S.t('panel.history.statTrips', 'Trips') + '</div></div>'
    +   '<div class="panel-mini-stat"><div class="v v--accent">' + _sKm + '</div><div class="l">' + S.t('panel.history.statDistKm', 'Dist km') + '</div></div>'
    +   '<div class="panel-mini-stat"><div class="v v--warning">' + (_sElev / 1000).toFixed(1) + 'k</div><div class="l">' + S.t('panel.history.statElevKm', 'Elev km') + '</div></div>'
    + '</div>'
    + '</div>';

  // Empty state — no trips logged yet
  if (!hasTrips) {
    html += '<div class="hist-empty">'
      + '<div class="hist-empty-icon" aria-hidden="true">' + _histSvg('compass','🧭') + '</div>'
      + '<div class="hist-empty-title">' + (S && S.t ? S.t('panel.history.empty', 'No trips yet') : 'No trips yet') + '</div>'
      + '<div class="hist-empty-desc">' + S.t('panel.history.emptyDesc', 'Your completed adventures will appear here. Plan and finish a trip to start building your history.') + '</div>'
      + '</div>';
  } else {
    // Compact count hint + Mini recent trips preview
    html += '<div class="mini-section hist-pad-0-20-12">'
      + '<div class="hist-drawer-hint">'
      +   '<span class="hist-drawer-hint-ico" aria-hidden="true">📜</span>'
      // User request: no "3D adventure cards" mention — the full pane
      // opens the trip list with its filters.
       +   '<span class="hist-drawer-hint-txt">' + trips.length + ' ' + (trips.length === 1 ? S.t('panel.history.tripSingular', 'trip') : S.t('panel.history.tripPlural', 'trips')) + S.t('panel.history.previewHint', '— open the full pane for the complete list & filters.') + '</span>'
      + '</div>'
      + '<div class="hist-mini-timeline">';

    var previewLimit = Math.min(trips.length, 3);
    for (var mi = 0; mi < previewLimit; mi++) {
      var mt = trips[mi];
      var mrf = _historyPanelTripFields(mt, mi);
      var mStat = mrf.km !== null ? (_historyPanelFmtNum(mrf.km) + ' ' + S.t('panel.history.unitKm', 'km')) : (mrf.elev !== null ? (_historyPanelFmtNum(mrf.elev) + ' ' + S.t('panel.history.unitM', 'm')) : '');
      var badgeContent = mrf.photo
        ? '<div class="hist-mini-thumb" style="background-image:url(&quot;' + _escH(mrf.photo) + '&quot;);"></div>'
        : mrf.emoji;
      html += '<div class="hist-mini-card trip-item-clickable" data-idx="' + mi + '" data-trip-idx="' + mi + '" role="button" tabindex="0" aria-label="' + _escH(S.t('widget.trip.viewDetails', 'View details for {name}').replace('{name}', mrf.name)) + '">'
        + '<div class="hist-mini-badge" aria-hidden="true">' + badgeContent + '</div>'
        + '<div class="hist-mini-info">'
        +   '<div class="hist-mini-title">' + _escH(mrf.name) + '</div>'
        +   '<div class="hist-mini-meta"><span>' + _escH(mrf.month + ' ' + mrf.day) + '</span>' + (mrf.sub ? ' · <span>' + mrf.sub + '</span>' : '') + '</div>'
        + '</div>'
        + (mStat ? '<span class="hist-mini-stats-pill">' + _escH(mStat) + '</span>' : '')
        + '</div>';
    }

    html += '</div></div>';
  }

  html += '<div class="hist-pad-0-20-12">'
    + '<button type="button" class="panel-open-full-btn" id="hist-panel-open-full"><span class="panel-ico" aria-hidden="true">' + _histSvg('expand','⛶') + '</span> ' + S.t('panel.history.openFull', 'Open Full Trip History') + '</button>'
    + '</div>'
    + '</div>' // close .panel-condensed
    + '</div>'; // close .sheet-condensed

  // ── Full-only view (expanded sheet) ──
  if (!hasTrips) {
    html += '<div class="sheet-full-only hist-pad-16-20-24">'
      + '<div class="hist-full-empty">'
      + '<div class="hist-full-empty-icon" aria-hidden="true">' + _histSvg('compass','🧭') + '</div>'
      + '<div class="hist-full-empty-title">' + S.t('panel.history.noAdventures', 'No adventures logged yet') + '</div>'
      + '<div class="hist-full-empty-desc">' + S.t('panel.history.fullEmptyDesc', 'Complete a trip and it will appear here. Your adventure history builds automatically as you plan and finish outings.') + '</div>'
      + '<button type="button" class="hist-full-empty-cta" id="hist-plan-first"><span aria-hidden="true">' + _histSvg('rocket','🚀') + '</span> <span data-i18n="panel.history.planFirst">Plan your first trip</span></button>'
      + '</div>'
      + '</div>';
  } else {
    html += '<div class="sheet-full-only hist-pad-16-20-24">'
    // Grid/Table view mode (persisted) — read before the hero so the ⋯
    // popover's View section can mark the active option.
    var viewMode = 'grid';
    try { viewMode = _tdsGet('td_hist_view', 'grid'); } catch (_) {}
    // The grid renders grouped SECTIONS, so the section order is part of the
    // sort. It used to be hardcoded newest-month-first, which made "Oldest"
    // look broken in the grid view: the cards inside each month were correct
    // but the months still ran newest → oldest (user report 2026-11).
    var histSortOrder = 'newest';
    try { histSortOrder = _tdsGet('td_hist_sort', 'newest'); } catch (_) {}
    // ── Hero banner ──────────────────────────────────────────────
    html += '<div class="hist-hero panel-hero-tinted panel-hero-tint--slate">'
    + '<div class="hist-hero-row">'
    +   '<div class="hist-hero-left">'
    +     '<img class="sheet-title-icon-img" src="assets/svg/plugins/history.svg" alt="" aria-hidden="true" draggable="false">'
    +     '<div class="hist-hero-text">'
    +       '<div class="hist-hero-title">' + (S && S.t ? S.t('panel.history.title', 'Trip History') : 'Trip History') + '</div>'
      +       '<div class="hist-hero-sub">' + S.t('panel.history.heroSub', 'Your complete adventure log — every trail, peak & journey') + '</div>'
    +     '</div>'
    +   '</div>'
    +   '<div class="hist-hero-right">'    +   '<div class="panel-overflow-wrap" id="hist-overflow-wrap"><button class="panel-btn panel-btn-ghost panel-btn-sm panel-overflow-btn" id="hist-overflow-btn" type="button" title="' + _escH(S.t('panel.history.sortFilter', 'Sort & filter options')) + '" aria-haspopup="true" aria-expanded="false"><span aria-hidden="true">⋯</span></button>'
    +     '<div class="panel-overflow-popover" id="hist-overflow-popover" role="menu" hidden>'
    +     '<div class="panel-overflow-section"><div class="panel-overflow-section-label">' + _escH(S.t('panel.history.view', 'View')) + '</div>'
    +         '<div class="panel-overflow-row">'
    +           '<button class="panel-overflow-chk" id="hist-ov-grid" role="menuitemradio" aria-checked="' + (viewMode === 'grid' ? 'true' : 'false') + '">▦ ' + S.t('panel.history.grid', 'Grid') + '</button>'
    +           '<button class="panel-overflow-chk" id="hist-ov-table" role="menuitemradio" aria-checked="' + (viewMode === 'table' ? 'true' : 'false') + '">☰ ' + S.t('panel.history.table', 'Table') + '</button>'
    +         '</div>'
    +       '</div>'
    +     '<div class="panel-overflow-section"><div class="panel-overflow-section-label">' + _escH(S.t('panel.history.sort', 'Sort')) + '</div>'
    +         '<div class="panel-overflow-row">'
    +           '<button class="panel-overflow-chk" id="hist-sort-newest" role="menuitemradio" aria-checked="true"><span class="hist-ov-ico" aria-hidden="true">' + _histSvg('calendar','📅') + '</span> ' + S.t('panel.history.sortNewest', 'Newest') + '</button>'
    +           '<button class="panel-overflow-chk" id="hist-sort-oldest" role="menuitemradio" aria-checked="false"><span class="hist-ov-ico" aria-hidden="true">' + _histSvg('calendar','📅') + '</span> ' + S.t('panel.history.sortOldest', 'Oldest') + '</button>'
    +         '</div>'
    +         '<div class="panel-overflow-row">'
    +           '<button class="panel-overflow-chk" id="hist-sort-az" role="menuitemradio" aria-checked="false"><span class="hist-ov-ico" aria-hidden="true">' + _histSvg('sortAz','🔤') + '</span> ' + S.t('panel.history.sortAz', 'A–Z') + '</button>'
    +           '<button class="panel-overflow-chk" id="hist-sort-dist" role="menuitemradio" aria-checked="false"><span class="hist-ov-ico" aria-hidden="true">' + _histSvg('distance','📏') + '</span> ' + S.t('panel.history.sortDistance', 'Distance') + '</button>'
    +         '</div>'
    +       '</div>'
    +       '<div class="panel-overflow-section"><div class="panel-overflow-section-label">' + S.t('panel.history.group', 'Group') + '</div>'
    +         '<div class="panel-overflow-row">'
    +           '<button class="panel-overflow-row panel-overflow-toggle" id="hist-group-toggle" role="menuitemcheckbox" aria-checked="true"><span class="panel-overflow-toggle-track"><span class="panel-overflow-toggle-knob"></span></span> ' + S.t('panel.history.groupByMonth', 'Group by year & month') + '</button>'
    +         '</div>'
    +       '</div>'
    +     '</div>'
    +   '</div>'
    + '</div>'
    + '</div>'
    + '<div class="hist-hero-chips">'
      +   '<span class="hist-chips-sep"><span class="hist-chips-val hist-chips-val--accent">' + _sTrips + '</span> ' + S.t('panel.history.tripPlural', 'trips') + '</span>'
     +   '<span class="hist-chips-sep"><span class="hist-chips-val hist-chips-val--accent">' + _sKm + '</span> ' + S.t('panel.history.unitKm', 'km') + '</span>'
     +   '<span class="hist-chips-sep"><span class="hist-chips-val hist-chips-val--warn">' + (_sElev / 1000).toFixed(1) + 'k</span> ' + S.t('panel.history.unitElev', 'elev') + '</span>'
     +   '<span class="hist-chips-sep"><span class="hist-chips-val hist-chips-val--success">' + _sHrs + '</span> ' + S.t('panel.history.unitHrs', 'hrs') + '</span>'
    + '</div>'
    + '</div>'
    + '\n';
    // Toolbar: search only — the Grid/Table view toggle lives in the ⋯
    // overflow menu alongside Sort/Group (same pattern as other panels).
    html += '<div class="hist-toolbar">'
    +   '<div class="hist-search-wrap">'
    +     '<span class="hist-search-icon" aria-hidden="true">' + _histSvg('search','🔍') + '</span>'
    +     '<input type="text" id="hist-panel-search" placeholder="' + S.t('panel.history.searchPlaceholder', 'Search past trips by name or location…') + '" class="search-input-canonical" />'
    +   '</div>'
    + '</div>';

  // Horizontal Year filter chips
  if (years.length) {
    html += '<div id="hist-cat-chips" class="hist-filters" role="group" aria-label="' + _escH(S.t('panel.history.filter', 'Filter by year')) + '">'
       + '<button type="button" class="chip hist-filter-btn hist-chip-active" data-cat="all">' + S.t('panel.history.allTime', 'All Time') + ' (' + trips.length + ')</button>';
    for (var fi = 0; fi < years.length; fi++) {
      var fy = years[fi];
      html += '<button type="button" class="chip hist-filter-btn" data-cat="' + fy.year + '">' + fy.year + ' (' + fy.count + ')</button>';
    }
    html += '</div>';
  }

  // Activity filter pills — one pill per distinct activity in the trips,
  // same chip styling + fullscreen gating as the year chips (the row only
  // exists when the activities-customization plugin is enabled).
  if (actBuckets.length) {
    html += '<div id="hist-act-chips" class="hist-filters" role="group" aria-label="' + _escH(S.t('panel.history.activityFilter', 'Filter by activity')) + '">'
       + '<button type="button" class="chip hist-filter-btn hist-chip-active" data-cat="all">' + S.t('panel.history.allActivities', 'All') + '</button>';
    for (var ai = 0; ai < actBuckets.length; ai++) {
      html += '<button type="button" class="chip hist-filter-btn" data-cat="' + _escH(actBuckets[ai].key) + '">'
        + _historyPanelActivityPillEmoji(actBuckets[ai].key, ai) + ' ' + _escH(actBuckets[ai].label) + ' (' + actBuckets[ai].count + ')</button>';
    }
    html += '</div>';
  }

   // 3D Grid View Container
   var groupByOn = false;
   try { groupByOn = _tdsGet('td_hist_group', 'month') === 'month'; } catch (_) {}
    html += '<div class="hist-grid-cont' + (groupByOn ? ' hist-grouping-on' : '') + '" id="hist-view-grid-container" style="display:' + (viewMode === 'grid' ? '' : 'none') + ';">';
   var byYearMonth = {};
   for (var j = 0; j < trips.length; j++) {
     var rf = _historyPanelTripFields(trips[j], j);
     var yrVal = rf.year || (trips[j].date ? new Date(trips[j].date).getFullYear() : '2026');
     var ymKey = yrVal + '-' + (rf.month || 'Jan');
     var hasPhoto = !!rf.photo;
     var coverStyle = hasPhoto
       ? ' style="background-image:url(&quot;' + _escH(rf.photo) + '&quot;);"'
       : '';
     var tiles = '';
      if (rf.km !== null) tiles += '<div class="hist-card-tile"><span class="hct-ico" aria-hidden="true">' + _histSvg('distance','📏') + '</span><span class="hct-val">' + _escH(_historyPanelFmtNum(rf.km)) + ' ' + S.t('panel.history.unitKm', 'km') + '</span></div>';
      if (rf.elev !== null) tiles += '<div class="hist-card-tile"><span class="hct-ico" aria-hidden="true">' + (((window.UL_ICONS || {}).svgMountain) || _histSvg('mountain','⛰️')) + '</span><span class="hct-val">' + _escH(_historyPanelFmtNum(rf.elev)) + ' ' + S.t('panel.history.unitM', 'm') + '</span></div>';
      if (rf.hrs !== null) tiles += '<div class="hist-card-tile"><span class="hct-ico" aria-hidden="true">' + _histSvg('clock','⏱️') + '</span><span class="hct-val">' + _escH(_historyPanelFmtNum(rf.hrs)) + ' ' + S.t('panel.history.unitHrs', 'hrs') + '</span></div>';
     if (!tiles) tiles = '<div class="hist-card-tile hist-card-tile--full"><span class="hct-ico">' + ((window.UL_ICONS || {}).svgMountain || '') + '</span><span class="hct-val">' + _escH(rf.name) + '</span></div>';
     
     var stageContent = '';
     if (hasPhoto) {
       stageContent = '<div class="hist-card-photo-badge" aria-hidden="true">' + rf.emoji + '</div>';
     } else {
       stageContent = '<div class="hist-card-glow" aria-hidden="true"></div>'
         + '<div class="hist-card-pedestal" aria-hidden="true"></div>'
         + '<span class="hist-card-cover-emoji" aria-hidden="true">' + rf.emoji + '</span>';
     }

     /* THE CARD IS NOT A BUTTON ANY MORE (a11y). It carried `role="button"`,
        `tabindex` and its accessible name while also holding the review doors —
        and interactive content nested inside a button role is invalid: screen
        readers announce the card and swallow the doors inside it. The CARD stays
        the mouse target (`.trip-item-clickable` is what wireCardClicks binds), and
        the keyboard/AT path is the real "View details" button in the footer,
        which is where a control that opens the trip belongs. The compact preview
        cards keep their role: they contain no nested control. */
     var cardHtml = '<div class="hist-card trip-item-clickable' + (hasPhoto ? ' hist-card--has-photo' : '') + '" data-idx="' + j + '" data-trip-idx="' + j + '" data-year="' + _escH(String(yrVal)) + '" data-year-month="' + _escH(ymKey) + '"' + (actsEnabled ? ' data-activity="' + _escH(String(rf.activity || '').trim().toLowerCase()) + '"' : '') + '>'
       +   '<div class="hist-card-cover' + (hasPhoto ? ' has-photo' : '') + '"' + coverStyle + '>'
       +     '<div class="hist-card-cover-shade"></div>'
       +     stageContent
       +     (yrVal ? '<span class="hist-card-cover-year">' + _escH(String(yrVal)) + '</span>' : '')
       +     '<div class="hist-card-date">'
       +       '<span class="hist-card-date-day">' + _escH(rf.day) + '</span>'
       +       '<span class="hist-card-date-mon">' + _escH(rf.month) + '</span>'
       +       (rf.time ? '<span class="hist-card-date-time">' + _escH(rf.time) + '</span>' : '')
       +     '</div>'
       +   '</div>'
       +   '<div class="hist-card-activity-badge" aria-hidden="true">' + _escH(rf.emoji) + '</div>'
       +   '<div class="hist-card-body">'
       +     '<h4 class="hist-card-title">' + _escH(rf.name) + '</h4>'
       // `sub` already carries its icons as markup (and escapes every value it
       // interpolates), so escaping it here printed the tags as text:
       // "<span class=\"hist-inline-ico\" aria-hidden=\"true\">…".
       +     (rf.sub ? '<div class="hist-card-sub">' + rf.sub + '</div>' : '')
       +   '</div>'
       +   '<div class="hist-card-tiles">' + tiles + '</div>'
       +   '<div class="hist-card-footer">'
        +     '<button type="button" class="hist-card-cta" data-trip-open="1" data-trip-idx="' + j + '" aria-label="' + _escH(S.t('widget.trip.viewDetails', 'View details for {name}').replace('{name}', rf.name)) + '">' + S.t('panel.history.viewDetails', 'View details →') + '</button>'
       +   '</div>'
       + '</div>';
     if (!byYearMonth[ymKey]) byYearMonth[ymKey] = [];
     byYearMonth[ymKey].push(cardHtml);
   }
   var groupKeys = Object.keys(byYearMonth).sort(function (a, b) {
     var c = a.localeCompare(b);
     return histSortOrder === 'oldest' ? c : -c;
   });
   for (var gy = 0; gy < groupKeys.length; gy++) {
     var gKey = groupKeys[gy];
     var gCount = byYearMonth[gKey].length;
     // "2026-Aug" → "Aug 2026". (The old single-group regex passed the match
     // OFFSET as the "month", rendering "0 2026Aug".) split('-') is
     // locale-safe: short month names can carry periods/accents (es "ago.").
     var gParts = gKey.split('-');
     var gLabel = gParts.length >= 2 ? gParts.slice(1).join('-') + ' ' + gParts[0] : gKey;
     html += '<div class="hist-group-head" data-group-year-month="' + _escH(gKey) + '">'
       + '<span class="hgh-year">' + _escH(gLabel) + '</span>'
        + '<span class="hgh-count">' + gCount + ' ' + (gCount === 1 ? S.t('panel.history.tripSingular', 'trip') : S.t('panel.history.tripPlural', 'trips')) + '</span>'
       + '</div>';
     html += byYearMonth[gKey].join('');
   }
  html += '</div>';

  // Table View Container
  var tSort = _historyPanelTableSortKey();
  var tRows = _historyPanelSortTrips(trips, tSort.col, tSort.dir);
  function thSortCell(col, label) {
    var ariaSort = tSort.col === col ? (tSort.dir === 'asc' ? 'ascending' : 'descending') : 'none';
    return '<th class="hist-th-sort" data-hist-sort="' + col + '" aria-sort="' + ariaSort + '">'
      + '<button type="button" class="hist-th-btn" data-hist-sort="' + col + '">'
      + label + ' ' + _historyPanelSortIndicator(col, tSort.col, tSort.dir)
      + '</button></th>';
  }
   html += '<div id="hist-view-table-container" style="display:' + (viewMode === 'table' ? '' : 'none') + ';" class="hist-table-wrap">'
    + '<table class="hist-table">'
    + '<thead>'
    + '<tr>'
     + thSortCell('date', S.t('panel.history.tableDate', 'Date'))
     + thSortCell('name', S.t('panel.history.tableTripName', 'Trip Name'))
     + thSortCell('sub', S.t('panel.history.tableLocationSub', 'Location / Sub'))
     + thSortCell('stats', S.t('panel.history.tableStats', 'Stats'))
     + '<th class="hist-td-action">' + S.t('panel.history.action', 'Action') + '</th>'
    + '</tr>'
    + '</thead>'
    + '<tbody>';
  for (var k = 0; k < tRows.length; k++) {
    var tr = _historyPanelTripFields(tRows[k].trip);
    var yrVal = _historyPanelTripFields(tRows[k].trip).year || '2026';
    html += '<tr class="trip-item-clickable" data-idx="' + tRows[k].idx + '" data-trip-idx="' + tRows[k].idx + '" data-year="' + yrVal + '"' + (actsEnabled ? ' data-activity="' + _escH(String((tRows[k].trip && tRows[k].trip.activity) || '').trim().toLowerCase()) + '"' : '') + '>'
      + '<td class="hist-td-date">' + _escH(tr.month + ' ' + tr.day + (tr.time ? ' · ' + tr.time : '')) + '</td>'
      + '<td class="hist-td-name">' + _escH(tr.name) + '</td>'
      + '<td class="hist-td-sub">' + tr.sub + '</td>'
      + '<td class="hist-td-stats">' + tr.stats + '</td>'
        + '<td class="hist-td-action"><button type="button" class="btn" data-trip-idx="' + tRows[k].idx + '">' + S.t('panel.history.inspect', 'Inspect') + '</button></td>'
      + '</tr>';
  }
  html += '</tbody></table></div>';

  html += '</div>';
  }
  return '<div class="hist-root">' + html + '</div>';
}

/** Mount the Trip History panel into the inspector slot. */
function historyPanelMount(slotEl, props) {
  if (!slotEl) return;
  var allTrips = _historyPanelReadTrips();
  var trips = _historyPanelApplyOverflowSort(allTrips);
  slotEl.innerHTML = _historyPanelBuildBodyHtml(props, trips);

  // Update sidebar badge
  if (typeof window !== 'undefined' && window.globalAppEventBus &&
      typeof window.globalAppEventBus.emit === 'function') {
    try {
      window.globalAppEventBus.emit('trips:changed', { tabId: 'trip-history', count: trips.length });
    } catch (_) {}
  }

  // Wire "Plan your first trip" CTA
  var planFirstBtn = slotEl.querySelector('#hist-plan-first');
  if (planFirstBtn) {
    planFirstBtn.addEventListener('click', function () {
      var doPlan = function () {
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
      };
      // Shared create-trip gate: confirm discard of an active trip first.
      if (typeof window !== 'undefined' && typeof window.globalConfirmTripCreation === 'function') {
        window.globalConfirmTripCreation(doPlan);
      } else {
        doPlan();
      }
    });
  }

  // Wire open full button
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

  // Wire search filter
  if (S && typeof S.wireSearch === 'function') {
    S.wireSearch(slotEl, 'hist-panel-search', '.sheet-full-only .trip-item-clickable');
    var searchInput = slotEl.querySelector('#hist-panel-search');
    if (searchInput && typeof searchInput.addEventListener === 'function') {
      searchInput.addEventListener('input', function () { _histSyncGroupHeaders(slotEl); });
    }
  }

  // Wire year + activity filter chips. Each row toggles its OWN active
  // state and the combined filter intersects both rows (selecting a year
  // AND an activity narrows, instead of one clobbering the other).
  _histWireChipFilters(slotEl);

  // Wire overflow menu (⋯) — includes the Grid/Table view toggle (moved
  // into the ⋯ menu, same pattern as other panels)
  _wireOverflowMenu(slotEl);

  // Wire sortable table headers
  _wireTableSort(slotEl);

  // Wire item click → inspect trip detail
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

  // Table Inspect buttons
  var histTableWrap = slotEl.querySelector('#hist-view-table-container');
  if (histTableWrap && typeof histTableWrap.addEventListener === 'function') {
    histTableWrap.addEventListener('click', function (e) {
      var t = e && e.target;      var b = t && t.tagName === 'BUTTON' ? t : (t && t.closest ? t.closest('button') : null);

      if (!b) return;
      /* The review doors are buttons in this cell too, and each names a TAB. Left
         to this handler they would open the same trip on the default tab, so the
         user would tap "Pack" and land on the briefing. They are the delegated
         handler's below. */
      if (b.hasAttribute && b.hasAttribute('data-trip-detail-tab')) return;
      var bidx = parseInt(b.getAttribute && b.getAttribute('data-trip-idx'), 10);
      if (!isNaN(bidx) && allTrips[bidx]) {
        _openTripDetailSubpanel(allTrips[bidx]);
      }
    });
  }

  /* Per-trip review doors: one delegated listener on the panel, because the
     list is rebuilt on every sort/filter/view change and a per-button listener
     would die with the nodes it was bound to. */
  if (typeof slotEl.addEventListener === 'function') {
    slotEl.addEventListener('click', function (e) {
      // Two controls, one handler: the review DOORS (which name a tab) and the
      // card's own "View details" button (which opens the default tab). Both are
      // real buttons in this panel, both carry the trip's index.
      var door = e.target && e.target.closest
        ? e.target.closest('[data-trip-detail-tab], [data-trip-open]') : null;
      if (!door) return;
      if (typeof e.preventDefault === 'function') e.preventDefault();
      if (typeof e.stopPropagation === 'function') e.stopPropagation();
      var di = parseInt(door.getAttribute('data-trip-idx'), 10);
      if (isNaN(di) || !allTrips[di]) return;
      _openTripDetailSubpanel(allTrips[di], door.getAttribute('data-trip-detail-tab') || undefined);
    });
  }

  // Apply i18n
  if (S && typeof S.applyI18n === 'function') S.applyI18n(slotEl);
}

function _histWireChipFilters(slotEl) {
  if (!slotEl || typeof slotEl.querySelectorAll !== 'function') return;
  var rows = slotEl.querySelectorAll('.hist-filters');
  for (var r = 0; r < rows.length; r++) {
    (function (row) {
      var chips = row.querySelectorAll('.hist-filter-btn');
      for (var c = 0; c < chips.length; c++) {
        (function (btn) {
          btn.addEventListener('click', function () {
            for (var j = 0; j < chips.length; j++) {
              chips[j].classList.remove('hist-chip-active');
            }
            // hist-chip-active is the CSS contract for the selected pill
            // (the legacy wireCatChips toggled a bare 'active' class that no
            // rule styles — the highlight never moved).
            btn.classList.add('hist-chip-active');
            _histApplyChipFilters(slotEl);
          });
        })(chips[c]);
      }
    })(rows[r]);
  }
  _histApplyChipFilters(slotEl);
}

/** Combined year + activity chip filter. Both rows' active chip must match
 *  (intersection), and group headers re-sync so empty groups collapse. */
function _histApplyChipFilters(slotEl) {
  if (!slotEl || typeof slotEl.querySelectorAll !== 'function') return;
  var year = 'all', act = 'all';
  var rows = slotEl.querySelectorAll('.hist-filters');
  for (var r = 0; r < rows.length; r++) {
    var rowId = rows[r].getAttribute ? rows[r].getAttribute('id') : '';
    var chips = rows[r].querySelectorAll('.hist-filter-btn');
    for (var c = 0; c < chips.length; c++) {
      if (chips[c].classList && chips[c].classList.contains('hist-chip-active')) {
        var cat = chips[c].getAttribute('data-cat') || 'all';
        if (rowId === 'hist-cat-chips') year = cat;
        else if (rowId === 'hist-act-chips') act = cat;
      }
    }
  }
  var items = slotEl.querySelectorAll('.sheet-full-only .trip-item-clickable');
  for (var j = 0; j < items.length; j++) {
    var y = items[j].getAttribute('data-year');
    var a = items[j].getAttribute('data-activity');
    var show = (year === 'all' || y === year) && (act === 'all' || a === act);
    items[j].style.display = show ? '' : 'none';
  }
  _histSyncGroupHeaders(slotEl);
}

function _histSyncGroupHeaders(slotEl) {
  if (!slotEl || typeof slotEl.querySelectorAll !== 'function') return;
  var heads = slotEl.querySelectorAll('.hist-group-head');
  for (var i = 0; i < heads.length; i++) {
    var h = heads[i];
    var ymKey = h.getAttribute('data-group-year-month');
    var cards = ymKey ? slotEl.querySelectorAll('.hist-grid-cont .trip-item-clickable[data-year-month="' + ymKey + '"]') : [];
    var visible = false;
    for (var c = 0; c < cards.length; c++) {
      if (cards[c].style.display !== 'none') { visible = true; break; }
    }
    h.style.display = visible ? '' : 'none';
  }
}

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

function _wireOverflowMenu(slotEl) {
  var wrap = slotEl.querySelector('#hist-overflow-wrap');
  if (!wrap) return;
  var btn = slotEl.querySelector('#hist-overflow-btn');
  var popover = slotEl.querySelector('#hist-overflow-popover');
  if (!btn || !popover) return;

   var sortOrder = 'newest';
   var groupBy = 'month';
   try {
     sortOrder = _tdsGet('td_hist_sort', 'newest');
     groupBy = _tdsGet('td_hist_group', 'month');
   } catch (_) {}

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

  document.addEventListener('click', function (e) {
    if (!wrap.contains(e.target)) {
      popover.setAttribute('hidden', '');
      btn.setAttribute('aria-expanded', 'false');
    }
  });

  popover.addEventListener('keydown', function (e) {
    if (e.key === 'Escape') {
      popover.setAttribute('hidden', '');
      btn.setAttribute('aria-expanded', 'false');
      btn.focus();
    }
  });

  var sortBtns = slotEl.querySelectorAll('[id^="hist-sort-"]');
  for (var si = 0; si < sortBtns.length; si++) {
    (function (sb) {
      sb.addEventListener('click', function (e) {
        e.stopPropagation();
        for (var j = 0; j < sortBtns.length; j++) { sortBtns[j].setAttribute('aria-checked', 'false'); }
        sb.setAttribute('aria-checked', 'true');
        var val = (sb.getAttribute ? (sb.getAttribute('id') || sb.id) : sb.id) || '';
        val = String(val).replace('hist-sort-', '');
        _tdsSet('td_hist_sort', val);
        popover.setAttribute('hidden', '');
        btn.setAttribute('aria-expanded', 'false');
        if (typeof slotEl !== 'undefined' && slotEl.isConnected) {
          historyPanelMount(slotEl, {});
        }
      });
    })(sortBtns[si]);
  }

  for (var sj = 0; sj < sortBtns.length; sj++) {
    var sbId = sortBtns[sj].getAttribute ? (sortBtns[sj].getAttribute('id') || sortBtns[sj].id) : sortBtns[sj].id;
    sortBtns[sj].setAttribute('aria-checked', sbId === 'hist-sort-' + sortOrder ? 'true' : 'false');
  }

  var groupToggle = slotEl.querySelector('#hist-group-toggle');
  if (groupToggle) {
    groupToggle.setAttribute('aria-checked', groupBy === 'month' ? 'true' : 'false');
    groupToggle.addEventListener('click', function (e) {
      e.stopPropagation();
      var val = groupToggle.getAttribute('aria-checked') === 'true' ? 'none' : 'month';
      groupToggle.setAttribute('aria-checked', val === 'month' ? 'true' : 'false');
      _tdsSet('td_hist_group', val);
      if (typeof slotEl !== 'undefined' && slotEl.isConnected) {
        historyPanelMount(slotEl, {});
      }
    });
  }

  // Grid/Table view toggle (⋯ menu View section). Persists td_hist_view;
  // the re-render rebuilds the popover with the fresh aria-checked state.
  var viewMode = 'grid';
  try { viewMode = _tdsGet('td_hist_view', 'grid'); } catch (_) {}
  var viewBtns = slotEl.querySelectorAll('[id^="hist-ov-"]');
  for (var vi = 0; vi < viewBtns.length; vi++) {
    (function (vb) {
      vb.setAttribute('aria-checked', vb.id === 'hist-ov-' + viewMode ? 'true' : 'false');
      vb.addEventListener('click', function (e) {
        e.stopPropagation();
        var val = String(vb.id).replace('hist-ov-', '');
        if (val !== 'grid' && val !== 'table') return;
        _tdsSet('td_hist_view', val);
        popover.setAttribute('hidden', '');
        btn.setAttribute('aria-expanded', 'false');
        if (typeof slotEl !== 'undefined' && slotEl.isConnected) {
          historyPanelMount(slotEl, {});
        }
      });
    })(viewBtns[vi]);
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