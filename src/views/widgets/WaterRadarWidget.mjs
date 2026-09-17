/**
 * WaterRadarWidget.mjs — Trail POI Waypoint Radar widget.
 * ========================================================
 * Belongs to the Hydration plugin and complies with BaseWidget chrome & contracts.
 *
 * Displays:
 *   - BaseWidget header with emoji, auto-translated title, and next-source meta
 *   - Collapsible mini-preview for collapsed/overview state ([data-widget-state="mini"])
 *   - On-Trail resource radar by category (water / shelter / campsite / resupply):
 *     every entry comes from the ACTIVE route's waypoints tagged with the
 *     matching point type (💧 water, 🛖 shelter, ⛺ camp, 🍽️ food) — never
 *     fabricated sample data. Distance is km-along-route (cumulative legs).
 *   - ALL categories accept MANUAL entries (persisted to localStorage), so a
 *     source the user knows about but hasn't tagged on the map can still be
 *     tracked. Manual entries support add, edit, and remove.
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
  + '.wr-carry{display:flex;align-items:center;gap:5px;margin-top:6px;padding:4px 8px;border-radius:6px;background:rgba(52,211,153,0.1);border:1px solid rgba(52,211,153,0.25);color:#6ee7b7;font-size:9px;font-weight:750;width:fit-content;}'
  + '.wr-carry-val{font-family:var(--font-display,Sora,sans-serif);font-weight:900;color:#a7f3d0;white-space:nowrap;}'
  + '.wr-alert{display:flex;align-items:center;gap:6px;margin-top:6px;padding:6px 9px;border-radius:7px;background:rgba(245,158,11,0.12);border:1px solid rgba(245,158,11,0.35);color:#fde68a;font-size:9.5px;font-weight:750;line-height:1.3;width:fit-content;}'
  + '.wr-intake{margin-top:8px;padding:7px 9px;border-radius:8px;background:rgba(255,255,255,0.03);border:1px solid var(--border-subtle,rgba(255,255,255,0.09));}'
  + '.wr-intake-row{display:flex;align-items:center;justify-content:space-between;gap:8px;}'
  + '.wr-intake-lbl{font-size:9px;font-weight:850;letter-spacing:0.6px;text-transform:uppercase;color:var(--text-secondary,#94a3b8);}'
  + '.wr-intake-val{font-family:var(--font-display,Sora,sans-serif);font-size:12px;font-weight:900;color:var(--text-primary,#f8fafc)}'
  + '.wr-intake-val .rec{color:var(--text-tertiary,#64748b);font-size:9px;font-weight:700;font-family:Inter,sans-serif}'
  + '.wr-intake-bar{height:4px;margin:5px 0 0;border-radius:99px;background:rgba(255,255,255,0.08);overflow:hidden}'
  + '.wr-intake-fill{height:100%;border-radius:inherit;background:linear-gradient(90deg,#06b6d4,#34d399);transition:width .3s ease}'
  + '.wr-intake-actions{display:flex;gap:4px;margin-top:6px;flex-wrap:wrap}'
  + '.wr-intake-btn{margin:0;width:auto;height:auto;padding:3px 7px;border-radius:5px;background:rgba(6,182,212,0.12);border:1px solid rgba(6,182,212,0.3);color:#7dd3fc;font:750 8.5px/1 Inter,system-ui,sans-serif;cursor:pointer;transition:background .15s ease,border-color .15s ease}'
  + '.wr-intake-btn:hover{background:rgba(6,182,212,0.22);border-color:#38bdf8}'
  + '.wr-intake-btn.clear{background:transparent;border-color:rgba(255,255,255,0.12);color:var(--text-tertiary,#64748b);margin-left:auto}'
  + '.wr-intake-btn:focus-visible{outline:2px solid var(--accent,#06b6d4);outline-offset:1px}'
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
  + '.wr-tabs{display:flex;gap:5px;flex-wrap:wrap;margin-bottom:8px;}'
  + '.wr-tab{margin:0;width:auto;height:auto;padding:5px 9px;border-radius:999px;font-size:10.5px;font-weight:800;color:var(--text-secondary,#94a3b8);background:rgba(255,255,255,0.04);border:1px solid var(--border-subtle,rgba(255,255,255,0.10));cursor:pointer;transition:all 0.15s ease;}'
  + '.wr-tab:hover{background:rgba(255,255,255,0.07);}'
  + '.wr-tab.active{color:var(--accent,#06b6d4);background:rgba(6,182,212,0.12);border-color:rgba(6,182,212,0.35);}'
  + '.wr-poi-list{display:flex;flex-direction:column;gap:6px;}'
  + '.wr-source-card--poi{border-left:none;}'
  + '.wr-empty-cat{text-align:center;padding:10px;font-size:10px;color:var(--text-tertiary,#64748b);border:1px dashed var(--border-subtle,rgba(255,255,255,0.10));border-radius:8px;}'
  // Manual entry form + edit/remove actions.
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
  + '.wr-add-hint{font-size:9px;color:var(--text-tertiary,#64748b);}'
  + '.wr-src-actions{display:flex;gap:3px;flex-shrink:0;}'
  + '.wr-src-action{margin:0;width:auto;height:auto;padding:3px 6px;border-radius:4px;background:transparent;border:1px solid var(--border-subtle,rgba(255,255,255,0.12));color:var(--text-tertiary,#64748b);font-size:9px;font-weight:700;cursor:pointer;transition:all 0.15s ease;}'
  + '.wr-src-action:hover{background:rgba(255,255,255,0.08);color:var(--text-secondary,#94a3b8);}'
  + '.wr-src-action.del:hover{background:rgba(239,68,68,0.15);color:#ef4444;border-color:rgba(239,68,68,0.3);}'
  + '.wr-src-action:focus-visible{outline:2px solid var(--accent,#06b6d4);outline-offset:1px}';

// Manual POI sources are persisted per category (they're the user's own
// on-trail observations — survive refreshes and re-renders).
var WR_MANUAL_KEY = 'wr_manual_pois';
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

// Localize via the shared globalT seam, else the flat i18nDict (mirrors the
// sibling widgets' pattern); falls back to English when unavailable.
function _t(key, fallback) {
  try {
    if (typeof window !== 'undefined' && typeof window.globalT === 'function') {
      var v = window.globalT(key);
      if (v && v !== key) return v;
    }
  } catch (_) { /* pre-boot / tests — keep fallback */ }
  return fallback || key;
}

