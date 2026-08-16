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
  + '.th-full-hero{display:flex;flex-direction:column;gap:10px;margin-bottom:16px;padding:16px 18px;background:linear-gradient(160deg,#101726 0%,#090e17 100%);border:1px solid rgba(255,255,255,0.12);border-top:2px solid var(--accent,#06b6d4);border-radius:16px;box-shadow:0 12px 36px rgba(0,0,0,0.5)}'
  + '.th-full-hero-top{display:flex;align-items:center;justify-content:space-between;gap:8px}'
  + '.th-full-hero-title-wrap{display:flex;align-items:center;gap:10px}'
  + '.th-full-hero-ico{font-size:22px}'
  + '.th-full-hero-title{font-family:Outfit,sans-serif;font-weight:800;font-size:16px;color:#fff}'
  + '.th-full-badge{font-size:8.5px;font-weight:900;letter-spacing:1px;text-transform:uppercase;color:var(--accent,#06b6d4);background:rgba(6,182,212,0.12);border:1px solid rgba(6,182,212,0.35);padding:2px 8px;border-radius:99px}'
  + '.th-full-hero-chips{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:6px;padding-top:10px;border-top:1px solid rgba(255,255,255,0.08)}'
  + '.th-chip{display:flex;flex-direction:column;align-items:center;padding:6px;border-radius:8px;background:rgba(255,255,255,0.03);border:1px solid rgba(255,255,255,0.06);font-size:8.5px;font-weight:700;color:#94a3b8;text-transform:uppercase}'
  + '.th-chip-val{font-family:Outfit,sans-serif;font-weight:900;font-size:15px;color:#f8fafc;margin-bottom:2px}'
  + '.th-chip-val--accent{color:var(--accent,#06b6d4)}'
  + '.th-chip-val--warn{color:var(--warning,#f59e0b)}'
  + '.th-chip-val--success{color:var(--success,#10b981)}'
  + '.th-full-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(260px,1fr));gap:14px;perspective:1000px}'
  + '.th-3d-card{background:linear-gradient(160deg,#101726 0%,#090e17 100%);border:1px solid rgba(255,255,255,0.10);border-top:2px solid var(--accent,#06b6d4);border-radius:14px;overflow:hidden;display:flex;flex-direction:column;cursor:pointer;transition:all 0.3s cubic-bezier(0.4,0,0.2,1);box-shadow:0 10px 30px rgba(0,0,0,0.5)}'
  + '.th-3d-card:hover{transform:translateY(-3px) scale(1.01);border-color:var(--accent,#06b6d4);box-shadow:0 16px 42px rgba(0,0,0,0.7),0 0 24px rgba(6,182,212,0.2)}'
  + '.th-3d-stage{position:relative;height:105px;display:flex;align-items:center;justify-content:center;background:linear-gradient(180deg,rgba(255,255,255,0.03) 0%,rgba(0,0,0,0.45) 100%);overflow:hidden;border-bottom:1px solid rgba(255,255,255,0.06)}'
  + '.th-3d-glow{position:absolute;width:90px;height:90px;border-radius:50%;background:var(--accent,#06b6d4);opacity:0.25;filter:blur(24px);pointer-events:none}'
  + '.th-3d-pedestal{position:absolute;bottom:6px;width:50%;height:6px;background:radial-gradient(ellipse at 50% 50%,rgba(0,0,0,0.85) 0%,transparent 70%);border-radius:50%;filter:blur(2px);z-index:1}'
  + '.th-3d-emoji{font-size:34px;line-height:1;position:relative;z-index:2;filter:drop-shadow(0 4px 10px rgba(0,0,0,0.6));transition:transform 0.3s ease}'
  + '.th-3d-card:hover .th-3d-emoji{transform:scale(1.1) translateY(-2px)}'
  + '.th-3d-date{position:absolute;left:10px;bottom:8px;z-index:2;padding:2px 8px;border-radius:6px;background:rgba(15,23,42,0.9);border:1px solid rgba(6,182,212,0.35);font-size:9.5px;font-weight:800;color:var(--accent,#06b6d4)}'
  + '.th-3d-body{padding:12px 14px 6px;display:flex;flex-direction:column;gap:2px}'
  + '.th-3d-name{font-family:Outfit,sans-serif;font-size:14.5px;font-weight:800;color:#fff;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;margin:0}'
  + '.th-3d-meta{font-size:10.5px;color:#94a3b8;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}'
  + '.th-3d-tiles{display:grid;grid-template-columns:repeat(auto-fit,minmax(0,1fr));gap:5px;padding:0 14px 10px}'
  + '.th-3d-tile{display:flex;align-items:center;justify-content:center;gap:4px;background:rgba(255,255,255,0.03);border:1px solid rgba(255,255,255,0.06);border-radius:6px;padding:5px 3px;font-size:10px;font-weight:800;color:#f8fafc}'
  + '.th-3d-footer{display:flex;align-items:center;justify-content:space-between;padding:8px 14px;border-top:1px solid rgba(255,255,255,0.06);font-size:10.5px;background:rgba(0,0,0,0.15);margin-top:auto}'
  + '.th-3d-status{color:var(--success,#10b981);font-weight:800}'
  + '.th-3d-cta{color:var(--accent,#06b6d4);font-weight:800}'
  + '.at-insp-trip-history-empty{text-align:center;padding:36px 16px;color:#94a3b8;font-size:13px;background:rgba(255,255,255,0.02);border:1px dashed rgba(255,255,255,0.1);border-radius:12px}';

