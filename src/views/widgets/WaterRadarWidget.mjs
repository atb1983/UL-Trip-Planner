/**
 * WaterRadarWidget.mjs — On-Trail Water Waypoint Radar widget.
 * =============================================================
 * Belongs to the Hydration plugin and complies with BaseWidget chrome & contracts.
 *
 * Displays:
 *   - BaseWidget header with emoji, auto-translated title, and next-source meta
 *   - Collapsible mini-preview for collapsed/overview state ([data-widget-state="mini"])
 *   - On-Trail resource radar by category (water / shelter / campsite / resupply):
 *     every entry comes from the ACTIVE route's waypoints tagged with the
 *     matching point type (💧 water, 🛖 shelter, ⛺ camp, 🍽️ food) — never
 *     fabricated sample data. Distance is km-along-route (cumulative legs).
 *   - Water tab additionally accepts MANUAL entries (persisted to
 *     localStorage), so a source the user knows about but hasn't tagged on
 *     the map can still be tracked.
 *   - Dynamic carry recommendation for the next reliable water source
 *
 * Mount contract:
 *   window.mountWaterRadarWidget(slotEl, props)
 *   window.unmountWaterRadarWidget(slotEl)
 *   window.refreshWaterRadarWidget(slotEl, data)
 *
 * props:
 *   { waypoints?: [{lat,lon,name,pointType,customPointType}],  // explicit list wins
 *     route?: { routeFeature? },                               // (reserved: geometry)
 *     poi?: { water?: [...], shelter?: [...], ... },           // legacy injection
 *     category?: 'water'|'shelter'|'campsite'|'resupply' }
 *
 * When props.waypoints is absent the widget resolves the ACTIVE TRIP draft
 * (localStorage 'td_shell_designer_draft' → route.waypoints), so the Active
 * Trip / Dashboard slots show the trip's real water sources without the
 * view passing data down.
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
  + '.wr-manual-badge{font-family:var(--font-mono,monospace);font-size:9px;font-weight:800;color:var(--text-secondary,#94a3b8);background:rgba(255,255,255,0.06);padding:2px 6px;border-radius:4px;}'
  + '.wr-reliability-tag{font-size:8.5px;font-weight:750;text-transform:uppercase;padding:1px 5px;border-radius:3px;}'
  + '.wr-reliability-tag.high{color:#10b981;background:rgba(16,185,129,0.15);}'
  + '.wr-reliability-tag.medium{color:#f59e0b;background:rgba(245,158,11,0.15);}'
  + '.wr-reliability-tag.low{color:#ef4444;background:rgba(239,68,68,0.15);}'
  // Resource-category tab switcher.
  + '.wr-tabs{display:flex;gap:5px;flex-wrap:wrap;margin-bottom:8px;}'
  + '.wr-tab{margin:0;width:auto;height:auto;padding:5px 9px;border-radius:999px;font-size:10.5px;font-weight:800;color:var(--text-secondary,#94a3b8);background:rgba(255,255,255,0.04);border:1px solid var(--border-subtle,rgba(255,255,255,0.10));cursor:pointer;transition:all 0.15s ease;}'
  + '.wr-tab:hover{background:rgba(255,255,255,0.07);}'
  + '.wr-tab.active{color:var(--accent,#06b6d4);background:rgba(6,182,212,0.12);border-color:rgba(6,182,212,0.35);}'
  + '.wr-poi-list{display:flex;flex-direction:column;gap:6px;}'
  + '.wr-source-card--poi{border-left:none;}'
  + '.wr-empty-cat{text-align:center;padding:10px;font-size:10px;color:var(--text-tertiary,#64748b);border:1px dashed var(--border-subtle,rgba(255,255,255,0.10));border-radius:8px;}'
  // Manual water-source entry form.
  + '.wr-add-toggle{display:flex;align-items:center;justify-content:center;gap:6px;padding:7px 12px;border-radius:var(--radius-sm,6px);background:rgba(6,182,212,0.1);border:1px dashed rgba(6,182,212,0.3);color:var(--accent,#06b6d4);font-size:11px;font-weight:750;cursor:pointer;transition:all 0.15s ease;margin:0;width:auto;height:auto;}'
  + '.wr-add-toggle:hover{background:rgba(6,182,212,0.2);border-color:var(--accent,#06b6d4);color:#fff;}'
  + '.wr-add-form{display:flex;flex-direction:column;gap:7px;padding:9px 10px;border-radius:var(--radius-sm,6px);background:rgba(255,255,255,0.03);border:1px solid var(--border-subtle,rgba(255,255,255,0.10));}'
  + '.wr-add-form[hidden]{display:none;}'
  + '.wr-add-input{width:100%;box-sizing:border-box;margin:0;padding:7px 9px;border-radius:6px;border:1px solid var(--border-subtle,rgba(255,255,255,0.12));background:rgba(0,0,0,0.3);color:var(--text-primary,#f8fafc);font-size:11px;font-weight:600;font-family:inherit;}'
  + '.wr-add-input::placeholder{color:var(--text-tertiary,#64748b);font-weight:500;}'
  + '.wr-add-input:focus{outline:none;border-color:rgba(6,182,212,0.45);}'
  + '.wr-add-actions{display:flex;gap:6px;}'
  + '.wr-add-save,.wr-add-cancel{margin:0;width:auto;height:auto;padding:6px 12px;border-radius:6px;font-size:10.5px;font-weight:800;font-family:inherit;cursor:pointer;}'
  + '.wr-add-save{background:rgba(6,182,212,0.16);border:1px solid rgba(6,182,212,0.45);color:var(--accent,#06b6d4);}'
  + '.wr-add-cancel{background:transparent;border:1px solid var(--border-subtle,rgba(255,255,255,0.12));color:var(--text-secondary,#94a3b8);}'
  + '.wr-add-hint{font-size:9px;color:var(--text-tertiary,#64748b);}';

// Manual water sources are persisted per install (they're the user's own
// on-trail observations — survive refreshes and re-renders).
var WR_MANUAL_KEY = 'wr_water_manual_sources';
var TRIP_DRAFT_KEY = 'td_shell_designer_draft';

// PR-TF.4 — full resource categories. The Water list stays canonical; the
// shelter/campsite/resupply tabs map to the matching route waypoint types.
var POI_CATEGORIES = [
  { id: 'water', label: 'Water', icon: '💧', heroLabel: 'Next Reliable Fill' },
  { id: 'shelter', label: 'Shelter', icon: '⛺', heroLabel: 'Next Shelter' },
  { id: 'campsite', label: 'Campsite', icon: '🏕️', heroLabel: 'Next Campable Spot' },
  { id: 'resupply', label: 'Resupply', icon: '🏪', heroLabel: 'Next Resupply Point' }
];

// Route waypoint pointType (MapPanel POINT_TYPES vocabulary) → category id.
var CATEGORY_POINT_TYPES = {
  water: ['water'],
  shelter: ['shelter'],
  campsite: ['camp'],
  resupply: ['food']
};

var POINT_TYPE_LABELS = {
  water: 'Water supply',
  shelter: 'Shelter',
  camp: 'Campsite',
  food: 'Food / Resupply',
  landmark: 'Landmark',
  viewpoint: 'Viewpoint',
  summit: 'Summit',
  trailhead: 'Trailhead',
  hazard: 'Hazard'
};

function _pointTypeLabel(pt, wp) {
  if (POINT_TYPE_LABELS[pt]) return POINT_TYPE_LABELS[pt];
  if (wp && wp.customPointType && String(wp.customPointType).trim()) return String(wp.customPointType).trim();
  return pt || 'Waypoint';
}

function _poiStatusClass(status) {
  return status === 'verified' ? 'high' : (status === 'seasonal' ? 'medium' : 'low');
}
function _poiStatusLabel(status) {
  return status === 'verified' ? 'On Route' : (status === 'seasonal' ? 'Seasonal' : 'Closed');
}

function _esc(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;')
    .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function _haversineKm(lat1, lon1, lat2, lon2) {
  var R = 6371;
  var dLat = (lat2 - lat1) * Math.PI / 180;
  var dLon = (lon2 - lon1) * Math.PI / 180;
  var a = Math.sin(dLat / 2) * Math.sin(dLat / 2)
    + Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180)
    * Math.sin(dLon / 2) * Math.sin(dLon / 2);
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

// ── Data resolution ─────────────────────────────────────────────────
// The active route's waypoints: an explicit props.waypoints list wins;
// otherwise read the ACTIVE TRIP draft (td_shell_designer_draft →
// route.waypoints). Never fabricates — no route → empty list.
function _readTripWaypoints(props) {
  if (props && Array.isArray(props.waypoints)) return props.waypoints;
  if (typeof window === 'undefined' || !window.localStorage) return [];
  try {
    var raw = window.localStorage.getItem(TRIP_DRAFT_KEY);
    var draft = raw ? JSON.parse(raw) : null;
    if (draft && draft.route && Array.isArray(draft.route.waypoints)) return draft.route.waypoints;
    if (draft && Array.isArray(draft.waypoints)) return draft.waypoints;
  } catch (_) { /* malformed draft — treat as no route */ }
  return [];
}

