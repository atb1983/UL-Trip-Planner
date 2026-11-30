/**
 * TripHistoryFullWidget.mjs — Extended Trip History inspector panel.
 * ===================================================================
 *
 * Shows full trip log list with 3D flow cards, stats tiles, search, and
 * inspect drill-in capabilities.
 *
 * Mount contract:
 *   window.mountTripHistoryFull(slotEl, props)
 *   window.unmountTripHistoryFull(slotEl)
 */

'use strict';

var TH_FULL_CSS = ''
  + '.at-insp-trip-history{width:100%;box-sizing:border-box}'
  + '.th-full-hero{display:flex;flex-direction:column;gap:10px;margin-bottom:16px;padding:18px 20px;background:linear-gradient(160deg,#182337 0%,#0f1828 100%);border:1px solid rgba(255,255,255,0.14);border-top:3px solid var(--accent,#06b6d4);border-radius:16px;box-shadow:0 12px 36px rgba(0,0,0,0.45)}'
  + '.th-full-hero-top{display:flex;align-items:center;justify-content:space-between;gap:8px}'
  + '.th-full-hero-title-wrap{display:flex;align-items:center;gap:10px}'
  + '.th-full-hero-ico{font-size:24px}'
  + '.th-full-hero-title{font-family:Sora,sans-serif;font-weight:850;font-size:18px;color:#fff}'
  + '.th-full-badge{font-size:9px;font-weight:900;letter-spacing:1px;text-transform:uppercase;color:var(--accent,#06b6d4);background:rgba(6,182,212,0.18);border:1px solid rgba(6,182,212,0.45);padding:3px 9px;border-radius:99px}'
  + '.th-full-hero-chips{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:8px;padding-top:12px;border-top:1px solid rgba(255,255,255,0.09)}'
  + '.th-chip{display:flex;flex-direction:column;align-items:center;padding:8px;border-radius:10px;background:rgba(255,255,255,0.04);border:1px solid rgba(255,255,255,0.08);font-size:9px;font-weight:750;color:#94a3b8;text-transform:uppercase}'
  + '.th-chip-val{font-family:Sora,sans-serif;font-weight:900;font-size:17px;color:#f8fafc;margin-bottom:2px}'
  + '.th-chip-val--accent{color:var(--accent,#06b6d4)}'
  + '.th-chip-val--warn{color:var(--warning,#f59e0b)}'
  + '.th-chip-val--success{color:var(--success,#10b981)}'
  + '.th-full-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(260px,1fr));gap:16px;perspective:1000px}'
  + '.th-3d-card{background:linear-gradient(160deg,#18253c 0%,#101928 100%);border:1px solid rgba(255,255,255,0.14);border-top:3px solid var(--accent,#06b6d4);border-radius:14px;overflow:hidden;display:flex;flex-direction:column;cursor:pointer;transition:all 0.3s cubic-bezier(0.4,0,0.2,1);box-shadow:0 12px 36px rgba(0,0,0,0.45)}'
  + '.th-3d-card:hover{transform:translateY(-4px) scale(1.015);border-color:var(--accent,#06b6d4);box-shadow:0 18px 48px rgba(0,0,0,0.65),0 0 28px rgba(6,182,212,0.25)}'
  + '.th-3d-stage{position:relative;height:125px;display:flex;align-items:center;justify-content:center;background:radial-gradient(circle at 50% 60%,rgba(6,182,212,0.2) 0%,transparent 70%),linear-gradient(180deg,rgba(255,255,255,0.06) 0%,rgba(15,23,42,0.5) 100%);overflow:hidden;border-bottom:1px solid rgba(255,255,255,0.1);background-size:cover;background-position:center}'
  + '.th-3d-stage-shade{position:absolute;inset:0;background:linear-gradient(180deg,rgba(15,23,42,0.05) 0%,rgba(15,23,42,0.65) 100%);pointer-events:none;z-index:1}'
  + '.th-3d-glow{position:absolute;width:110px;height:110px;border-radius:50%;background:var(--accent,#06b6d4);opacity:0.35;filter:blur(30px);pointer-events:none}'
  + '.th-3d-pedestal{position:absolute;bottom:6px;width:55%;height:6px;background:radial-gradient(ellipse at 50% 50%,rgba(0,0,0,0.85) 0%,transparent 70%);border-radius:50%;filter:blur(2px);z-index:1}'
  + '.th-3d-emoji{font-size:38px;line-height:1;position:relative;z-index:2;filter:drop-shadow(0 4px 10px rgba(0,0,0,0.6));transition:transform 0.3s ease}'
  + '.th-3d-card:hover .th-3d-emoji{transform:scale(1.12) translateY(-2px)}'
  + '.th-3d-date{position:absolute;left:10px;bottom:8px;z-index:2;padding:3px 9px;border-radius:8px;background:rgba(15,23,42,0.92);border:1px solid rgba(6,182,212,0.5);font-size:10px;font-weight:850;color:var(--accent,#06b6d4);backdrop-filter:blur(6px)}'
  + '.th-3d-body{padding:14px 16px 8px;display:flex;flex-direction:column;gap:2px}'
  + '.th-3d-name{font-family:Sora,sans-serif;font-size:15px;font-weight:800;color:#fff;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;margin:0}'
  + '.th-3d-meta{font-size:11.5px;color:#94a3b8;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}'
  + '.th-3d-tiles{display:grid;grid-template-columns:repeat(auto-fit,minmax(0,1fr));gap:6px;padding:0 16px 12px}'
  + '.th-3d-tile{display:flex;align-items:center;justify-content:center;gap:5px;background:rgba(255,255,255,0.05);border:1px solid rgba(255,255,255,0.09);border-radius:8px;padding:6px 4px;font-size:11px;font-weight:800;color:#f8fafc}'
  + '.th-3d-footer{display:flex;align-items:center;justify-content:flex-end;padding:10px 16px;border-top:1px solid rgba(255,255,255,0.08);font-size:11px;background:rgba(0,0,0,0.25);margin-top:auto}'
  + '.th-3d-cta{color:var(--accent,#06b6d4);font-weight:800}'
  + '.at-insp-trip-history-empty{text-align:center;padding:48px 16px;color:#94a3b8;font-size:13.5px;background:rgba(255,255,255,0.03);border:1px dashed rgba(255,255,255,0.14);border-radius:14px}'
  // ── v2 mockup parity: hero subtitle, search, Grid/Table toggle, year filters ──
  + '.th-full-hero-sub{font-size:12.5px;color:var(--text-secondary,#94a3b8);margin-top:3px;font-weight:500}'
  + '.th-toolbar{display:flex;align-items:center;gap:10px;margin-bottom:12px;flex-wrap:nowrap;padding-bottom:14px;border-bottom:1px solid rgba(255,255,255,0.08)}'
  + '.th-search-wrap{position:relative;flex:1;min-width:160px}'
  + '.th-search-icon{position:absolute;left:12px;top:50%;transform:translateY(-50%);font-size:14px;color:var(--text-tertiary,#64748b);pointer-events:none}'
  + '.th-search-input{height:40px;width:100%;padding:0 36px 0 38px;background:rgba(255,255,255,0.05);border:1px solid rgba(255,255,255,0.12);border-radius:10px;color:#fff;font-size:13px;font-family:inherit;transition:border-color 0.2s ease,background 0.2s ease,box-shadow 0.2s ease}'
  + '.th-search-input:focus{outline:none;border-color:var(--accent,#06b6d4);background:rgba(6,182,212,0.06);box-shadow:0 0 18px rgba(6,182,212,0.25)}'
  + '.th-view-toggles{display:flex;align-items:center;background:rgba(255,255,255,0.04);border:1px solid rgba(255,255,255,0.12);border-radius:10px;padding:3px;gap:3px}'
  + '.th-view-toggle-btn{padding:7px 14px;border-radius:7px;border:none;background:transparent;color:var(--text-secondary,#94a3b8);font-size:11.5px;font-weight:750;cursor:pointer;transition:all 0.15s}'
  + '.th-view-toggle-btn.active{background:rgba(6,182,212,0.22);color:#fff;box-shadow:0 2px 8px rgba(0,0,0,0.25)}'
  + '.th-filters{display:flex;gap:8px;margin-bottom:16px;overflow-x:auto;padding-bottom:4px}'
  + '.th-filter-btn{height:34px;padding:0 16px;border-radius:999px;border:1px solid rgba(255,255,255,0.12);background:rgba(255,255,255,0.04);color:var(--text-secondary,#94a3b8);font-size:12px;font-weight:700;cursor:pointer;white-space:nowrap;transition:all 0.15s ease}'
  + '.th-filter-btn.active{background:rgba(6,182,212,0.22);border-color:rgba(6,182,212,0.5);color:#fff}'
  + '.th-table-wrap{width:100%;overflow-x:auto}'
  + '.th-table{width:100%;border-collapse:collapse;font-size:12.5px;border:1px solid rgba(255,255,255,0.12);border-radius:12px;overflow:hidden;background:rgba(255,255,255,0.02)}'
  + '.th-table thead{border-bottom:1px solid rgba(255,255,255,0.18);color:var(--text-secondary,#94a3b8);font-size:11px;text-transform:uppercase;background:rgba(255,255,255,0.05)}'
  + '.th-table th,.th-table td{padding:12px 14px;vertical-align:middle;text-align:left}'
  + '.th-table tbody tr{border-bottom:1px solid rgba(255,255,255,0.06);cursor:pointer;transition:background 0.15s}'
  + '.th-table tbody tr:hover{background:rgba(6,182,212,0.07)}'
  + '.th-table tbody tr:hover td:first-child{box-shadow:inset 3px 0 0 var(--accent,#06b6d4)}'
  + '.th-td-date{font-weight:800;color:var(--accent,#06b6d4);white-space:nowrap}'
  + '.th-td-name{font-weight:800;color:#fff;font-family:Sora,sans-serif}'
  + '.th-td-sub{color:var(--text-secondary,#94a3b8);font-size:11.5px}'
  + '.th-td-stats{color:var(--text-secondary,#94a3b8);font-size:11.5px;white-space:nowrap}'
  + '.th-td-action{text-align:right}'
  + '.th-inspect-btn{height:28px;padding:0 12px;border-radius:8px;font-size:10.5px;font-weight:800;border:1px solid rgba(6,182,212,0.35);background:rgba(6,182,212,0.12);color:var(--accent,#06b6d4);cursor:pointer}'
  + '@media (prefers-reduced-motion:reduce){.th-3d-card,.th-3d-card:hover{transform:none!important;transition:none!important}}';