var TEMPLATE =
  '<style>' + TH_FULL_CSS + '</style>' +
  '<div class="at-insp-panel at-insp-trip-history" data-panel-name="trip-history" id="at-insp-trip-history" role="region" aria-labelledby="at-insp-trip-history-title">' +
    '<div class="th-full-hero" id="th-full-hero">' +
      '<div class="th-full-hero-top">' +
        '<div class="th-full-hero-title-wrap">' +
          '<span class="th-full-hero-ico" aria-hidden="true">📜</span>' +
          '<span class="th-full-hero-title" id="at-insp-trip-history-title">Trip History</span>' +
        '</div>' +
        '<span class="th-full-badge" data-bind="at-insp-trip-history-badge">-- trips</span>' +
      '</div>' +
      '<div class="th-full-hero-chips">' +
        '<div class="th-chip"><span class="th-chip-val th-chip-val--accent" data-bind="th-total-trips">0</span>Trips</div>' +
        '<div class="th-chip"><span class="th-chip-val th-chip-val--accent" data-bind="th-total-km">0</span>Distance km</div>' +
        '<div class="th-chip"><span class="th-chip-val th-chip-val--warn" data-bind="th-total-elev">0</span>Elev m</div>' +
        '<div class="th-chip"><span class="th-chip-val th-chip-val--success" data-bind="th-total-hrs">0</span>Hours</div>' +
      '</div>' +
    '</div>' +
    '<div class="at-insp-trip-history-list" id="at-insp-trip-history-list"></div>' +
  '</div>';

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
        title: 'Trip Details',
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