function _readManualSources() {
  if (typeof window === 'undefined' || !window.localStorage) return [];
  try {
    var raw = window.localStorage.getItem(WR_MANUAL_KEY);
    var arr = raw ? JSON.parse(raw) : [];
    return Array.isArray(arr) ? arr : [];
  } catch (_) { return []; }
}

function _addManualSource(name, note) {
  var list = _readManualSources();
  list.push({ id: 'm-' + Date.now() + '-' + Math.random().toString(36).slice(2, 7), name: name, note: note || '', ts: Date.now() });
  try {
    if (window.localStorage) window.localStorage.setItem(WR_MANUAL_KEY, JSON.stringify(list));
  } catch (_) { /* storage full/blocked — entry survives for this render only */ }
  return list;
}

// Build one category's source list from the route waypoints tagged with the
// category's point type, plus (water only) persisted manual entries. km is
// cumulative distance along the route (km-along-route); manual entries have
// no km and sort after the route sources.
function _buildCategorySources(cat, props) {
  var types = CATEGORY_POINT_TYPES[cat] || [];
  var wps = _readTripWaypoints(props);
  var sources = [];
  var cumKm = 0;
  for (var i = 0; i < wps.length; i++) {
    var wp = wps[i] || {};
    if (i > 0) {
      var prev = wps[i - 1] || {};
      if (typeof wp.lat === 'number' && typeof wp.lon === 'number'
          && typeof prev.lat === 'number' && typeof prev.lon === 'number') {
        cumKm += _haversineKm(prev.lat, prev.lon, wp.lat, wp.lon);
      }
    }
    var pt = wp.pointType || '';
    if (types.indexOf(pt) === -1) continue;
    sources.push({
      id: 'wp-' + i,
      name: wp.name || 'Water source',
      km: Math.max(0.1, cumKm),
      lat: wp.lat, lon: wp.lon,
      type: _pointTypeLabel(pt, wp),
      status: 'verified',
      flow: '',
      lastReport: ''
    });
  }
  if (cat === 'water') {
    _readManualSources().forEach(function (m) {
      sources.push({
        id: m.id,
        name: m.name,
        km: null,
        type: 'Manual entry',
        status: 'verified',
        flow: m.note || '',
        lastReport: m.ts ? 'Added ' + new Date(m.ts).toLocaleDateString() : ''
      });
    });
  }
  sources.sort(function (a, b) {
    var ka = a.km == null ? Infinity : Number(a.km);
    var kb = b.km == null ? Infinity : Number(b.km);
    return ka - kb;
  });
  return sources;
}