function _haversineKm(lat1, lon1, lat2, lon2) {
  try {
    if (typeof window !== 'undefined' && window.RouteUiHelpers && typeof window.RouteUiHelpers.haversineKm === 'function') {
      return window.RouteUiHelpers.haversineKm(lat1, lon1, lat2, lon2);
    }
  } catch (_) {}
  var R = 6371;
  var dLat = (lat2 - lat1) * Math.PI / 180;
  var dLon = (lon2 - lon1) * Math.PI / 180;
  var a = Math.sin(dLat / 2) * Math.sin(dLat / 2)
    + Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180)
    * Math.sin(dLon / 2) * Math.sin(dLon / 2);
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

// ── Data resolution ─────────────────────────────────────────────────
function _readDraft(props) {
  if (props && Array.isArray(props.waypoints)) return { waypoints: props.waypoints };
  if (typeof window === 'undefined' || !window.localStorage) return null;
  try {
    var raw = window.localStorage.getItem(TRIP_DRAFT_KEY);
    var draft = raw ? JSON.parse(raw) : null;
    return (draft && typeof draft === 'object') ? draft : null;
  } catch (_) { return null; /* malformed draft — treat as no route */ }
}

function _draftWaypoints(draft, props) {
  if (props && Array.isArray(props.waypoints)) return props.waypoints;
  if (draft && draft.route && Array.isArray(draft.route.waypoints)) return draft.route.waypoints;
  if (draft && Array.isArray(draft.waypoints)) return draft.waypoints;
  return [];
}

function _readTripWaypoints(props) {
  return _draftWaypoints(_readDraft(props), props);
}

// ── Trip scope ──────────────────────────────────────────────────────
// The radar's OWN state — the logged intake and the sources added by hand —
// belongs to the TRIP it was observed on. It used to outlive the trip (the
// intake log is keyed by day, the manual sources by category), so a brand-new
// trip opened with the previous trip's refills and hand-added sources still on
// screen (user report: "refill should be reset if the user creates a new
// trip").
//
// Every entry now carries the scope key it was captured on, and only the
// current trip's entries are read back. That is a RESET in effect and not in
// fact: nothing is deleted, so returning to the previous trip finds its own
// entries again, and an entry stored before this field existed (no scope) is
// adopted by whichever trip reads it first — no user loses a source or a
// logged litre on upgrade.
//
// The route + dates identify the trip. The deploy stamp is deliberately NOT
// part of the key: sources added before departure must survive to the trail
// (only the intake log is deploy-gated by its own rules).
function _tripScope(props) {
  var draft = _readDraft(props);
  var wps = _draftWaypoints(draft, props);
  var ends = '';
  if (wps.length) {
    var first = wps[0] || {};
    var last = wps[wps.length - 1] || {};
    ends = [first.name || '', first.lat, first.lon, last.name || '', last.lat, last.lon].join(',');
  }
  var d = draft || {};
  return [d.startDate || '', d.durationDays || '', d.origin || '', d.destination || '',
    wps.length, ends].join('|');
}

