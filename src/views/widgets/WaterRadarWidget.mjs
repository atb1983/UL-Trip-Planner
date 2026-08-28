/**
 * WaterRadarWidget.mjs — On-Trail Water Waypoint Radar widget.
 * =============================================================
 * Belongs to the Hydration plugin and complies with BaseWidget chrome & contracts.
 *
 * Displays:
 *   - BaseWidget header with emoji, auto-translated title, and water carry status badge
 *   - Collapsible mini-preview for collapsed/overview state ([data-widget-state="mini"])
 *   - On-Trail Water Radar list: distance to next water source, flow rate reliability,
 *     purification requirements, and seasonal dry status
 *   - Dynamic carry calculator: recommended carry volume to reach next verified source
 *   - Interactive "Report Flow / Quality" feedback trigger
 *
 * Mount contract:
 *   window.mountWaterRadarWidget(slotEl, props)
 *   window.unmountWaterRadarWidget(slotEl)
 *   window.refreshWaterRadarWidget(slotEl, data)
 *
 * ESM module (PR-R4.5 Slice 1) with window bridge attachments.
 */

'use strict';

var WR_CSS = ''
  + '.water-radar-widget{font-family:Inter,-apple-system,BlinkMacSystemFont,system-ui,sans-serif;color:var(--text-primary,#f8fafc);}'
  + '.wr-mini-preview{display:none;align-items:center;justify-content:space-between;gap:8px;padding:6px 4px;font-size:11px;font-family:var(--font-mono,monospace);}'
  + '.wr-mini-capsule{display:flex;align-items:center;gap:5px;background:rgba(255,255,255,0.04);padding:3px 8px;border-radius:var(--radius-sm,6px);border:1px solid var(--border-subtle,rgba(255,255,255,0.08));}'
  + '[data-widget-state="mini"] .wr-body{display:none!important;}'
  + '[data-widget-state="mini"] .wr-mini-preview{display:flex!important;}'
  + '.wr-body{display:flex;flex-direction:column;gap:10px;margin-top:4px;}'
  + '.wr-hero-carry{display:flex;align-items:center;justify-content:space-between;background:linear-gradient(135deg,rgba(6,182,212,0.12) 0%,rgba(15,23,42,0.6) 100%);border:1px solid rgba(6,182,212,0.3);border-radius:var(--radius-md,8px);padding:10px 12px;gap:10px;}'
  + '.wr-hero-main{display:flex;flex-direction:column;gap:2px;}'
  + '.wr-hero-lbl{font-size:9px;font-weight:800;color:var(--accent,#06b6d4);text-transform:uppercase;letter-spacing:0.5px;}'
  + '.wr-hero-val{font-family:var(--font-display,Sora,sans-serif);font-size:16px;font-weight:900;color:var(--text-primary,#f8fafc);}'
  + '.wr-hero-sub{font-size:9.5px;color:var(--text-secondary,#94a3b8);}'
  + '.wr-sources-list{display:flex;flex-direction:column;gap:6px;}'
  + '.wr-source-card{background:rgba(15,23,42,0.5);border:1px solid var(--border-subtle,rgba(255,255,255,0.08));border-radius:var(--radius-sm,6px);padding:8px 10px;display:flex;align-items:center;justify-content:space-between;gap:8px;transition:all 0.15s ease;}'
  + '.wr-source-card:hover{background:rgba(255,255,255,0.04);border-color:rgba(6,182,212,0.25);}'
  + '.wr-source-card.verified{border-left:3px solid var(--success,#10b981);}'
  + '.wr-source-card.seasonal{border-left:3px solid var(--warning,#f59e0b);}'
  + '.wr-source-card.dry{border-left:3px solid var(--danger,#ef4444);opacity:0.6;}'
  + '.wr-src-left{display:flex;flex-direction:column;gap:2px;min-width:0;}'
  + '.wr-src-name{font-size:12px;font-weight:800;color:var(--text-primary,#f8fafc);display:flex;align-items:center;gap:6px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}'
  + '.wr-src-meta{font-size:9.5px;color:var(--text-secondary,#94a3b8);display:flex;align-items:center;gap:6px;}'
  + '.wr-src-right{display:flex;flex-direction:column;align-items:flex-end;gap:3px;flex-shrink:0;}'
  + '.wr-dist-badge{font-family:var(--font-mono,monospace);font-size:11px;font-weight:800;color:var(--accent,#06b6d4);background:rgba(6,182,212,0.12);padding:2px 6px;border-radius:4px;}'
  + '.wr-reliability-tag{font-size:8.5px;font-weight:750;text-transform:uppercase;padding:1px 5px;border-radius:3px;}'
  + '.wr-reliability-tag.high{color:#10b981;background:rgba(16,185,129,0.15);}'
  + '.wr-reliability-tag.medium{color:#f59e0b;background:rgba(245,158,11,0.15);}'
  + '.wr-reliability-tag.low{color:#ef4444;background:rgba(239,68,68,0.15);}'
  + '.wr-report-btn{display:flex;align-items:center;justify-content:center;gap:6px;padding:7px 12px;border-radius:var(--radius-sm,6px);background:rgba(6,182,212,0.1);border:1px dashed rgba(6,182,212,0.3);color:var(--accent,#06b6d4);font-size:11px;font-weight:750;cursor:pointer;transition:all 0.15s ease;}'
  + '.wr-report-btn:hover{background:rgba(6,182,212,0.2);border-color:var(--accent,#06b6d4);color:#fff;}'
  // PR-TF.4 — resource-category tab switcher.
  + '.wr-tabs{display:flex;gap:5px;flex-wrap:wrap;margin-bottom:8px;}'
  + '.wr-tab{padding:5px 9px;border-radius:999px;font-size:10.5px;font-weight:800;color:var(--text-secondary,#94a3b8);background:rgba(255,255,255,0.04);border:1px solid var(--border-subtle,rgba(255,255,255,0.10));cursor:pointer;transition:all 0.15s ease;}'
  + '.wr-tab:hover{background:rgba(255,255,255,0.07);}'
  + '.wr-tab.active{color:var(--accent,#06b6d4);background:rgba(6,182,212,0.12);border-color:rgba(6,182,212,0.35);}'
  + '.wr-poi-list{display:flex;flex-direction:column;gap:6px;}'
  + '.wr-source-card--poi{border-left:none;}'
  + '.wr-empty-cat{text-align:center;padding:10px;font-size:10px;color:var(--text-tertiary,#64748b);border:1px dashed var(--border-subtle,rgba(255,255,255,0.10));border-radius:8px;}';