function _renderHeader(nextSrc) {
  var meta = nextSrc && nextSrc.km != null
    ? '<span class="w-meta accent">NEXT: ' + _fmtKm(nextSrc.km) + '</span>'
    : '<span class="w-meta">NO SOURCES TAGGED</span>';
  if (typeof window !== 'undefined' && window.BaseWidget &&
      typeof window.BaseWidget.header === 'function') {
    return window.BaseWidget.header('💧', 'On-Trail Water Radar', meta, {
      titleId: 'water-radar-title',
      i18nKey: 'widget.title.waterRadar'
    });
  }
  return '<div class="w-h"><span class="w-emoji" aria-hidden="true">💧</span><span class="w-title" id="water-radar-title">On-Trail Water Radar</span>' + meta + '</div>';
}

function _renderMiniPreview(nextSrc) {
  if (!nextSrc) {
    return '<div class="wr-mini-preview" aria-hidden="true">'
      + '<div class="wr-mini-capsule"><span>💧</span> <strong>No water sources yet</strong></div>'
      + '</div>';
  }
  var kmTxt = nextSrc.km != null ? ' (' + _fmtKm(nextSrc.km) + ' km)' : '';
  return '<div class="wr-mini-preview" aria-hidden="true">'
    + '<div class="wr-mini-capsule"><span style="color:#06b6d4;">💧 Next Source:</span> <strong>' + _esc(nextSrc.name) + '</strong>' + kmTxt + '</div>'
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
  var icon = POI_CATEGORIES.reduce(function (found, c) { return c.id === cat ? c.icon : found; }, '📍');
  if (!list.length) {
    var emptyCopy = {
      water: 'No water-supply waypoints on this route yet.',
      shelter: 'No shelter waypoints on this route yet.',
      campsite: 'No campsite waypoints on this route yet.',
      resupply: 'No resupply waypoints on this route yet.'
    }[cat] || ('No ' + cat + ' points on this route yet.');
    return '<div class="wr-empty-cat">' + emptyCopy + '</div>';
  }
  return '<div class="wr-poi-list">'
    + list.map(function (src) {
      var relClass = _poiStatusClass(src.status);
      var rel = _poiStatusLabel(src.status);
      var kmBadge = src.km != null
        ? '<span class="wr-dist-badge">+' + _fmtKm(src.km) + '</span>'
        : '<span class="wr-manual-badge">MANUAL</span>';
      return '<div class="wr-source-card wr-source-card--poi ' + src.status + '">'
        + '  <div class="wr-src-left">'
        + '    <div class="wr-src-name"><span>' + icon + '</span> ' + _esc(src.name) + '</div>'
        + '    <div class="wr-src-meta">'
        + '      <span>' + _esc(src.type) + '</span>' + (src.flow ? ' · <span style="color:var(--accent,#06b6d4);">' + _esc(src.flow) + '</span>' : '') + (src.lastReport ? ' · <span>🕒 ' + _esc(src.lastReport) + '</span>' : '')
        + '    </div>'
        + '  </div>'
        + '  <div class="wr-src-right">'
        + kmBadge
        + '    <span class="wr-reliability-tag ' + relClass + '">' + rel + '</span>'
        + '  </div>'
        + '</div>';
    }).join('')
    + '</div>';
}

