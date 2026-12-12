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

import { openOnTrailDialog } from '/js/widgets/HydrationOnTrailDialog.mjs';
import { openResupplyDialog } from '/js/widgets/ResupplyDialog.mjs';

'use strict';

var WR_CSS = ''
  + '.nearby-trails-widget{font-family:Inter,-apple-system,BlinkMacSystemFont,system-ui,sans-serif;color:var(--text-primary,#f8fafc);}'
  + '.wr-mini-preview{display:none;align-items:center;justify-content:space-between;gap:8px;padding:6px 4px;font-size:11px;font-family:var(--font-mono,monospace);}'
  + '.wr-mini-capsule{display:flex;align-items:center;gap:5px;background:rgba(255,255,255,0.04);padding:3px 8px;border-radius:var(--radius-sm,6px);border:1px solid var(--border-subtle,rgba(255,255,255,0.08));}'
  + '[data-widget-state="mini"] .wr-body{display:none!important;}'
  + '[data-widget-state="mini"] .wr-mini-preview{display:flex!important;}'
  + '.wr-body{display:flex;flex-direction:column;gap:10px;margin-top:4px;}'
  + '.wr-cta-stack{display:none !important;}'
  + '.wr-cta{display:flex;align-items:center;gap:12px;width:100%;min-height:64px;padding:12px 14px;border-radius:12px;border:1px solid var(--border-subtle,rgba(255,255,255,0.12));background:rgba(255,255,255,0.04);color:var(--text-primary,#f8fafc);text-align:left;cursor:pointer;transition:transform .15s ease,border-color .15s ease,background .15s ease;}'
  + '.wr-cta:hover{transform:translateY(-1px);background:rgba(255,255,255,0.07);}'
  + '.wr-cta:focus-visible{outline:2px solid var(--accent,#06b6d4);outline-offset:2px;}'
  + '.wr-cta[disabled]{opacity:.65;cursor:default;transform:none;}'
  + '.wr-cta-icon{width:40px;height:40px;border-radius:10px;display:flex;align-items:center;justify-content:center;font-size:20px;flex:0 0 40px;}'
  + '.wr-cta-body{display:flex;flex-direction:column;gap:2px;min-width:0;flex:1;}'
  + '.wr-cta-kicker{font-size:9px;font-weight:850;letter-spacing:.6px;text-transform:uppercase;color:var(--text-secondary,#94a3b8);}'
  + '.wr-cta-title{font-family:var(--font-display,Sora,sans-serif);font-size:15px;font-weight:850;line-height:1.2;color:var(--text-primary,#f8fafc);}'
  + '.wr-cta-sub{font-size:11px;color:var(--text-secondary,#94a3b8);line-height:1.3;}'
  + '.wr-cta-action{margin-left:auto;padding:6px 10px;border-radius:999px;font-size:10px;font-weight:850;letter-spacing:.3px;text-transform:uppercase;white-space:nowrap;flex:0 0 auto;}'
  + '.wr-cta--water{background:linear-gradient(135deg,rgba(6,182,212,0.18),rgba(15,23,42,0.45));border-color:rgba(6,182,212,0.35);}'
  + '.wr-cta--water .wr-cta-icon{background:rgba(6,182,212,0.18);color:#67e8f9;}'
  + '.wr-cta--water .wr-cta-action{background:rgba(6,182,212,0.18);color:#67e8f9;}'
  + '.wr-cta--food{background:linear-gradient(135deg,rgba(245,158,11,0.16),rgba(15,23,42,0.45));border-color:rgba(245,158,11,0.32);}'
  + '.wr-cta--food .wr-cta-icon{background:rgba(245,158,11,0.18);color:#fcd34d;}'
  + '.wr-cta--food .wr-cta-action{background:rgba(245,158,11,0.18);color:#fcd34d;}'
  + '.wr-cta--resupply{background:linear-gradient(135deg,rgba(56,189,248,0.16),rgba(15,23,42,0.45));border-color:rgba(56,189,248,0.32);}'
  + '.wr-cta--resupply .wr-cta-icon{background:rgba(56,189,248,0.18);color:#7dd3fc;}'
  + '.wr-cta--resupply .wr-cta-action{background:rgba(56,189,248,0.18);color:#7dd3fc;}'
  + '.wr-pois-head{display:flex;align-items:center;justify-content:space-between;gap:8px;}'
  + '.wr-pois-title{font-size:9px;font-weight:850;letter-spacing:.6px;text-transform:uppercase;color:var(--text-secondary,#94a3b8);}'
  + '.wr-pois-count{font-size:10px;color:var(--text-tertiary,#64748b);font-weight:700;}'
  + '.wr-pois-all{margin-left:auto;border:0;background:transparent;color:var(--accent,#06b6d4);font:700 10px/1.2 Inter,system-ui,sans-serif;cursor:pointer;padding:4px 0;white-space:nowrap}'
  + '.wr-pois-all:hover{text-decoration:underline;text-underline-offset:2px}'
  + '.wr-pois-all:focus-visible{outline:2px solid var(--accent,#06b6d4);outline-offset:2px;border-radius:4px}'
  + '.wr-poi-list{display:flex;flex-direction:column;gap:6px;}'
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
  + '.wr-reliability-tag.saved{display:none;}'
  + '.wr-source-card--poi{border-left:none;}'
  + '.wr-empty-cat{text-align:center;padding:10px;font-size:10px;color:var(--text-tertiary,#64748b);border:1px dashed var(--border-subtle,rgba(255,255,255,0.10));border-radius:8px;}'
  // The route's fuelling summary (water / electrolytes / meals / resupply):
  // what the trip CARRIES, before any trail-mode prompt.
  + '.wr-fuel{display:flex;flex-direction:column;gap:8px;background:linear-gradient(160deg,rgba(6,182,212,0.10),rgba(15,23,42,0.55));border:1px solid var(--border-subtle,rgba(255,255,255,0.10));border-radius:12px;padding:12px;}'
  + '.wr-fuel-head{display:flex;align-items:baseline;justify-content:space-between;gap:8px;}'
  + '.wr-fuel-title{font-size:9px;font-weight:850;letter-spacing:.6px;text-transform:uppercase;color:var(--text-secondary,#94a3b8);}'
  + '.wr-fuel-sub{font-size:9.5px;color:var(--text-tertiary,#64748b);}'
  // 2×2, not a squeezed 3-across (user request): the four tiles (food, salt,
  // water, resupply) each carry a figure AND a caption, so auto-fit kept
  // collapsing the captions in a wide panel. Two columns give every tile the
  // half-width it needs at both card and full-panel size.
  + '.wr-fuel-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;}'
  + '.wr-fuel-tile{display:flex;flex-direction:column;gap:2px;padding:8px 10px;border-radius:10px;background:rgba(255,255,255,0.04);border:1px solid var(--border-subtle,rgba(255,255,255,0.08));}'
  + '.wr-fuel-top{display:flex;align-items:center;gap:6px;min-width:0;}'
  + '.wr-fuel-ico{display:inline-flex;align-items:center;justify-content:center;flex:0 0 auto;width:14px;height:14px;color:var(--text-secondary,#94a3b8);}'
  + '.wr-fuel-ico svg{width:14px;height:14px;}'
  + '.wr-fuel-val{font-family:var(--font-display,Sora,sans-serif);font-size:16px;font-weight:850;color:var(--text-primary,#f8fafc);line-height:1.15;overflow-wrap:anywhere;}'
  + '.wr-fuel-lbl{font-size:9.5px;color:var(--text-secondary,#94a3b8);line-height:1.25;}'
  // THE THIRD LINE: what is eaten and what is left (user request 2026-12-04:
  // "if on trail we need to mention also how many are consumed and left"). It
  // only appears once the walk has begun — before departure nothing is consumed,
  // so the pair would state a zero nobody earned.
  + '.wr-fuel-prog{font-size:9.5px;color:var(--text-tertiary,#64748b);line-height:1.25;font-variant-numeric:tabular-nums;}'
  // WHAT MOVED, IN THE CORNER (user request 2026-12-08: "show a top right coner
  // badge for when we add water (resupply) or we consume it (red and negative)").
  // The tile states what is LEFT, which is the answer to "do I have water?"; the
  // badge states the day's MOVEMENT — green when a refill left more in the pack
  // than the walk started with, red when the sips came out of it.
  + '.wr-fuel-tile--water{position:relative;}'
  + '.wr-fuel-badge{position:absolute;top:6px;right:6px;padding:1px 5px;border-radius:999px;font:850 9px/1.4 Inter,system-ui,sans-serif;font-variant-numeric:tabular-nums;letter-spacing:.2px;border:1px solid transparent;pointer-events:none;}'
  + '.wr-fuel-badge--in{color:#6ee7b7;background:rgba(16,185,129,.18);border-color:rgba(16,185,129,.45);}'
  + '.wr-fuel-badge--out{color:#fca5a5;background:rgba(239,68,68,.16);border-color:rgba(239,68,68,.42);}'
  // A TILE THAT OPENS SOMETHING is a real button now (the resupply one, which
  // states a shortfall and opens the resupply plan dialog). Buttons bring their
  // own type, padding and centring, so this restores the tile's own box — and
  // the press states, which a div never needed.
  + '.wr-fuel-tile--press{appearance:none;-webkit-appearance:none;font:inherit;text-align:left;color:inherit;cursor:pointer;min-height:44px;box-sizing:border-box;}'
  + '.wr-fuel-tile--press:hover{background:rgba(255,255,255,0.07);border-color:rgba(56,189,248,0.38);}'
  + '.wr-fuel-tile--press:active{background:rgba(255,255,255,0.03);}'
  + '.wr-fuel-tile--press:focus-visible{outline:2px solid var(--accent,#06b6d4);outline-offset:2px;}'
  + '.wr-fuel-tile--water .wr-fuel-val{color:#67e8f9;}'
  + '.wr-fuel-tile--salt .wr-fuel-val{color:#c4b5fd;}'
  + '.wr-fuel-tile--food .wr-fuel-val{color:#fcd34d;}'
  + '.wr-fuel-tile--resupply .wr-fuel-val{color:#7dd3fc;}'
  // The glyph carries the same hue as its figure, so the row reads by colour
  // without the emoji's own palette.
  + '.wr-fuel-tile--water .wr-fuel-ico{color:#67e8f9;}'
  + '.wr-fuel-tile--salt .wr-fuel-ico{color:#c4b5fd;}'
  + '.wr-fuel-tile--food .wr-fuel-ico{color:#fcd34d;}'
  + '.wr-fuel-tile--resupply .wr-fuel-ico{color:#7dd3fc;}'
  + '.wr-source-card.saved{border-left:3px solid #a78bfa;}'
  + '.wr-saved-chip{font-size:8.5px;font-weight:750;text-transform:uppercase;padding:1px 5px;border-radius:3px;color:#a78bfa;background:rgba(167,139,250,0.15);}'
  + '.wr-pois-saved{font-size:9.5px;color:#a78bfa;font-weight:750;}'
  // A POI row OPENS THE MAP (user request 2026-11-26), so it is a real control:
  // pointer cursor, keyboard focus ring and the 44px touch target its neighbours
  // already keep.
  + '.wr-source-card--poi[role="button"]{cursor:pointer;min-height:44px;}'
  + '.wr-source-card--poi[role="button"]:hover{background:rgba(255,255,255,0.05);}'
  + '.wr-source-card--poi[role="button"]:focus-visible{outline:2px solid var(--accent,#06b6d4);outline-offset:2px;}';

