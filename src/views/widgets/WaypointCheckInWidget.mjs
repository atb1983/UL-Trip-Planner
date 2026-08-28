/**
 * WaypointCheckInWidget.mjs — Interactive Waypoint Fast Check-In widget.
 * =======================================================================
 * Belongs to the Map plugin and complies with BaseWidget chrome & contracts.
 *
 * Displays:
 *   - BaseWidget header with emoji, auto-translated title, and live pace badge
 *   - Collapsible mini-preview for collapsed/overview state ([data-widget-state="mini"])
 *   - Route waypoint timeline checklist with elevation, distance, and ETA
 *   - Single-tap "CHECK IN NOW" button recording timestamp and pace delta vs. plan
 *   - Dynamic pace delta (+/- min ahead or behind schedule)
 *   - Battery-saving offline storage & emergency ETA recalculation
 *
 * Mount contract:
 *   window.mountWaypointCheckInWidget(slotEl, props)
 *   window.unmountWaypointCheckInWidget(slotEl)
 *   window.refreshWaypointCheckInWidget(slotEl, data)
 *
 * ESM module (PR-R4.5 Slice 1) with window bridge attachments.
 */

'use strict';

var WCI_CSS = ''
  + '.waypoint-checkin-widget{font-family:Inter,-apple-system,BlinkMacSystemFont,system-ui,sans-serif;color:var(--text-primary,#f8fafc);}'
  + '.wci-mini-preview{display:none;align-items:center;justify-content:space-between;gap:8px;padding:6px 4px;font-size:11px;font-family:var(--font-mono,monospace);}'
  + '.wci-mini-capsule{display:flex;align-items:center;gap:5px;background:rgba(255,255,255,0.04);padding:3px 8px;border-radius:var(--radius-sm,6px);border:1px solid var(--border-subtle,rgba(255,255,255,0.08));}'
  + '[data-widget-state="mini"] .wci-body{display:none!important;}'
  + '[data-widget-state="mini"] .wci-mini-preview{display:flex!important;}'
  + '.wci-body{display:flex;flex-direction:column;gap:10px;margin-top:4px;}'
  + '.wci-pace-hero{display:flex;align-items:center;justify-content:space-between;background:linear-gradient(135deg,rgba(16,185,129,0.12) 0%,rgba(15,23,42,0.6) 100%);border:1px solid rgba(16,185,129,0.3);border-radius:var(--radius-md,8px);padding:10px 12px;gap:10px;}'
  + '.wci-pace-val{font-family:var(--font-display,Sora,sans-serif);font-size:16px;font-weight:900;color:var(--success,#10b981);}'
  + '.wci-timeline-list{display:flex;flex-direction:column;gap:6px;position:relative;}'
  + '.wci-item{background:rgba(15,23,42,0.5);border:1px solid var(--border-subtle,rgba(255,255,255,0.08));border-radius:var(--radius-sm,6px);padding:8px 10px;display:flex;align-items:center;justify-content:space-between;gap:10px;transition:all 0.15s ease;}'
  + '.wci-item.passed{border-color:rgba(16,185,129,0.35);background:rgba(16,185,129,0.04);}'
  + '.wci-item.current{border:1.5px solid var(--accent,#06b6d4);background:rgba(6,182,212,0.08);box-shadow:0 0 12px rgba(6,182,212,0.15);}'
  + '.wci-item.upcoming{opacity:0.75;}'
  + '.wci-left{display:flex;align-items:center;gap:10px;min-width:0;}'
  + '.wci-step-dot{width:22px;height:22px;border-radius:50%;display:flex;align-items:center;justify-content:center;font-size:10px;font-weight:800;background:rgba(255,255,255,0.06);border:1px solid var(--border-subtle,rgba(255,255,255,0.1));flex-shrink:0;}'
  + '.wci-item.passed .wci-step-dot{background:var(--success,#10b981);color:#000;border-color:var(--success,#10b981);}'
  + '.wci-item.current .wci-step-dot{background:var(--accent,#06b6d4);color:#000;border-color:var(--accent,#06b6d4);box-shadow:0 0 8px var(--accent,#06b6d4);}'
  + '.wci-info{display:flex;flex-direction:column;gap:2px;min-width:0;}'
  + '.wci-name{font-size:12px;font-weight:800;color:var(--text-primary,#f8fafc);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}'
  + '.wci-meta{font-size:9.5px;color:var(--text-secondary,#94a3b8);display:flex;align-items:center;gap:6px;font-family:var(--font-mono,monospace);}'
  + '.wci-right{display:flex;align-items:center;gap:8px;flex-shrink:0;}'
  + '.wci-check-btn{flex-shrink:0;}'
  + '.wci-time-tag{font-size:10px;font-family:var(--font-mono,monospace);font-weight:800;color:var(--success,#10b981);background:rgba(16,185,129,0.12);padding:2px 6px;border-radius:4px;}';