// Locale-aware template build (user request: the full pane must be fully
// translated). Built per mount so a locale switch is honored; the module-
// level TEMPLATE compat export is built once with the current locale.

// Trip distance in km — ONE resolver for the alias family (js/trip-distance.mjs).
// Three sites here, byte-identical chains, and a fourth file ordering the same
// aliases differently.
// Reached through its frozen bridge because these files are INLINED includes /
// shell-loaded modules that cannot all import it (PR-SEP-91). The guard is a
// LOOKUP, not a second copy of the precedence rule.
function _thfTripKm(rec, fallback) {
  // Both, because the two repositories this replaces are dual-published (they
  // attach to `globalThis` AND `window` precisely so they run under Node in tests),
  // and a window-only lookup answers "no bridge" in every Node-hosted suite — which
  // reads as "every trip is 0 km" rather than as a missing module.
  var api = (typeof window !== 'undefined' && window.TripDistance) ? window.TripDistance
    : ((typeof globalThis !== 'undefined' && globalThis.TripDistance) ? globalThis.TripDistance : null);
  if (!api || typeof api.km !== 'function') return fallback;
  return api.km(rec, { fallback: fallback });
}
function _detectLocaleFull() {
  try {
    var stored = window.localStorage && window.localStorage.getItem('td_locale');
    if (stored === 'en' || stored === 'es') return stored;
  } catch (_) {}
  return (typeof navigator !== 'undefined' && /^es(?:-|$)/i.test(navigator.language || '')) ? 'es' : 'en';
}