// PR-TF.4 — resource categories aligned with RouteUiHelpers.POINT_TYPES.
// Categories mirror the canonical RouteUiHelpers.POINT_TYPES so the map
// picker and this widget never disagree. Carry/intake logic is scoped to
// water + food; the rest render as plain POI lists.
var POI_CATEGORIES = [];
var _catsLang = '';
// The strict "nearby" answer is the shared 2 km rule (RouteUiHelpers
// .POI_NEARBY_MAX_KM). When it returns nothing, this card lists the nearest
// SAVED places up to this radius and SAYS so, instead of reporting an empty
// route beside a map full of pins (user report 2026-11-26: "I'm not able to see
// POIS even if I do have POIS around that area"). The shared rule itself is not
// widened: the map pill, the Saved Routes row and the report keep its number.
var POI_WIDE_NEARBY_KM = 15;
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
function syncCategories() {
  var RU = (typeof window !== 'undefined' && window.RouteUiHelpers) || null;
  var types = (RU && Array.isArray(RU.POINT_TYPES)) ? RU.POINT_TYPES : [];
  POI_CATEGORIES.length = 0;
  for (var k in CATEGORY_POINT_TYPES) { if (Object.prototype.hasOwnProperty.call(CATEGORY_POINT_TYPES, k)) delete CATEGORY_POINT_TYPES[k]; }
  for (var lk in POINT_TYPE_LABELS) { if (Object.prototype.hasOwnProperty.call(POINT_TYPE_LABELS, lk)) delete POINT_TYPE_LABELS[lk]; }
  _catsLang = (typeof document !== 'undefined' && document.documentElement && document.documentElement.lang) ? String(document.documentElement.lang) : '';
  for (var i = 0; i < types.length; i++) {
    var pt = types[i];
    var id = pt.key;
    var fallbackLabel = pt.label || (id.charAt(0).toUpperCase() + id.slice(1));
    var label = (pt.labelKey && typeof window !== 'undefined' && typeof window.globalT === 'function')
      ? (window.globalT(pt.labelKey) || fallbackLabel)
      : fallbackLabel;
    POI_CATEGORIES.push({
      id: id,
      label: label,
      labelKey: pt.labelKey || '',
      icon: pt.icon || '📍',
      heroLabel: HERO_LABELS[id] || (id.charAt(0).toUpperCase() + id.slice(1))
    });
    CATEGORY_POINT_TYPES[id] = [id];
    POINT_TYPE_LABELS[id] = label;
  }
}
syncCategories();

// THE CATEGORIES ARE READ WHEN THE CARD ASKS, NOT WHEN THIS FILE LOADED (user
// report 2026-11-26: "I'm not able to see POIS even if I do have POIS around
// that area" — the map listed a tagged place while the card said it had none).
// `RouteUiHelpers.POINT_TYPES` is published by a sibling module, and a widget
// evaluated before it saw an empty list, which emptied CATEGORY_POINT_TYPES too:
// every tagged stop was then filtered out for the rest of the session. Re-read
// once, on first use, when the load-time pass found nothing.
function _ensureCategories() {
  var lang = (typeof document !== 'undefined' && document.documentElement && document.documentElement.lang) ? String(document.documentElement.lang) : '';
  if (POI_CATEGORIES.length && lang === _catsLang) return;
  syncCategories();
}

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
/** The key the deployed trip draft actually lives under. The Trip Designer pins
 *  it (`window.__tdDesignerDraftKey`) and the Active Trip republishes it as
 *  `window.AT_DRAFT_KEY`; every sibling widget resolves through those first, so
 *  this card must too. A hardcoded key read the wrong entry whenever the
 *  session had a different draft key, and the card answered "no POIs on this
 *  route" beside a map that draws the route (user report 2026-11-26). */
function _tripDraftKey() {
  try {
    if (typeof window === 'undefined') return TRIP_DRAFT_KEY;
    if (typeof window.tdDraftKey === 'function') {
      var fromFn = window.tdDraftKey();
      if (fromFn) return String(fromFn);
    }
    return String(window.__tdDesignerDraftKey || window.AT_DRAFT_KEY || TRIP_DRAFT_KEY);
  } catch (_) { return TRIP_DRAFT_KEY; }
}

function _readDraft(props) {
  if (props && Array.isArray(props.waypoints)) return { waypoints: props.waypoints };
  if (typeof window === 'undefined' || !window.localStorage) return null;
  try {
    var raw = window.localStorage.getItem(_tripDraftKey());
    var draft = raw ? JSON.parse(raw) : null;
    if (draft && typeof draft === 'object') return draft;
  } catch (_) { /* malformed draft — fall through to the trip reader */ }
  // The Active Trip owns the draft seam and can restore it from the server copy,
  // so ask it before concluding the trip has no route.
  try {
    if (typeof window.atReadRawTripDraft === 'function') {
      var fallback = window.atReadRawTripDraft();
      if (fallback && typeof fallback === 'object') return fallback;
    }
  } catch (_) { /* reader unavailable */ }
  return null;
}

/** Every waypoint with a numeric `lon`, whichever spelling it arrived in. Saved
 *  routes store `lng` in places while the trip's own record stores `lon`, and a
 *  source is dropped (not mis-measured) when only one of them is read. */
function _normaliseWaypointLng(wps) {
  var out = [];
  if (!Array.isArray(wps)) return out;
  for (var i = 0; i < wps.length; i++) {
    var w = wps[i];
    if (!w) continue;
    if (w.lon == null && w.lng != null) {
      out.push(Object.assign({}, w, { lon: w.lng }));
    } else {
      out.push(w);
    }
  }
  return out;
}

/**
 * The route this card speaks about.
 *
 * IT IS THE ROUTE THE MAP DRAWS (user request 2026-11-26: "make the Nearby POIs
 * widget follow the route drawn on the map, not only the deployed trip draft").
 * The trip's active route is not always inline in the draft — a trip can point
 * at a SAVED route through `draft.routeId`, and that association is what the
 * map, the Active Trip hero, the Trip Dialer and the exported report read.
 * `RouteUiHelpers.readActiveRouteWaypoints` is that one resolver (it refuses to
 * synthesize a route that does not exist), so asking it here means this card
 * and the map answer from the same geometry instead of this card reading a
 * subset of the draft and answering "no POIs on this route" beside a map that
 * plainly shows one.
 *
 * An explicit `props.waypoints` still wins: a host that already resolved the
 * route for this mount is the most specific answer.
 */
function _draftWaypoints(draft, props) {
  if (props && Array.isArray(props.waypoints)) return props.waypoints;
  var helpers = (typeof window !== 'undefined') ? window.RouteUiHelpers : null;
  if (helpers && typeof helpers.readActiveRouteWaypoints === 'function') {
    var resolved = null;
    try { resolved = helpers.readActiveRouteWaypoints(draft || {}); } catch (_) { resolved = null; }
    if (Array.isArray(resolved) && resolved.length) return _normaliseWaypointLng(resolved);
  }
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
    //
    // The same precedence every other surface uses: a started trip's frozen
    // plan (`tripPlanResult`) first, else the engine — here with the radar's
    // own `weatherPrimary` temperature choice, which is the only reason this
    // call does not go through `tripPlanResult` itself.
    if (typeof hsc.frozenTripResult === 'function') {
      var frozen = hsc.frozenTripResult();
      if (frozen) return frozen;
    }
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
  // THE STEPPED AMOUNT IS PART OF THE PLAN (user report 2026-11-22: the card
  // said 1,1 L while the pack drew 4.4 L). This row read `td_hnp_plan_adjust`
  // itself, which made it a third reader of a figure the plan answer owns — and
  // a surface that reads it privately can state a number the pack, card and
  // dialer never see. `tripPlanResult()` applies the step now, so this asks the
  // plan and reads the person's share from it, like every other surface.
  try {
    var hsc = (typeof window !== 'undefined') ? window.HydrationScenarioCalculator : null;
    if (!hsc) return null;
    // `tripPlanResult`: the frozen plan a started trip recommends, else the
    // engine on the trip draft — the SAME answer the card and the pack state,
    // so this intake row cannot recommend water the plan no longer holds.
    var scen = null;
    if (typeof hsc.tripPlanResult === 'function') {
      scen = hsc.tripPlanResult(draft) || {};
    } else if (typeof hsc.calculate === 'function' && typeof hsc.tripDraftScenario === 'function') {
      scen = hsc.calculate(hsc.tripDraftScenario(draft)) || {};
    } else { return null; }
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
  if (props && props.poi && Array.isArray(props.poi[cat])) return props.poi[cat];
  _ensureCategories();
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
    // 🧭, not 📍 (user request 2026-11-26: "use a distinct emoji"): the pin is
    // the app's generic place marker and reads as any map surface, while this
    // card is about FINDING what is around the route.
    return window.BaseWidget.header('🧭', 'Nearby Trails POIs', meta, {
      titleId: 'nearby-trails-title',
      i18nKey: 'widget.title.nearbyTrails'
    });
  }
  return '<div class="w-h"><span class="w-emoji" aria-hidden="true">🧭</span><span class="w-title" id="nearby-trails-title">Nearby Trails POIs</span>' + meta + '</div>';
}

function _renderMiniPreview(entry) {
  var nextSrc = entry && entry.src ? entry.src : null;
  if (!nextSrc) {
    return '<div class="wr-mini-preview" aria-hidden="true">'
      + '<div class="wr-mini-capsule"><span>🧭</span> <strong>No POI sources yet</strong></div>'
      + '</div>';
  }
  var shownKm = typeof nextSrc.baseKm === 'number' ? nextSrc.baseKm : nextSrc.km;
  var kmTxt = shownKm != null ? ' (' + _fmtKm(shownKm) + ')' : '';
  var icon = (entry.cat && entry.cat.icon) || '📍';
  var label = _tripStarted() ? icon + ' Next:' : icon + ' First:';
  return '<div class="wr-mini-preview" aria-hidden="true">'
    + '<div class="wr-mini-capsule"><span style="color:var(--accent,#06b6d4);">' + label + '</span> <strong>' + _esc(nextSrc.name) + '</strong>' + kmTxt + '</div>'
    + '</div>';
}