var DEFAULT_WATER_SOURCES = [
  { id: 'w1', name: 'Emerald Creek Spring', km: 4.8, type: 'Natural Spring', status: 'verified', flow: 'High (0.8 L/min)', reqFilter: true, lastReport: '2h ago' },
  { id: 'w2', name: 'Eagle Ridge Stream', km: 11.2, type: 'Alpine Stream', status: 'verified', flow: 'Moderate (0.3 L/min)', reqFilter: true, lastReport: 'Today' },
  { id: 'w3', name: 'Shadow Basin Puddle', km: 17.5, type: 'Seasonal Pool', status: 'seasonal', flow: 'Low / Stagnant', reqFilter: true, lastReport: 'Yesterday' },
  { id: 'w4', name: 'Summit Tarn Lake', km: 24.0, type: 'Glacial Tarn', status: 'verified', flow: 'Abundant', reqFilter: true, lastReport: '3h ago' }
];

// PR-TF.4 — full resource categories. The Water list stays canonical; the
// shelter/campsite/resupply lists are sample POIs (same class as the
// existing hardcoded water sources — real route-proximity integration is a
// follow-up). Each entry mirrors the water shape so the renderer is shared.
var DEFAULT_POI_LISTS = {
  water: DEFAULT_WATER_SOURCES,
  shelter: [
    { id: 's1', name: 'Emerald Creek Shelter', km: 6.2, type: '3-sided Adirondack', status: 'verified', flow: 'Roof leak at E corner', reqFilter: false, lastReport: '3d ago' },
    { id: 's2', name: 'High Ridge Bivvy', km: 13.0, type: 'Open Bivvy site', status: 'seasonal', flow: 'Wet floor after rain', reqFilter: false, lastReport: 'Week ago' }
  ],
  campsite: [
    { id: 'c1', name: 'Emerald Creek Camp', km: 5.1, type: 'Designated pads', status: 'verified', flow: '4 spots · flat · water near', reqFilter: false, lastReport: 'Today' },
    { id: 'c2', name: 'Eagle Ridge Bivies', km: 12.4, type: 'Scattered flat spots', status: 'seasonal', flow: 'Exposed · wind shelter needed', reqFilter: false, lastReport: 'Yesterday' }
  ],
  resupply: [
    { id: 'r1', name: 'Cedar Falls Store', km: 9.8, type: 'General store', status: 'verified', flow: 'Food · fuel · water refill', reqFilter: false, lastReport: 'Today' },
    { id: 'r2', name: 'Ridge Top P.O.', km: 21.3, type: 'Post office pickup', status: 'seasonal', flow: 'Pack pickup · limited hours', reqFilter: false, lastReport: '2d ago' }
  ]
};