// ── Manual POI storage (all categories) ──────────────────────────────
// Shape: { water: [{id,name,note,ts}], shelter: [...], ... }
function _readManualPois() {
  if (typeof window === 'undefined' || !window.localStorage) return {};
  try {
    var raw = window.localStorage.getItem(WR_MANUAL_KEY);
    var obj = raw ? JSON.parse(raw) : null;
    return (obj && typeof obj === 'object' && !Array.isArray(obj)) ? obj : {};
  } catch (_) { return {}; }
}

// Sources of the CURRENT trip only. An entry without a scope predates the
// trip-scoping change, so it is adopted (stamped) by the trip that reads it
// first instead of vanishing from the widget.
function _readManualSources(cat, props) {
  var all = _readManualPois();
  var arr = Array.isArray(all[cat]) ? all[cat] : [];
  var scope = _tripScope(props);
  var mine = [];
  var adopted = false;
  for (var i = 0; i < arr.length; i++) {
    var entry = arr[i];
    if (!entry || typeof entry !== 'object') continue;
    if (!entry.trip) { entry.trip = scope; adopted = true; }
    if (entry.trip === scope) mine.push(entry);
  }
  if (adopted) _writeManualPois(all);
  return mine;
}

function _writeManualPois(obj) {
  try {
    if (window.localStorage) window.localStorage.setItem(WR_MANUAL_KEY, JSON.stringify(obj));
  } catch (_) { /* storage full/blocked */ }
}

function _addManualSource(cat, name, note, props) {
  var all = _readManualPois();
  if (!Array.isArray(all[cat])) all[cat] = [];
  all[cat].push({
    id: 'm-' + Date.now() + '-' + Math.random().toString(36).slice(2, 7),
    name: name, note: note || '', ts: Date.now(), trip: _tripScope(props)
  });
  _writeManualPois(all);
  return all[cat];
}

function _editManualSource(cat, id, name, note) {
  var all = _readManualPois();
  var arr = all[cat];
  if (!Array.isArray(arr)) return;
  for (var i = 0; i < arr.length; i++) {
    if (arr[i] && arr[i].id === id) {
      arr[i].name = name;
      arr[i].note = note || '';
      arr[i].editedAt = Date.now();
      break;
    }
  }
  _writeManualPois(all);
}

function _removeManualSource(cat, id) {
  var all = _readManualPois();
  var arr = all[cat];
  if (!Array.isArray(arr)) return;
  all[cat] = arr.filter(function (s) { return s.id !== id; });
  _writeManualPois(all);
}

// ── Carry / hydration helpers ────────────────────────────────────────
var CARRY_SPEED_KMH = 3.2;
function _scenarioResult() {
  try {
    if (typeof window === 'undefined' || !window.HydrationScenarioCalculator) return null;
    var hsc = window.HydrationScenarioCalculator;
    var scen = null;
    if (typeof hsc.tripDraftScenario === 'function' && typeof hsc.calculate === 'function') {
      scen = hsc.calculate(hsc.tripDraftScenario({}, { weatherPrimary: true }));
    } else if (typeof hsc.readSavedScenario === 'function' && typeof hsc.calculate === 'function') {
      var saved = hsc.readSavedScenario();
      if (saved && typeof saved === 'object') {
        var sc = { duration: saved.duration, activity: saved.activity, intensity: saved.intensity, temperature: saved.temperature, userWeight: saved.userWeight };
        if (typeof hsc.normalizeScenario === 'function') sc = hsc.normalizeScenario(sc);
        scen = hsc.calculate(sc);
      }
    }
    return scen || null;
  } catch (_) { return null; }
}
function _hydrationPacePerHour() {
  var scen = _scenarioResult();
  if (!scen) return null;
  var rate = typeof scen.perPersonWaterRate === 'number' ? scen.perPersonWaterRate : null;
  var hr = scen.scenario && typeof scen.scenario === 'object' ? scen.scenario.duration : null;
  if (rate != null && hr != null && hr < 8) rate = rate * (8 / hr);
  return rate;
}
function _nutritionPacePerHour() {
  var scen = _scenarioResult();
  if (!scen) return null;
  var kg = typeof scen.foodKg === 'number' ? scen.foodKg : null;
  var hr = scen.scenario && typeof scen.scenario === 'object' ? scen.scenario.duration : null;
  if (kg == null || kg <= 0) return null;
  if (hr != null && hr < 8) kg = kg * (8 / hr);
  return kg / 8;
}
function _carryForLeg(legKm) {
  var pace = _hydrationPacePerHour();
  if (pace == null || !isFinite(pace) || pace <= 0) return null;
  if (!(typeof legKm === 'number') || !isFinite(legKm) || legKm <= 0) return null;
  var hours = legKm / CARRY_SPEED_KMH;
  return Math.round((pace * hours + 0.2) * 10) / 10;
}
function _foodCarryForLeg(legKm) {
  var pace = _nutritionPacePerHour();
  if (pace == null || !isFinite(pace) || pace <= 0) return null;
  if (!(typeof legKm === 'number') || !isFinite(legKm) || legKm <= 0) return null;
  var hours = legKm / CARRY_SPEED_KMH;
  return Math.round((pace * hours) * 100) / 100;
}

