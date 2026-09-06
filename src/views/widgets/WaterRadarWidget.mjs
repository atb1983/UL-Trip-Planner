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
  // Segment-aware carry line (user request): how much water to CARRY between
  // the current point and the next reliable fill, derived from the hydration
  // scenario pace. Compact chip under the hero sub; hidden when no pace.
  + '.wr-carry{display:flex;align-items:center;gap:5px;margin-top:6px;padding:4px 8px;border-radius:6px;background:rgba(52,211,153,0.1);border:1px solid rgba(52,211,153,0.25);color:#6ee7b7;font-size:9px;font-weight:750;width:fit-content;}'
  + '.wr-carry-val{font-family:var(--font-display,Sora,sans-serif);font-weight:900;color:#a7f3d0;white-space:nowrap;}'
  // Approaching-supply alert (user request): amber line under the hero when
  // the trip clock puts the hiker within ~1 km of the next source.
  + '.wr-alert{display:flex;align-items:center;gap:6px;margin-top:6px;padding:6px 9px;border-radius:7px;background:rgba(245,158,11,0.12);border:1px solid rgba(245,158,11,0.35);color:#fde68a;font-size:9.5px;font-weight:750;line-height:1.3;width:fit-content;}'
  // Intake log (user request): today's logged water/food vs the scenario
  // recommendation, with quick-add buttons persisted to localStorage.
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
  // Last-resort inline fallback (same math as RouteUiHelpers.haversineKm).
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
}  // ── Segment-aware carry estimate (user request) ────────────────────
  // How much water to carry BETWEEN two known sources, derived from the
  // user's hydration scenario pace (the SAME HydrationScenarioCalculator
  // bridge the Hydration & Nutrition planner + Gear Pack consume).
  // carry = per-person pace (L/h) × hours to reach the NEXT source, where
  // hours = leg km ÷ a conservative solo-pace speed (3.2 km/h loaded). Only
  // rendered when a real pace exists + the leg is measurable — never for
  // manual sources (no km) or fabricated routes.
  var CARRY_SPEED_KMH = 3.2; // loaded walking pace, conservative
  // One shared scenario result (water rate + food total + duration) so the
  // water carry, the food carry and the intake recommendation all derive from
  // the SAME HydrationScenarioCalculator result — they can never disagree.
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
    // Fake the per-day pace for a full-day outing (the scenario is capped
    // at 12h; a 8h day ≈ the daily heuristic the compact widget shows).
    if (rate != null && hr != null && hr < 8) rate = rate * (8 / hr);
    return rate;
  }
  // Food pace: kg per hour, same day-normalization as the water pace.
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
    // Small litre buffer for stops/spills, rounded to 1 decimal.
    return Math.round((pace * hours + 0.2) * 10) / 10;
  }
  // Food rating between resupply points (kg), same leg math as the water
  // carry; small per-day buffer so the number reads as a real ration.
  function _foodCarryForLeg(legKm) {
    var pace = _nutritionPacePerHour();
    if (pace == null || !isFinite(pace) || pace <= 0) return null;
    if (!(typeof legKm === 'number') || !isFinite(legKm) || legKm <= 0) return null;
    var hours = legKm / CARRY_SPEED_KMH;
    return Math.round((pace * hours) * 100) / 100;
  }

  // Approaching-supply estimate (user request): while the trip is LIVE
  // (mission_deployed_at set — the SAME flag the AT timer reads) the radar
  // can estimate the hiker's position from the trip clock × the conservative
  // loaded pace, and flag the next source when it's within ~1 km. Honest
  // label ("from trip clock"): an estimate, never GPS truth.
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
  // PRE-TRIP vs LIVE (user request): the radar is mounted on the Active Trip
  // canvas BEFORE the trail launch too — the route's typed waypoints, flow
  // tags and the carry plan all exist from the designer. While the trip has
  // not been launched (no mission_deployed_at — the SAME flag the AT timer
  // and the approach alert read) the card renders a preparation summary
  // instead of on-trail tracking: first reliable fill from the trailhead,
  // how much to carry before leaving, and no intake logging yet.
  function _tripStarted() {
    return _tripElapsedHours() != null;
  }
  function _estimatedTraveledKm() {
    var h = _tripElapsedHours();
    if (h == null) return null;
    return Math.max(0, h * CARRY_SPEED_KMH);
  }
  // The first source still AHEAD of the estimated position — the honest
  // "next" target (cumulative km order, km-along-route).
  function _nextSourceAhead(sources, traveledKm) {
    if (!sources || !sources.length || traveledKm == null) return null;
    var best = null;
    for (var i = 0; i < sources.length; i++) {
      var s = sources[i];
      if (s && typeof s.km === 'number' && s.km > traveledKm && (!best || s.km < best.km)) best = s;
    }
    return best;
  }

  // ── Intake log (user request) ──────────────────────────────────────
  // Daily water (L) + food (g) logged on-trail, persisted under the canonical
  // TripDialedStorage adapter when available (flat-key fallback pre-boot /
  // in isolated contexts). Owner: WaterRadarWidget. Shape:
  //   { 'YYYY-MM-DD': { waterL: number, foodG: number } }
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
  function _addIntake(amountL, amountG) {
    var map = _readIntakeLog();
    var day = _todayKey();
    if (!day) return;
    var entry = map[day] && typeof map[day] === 'object' ? map[day] : { waterL: 0, foodG: 0 };
    entry.waterL = Math.round(((entry.waterL || 0) + (amountL || 0)) * 100) / 100;
    entry.foodG = Math.round((entry.foodG || 0) + (amountG || 0));
    map[day] = entry;
    _writeIntakeLog(map);
  }
  function _clearToday() {
    var map = _readIntakeLog();
    var day = _todayKey();
    if (day) delete map[day];
    _writeIntakeLog(map);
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
  // Pre-launch the header reads "FIRST" (first fill from the trailhead);
  // once the trip is live it reads "NEXT" (next source along the route).
  var meta = nextSrc && nextSrc.km != null
    ? '<span class="w-meta accent">' + (_tripStarted() ? 'NEXT: ' : 'FIRST: ') + _fmtKm(nextSrc.km) + '</span>'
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
  var label = _tripStarted() ? '💧 Next Source:' : '💧 First Fill:'; // pre-launch = from the trailhead
  return '<div class="wr-mini-preview" aria-hidden="true">'
    + '<div class="wr-mini-capsule"><span style="color:#06b6d4;">' + label + '</span> <strong>' + _esc(nextSrc.name) + '</strong>' + kmTxt + '</div>'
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
  var started = _tripStarted();
  // Pre-launch the hero reads as a trailhead briefing (the first source is
  // measured from the route start); live it reads as the next source along
  // the traveled route.
  // The hero sub restates the goal in the LIVE branch ("Next reliable fill:")
  // — heroLabel already starts with "Next", so strip the leading word when
  // composing the PRE-TRIP copy ("first reliable fill:") or it would read
  // "first next reliable fill".
  var heroNoun = catMeta.heroLabel.toLowerCase().replace(/^next\s+/, '');
  var heroSub = next
    ? (started
        ? 'Next ' + heroNoun + ': ' + _esc(next.name) + (next.km != null ? ' (' + _fmtKm(next.km) + ' ahead)' : '')
        : 'Not started \u2014 first ' + heroNoun + ': ' + _esc(next.name) + (next.km != null ? ' (~' + _fmtKm(next.km) + ' from the trailhead)' : ''))
    : (started
        ? 'No ' + _esc(cat) + ' points on this route yet. Tag waypoints on the map (💧 Water) or add one below.'
        : 'No ' + _esc(cat) + ' points tagged yet. Before you leave, mark the 💧 water sources on the route map or add one below.');

  // Segment-aware carry (user request): with a measurable next-source leg,
  // show how much water / food to carry based on the hydration scenario pace.
  // Water → litres between fills (water tab); food → kg between resupplies
  // (resupply tab, the nutrition side of the radar).
  var carryTxt = '';
  if ((cat === 'water' || cat === 'resupply') && next && typeof next.km === 'number' && next.km > 0) {
    var carry = cat === 'water' ? _carryForLeg(next.km) : _foodCarryForLeg(next.km);
    var carryUnit = cat === 'water' ? ' L' : ' kg';
    if (carry != null && carry > 0) {
      // Pre-launch the first leg IS the start of the trip: the carry chip
      // reads "from the trailhead" instead of "between fills". The key is
      // state-aware too (the shared dict is static, so "between fills" and
      // "from the trailhead" are two keys, both translated EN+ES).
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

  // Approaching-supply alert (user request): when the trip is live and the
  // trip-clock estimate puts the next source within ~1.2 km, surface it.
  // The same condition ALSO fires the canonical push/in-app notification via
  // NotificationCenter.waterApproach — that pipeline enforces the Notifications
  // plugin toggle (the user's guard), master + per-type prefs, pro tier and
  // dedup, so repeated radar re-renders can never spam; this call is a
  // best-effort invitation, not a second gate.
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
          window.NotificationCenter.waterApproach(nextAhead.name || 'Water supply', Math.max(0.1, kmAhead));
        }
      } catch (_) { /* notification pipeline is best-effort */ }
    }
  }

  // Intake log (user request): today's logged water / food vs the scenario
  // recommendation, with quick-add buttons. Rendered on the water (L) and
  // resupply (g) tabs — the two resources tracked ON-TRAIL. Before the
  // launch there is nothing to log yet: the prep summary (first fill +
  // carry) is the useful content, so the log stays hidden until the trip
  // has started.
  var intakeHtml = '';
  if ((cat === 'water' || cat === 'resupply') && _tripStarted()) {
    intakeHtml = _renderIntakeLog(cat);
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
    + (cat === 'water' ? _renderAddForm() : '')
    + '</div>';
}

