/**
 * overlay-ownership.mjs — WHO may paint what on the SHARED singleton map.
 * =====================================================================
 *
 * The inline map (#map-view-modal ⇄ #map-inline-container) is ONE Leaflet
 * instance that the shell never rebuilds: every surface — the map editor, the
 * Saved Routes preview, the trip designer's viewer, the location/place
 * previews — mounts the same map. So a layer one surface leaves behind is
 * silently inherited by the next one. That produced two reported bugs: a route
 * still drawn in the My Location preview, and waypoint pins from a previous
 * route ("creating a new route showed the previously shown waypoints").
 *
 * THE RULE: a surface may only attach a layer through a member listed here,
 * and every entry declares the reset policy that removes it. The teardown
 * functions in `overlays.mjs` are built from this table (never from a second
 * hand-written list), and `scripts/audit-map-overlay-ownership.mjs` fails the
 * build when a new member appears without an entry.
 *
 * RESET POLICIES (when the layer goes away)
 *
 *   'route'      Route/preview content: a consumer's waypoints, route line,
 *                step + distance markers, draft or hover markers, route
 *                preview groups. Cleared by the clearRouteOverlays teardown
 *                on every map OPEN and again before a consumer redraws its own
 *                route, so the map never shows two routes at once.
 *
 *   'open'       Tool output of the surface that owns the opener: the distance
 *                measurement, the "locate me" marker + accuracy circle, the
 *                standalone waypoint-draft pins, and the module-owned GPS
 *                trail / sight-line groups. Cleared by the
 *                clearConsumerOverlays teardown on every map OPEN — a fresh
 *                surface must never show another
 *                surface's tool output, and a stale tool STATE (a still-armed
 *                measurement, a bound click handler) must not leak either.
 *                Note this is deliberately NOT cleared on redraw: a surface
 *                that redraws its own route keeps whatever its tools drew.
 *
 *   'preference' Deliberate inheritance — these are the USER'S global map
 *                preferences, not a surface's content: the basemap choice, the
 *                precipitation overlay and its intent flag, the RainViewer
 *                radar and its intent flag. They are expected to survive every
 *                open and re-mount; the teardown must never drop them.
 *
 *   'n/a'        Not a layer: a one-time wiring flag, an exposed action, or an
 *                owner-supplied reset hook. Kept in the table so the audit can
 *                tell "declared, no removal needed" from "forgotten".
 *
 * Entry fields:
 *   key       member name on the map instance (or the module-level holder name
 *             for the seam-owned groups).
 *   owner     the surface/module that may write it.
 *   kind      'layer' | 'handler' | 'hook' | 'flag' | 'api'.
 *   reset     'route' | 'open' | 'preference' | 'n/a'.
 *   event     for kind 'handler': the map event it is bound to.
 *   clearer   for a layer owned outside the seam: the seam function that
 *             removes it. The audit asserts the teardown actually calls it.
 */