// ── Trip clock helpers ───────────────────────────────────────────────
var APPROACH_ALERT_KM = 1.2;
function _tripElapsedHours() {
  try {
    var raw = (typeof window !== 'undefined' && window.mission_deployed_at) ||
      (typeof window !== 'undefined' && window.localStorage && window.localStorage.getItem('mission_deployed_at'));
    if (!raw) return null;
    var t = new Date(isNaN(Number(raw)) ? raw : Number(raw)).getTime();
    if (isNaN(t)) return null;
    var h = (Date.now() - t) / 3600000;
    return h >= 0 ? h : null;
  } catch (_) { return null; }
}
function _tripStarted() {
  return _tripElapsedHours() != null;
}
function _estimatedTraveledKm() {
  var h = _tripElapsedHours();
  if (h == null) return null;
  return Math.max(0, h * CARRY_SPEED_KMH);
}
function _nextSourceAhead(sources, traveledKm) {
  if (!sources || !sources.length || traveledKm == null) return null;
  var best = null;
  for (var i = 0; i < sources.length; i++) {
    var s = sources[i];
    if (s && typeof s.km === 'number' && s.km > traveledKm && (!best || s.km < best.km)) best = s;
  }
  return best;
}

// ── Intake log ───────────────────────────────────────────────────────
var INTAKE_KEY = 'td_water_intake_log';
function _todayKey() {
  try {
    var d = new Date();
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  } catch (_) { return ''; }
}
function _readIntakeLog() {
  try {
    var raw = null;
    if (typeof window !== 'undefined' && window.TripDialedStorage && typeof window.TripDialedStorage.get === 'function') {
      raw = window.TripDialedStorage.get(INTAKE_KEY, null);
    } else if (typeof window !== 'undefined' && window.localStorage) {
      raw = window.localStorage.getItem(INTAKE_KEY);
    }
    if (raw && typeof raw === 'object') return raw;
    if (typeof raw === 'string') {
      var p = JSON.parse(raw);
      if (p && typeof p === 'object') return p;
    }
  } catch (_) { /* malformed → fresh log */ }
  return {};
}
function _writeIntakeLog(map) {
  try {
    if (typeof window !== 'undefined' && window.TripDialedStorage && typeof window.TripDialedStorage.set === 'function') {
      window.TripDialedStorage.set(INTAKE_KEY, map);
    } else if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(INTAKE_KEY, JSON.stringify(map));
    }
  } catch (_) { /* storage full/blocked */ }
}
// Today's entry for the CURRENT trip.
//
// The log is keyed by day, so it survived across trips — a new trip opened at
// 1.5 L of the previous one (user report). Entries now carry the trip they
// belong to, and a day entry stamped with another trip reads as empty, which
// resets the widget for the new trip WITHOUT deleting the old trip's day: go
// back to that trip and its log is still there. An entry stored before this
// field existed is adopted by the trip that reads it first, so nobody's
// logged litre disappears on upgrade.
function _scopedTodayEntry(map, props) {
  var day = _todayKey();
  if (!day) return null;
  var entry = (map[day] && typeof map[day] === 'object') ? map[day] : null;
  if (!entry) return null;
  var scope = _tripScope(props);
  if (!entry.trip) { entry.trip = scope; _writeIntakeLog(map); }
  return entry.trip === scope ? entry : null;
}
function _addIntake(amountL, amountG, props) {
  var map = _readIntakeLog();
  var day = _todayKey();
  if (!day) return;
  var scope = _tripScope(props);
  // A day belonging to another trip is REPLACED by the first entry of this
  // one: the number on screen was for a trip the user has left, and the log
  // only ever shows one trip's day.
  var entry = _scopedTodayEntry(map, props) || { waterL: 0, foodG: 0 };
  entry.trip = scope;
  entry.waterL = Math.round(((entry.waterL || 0) + (amountL || 0)) * 100) / 100;
  entry.foodG = Math.round((entry.foodG || 0) + (amountG || 0));
  map[day] = entry;
  _writeIntakeLog(map);
}
function _clearToday(props) {
  var map = _readIntakeLog();
  var day = _todayKey();
  var entry = day ? map[day] : null;
  // "Clear today's log" clears the day the user is looking at — never another
  // trip's entry for the same date.
  if (!day || !entry || typeof entry !== 'object') return;
  if (entry.trip && entry.trip !== _tripScope(props)) return;
  delete map[day];
  _writeIntakeLog(map);
}