function _renderCategoryTabs(activeId, populatedCats) {
  if (!populatedCats || !populatedCats.length) return '';
  var activeCat = populatedCats.some(function(c) { return c.id === activeId; }) ? activeId : populatedCats[0].id;
  return '<div class="wr-tabs" role="tablist" aria-label="' + _esc(_t('widget.nearbyTrails.resourceCategoriesAria', 'Resource categories')) + '">'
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
  var _catTint = '';
  var _catSvg = '';
  try {
    var _RH = (typeof window !== 'undefined') ? window.RouteUiHelpers : null;
    var _catId = String(cat || '');
    if (_RH && typeof _RH.pointTypeSvgHtml === 'function') _catSvg = _RH.pointTypeSvgHtml(_catId, 14) || '';
    if (_RH && typeof _RH.pointTypeTint === 'function') _catTint = _RH.pointTypeTint(_catId) || '';
  } catch (_) {}
  var _catIcon = _catSvg || _esc(icon);
  return '<div class="wr-poi-list">'
    + list.map(function (src) {
      var relClass = _poiStatusClass(src.status);
      var rel = _poiStatusLabel(src.status);
      var kmBadge = src.km != null
        ? '<span class="wr-dist-badge">+' + _fmtKm(src.km) + '</span>'
        : '';
      return '<div class="wr-source-card wr-source-card--poi ' + src.status + '" data-wr-poi-id="' + _esc(src.id) + '"' + (_catTint ? ' style="border-left:3px solid ' + _esc(_catTint) + ';"' : '') + '>'
        + '  <div class="wr-src-left">'
        + '    <div class="wr-src-name"><span aria-hidden="true"' + (_catTint ? ' style="color:' + _esc(_catTint) + '"' : '') + '>' + _catIcon + '</span> ' + _esc(src.name) + '</div>'
        + '    <div class="wr-src-meta">'
        + '      <span>' + _esc(src.type) + '</span>' + (src.flow ? ' · <span style="color:var(--accent,#06b6d4);">' + _esc(src.flow) + '</span>' : '') + (src.lastReport ? ' · <span>🕒 ' + _esc(src.lastReport) + '</span>' : '')
        + '    </div>'
        + '  </div>'
        + '  <div class="wr-src-right">'
        + (kmBadge ? kmBadge : '')
        + (relClass === 'saved' ? '' : '    <span class="wr-reliability-tag ' + relClass + '">' + rel + '</span>')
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
function _resupplyData() {
  try {
    var hsc = (typeof window !== 'undefined') ? window.HydrationScenarioCalculator : null;
    if (!hsc) return null;
    // One precedence (`tripPlanResult`), so the next leg's shortfall is the
    // shortfall of the plan the trip is actually carrying.
    var res = null;
    if (typeof hsc.tripPlanResult === 'function') {
      res = hsc.tripPlanResult() || {};
    } else if (typeof hsc.calculate === 'function' && typeof hsc.readTripDraftScenario === 'function') {
      res = hsc.calculate(hsc.readTripDraftScenario()) || {};
    } else { return null; }
    var rs = res.resupply;
    if (!rs || !rs.totalResupplyPoints || !Array.isArray(rs.legsNeedingResupply)) return null;
    var leg = null;
    for (var i = 0; i < rs.legsNeedingResupply.length; i++) {
      var l = rs.legsNeedingResupply[i];
      if (l && l.nextStopLabel) { leg = l; break; }
    }
    if (!leg) return null;
    var items = [];
    if (leg.waterShortfallL > 0) items.push(_t('widget.hydration.resupplyLegWater', '{n}L water').replace('{n}', leg.waterShortfallL.toFixed(1)));
    if (leg.foodShortfallKg > 0) items.push(_t('widget.hydration.resupplyLegFood', '{n}kg food').replace('{n}', leg.foodShortfallKg.toFixed(2)));
    if (!items.length) return null;
    return { stop: leg.nextStopLabel, items: items, text: items.join(' · ') };
  } catch (_) { return null; }
}

/**
 * THE TIMELINE'S NEXT RECOMMENDATION, not a plan row's name.
 *
 * The card's CTAs said "Water Carry 2.7L · Water logged today": a ROW from the
 * plan, which is where the water is carried, not when the walker should drink
 * it. The timeline already spreads the plan over the trip (`intakeAdvice` rows:
 * "Drink 340 ml" at 09:03) and publishes the next one per kind through
 * `atTimelineNextIntake` — the same seam Field Mode and the Trip Dialer read —
 * so this card states that row and its time instead of inventing a schedule
 * (user request 2026-11-22: "it should say the next water recommendation and
 * the time … it would be nice to know if and when the user needs to resupply").
 *
 * No seam, no advice: a recommendation the timeline did not make would be a
 * second plan, which is the thing this card must never become.
 */
function _nextAdvice(kind) {
  try {
    if (typeof window === 'undefined' || typeof window.atTimelineNextIntake !== 'function') return null;
    var rows = window.atTimelineNextIntake(Date.now(), 8) || [];
    for (var i = 0; i < rows.length; i++) {
      var r = rows[i];
      if (r && String(r.kind || '') === kind && Number(r.at) > 0) return r;
    }
    return null;
  } catch (_) { return null; }
}

/** The advice row's clock, worded for a CTA line ("in 34 min · 09:03"). */
function _adviceWhen(row) {
  var at = Number(row && row.at) || 0;
  if (!(at > 0)) return '';
  var d = new Date(at);
  var now = new Date();
  var clock = '';
  try { clock = d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' }); } catch (_) { clock = ''; }
  if (!clock) return '';
  // Another day is not "at 09:03" to a walker reading this at dusk.
  var sameDay = d.getFullYear() === now.getFullYear()
    && d.getMonth() === now.getMonth() && d.getDate() === now.getDate();
  if (!sameDay) {
    var day = '';
    try { day = d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' }); } catch (_) { day = ''; }
    if (day) clock = day + ' · ' + clock;
  }
  var mins = Math.round((at - now.getTime()) / 60000);
  if (mins > 0 && mins <= 120) {
    return _t('widget.nearbyTrails.cta.inMins', 'in {mins} min').replace('{mins}', String(mins))
      + ' · ' + clock;
  }
  return _t('widget.nearbyTrails.cta.atTime', 'at {time}').replace('{time}', clock);
}

/** The advice row's own wording without its "Recommended · " prefix — the
 *  kicker already says which advice this is, so the title carries the amount or
 *  the meal. Localised prefixes are cut at the same separator the label uses. */
function _adviceTitle(row) {
  var label = String((row && row.label) || '').trim();
  var cut = label.indexOf(' · ');
  return cut > 0 ? label.slice(cut + 3) : label;
}

function _resupplyLineHtml() {
  var d = _resupplyData();
  if (!d) return '';
  var txt = _t('widget.nearbyTrails.resupplyNext', 'Resupply · gather {items} before {stop}')
    .replace('{items}', d.text).replace('{stop}', d.stop);
  return '<div class="wr-resupply" role="note" title="' + _esc(txt) + '">\u26A0\uFE0F <span>' + _esc(txt) + '</span></div>';
}

function _nextPlanRecommendation(props, wantWater) {
  var items = _planLogItems(props) || [];
  for (var i = 0; i < items.length; i++) {
    var it = items[i];
    if (!it || !it.name) continue;
    if (!!it.isWater !== !!wantWater) continue;
    if (_planConsumed(it.name)) continue;
    return it;
  }
  return null;
}

function _tripPreStart() {
  try {
    if (typeof window !== 'undefined' && typeof window.atDeriveTripState === 'function') {
      var st = String(window.atDeriveTripState() || '');
      if (st === 'complete' || st === 'completed') return false;
      // 'pre-deploy' IS the canonical before-departing state (ActiveTripView's
      // own state machine), so it answers directly. It used to fall through to
      // the deploy-stamp clock, where a stamp left behind by an earlier trip made
      // an undeployed trip announce live "next water in 57 min" CTAs (user report
      // 2026-11-26: "in the before departing mode don't show" them) — nothing is
      // due before departure, so there is nothing to log.
      if (st === 'pre-deploy' || st === 'predeploy') return true;
      if (st === 'active') return !_tripStarted();
    }
  } catch (_) {}
  return !_tripStarted();
}

function _preStartIntakeSummary() {
  var out = {
    hasPlan: false, waterStops: 0, foodStops: 0, waterL: 0, meals: 0,
    // Intake BREAKS the timeline plans (its own advice rows), per kind — the
    // count the summary tiles state (user request 2026-11-26).
    waterBreaks: 0, foodBreaks: 0,
    // Electrolyte DOSES the timeline plans — the salt tile states how many times
    // to take one, not only how many tabs the bag carries (user request
    // 2026-11-26: "mention how many breaks to take" for electrolytes too).
    electrolyteBreaks: 0,
    electrolytes: 0, foodKg: 0,
    // The food tile states KCAL, not weight (user request 2026-11-26): what the
    // day costs to walk is the number a walker plans against; kilos are the
    // packing consequence. Read from the same plan result, never re-derived.
    foodKcal: 0,
    resupplyNeeded: false, resupplyWhen: '', resupplyText: ''
  };
  try {
    var hsc = (typeof window !== 'undefined') ? window.HydrationScenarioCalculator : null;
    if (hsc) {
      var res = null;
      if (typeof hsc.tripPlanResult === 'function') res = hsc.tripPlanResult() || {};
      else if (typeof hsc.calculate === 'function' && typeof hsc.readTripDraftScenario === 'function') res = hsc.calculate(hsc.readTripDraftScenario()) || {};
      if (res) {
        out.hasPlan = true;
        out.waterL = Math.round((Number(res.totalWater) || 0) * 10) / 10;
        try {
          var _padj = (typeof hsc.readPlanAdjust === 'function') ? hsc.readPlanAdjust() : null;
          if (_padj && _padj.water != null && isFinite(Number(_padj.water)) && Number(_padj.water) > 0) {
            out.waterL = Math.round(Number(_padj.water) * 10) / 10;
          }
        } catch (_) {}
        var el = Number(res.electrolytes);
        if (isFinite(el) && el > 0) out.electrolytes = Math.round(el);
        var fkg = Number(res.foodKg);
        if (isFinite(fkg) && fkg > 0) out.foodKg = Math.round(fkg * 100) / 100;
        var fcal = Number(res.totalCalories);
        if (isFinite(fcal) && fcal > 0) out.foodKcal = Math.round(fcal);
        var meals = 0;
        if (Array.isArray(res.people)) {
          for (var pi = 0; pi < res.people.length; pi++) {
            var pr = res.people[pi];
            if (pr && Array.isArray(pr.meals)) meals += pr.meals.length;
          }
        }
        out.meals = meals;
        var rs = res.resupply;
        if (rs && rs.totalResupplyPoints > 0 && Array.isArray(rs.legsNeedingResupply)) {
          /* ONE RULE, AND IT DOES NOT NEED A TAGGED STOP (user report
             2026-12-05: this tile said "Not needed" while the hydration card
             above it said "Resupply needed — 2.2 L water · carry limit 3 L ·
             1.5 kg — no restock stops tagged yet"). The tile only counted a leg
             whose `nextStopLabel` was filled in, so a plan that DOES exceed the
             carry limit stayed silent until the user had already tagged the
             restock — the exact moment the warning is for. The shortfalls are
             the fact; the stop is only where it happens. Both surfaces now read
             the same numbers, summed over every leg and phrased the same way. */
          var legs = rs.legsNeedingResupply;
          var waterShort = 0, foodShort = 0, nextStop = '';
          for (var li = 0; li < legs.length; li++) {
            var leg = legs[li];
            if (!leg) continue;
            waterShort += Number(leg.waterShortfallL) || 0;
            foodShort += Number(leg.foodShortfallKg) || 0;
            if (!nextStop && leg.nextStopLabel) nextStop = String(leg.nextStopLabel);
          }
          try {
            var _padj2 = (typeof hsc.readPlanAdjust === 'function') ? hsc.readPlanAdjust() : null;
            if (_padj2 && _padj2.water != null && isFinite(Number(_padj2.water)) && Number(_padj2.water) > 0 && isFinite(Number(rs.waterCarryCapacityL))) {
              waterShort = Math.max(0, Math.round((Number(_padj2.water) - Number(rs.waterCarryCapacityL)) * 10) / 10);
            }
          } catch (_) {}
          if (waterShort > 0 || foodShort > 0) {
            out.resupplyNeeded = true;
            out.resupplyText = nextStop;
            var items = [];
            if (waterShort > 0) items.push(_t('widget.hydration.resupplyWater', '{n} L water').replace('{n}', waterShort.toFixed(1)));
            if (foodShort > 0) items.push(_t('widget.hydration.resupplyFood', '{n} kg food').replace('{n}', foodShort.toFixed(2)));
            out.resupplyShortfall = items.join(' · ');
          }
        }
      }
    }
  } catch (_) {}
  // THE TIMELINE'S OWN BREAKS: the summary must state the same number of stops
  // for drinking and eating that the briefing timeline lists, so it asks the
  // timeline for its counts instead of inferring one from the plan's weights.
  try {
    if (typeof window !== 'undefined' && typeof window.atTimelineIntakeCounts === 'function') {
      var counts = window.atTimelineIntakeCounts() || null;
      if (counts) {
        out.waterBreaks = Number(counts.water) || 0;
        out.foodBreaks = Number(counts.food) || 0;
        out.electrolyteBreaks = Number(counts.electrolyte) || 0;
      }
    }
  } catch (_) {}
  try {
    if (typeof window !== 'undefined' && typeof window.atTimelineNextIntake === 'function') {
      var rows = window.atTimelineNextIntake(0, 500) || [];
      for (var i = 0; i < rows.length; i++) {
        var r = rows[i];
        var k = String((r && r.kind) || '');
        if (k === 'water') out.waterStops++;
        else if (k === 'food') out.foodStops++;
        if (k === 'resupply' && !out.resupplyWhen) out.resupplyWhen = _adviceWhen(r);
      }
    }
  } catch (_) {}
  return out;
}

function _fmtLitres(l) {
  return String(Math.round(Number(l) * 10) / 10) + ' L';
}

/** Stops of ONE category ON the route: tagged waypoints plus saved places near
 *  the line, each name counted once (a saved spring that is also a waypoint is
 *  one stop). Used for water and for food — the two tiles answer the same kind
 *  of question, so they must not be counted by two different rules. */
function _stopsOnRouteCat(catId, props, saved) {
  var seen = {};
  var n = 0;
  var tagged = _buildCategorySources(catId, props || {});
  for (var i = 0; i < tagged.length; i++) {
    var nm = String(tagged[i] && tagged[i].name || '').trim().toLowerCase();
    if (seen[nm]) continue;
    seen[nm] = true;
    n++;
  }
  for (var j = 0; j < (saved || []).length; j++) {
    var e = saved[j];
    if (!e || !e.cat || e.cat.id !== catId) continue;
    var sn = String(e.src && e.src.name || '').trim().toLowerCase();
    if (seen[sn]) continue;
    seen[sn] = true;
    n++;
  }
  return n;
}

function _waterStopsOnRoute(props, saved) {
  return _stopsOnRouteCat('water', props, saved);
}

/** Food stops ON the route — the same count as water, and the fallback the food
 *  tile needs when the plan reports no meal breaks (user report 2026-11-26: the
 *  tile read "—" beside a live "next meal" CTA). */
function _foodStopsOnRoute(props, saved) {
  return _stopsOnRouteCat('food', props, saved);
}

// The fuelling tiles draw STROKE icons, not emoji (user request 2026-11-26:
// "use stroke svgs"): an emoji renders in the platform's own colour and width,
// so the four tiles never lined up, and 💧 beside the app's line art read as a
// different product. Same geometry rules as UL_ICONS (24-box, 2px stroke,
// currentColor), inlined here so a widget mount never depends on the icon
// bundle having loaded first.
var _WR_FUEL_ICO = {
  water: '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M12 3.5s6 6.4 6 10.3A6 6 0 0 1 6 13.8C6 9.9 12 3.5 12 3.5z"></path></svg>',
  salt: '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><rect x="8" y="3" width="8" height="18" rx="4" transform="rotate(-35 12 12)"></rect><path d="M9.4 9.4l5.2 5.2"></path></svg>',
  food: '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M7 3v6a2 2 0 0 0 4 0V3"></path><path d="M9 11v10"></path><path d="M17 3c-1.4 2-2 4-2 6s.6 3 2 3v9"></path></svg>',
  resupply: '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M12 3 4 7.5v9L12 21l8-4.5v-9L12 3z"></path><path d="M4 7.5 12 12l8-4.5"></path><path d="M12 12v9"></path></svg>'
};
// TWO LINES per tile (user request 2026-11-26): glyph + figure on the first,
// the caption on the second. One line put three different weights on a single
// baseline and the figure lost the eye to the text around it.
// `opts.press` makes the tile a BUTTON that opens its own door — the resupply
// tile states a shortfall and opens the resupply plan dialog (user request
// 2026-12-06: "tapping here should open the same resupply dialog"). Its
// accessible name is the sentence the card is too small to print.
function _fuelTile(cls, value, label, prog, opts) {
  var glyph = _WR_FUEL_ICO[cls] || '';
  var progTxt = String(prog || '');
  var press = (opts && opts.press) === true;
  var tag = press ? 'button' : 'div';
  var attrs = ' class="wr-fuel-tile wr-fuel-tile--' + cls + (press ? ' wr-fuel-tile--press"' : '"');
  if (press) {
    // The accessible name is stated ONCE, then escaped as one value (an
    // unescaped concatenation inside the attribute is exactly what
    // audit:attr-escaping refuses to guess about).
    var ariaTxt = String((opts && opts.aria) || '');
    if (!ariaTxt) ariaTxt = String(value) + ' \u00b7 ' + String(label);
    attrs = ' type="button" class="wr-fuel-tile wr-fuel-tile--' + cls + ' wr-fuel-tile--press"'
      + ' data-wr-resupply-dialog="1" aria-label="' + _esc(ariaTxt) + '"';
  }
  var badge = (opts && opts.badge && opts.badge.text) ? opts.badge : null;
  return '<' + tag + attrs + '>'
    + (badge
      ? '<span class="wr-fuel-badge wr-fuel-badge--' + (badge.dir === 'out' ? 'out' : 'in') + '"'
        + ' aria-label="' + _esc(String(badge.aria || badge.text)) + '">'
        + _esc(String(badge.text)) + '</span>'
      : '')
    + '<span class="wr-fuel-top">'
    + '<span class="wr-fuel-ico" aria-hidden="true">' + glyph + '</span>'
    + '<span class="wr-fuel-val">' + _esc(value) + '</span>'
    + '</span>'
    + '<span class="wr-fuel-lbl">' + _esc(label) + '</span>'
    + (progTxt ? '<span class="wr-fuel-prog">' + _esc(progTxt) + '</span>' : '')
    + '</' + tag + '>';
}

/**
 * What the day's log has actually taken, in the units the summary tiles state.
 *
 * Three seams, one each, so this card never invents a figure: the intake log
 * totals the water and the food mass (`JournalService`), and a counted row's
 * `units` are the tabs the on-trail dialog logged (the log has no "electrolytes"
 * kind — the row's label is what names them). Null when the log cannot be read:
 * "we could not look" is not "nothing eaten".
 */
function _trailIntakeLogged() {
  try {
    var J = (typeof window !== 'undefined') ? window.JournalService : null;
    if (!J || typeof J.readIntake !== 'function') return null;
    var entries = J.readIntake() || [];
    var out = { waterL: 0, waterAddedL: 0, foodG: 0, tabs: 0 };
    for (var i = 0; i < entries.length; i++) {
      var e = entries[i] || {};
      if (e.kind === 'water') {
        var ml = Number(e.amountMl);
        if (isFinite(ml) && ml > 0) {
          // A REFILL IS NOT A DRINK (user request 2026-12-08: the tile should
          // badge what was "add[ed] (resupply)" separately from what was
          // consumed). The on-trail dialog writes both into the same water log —
          // a fountain is `Water refill` — and this read summed them, so found
          // water read as drunk water and the remainder was short by it.
          if (/^water refill$/i.test(String(e.label || '').trim())) out.waterAddedL += ml / 1000;
          else out.waterL += ml / 1000;
        }
      }
      var units = Number(e.units);
      if (isFinite(units) && units > 0 && /electrolyt/i.test(String(e.label || ''))) {
        out.tabs += units;
      }
    }
    if (typeof J.readIntakeFoodGrams === 'function') {
      out.foodG = Math.max(0, Number(J.readIntakeFoodGrams()) || 0);
    }
    return out;
  } catch (_) { return null; }
}

/** "0.4 L drunk · 0.8 L left" — the tile's pair, in the tile's own unit. */
function _loggedPair(eaten, plan, unit, keyEaten, wordEaten) {
  var done = Math.max(0, Number(eaten) || 0);
  var total = Math.max(0, Number(plan) || 0);
  if (!(total > 0)) return '';
  var u = String(unit || '');
  var withUnit = function (n) { return _fmtTrace(n) + (u ? ' ' + u : ''); };
  // The %s that follows a tile's figure is ITS OWN (eaten / taken / drunk), so
  // each call states its word as well as its key: one shared fallback made the
  // water tile say "0.8 L eaten" (caught by the tile test).
  return withUnit(done) + ' ' + _t(keyEaten, wordEaten || 'eaten')
    + ' · ' + withUnit(Math.max(0, total - done)) + ' ' + _t('widget.nearbyTrails.fuelLeft', 'left');
}

/** "0.8 L drunk · 1.2 L in plan" — the pair that sits UNDER a remainder
 *  headline, so the total is stated as context instead of as the answer. */
function _againstPlan(taken, plan, unit, keyTaken, wordTaken) {
  var done = Math.max(0, Number(taken) || 0);
  var total = Math.max(0, Number(plan) || 0);
  if (!(total > 0)) return '';
  var u = String(unit || '');
  var withUnit = function (n) { return _fmtTrace(n) + (u ? ' ' + u : ''); };
  return withUnit(done) + ' ' + _t(keyTaken, wordTaken || 'taken')
    + ' \u00b7 ' + withUnit(total) + ' ' + _t('widget.nearbyTrails.fuelInPlan', 'in plan');
}

/** A tile figure: one decimal at most, and no trailing ".0" on a whole number. */
function _fmtTrace(n) {
  var v = Number(n);
  if (!isFinite(v)) return '0';
  var r = Math.round(v * 10) / 10;
  return (Math.abs(r - Math.round(r)) < 1e-9) ? String(Math.round(r)) : String(r);
}

/**
 * THE ROUTE'S FUELLING SUMMARY (user request 2026-11-26: "the whole is having
 * the info about the water, electrolytes, and meals for the route, like a
 * summary"). Four tiles: how much water to carry and how many sources are on
 * the line, electrolyte tabs, meal breaks and food weight, and whether any leg
 * needs a resupply. Every figure is READ from the plan the trip carries
 * (`tripPlanResult` through `_preStartIntakeSummary`) — nothing is re-derived —
 * and a missing figure is an honest dash, never a plausible zero.
 *
 * This is the non-trail surface: on trail the same numbers are split into the
 * next-intake CTAs, which is why this card does not repeat them as actions.
 */
function _renderFuelSummary(props) {
  var s = _preStartIntakeSummary();
  var saved = _savedPoiEntries(props);
  var waterStops = _waterStopsOnRoute(props, saved);
  // Food stops: the plan's timeline rows (`s.foodStops`) prove there is at least
  // one — the seam reports the NEXT advice of each kind, not a total — and the
  // route's tagged/saved food places are the rest, so the tile states the larger
  // of the two. A tile that says "—" while the card beside it offers the next
  // meal is contradicting itself (user report 2026-11-26).
  var foodStops = Math.max(s.foodStops || 0, _foodStopsOnRoute(props, saved));
  var dash = '—';
  var title = _t('widget.nearbyTrails.tripSummary', 'Trip summary');
  if (!s.hasPlan && !waterStops && !foodStops) {
    return '<div class="wr-fuel" role="group" aria-label="' + _esc(title) + '">'
      + '<div class="wr-fuel-head"><span class="wr-fuel-title">' + _esc(title) + '</span></div>'
      + '<div class="wr-empty-cat" role="status">' + _esc(_t('widget.nearbyTrails.fuelNoPlan', 'No water or food plan yet')) + '</div></div>';
  }
  // WHICH SUMMARY THIS IS (user report 2026-12-02: on a started trip the block
  // still read "Before you leave"). The sub was a literal, so no amount of
  // state could change it — it now asks the same pre-departure seam the card's
  // next-intake CTAs use, so the label and the CTAs can never disagree about
  // whether the walk has begun.
  var preStart = _tripPreStart();
  // CONSUMED AND LEFT, on trail only (user request 2026-12-04: "if on trail we
  // need to mention also how many are consumed and left").
  // AND THE LEFT FIGURE LEADS (user request 2026-12-08: "if ON trail mode. we
  // need to make easier to read what it is left for water and food and
  // electrolites"). The remainder is the headline in the tile's own unit, the
  // caption says "left" in words, and the small line states what has been taken
  // against the plan — the total moves down there, because on the trail it is the
  // context and not the answer. Before departure nothing is left, so the plan
  // keeps the figure; a log seam that cannot be read leaves the plan figure too,
  // rather than inventing a zero.
  var logged = preStart ? null : _trailIntakeLogged();
  var waterLeft = null;
  var foodLeft = null;
  var saltLeft = null;
  var waterProg = '';
  var foodProg = '';
  var saltProg = '';
  if (logged) {
    if (s.waterL > 0) {
      waterLeft = Math.max(0, s.waterL - (Number(logged.waterL) || 0));
      waterProg = _againstPlan(logged.waterL, s.waterL, 'L', 'widget.nearbyTrails.fuelDrunk', 'drunk');
    }
    if (s.foodKg > 0) {
      foodLeft = Math.max(0, s.foodKg * 1000 - (Number(logged.foodG) || 0));
      foodProg = _againstPlan(logged.foodG, s.foodKg * 1000, 'g', 'widget.nearbyTrails.fuelEaten', 'eaten');
    }
    if (s.electrolytes > 0) {
      saltLeft = Math.max(0, s.electrolytes - (Number(logged.tabs) || 0));
      saltProg = _againstPlan(logged.tabs, s.electrolytes, '', 'widget.nearbyTrails.fuelTaken', 'taken');
    }
  }
  // THE DAY'S MOVEMENT IN THE CORNER (user request 2026-12-08: "show a top right
  // coner badge for when we add water (resupply) or we consume it (red and
  // negative)"). Found water is a positive (+0.5 L, green), a sip out of the pack
  // is a negative (−0.2 L, red), and a day that neither found nor drank anything
  // gets no badge — a "+0 L" pill is a zero nobody asked about. The figure is NET,
  // because a day can do both and the pack holds the result.
  var waterBadge = null;
  if (logged) {
    var addedL = Math.max(0, Number(logged.waterAddedL) || 0);
    var drunkL = Math.max(0, Number(logged.waterL) || 0);
    var netL = addedL - drunkL;
    if (Math.abs(netL) >= 0.01) {
      var netAbs = _fmtTrace(Math.abs(netL));
      var netSign = netL > 0 ? '+' : '\u2212';
      waterBadge = {
        text: netSign + netAbs + ' L',
        dir: netL > 0 ? 'in' : 'out',
        aria: _t('widget.nearbyTrails.fuelWaterNet', 'Water in the pack {sign}{n} L since the trip began')
          .replace('{sign}', netSign).replace('{n}', netAbs)
      };
    }
  }
  var waterVal = (waterLeft != null)
    ? (_fmtTrace(waterLeft) + ' L')
    : (s.waterL > 0 ? _fmtLitres(s.waterL) : dash);
  // Water: the drinks the timeline plans, else the sources on the route (a trip
  // with no timeline yet still knows where the water is).
  var waterLabel = _t(waterLeft != null ? 'widget.nearbyTrails.fuelWaterLeft' : 'widget.nearbyTrails.fuelWater',
    waterLeft != null ? 'Water left' : 'Water to carry')
    + (s.waterBreaks > 0
      ? ' · ' + _t('widget.nearbyTrails.waterBreaksCount', '{n} drink breaks').replace('{n}', String(s.waterBreaks))
      : (waterStops > 0
        ? ' · ' + _t('widget.nearbyTrails.waterStopsCount', '{n} water stops').replace('{n}', String(waterStops))
        : ''));
  var saltVal = (saltLeft != null)
    ? _fmtTrace(saltLeft)
    : (s.electrolytes > 0
      ? _t('widget.nearbyTrails.electrolyteTabs', '{n} tabs').replace('{n}', String(s.electrolytes))
      : dash);
  // Meal breaks when the plan states them; otherwise the number of food stops it
  // plans (or the route offers). A bare count beside the "Food stops" label, so
  // singular/plural never needs a second string.
  // Food: the MEAL BREAKS the timeline plans (the same rows the briefing lists),
  // then the plan's per-person meals, then the food places on the route.
  var foodBreaks = s.foodBreaks > 0;
  // The food tile reads like the water one (user request 2026-11-26: "show the
  // kgs first and in the label show the number of breaks"): the WEIGHT is the
  // headline figure and the breaks are the caption, instead of a number that
  // meant breaks beside a caption that meant kilos.
  // The count is the same fact the tile used to carry as its figure: the
  // timeline's meal rows first, then the plan's per-person meals, then the food
  // places on the route — so the caption never disagrees with the plan.
  var foodCount = foodBreaks ? s.foodBreaks : (s.meals > 0 ? s.meals : foodStops);
  if (s.foodKcal > 0 && foodProg && foodProg.indexOf('kcal') === -1) foodProg += ' · ' + String(s.foodKcal) + ' kcal';
  if (!foodProg && s.foodKcal > 0) foodProg = String(s.foodKcal) + ' kcal' + (s.foodKg > 0 ? ' · ' + String(Math.round(s.foodKg * 1000)) + ' g in plan' : '');
  var mealVal = (foodCount > 0 ? String(foodCount) : dash);
  var mealLabel = _t(foodLeft != null ? 'widget.nearbyTrails.fuelMealsLeft' : 'widget.nearbyTrails.fuelMeals',
    foodLeft != null ? 'Meals left' : 'Meals');
  var resupplyVal = s.resupplyNeeded
    ? (s.resupplyText || _t('widget.nearbyTrails.resupplyNeeded', 'Resupply needed'))
    : (s.hasPlan ? _t('widget.nearbyTrails.fuelNone', 'Not needed') : dash);
  var resupplyLabel = _t('widget.nearbyTrails.fuelResupply', 'Resupply')
    + (s.resupplyShortfall ? ' · ' + s.resupplyShortfall : '');
  var fuelSub = preStart
    ? _t('widget.nearbyTrails.fuelBeforeLeave', 'Before you leave')
    : _t('widget.nearbyTrails.fuelOnTrail', 'On the trail');
  return '<div class="wr-fuel" role="group" aria-label="' + _esc(title) + '">'
    + '<div class="wr-fuel-head"><span class="wr-fuel-title">' + _esc(title) + '</span>'
    + '<span class="wr-fuel-sub">' + _esc(fuelSub) + '</span></div>'
    + '<div class="wr-fuel-grid">'
    // FOOD FIRST, WATER LAST (user request 2026-11-26: "swap the meal cell for
    // the water cell and viceversa") — food, electrolytes, water, resupply.
    + _fuelTile('food', mealVal, mealLabel, foodProg)
    + _fuelTile('salt', saltVal, _t(saltLeft != null ? 'widget.nearbyTrails.fuelSaltLeft'
      : 'widget.nearbyTrails.fuelElectrolytes', saltLeft != null ? 'Electrolytes left' : 'Electrolytes')
      + (s.electrolyteBreaks > 0
        ? ' · ' + _t('widget.nearbyTrails.electrolyteBreaks', '{n} doses').replace('{n}', String(s.electrolyteBreaks))
        : ''), saltProg)
    + _fuelTile('water', waterVal, waterLabel, waterProg, waterBadge ? { badge: waterBadge } : null)
    // The resupply tile is the PRESS when it states a shortfall: it opens the
    // resupply plan dialog (the same dialog the hydration advisory opens). With
    // no shortfall it states "Not needed" and stays a plain tile — there is
    // nothing behind it to explain.
    + _fuelTile('resupply', resupplyVal, resupplyLabel, '', s.resupplyNeeded ? {
      press: true,
      aria: _t('widget.nearbyTrails.openResupply', 'Resupply plan: {detail}').replace('{detail}',
        String(resupplyVal) + ' \u00b7 ' + String(resupplyLabel))
    } : null)
    + '</div></div>';
}

function _renderCta(kind, props) {
  if (kind === 'resupply') {
    var rs = _resupplyData();
    if (!rs) return '';
    var sub = _t('widget.nearbyTrails.resupplyNext', 'Resupply · gather {items} before {stop}')
      .replace('{items}', rs.text).replace('{stop}', rs.stop);
    // WHEN, not just what: the timeline places the resupply row on the trip's
    // own clock, so the CTA can answer "if and when" without a second plan.
    var rsWhen = '';
    var rsAdvice = _nextAdvice('resupply');
    if (rsAdvice) rsWhen = _adviceWhen(rsAdvice);
    var rsSub = rsWhen ? rsWhen + ' · ' + rs.text : rs.text;
    return '<button type="button" class="wr-cta wr-cta--resupply" data-wr-cta="resupply" data-wr-cta-when="' + _esc(rsWhen) + '" aria-label="' + _esc(sub) + '">'
      + '<span class="wr-cta-icon" aria-hidden="true">📦</span>'
      + '<span class="wr-cta-body">'
      + '<span class="wr-cta-kicker">' + _esc(_t('widget.nearbyTrails.cta.resupply', 'Next resupply')) + '</span>'
      + '<span class="wr-cta-title">' + _esc(rs.stop) + '</span>'
      + '<span class="wr-cta-sub">' + _esc(rsSub) + '</span>'
      + '</span>'
      + '<span class="wr-cta-action">' + _esc(_t('widget.nearbyTrails.cta.plan', 'Plan')) + '</span>'
      + '</button>';
  }

  var wantWater = kind === 'water';
  // THE TIMELINE'S OWN NEXT ADVICE FIRST: "Drink 340 ml · in 34 min · 09:03"
  // answers both halves of the question, while the plan row below only names
  // what the pack carries. The plan row stays as the fallback for a trip with
  // no timeline yet (pre-deploy, or a host without the seam).
  var advice = _nextAdvice(wantWater ? 'water' : 'food');
  if (advice) {
    var advTitle = _adviceTitle(advice);
    var advWhen = _adviceWhen(advice);
    var advAria = _t('widget.nearbyTrails.adviceContextAria', 'Planned: {what}')
      .replace('{what}', advTitle + (advWhen ? ' \u00b7 ' + advWhen : ''));
    if (!advTitle) advTitle = _t(wantWater ? 'widget.nearbyTrails.cta.water' : 'widget.nearbyTrails.cta.food', 'Next water');
    // CONTEXT, NOT A SECOND LOG (audit 2026-12-03). The recommendation and
    // its time belong on this card — it is where a walker reads what is coming
    // up the route — but the DRINK is logged where the day is read: the
    // hydration card and the on-trail dialog. A status line has no press, so
    // this card can never write a second entry for one drink.
    return '<button type="button" class="wr-cta wr-cta--' + kind + '" data-wr-cta="' + kind + '"'
      + ' data-wr-cta-open="' + (wantWater ? 'water' : 'meals') + '"'
      + (wantWater ? ' data-wr-cta-water="1"' : '') + ' aria-label="' + _esc(advAria) + '">'
      + '<span class="wr-cta-icon" aria-hidden="true">' + (wantWater ? '💧' : '🍽️') + '</span>'
      + '<span class="wr-cta-body">'
      + '<span class="wr-cta-kicker">' + _esc(_t(wantWater ? 'widget.nearbyTrails.cta.water' : 'widget.nearbyTrails.cta.food', wantWater ? 'Next water' : 'Next food')) + '</span>'
      + '<span class="wr-cta-title">' + _esc(advTitle) + '</span>'
      + (advWhen ? '<span class="wr-cta-sub">' + _esc(advWhen) + '</span>' : '')
      + '</span>'
      + '<span class="wr-cta-action">' + _esc(_t('widget.nearbyTrails.cta.log', 'Log')) + '</span>'
      + '</button>';
  }
  var rec = _nextPlanRecommendation(props, wantWater);
  if (!rec) {
    // Fallback: show next tagged POI/source as a recommendation if plan has none.
    var sources = _buildCategorySources(wantWater ? 'water' : 'food', props || {});
    var next = sources[0] || null;
    if (!next) return '';
    var detail = next.name + (next.km != null ? ' · ' + _fmtKm(next.km) : '');
    var fallbackSub = next.km != null
      ? (wantWater ? _t('widget.nearbyTrails.poiAhead', '{km} ahead').replace('{km}', _fmtKm(next.km)) : _fmtKm(next.km))
      : _t(wantWater ? 'widget.nearbyTrails.waterSource' : 'widget.nearbyTrails.foodSource', wantWater ? 'Water source' : 'Food source');
    return '<button type="button" class="wr-cta wr-cta--' + kind + '" data-wr-cta="' + kind + '"'
      + ' data-wr-cta-open="' + (wantWater ? 'water' : 'meals') + '">'
      + '<span class="wr-cta-icon" aria-hidden="true">' + (wantWater ? '💧' : '🍽️') + '</span>'
      + '<span class="wr-cta-body">'
      + '<span class="wr-cta-kicker">' + _esc(_t(wantWater ? 'widget.nearbyTrails.cta.water' : 'widget.nearbyTrails.cta.food', wantWater ? 'Next water' : 'Next food')) + '</span>'
      + '<span class="wr-cta-title">' + _esc(next.name) + '</span>'
      + '<span class="wr-cta-sub">' + _esc(fallbackSub) + '</span>'
      + '</span>'
      + '<span class="wr-cta-action">' + _esc(_t('widget.nearbyTrails.cta.log', 'Log')) + '</span>'
      + '</button>';
  }

  var meta = [];
  if (rec.slotLabel) meta.push(rec.slotLabel);
  if (rec.meta) meta.push(rec.meta);
  var subTxt = meta.join(' · ') || (wantWater ? _t('widget.nearbyTrails.intakeWater', 'Water logged today') : _t('widget.nearbyTrails.planSection', 'From your plan'));
  var aria = _t('widget.nearbyTrails.planContextAria', 'In the plan: {name}').replace('{name}', rec.name);
  return '<button type="button" class="wr-cta wr-cta--' + kind + '" data-wr-cta="' + kind + '"'
    + ' data-wr-cta-open="' + (wantWater ? 'water' : 'meals') + '"'
    + (rec.isWater ? ' data-wr-cta-water="1"' : '') + ' aria-label="' + _esc(aria) + '">'
    + '<span class="wr-cta-icon" aria-hidden="true">' + (wantWater ? '💧' : '🍽️') + '</span>'
    + '<span class="wr-cta-body">'
    + '<span class="wr-cta-kicker">' + _esc(_t(wantWater ? 'widget.nearbyTrails.cta.water' : 'widget.nearbyTrails.cta.food', wantWater ? 'Next water' : 'Next food')) + '</span>'
    + '<span class="wr-cta-title">' + _esc(rec.name) + '</span>'
    + '<span class="wr-cta-sub">' + _esc(subTxt) + '</span>'
    + '</span>'
    + '<span class="wr-cta-action">' + _esc(_t('widget.nearbyTrails.cta.log', 'Log')) + '</span>'
    + '</button>';
}

/**
 * Saved places near THIS route, as one quiet line under the POI heading.
 *
 * The list below it is route-TAGGED stops (a waypoint the user categorised);
 * this line is the library of saved places, and the count comes from the SAME
 * `RouteUiHelpers.routePoisNearby` the Saved Routes detail row shows — one
 * proximity rule, one radius, one number, so the two surfaces can never say a
 * place is nearby in one and far away in the other. Silent when the shared
 * seam is absent or the route has no coordinates.
 */
/**
 * The user's saved places that sit near this route, as list entries in the same
 * shape as tagged stops. The rule is the shared one (`routePoisNearby`: 2 km to
 * the route LINE, so a place beside a long leg counts, not only one beside a
 * named stop), which is also what the Saved Routes detail row counts — one
 * source of truth for "nearby".
 */
function _savedPoiEntries(props, maxKm) {
  var helpers = (typeof window !== 'undefined') ? window.RouteUiHelpers : null;
  if (!helpers || typeof helpers.routePoisNearby !== 'function') return [];
  var wps = _readTripWaypoints(props);
  if (!wps.length) return [];
  var hits = [];
  try {
    hits = (maxKm != null)
      ? (helpers.routePoisNearby(wps, maxKm) || [])
      : (helpers.routePoisNearby(wps) || []);
  } catch (_) { hits = []; }
  var out = [];
  for (var i = 0; i < hits.length; i++) {
    var poi = hits[i] && hits[i].poi;
    if (!poi) continue;
    var id = poi.id != null
      ? String(poi.id)
      : String(poi.name || '') + '@' + poi.lat + ',' + poi.lon;
    var pt = String(poi.pointType || '');
    var catMeta = null;
    for (var c = 0; c < POI_CATEGORIES.length; c++) {
      if (POI_CATEGORIES[c].id === pt) { catMeta = POI_CATEGORIES[c]; break; }
    }
    if (!catMeta) {
      catMeta = {
        id: 'saved',
        icon: '\uD83D\uDCCD',
        label: poi.customPointType ? String(poi.customPointType) : _t('widget.nearbyTrails.savedPoi', 'Saved')
      };
    }
    out.push({
      src: {
        id: 'poi-' + id,
        name: String(poi.name || ''),
        lat: poi.lat, lon: poi.lon,
        km: null,
        // Distance to the route LINE, not along it: a saved place found by the
        // wide fallback is beside the line somewhere, and the row states that
        // gap so it never reads like an along-route stop.
        routeKm: (hits[i] && typeof hits[i].routeKm === 'number') ? hits[i].routeKm : null,
        wide: maxKm != null,
        type: catMeta.label,
        status: 'saved',
        flow: '',
        lastReport: '',
        saved: true
      },
      cat: catMeta
    });
  }
  return out;
}

/**
 * THE POINT EVERY DISTANCE ON THIS CARD IS MEASURED FROM (user request
 * 2026-11-26: "the NEAR by POI should say how far it is from the base home or
 * user location"). Home base is the trip's own first stop — the place the walker
 * leaves from — so the number is available before any GPS prompt and does not
 * change while the card is on screen. A host that already knows a better origin
 * (a live fix, a chosen base) passes `props.base`.
 */
function _basePoint(props, wps) {
  var explicit = props && props.base;
  if (explicit && typeof explicit.lat === 'number' && typeof explicit.lon === 'number') {
    return { lat: explicit.lat, lon: explicit.lon, name: String(explicit.name || '') };
  }
  var list = Array.isArray(wps) ? wps : _readTripWaypoints(props);
  if (list.length) {
    var first = list[0] || {};
    if (typeof first.lat === 'number' && typeof first.lon === 'number') {
      return { lat: first.lat, lon: first.lon, name: String(first.name || '') };
    }
  }
  var draft = _readDraft(props) || {};
  var lat = Number(draft.originLat);
  var lon = Number(draft.originLon);
  if (isFinite(lat) && isFinite(lon) && (lat !== 0 || lon !== 0)) {
    return { lat: lat, lon: lon, name: String(draft.originName || draft.origin || '') };
  }
  return null;
}

// The card's rows, in ONE place: the list is rendered from them and the mini
// capsule states the first of them, so the collapsed preview can never say "no
// POI sources" beside a list that has one (user report 2026-11-26).
function _poiEntries(props) {
  var all = [];
  for (var i = 0; i < POI_CATEGORIES.length; i++) {
    var cat = POI_CATEGORIES[i];
    var list = _buildCategorySources(cat.id, props || {});
    for (var j = 0; j < list.length; j++) {
      var src = list[j];
      if (!src) continue;
      all.push({ src: src, cat: cat });
    }
  }
  _ensureCategories();
  var saved = _savedPoiEntries(props);
  for (var s = 0; s < saved.length; s++) all.push(saved[s]);
  // NOTHING ON THE LINE: the map can still hold saved places a few hundred
  // metres off it, so fall back to the nearest ones inside a STATED radius
  // rather than answering "no points of interest" beside visible pins.
  if (!all.length) {
    var wide = _savedPoiEntries(props, POI_WIDE_NEARBY_KM);
    if (wide.length) all = wide;
  }
  var base = _basePoint(props);
  for (var b = 0; b < all.length; b++) {
    var e = all[b];
    if (!e || !e.src || !base) continue;
    if (typeof e.src.lat === 'number' && typeof e.src.lon === 'number') {
      e.src.baseKm = _haversineKm(base.lat, base.lon, e.src.lat, e.src.lon);
    }
  }
  all.sort(function (a, b2) {
    var ak = (a.src && typeof a.src.baseKm === 'number') ? a.src.baseKm
      : ((a.src && typeof a.src.km === 'number') ? a.src.km : 1e9);
    var bk = (b2.src && typeof b2.src.baseKm === 'number') ? b2.src.baseKm
      : ((b2.src && typeof b2.src.km === 'number') ? b2.src.km : 1e9);
    return ak - bk;
  });
  return all;
}

/** Open one POI on the app's map with the place it was measured FROM, so the map
 *  frames exactly the pair the row just described (user request 2026-11-26: tap a
 *  POI → full map preview with the user location and the POI, zoomed to fit).
 *  The Map panel already fits its waypoint group, so handing it the base + place
 *  is the fit — no new map API, no second map surface. */
function _openPoiOnMap(base, poi) {
  if (!poi || typeof poi.lat !== 'number' || typeof poi.lon !== 'number') return false;
  var wps = [];
  if (base && typeof base.lat === 'number' && typeof base.lon === 'number') {
    wps.push({
      lat: base.lat, lon: base.lon, type: 'origin',
      name: base.name || _t('widget.nearbyTrails.baseHome', 'Home base')
    });
  }
  // `lat`/`lon`/`name` travel beside the pair because that is how the map's
  // read-only drill-in names the place it was opened on (DiscoveryPanel does
  // the same). The PLACE itself rides `focusPois`, never `waypoints`: it is
  // already a row in the panel's own POI list, and seeding it as a stop
  // listed and painted the same place twice (user report 2026-11-26).
  var mapProps = {
    readOnly: true, waypoints: wps,
    focusPois: [{ lat: poi.lat, lon: poi.lon, name: String(poi.name || ''), pointType: poi.pointType || '' }],
    lat: poi.lat, lon: poi.lon, name: String(poi.name || '')
  };
  // FULL modal map, not the condensed right-panel card (user request): a POI
  // row is a "show me where this is" action, and the framed place needs the
  // room. The registry-backed inspector is the seam that can mount fullscreen;
  // the condensed `globalShowPanel` stays as the fallback for early boot.
  try {
    if (typeof window !== 'undefined' && window.globalRightInspector
        && typeof window.globalRightInspector.mountPanel === 'function') {
      if (window.globalRightInspector.mountPanel('map', mapProps, { push: true, fullscreen: true }) !== false) return true;
    }
  } catch (_) { /* fall through to the condensed panel */ }
  try {
    if (typeof window !== 'undefined' && typeof window.globalShowPanel === 'function') {
      if (window.globalShowPanel('map', mapProps)) return true;
    }
  } catch (_) { /* fall through to the picker map */ }
  try {
    if (typeof window !== 'undefined' && window.mapLeaflet
        && typeof window.mapLeaflet.openMap === 'function') {
      window.mapLeaflet.openMap({ lat: poi.lat, lon: poi.lon, name: poi.name, pick: false });
      return true;
    }
  } catch (_) { /* no map available */ }
  return false;
}

function _renderNearbyPois(props, opts) {
  var all = _poiEntries(props);
  var wideOnly = !!(all.length && all[0].src && all[0].src.wide);
  // A TYPE FILTER is presentation only: the entries are already ordered by
  // distance from the base, so the filtered list keeps that order.
  var filterType = (opts && opts.type) ? String(opts.type) : '';
  if (filterType) {
    all = all.filter(function (e) { return !!(e && e.cat && e.cat.id === filterType); });
    wideOnly = !!(all.length && all[0].src && all[0].src.wide);
  }
  // THE CARD SHOWS THE NEAREST ONE, the panel shows them all (user request
  // 2026-11-26: "this only should show the nearest POI in regards to the user,
  // but also show a badge of the total near by POIs"). The count badge keeps
  // stating the TOTAL, so a short list never hides how much there is — the
  // panel's own count is the same number from the same list.
  var total = all.length;
  var limit = (opts && typeof opts.limit === 'number') ? opts.limit : 1;
  var shown = (limit > 0) ? all.slice(0, limit) : all;
  if (!all.length) {
    var started = _tripStarted();
    // THIS LIST IS EVERY POI CATEGORY (water, shelter, camp, food), so the empty
    // statement cannot be about water alone (user report 2026-11-23: "it is not
    // only for water pois"). And the two states do not share an action: on an
    // active trip the route map is read-only from here, so telling the walker to
    // "tag waypoints on the map" named something they cannot do (same report:
    // "don't mention tag waypoints on the map if we are in an active trip a we
    // cannot do it directly from here"). The live copy states the fact and
    // stops; only the pre-trip copy carries the instruction, where it is true.
    var emptyCopy = started
      ? _t('widget.nearbyTrails.emptyLive', 'No points of interest on this route yet.')
      : _t('widget.nearbyTrails.emptyPreTrip', 'No points of interest tagged yet. Before you leave, tag water, shelter and camp on the route map.');
    return '<div class="wr-pois"><div class="wr-pois-head"><span class="wr-pois-title">' + _esc(_t('widget.nearbyTrails.nearbyPois', 'Nearby POIs')) + '</span></div>'
      + '<div class="wr-empty-cat" role="status">' + _esc(emptyCopy) + '</div></div>';
  }
  var base = _basePoint(props);
  var rows = shown.map(function (entry) {
    var src = entry.src;
    var cat = entry.cat;
    var isSaved = !!src.saved;
    var relClass = isSaved ? 'saved' : _poiStatusClass(src.status);
    var rel = isSaved ? _t('widget.nearbyTrails.savedPoi', 'Saved') : _poiStatusLabel(src.status);
    var kmBadge = isSaved
      ? (src.wide && src.routeKm != null
        ? '<span class="wr-dist-badge">' + _esc(_t('panel.map.poiRouteDistance', '{d} from the route').replace('{d}', _fmtKm(src.routeKm))) + '</span>'
        : '<span class="wr-saved-chip">' + _esc(_t('widget.nearbyTrails.onRoute', 'near route')) + '</span>')
      : (src.km != null ? '<span class="wr-dist-badge">+' + _fmtKm(src.km) + '</span>' : '');
    // DISTANCE FROM THE BASE IS THE ROW'S HEADLINE NUMBER (user request
    // 2026-11-26: "the NEAR by POI should say how far it is from the base home or
    // user location"). It replaces the value-less "near route" chip — the Saved
    // tag on the right still says WHAT the row is, so nothing is stated twice.
    var baseChip = (typeof src.baseKm === 'number')
      ? '<span class="wr-dist-badge">' + _esc(_t('widget.nearbyTrails.poiFromBase', '{d} from base').replace('{d}', _fmtKm(src.baseKm))) + '</span>'
      : kmBadge;
    // The wide fallback's distance-from-the-line is why those rows are listable at
    // all, so it moves to the meta line instead of disappearing behind the base
    // distance.
    var wideMeta = (isSaved && src.wide && src.routeKm != null)
      ? ' · ' + _t('panel.map.poiRouteDistance', '{d} from the route').replace('{d}', _fmtKm(src.routeKm))
      : '';
    // A tagged stop keeps its along-route figure, in the meta line, when the
    // badge slot is taken by the base distance.
    var routeMeta = (!isSaved && src.km != null && typeof src.baseKm === 'number')
      ? ' · +' + _fmtKm(src.km)
      : '';
    // TAPPING A POI OPENS THE MAP ON IT (user request 2026-11-26): the row
    // carries the coordinates and the base, so the map can frame exactly the pair
    // the badge just described.
    var canOpen = (typeof src.lat === 'number' && typeof src.lon === 'number');
    var _poiSvg = '';
    var _poiClr = '';
    try {
      var _RH = (typeof window !== 'undefined') ? window.RouteUiHelpers : null;
      var _catId = String((cat && cat.id) || '');
      if (_RH && typeof _RH.pointTypeSvgHtml === 'function') _poiSvg = _RH.pointTypeSvgHtml(_catId, 14) || '';
      else if (_RH && typeof _RH.placeIcon === 'function') _poiSvg = _RH.placeIcon(_catId, 14) || '';
      if (_RH && typeof _RH.pointTypeTint === 'function') _poiClr = _RH.pointTypeTint(_catId) || '';
      else if (_RH && typeof _RH.placeTint === 'function') _poiClr = _RH.placeTint(_catId) || '';
    } catch (_) {}
    var _poiIcon = _poiSvg || _esc((cat && cat.icon) || '📍');
    return '<div class="wr-source-card wr-source-card--poi ' + _esc(src.status) + '" data-wr-poi-id="' + _esc(src.id) + '"'
      + (canOpen
        ? ' role="button" tabindex="0" data-wr-poi-lat="' + _esc(src.lat) + '" data-wr-poi-lon="' + _esc(src.lon) + '"'
          + ' data-wr-poi-name="' + _esc(src.name || '') + '"'
          + ' aria-label="' + _esc(_t('widget.nearbyTrails.poiOpenMapAria', 'Show {name} on the map').replace('{name}', String(src.name || ''))) + '"'
        : '')
      + (_poiClr ? ' style="border-left:3px solid ' + _esc(_poiClr) + ';"' : '')
      + '>'
      + '<div class="wr-src-left">'
      + '<div class="wr-src-name"><span aria-hidden="true"' + (_poiClr ? ' style="color:' + _esc(_poiClr) + '"' : '') + '>' + _poiIcon + '</span> ' + _esc(src.name) + '</div>'
      + '<div class="wr-src-meta"><span>' + _esc(cat.label) + '</span>' + routeMeta + _esc(wideMeta) + (src.flow ? ' · <span style="color:var(--accent,#06b6d4);">' + _esc(src.flow) + '</span>' : '') + '</div>'
      + '</div>'
      + '<div class="wr-src-right">' + baseChip + (relClass === 'saved' ? '' : '<span class="wr-reliability-tag ' + relClass + '">' + rel + '</span>') + '</div>'
      + '</div>';
  }).join('');
  // NO SECOND SAVED-PLACES COUNT: the row and the head's own count already say
  // what is here (user request 2026-11-26: "remove duplicated data"). Only the
  // wide fallback keeps a note, because its radius is information no row states.
  var savedNote = wideOnly
    ? '<div class="wr-pois-saved" role="note">' + _esc(_t('widget.nearbyTrails.wideNearbyNote', 'Nothing on the route line — nearest saved places, up to {n} km away').replace('{n}', String(POI_WIDE_NEARBY_KM))) + '</div>'
    : '';
  return '<div class="wr-pois"><div class="wr-pois-head"><span class="wr-pois-title">' + _esc(_t('widget.nearbyTrails.nearbyPois', 'Nearby POIs')) + '</span><span class="wr-pois-count" title="' + _esc(_t('widget.nearbyTrails.poiTotalTitle', '{n} nearby places in total').replace('{n}', String(total))) + '" aria-label="' + _esc(_t('widget.nearbyTrails.poiTotalTitle', '{n} nearby places in total').replace('{n}', String(total))) + '">' + total + '</span><button type="button" class="wr-pois-all" data-wr-pois-all="1" aria-label="' + _esc(_t('widget.nearbyTrails.seeAllPois', 'See all places')) + '">' + _esc(_t('widget.nearbyTrails.seeAllPois', 'See all places')) + '</button></div>'
    + savedNote
    + '<div class="wr-poi-list">' + rows + '</div></div>';
}

function _renderBody(catId, props) {
  // NEXT WATER / NEXT MEAL ARE TRAIL-MODE PROMPTS (user request 2026-11-26:
  // "if the trip hasn't started yet, don't show the next water or next meal").
  // Before the trip the card states what the route CARRIES instead; on trail it
  // keeps the intake CTAs. The summary itself is always on top, because the
  // totals are useful in both modes and are the one thing the card is asked for.
  var preStart = _tripPreStart();
  var summary = _renderFuelSummary(props);
  var ctas = preStart
    ? ''
    : [_renderCta('water', props), _renderCta('food', props), _renderCta('resupply', props)].filter(Boolean).join('');
  return (summary || '')
    + (ctas ? '<div class="wr-cta-stack">' + ctas + '</div>' : '')
    + _renderNearbyPois(props);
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
    if (hsc && typeof hsc.deriveHydrationRows === 'function'
        && (typeof hsc.tripPlanResult === 'function'
          || (typeof hsc.tripDraftScenario === 'function' && typeof hsc.calculate === 'function'))) {
      // The plan the pack and the card state (`tripPlanResult`), so the water
      // row here names the same amount — frozen plan when the trip has started.
      var planRes = (typeof hsc.tripPlanResult === 'function')
        ? hsc.tripPlanResult(draft)
        : hsc.calculate(hsc.tripDraftScenario(draft));
      var rows = hsc.deriveHydrationRows(planRes, _t) || [];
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

function _poiRowEl(target) {
  if (!target) return null;
  if (typeof target.closest === 'function') return target.closest('[data-wr-poi-lat]');
  if (typeof target.getAttribute === 'function' && target.getAttribute('data-wr-poi-lat') != null) return target;
  return null;
}

function _openPoiRow(rowEl, props) {
  if (!rowEl || typeof rowEl.getAttribute !== 'function') return;
  var lat = Number(rowEl.getAttribute('data-wr-poi-lat'));
  var lon = Number(rowEl.getAttribute('data-wr-poi-lon'));
  if (!isFinite(lat) || !isFinite(lon)) return;
  var poi = { lat: lat, lon: lon, name: rowEl.getAttribute('data-wr-poi-name') || '' };
  // THE SAME DESTINATION AS THE ROUTE PANEL'S PLACE ROWS (user request
  // 2026-11-27): where a deployed route exists, a place opens the CANONICAL
  // read-only route map with that place pointed at — route line, its own POIs,
  // and this row's place framed. It used to open a base+place map instead, so
  // the same press meant two different maps depending on where the row lived.
  try {
    if (typeof window !== 'undefined' && typeof window.globalOpenActiveTripMap === 'function') {
      var r = (typeof window.globalGetActiveTripRoute === 'function') ? window.globalGetActiveTripRoute() : null;
      var hasRoute = !!(r && ((Array.isArray(r.waypoints) && r.waypoints.length) || r.routeId));
      if (hasRoute) {
        window.globalOpenActiveTripMap({
          focusPois: [{ lat: lat, lon: lon, name: poi.name }],
          lat: lat, lon: lon, name: poi.name
        });
        return;
      }
    }
  } catch (_) { /* fall through to the base+place map */ }
  if (_openPoiOnMap(_basePoint(props), poi)) return;
  try {
    if (typeof window !== 'undefined' && typeof window.globalShowToast === 'function') {
      window.globalShowToast(_t('widget.activeTrip.status.openMapFailed', 'Map unavailable right now — try again in a moment.'), 'error');
    }
  } catch (_) { /* no toast seam */ }
}

function _openAllPois() {
  if (typeof window === 'undefined') return false;
  if (typeof window.globalOpenWidgetFullPanel === 'function') {
    try { if (window.globalOpenWidgetFullPanel('NearbyTrails')) return true; } catch (_) {}
  }
  if (typeof window.globalShowPanel === 'function') {
    try { if (window.globalShowPanel('nearby-trails')) return true; } catch (_) {}
  }
  return false;
}

function _wireBodyControls(slotEl, props, cat) {
  // ONE delegated pair on the card body, so the POI rows stay tappable across
  // every re-render (the rows are rebuilt by innerHTML). The props are read at
  // press time, never captured from the first mount.
  slotEl.__wrPoiProps = props;
  if (typeof slotEl.addEventListener === 'function' && !slotEl.__wrPoiBound) {
    slotEl.__wrPoiBound = true;
    slotEl.addEventListener('click', function (ev) {
      var allBtn = (ev && ev.target && typeof ev.target.closest === 'function') ? ev.target.closest('[data-wr-pois-all]') : null;
      if (allBtn) {
        if (ev && typeof ev.stopPropagation === 'function') ev.stopPropagation();
        _openAllPois();
        return;
      }
      var rowEl = _poiRowEl(ev && ev.target);
      if (!rowEl) return;
      if (ev && typeof ev.stopPropagation === 'function') ev.stopPropagation();
      _openPoiRow(rowEl, slotEl.__wrPoiProps);
    });
    slotEl.addEventListener('keydown', function (ev) {
      if (!ev || (ev.key !== 'Enter' && ev.key !== ' ')) return;
      var allBtn = (ev && ev.target && typeof ev.target.closest === 'function') ? ev.target.closest('[data-wr-pois-all]') : null;
      if (allBtn) {
        if (typeof ev.preventDefault === 'function') ev.preventDefault();
        _openAllPois();
        return;
      }
      var rowEl = _poiRowEl(ev.target);
      if (!rowEl) return;
      if (typeof ev.preventDefault === 'function') ev.preventDefault();
      _openPoiRow(rowEl, slotEl.__wrPoiProps);
    });
  }
  // The resupply TILE opens the resupply plan dialog — the same one the
  // hydration widget's "Resupply needed" advisory opens (user request
  // 2026-12-06). One dialog, two doors, so the two surfaces cannot explain the
  // same shortfall differently.
  var rsTile = null;
  try { rsTile = slotEl.querySelector('[data-wr-resupply-dialog]'); } catch (_) { rsTile = null; }
  if (rsTile && !rsTile.__wrResupplyBound && typeof rsTile.addEventListener === 'function') {
    rsTile.__wrResupplyBound = true;
    rsTile.addEventListener('click', function (ev) {
      if (ev && typeof ev.preventDefault === 'function') ev.preventDefault();
      if (ev && typeof ev.stopPropagation === 'function') ev.stopPropagation();
      var opened = null;
      try { opened = openResupplyDialog(); } catch (_) { opened = null; }
      // No plan to state (no trip, or a dialog host that is not up yet): the
      // tile keeps the door it had before rather than becoming a dead press.
      if (opened) return;
      try {
        if (typeof window !== 'undefined' && typeof window.globalShowPanel === 'function') {
          if (window.globalShowPanel('hydration-and-nutrition')) return;
        }
        if (typeof window !== 'undefined' && window.globalRightInspector
            && typeof window.globalRightInspector.mountPanel === 'function') {
          window.globalRightInspector.mountPanel('hydration-and-nutrition');
        }
      } catch (_) { /* best-effort */ }
    });
  }
  slotEl.querySelectorAll('[data-wr-cta]').forEach(function (btn) {
    if (!btn || typeof btn.addEventListener !== 'function' || btn.__wrCtaBound) return;
    btn.__wrCtaBound = true;
    btn.addEventListener('click', function (ev) {
      if (ev && typeof ev.stopPropagation === 'function') ev.stopPropagation();
      var kind = btn.getAttribute('data-wr-cta') || '';
      if (kind === 'resupply') {
        try {
          if (typeof window !== 'undefined' && typeof window.globalShowPanel === 'function') {
            if (window.globalShowPanel('hydration-and-nutrition')) return;
          }
        } catch (_) {}
        try {
          if (typeof window !== 'undefined' && window.globalRightInspector
              && typeof window.globalRightInspector.mountPanel === 'function') {
            window.globalRightInspector.mountPanel('hydration-and-nutrition');
          }
        } catch (_) {}
        return;
      }

      // Any other CTA OPENS the day's log (audit 2026-12-03): the drink is
      // logged on the day surface — this card only says what is coming up, so
      // it can never write a second entry for one drink.
      var openGroup = btn.getAttribute('data-wr-cta-open') || '';
      if (!openGroup) return;
      try {
        if (typeof openOnTrailDialog === 'function') openOnTrailDialog({ group: openGroup });
      } catch (_) { /* no dialog seam on this host */ }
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

  var poiEntries = _poiEntries(props);
  var headerHtml = _renderHeader(sources[0]);
  // The collapsed capsule states the SAME first place the list opens with, so a
  // card whose list has a POI never claims it has none (user report 2026-11-26: a
  // duplicate state on one card).
  var miniHtml = _renderMiniPreview(poiEntries[0]);
  var bodyHtml = '<div class="wr-body">' + _renderBody(cat, props) + '</div>';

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
  // The card can be on screen when the trip STARTS, so a label written before
  // departure must not survive it (user report 2026-12-02: the summary kept
  // saying "Before you leave" on a running trip). Same re-render seam the Trip
  // Dialer uses for this event, so both cards flip together.
  _wrLiveSlot = slotEl;
  _wrLiveProps = props;
  _wireStateSync();
}

function unmountNearbyTrailsWidget(slotEl) {
  if (!slotEl) return;
  if (_wrLiveSlot === slotEl) { _wrLiveSlot = null; _wrLiveProps = null; }
  slotEl.innerHTML = '';
}

// One listener per load, targeting whichever slot mounted last (the pattern the
// Gear Pack and Trip Dialer use); re-mounting re-reads the trip state the sub
// and the CTAs both answer from.
var _wrLiveSlot = null;
var _wrLiveProps = null;
var _wrStateSyncWired = false;
function _wireStateSync() {
  if (_wrStateSyncWired) return;
  if (typeof window === 'undefined' || typeof window.addEventListener !== 'function') return;
  _wrStateSyncWired = true;
  var repaint = function () {
    if (!_wrLiveSlot) return;
    try { mountNearbyTrailsWidget(_wrLiveSlot, _wrLiveProps || {}); } catch (_) { /* a repaint never breaks the card */ }
  };
  window.addEventListener('at:confirm-state-changed', repaint);
  // A LOGGED DRINK IS A CHANGE (user report 2026-12-04: the water tile "is not
  // updated after I logged water"). The hydration surfaces announce every
  // intake, and this card's water caption counts the timeline's remaining
  // drink breaks — so the same in-tab signal repaints it.
  window.addEventListener('td:hnp-consumption-changed', repaint);
}

function refreshNearbyTrailsWidget(slotEl, data) {
  if (!slotEl) return;
  mountNearbyTrailsWidget(slotEl, data || {});
}

// ── Panel seams for NearbyTrailsFullWidget ───────────────────────────────────
// The full view is a SECOND HOST for this widget's data, not a second model
// (user request 2026-11-26): it asks these bridges, so the panel can never
// list a place, a distance or a fuel figure the card disagrees with. Kept as
// `window.*` because the Full widgets load through the include pipeline and
// share no import graph with the cards (same contract TripRouteFull uses).
globalThis.nearbyTrailsFuelHtml = function nearbyTrailsFuelHtml(props) {
  try { return _renderFuelSummary(props || {}); } catch (_) { return ''; }
};
globalThis.nearbyTrailsPoiListHtml = function nearbyTrailsPoiListHtml(props, type) {
  // `limit: 0` — the PANEL lists every place; the card's default is the nearest
  // one (see the limit in _renderNearbyPois).
  try { return _renderNearbyPois(props || {}, { type: type || '', limit: 0 }); } catch (_) { return ''; }
};
/** The entries the panel filters and frames, as plain data: `{ base, pois }` with
 *  each place's coordinates, type and distance from the base, already ordered
 *  by that distance. */
globalThis.nearbyTrailsPanelData = function nearbyTrailsPanelData(props) {
  var base = null;
  var out = [];
  try {
    base = _basePoint(props || {});
    var all = _poiEntries(props || {});
    for (var i = 0; i < all.length; i++) {
      var e = all[i];
      if (!e || !e.src) continue;
      var src = e.src;
      if (typeof src.lat !== 'number' || typeof src.lon !== 'number') continue;
      var cat = e.cat || {};
      out.push({
        id: String(src.id || ''),
        name: String(src.name || ''),
        catId: String(cat.id || 'saved'),
        catIcon: String(cat.icon || ''),
        catLabel: String(cat.label || ''),
        lat: src.lat,
        lon: src.lon,
        baseKm: (typeof src.baseKm === 'number') ? src.baseKm : null,
        saved: !!src.saved,
        status: String(src.status || '')
      });
    }
  } catch (_) { out = []; }
  return { base: base, pois: out };
};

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