// Manual water-source entry form (hidden until the toggle is clicked).
function _renderAddForm() {
  return '<button type="button" class="wr-add-toggle" id="wr-add-source-toggle">'
    + '<span aria-hidden="true">➕</span> Add water source manually</button>'
    + '<div class="wr-add-form" id="wr-add-source-form" hidden>'
    + '  <input type="text" class="wr-add-input" id="wr-add-name" maxlength="60" placeholder="Source name (e.g. Cedar Spring)" aria-label="Water source name">'
    + '  <input type="text" class="wr-add-input" id="wr-add-note" maxlength="120" placeholder="Optional note (flow, quality…)" aria-label="Optional note">'
    + '  <div class="wr-add-actions">'
    + '    <button type="button" class="wr-add-save" id="wr-add-source-save">💾 Save source</button>'
    + '    <button type="button" class="wr-add-cancel" id="wr-add-source-cancel">Cancel</button>'
    + '  </div>'
    + '  <div class="wr-add-hint">Manual sources are saved on this device and shown alongside your 💧-tagged waypoints.</div>'
    + '</div>';
}

function _renderBody(catId, props) {
  var cat = catId || 'water';
  var catMeta = POI_CATEGORIES.reduce(function (found, c) { return c.id === cat ? c : found; }, POI_CATEGORIES[0]);
  // Legacy injection (props.poi[cat]) still wins when supplied; otherwise the
  // list is built from the route's typed waypoints + manual entries.
  var sources = (props && props.poi && Array.isArray(props.poi[cat]))
    ? props.poi[cat]
    : _buildCategorySources(cat, props);
  var next = sources[0] || null;
  var heroSub = next
    ? 'Next ' + catMeta.heroLabel.toLowerCase() + ': ' + _esc(next.name) + (next.km != null ? ' (' + _fmtKm(next.km) + ' ahead)' : '')
    : 'No ' + _esc(cat) + ' points on this route yet. Tag waypoints on the map (💧 Water) or add one below.';

  var hero;
  if (cat === 'water') {
    hero = '<div class="wr-hero-carry">'
      + '  <div class="wr-hero-main">'
      + '    <div class="wr-hero-lbl">Next Reliable Fill</div>'
      + '    <div class="wr-hero-val">' + (next ? _esc(next.name) : '—') + '</div>'
      + '    <div class="wr-hero-sub">' + heroSub + '</div>'
      + '  </div>'
      + '  <span class="card-badge green" style="font-size:9px;">ROUTE DATA</span>'
      + '</div>';
  } else {
    hero = '<div class="wr-hero-carry">'
      + '  <div class="wr-hero-main">'
      + '    <div class="wr-hero-lbl" style="text-transform:none;">' + catMeta.icon + ' ' + catMeta.heroLabel + '</div>'
      + '    <div class="wr-hero-val" style="font-size:14px;">' + (next ? _esc(next.name) : '—') + '</div>'
      + '    <div class="wr-hero-sub">' + heroSub + '</div>'
      + '  </div>'
      + '  <span class="card-badge green" style="font-size:9px;">' + _esc(catMeta.label.toUpperCase()) + '</span>'
      + '</div>';
  }

  return '<div class="wr-body">'
    + _renderCategoryTabs(cat)
    + hero
    + _renderPoiList(cat, sources)
    + (cat === 'water' ? _renderAddForm() : '')
    + '</div>';
}