// ── Source list builder ──────────────────────────────────────────────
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
      name: wp.name || 'Waypoint',
      km: Math.max(0.1, cumKm),
      lat: wp.lat, lon: wp.lon,
      type: _pointTypeLabel(pt, wp),
      status: 'verified',
      flow: '',
      lastReport: ''
    });
  }
  // Add manual entries for ALL categories (the current trip's only).
  _readManualSources(cat, props).forEach(function (m) {
    sources.push({
      id: m.id,
      name: m.name,
      km: null,
      type: 'Manual entry',
      status: 'verified',
      flow: m.note || '',
      lastReport: m.ts ? 'Added ' + new Date(m.ts).toLocaleDateString() : '',
      _manual: true
    });
  });
  sources.sort(function (a, b) {
    var ka = a.km == null ? Infinity : Number(a.km);
    var kb = b.km == null ? Infinity : Number(b.km);
    return ka - kb;
  });
  return sources;
}

// ── Render helpers ───────────────────────────────────────────────────
function _fmtKm(km) {
  var n = Number(km);
  if (typeof window !== 'undefined' && window.Units && typeof window.Units.formatDistance === 'function') {
    return window.Units.formatDistance(n, { inKm: true });
  }
  return isFinite(n) ? (n < 10 ? n.toFixed(1) : Math.round(n)) + ' km' : '--';
}

function _renderHeader(nextSrc) {
  var meta = nextSrc && nextSrc.km != null
    ? '<span class="w-meta accent">' + (_tripStarted() ? 'NEXT: ' : 'FIRST: ') + _fmtKm(nextSrc.km) + '</span>'
    : '<span class="w-meta">NO SOURCES TAGGED</span>';
  if (typeof window !== 'undefined' && window.BaseWidget &&
      typeof window.BaseWidget.header === 'function') {
    return window.BaseWidget.header('📍', 'Trail POI Radar', meta, {
      titleId: 'water-radar-title',
      i18nKey: 'widget.title.trailPoiRadar'
    });
  }
  return '<div class="w-h"><span class="w-emoji" aria-hidden="true">📍</span><span class="w-title" id="water-radar-title">Trail POI Radar</span>' + meta + '</div>';
}

function _renderMiniPreview(nextSrc) {
  if (!nextSrc) {
    return '<div class="wr-mini-preview" aria-hidden="true">'
      + '<div class="wr-mini-capsule"><span>📍</span> <strong>No POI sources yet</strong></div>'
      + '</div>';
  }
  var kmTxt = nextSrc.km != null ? ' (' + _fmtKm(nextSrc.km) + ' km)' : '';
  var catMeta = POI_CATEGORIES.reduce(function (found, c) { return nextSrc._cat === c.id ? c : found; }, POI_CATEGORIES[0]);
  var icon = catMeta.icon || '📍';
  var label = _tripStarted() ? icon + ' Next:' : icon + ' First:';
  return '<div class="wr-mini-preview" aria-hidden="true">'
    + '<div class="wr-mini-capsule"><span style="color:var(--accent,#06b6d4);">' + label + '</span> <strong>' + _esc(nextSrc.name) + '</strong>' + kmTxt + '</div>'
    + '</div>';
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
      // Manual entries get edit + remove buttons.
      var actionsHtml = src._manual
        ? '<div class="wr-src-actions">'
          + '<button type="button" class="wr-src-action" data-wr-edit="' + _esc(src.id) + '" data-wr-cat="' + cat + '" aria-label="Edit ' + _esc(src.name) + '">✎</button>'
          + '<button type="button" class="wr-src-action del" data-wr-del="' + _esc(src.id) + '" data-wr-cat="' + cat + '" aria-label="Remove ' + _esc(src.name) + '">✕</button>'
          + '</div>'
        : '';
      return '<div class="wr-source-card wr-source-card--poi ' + src.status + '" data-wr-poi-id="' + _esc(src.id) + '">'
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
        + actionsHtml
        + '</div>';
    }).join('')
    + '</div>';
}

