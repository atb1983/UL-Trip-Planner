/**
 * routes.mjs — mapLeaflet.js:750-849
 * ===========================================
 *
 * Seam extracted from the shared map module; see the module body for the
 * original per-function documentation.
 *
 * Include contract:
 *   - Real ESM, imported by js/components/map-leaflet/index.mjs, which the
 *     shell's module block imports as '/js/components/map-leaflet/index.mjs'.
 *   - The classic host (src/components/mapLeaflet.js) runs FIRST and creates
 *     window.mapLeaflet; this module EXTENDS that object, never replaces it,
 *     so the public surface stays exactly what it was.
 *   - Load order matters: the host's inline <script> precedes the module block.
 *
 * Extracted verbatim from src/components/mapLeaflet.js (god-file split —
 * ai-validate MAX_FILE_LENGTH). Bodies are moved unchanged so the split stays
 * reviewable; only the module wrapper is new.
 */

import { mapSurface, provide } from './surface.mjs';

/* The classic host owns the surface object; this module only extends it
   (see surface.mjs for the missing-surface + non-clobber rules). */
const surface = mapSurface();

// ─── Shared route-drawing helpers (MapPanel · SavedRoutesPanel preview) ──
// The route polyline + numbered step markers used to live only inside
// MapPanel._drawRoutePolyline. Extracted so the SavedRoutesPanel preview
// renders the exact same visuals (saved routes persist routeFeature, so
// the preview can draw the real ORS geometry + steps too).

/**
 * Convert a GeoJSON LineString coordinates array ([lon, lat] pairs) into
 * Leaflet latlngs ([[lat, lon], ...]).
 */
export function routeCoordsToLatLngs(routeCoords) {
  var latlngs = [];
  if (!routeCoords) return latlngs;
  for (var i = 0; i < routeCoords.length; i++) {
    var c = routeCoords[i];
    if (c && typeof c[0] === 'number' && typeof c[1] === 'number') {
      latlngs.push([c[1], c[0]]);
    }
  }
  return latlngs;
}

/**
 * Create the shared cyan route polyline layer — the canonical route line
 * every surface draws (one colour, one cap style), so a widget cannot fork
 * the route colour. opts: { color, weight, opacity, dashArray }.
 * opts.color is for the rare non-route overlay (a measurement line), not
 * for per-widget route branding.
 * Returns an L.Polyline (NOT added — caller adds/stores it) or null when
 * fewer than 2 valid points.
 */
export function createRoutePolyline(latlngs, opts) {
  var L = window.L;
  if (!L || !latlngs || latlngs.length < 2) return null;
  var style = {
    color: (opts && opts.color) || '#06b6d4',
    weight: (opts && opts.weight) || 5,
    opacity: (opts && opts.opacity) != null ? opts.opacity : 0.85,
    lineCap: 'round', lineJoin: 'round',
    // A routed line carries thousands of vertices and the join can carry the
    // same. Leaflet's default tolerance is 1px; at 1.5px the line stays on the
    // road at every zoom the panel opens at, with a third less to project on
    // each zoom step (panning/zooming smoothness, user report 2026-12-08).
    smoothFactor: 1.5
  };
  // Dashed variant (the un-routed / straight-line preview). Only set when
  // asked, so a solid route never carries a stray dash pattern.
  if (opts && opts.dashArray) style.dashArray = opts.dashArray;
  return L.polyline(latlngs, style);
}

/**
 * The pane the WAYPOINT JOIN draws in, returned as a Leaflet `pane` name (or
 * null when the instance cannot make panes — a stub map).
 *
 * Leaflet paints every path in `overlayPane` (z 400) in ADD order, so a join
 * added before the local-paths overlay was silently buried under it, and one
 * added after it was buried by the next fetch. A pane fixes the stacking once:
 * z 460 is above every overlay path and below the waypoint chips
 * (`markerPane`, z 600), so the line being drawn is never hidden and never
 * covers the pins it connects (user request 2026-12-08).
 */
export function ensureJoinPane(map) {
  if (!map) return null;
  var name = 'mpJoinPane';
  try {
    if (typeof map.getPane === 'function' && map.getPane(name)) return name;
    if (typeof map.createPane !== 'function') return null;
    map.createPane(name);
    var pane = typeof map.getPane === 'function' ? map.getPane(name) : null;
    if (pane && pane.style) pane.style.zIndex = '460';
    return name;
  } catch (_) { return null; }
}

/**
 * Flatten ORS route segments into one ordered list of steps.
 * feature: { properties: { segments: [{ steps: [...] }] } }
 */
export function flattenRouteSteps(feature) {
  var allSteps = [];
  if (!feature || !feature.properties || !feature.properties.segments) return allSteps;
  var segments = feature.properties.segments;
  for (var s = 0; s < segments.length; s++) {
    var seg = segments[s];
    if (seg.steps && seg.steps.length) {
      for (var st = 0; st < seg.steps.length; st++) allSteps.push(seg.steps[st]);
    }
  }
  return allSteps;
}

/**
 * Build numbered step markers on the route (shared by MapPanel + preview).
 * routeCoords: GeoJSON [lon, lat] coordinate pairs (step positions are
 *   taken from the midpoint of each step's way_points index range).
 * steps: flattened ORS steps (see flattenRouteSteps).
 * opts: { maxMarkers, color }
 * Returns an L.LayerGroup (NOT added) or null when nothing to draw.
 */
export function buildStepMarkers(routeCoords, steps, opts) {
  var L = window.L;
  if (!L || !routeCoords || !routeCoords.length) return null;
  var maxMarkers = Math.min((steps || []).length, (opts && opts.maxMarkers) || 8);
  if (maxMarkers <= 0) return null;
  var color = (opts && opts.color) || '#06b6d4';
  var STEP_NUMS = ['①','②','③','④','⑤','⑥','⑦','⑧'];
  var group = L.layerGroup();
  for (var m = 0; m < maxMarkers; m++) {
    var step = steps[m];
    var wp = step && step.way_points;
    if (!wp || wp.length < 2) continue;
    var midIdx = Math.floor((wp[0] + wp[1]) / 2);
    if (midIdx < 0 || midIdx >= routeCoords.length) continue;
    var mLon = routeCoords[midIdx][0];
    var mLat = routeCoords[midIdx][1];
    var mkr = L.circleMarker([mLat, mLon], {
      radius: 11, fillColor: color, fillOpacity: 0.85,
      color: 'rgba(0,0,0,0.25)', weight: 1, opacity: 1,
      className: 'mp-step-map-marker'
    });
    mkr.bindTooltip(STEP_NUMS[m] || String(m + 1), {
      permanent: true, direction: 'center',
      className: 'mp-step-map-label'
    });
    group.addLayer(mkr);
  }
  return group;
}

/* ── window.mapLeaflet surface (existing members, unchanged) ───────────── */
provide({
  routeCoordsToLatLngs: routeCoordsToLatLngs,
  createRoutePolyline: createRoutePolyline,
  ensureJoinPane: ensureJoinPane,
  flattenRouteSteps: flattenRouteSteps,
  buildStepMarkers: buildStepMarkers,
});