export var SHARED_MAP_LAYER_OWNERSHIP = [
  // ── MapPanel — the route editing surface ─────────────────────────────
  { key: '_mpWpGroup', owner: 'MapPanel', kind: 'layer', reset: 'route' },
  { key: '_mpRoute', owner: 'MapPanel', kind: 'layer', reset: 'route' },
  { key: '_mpStepMarkers', owner: 'MapPanel', kind: 'layer', reset: 'route' },
  { key: '_mpDistMarkers', owner: 'MapPanel', kind: 'layer', reset: 'route' },
  { key: '_mpStepTooltip', owner: 'MapPanel', kind: 'layer', reset: 'route' },
  { key: '_mpRouteArrows', owner: 'MapPanel', kind: 'layer', reset: 'route' },
  { key: '_mpRouteUnpaved', owner: 'MapPanel', kind: 'layer', reset: 'route' },
  // Arrows are decoration held in map members, not layers: the geometry they
  // were last drawn for, and the one-time zoom listener flag.
  { key: '_mpRouteLatLngs', owner: 'MapPanel', kind: 'flag', reset: 'n/a' },
  { key: '_mpArrowZoomBound', owner: 'MapPanel', kind: 'flag', reset: 'n/a' },
  { key: '_mpPendingMarker', owner: 'MapPanel', kind: 'layer', reset: 'route' },
  { key: '_mpElevHoverMarker', owner: 'MapPanel', kind: 'layer', reset: 'route' },
  // The user's GLOBAL POI pins (src/services/PoiStore.mjs). Route-reset like the
  // waypoint group: the map opener clears this member on every open, and the map
  // panel repaints the library from the store right after (_renderPoiMarkers),
  // so the pins are refreshed rather than inherited. The reset is what keeps
  // them from outliving the panel that drew them — never a reason to drop them
  // when the route itself is discarded.
  { key: '_mpPoiGroup', owner: 'MapPanel', kind: 'layer', reset: 'route' },
  // The home base pin. Route content, not a preference: it belongs to the panel
  // that drew it, so the open/redraw teardown drops it and it can never be
  // inherited by another surface. The reader's saved location is what it marks;
  // it is NOT the user's "locate me" dot and not a route waypoint.
  { key: '_mpHomeMarker', owner: 'MapPanel', kind: 'layer', reset: 'route' },
  // One-time "dismiss wiring already bound" flags — must PERSIST, or every
  // refresh stacks another document listener.
  { key: '_mpStepTipDismissWired', owner: 'MapPanel', kind: 'flag', reset: 'n/a' },
  { key: '_mpWpCardDismissWired', owner: 'MapPanel', kind: 'flag', reset: 'n/a' },
  { key: '_mpPoiCardDismissWired', owner: 'MapPanel', kind: 'flag', reset: 'n/a' },

  // ── SavedRoutesPanel — route preview + draw mode ─────────────────────
  { key: '_srPreviewGroup', owner: 'SavedRoutesPanel', kind: 'layer', reset: 'route' },
  // The saved POIs ride the same preview but their OWN group: a saved place far
  // from the route must never stretch the preview's fit bounds, so they are not
  // a child of _srPreviewGroup — and being registered here is what lets every
  // clear/open drop them with the rest of the route content.
  { key: '_srPreviewPoiGroup', owner: 'SavedRoutesPanel', kind: 'layer', reset: 'route' },
  { key: '_srDrawGroup', owner: 'SavedRoutesPanel', kind: 'layer', reset: 'route' },
  // Draw mode's click handler: the group's removal alone does not unbind it,
  // so a click in the NEXT surface's map would keep dropping draw pins.
  { key: '_srDrawHandler', owner: 'SavedRoutesPanel', kind: 'handler', reset: 'route', event: 'click' },

  // ── MapView — the opener's own tool output ───────────────────────────
  { key: '_mvMeasureGroup', owner: 'MapView', kind: 'layer', reset: 'open' },
  { key: '_mvLocateGroup', owner: 'MapView', kind: 'layer', reset: 'open' },
  { key: '_mvDraftGroup', owner: 'MapView', kind: 'layer', reset: 'open' },
  // The line joining the standalone waypoint drafts (drawn from local path
  // data only). Tool output of this opener, cleared with the drafts.
  { key: '_mvWpJoin', owner: 'MapView', kind: 'layer', reset: 'open' },
  // The opener's own reset hook: the open-time reset invokes it so the
  // tool layers kept in MapView closures (measurement, locate, drafts) go away
  // without the seam having to know anything about them.
  { key: '_tdResetOwnLayers', owner: 'MapView', kind: 'hook', reset: 'open' },

  // ── MapView — global basemap preference + exposed action ─────────────
  { key: '_baseLayer', owner: 'MapView', kind: 'layer', reset: 'preference' },
  { key: '_fitAllWaypoints', owner: 'MapView', kind: 'api', reset: 'n/a' },

  // ── overlays seam — groups the module owns on the same instance ──────
  { key: '_trailGroup', owner: 'overlays', kind: 'layer', reset: 'open', clearer: 'clearGpsTrail' },
  { key: '_sightGroup', owner: 'overlays', kind: 'layer', reset: 'open', clearer: 'clearSightLines' },
  { key: '_omLayer', owner: 'overlays', kind: 'layer', reset: 'preference' },
  { key: '_rvLayer', owner: 'overlays', kind: 'layer', reset: 'preference' },
  // The user's own layer choices (trails, labels, roads, local OSM paths).
  // Deliberate inheritance like the basemap: they survive every open.
  { key: '_hikingTrailsLayer', owner: 'overlays', kind: 'layer', reset: 'preference' },
  { key: '_placeLabelsLayer', owner: 'overlays', kind: 'layer', reset: 'preference' },
  { key: '_cyclingTrailsLayer', owner: 'overlays', kind: 'layer', reset: 'preference' },
  { key: '_roadsLayer', owner: 'overlays', kind: 'layer', reset: 'preference' },
  { key: '_mtbTrailsLayer', owner: 'overlays', kind: 'layer', reset: 'preference' },
  { key: '_localPathsLayer', owner: 'overlays', kind: 'layer', reset: 'preference' },
];

/** Every registered key (any kind). */
export function ownedKeys() {
  return SHARED_MAP_LAYER_OWNERSHIP.map(function (e) { return e.key; });
}

/**
 * Keys whose reset policy is `policy`. The teardowns iterate the result —
 * `overlays.mjs` never keeps a second, hand-written copy of these lists.
 */
export function keysForReset(policy, kind) {
  return SHARED_MAP_LAYER_OWNERSHIP
    .filter(function (e) { return e.reset === policy && (!kind || e.kind === kind); })
    .map(function (e) { return e.key; });
}

/** The layer members the route teardown removes (reset 'route'). */
export function layerKeysFor(policy) {
  return SHARED_MAP_LAYER_OWNERSHIP
    .filter(function (e) { return e.reset === policy && e.kind === 'layer' && !e.clearer; })
    .map(function (e) { return e.key; });
}

/** Entries carrying an external clearer (a seam function) for a policy. */
export function clearersForReset(policy) {
  return SHARED_MAP_LAYER_OWNERSHIP
    .filter(function (e) { return e.reset === policy && e.clearer; })
    .map(function (e) { return { key: e.key, clearer: e.clearer }; });
}

/** Registered map-event handlers for a policy: [{ key, event }]. */
export function handlersForReset(policy) {
  return SHARED_MAP_LAYER_OWNERSHIP
    .filter(function (e) { return e.reset === policy && e.kind === 'handler'; })
    .map(function (e) { return { key: e.key, event: e.event || 'click' }; });
}