// Manual POI entry form (shown for all categories).
function _renderAddForm(cat) {
  var catMeta = POI_CATEGORIES.reduce(function (found, c) { return c.id === cat ? c : found; }, POI_CATEGORIES[0]);
  var addLabel = _t('widget.poiRadar.addToggle', 'Add ' + catMeta.label.toLowerCase() + ' source manually');
  return '<button type="button" class="wr-add-toggle" id="wr-add-source-toggle">'
    + '<span aria-hidden="true">➕</span> ' + _esc(addLabel) + '</button>'
    + '<div class="wr-add-form" id="wr-add-source-form" hidden>'
    + '  <input type="text" class="wr-add-input" id="wr-add-name" maxlength="60" placeholder="' + _esc(catMeta.label) + ' name" aria-label="' + _esc(catMeta.label) + ' name">'
    + '  <input type="text" class="wr-add-input" id="wr-add-note" maxlength="120" placeholder="Optional note (details…)" aria-label="Optional note">'
    + '  <div class="wr-add-actions">'
    + '    <button type="button" class="wr-add-save" id="wr-add-source-save">💾 Save</button>'
    + '    <button type="button" class="wr-add-cancel" id="wr-add-source-cancel">Cancel</button>'
    + '  </div>'
    + '  <div class="wr-add-hint">Manual sources are saved on this device and shown alongside route-tagged waypoints.</div>'
    + '</div>';
}

// Edit form for an existing manual entry (inline replacement).
function _renderEditForm(cat, src) {
  return '<div class="wr-add-form" id="wr-edit-source-form" data-wr-edit-id="' + _esc(src.id) + '">'
    + '  <input type="text" class="wr-add-input" id="wr-edit-name" maxlength="60" value="' + _esc(src.name) + '" aria-label="Source name">'
    + '  <input type="text" class="wr-add-input" id="wr-edit-note" maxlength="120" value="' + _esc(src.flow || '') + '" aria-label="Optional note">'
    + '  <div class="wr-add-actions">'
    + '    <button type="button" class="wr-add-save" id="wr-edit-save">💾 Save</button>'
    + '    <button type="button" class="wr-add-cancel" id="wr-edit-cancel">Cancel</button>'
    + '  </div>'
    + '</div>';
}

function _renderBody(catId, props) {
  var cat = catId || 'water';
  var catMeta = POI_CATEGORIES.reduce(function (found, c) { return c.id === cat ? c : found; }, POI_CATEGORIES[0]);
  var sources = (props && props.poi && Array.isArray(props.poi[cat]))
    ? props.poi[cat]
    : _buildCategorySources(cat, props);
  var next = sources[0] || null;
  var started = _tripStarted();

  var heroNoun = catMeta.heroLabel.toLowerCase().replace(/^next\s+/, '');
  var heroSub = next
    ? (started
        ? 'Next ' + heroNoun + ': ' + _esc(next.name) + (next.km != null ? ' (' + _fmtKm(next.km) + ' ahead)' : '')
        : 'Not started — first ' + heroNoun + ': ' + _esc(next.name) + (next.km != null ? ' (~' + _fmtKm(next.km) + ' from the trailhead)' : ''))
    : (started
        ? 'No ' + _esc(cat) + ' points on this route yet. Tag waypoints on the map or add one below.'
        : 'No ' + _esc(cat) + ' points tagged yet. Before you leave, mark sources on the route map or add one below.');

  var carryTxt = '';
  if ((cat === 'water' || cat === 'resupply') && next && typeof next.km === 'number' && next.km > 0) {
    var carry = cat === 'water' ? _carryForLeg(next.km) : _foodCarryForLeg(next.km);
    var carryUnit = cat === 'water' ? ' L' : ' kg';
    if (carry != null && carry > 0) {
      var carryKey = cat === 'water'
        ? (started ? 'widget.waterRadar.carryLabel' : 'widget.waterRadar.carryStartLabel')
        : (started ? 'widget.waterRadar.foodCarryLabel' : 'widget.waterRadar.carryStartLabel');
      var carryFallback = started
        ? (cat === 'water' ? 'Carry between fills:' : 'Carry between resupplies:')
        : 'Carry from trailhead:';
      carryTxt = '<div class="wr-carry"><span aria-hidden="true">🎒</span> '
        + _esc(_t(carryKey, carryFallback)) + ' <span class="wr-carry-val">' + (cat === 'water' ? carry.toFixed(1) : carry.toFixed(2)) + carryUnit + '</span></div>';
    }
  }

  var alertTxt = '';
  var traveledKm = _estimatedTraveledKm();
  var nextAhead = _nextSourceAhead(sources, traveledKm);
  if (traveledKm != null && nextAhead && typeof nextAhead.km === 'number') {
    var kmAhead = nextAhead.km - traveledKm;
    if (kmAhead >= 0 && kmAhead <= APPROACH_ALERT_KM) {
      alertTxt = '<div class="wr-alert" role="status"><span aria-hidden="true">⏳</span> '
        + _esc(_t('widget.waterRadar.alertAhead', 'Refill ahead: {name} ~{km} km (from trip clock)').replace('{name}', nextAhead.name || '').replace('{km}', _fmtKm(Math.max(0.1, kmAhead))))
        + '</div>';
      try {
        if (typeof window !== 'undefined' && window.NotificationCenter &&
            typeof window.NotificationCenter.waterApproach === 'function') {
          window.NotificationCenter.waterApproach(nextAhead.name || 'Source', Math.max(0.1, kmAhead));
        }
      } catch (_) { /* notification pipeline is best-effort */ }
    }
  }

  var intakeHtml = '';
  if ((cat === 'water' || cat === 'resupply') && _tripStarted()) {
    intakeHtml = _renderIntakeLog(cat, props);
  }

  var hero;
  if (cat === 'water') {
    hero = '<div class="wr-hero-carry">'
      + '  <div class="wr-hero-main">'
      + '    <div class="wr-hero-lbl">' + (started ? 'Next Reliable Fill' : 'First Reliable Fill') + '</div>'
      + '    <div class="wr-hero-val">' + (next ? _esc(next.name) : '—') + '</div>'
      + '    <div class="wr-hero-sub">' + heroSub + '</div>'
      + carryTxt
      + alertTxt
      + '  </div>'
      + '  <span class="card-badge ' + (started ? 'green" style="font-size:9px;">ROUTE DATA' : 'purple" style="font-size:9px;">PRE-TRIP') + '</span>'
      + '</div>';
  } else {
    hero = '<div class="wr-hero-carry">'
      + '  <div class="wr-hero-main">'
      + '    <div class="wr-hero-lbl" style="text-transform:none;">' + catMeta.icon + ' ' + catMeta.heroLabel + '</div>'
      + '    <div class="wr-hero-val" style="font-size:14px;">' + (next ? _esc(next.name) : '—') + '</div>'
      + '    <div class="wr-hero-sub">' + heroSub + '</div>'
      + carryTxt
      + alertTxt
      + '  </div>'
      + '  <span class="card-badge green" style="font-size:9px;">' + _esc(catMeta.label.toUpperCase()) + '</span>'
      + '</div>';
  }

  return '<div class="wr-body">'
    + _renderCategoryTabs(cat)
    + hero
    + intakeHtml
    + _renderPoiList(cat, sources)
    + _renderAddForm(cat)
    + '</div>';
}