var DEFAULT_WAYPOINTS = [
  { id: 'wp1', name: 'Trailhead Gate', elev: '1,420m', dist: '0.0 km', eta: '06:30 AM', checkedIn: true, checkTime: '06:28 AM', delta: '-2m' },
  { id: 'wp2', name: 'Emerald Creek Crossing', elev: '1,890m', dist: '4.8 km', eta: '08:45 AM', checkedIn: true, checkTime: '08:35 AM', delta: '-10m' },
  { id: 'wp3', name: 'High Sierra Pass', elev: '3,240m', dist: '11.5 km', eta: '12:30 PM', checkedIn: false, isCurrent: true, delta: 'On Track' },
  { id: 'wp4', name: 'Glacier Basin Camp', elev: '2,850m', dist: '18.2 km', eta: '16:45 PM', checkedIn: false }
];

function _esc(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;')
    .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

// ── PR-TF.9: real pace from waypoint check-ins (no fabricated demo data) ──
function _loadCheckins(routeKey) {
  if (typeof window === 'undefined' || !window.WaypointCheckins) return [];
  try {
    return window.WaypointCheckins.loadCheckins(window.localStorage, routeKey);
  } catch (_) {
    return [];
  }
}

function _paceFor(routeKey, opts) {
  var checkins = _loadCheckins(routeKey);
  if (typeof window === 'undefined' || !window.WaypointCheckins) {
    return { ok: false };
  }
  return window.WaypointCheckins.paceSummary(checkins, opts || {});
}

/** Human hero text: "5 Min Ahead of Schedule" / "3 Min Behind Schedule" / neutral. */
function _heroText(pace) {
  if (pace && pace.ok) {
    var a = Math.abs(pace.minutesAhead);
    return pace.minutesAhead >= 0
      ? '⏱️ ' + a + ' Min Ahead of Schedule'
      : '⏱️ ' + a + ' Min Behind Schedule';
  }
  return '⏱️ Pace — check in twice to track';
}

/** Compact header meta: "+5 MIN PACE" / "−3 MIN PACE" / "— MIN PACE". */
function _paceMeta(pace) {
  if (pace && pace.ok) {
    var a = Math.abs(pace.minutesAhead);
    return (pace.minutesAhead >= 0 ? '+' : '−') + a + ' MIN PACE';
  }
  return '— MIN PACE';
}

/** Mini-preview capsule: "5m ahead" / "3m behind" / "—". */
function _miniPace(pace) {
  if (pace && pace.ok) {
    return pace.minutesAhead >= 0
      ? pace.minutesAhead + 'm ahead'
      : Math.abs(pace.minutesAhead) + 'm behind';
  }
  return '—';
}

function _renderHeader(pace) {
  var meta = '<span class="w-meta accent">' + _esc(_paceMeta(pace)) + '</span>';
  if (typeof window !== 'undefined' && window.BaseWidget &&
      typeof window.BaseWidget.header === 'function') {
    return window.BaseWidget.header('📍', 'Waypoint Fast Check-In', meta, {
      titleId: 'waypoint-checkin-title',
      i18nKey: 'widget.title.waypointCheckin'
    });
  }
  return '<div class="w-h"><span class="w-emoji" aria-hidden="true">📍</span><span class="w-title" id="waypoint-checkin-title">Waypoint Fast Check-In</span>' + meta + '</div>';
}

function _renderMiniPreview(currentWp, pace) {
  var wp = currentWp || DEFAULT_WAYPOINTS[2];
  return '<div class="wci-mini-preview" aria-hidden="true">'
    + '<div class="wci-mini-capsule"><span style="color:#06b6d4;">📍 Next:</span> <strong>' + _esc(wp.name) + '</strong> (' + _esc(wp.dist) + ')</div>'
    + '<div class="wci-mini-capsule"><span style="color:#10b981;">Pace:</span> <strong>' + _esc(_miniPace(pace)) + '</strong></div>'
    + '</div>';
}

function _renderBody(waypoints, pace) {
  var list = waypoints || DEFAULT_WAYPOINTS;
  var currentWp = list.find(function (w) { return w.isCurrent; }) || list[2];

  var html = '<div class="wci-body">'
    + '<!-- Real-Time Pace Performance Hero -->'
    + '<div class="wci-pace-hero">'
    + '  <div>'
    + '    <div style="font-size:9px;font-weight:800;color:var(--success,#10b981);text-transform:uppercase;letter-spacing:0.5px;">Live Trail Pace vs Plan</div>'
    + '    <div class="wci-pace-val">' + _esc(_heroText(pace)) + '</div>'
    + '  </div>'
    + '  <span class="card-badge green" style="font-size:9px;">BATTERY OPTIMIZED</span>'
    + '</div>'
    + '<!-- Route Waypoint Timeline -->'
    + '<div class="wci-timeline-list" id="wci-list">';

  list.forEach(function (w, idx) {
    var stateCls = w.checkedIn ? 'passed' : (w.isCurrent ? 'current' : 'upcoming');
    var dotContent = w.checkedIn ? '✓' : String(idx + 1);

    html += '<div class="wci-item ' + stateCls + '" data-id="' + w.id + '">'
      + '  <div class="wci-left">'
      + '    <div class="wci-step-dot">' + dotContent + '</div>'
      + '    <div class="wci-info">'
      + '      <div class="wci-name">' + _esc(w.name) + '</div>'
      + '      <div class="wci-meta"><span>⛰️ ' + _esc(w.elev) + '</span> · <span>📍 ' + _esc(w.dist) + '</span> · <span>ETA ' + _esc(w.eta) + '</span></div>'
      + '    </div>'
      + '  </div>'
      + '  <div class="wci-right">';

    if (w.checkedIn) {
      html += '<span class="wci-time-tag">✓ ' + _esc(w.checkTime) + ' (' + _esc(w.delta) + ')</span>';
    } else if (w.isCurrent) {
      html += '<button type="button" class="ul-cta ul-cta--primary ul-cta--sm wci-check-btn" data-wp-id="' + w.id + '"><span aria-hidden="true">⚡</span> Check-In</button>';
    } else {
      html += '<span style="font-size:10px;color:var(--text-tertiary,#64748b);font-family:var(--font-mono,monospace);">' + _esc(w.eta) + '</span>';
    }

    html += '  </div></div>';
  });

  html += '</div></div>';
  return html;
}

function mountWaypointCheckInWidget(slotEl, props) {
  if (!slotEl) return;
  props = props || {};
  var waypoints = props.waypoints ? JSON.parse(JSON.stringify(props.waypoints)) : JSON.parse(JSON.stringify(DEFAULT_WAYPOINTS));
  var routeKey = props.routeKey || 'default';
  var pace = _paceFor(routeKey, {
    totalKm: props.totalKm,
    elevPts: props.elevPts,
    baseKph: props.baseKph
  });

  var headerHtml = _renderHeader(pace);
  var miniHtml = _renderMiniPreview(waypoints.find(function (w) { return w.isCurrent; }), pace);
  var bodyHtml = _renderBody(waypoints, pace);

  var fullHtml = '<style>' + WCI_CSS + '</style>';
  if (typeof window !== 'undefined' && window.BaseWidget &&
      typeof window.BaseWidget.container === 'function') {
    fullHtml += window.BaseWidget.container(headerHtml + miniHtml + bodyHtml, 'waypoint-checkin-widget', {
      labelledBy: 'waypoint-checkin-title'
    });
  } else {
    fullHtml += '<div class="widget waypoint-checkin-widget" role="region" aria-labelledby="waypoint-checkin-title">'
      + headerHtml + miniHtml + bodyHtml + '</div>';
  }

  slotEl.innerHTML = fullHtml;

  // PR-TF.9: persist the check-in (timestamp + waypoint coords when real)
  // so the pace hero reflects actual on-trail data, not a hardcoded demo.
  var recordCheckIn = function (wpId) {
    var targetIdx = waypoints.findIndex(function (w) { return w.id === wpId; });
    if (targetIdx < 0) return;
    var wp = waypoints[targetIdx];
    var rec = { wpId: wpId, routeKey: routeKey, timestamp: Date.now() };
    if (wp && typeof wp.lat === 'number' && isFinite(wp.lat)
        && typeof wp.lon === 'number' && isFinite(wp.lon)) {
      rec.lat = wp.lat;
      rec.lon = wp.lon;
    }
    if (typeof window !== 'undefined' && window.WaypointCheckins) {
      try {
        var list = window.WaypointCheckins.loadCheckins(window.localStorage, routeKey);
        list = window.WaypointCheckins.recordCheckin(list, rec);
        window.WaypointCheckins.saveCheckins(list, window.localStorage);
      } catch (_) { /* non-fatal — pace just stays neutral */ }
    }
    return targetIdx;
  };

  // Refresh the pace hero in place after a check-in (kept outside the list
  // re-render below, which only touches #wci-list).
  var refreshPaceHero = function () {
    var p = _paceFor(routeKey, { totalKm: props.totalKm, elevPts: props.elevPts, baseKph: props.baseKph });
    var val = slotEl.querySelector ? slotEl.querySelector('.wci-pace-val') : null;
    if (val) val.textContent = _heroText(p);
    var mini = slotEl.querySelector ? slotEl.querySelector('.wci-mini-capsule strong') : null;
    if (mini) mini.textContent = _miniPace(p);
  };

  var bindButtons = function () {
    var checkBtns = slotEl.querySelectorAll('.wci-check-btn');
    checkBtns.forEach(function (btn) {
      btn.addEventListener('click', function () {
        var wpId = btn.getAttribute('data-wp-id');
        var now = new Date();
        var timeStr = now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

        var targetIdx = recordCheckIn(wpId);
        if (targetIdx >= 0) {
          waypoints[targetIdx].checkedIn = true;
          waypoints[targetIdx].checkTime = timeStr;
          waypoints[targetIdx].delta = '✓';
          waypoints[targetIdx].isCurrent = false;

          if (targetIdx + 1 < waypoints.length) {
            waypoints[targetIdx + 1].isCurrent = true;
          }
        }

        // Re-render body list
        var listContainer = slotEl.querySelector('#wci-list');
        if (listContainer) {
          var dummyWrap = document.createElement('div');
          dummyWrap.innerHTML = _renderBody(waypoints, _paceFor(routeKey, { totalKm: props.totalKm, elevPts: props.elevPts, baseKph: props.baseKph }));
          var newList = dummyWrap.querySelector('#wci-list');
          if (newList) {
            listContainer.innerHTML = newList.innerHTML;
            bindButtons();
          }
        }
        refreshPaceHero();
      });
    });
  };

  bindButtons();
}

function unmountWaypointCheckInWidget(slotEl) {
  if (slotEl) slotEl.innerHTML = '';
}

function refreshWaypointCheckInWidget(slotEl, data) {
  if (!slotEl) return;
  mountWaypointCheckInWidget(slotEl, { waypoints: data });
}

if (typeof window !== 'undefined') {
  window.mountWaypointCheckInWidget = mountWaypointCheckInWidget;
  window.unmountWaypointCheckInWidget = unmountWaypointCheckInWidget;
  window.refreshWaypointCheckInWidget = refreshWaypointCheckInWidget;

  if (window.WidgetRegistry && typeof window.WidgetRegistry.register === 'function') {
    window.WidgetRegistry.register('WaypointCheckIn', {
      mount: mountWaypointCheckInWidget,
      unmount: unmountWaypointCheckInWidget,
      refresh: refreshWaypointCheckInWidget
    });
  }
}

export {
  mountWaypointCheckInWidget,
  unmountWaypointCheckInWidget,
  refreshWaypointCheckInWidget
};
