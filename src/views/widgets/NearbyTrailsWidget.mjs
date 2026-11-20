/**
 * NearbyTrailsWidget.mjs — Nearby Trails POIs widget.
 * ========================================================
 * Belongs to the Hydration plugin and complies with BaseWidget chrome & contracts.
 *
 * Displays:
 *   - BaseWidget header with emoji, auto-translated title, and next-source meta
 *   - Collapsible mini-preview for collapsed/overview state ([data-widget-state="mini"])
 *   - On-Trail resource radar by category (water / shelter / camp / food):
 *     every entry comes from the ACTIVE route's waypoints tagged with the
 *     matching point type (💧 water, 🛖 shelter, ⛺ camp, 🍽️ food) — never
 *     fabricated sample data. Distance is km-along-route (cumulative legs).
 *   - Dynamic carry recommendation for the next reliable water/food source
 *   - Intake logging for water/food consumed today
 *
 * Mount contract:
 *   window.mountNearbyTrailsWidget(slotEl, props)
 *   window.unmountNearbyTrailsWidget(slotEl)
 *   window.refreshNearbyTrailsWidget(slotEl, data)
 *
 * props:
 *   { waypoints?: [{lat,lon,name,pointType,customPointType}],  // explicit list wins
 *     route?: { routeFeature? },                               // (reserved: geometry)
 *     poi?: { water?: [...], shelter?: [...], ... },           // legacy injection
 *     category?: 'water'|'shelter'|'camp'|'food' }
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
  + '.nearby-trails-widget{font-family:Inter,-apple-system,BlinkMacSystemFont,system-ui,sans-serif;color:var(--text-primary,#f8fafc);}'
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
  // The resupply plan's consequence, as ONE line (user request 2026-11-20):
  // this card is the on-trail surface, so it says what the plan asks for and
  // where — it does not own the plan or offer a second place to edit it.
  + '.wr-resupply{display:flex;align-items:flex-start;gap:6px;margin-top:7px;padding:6px 9px;border-radius:7px;background:rgba(56,189,248,0.1);border:1px solid rgba(56,189,248,0.28);color:#bae6fd;font-size:9.5px;font-weight:750;line-height:1.3;}'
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
  + '.wr-plan{margin-top:8px;padding:7px 9px;border-radius:8px;background:rgba(255,255,255,0.03);border:1px solid var(--border-subtle,rgba(255,255,255,0.09));}'
  + '.wr-plan-lbl{font-size:9px;font-weight:850;letter-spacing:0.6px;text-transform:uppercase;color:var(--text-secondary,#94a3b8);}'
  + '.wr-plan-list{list-style:none;margin:5px 0 0;padding:0;display:flex;flex-direction:column;gap:4px;}'
  + '.wr-plan-item{margin:0;}'
  + '.wr-plan-btn{margin:0;width:100%;min-height:34px;padding:5px 8px;display:flex;align-items:center;gap:6px;border-radius:6px;background:rgba(255,255,255,0.04);border:1px solid var(--border-subtle,rgba(255,255,255,0.1));color:var(--text-primary,#f8fafc);font:750 10px/1.2 Inter,system-ui,sans-serif;text-align:left;cursor:pointer;}'
  + '.wr-plan-btn:hover{background:rgba(255,255,255,0.08);}'
  + '.wr-plan-btn:focus-visible{outline:2px solid var(--accent,#06b6d4);outline-offset:2px;}'
  + '.wr-plan-item.is-done .wr-plan-btn{border-color:rgba(52,211,153,0.4);background:rgba(52,211,153,0.1);}'
  + '.wr-plan-check{width:14px;flex:0 0 14px;text-align:center;color:#34d399;font-weight:900;}'
  + '.wr-plan-name{flex:1;min-width:0;}'
  + '.wr-plan-meta{color:var(--text-tertiary,#64748b);font-size:9px;font-weight:700;}'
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
  // Nearest tagged point: the card states WHERE the closest point of the
  // selected category is relative to the walker — the hero only ever names the
  // next one AHEAD.
  + '.wr-nearest{display:flex;align-items:center;gap:5px;margin:0 0 6px;padding:5px 8px;border-radius:7px;background:rgba(56,189,248,0.07);border:1px solid rgba(56,189,248,0.22);color:#bae6fd;font-size:9.5px;font-weight:700;line-height:1.3}'
  + '.wr-nearest b{color:#e0f2fe}'
  // Intake: quarter pips + big tap tiles, so the day reads at a glance instead
  // of three identical text buttons under a thin bar.
  + '.wr-intake-pips{display:flex;gap:3px;margin-top:4px}'
  + '.wr-intake-pip{flex:1;height:5px;border-radius:99px;background:rgba(255,255,255,0.08)}'
  + '.wr-intake-pip.is-fill{background:linear-gradient(90deg,#06b6d4,#34d399)}'
  + '.wr-intake-toGo{margin-top:4px;font-size:8.5px;font-weight:750;color:var(--text-tertiary,#64748b)}'
  + '.wr-intake-tiles{display:grid;grid-template-columns:repeat(3,1fr) auto;gap:4px;margin-top:6px}'
  + '.wr-intake-tile{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:1px;min-height:34px;padding:4px 2px;}'
  + '.wr-intake-tile-ico{font-size:11px;line-height:1}'
  + '.wr-intake-tile-amt{font-size:8.5px;font-weight:800;line-height:1}'
  // Plan: the next unconsumed row leads, each row states its meal slot, and the
  // planner door sits on the section head (the timeline answer is one tap away).
  + '.wr-plan-head{display:flex;align-items:center;justify-content:space-between;gap:6px}'
  + '.wr-plan-door{margin:0;width:auto;min-height:26px;padding:3px 8px;border-radius:99px;background:rgba(6,182,212,0.12);border:1px solid rgba(6,182,212,0.32);color:#7dd3fc;font:800 8.5px/1 Inter,system-ui,sans-serif;cursor:pointer}'
  + '.wr-plan-door:hover{background:rgba(6,182,212,0.22);border-color:#38bdf8}'
  + '.wr-plan-door:focus-visible{outline:2px solid var(--accent,#06b6d4);outline-offset:2px}'
  + '.wr-plan-empty{margin-top:5px;font-size:9.5px;color:var(--text-tertiary,#64748b)}'
  + '.wr-plan-item.is-next .wr-plan-btn{border-color:rgba(56,189,248,0.55);background:rgba(56,189,248,0.12)}'
  + '.wr-plan-next{margin-left:auto;padding:1px 6px;border-radius:99px;background:rgba(56,189,248,0.18);color:#7dd3fc;font-size:8px;font-weight:850;letter-spacing:.4px;text-transform:uppercase}'
  + '.wr-plan-slot{color:#7dd3fc;font-size:8.5px;font-weight:750}'
  + '.wr-intake-btn{margin:0;width:auto;height:auto;padding:3px 7px;border-radius:5px;background:rgba(6,182,212,0.12);border:1px solid rgba(6,182,212,0.3);color:#7dd3fc;font:750 8.5px/1 Inter,system-ui,sans-serif;cursor:pointer;transition:background .15s ease,border-color .15s ease}'
  + '.wr-intake-btn:hover{background:rgba(6,182,212,0.22);border-color:#38bdf8}'
  + '.wr-intake-btn.clear{background:transparent;border-color:rgba(255,255,255,0.12);color:var(--text-tertiary,#64748b);margin-left:auto}'
  + '.wr-plan{margin-top:8px;padding:7px 9px;border-radius:8px;background:rgba(255,255,255,0.03);border:1px solid var(--border-subtle,rgba(255,255,255,0.09));}'
  + '.wr-plan-lbl{font-size:9px;font-weight:850;letter-spacing:0.6px;text-transform:uppercase;color:var(--text-secondary,#94a3b8);}'
  + '.wr-plan-list{list-style:none;margin:5px 0 0;padding:0;display:flex;flex-direction:column;gap:4px;}'
  + '.wr-plan-item{margin:0;}'
  + '.wr-plan-btn{margin:0;width:100%;min-height:34px;padding:5px 8px;display:flex;align-items:center;gap:6px;border-radius:6px;background:rgba(255,255,255,0.04);border:1px solid var(--border-subtle,rgba(255,255,255,0.1));color:var(--text-primary,#f8fafc);font:750 10px/1.2 Inter,system-ui,sans-serif;text-align:left;cursor:pointer;}'
  + '.wr-plan-btn:hover{background:rgba(255,255,255,0.08);}'
  + '.wr-plan-btn:focus-visible{outline:2px solid var(--accent,#06b6d4);outline-offset:2px;}'
  + '.wr-plan-item.is-done .wr-plan-btn{border-color:rgba(52,211,153,0.4);background:rgba(52,211,153,0.1);}'
  + '.wr-plan-check{width:14px;flex:0 0 14px;text-align:center;color:#34d399;font-weight:900;}'
  + '.wr-plan-name{flex:1;min-width:0;}'
  + '.wr-plan-meta{color:var(--text-tertiary,#64748b);font-size:9px;font-weight:700;}'
  + '.wr-intake-btn:focus-visible{outline:2px solid var(--accent,#06b6d4);outline-offset:1px}';

// PR-TF.4 — resource categories aligned with RouteUiHelpers.POINT_TYPES.
// Categories mirror the canonical RouteUiHelpers.POINT_TYPES so the map
// picker and this widget never disagree. Carry/intake logic is scoped to
// water + food; the rest render as plain POI lists.
var POI_CATEGORIES = [];
var CATEGORY_POINT_TYPES = {};
var POINT_TYPE_LABELS = {};
var HERO_LABELS = {
  water: 'Next Reliable Fill',
  shelter: 'Next Shelter',
  food: 'Next Resupply Point',
  landmark: 'Nearby Landmark',
  summit: 'Summit',
  trailhead: 'Trailhead',
  hazard: 'Hazard'
};
(function syncCategories() {
  var RU = (typeof window !== 'undefined' && window.RouteUiHelpers) || null;
  var types = (RU && Array.isArray(RU.POINT_TYPES)) ? RU.POINT_TYPES : [];
  for (var i = 0; i < types.length; i++) {
    var pt = types[i];
    var id = pt.key;
    POI_CATEGORIES.push({
      id: id,
      label: pt.labelKey ? (pt.key.charAt(0).toUpperCase() + pt.key.slice(1)) : id,
      icon: pt.icon || '📍',
      heroLabel: HERO_LABELS[id] || (id.charAt(0).toUpperCase() + id.slice(1))
    });
    CATEGORY_POINT_TYPES[id] = [id];
    POINT_TYPE_LABELS[id] = pt.labelKey ? pt.key.charAt(0).toUpperCase() + pt.key.slice(1) : id;
  }
})();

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

// ── Carry / hydration helpers ────────────────────────────────────────
var CARRY_SPEED_KMH = 3.2;
function _scenarioResult() {
  try {
    if (typeof window === 'undefined' || !window.HydrationScenarioCalculator) return null;
    var hsc = window.HydrationScenarioCalculator;
    if (typeof hsc.tripDraftScenario !== 'function' || typeof hsc.calculate !== 'function') return null;
    // The trail's pace comes from the TRIP draft: this radar answers "what does
    // the next leg need", and a dialled dashboard scenario is a different
    // question. (The old saved-scenario fallback here was dead code — it sat in
    // an `else` after this call — and the widget-side state it read is gone.)
    return hsc.calculate(hsc.tripDraftScenario({}, { weatherPrimary: true })) || null;
  } catch (_) { return null; }
}
// THE INTAKE ROW'S TARGET IS THE PLAN'S NUMBER (user report 2026-11: "the
// recommendation is different than what the meal and hydration water cell is
// saying ... it should match"). It used to read `totalWater` from a scenario
// built out of an EMPTY draft, so it planned the engine's default outing beside
// a planner that planned this trip's own hours — a 2 h 24 walk stated 1.6 L
// here and 0.4 L in the Water Carry cell it is supposed to agree with.
//
// Same two sources as the Hydration & Nutrition card, in the same order:
//  1. the amount the person CONFIRMED with the planner's steppers, which lives
//     in `td_hnp_plan_adjust` (the planner is its only writer — the same record
//     the Hydration Tracker card and the Trip Dialer's live cell read);
//  2. the engine's human water for THIS trip's draft (`humanWater`, not
//     `totalWater`: that one bundles the pets' share, and this row logs what a
//     PERSON drank).
function _planWaterLiters(props) {
  var draft = _readDraft(props) || {};
  try {
    var M = (typeof window !== 'undefined') ? window.MealLibrary : null;
    var key = '';
    if (M && typeof M.surfaceTripKey === 'function') key = M.surfaceTripKey(draft) || '';
    if (!key && M && typeof M.mealTripKey === 'function') key = M.mealTripKey(draft) || '';
    var ls = (typeof window !== 'undefined') ? window.localStorage : null;
    if (key && ls) {
      var all = JSON.parse(String(ls.getItem('td_hnp_plan_adjust') || '') || '{}');
      var mine = (all && typeof all === 'object' && !Array.isArray(all)) ? all[key] : null;
      var chosen = mine ? Number(mine.water) : NaN;
      if (isFinite(chosen) && chosen > 0) return chosen;
    }
  } catch (_) { /* unreadable record — the engine answers */ }
  try {
    var hsc = (typeof window !== 'undefined') ? window.HydrationScenarioCalculator : null;
    if (!hsc || typeof hsc.calculate !== 'function' || typeof hsc.tripDraftScenario !== 'function') return null;
    var scen = hsc.calculate(hsc.tripDraftScenario(draft)) || {};
    if (typeof scen.humanWater === 'number' && isFinite(scen.humanWater) && scen.humanWater > 0) return scen.humanWater;
    return (typeof scen.totalWater === 'number' && isFinite(scen.totalWater)) ? scen.totalWater : null;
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
    // DAY-FIRST for the legacy "DD/MM/YYYY HH:MM" stamp: `new Date('05/11/2026')`
    // reads it MONTH-first, so a trip started on 5 November looked 178 days old
    // (the same misread the Active Trip hero had — user report 2026-11). The
    // hero's parser is published; the local copy is the same rule for a boot
    // where that module has not loaded.
    var t = null;
    try {
      if (typeof window !== 'undefined' && typeof window.atParseDeployStamp === 'function') {
        t = window.atParseDeployStamp(raw);
      }
    } catch (_) { t = null; }
    if (t == null) {
      var s = String(raw).trim();
      var m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:[ ,]+(\d{1,2}):(\d{2})(?::(\d{2}))?)?/.exec(s);
      if (m) {
        t = new Date(Number(m[3]), Number(m[2]) - 1, Number(m[1]),
          Number(m[4] || 0), Number(m[5] || 0), Number(m[6] || 0)).getTime();
      } else {
        t = new Date(isNaN(Number(s)) ? s : Number(s)).getTime();
      }
    }
    if (!isFinite(t)) return null;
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
var TRIP_DRAFT_KEY = 'td_shell_designer_draft';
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
// 1.5 L of the previous one (user report). Scoped entries therefore use a
// composite `day::trip` key: two trips can be opened on the same calendar day
// without either one overwriting the other. A legacy day-only entry remains
// readable and is adopted by the first trip that reads it, so no logged litre
// disappears on upgrade.
function _intakeEntryKey(day, scope) {
  return day + '::' + scope;
}
function _scopedTodayEntry(map, props) {
  var day = _todayKey();
  if (!day) return null;
  var scope = _tripScope(props);
  var scopedKey = _intakeEntryKey(day, scope);
  var entry = (map[scopedKey] && typeof map[scopedKey] === 'object') ? map[scopedKey] : null;
  if (entry) return entry.trip && entry.trip !== scope ? null : entry;

  // Compatibility path: entries written before trip scoping used the day as
  // the key. Adopt an unstamped entry, but never let a stamped entry belonging
  // to another trip leak into this one.
  var legacy = (map[day] && typeof map[day] === 'object') ? map[day] : null;
  if (!legacy) return null;
  if (!legacy.trip) {
    legacy.trip = scope;
    _writeIntakeLog(map);
    return legacy;
  }
  return legacy.trip === scope ? legacy : null;
}
function _addIntake(amountL, amountG, props) {
  var map = _readIntakeLog();
  var day = _todayKey();
  if (!day) return;
  var scope = _tripScope(props);
  var key = _intakeEntryKey(day, scope);
  // A day belonging to another trip is never reused. The first entry for this
  // trip gets its own composite key, so returning to the other trip finds its
  // own litres again.
  var entry = _scopedTodayEntry(map, props) || { waterL: 0, foodG: 0, trip: scope };
  entry.trip = scope;
  // Clamped at zero: a plan row takes its litres back when it is unticked, and
  // the day's log may have been cleared in between — the total never goes below
  // nothing drunk.
  entry.waterL = Math.max(0, Math.round(((entry.waterL || 0) + (amountL || 0)) * 100) / 100);
  entry.foodG = Math.max(0, Math.round((entry.foodG || 0) + (amountG || 0)));
  map[key] = entry;
  _writeIntakeLog(map);
}
function _clearToday(props) {
  var map = _readIntakeLog();
  var day = _todayKey();
  if (!day) return;
  var scope = _tripScope(props);
  var key = _intakeEntryKey(day, scope);
  var entry = map[key];
  // Legacy day-only entries can still be cleared, but only by their owning
  // trip. Never remove another trip's composite entry.
  if (!entry) {
    entry = map[day];
    if (!entry || (entry.trip && entry.trip !== scope)) return;
    delete map[day];
  } else {
    if (entry.trip && entry.trip !== scope) return;
    delete map[key];
  }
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
  // ONE empty state per card (user report: "we repeat that we don't have
  // waypoints many times"): with nothing tagged, the BODY states the fact and
  // what to do about it, so the header carries no badge at all — the retired
  // 'NO SOURCES TAGGED' chip was the first of four statements of the same
  // thing (header + mini capsule + hero line + list line). A header badge is
  // for a fact the body cannot state, which is exactly this one's opposite.
  var meta = nextSrc && nextSrc.km != null
    ? '<span class="w-meta accent">' + (_tripStarted() ? 'NEXT: ' : 'FIRST: ') + _fmtKm(nextSrc.km) + '</span>'
    : '';
  if (typeof window !== 'undefined' && window.BaseWidget &&
      typeof window.BaseWidget.header === 'function') {
    return window.BaseWidget.header('📍', 'Nearby Trails POIs', meta, {
      titleId: 'nearby-trails-title',
      i18nKey: 'widget.title.nearbyTrails'
    });
  }
  return '<div class="w-h"><span class="w-emoji" aria-hidden="true">📍</span><span class="w-title" id="nearby-trails-title">Nearby Trails POIs</span>' + meta + '</div>';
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

function _renderCategoryTabs(activeId, populatedCats) {
  if (!populatedCats || !populatedCats.length) return '';
  var activeCat = populatedCats.some(function(c) { return c.id === activeId; }) ? activeId : populatedCats[0].id;
  return '<div class="wr-tabs" role="tablist" aria-label="Resource categories">'
    + populatedCats.map(function (cat) {
      var active = cat.id === activeCat;
      return '<button type="button" class="wr-tab' + (active ? ' active' : '') + '" role="tab" aria-selected="' + (active ? 'true' : 'false') + '" data-wr-cat="' + cat.id + '" title="' + _esc(cat.label) + '">'
        + '<span aria-hidden="true">' + cat.icon + '</span> ' + _esc(cat.label)
        + '</button>';
    }).join('')
    + '</div>';
}

// Renders the selected category's sources. The empty case is NOT handled here:
// a card with nothing tagged states that once, in the body's own empty box
// (`_renderBody`), so this list only ever renders rows. Its old per-category
// "No water waypoints on this route yet." line was the fourth copy of the
// same fact, one scroll below the hero's line saying it.
function _renderPoiList(cat, sources) {
  var list = sources || [];
  var icon = POI_CATEGORIES.reduce(function (found, c) { return c.id === cat ? c.icon : found; }, '📍');
  return '<div class="wr-poi-list">'
    + list.map(function (src) {
      var relClass = _poiStatusClass(src.status);
      var rel = _poiStatusLabel(src.status);
      var kmBadge = src.km != null
        ? '<span class="wr-dist-badge">+' + _fmtKm(src.km) + '</span>'
        : '';
      return '<div class="wr-source-card wr-source-card--poi ' + src.status + '" data-wr-poi-id="' + _esc(src.id) + '">'
        + '  <div class="wr-src-left">'
        + '    <div class="wr-src-name"><span>' + icon + '</span> ' + _esc(src.name) + '</div>'
        + '    <div class="wr-src-meta">'
        + '      <span>' + _esc(src.type) + '</span>' + (src.flow ? ' · <span style="color:var(--accent,#06b6d4);">' + _esc(src.flow) + '</span>' : '') + (src.lastReport ? ' · <span>🕒 ' + _esc(src.lastReport) + '</span>' : '')
        + '    </div>'
        + '  </div>'
        + '  <div class="wr-src-right">'
        + (kmBadge ? kmBadge : '')
        + '    <span class="wr-reliability-tag ' + relClass + '">' + rel + '</span>'
        + '  </div>'
        + '</div>';
    }).join('')
    + '</div>';
}

/**
 * The nearest TAGGED point across every category, as one line.
 *
 * The hero answers for the selected tab; the user asked the card to "mention if
 * we have POIs nearby", which is the cross-category question (a shelter 300 m
 * ahead matters while the water tab is open). Reads the same source builder the
 * tabs and the hero read; no source with a distance means no line — the empty
 * state already says there is nothing tagged.
 */
function _nearestPoiHtml(props, catId) {
  var cat = catId || 'water';
  var catMeta = POI_CATEGORIES.reduce(function (found, c) { return c.id === cat ? c : found; }, POI_CATEGORIES[0]);
  var list = (props && props.poi && Array.isArray(props.poi[cat]))
    ? props.poi[cat]
    : _buildCategorySources(cat, props || {});
  var traveled = _estimatedTraveledKm();
  var best = null;
  var bestDelta = null;
  for (var i = 0; i < list.length; i++) {
    var s = list[i];
    if (!s || typeof s.km !== 'number' || !isFinite(s.km)) continue;
    // NEAREST TO THE WALKER, not nearest to the trailhead: on trail the useful
    // question is which one is close now (ahead or already behind), which is
    // also what the hero's "next ahead" does not answer.
    var delta = (traveled != null) ? (s.km - traveled) : s.km;
    if (!best || Math.abs(delta) < Math.abs(bestDelta)) { best = s; bestDelta = delta; }
  }
  if (!best) return '';
  var lbl = _t('widget.nearbyTrails.nearestPoi', 'Nearest tagged point');
  var rel = '';
  if (traveled != null && isFinite(bestDelta)) {
    rel = ' · ' + (bestDelta >= 0
      ? _t('widget.nearbyTrails.poiAhead', '{km} ahead').replace('{km}', _fmtKm(Math.abs(bestDelta)))
      : _t('widget.nearbyTrails.poiBehind', '{km} behind').replace('{km}', _fmtKm(Math.abs(bestDelta))));
  } else {
    rel = ' · ' + _fmtKm(best.km);
  }
  return '<div class="wr-nearest" role="note"><span aria-hidden="true">📍</span> <span>'
    + _esc(lbl) + ': <b>' + _esc(best.name) + '</b>'
    + ' · ' + catMeta.icon + ' ' + _esc(catMeta.label) + rel
    + '</span></div>';
}

/**
 * The resupply plan's NEXT consequence, as one line.
 *
 * The plan itself is the hydration scenario's (`resupply.legsNeedingResupply`,
 * already split by the user's tagged stops and capped by the carry limits);
 * this card is the on-trail surface, so it states the next leg's shortfall and
 * the stop it runs to, and nothing else. No leg, no shortfall or no bridge →
 * no line: a resupply suggestion the engine did not make would be a second
 * plan, which is exactly what this card must not become.
 */
function _resupplyLineHtml() {
  try {
    var hsc = (typeof window !== 'undefined') ? window.HydrationScenarioCalculator : null;
    if (!hsc || typeof hsc.calculate !== 'function' || typeof hsc.readTripDraftScenario !== 'function') return '';
    var res = hsc.calculate(hsc.readTripDraftScenario()) || {};
    var rs = res.resupply;
    if (!rs || !rs.totalResupplyPoints || !Array.isArray(rs.legsNeedingResupply)) return '';
    var leg = null;
    for (var i = 0; i < rs.legsNeedingResupply.length; i++) {
      var l = rs.legsNeedingResupply[i];
      if (l && l.nextStopLabel) { leg = l; break; }
    }
    if (!leg) return '';
    var items = [];
    if (leg.waterShortfallL > 0) items.push(_t('widget.hydration.resupplyLegWater', '{n}L water').replace('{n}', leg.waterShortfallL.toFixed(1)));
    if (leg.foodShortfallKg > 0) items.push(_t('widget.hydration.resupplyLegFood', '{n}kg food').replace('{n}', leg.foodShortfallKg.toFixed(2)));
    if (!items.length) return '';
    var txt = _t('widget.nearbyTrails.resupplyNext', 'Resupply · gather {items} before {stop}')
      .replace('{items}', items.join(' · ')).replace('{stop}', leg.nextStopLabel);
    return '<div class="wr-resupply" role="note" title="' + _esc(txt) + '">\u26A0\uFE0F <span>' + _esc(txt) + '</span></div>';
  } catch (_) { return ''; }
}

function _renderBody(catId, props) {
  var populated = POI_CATEGORIES.filter(function(cat) {
    return _buildCategorySources(cat.id, props || {}).length > 0;
  });
  var cat = catId || 'water';
  if (populated.length > 0 && !populated.some(function(c) { return c.id === cat; })) {
    cat = populated[0].id;
  }
  var catMeta = POI_CATEGORIES.reduce(function (found, c) { return c.id === cat ? c : found; }, POI_CATEGORIES[0]);
  var sources = (props && props.poi && Array.isArray(props.poi[cat]))
    ? props.poi[cat]
    : _buildCategorySources(cat, props);
  var next = sources[0] || null;
  var started = _tripStarted();

  var heroNoun = catMeta.heroLabel.toLowerCase().replace(/^next\s+/, '');
  // The card's ONE empty statement, and the exception to the rule above: when
  // the selected category has no source there is no hero to state a next/first
  // point, so this sentence takes the hero's place (and its "what to do"
  // clause) instead of being printed a second time under it. It used to be the
  // HERO's sub line while the list below said the same thing again.
  var emptyCopy = started
    ? 'No ' + _esc(cat) + ' points on this route yet. Tag waypoints on the map.'
    : 'No ' + _esc(cat) + ' points tagged yet. Before you leave, mark sources on the route map.';
  var heroSub = next
    ? (started
        ? 'Next ' + heroNoun + ': ' + _esc(next.name) + (next.km != null ? ' (' + _fmtKm(next.km) + ' ahead)' : '')
        : 'Not started — first ' + heroNoun + ': ' + _esc(next.name) + (next.km != null ? ' (~' + _fmtKm(next.km) + ' from the trailhead)' : ''))
    : emptyCopy;

  var carryTxt = '';
  if ((cat === 'water' || cat === 'food') && next && typeof next.km === 'number' && next.km > 0) {
    var carry = cat === 'water' ? _carryForLeg(next.km) : _foodCarryForLeg(next.km);
    var carryUnit = cat === 'water' ? ' L' : ' kg';
    if (carry != null && carry > 0) {
      var carryKey = cat === 'water'
        ? (started ? 'widget.nearbyTrails.carryLabel' : 'widget.nearbyTrails.carryStartLabel')
        : (started ? 'widget.nearbyTrails.foodCarryLabel' : 'widget.nearbyTrails.carryStartLabel');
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
        + _esc(_t('widget.nearbyTrails.alertAhead', 'Refill ahead: {name} ~{km} km (from trip clock)').replace('{name}', nextAhead.name || '').replace('{km}', _fmtKm(Math.max(0.1, kmAhead))))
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
  var planHtml = '';
  if ((cat === 'water' || cat === 'food') && _tripStarted()) {
    intakeHtml = _renderIntakeLog(cat, props);
    planHtml = _renderPlanLog(props);
  }

  // The hero states a source — its label ("Next Reliable Fill"), its value and
  // the badge (ROUTE DATA / PRE-TRIP) are all claims ABOUT that source. With
  // none there is nothing to claim, so the hero block is not rendered at all:
  // a "Next Reliable Fill —" heading over an empty list was three lines
  // stating nothing, above a line stating the actual fact.
  var hero = '';
  if (next) {
    if (cat === 'water') {
      hero = '<div class="wr-hero-carry">'
        + '  <div class="wr-hero-main">'
        + '    <div class="wr-hero-lbl">' + (started ? 'Next Reliable Fill' : 'First Reliable Fill') + '</div>'
        + '    <div class="wr-hero-val">' + _esc(next.name) + '</div>'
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
        + '    <div class="wr-hero-val" style="font-size:14px;">' + _esc(next.name) + '</div>'
        + '    <div class="wr-hero-sub">' + heroSub + '</div>'
        + carryTxt
        + alertTxt
        + '  </div>'
        + '  <span class="card-badge green" style="font-size:9px;">' + _esc(catMeta.label.toUpperCase()) + '</span>'
        + '</div>';
    }
  }

  return '<div class="wr-body">'
    + _renderCategoryTabs(cat, populated)
    + _nearestPoiHtml(props, cat)
    + hero
    + _resupplyLineHtml()
    + intakeHtml
    + planHtml
    + (next ? _renderPoiList(cat, sources) : '<div class="wr-empty-cat" role="status">' + emptyCopy + '</div>')
    + '</div>';
}

// THE PLAN'S OWN ROWS, LOGGABLE FROM HERE (user request 2026-11: "show the
// plugin's plan rows inside the Nearby Trails widget so logging and meals happen
// in one place"). The card used to offer only a grams/ litres quick-add, so
// eating the plan's bar and drinking its water were two different gestures on
// two surfaces. Each row below is ONE button that marks THAT item consumed in
// the Hydration & Nutrition day — a specific meal, never a grams budget
// smallest-first guess.
//
// The rows are READ, never re-derived: the water carries come from the engine
// the planner draws (`deriveHydrationRows`) and the meals from the pick store
// (`MealLibrary.getSelection` + `listLibrary`), which is the same pair the cards
// read. The consumed flags are the planner's own day map; `hnpConsumptionStore`
// is the writer when the panel published it, with the same localStorage fallback
// the panel itself uses, so a boot without the store still logs.
function _planLogItems(props) {
  var out = [];
  var draft = _readDraft(props) || {};
  try {
    var hsc = (typeof window !== 'undefined') ? window.HydrationScenarioCalculator : null;
    if (hsc && typeof hsc.tripDraftScenario === 'function' && typeof hsc.calculate === 'function'
        && typeof hsc.deriveHydrationRows === 'function') {
      var rows = hsc.deriveHydrationRows(hsc.calculate(hsc.tripDraftScenario(draft)), _t) || [];
      for (var i = 0; i < rows.length; i++) {
        var r = rows[i] || {};
        if (r._hydKey !== 'water' || !r.name) continue;
        out.push({ name: String(r.name), meta: '', isWater: true });
      }
    }
  } catch (_) { /* no engine → no water rows */ }
  try {
    var M = (typeof window !== 'undefined') ? window.MealLibrary : null;
    if (M && typeof M.getSelection === 'function' && typeof M.listLibrary === 'function') {
      var key = '';
      try { if (typeof M.surfaceTripKey === 'function') key = M.surfaceTripKey(draft) || ''; } catch (_) { key = ''; }
      if (!key) { try { if (typeof M.mealTripKey === 'function') key = M.mealTripKey(draft) || ''; } catch (_) { key = ''; } }
      var sel = M.getSelection(key) || {};
      var lib = M.listLibrary() || [];
      var byId = {};
      for (var l = 0; l < lib.length; l++) { if (lib[l] && lib[l].id) byId[lib[l].id] = lib[l]; }
      for (var id in sel) {
        if (!Object.prototype.hasOwnProperty.call(sel, id)) continue;
        var n = Number(sel[id]) || 0;
        if (n <= 0 || !byId[id]) continue;
        var meal = byId[id];
        var name = String(meal.name || (meal.en && meal.en.name) || '').trim();
        if (!name) continue;
        var g = Math.round((Number(meal.grams) || 0) * n);
        out.push({ name: name, meta: g > 0 ? g + ' g' : '', slotLabel: _mealSlotLabel(meal.slot) });
      }
    }
  } catch (_) { /* no picks → the water rows alone */ }
  return out;
}

/** Is this plan row already logged for today, in the planner's day map? */
/** The litres a plan row's own name states ("Water Carry 0.4L" -> 0.4,
 *  "500ml" -> 0.5). 0 when it states none — nothing is invented. */
function _planLitres(name) {
  var m = /(\d+(?:[.,]\d+)?)\s*(ml|l)\b/i.exec(String(name || ''));
  if (!m) return 0;
  var n = Number(String(m[1]).replace(',', '.'));
  if (!(isFinite(n) && n > 0)) return 0;
  return /^ml$/i.test(m[2]) ? n / 1000 : n;
}

/** Is this plan row already logged for today, in the planner's day map? */
function _planConsumed(name) {
  try {
    var day = _todayKey();
    var store = (typeof window !== 'undefined') ? window.hnpConsumptionStore : null;
    if (store && typeof store.getConsumption === 'function') {
      return (store.getConsumption(day) || {})[name] === true;
    }
    var ls = (typeof window !== 'undefined') ? window.localStorage : null;
    var doc = ls ? JSON.parse(String(ls.getItem('td_hnp_consumption_state') || '') || '{}') : {};
    return !!(doc && doc[day] && doc[day][name] === true);
  } catch (_) { return false; }
}

/** Mark ONE plan row consumed / not consumed for today. The store is the
 *  writer when it is published (it announces `td:hnp-consumption-changed`); the
 *  fallback writes the same key and announces the same event, so a panel that
 *  is open repaints either way. */
function _togglePlanConsumed(name) {
  try {
    var day = _todayKey();
    var store = (typeof window !== 'undefined') ? window.hnpConsumptionStore : null;
    if (store && typeof store.toggleConsumption === 'function') {
      store.toggleConsumption(day, name);
      return true;
    }
    var ls = (typeof window !== 'undefined') ? window.localStorage : null;
    if (!ls) return false;
    var doc = JSON.parse(String(ls.getItem('td_hnp_consumption_state') || '') || '{}');
    if (!doc || typeof doc !== 'object') doc = {};
    if (!doc[day] || typeof doc[day] !== 'object') doc[day] = {};
    doc[day][name] = !(doc[day][name] === true);
    ls.setItem('td_hnp_consumption_state', JSON.stringify(doc));
    if (typeof window.dispatchEvent === 'function' && typeof window.CustomEvent === 'function') {
      window.dispatchEvent(new window.CustomEvent('td:hnp-consumption-changed'));
    }
    return true;
  } catch (_) { return false; }
}

/** The meal slot as the timeline words it ("Breakfast" / "On trail" / "Dinner"). */
function _mealSlotLabel(slot) {
  if (slot === 'breakfast') return _t('widget.nearbyTrails.slotBreakfast', 'Breakfast');
  if (slot === 'trail') return _t('widget.nearbyTrails.slotTrail', 'On trail');
  if (slot === 'dinner') return _t('widget.nearbyTrails.slotDinner', 'Dinner');
  return '';
}

function _renderPlanLog(props) {
  var items = _planLogItems(props);
  // NEXT THING FIRST (user request: "show the next recommended meals"): the
  // rows the user still has to eat/drink lead, consumed rows follow. The first
  // one is tagged Next up — that is the timeline's answer on trail, without
  // re-deriving any schedule here.
  var open = [];
  var doneRows = [];
  for (var oi = 0; oi < items.length; oi++) {
    (_planConsumed(items[oi].name) ? doneRows : open).push(items[oi]);
  }
  var ordered = open.concat(doneRows);
  var nextName = open.length ? open[0].name : '';
  var lis = '';
  for (var i = 0; i < ordered.length; i++) {
    var it = ordered[i];
    var done = _planConsumed(it.name);
    var isNext = !done && it.name === nextName;
    var aria = _t('widget.nearbyTrails.planLogAria', 'Log {name} as consumed today').replace('{name}', it.name);
    lis += '<li class="wr-plan-item' + (done ? ' is-done' : '') + (isNext ? ' is-next' : '') + '">'
      + '<button type="button" class="wr-plan-btn" data-wr-plan-log="' + _esc(it.name) + '"' + (it.isWater ? ' data-wr-plan-water="1"' : '') + ' aria-pressed="' + (done ? 'true' : 'false') + '" aria-label="' + _esc(aria) + '">'
      + '<span class="wr-plan-check" aria-hidden="true">' + (done ? '✓' : '·') + '</span>'
      + '<span class="wr-plan-name">' + _esc(it.name) + '</span>'
      + (it.slotLabel ? '<span class="wr-plan-slot">' + _esc(it.slotLabel) + '</span>' : '')
      + (it.meta ? '<span class="wr-plan-meta">' + _esc(it.meta) + '</span>' : '')
      + (isNext ? '<span class="wr-plan-next">' + _esc(_t('widget.nearbyTrails.nextUp', 'Next up')) + '</span>' : '')
      + '</button></li>';
  }
  var label = _t('widget.nearbyTrails.planSection', 'From your plan');
  var doorAria = _t('widget.nearbyTrails.openMealPlannerAria', 'Open the meal planner for this trip');
  // The door renders even with nothing picked: an empty plan is exactly when
  // the planner is worth opening, and it is also the user's route to full
  // control over the same rows (user request).
  return '<div class="wr-plan" role="group" aria-label="' + _esc(label) + '">'
    + '<div class="wr-plan-head">'
      + '<span class="wr-plan-lbl">' + _esc(label) + '</span>'
      + '<button type="button" class="wr-plan-door" data-wr-meals-open="1" aria-label="' + _esc(doorAria) + '" title="' + _esc(doorAria) + '">\uD83C\uDF71 ' + _esc(_t('widget.nearbyTrails.openMealPlanner', 'Meal planner')) + '</button>'
    + '</div>'
    + (lis ? '<ul class="wr-plan-list">' + lis + '</ul>'
      : '<div class="wr-plan-empty">' + _esc(_t('widget.nearbyTrails.planEmpty', 'No meals picked yet — open the meal planner to choose them.')) + '</div>')
    + '</div>';
}

function _renderIntakeLog(cat, props) {
  var entry = _scopedTodayEntry(_readIntakeLog(), props) || { waterL: 0, foodG: 0 };
  var waterL = Math.round((Number(entry.waterL) || 0) * 100) / 100;
  var foodG = Math.round(Number(entry.foodG) || 0);
  var scen = _scenarioResult();
  var isWater = cat === 'water';
  var rec = isWater
    ? _planWaterLiters(props)
    : (scen && typeof scen.foodKg === 'number' ? Math.round(scen.foodKg * 1000) : null);
  var cur = isWater ? waterL : foodG;
  var curTxt = isWater ? waterL.toFixed(1) + ' L' : foodG + ' g';
  var recTxt = rec != null ? (isWater ? rec.toFixed(1) + ' L' : rec + ' g') : null;
  var barPct = (rec != null && rec > 0) ? Math.min(100, Math.round((cur / rec) * 100)) : 0;
  var steps = isWater
    ? [{ v: 0.25, lbl: '+0.25L' }, { v: 0.5, lbl: '+0.5L' }, { v: 1, lbl: '+1L' }]
    : [{ v: 50, lbl: '+50g' }, { v: 100, lbl: '+100g' }, { v: 200, lbl: '+200g' }];
  // The increments stay the same numbers (they are the card's contract with the
  // journal and the planner); only the presentation changed into big tap tiles
  // with a glyph, so water and food read as two different gestures.
  var glyph = isWater ? '\uD83D\uDCA7' : '\uD83C\uDF7D';
  var tiles = steps.map(function (s) {
    return '<button type="button" class="wr-intake-btn wr-intake-tile" data-wr-intake-add="' + s.v + '" data-wr-intake-cat="' + cat + '">'
      + '<span class="wr-intake-tile-ico" aria-hidden="true">' + glyph + '</span>'
      + '<span class="wr-intake-tile-amt">' + s.lbl + '</span></button>';
  }).join('')
    + '<button type="button" class="wr-intake-btn clear" data-wr-intake-clear="' + cat + '" aria-label="' + _esc(_t('widget.nearbyTrails.intakeClear', 'Clear today\'s log')) + '">✕</button>';
  // Quarter pips: the day as four filled blocks, so progress reads without
  // parsing the litres. Decorative — the value above is the announced fact.
  var pips = '';
  for (var pi = 0; pi < 4; pi++) {
    pips += '<span class="wr-intake-pip' + (barPct >= (pi + 1) * 25 ? ' is-fill' : '') + '"></span>';
  }
  var toGoTxt = '';
  if (rec != null && rec > 0) {
    var remaining = Math.max(0, rec - cur);
    toGoTxt = remaining <= 0
      ? _esc(_t('widget.nearbyTrails.intakePlanDone', 'Plan complete'))
      : _esc(_t('widget.nearbyTrails.intakeToGo', '{x} to go today')
          .replace('{x}', isWater ? remaining.toFixed(1) + ' L' : Math.round(remaining) + ' g'));
  }
  var lbl = isWater
    ? _esc(_t('widget.nearbyTrails.intakeWater', 'Water logged today'))
    : _esc(_t('widget.nearbyTrails.intakeFood', 'Food logged today'));
  return '<div class="wr-intake"><div class="wr-intake-row">'
    + '<span class="wr-intake-lbl">' + lbl + '</span>'
    + '<span class="wr-intake-val">' + curTxt + (recTxt ? ' <span class="rec">/ ' + recTxt + ' rec</span>' : '') + '</span>'
    + '</div>'
    + '<div class="wr-intake-bar" aria-hidden="true"><div class="wr-intake-fill" style="width:' + barPct + '%"></div></div>'
    + '<div class="wr-intake-pips" aria-hidden="true">' + pips + '</div>'
    + (toGoTxt ? '<div class="wr-intake-toGo">' + toGoTxt + '</div>' : '')
    + '<div class="wr-intake-tiles">' + tiles + '</div>'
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
      // Mirror to the journal intake log so the Active Trip timeline can show
      // timestamped hydration/nutrition entries (wr-intake has its own totals).
      try {
        if (typeof window !== 'undefined' && window.JournalService
            && typeof window.JournalService.appendIntake === 'function') {
          if (isWater) {
            window.JournalService.appendIntake({ kind: 'water', amountMl: Math.round(amount * 1000), source: 'nearbyTrails' });
          } else {
            // Grams as a NUMBER: the Hydration and Nutrition card covers the
            // plan's meals with it, and a prose label cannot be totalled.
            window.JournalService.appendIntake({ kind: 'food', label: Math.round(amount) + ' g', grams: Math.round(amount), source: 'nearbyTrails' });
          }
        }
      } catch (_) { /* intake total still logged above */ }
      // A logged amount gets the same audible receipt as a check-in (user
      // request). playSound IS the master switch: it returns false and makes no
      // sound when the user turned effects off, so no pref read happens here.
      try {
        if (typeof window !== 'undefined' && window.NotificationCenter
            && typeof window.NotificationCenter.playSound === 'function') {
          window.NotificationCenter.playSound('success');
        }
      } catch (_) { /* audio blocked — the intake still logged */ }
      _reRender(slotEl, props, cat);
      try {
        if (typeof window !== 'undefined' && typeof window.globalShowToast === 'function') {
          var e = _scopedTodayEntry(_readIntakeLog(), props) || {};
          var qTxt = (isWater ? amount.toFixed(2) : amount) + (isWater ? ' L' : ' g');
          var totalTxt = isWater ? (Math.round((e.waterL || 0) * 100) / 100).toFixed(1) + ' L' : Math.round(e.foodG || 0) + ' g';
          var toastTxt = _t(isWater ? 'widget.nearbyTrails.intakeToastWater' : 'widget.nearbyTrails.intakeToastFood',
            '💧 Logged {q} — today {total}').replace('{q}', qTxt).replace('{total}', totalTxt);
          window.globalShowToast(toastTxt, 'success');
        }
      } catch (_) {}
    });
  });
  slotEl.querySelectorAll('[data-wr-intake-clear]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      _clearToday(props);
      // Keep the Active Trip timeline in sync: remove this widget's mirrored
      // intake events for the cleared (today's) log.
      try {
        if (typeof window !== 'undefined' && window.JournalService
            && typeof window.JournalService.removeIntake === 'function') {
          window.JournalService.removeIntake({ source: 'nearbyTrails' });
        }
      } catch (_) { /* cumulative log still cleared */ }
      _reRender(slotEl, props, cat);
    });
  });
  // Plan rows: one button per item, each writing THAT item's consumed flag.
  // A WATER row also states its litres in today's log (user request 2026-11:
  // "make pressing the widget's water plan row also add its litres to today's
  // logged intake"), and takes them back when it is unticked — the tick and the
  // total are one gesture, so they can never disagree.
  slotEl.querySelectorAll('[data-wr-plan-log]').forEach(function (btn) {
    // A repaint binds these again; the real DOM hands back NEW nodes each time,
    // but a host that reuses them would stack a second toggle on one press.
    if (btn.__wrPlanBound) return;
    btn.__wrPlanBound = true;
    btn.addEventListener('click', function () {
      var name = btn.getAttribute('data-wr-plan-log');
      if (!name) return;
      var wasOn = _planConsumed(name);
      _togglePlanConsumed(name);
      var nowOn = _planConsumed(name);
      var litres = btn.getAttribute('data-wr-plan-water') === '1' ? _planLitres(name) : 0;
      if (litres > 0 && nowOn !== wasOn) {
        _addIntake(nowOn ? litres : -litres, 0, props);
        // Mirror it to the ONE intake event log (the timeline reads it, and the
        // planner derives its coverage from it) — scoped to the amount this row
        // states, so the user's other drinks are never swept up.
        try {
          if (typeof window !== 'undefined' && window.JournalService) {
            var ml = Math.round(litres * 1000);
            if (nowOn && typeof window.JournalService.appendIntake === 'function') {
              window.JournalService.appendIntake({ kind: 'water', amountMl: ml, source: 'nearbyTrails' });
            } else if (!nowOn && typeof window.JournalService.removeIntake === 'function') {
              window.JournalService.removeIntake({ kind: 'water', amountMl: ml, source: 'nearbyTrails', limit: 1 });
            }
          }
        } catch (_) { /* the cumulative log still moved */ }
      }
      _reRender(slotEl, props, cat);
      try {
        if (typeof window !== 'undefined' && typeof window.globalShowToast === 'function') {
          window.globalShowToast(_t('widget.nearbyTrails.planLogged', '✅ {name} logged').replace('{name}', name), 'success');
        }
      } catch (_) { /* the write landed; the receipt is best-effort */ }
    });
  });
  // The planner door: the SAME two seams the shared meal-plan doorway uses
  // (`globalShowPanel` first, the inspector mount as the pre-shell fallback),
  // reached through window because this file is a classic-included module and
  // cannot import the ESM doorway. One destination, no second panel lookup.
  slotEl.querySelectorAll('[data-wr-meals-open]').forEach(function (btn) {
    if (!btn || typeof btn.addEventListener !== 'function' || btn.__wrMealsBound) return;
    btn.__wrMealsBound = true;
    btn.addEventListener('click', function (ev) {
      if (ev && typeof ev.stopPropagation === 'function') ev.stopPropagation();
      try {
        if (typeof window !== 'undefined' && typeof window.globalShowPanel === 'function') {
          if (window.globalShowPanel('hydration-and-nutrition')) return;
        }
      } catch (_) { /* fall through to the direct mount */ }
      try {
        if (typeof window !== 'undefined' && window.globalRightInspector
            && typeof window.globalRightInspector.mountPanel === 'function') {
          window.globalRightInspector.mountPanel('hydration-and-nutrition');
        }
      } catch (_) { /* the sidebar button is the other way in */ }
    });
  });
}

