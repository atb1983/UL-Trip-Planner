// js/route-ui-helpers.mjs
// =====================================================================
// Shared route-UI helpers — single source of truth for the formatting /
// escaping / activity-vocabulary helpers that SavedRoutesPanel,
// route-actions, TripHistoryWidget and others each re-defined privately
// (legacy-gas-runtime-findings F2: "Panels are self-contained IIFEs that
// redefine shared utilities").
//
// ESM consumers `import { esc, fmtDate, ... }` from here. Classic inlined
// scripts that cannot `import` (GAS include pipeline) receive the same set
// as `window.RouteUiHelpers` — a sanctioned bridge recorded in
// scripts/window-namespace-repo-baseline.json (AGENTS §8). The bridge is
// the transitional seam; when every consumer is a module the window write
// is deleted (findings P4).
//
// No dependencies beyond stable globals (window.globalT, window.globalShowToast,
// window.Units) — the same contracts the legacy copies used, so behavior is
// identical.

export function esc(s) {
  if (s == null) return '';
  return String(s).replace(/[&<>"']/g, function (c) {
    return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
  });
}

/** Resolve an i18n key; falls back to fallback when dict is unavailable. */
export function t(key, fallback) {
  if (typeof window !== 'undefined' && typeof window.globalT === 'function') {
    return window.globalT(key) || fallback || key;
  }
  return fallback || key;
}

export function toast(msg, type) {
  if (typeof window !== 'undefined' && typeof window.globalShowToast === 'function') {
    window.globalShowToast(msg, type || 'info');
  }
}

/** Format total seconds as "Xh Ym". */
export function fmtDuration(totalSec) {
  if (totalSec == null || totalSec <= 0) return '--';
  var hrs = Math.floor(totalSec / 3600);
  var mins = Math.round((totalSec % 3600) / 60);
  if (hrs > 0 && mins > 0) return hrs + 'h ' + mins + 'm';
  if (hrs > 0) return hrs + 'h';
  return mins + 'm';
}

/** Format a Date as YYYY-MM-DD. */
export function fmtDate(ts) {
  var d = new Date(ts);
  if (isNaN(d.getTime())) return '';
  return d.getFullYear() + '-' +
    String(d.getMonth() + 1).padStart(2, '0') + '-' +
    String(d.getDate()).padStart(2, '0');
}

/** Relative time: "2d ago", "1w ago", "just now". */
export function relativeTime(ts) {
  var now = Date.now();
  var diff = now - ts;
  if (diff < 60000) return 'just now';
  if (diff < 3600000) return Math.round(diff / 60000) + 'm ago';
  if (diff < 86400000) return Math.round(diff / 3600000) + 'h ago';
  if (diff < 604800000) return Math.round(diff / 86400000) + 'd ago';
  return Math.round(diff / 604800000) + 'w ago';
}

/** Haversine distance in km. */
export function haversineKm(lat1, lon1, lat2, lon2) {
  var R = 6371;
  var dLat = (lat2 - lat1) * Math.PI / 180;
  var dLon = (lon2 - lon1) * Math.PI / 180;
  var a = Math.sin(dLat / 2) * Math.sin(dLat / 2)
    + Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180)
    * Math.sin(dLon / 2) * Math.sin(dLon / 2);
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

/** Distance via the canonical Units module (metric fallback). */
export function fmtRouteDist(km) {
  if (typeof window !== 'undefined' && window.Units && typeof window.Units.formatDistance === 'function') {
    return window.Units.formatDistance(km, { inKm: true });
  }
  return km.toFixed(1) + ' km';
}

/** Elevation via the canonical Units module (metric fallback). */
export function fmtRouteElev(metres) {
  if (typeof window !== 'undefined' && window.Units && typeof window.Units.formatElevation === 'function') {
    return window.Units.formatElevation(metres);
  }
  return Math.round(metres).toLocaleString() + ' m';
}

/**
 * Sum positive elevation deltas across a geometry point array of the form
 * `[lon, lat, elev]`. Pure — extracted from MapPanel (god-file decoupling)
 * so both the map stats and any route summary share one implementation.
 * @param {Array} coords - array of [lon, lat, elev] tuples.
 * @returns {number} total positive ascent in metres (rounded).
 */
export function ascentFromCoords(coords) {
  if (!coords || !coords.length || coords.length < 2) return 0;
  var total = 0;
  for (var c = 1; c < coords.length; c++) {
    if (coords[c].length < 3 || coords[c - 1].length < 3) continue;
    var d = coords[c][2] - coords[c - 1][2];
    if (d > 0) total += d;
  }
  return Math.round(total);
}

export const ACTIVITY_EMOJI = {
  hiking: '⛰️', cycling: '🚴', running: '🏃', walking: '🚶'
};
export const ACTIVITY_LABELS = {
  hiking: 'Hiking', cycling: 'Cycling', running: 'Running', walking: 'Walking'
};
export const TRANSPORT_EMOJI = { walk: '🚶', cycle: '🚴', car: '🚗', bus: '🚌' };
export const TRANSPORT_LABELS = { walk: 'Foot-hiking', cycle: 'Bike', car: 'Car', bus: 'Bus' };

// Transitional bridge for classic inlined consumers (AGENTS §8). Delete
// when every consumer imports (findings P4).
if (typeof window !== 'undefined') {
  window.RouteUiHelpers = {
    esc: esc,
    t: t,
    toast: toast,
    fmtDuration: fmtDuration,
    fmtDate: fmtDate,
    relativeTime: relativeTime,
    haversineKm: haversineKm,
    fmtRouteDist: fmtRouteDist,
    fmtRouteElev: fmtRouteElev,
    ascentFromCoords: ascentFromCoords,
    ACTIVITY_EMOJI: ACTIVITY_EMOJI,
    ACTIVITY_LABELS: ACTIVITY_LABELS,
    TRANSPORT_EMOJI: TRANSPORT_EMOJI,
    TRANSPORT_LABELS: TRANSPORT_LABELS,
  };
}