// BCP-47 locale for date formatting, matching the active app locale so
// trip dates render in the user's language (user request: full panel fully
// translated — the old code hardcoded 'en-US').
function _dateLocale() {
  return _detectLocaleFull() === 'es' ? 'es-ES' : 'en-US';
}

function _t(key, fallback) {
  try {
    if (typeof window !== 'undefined' && typeof window.globalT === 'function') {
      var v = window.globalT(key);
      if (v && v !== key) return v;
    }
    var dict = typeof window !== 'undefined' && window.i18nDict;
    var entry = dict && dict[key];
    if (entry && typeof entry === 'object') {
      return entry[_detectLocaleFull()] || entry.en || fallback;
    }
  } catch (_) {}
  return fallback || key;
}

function _buildTemplate() {
  return '<style>' + TH_FULL_CSS + '</style>' +
  '<div class="at-insp-panel at-insp-trip-history" data-panel-name="trip-history" id="at-insp-trip-history" role="region" aria-labelledby="at-insp-trip-history-title">' +
    '<div class="th-full-hero" id="th-full-hero">' +
      '<div class="th-full-hero-top">' +
        '<div class="th-full-hero-title-wrap">' +
          '<span class="th-full-hero-ico" aria-hidden="true">📜</span>' +
          '<div>' +
            '<span class="th-full-hero-title" id="at-insp-trip-history-title">' + _esc(_t('widget.trip.detailsTitle', 'Trip History')) + '</span>' +
            '<div class="th-full-hero-sub">' + _esc(_t('widget.trip.fullSub', 'Your complete adventure log — every trail, peak & journey')) + '</div>' +
          '</div>' +
        '</div>' +
        '<span class="th-full-badge" data-bind="at-insp-trip-history-badge">' + _esc(_t('widget.trip.badgeCount', '-- trips')) + '</span>' +
      '</div>' +
      '<div class="th-full-hero-chips">' +
        '<div class="th-chip"><span class="th-chip-val th-chip-val--accent" data-bind="th-total-trips">0</span>' + _esc(_t('widget.trip.fullTrips', 'Trips')) + '</div>' +
        '<div class="th-chip"><span class="th-chip-val th-chip-val--accent" data-bind="th-total-km">0</span>' + _esc(_t('widget.trip.fullDistance', 'Distance km')) + '</div>' +
        '<div class="th-chip"><span class="th-chip-val th-chip-val--warn" data-bind="th-total-elev">0</span>' + _esc(_t('widget.trip.fullElev', 'Elev m')) + '</div>' +
        '<div class="th-chip"><span class="th-chip-val th-chip-val--success" data-bind="th-total-hrs">0</span>' + _esc(_t('widget.trip.fullHours', 'Hours')) + '</div>' +
      '</div>' +
    '</div>' +
    // v2 mockup parity: search + Grid/Table toggle + year filter chips.
    '<div class="th-toolbar">' +
      '<div class="th-search-wrap">' +
        '<span class="th-search-icon" aria-hidden="true">🔍</span>' +
        '<input type="search" class="th-search-input" id="th-search-input" placeholder="' + _esc(_t('widget.trip.searchPh', 'Search past trips by name or location…')) + '" aria-label="' + _esc(_t('widget.trip.searchPh', 'Search past trips by name or location…')) + '" />' +
      '</div>' +
      '<div class="th-view-toggles" role="group" aria-label="' + _esc(_t('widget.trip.historyView', 'History view')) + '">' +
        '<button type="button" class="th-view-toggle-btn active" data-th-view="grid" aria-pressed="true">▦ ' + _esc(_t('widget.trip.grid', 'Grid')) + '</button>' +
        '<button type="button" class="th-view-toggle-btn" data-th-view="table" aria-pressed="false">☰ ' + _esc(_t('widget.trip.table', 'Table')) + '</button>' +
      '</div>' +
    '</div>' +
    '<div class="th-filters" id="th-filters" role="group" aria-label="' + _esc(_t('widget.trip.filterYear', 'Filter by year')) + '"></div>' +
    '<div class="at-insp-trip-history-list" id="at-insp-trip-history-list"></div>' +
  '</div>';
}