function _renderIntakeLog(cat, props) {
  var entry = _scopedTodayEntry(_readIntakeLog(), props) || { waterL: 0, foodG: 0 };
  var waterL = Math.round((Number(entry.waterL) || 0) * 100) / 100;
  var foodG = Math.round(Number(entry.foodG) || 0);
  var scen = _scenarioResult();
  var isWater = cat === 'water';
  var rec = isWater
    ? (scen && typeof scen.totalWater === 'number' ? scen.totalWater : null)
    : (scen && typeof scen.foodKg === 'number' ? Math.round(scen.foodKg * 1000) : null);
  var cur = isWater ? waterL : foodG;
  var curTxt = isWater ? waterL.toFixed(1) + ' L' : foodG + ' g';
  var recTxt = rec != null ? (isWater ? rec.toFixed(1) + ' L' : rec + ' g') : null;
  var barPct = (rec != null && rec > 0) ? Math.min(100, Math.round((cur / rec) * 100)) : 0;
  var steps = isWater
    ? [{ v: 0.25, lbl: '+0.25L' }, { v: 0.5, lbl: '+0.5L' }, { v: 1, lbl: '+1L' }]
    : [{ v: 50, lbl: '+50g' }, { v: 100, lbl: '+100g' }, { v: 200, lbl: '+200g' }];
  var actions = steps.map(function (s) {
    return '<button type="button" class="wr-intake-btn" data-wr-intake-add="' + s.v + '" data-wr-intake-cat="' + cat + '">' + s.lbl + '</button>';
  }).join('')
    + '<button type="button" class="wr-intake-btn clear" data-wr-intake-clear="' + cat + '" aria-label="' + _esc(_t('widget.waterRadar.intakeClear', 'Clear today\'s log')) + '">✕</button>';
  var lbl = isWater
    ? _esc(_t('widget.waterRadar.intakeWater', 'Water logged today'))
    : _esc(_t('widget.waterRadar.intakeFood', 'Food logged today'));
  return '<div class="wr-intake"><div class="wr-intake-row">'
    + '<span class="wr-intake-lbl">' + lbl + '</span>'
    + '<span class="wr-intake-val">' + curTxt + (recTxt ? ' <span class="rec">/ ' + recTxt + ' rec</span>' : '') + '</span>'
    + '</div>'
    + '<div class="wr-intake-bar" aria-hidden="true"><div class="wr-intake-fill" style="width:' + barPct + '%"></div></div>'
    + '<div class="wr-intake-actions">' + actions + '</div>'
    + '</div>';
}