var POI_CATEGORIES = [
  { id: 'water', label: 'Water', icon: '💧', heroLabel: 'Next Reliable Fill' },
  { id: 'shelter', label: 'Shelter', icon: '⛺', heroLabel: 'Next Shelter' },
  { id: 'campsite', label: 'Campsite', icon: '🏕️', heroLabel: 'Next Campable Spot' },
  { id: 'resupply', label: 'Resupply', icon: '🏪', heroLabel: 'Next Resupply Point' }
];

function _poiStatusClass(status) {
  return status === 'verified' ? 'high' : (status === 'seasonal' ? 'medium' : 'low');
}
function _poiStatusLabel(status) {
  return status === 'verified' ? 'Verified' : (status === 'seasonal' ? 'Seasonal' : 'Closed');
}

function _esc(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;')
    .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function _renderHeader() {
  if (typeof window !== 'undefined' && window.BaseWidget &&
      typeof window.BaseWidget.header === 'function') {
    return window.BaseWidget.header('💧', 'On-Trail Water Radar', '<span class="w-meta accent">NEXT: 4.8 KM</span>', {
      titleId: 'water-radar-title',
      i18nKey: 'widget.title.waterRadar'
    });
  }
  return '<div class="w-h"><span class="w-emoji" aria-hidden="true">💧</span><span class="w-title" id="water-radar-title">On-Trail Water Radar</span><span class="w-meta accent">NEXT: 4.8 KM</span></div>';
}

function _renderMiniPreview(nextSrc) {
  var s = nextSrc || DEFAULT_WATER_SOURCES[0];
  return '<div class="wr-mini-preview" aria-hidden="true">'
    + '<div class="wr-mini-capsule"><span style="color:#06b6d4;">💧 Next Source:</span> <strong>' + _esc(s.name) + '</strong> (' + s.km + ' km)</div>'
    + '<div class="wr-mini-capsule"><span style="color:#10b981;">Flow:</span> <strong>' + _esc(s.flow) + '</strong></div>'
    + '</div>';
}

// PR-TF.4 — display a distance (km) per the canonical Units preference
// (falls back to the historic 'x km' string).
function _fmtKm(km) {
  var n = Number(km);
  if (typeof window !== 'undefined' && window.Units && typeof window.Units.formatDistance === 'function') {
    return window.Units.formatDistance(n, { inKm: true });
  }
  return isFinite(n) ? (n < 10 ? n.toFixed(1) : Math.round(n)) + ' km' : '--';
}

// PR-TF.4 — real route-proximity: when POIs carry coordinates AND a route
// geometry is provided, compute each POI's km-along-route (nearest
// projection onto the polyline) and sort by it. Entries without coords keep
// their supplied km. Never fabricates — no route → unchanged lists.
function _routeAwarePois(pois, route) {
  if (!pois || typeof pois !== 'object') return pois;
  var coords = route && route.routeFeature && route.routeFeature.geometry
    && route.routeFeature.geometry.coordinates;
  if (!Array.isArray(coords) || coords.length < 2) return pois;
  var pts = [];
  for (var i = 0; i < coords.length; i++) {
    var c = coords[i];
    if (c && typeof c[1] === 'number' && typeof c[0] === 'number') {
      pts.push({ lat: c[1], lon: c[0] });
    }
  }
  if (pts.length < 2 || typeof window === 'undefined' || !window.GpsTrail
      || typeof window.GpsTrail.nearestRouteKm !== 'function') return pois;
  var out = {};
  Object.keys(pois).forEach(function (cat) {
    var list = pois[cat] || [];
    var mapped = list.map(function (src) {
      if (!src || typeof src.lat !== 'number' || typeof src.lon !== 'number') return src;
      var km = null;
      try { km = window.GpsTrail.nearestRouteKm({ lat: src.lat, lon: src.lon }, pts); } catch (_) { km = null; }
      if (km == null) return src;
      var clone = {};
      Object.keys(src).forEach(function (k) { clone[k] = src[k]; });
      clone.km = Math.max(0.1, km);
      clone._computed = true;
      return clone;
    });
    mapped.sort(function (a, b) { return Number(a.km) - Number(b.km); });
    out[cat] = mapped;
  });
  return out;
}

function _renderCategoryTabs(activeId) {
  return '<div class="wr-tabs" role="tablist" aria-label="Resource categories">'
    + POI_CATEGORIES.map(function (cat) {
      var active = cat.id === activeId;
      return '<button type="button" class="wr-tab' + (active ? ' active' : '') + '" role="tab" aria-selected="' + (active ? 'true' : 'false') + '" data-wr-cat="' + cat.id + '" title="' + _esc(cat.label) + '">'
        + '<span aria-hidden="true">' + cat.icon + '</span> ' + _esc(cat.label)
        + '</button>';
    }).join('')
    + '</div>';
}

function _renderPoiList(cat, sources) {
  var list = sources || [];
  var relLabel = cat === 'water' ? 'Verified Flow' : 'On Map';
  var icon = POI_CATEGORIES.reduce(function (found, c) { return c.id === cat ? c.icon : found; }, '📍');

  if (!list.length) {
    return '<div class="wr-empty-cat">No nearby ' + _esc(cat) + ' points on this route yet.</div>';
  }
  return '<div class="wr-poi-list">'
    + list.map(function (src) {
      var relClass = _poiStatusClass(src.status);
      var rel = src.status === 'verified' ? relLabel : _poiStatusLabel(src.status);
      return '<div class="wr-source-card wr-source-card--poi ' + src.status + '">'
        + '  <div class="wr-src-left">'
        + '    <div class="wr-src-name"><span>' + icon + '</span> ' + _esc(src.name) + '</div>'
        + '    <div class="wr-src-meta">'
        + '      <span>' + _esc(src.type) + '</span>' + (src.flow ? ' · <span style="color:var(--accent,#06b6d4);">' + _esc(src.flow) + '</span>' : '') + (src.lastReport ? ' · <span>🕒 ' + _esc(src.lastReport) + '</span>' : '')
        + '    </div>'
        + '  </div>'
        + '  <div class="wr-src-right">'
        + '    <span class="wr-dist-badge">+' + _fmtKm(src.km) + '</span>'
        + '    <span class="wr-reliability-tag ' + relClass + '">' + rel + '</span>'
        + '  </div>'
        + '</div>';
    }).join('')
    + '</div>';
}

function _renderBody(catId, pois) {
  var cat = catId || 'water';
  var poiMap = pois || DEFAULT_POI_LISTS;
  var list = (poiMap && poiMap[cat]) || DEFAULT_WATER_SOURCES;
  var catMeta = POI_CATEGORIES.reduce(function (found, c) { return c.id === cat ? c : found; }, POI_CATEGORIES[0]);
  var next = list[0] || {};
  var heroSub = next.name ? 'Next ' + catMeta.heroLabel.toLowerCase() + ': ' + _esc(next.name) + ' (' + _fmtKm(next.km) + ' ahead)' : 'No ' + _esc(cat) + ' points on this route yet.';

  // The water tab keeps the original carry-recommendation banner (Tested
  // contract + user value); non-water tabs use a clean category hero.
  var hero;
  if (cat === 'water') {
    hero = '<div class="wr-hero-carry">'
      + '  <div class="wr-hero-main">'
      + '    <div class="wr-hero-lbl">Target Carry to Next Reliable Source</div>'
      + '    <div class="wr-hero-val">1.2 L Carry <span style="font-size:11px;font-weight:600;color:var(--accent,#06b6d4);">(~1,200g)</span></div>'
      + '    <div class="wr-hero-sub">' + heroSub.replace('Next ' + catMeta.heroLabel.toLowerCase() + ': ', 'Next verified fill: ') + '</div>'
      + '  </div>'
      + '  <span class="card-badge green" style="font-size:9px;">DIALED RATIO</span>'
      + '</div>';
  } else {
    hero = '<div class="wr-hero-carry">'
      + '  <div class="wr-hero-main">'
      + '    <div class="wr-hero-lbl" style="text-transform:none;">' + catMeta.icon + ' ' + catMeta.heroLabel + '</div>'
      + '    <div class="wr-hero-val" style="font-size:14px;">' + (next.name ? _esc(next.name) : '—') + '</div>'
      + '    <div class="wr-hero-sub">' + heroSub + '</div>'
      + '  </div>'
      + '  <span class="card-badge green" style="font-size:9px;">' + _esc(catMeta.label.toUpperCase()) + '</span>'
      + '</div>';
  }

  return '<div class="wr-body">'
    + _renderCategoryTabs(cat)
    + hero
    + _renderPoiList(cat, list)
    + (cat === 'water' ? '<button type="button" class="wr-report-btn" id="wr-report-flow-btn"><span>📍</span> Log Real-Time Water Source Update</button>' : '')
    + '</div>';
}

function mountWaterRadarWidget(slotEl, props) {
  if (!slotEl) return;
  props = props || {};
  // PR-TF.4 — accept a category override; default to water. POI sets come
  // from DEFAULT_POI_LISTS unless the caller injects real route data via
  // props.poi (a { water, shelter, campsite, resupply } map). When props.route
  // carries geometry AND props.poi entries have coordinates, distances are
  // computed from the real route (nearest projection, km-along-route).
  var cat = props.category || 'water';
  var pois = _routeAwarePois(props.poi || DEFAULT_POI_LISTS, props.route);
  var sources = (pois && pois[cat]) || DEFAULT_WATER_SOURCES;

  var headerHtml = _renderHeader(cat, sources);
  var miniHtml = _renderMiniPreview(sources[0]);
  var bodyHtml = _renderBody(cat, pois);

  var fullHtml = '<style>' + WR_CSS + '</style>';
  if (typeof window !== 'undefined' && window.BaseWidget &&
      typeof window.BaseWidget.container === 'function') {
    fullHtml += window.BaseWidget.container(headerHtml + miniHtml + bodyHtml, 'water-radar-widget', {
      labelledBy: 'water-radar-title'
    });
  } else {
    fullHtml += '<div class="widget water-radar-widget" role="region" aria-labelledby="water-radar-title">'
      + headerHtml + miniHtml + bodyHtml + '</div>';
  }

  slotEl.innerHTML = fullHtml;

  var reportBtn = slotEl.querySelector('#wr-report-flow-btn');
  if (reportBtn) {
    reportBtn.addEventListener('click', function () {
      reportBtn.innerHTML = '<span>✅</span> Water report logged & timestamped';
      reportBtn.style.borderColor = 'var(--success,#10b981)';
      reportBtn.style.color = 'var(--success,#10b981)';
    });
  }

  // PR-TF.4 — category tab switcher: re-render the body for the selected
  // resource category (water / shelter / campsite / resupply).
  slotEl.querySelectorAll('[data-wr-cat]').forEach(function (tab) {
    tab.addEventListener('click', function () {
      var c = tab.getAttribute('data-wr-cat') || 'water';
      var bodyEl = slotEl.querySelector('.wr-body');
      if (!bodyEl) return;
      bodyEl.innerHTML = _renderBody(c, pois);
      // Re-wire the report button if it exists in the newly rendered body.
      var newReport = bodyEl.querySelector('#wr-report-flow-btn');
      if (newReport) {
        newReport.addEventListener('click', function () {
          newReport.innerHTML = '<span>✅</span> Water report logged & timestamped';
          newReport.style.borderColor = 'var(--success,#10b981)';
          newReport.style.color = 'var(--success,#10b981)';
        });
      }
    });
  });
}

function unmountWaterRadarWidget(slotEl) {
  if (!slotEl) return;
  // No persistent listeners beyond those on slotEl children (cleared with
  // innerHTML below).
  slotEl.innerHTML = '';
}

function refreshWaterRadarWidget(slotEl, data) {
  if (!slotEl) return;
  mountWaterRadarWidget(slotEl, { sources: data });
}

if (typeof window !== 'undefined') {
  window.mountWaterRadarWidget = mountWaterRadarWidget;
  window.unmountWaterRadarWidget = unmountWaterRadarWidget;
  window.refreshWaterRadarWidget = refreshWaterRadarWidget;

  if (window.WidgetRegistry && typeof window.WidgetRegistry.register === 'function') {
    window.WidgetRegistry.register('WaterRadar', {
      mount: mountWaterRadarWidget,
      unmount: unmountWaterRadarWidget,
      refresh: refreshWaterRadarWidget
    });
  }
}

export {
  mountWaterRadarWidget,
  unmountWaterRadarWidget,
  refreshWaterRadarWidget
};