var TEMPLATE = _buildTemplate();

function _esc(s) {
  return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;')
    .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function setBind(slotEl, key, value) {
  if (!slotEl || !key || value == null) return;
  try {
    var el = slotEl.querySelector('[data-bind="' + key + '"]');
    if (el) el.textContent = String(value);
  } catch (_) {}
}

function getTripLogs() {
  if (typeof window === 'undefined') return [];
  try {
    var repo = window.TripLogsRepository;
    if (repo && typeof repo.getAll === 'function') {
      var all = repo.getAll();
      if (Array.isArray(all) && all.length > 0) return all;
    }
  } catch (_) {}
  try {
    var raw = window.localStorage && window.localStorage.getItem('trip_dialed_pastLogs_cache');
    if (!raw) return [];
    var logs = JSON.parse(raw);
    return Array.isArray(logs) ? logs : [];
  } catch (_) { return []; }
}

function _activityEmoji(activity, idx) {
  var a = String(activity || '').toLowerCase();
  if (a.indexOf('climb') !== -1 || a.indexOf('mount') !== -1) return '🧗';
  if (a.indexOf('bike') !== -1 || a.indexOf('cycl') !== -1) return '🚵';
  if (a.indexOf('ski') !== -1 || a.indexOf('snow') !== -1) return '🎿';
  if (a.indexOf('paddle') !== -1 || a.indexOf('kayak') !== -1) return '🛶';
  if (a.indexOf('trail') !== -1 || a.indexOf('walk') !== -1) return '🥾';
  if (a.indexOf('summit') !== -1 || a.indexOf('peak') !== -1) return '🏔️';
  var pool = ['🥾', '🏔️', '🧭', '🏕️', '⛰️', '🌲', '🚶', '🏞️'];
  return pool[Math.abs(idx || 0) % pool.length];
}

function _openDetail(t) {
  if (!t || typeof window === 'undefined') return;
  var insp = window.globalRightInspector;
  if (insp && typeof insp.openSubPanel === 'function') {
    try {
      insp.openSubPanel('journal', {
        title: _t('widget.trip.detailsTitle', 'Trip Details'),
        icon: '📓',
        props: { mode: 'summary', readOnly: true, trip: t }
      });
      return;
    } catch (_) {}
  }
  if (insp && typeof insp.mountPanel === 'function') {
    try {
      insp.mountPanel('journal', { mode: 'summary', readOnly: true, trip: t });
    } catch (_) {}
  }
}

// ── v2 mockup parity helpers ────────────────────────────────────────────
function _tripSortKey(t) {
  return (t && (t.completedAt || t.endTs || t.startTs || t.date || 0)) || 0;
}

function _tripYear(t) {
  var ts = _tripSortKey(t);
  if (!ts) return null;
  try {
    var d = new Date(ts);
    if (isNaN(d.getTime())) return null;
    return d.getFullYear();
  } catch (_) { return null; }
}

// Accent-/case-insensitive search (user request 2026-11-30: "when filtering
// ignore accents … any search input"), through the app's ONE fold; the inline
// copy covers a mount where the shell has not loaded `_sharedPanel` yet.
function _foldSearch(value) {
  var S = (typeof window !== 'undefined') ? window._sharedPanel : null;
  if (S && typeof S.foldSearch === 'function') return S.foldSearch(value);
  var s = String(value == null ? '' : value);
  try { s = s.normalize('NFD').replace(/[\u0300-\u036f]/g, ''); } catch (_) { /* raw */ }
  return s.toLowerCase().trim();
}

function _tripMatchesQuery(t, q) {
  if (!q) return true;
  var hay = _foldSearch((t && (t.name || t.title || t.activity || t.locationName || t.location || t.region)) || '');
  return hay.indexOf(q) !== -1;
}

function _yearChipsHtml(logs, currentYear) {
  var counts = {};
  for (var i = 0; i < logs.length; i++) {
    var y = _tripYear(logs[i]);
    if (y == null) continue;
    counts[y] = (counts[y] || 0) + 1;
  }
  var years = Object.keys(counts).map(Number).sort(function (a, b) { return b - a; });
  var html = '<button type="button" class="th-filter-btn' + (currentYear == null ? ' active' : '') + '" data-th-year="all">' + _esc(_t('widget.trip.allTime', 'All Time ({n})').replace('{n}', logs.length)) + '</button>';
  for (var j = 0; j < years.length; j++) {
    var y = years[j];
    html += '<button type="button" class="th-filter-btn' + (currentYear === y ? ' active' : '') + '" data-th-year="' + y + '">' + y + ' (' + counts[y] + ')</button>';
  }
  return html;
}

// Format a raw "lat, lon" coordinate string to a 2-decimal display label
// ('' when not coordinates) — coords-only trips must never show raw
// 4-decimal coords as the trip name or an empty location line.
function _coordLabel(value) {
  if (value == null || typeof value !== 'string') return '';
  var s = String(value).trim();
  var m = s.match(/^(-?\d{1,2}\.?\d*)\s*[,;]\s*(-?\d{1,3}\.?\d*)\s*$/);
  if (!m) return '';
  var lat = parseFloat(m[1]);
  var lon = parseFloat(m[2]);
  if (isNaN(lat) || isNaN(lon)) return '';
  return lat.toFixed(2) + ', ' + lon.toFixed(2);
}

function _tripDisplayName(t) {
  var raw = (t && (t.name || t.title || t.activity || t.locationName)) || '';
  var c = _coordLabel(raw);
  if (c) return (t && t.activity) ? String(t.activity) : c;
  return raw;
}

function _tripLocation(t) {
  var loc = (t && (t.locationName || t.location || t.region)) || '';
  if (loc && String(loc).trim()) return String(loc).trim();
  var src = (t && (t.title || t.name || t.origin || (t.missionParams && t.missionParams.origin))) || '';
  return _coordLabel(src);
}

function _gridCardsHtml(logs) {
  var html = '<div class="th-full-grid">';
  for (var j = 0; j < logs.length; j++) {
    var t = logs[j];
    var tn = _tripDisplayName(t) || _t('widget.trip.trip', 'Trip') + ' ' + (j + 1);
    var loc = _tripLocation(t);
    var photo = t.photoUrl || t.coverPhoto || t.photo || t.image || '';
    var ts = t.completedAt || t.endTs || t.startTs || t.date;
    var td = '';
    if (ts) {
      try {
        var d = new Date(ts);
        if (!isNaN(d.getTime())) td = d.toLocaleDateString(_dateLocale(), { month: 'short', day: 'numeric' });
      } catch (_) {}
    }
    var tKm = _thfTripKm(t, null);
    var tElev = (typeof t.elevationGain === 'number') ? t.elevationGain : (typeof t.elevation === 'number' ? t.elevation : null);
    var emoji = _activityEmoji(t.activity, j);
    var stageBg = photo ? ' style="background-image:url(&quot;' + _esc(photo) + '&quot;);"' : '';

    var tiles = '';
    if (tKm !== null) tiles += '<div class="th-3d-tile"><span>📏</span><span>' + Math.round(tKm) + ' ' + _esc(_t('widget.trip.km', 'km')) + '</span></div>';
    if (tElev !== null) tiles += '<div class="th-3d-tile"><span>' + ((window.UL_ICONS || {}).svgMountain || '') + '</span><span>' + Math.round(tElev) + ' ' + _esc(_t('widget.trip.m', 'm')) + '</span></div>';
    if (!tiles) tiles = '<div class="th-3d-tile"><span>' + ((window.UL_ICONS || {}).svgMountain || '') + '</span><span>' + _esc(tn) + '</span></div>';

    html +=
      '<div class="th-3d-card" data-th-idx="' + j + '" role="button" tabindex="0" aria-label="' + _esc(_t('widget.trip.viewDetails', 'View details for {name}').replace('{name}', tn)) + '">' +
        '<div class="th-3d-stage"' + stageBg + '>' +
          '<div class="th-3d-stage-shade" aria-hidden="true"></div>' +
          (!photo ? '<div class="th-3d-glow" aria-hidden="true"></div><div class="th-3d-pedestal" aria-hidden="true"></div><span class="th-3d-emoji" aria-hidden="true">' + emoji + '</span>' : '') +
          (td ? '<span class="th-3d-date">' + _esc(td) + '</span>' : '') +
        '</div>' +
        '<div class="th-3d-body">' +
          '<h4 class="th-3d-name">' + _esc(tn) + '</h4>' +
          (loc ? '<span class="th-3d-meta">📍 ' + _esc(loc) + '</span>' : '') +
        '</div>' +
        '<div class="th-3d-tiles">' + tiles + '</div>' +
        '<div class="th-3d-footer">' +
          '<span class="th-3d-cta">' + _esc(_t('widget.trip.viewDetailsCta', 'View details →')) + '</span>' +
        '</div>' +
      '</div>';
  }
  return html + '</div>';
}

function _tableRowsHtml(logs) {
  var html = '<div class="th-table-wrap"><table class="th-table"><thead><tr>' +
    '<th scope="col">' + _esc(_t('widget.trip.colDate', 'Date')) + '</th><th scope="col">' + _esc(_t('widget.trip.colName', 'Trip Name')) + '</th><th scope="col">' + _esc(_t('widget.trip.colLocation', 'Location')) + '</th><th scope="col">' + _esc(_t('widget.trip.colStats', 'Stats')) + '</th><th scope="col" style="text-align:right">' + _esc(_t('widget.trip.colAction', 'Action')) + '</th>' +
    '</tr></thead><tbody>';
  for (var j = 0; j < logs.length; j++) {
    var t = logs[j];
    var tn = _tripDisplayName(t) || _t('widget.trip.trip', 'Trip') + ' ' + (j + 1);
    var loc = _tripLocation(t);
    var ts = t.completedAt || t.endTs || t.startTs || t.date;
    var dateStr = '';
    if (ts) {
      try {
        var d = new Date(ts);
        if (!isNaN(d.getTime())) dateStr = d.toLocaleDateString(_dateLocale(), { year: 'numeric', month: 'short', day: 'numeric' });
      } catch (_) {}
    }
    var tKm = _thfTripKm(t, null);
    var tElev = (typeof t.elevationGain === 'number') ? t.elevationGain : (typeof t.elevation === 'number' ? t.elevation : null);
    var tHrs = (typeof t.durationHrs === 'number') ? t.durationHrs : (typeof t.hours === 'number' ? t.hours : (typeof t.durationDays === 'number' ? t.durationDays * 24 : null));
    var stats = '';
    if (tKm !== null) stats += '📏 ' + Math.round(tKm) + ' ' + _t('widget.trip.km', 'km');
    if (tElev !== null) stats += (stats ? ' · ' : '') + '⛰️ ' + Math.round(tElev) + ' ' + _t('widget.trip.m', 'm');
    if (tHrs !== null) stats += (stats ? ' · ' : '') + '⏱️ ' + Math.round(tHrs) + ' ' + _t('widget.trip.hrs', 'hrs');
    html += '<tr data-th-idx="' + j + '" tabindex="0" role="button" aria-label="' + _esc(_t('widget.trip.viewDetails', 'View details for {name}').replace('{name}', tn)) + '">' + 
      '<td class="th-td-date">' + _esc(dateStr || '—') + '</td>' +
      '<td class="th-td-name">' + _esc(tn) + '</td>' +
      '<td class="th-td-sub">' + (loc ? '📍 ' + _esc(loc) : '—') + '</td>' +
      '<td class="th-td-stats">' + (stats || '—') + '</td>' +
      '<td class="th-td-action"><button type="button" class="th-inspect-btn">' + _esc(_t('widget.trip.inspect', 'Inspect')) + '</button></td>' +
      '</tr>';
  }
  return html + '</tbody></table></div>';
}

// Re-render just the list region honoring the current search / year / view
// state. `logs` is the FULL trip list; `data-th-idx` indexes into it so
// filtered results still open the right trip's details.
function _renderTripHistoryList(listEl, logs, state) {
  if (!listEl) return;
  var q = _foldSearch(state.query);
  var filtered = [];
  for (var i = 0; i < logs.length; i++) {
    var t = logs[i];
    if (!_tripMatchesQuery(t, q)) continue;
    if (state.year != null && _tripYear(t) !== state.year) continue;
    filtered.push(t);
  }
  filtered.sort(function (a, b) { return _tripSortKey(b) - _tripSortKey(a); });

  if (!filtered.length) {
    listEl.innerHTML = '<div class="at-insp-trip-history-empty">' + _esc(_t('widget.trip.noMatch', 'No trips match your search or filters.')) + '</div>';
    return;
  }

  var html = state.view === 'table' ? _tableRowsHtml(filtered) : _gridCardsHtml(filtered);
  listEl.innerHTML = html;

  // Row/card click (or Enter on a focused row) → trip details.
  function openFromTarget(target) {
    var node = target && target.closest ? target.closest('[data-th-idx]') : null;
    if (!node) return;
    var idx = parseInt(node.getAttribute('data-th-idx'), 10);
    if (!isNaN(idx) && filtered[idx]) _openDetail(filtered[idx]);
  }
  listEl.addEventListener('click', function (e) {
    if (e.target && e.target.closest && e.target.closest('.th-inspect-btn')) {
      openFromTarget(e.target);
      return;
    }
    openFromTarget(e.target);
  });
  listEl.addEventListener('keydown', function (e) {
    if (!e || (e.key !== 'Enter' && e.key !== ' ')) return;
    if (e.target && e.target.closest && e.target.closest('button')) return;
    if (e.preventDefault) e.preventDefault();
    openFromTarget(e.target);
  });
}

function mountTripHistoryFull(slotEl, props) {
  if (!slotEl) return;
  props = props || {};
  slotEl.innerHTML = _buildTemplate();
  var logs = (props.logs && props.logs.slice()) || getTripLogs();
  var state = { query: '', view: 'grid', year: null };

  if (!logs || !logs.length) {
    setBind(slotEl, 'at-insp-trip-history-badge', _t('widget.trip.badgeCount', '-- trips').replace('--', '0'));
    setBind(slotEl, 'th-total-trips', '0');
    setBind(slotEl, 'th-total-km', '0');
    setBind(slotEl, 'th-total-elev', '0');
    setBind(slotEl, 'th-total-hrs', '0');
    var listElEmpty = slotEl.querySelector('#at-insp-trip-history-list');
    if (listElEmpty) listElEmpty.innerHTML = '<div class="at-insp-trip-history-empty">' + _esc(_t('widget.trip.emptyFull', 'No trips yet. Plan your first adventure!')) + '</div>';
    return;
  }

  var totalKm = 0, totalElev = 0, totalHrs = 0;
  for (var i = 0; i < logs.length; i++) {
    var lg = logs[i];
    var km = _thfTripKm(lg, 0);
    var elev = (typeof lg.elevationGain === 'number') ? lg.elevationGain : (typeof lg.elevation === 'number' ? lg.elevation : 0);
    var hrs = (typeof lg.durationHrs === 'number') ? lg.durationHrs : (typeof lg.hours === 'number' ? lg.hours : (typeof lg.durationDays === 'number' ? lg.durationDays * 24 : 0));
    totalKm += km;
    totalElev += elev;
    totalHrs += hrs;
  }

  setBind(slotEl, 'at-insp-trip-history-badge', _t('widget.trip.tripsCount', '{n} trips').replace('{n}', logs.length));
  setBind(slotEl, 'th-total-trips', String(logs.length));
  setBind(slotEl, 'th-total-km', String(Math.round(totalKm)));
  setBind(slotEl, 'th-total-elev', String(Math.round(totalElev)));
  setBind(slotEl, 'th-total-hrs', String(Math.round(totalHrs)));

  var listEl = slotEl.querySelector('#at-insp-trip-history-list');
  var filtersEl = slotEl.querySelector('#th-filters');
  if (filtersEl) {
    filtersEl.innerHTML = _yearChipsHtml(logs, null);
    filtersEl.addEventListener('click', function (e) {
      var btn = e.target && e.target.closest ? e.target.closest('.th-filter-btn') : null;
      if (!btn) return;
      var y = btn.getAttribute('data-th-year');
      state.year = (y === 'all' || y == null) ? null : Number(y);
      filtersEl.innerHTML = _yearChipsHtml(logs, state.year);
      _renderTripHistoryList(listEl, logs, state);
    });
  }

  var searchEl = slotEl.querySelector('#th-search-input');
  if (searchEl && searchEl.addEventListener) {
    searchEl.addEventListener('input', function (e) {
      state.query = (e && e.target && e.target.value) || '';
      _renderTripHistoryList(listEl, logs, state);
    });
  }

  var toggleEls = slotEl.querySelectorAll ? slotEl.querySelectorAll('[data-th-view]') : [];
  for (var tv = 0; tv < toggleEls.length; tv++) {
    (function (btn) {
      if (btn && btn.addEventListener) {
        btn.addEventListener('click', function () {
          var v = btn.getAttribute('data-th-view') || 'grid';
          state.view = v;
          for (var t2 = 0; t2 < toggleEls.length; t2++) {
            var b = toggleEls[t2];
            var on = b.getAttribute('data-th-view') === v;
            if (b.classList) {
              b.classList[on ? 'add' : 'remove']('active');
            }
            if (b.setAttribute) b.setAttribute('aria-pressed', on ? 'true' : 'false');
          }
          _renderTripHistoryList(listEl, logs, state);
        });
      }
    })(toggleEls[tv]);
  }

  _renderTripHistoryList(listEl, logs, state);
}

function unmountTripHistoryFull(slotEl) {
  if (slotEl) slotEl.innerHTML = '';
}

if (typeof window !== 'undefined') {
  window.TripHistoryFullTemplate = TEMPLATE;
  window.mountTripHistoryFull = mountTripHistoryFull;
  window.unmountTripHistoryFull = unmountTripHistoryFull;
  if (window.WidgetRegistry && typeof window.WidgetRegistry.register === 'function') {
    window.WidgetRegistry.register('TripHistoryFull', { mount: mountTripHistoryFull, unmount: unmountTripHistoryFull });
  }
}

export { TEMPLATE, mountTripHistoryFull, unmountTripHistoryFull };