function mountTripHistoryFull(slotEl, props) {
  if (!slotEl) return;
  props = props || {};
  slotEl.innerHTML = TEMPLATE;
  var logs = props.logs || getTripLogs();

  if (!logs || !logs.length) {
    setBind(slotEl, 'at-insp-trip-history-badge', '0 trips');
    setBind(slotEl, 'th-total-trips', '0');
    setBind(slotEl, 'th-total-km', '0');
    setBind(slotEl, 'th-total-elev', '0');
    setBind(slotEl, 'th-total-hrs', '0');
    var listElEmpty = slotEl.querySelector('#at-insp-trip-history-list');
    if (listElEmpty) listElEmpty.innerHTML = '<div class="at-insp-trip-history-empty">No trips completed yet. Plan your first adventure!</div>';
    return;
  }

  var totalKm = 0, totalElev = 0, totalHrs = 0;
  for (var i = 0; i < logs.length; i++) {
    var lg = logs[i];
    var km = (typeof lg.km === 'number') ? lg.km : (typeof lg.distanceKm === 'number' ? lg.distanceKm : (typeof lg.distance === 'number' ? lg.distance : 0));
    var elev = (typeof lg.elevationGain === 'number') ? lg.elevationGain : (typeof lg.elevation === 'number' ? lg.elevation : 0);
    var hrs = (typeof lg.durationHrs === 'number') ? lg.durationHrs : (typeof lg.hours === 'number' ? lg.hours : (typeof lg.durationDays === 'number' ? lg.durationDays * 24 : 0));
    totalKm += km;
    totalElev += elev;
    totalHrs += hrs;
  }

  setBind(slotEl, 'at-insp-trip-history-badge', logs.length + ' trips');
  setBind(slotEl, 'th-total-trips', String(logs.length));
  setBind(slotEl, 'th-total-km', String(Math.round(totalKm)));
  setBind(slotEl, 'th-total-elev', String(Math.round(totalElev)));
  setBind(slotEl, 'th-total-hrs', String(Math.round(totalHrs)));

  var listEl = slotEl.querySelector('#at-insp-trip-history-list');
  if (listEl) {
    var sorted = logs.slice().sort(function (a, b) {
      var ta = (b && (b.completedAt || b.endTs || b.startTs || b.date || 0)) || 0;
      var tb = (a && (a.completedAt || a.endTs || a.startTs || a.date || 0)) || 0;
      return ta - tb;
    });

    var cardsHtml = '<div class="th-full-grid">';
    for (var j = 0; j < sorted.length; j++) {
      var t = sorted[j];
      var tn = t.name || t.activity || t.locationName || 'Trip ' + (j + 1);
      var loc = t.locationName || t.location || t.region || '';
      var ts = t.completedAt || t.endTs || t.startTs || t.date;
      var td = '';
      if (ts) {
        try {
          var d = new Date(ts);
          if (!isNaN(d.getTime())) td = d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
        } catch (_) {}
      }
      var tKm = (typeof t.km === 'number') ? t.km : (typeof t.distanceKm === 'number' ? t.distanceKm : (typeof t.distance === 'number' ? t.distance : null));
      var tElev = (typeof t.elevationGain === 'number') ? t.elevationGain : (typeof t.elevation === 'number' ? t.elevation : null);
      var emoji = _activityEmoji(t.activity, j);

      var tiles = '';
      if (tKm !== null) tiles += '<div class="th-3d-tile"><span>📏</span><span>' + Math.round(tKm) + ' km</span></div>';
      if (tElev !== null) tiles += '<div class="th-3d-tile"><span>⛰️</span><span>' + Math.round(tElev) + ' m</span></div>';
      if (!tiles) tiles = '<div class="th-3d-tile"><span>✓</span><span>Completed</span></div>';

      cardsHtml +=
        '<div class="th-3d-card" data-th-idx="' + j + '" role="button" tabindex="0" aria-label="View details for ' + _esc(tn) + '">' +
          '<div class="th-3d-stage">' +
            '<div class="th-3d-glow" aria-hidden="true"></div>' +
            '<div class="th-3d-pedestal" aria-hidden="true"></div>' +
            '<span class="th-3d-emoji" aria-hidden="true">' + emoji + '</span>' +
            (td ? '<span class="th-3d-date">' + _esc(td) + '</span>' : '') +
          '</div>' +
          '<div class="th-3d-body">' +
            '<h4 class="th-3d-name">' + _esc(tn) + '</h4>' +
            (loc ? '<span class="th-3d-meta">📍 ' + _esc(loc) + '</span>' : '') +
          '</div>' +
          '<div class="th-3d-tiles">' + tiles + '</div>' +
          '<div class="th-3d-footer">' +
            '<span class="th-3d-status">Completed ✓</span>' +
            '<span class="th-3d-cta">View details →</span>' +
          '</div>' +
        '</div>';
    }
    cardsHtml += '</div>';
    listEl.innerHTML = cardsHtml;

    listEl.addEventListener('click', function (e) {
      var card = e.target.closest('.th-3d-card');
      if (!card) return;
      var idx = parseInt(card.getAttribute('data-th-idx'), 10);
      if (!isNaN(idx) && sorted[idx]) {
        _openDetail(sorted[idx]);
      }
    });
  }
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