// ── Mount / Unmount ──────────────────────────────────────────────────
function mountNearbyTrailsWidget(slotEl, props) {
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
    fullHtml += window.BaseWidget.container(headerHtml + miniHtml + bodyHtml, 'nearby-trails-widget', {
      labelledBy: 'nearby-trails-title'
    });
  } else {
    fullHtml += '<div class="widget nearby-trails-widget" role="region" aria-labelledby="nearby-trails-title">'
      + headerHtml + miniHtml + bodyHtml + '</div>';
  }

  slotEl.innerHTML = fullHtml;
  _wireBodyControls(slotEl, props, cat);
}

function unmountNearbyTrailsWidget(slotEl) {
  if (!slotEl) return;
  slotEl.innerHTML = '';
}

function refreshNearbyTrailsWidget(slotEl, data) {
  if (!slotEl) return;
  mountNearbyTrailsWidget(slotEl, data || {});
}

if (typeof window !== 'undefined') {
  window.mountNearbyTrailsWidget = mountNearbyTrailsWidget;
  window.unmountNearbyTrailsWidget = unmountNearbyTrailsWidget;
  window.refreshNearbyTrailsWidget = refreshNearbyTrailsWidget;

  if (window.WidgetRegistry && typeof window.WidgetRegistry.register === 'function') {
    window.WidgetRegistry.register('NearbyTrails', {
      mount: mountNearbyTrailsWidget,
      unmount: unmountNearbyTrailsWidget,
      refresh: refreshNearbyTrailsWidget
    });
  }
}

export {
  mountNearbyTrailsWidget,
  unmountNearbyTrailsWidget,
  refreshNearbyTrailsWidget
};