// Re-wire the interactive controls in the (possibly freshly re-rendered)
// body: category tabs + the manual water-source add form.
function _wireBodyControls(slotEl, props, cat) {
  slotEl.querySelectorAll('[data-wr-cat]').forEach(function (tab) {
    tab.addEventListener('click', function () {
      var c = tab.getAttribute('data-wr-cat') || 'water';
      var bodyEl = slotEl.querySelector('.wr-body');
      if (!bodyEl) return;
      bodyEl.innerHTML = _renderBody(c, props);
      _wireBodyControls(slotEl, props, c);
    });
  });
  if (cat !== 'water') return;
  var toggle = slotEl.querySelector('#wr-add-source-toggle');
  var form = slotEl.querySelector('#wr-add-source-form');
  if (toggle && form) {
    toggle.addEventListener('click', function () {
      form.hidden = !form.hidden;
      toggle.hidden = true;
      if (!form.hidden) {
        var nameInput = slotEl.querySelector('#wr-add-name');
        if (nameInput && typeof nameInput.focus === 'function') nameInput.focus();
      }
    });
  }
  var save = slotEl.querySelector('#wr-add-source-save');
  var cancel = slotEl.querySelector('#wr-add-source-cancel');
  if (save) {
    save.addEventListener('click', function () {
      var nameInput = slotEl.querySelector('#wr-add-name');
      var noteInput = slotEl.querySelector('#wr-add-note');
      var name = nameInput ? String(nameInput.value || '').trim() : '';
      if (!name) {
        if (nameInput) {
          nameInput.focus();
          nameInput.style.borderColor = 'var(--danger,#ef4444)';
        }
        return;
      }
      _addManualSource(name, noteInput ? String(noteInput.value || '').trim() : '');
      // Re-render the body so the new source appears in the list.
      var bodyEl = slotEl.querySelector('.wr-body');
      if (bodyEl) {
        bodyEl.innerHTML = _renderBody('water', props);
        _wireBodyControls(slotEl, props, 'water');
      }
    });
  }
  if (cancel) {
    cancel.addEventListener('click', function () {
      var formEl = slotEl.querySelector('#wr-add-source-form');
      var toggleEl = slotEl.querySelector('#wr-add-source-toggle');
      if (formEl) formEl.hidden = true;
      if (toggleEl) toggleEl.hidden = false;
    });
  }
}

function mountWaterRadarWidget(slotEl, props) {
  if (!slotEl) return;
  props = props || {};
  var cat = props.category || 'water';
  var sources = (props.poi && Array.isArray(props.poi.water))
    ? props.poi.water
    : _buildCategorySources('water', props);

  var headerHtml = _renderHeader(sources[0]);
  var miniHtml = _renderMiniPreview(sources[0]);
  var bodyHtml = _renderBody(cat, props);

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
  _wireBodyControls(slotEl, props, cat);
}

function unmountWaterRadarWidget(slotEl) {
  if (!slotEl) return;
  // No persistent listeners beyond those on slotEl children (cleared with
  // innerHTML below).
  slotEl.innerHTML = '';
}

function refreshWaterRadarWidget(slotEl, data) {
  if (!slotEl) return;
  mountWaterRadarWidget(slotEl, data || {});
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