// ── Interactive wiring ───────────────────────────────────────────────
function _reRender(slotEl, props, cat) {
  var bodyEl = slotEl.querySelector('.wr-body');
  if (bodyEl) {
    bodyEl.innerHTML = _renderBody(cat, props);
    _wireBodyControls(slotEl, props, cat);
  }
}

function _wireBodyControls(slotEl, props, cat) {
  // Category tabs
  slotEl.querySelectorAll('[data-wr-cat]').forEach(function (tab) {
    // Skip action buttons that happen to have data-wr-cat
    if (tab.getAttribute('data-wr-edit') || tab.getAttribute('data-wr-del')) return;
    tab.addEventListener('click', function () {
      var c = tab.getAttribute('data-wr-cat') || 'water';
      _reRender(slotEl, props, c);
    });
  });

  // Intake quick-add / clear
  slotEl.querySelectorAll('[data-wr-intake-add]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      var amount = Number(btn.getAttribute('data-wr-intake-add')) || 0;
      var isWater = btn.getAttribute('data-wr-intake-cat') === 'water';
      _addIntake(isWater ? amount : 0, isWater ? 0 : amount, props);
      _reRender(slotEl, props, cat);
      try {
        if (typeof window !== 'undefined' && typeof window.globalShowToast === 'function') {
          var e = _scopedTodayEntry(_readIntakeLog(), props) || {};
          var qTxt = (isWater ? amount.toFixed(2) : amount) + (isWater ? ' L' : ' g');
          var totalTxt = isWater ? (Math.round((e.waterL || 0) * 100) / 100).toFixed(1) + ' L' : Math.round(e.foodG || 0) + ' g';
          var toastTxt = _t(isWater ? 'widget.waterRadar.intakeToastWater' : 'widget.waterRadar.intakeToastFood',
            '💧 Logged {q} — today {total}').replace('{q}', qTxt).replace('{total}', totalTxt);
          window.globalShowToast(toastTxt, 'success');
        }
      } catch (_) {}
    });
  });
  slotEl.querySelectorAll('[data-wr-intake-clear]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      _clearToday(props);
      _reRender(slotEl, props, cat);
    });
  });

  // Add form toggle / save / cancel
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
      _addManualSource(cat, name, noteInput ? String(noteInput.value || '').trim() : '', props);
      _reRender(slotEl, props, cat);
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

  // Edit buttons (manual entries)
  slotEl.querySelectorAll('[data-wr-edit]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      var id = btn.getAttribute('data-wr-edit');
      var editCat = btn.getAttribute('data-wr-cat') || cat;
      var card = btn.closest('[data-wr-poi-id]');
      if (!card || !id) return;
      // Find the source data to pre-fill the form
      var sources = _buildCategorySources(editCat, props);
      var src = null;
      for (var i = 0; i < sources.length; i++) {
        if (sources[i].id === id) { src = sources[i]; break; }
      }
      if (!src) return;
      // Replace the card with an edit form
      card.insertAdjacentHTML('afterend', _renderEditForm(editCat, src));
      card.style.display = 'none';
      var editForm = slotEl.querySelector('#wr-edit-source-form');
      if (editForm) {
        var editName = editForm.querySelector('#wr-edit-name');
        if (editName && typeof editName.focus === 'function') editName.focus();
      }
      // Wire edit save / cancel
      var editSave = slotEl.querySelector('#wr-edit-save');
      var editCancel = slotEl.querySelector('#wr-edit-cancel');
      if (editSave) {
        editSave.addEventListener('click', function () {
          var newName = slotEl.querySelector('#wr-edit-name');
          var newNote = slotEl.querySelector('#wr-edit-note');
          var name = newName ? String(newName.value || '').trim() : '';
          if (!name) { if (newName) newName.focus(); return; }
          _editManualSource(editCat, id, name, newNote ? String(newNote.value || '').trim() : '');
          _reRender(slotEl, props, editCat);
        });
      }
      if (editCancel) {
        editCancel.addEventListener('click', function () {
          _reRender(slotEl, props, editCat);
        });
      }
    });
  });

  // Remove buttons (manual entries)
  slotEl.querySelectorAll('[data-wr-del]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      var id = btn.getAttribute('data-wr-del');
      var delCat = btn.getAttribute('data-wr-cat') || cat;
      if (!id) return;
      _removeManualSource(delCat, id);
      _reRender(slotEl, props, delCat);
    });
  });
}

// ── Mount / Unmount ──────────────────────────────────────────────────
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