// The intake log block (water litres vs food grams), reading today's log +
// the shared scenario recommendation. Never fabricated: no scenario → the
// recommendation shows only what was logged.
function _renderIntakeLog(cat) {
  var map = _readIntakeLog();
  var day = _todayKey();
  var entry = (day && map[day] && typeof map[day] === 'object') ? map[day] : { waterL: 0, foodG: 0 };
  var waterL = Math.round((Number(entry.waterL) || 0) * 100) / 100;
  var foodG = Math.round(Number(entry.foodG) || 0);
  var scen = _scenarioResult();
  var isWater = cat === 'water';
  // Recommendation: the scenario's total fluids (L) / food (g) — the daily
  // planner totals. Minus means the scenario isn't resolvable → show only
  // the logged value without a target.
  var rec = isWater
    ? (scen && typeof scen.totalWater === 'number' ? scen.totalWater : null)
    : (scen && typeof scen.foodKg === 'number' ? Math.round(scen.foodKg * 1000) : null);
  var cur = isWater ? waterL : foodG;
  var curTxt = isWater ? waterL.toFixed(1) + ' L' : foodG + ' g';
  var recTxt = rec != null ? (isWater ? rec.toFixed(1) + ' L' : rec + ' g') : null;
  var barPct = (rec != null && rec > 0) ? Math.min(100, Math.round((cur / rec) * 100)) : 0;
  // Quick-add increments: water in 0.25/0.5/1 L steps, food in 50/100/200 g.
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

  // Intake quick-add / clear (water + resupply tabs): persist the log entry
  // then re-render the body so the total + progress bar follow immediately.
  slotEl.querySelectorAll('[data-wr-intake-add]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      var amount = Number(btn.getAttribute('data-wr-intake-add')) || 0;
      var isWater = btn.getAttribute('data-wr-intake-cat') === 'water';
      _addIntake(isWater ? amount : 0, isWater ? 0 : amount);
      var bodyEl = slotEl.querySelector('.wr-body');
      if (bodyEl) {
        bodyEl.innerHTML = _renderBody(cat, props);
        _wireBodyControls(slotEl, props, cat);
      }
      try {
        if (typeof window !== 'undefined' && typeof window.globalShowToast === 'function') {
          var cur = _readIntakeLog();
          var day = _todayKey();
          var e = (day && cur[day]) || {};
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
      _clearToday();
      var bodyEl = slotEl.querySelector('.wr-body');
      if (bodyEl) {
        bodyEl.innerHTML = _renderBody(cat, props);
        _wireBodyControls(slotEl, props, cat);
      }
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
