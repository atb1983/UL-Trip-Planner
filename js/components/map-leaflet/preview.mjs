/**
 * preview.mjs — mapLeaflet.js:2055-2375
 * ========================================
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
import { activeTileId } from './tile-cache.mjs';
/* The route polyline is built by the routes seam. This import is load-bearing:
   the seam stack is bundled by scope-flattening for the test suites, so a bare
   cross-seam call still resolves there while a real browser ESM module throws
   `createRoutePolyline is not defined` — which renderMiniRouteMap's catch
   swallows, yielding a silently blank preview (panes, no tiles, no markers).
   js/components/map-leaflet/index.tests.js now pins every cross-seam call. */
import { createRoutePolyline } from './routes.mjs';

/* The classic host owns the surface object; this module only extends it
   (see surface.mjs for the missing-surface + non-clobber rules). */
const surface = mapSurface();

/**
 * PR-A11: Leaflet tooltips/popups render string content as HTML, so external
 * data and user-supplied names must be escaped before bindTooltip/bindPopup
 * (AGENTS.md §3.6). The preview host markup interpolates ids, labels and
 * styles, so it escapes through the shared `RouteUiHelpers.esc` when that
 * bridge is loaded and falls back to the same five-character escaper the map
 * core used — the bridge-first pattern `waypointTooltipHtml` already follows.
 *
 * Deliberately NOT `import { esc } from '../../route-ui-helpers.mjs'`: that
 * would make this stack load RouteUiHelpers as a module side effect and break
 * sandboxes that isolate the bridge. Resolve it at call time instead.
 */
function escHtml(value) {
  var UH = (typeof window !== 'undefined' && window.RouteUiHelpers) || null;
  if (UH && typeof UH.esc === 'function') return UH.esc(value);
  return String(value == null ? '' : value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/* ═══════════════════════════════════════════════════════════════════
   CANONICAL MAP PREVIEW
   ═══════════════════════════════════════════════════════════════════
   ONE markup + ONE boot + ONE expand for every compact map preview.

   The host id and marker classes ARE the styling contract: MapView.html
   and MapPanel.css key every inline-chrome rule on
   `#map-inline-container` plus `.mp-cond-map` / `.map-readonly` (they
   hide the fullscreen title bar, ✕ and the editing kit inside a
   preview). A bespoke host id or class matches none of them, and the
   preview renders the WHOLE fullscreen modal inside a compact box —
   the failure `#pd-map` and the picker's old `sl-map-leaflet` host
   each shipped. So no surface hand-writes the div: every preview calls
   mapPreviewHtml() and mounts through bootMapPreview().

   Surfaces on this contract: MapPanel (condensed), SavedRoutesPanel
   (route preview), SetLocationPicker (location preview + expand) and
   SetLocationPanel (place-details read-only thumbnail). A surface that
   must keep its OWN Leaflet instance (it can be on screen next to the
   inspector Map panel, and the shared #map-view-modal singleton can
   only live in one container at a time) uses renderMiniRouteMap()
   instead — same markup, private map. */
export var MAP_PREVIEW_HOST_ID = 'map-inline-container';
export var MAP_PREVIEW_HOST_CLASS = 'mp-cond-map map-readonly';
var MAP_PREVIEW_CLASS_EXPANDED = 'map-preview-expanded';

/**
 * Canonical preview host markup.
 *
 * opts: {
 *   ariaLabel?: string   — accessible name (callers pass i18n'd copy)
 *   id?: string|null     — default MAP_PREVIEW_HOST_ID. Pass null for a
 *                          PRIVATE preview map so the page never grows a
 *                          second #map-inline-container for the shared
 *                          singleton modal to mount into.
 *   extraClass?: string  — caller-owned layout hooks
 *   variant?: 'compact' | 'readonly'
 *                        compact (default) = mp-cond-map map-readonly, the
 *                        180px pointer-events:none thumbnail;
 *                        readonly = map-readonly only, the full-size
 *                        view-only preview that keeps its navigation kit
 *                        (Saved Routes preview + draw mode)
 *   style?: string
 *   hidden?: boolean
 * }
 */
export function mapPreviewHtml(opts) {
  opts = opts || {};
  var cls = (opts.variant === 'readonly' ? 'map-readonly' : MAP_PREVIEW_HOST_CLASS)
    + (opts.extraClass ? ' ' + opts.extraClass : '');
  var hostId = (opts.id === null || opts.id === '') ? '' : (opts.id || MAP_PREVIEW_HOST_ID);
  return '<div class="' + cls + '"'
    + (hostId ? ' id="' + escHtml(hostId) + '"' : '')
    + ' aria-label="' + escHtml(opts.ariaLabel || 'Read-only map preview') + '"'
    + (opts.style ? ' style="' + escHtml(opts.style) + '"' : '')
    + (opts.hidden ? ' hidden' : '')
    + '></div>';
}

// One in-flight boot per host. Re-rendering a panel calls bootMapPreview
// again on every pass; without this the same preview would queue several
// boots for one container. Cleared on ready/error, so a genuine failure
// still retries on the next render.
function _previewBootClear(container) {
  if (container) container._mapPreviewPending = false;
}

/**
 * Boot the shared inline map into a canonical preview host.
 *
 * Resolves the host (explicit container → root.querySelector → document
 * by id) and defers one tick so the caller's slot has attached, then
 * boots through bootInlineMap, which owns the Leaflet load, the
 * cold-start fragment retry and the stale-size invalidate.
 *
 * A caller-provided container is AUTHORITATIVE: the page legitimately
 * holds several #map-inline-container hosts, and silently falling back
 * to another same-id host would strand the singleton modal in a hidden
 * sibling. When no host resolves, only the id is forwarded so
 * bootInlineMap's own retry chain can still find it later.
 *
 * opts: {
 *   root?: Element, container?: Element, containerId?: string,
 *   home? | lat?/lon?/name?,
 *   skipSingleMarker?: boolean (caller draws its own overlays in onReady)
 *   cancelCheck?: function, onReady?: function, onState?: function,
 *   delay?: number (default 50)
 * }
 * Returns true when the boot was scheduled. onReady (not the return
 * value) is the success signal — callers latch there, or rely on the
 * one-boot-per-host guard instead of latching at all.
 */
export function bootMapPreview(opts) {
  opts = opts || {};
  if (typeof window === 'undefined' || typeof document === 'undefined') return false;
  var hostId = opts.containerId || MAP_PREVIEW_HOST_ID;
  var container = opts.container || null;
  if (!container && opts.root && typeof opts.root.querySelector === 'function') {
    container = opts.root.querySelector('#' + hostId);
  }
  if (!container) container = document.getElementById(hostId);
  if (container && container._mapPreviewPending) return false;
  if (container) container._mapPreviewPending = true;
  var delay = (typeof opts.delay === 'number') ? opts.delay : 50;
  setTimeout(function () {
    if (typeof opts.cancelCheck === 'function' && opts.cancelCheck()) {
      _previewBootClear(container);
      return;
    }
    var bootOpts = {
      home: opts.home || surface.readHomeLocation(opts),
      skipSingleMarker: !!opts.skipSingleMarker
    };
    if (container) bootOpts.container = container;
    else bootOpts.containerId = hostId;
    if (typeof opts.cancelCheck === 'function') bootOpts.cancelCheck = opts.cancelCheck;
    bootOpts.onState = function (state) {
      if (state === 'ready' || state === 'error') _previewBootClear(container);
      if (typeof opts.onState === 'function') { try { opts.onState(state); } catch (_) {} }
    };
    bootOpts.onReady = function () {
      _previewBootClear(container);
      if (typeof opts.onReady === 'function') { try { opts.onReady(); } catch (_) {} }
    };
    var booted = surface.bootInlineMap(bootOpts);
    if (!booted) _previewBootClear(container);
  }, delay);
  return true;
}

// ─── Canonical LOCATION pin (one place, no route) ──────────────────
//
// The map draws several very different markers, and a location preview must
// not read as a route view (user request). What is already spoken for:
//   • route waypoints  → numbered / point-type emoji CHIPS (mp-wp-map-marker)
//   • route destination→ an 18px ORANGE dot (mapview-dest-marker)
//   • route start      → a numbered route chip (tr-marker --start; it was the
//     📍 emoji until the marker unification of 2026-11-27)
//   • a pending pick   → a cyan dot
// So the location pin is none of those: a teardrop silhouette (CSS only, no
// glyph and NO text, so nothing inside it can read as a waypoint number) with
// a soft halo. The classes below are the styling contract (the rules live in
// MapPanel.css, next to the waypoint chip it must stay distinct from).
//
// Every single-location open uses this — the Set Location picker preview, the
// place-details preview, the Set Location panel and the standalone
// saved-location view — through MapView's renderSingleMarker.
export var LOCATION_PIN_CLASS = 'mapview-loc-pin';

/**
 * The location pin's divIcon.
 * opts: {
 *   pulse?: boolean (default true for the home look)
 *   variant?: 'selected' — the point a preview/search CHOSE, as opposed to the
 *     reader's saved HOME BASE. Same teardrop (both are places, not route
 *     markers), different hue and a still ring: the cyan pulsing pin is the
 *     home base's signature, and reusing it for a selected point made the two
 *     indistinguishable (user request 2026-11-26: "we are showing a selected
 *     point but reusing the user's home base icon — make it distinct and a
 *     different colour").
 * }
 */
export function locationPinIcon(L, opts) {
  opts = opts || {};
  if (!L || typeof L.divIcon !== 'function') return null;
  var selected = opts.variant === 'selected';
  // The selected pin never pulses: the halo pulse says "this is where you
  // live", which is precisely the statement a selected point must not make.
  var pulse = opts.pulse !== false && !selected;
  var homeBody = '<span class="mapview-loc-pin-body mapview-loc-pin-body--home" aria-hidden="true">'
    + '<svg class="mapview-loc-pin-home" viewBox="0 0 24 24" width="10" height="10" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" focusable="false" aria-hidden="true">'
    + '<path d="M3 10.5 12 3l9 7.5"></path><path d="M5.5 9.8V21h13V9.8"></path><path d="M10 21v-5h4v5"></path>'
    + '</svg></span>';
  return L.divIcon({
    className: LOCATION_PIN_CLASS + (selected ? ' mapview-loc-pin--selected' : '') + (pulse ? ' mapview-loc-pin--pulse' : ''),
    html: (selected ? '<span class="mapview-loc-pin-body" aria-hidden="true"></span>' : homeBody)
      + '<span class="mapview-loc-pin-halo" aria-hidden="true"></span>',
    iconSize: [22, 27],
    // Anchor the TIP of the tail on the coordinate, like a real map pin.
    iconAnchor: [11, 26]
  });
}

/**
 * Build (not add) the canonical location marker.
 *
 * opts: {
 *   variant?: 'selected' — see `locationPinIcon` (the default is the home look)
 *   label?: string      accessible name + hover tooltip ("Your location",
 *                       or the place name when the caller knows one)
 *   permanent?: boolean keep the label always visible (default false — the
 *                       host cards already print the name under the map, so
 *                       a permanent on-map label would duplicate it)
 *   tooltip?: boolean   false to skip the tooltip entirely
 *   interactive?: boolean (default true — hover shows the label)
 *   pulse?: boolean
 * }
 * Returns the marker, or null without Leaflet. `label` is applied as
 * role=img + aria-label on the icon element once it is in the DOM: the pin
 * carries no text, so without this a screen reader gets a nameless glyph.
 */
export function makeLocationMarker(L, lat, lon, opts) {
  opts = opts || {};
  if (!L || typeof L.marker !== 'function') return null;
  var icon = locationPinIcon(L, opts);
  if (!icon) return null;
  var label = opts.label ? String(opts.label) : '';
  var marker = L.marker([lat, lon], {
    icon: icon,
    interactive: opts.interactive !== false
  });
  if (label) {
    marker.on('add', function () {
      try {
        var el = marker.getElement && marker.getElement();
        if (!el || typeof el.setAttribute !== 'function') return;
        el.setAttribute('role', 'img');
        el.setAttribute('aria-label', label);
        el.setAttribute('title', label);
      } catch (_) { /* the label is best-effort — the pin still renders */ }
    });
    if (opts.tooltip !== false) {
      // The tooltip content is HTML (Leaflet renders it as such), the element
      // attributes are plain text — escape only the former, so a place name
      // with an ampersand is not announced as "&amp;".
      marker.bindTooltip(escHtml(label), {
        permanent: opts.permanent === true,
        direction: 'top',
        offset: [0, -22],
        className: 'mapview-loc-tip'
      });
    }
  }
  return marker;
}

// ── Expand / collapse (preview ⇄ fullscreen) ────────────────────────
// The preview IS the shared #map-view-modal singleton mounted inline.
// Expanding moves that SAME modal to <body> and restores its base
// fullscreen CSS; collapsing hands it back to the preview host. One map,
// two containers — no second Leaflet boot, and identical behaviour on
// every preview surface.
var _previewExpanded = false;
var _previewExpandState = null;
var _previewExpandKeydown = null;
var _previewExpandClick = null;

function _previewInvalidateLater() {
  setTimeout(function () {
    var mi = window.mapLeaflet && window.mapLeaflet.mapInstance;
    if (mi && typeof mi.invalidateSize === 'function') { try { mi.invalidateSize(); } catch (_) {} }
  }, 60);
}

/**
 * Expand the shared inline preview to the fullscreen modal.
 * opts: {
 *   modal?: Element,      — default #map-view-modal
 *   home?: Element,       — preview host to return to (defaults to the
 *                           modal's current parent when it is a preview
 *                           host)
 *   onCollapse?: function,— caller cleanup (e.g. restoring its own guard)
 *   focusEl?: Element     — focus target after collapse
 * }
 * Returns true when the modal flipped to fullscreen.
 */
export function expandMapPreview(opts) {
  opts = opts || {};
  if (typeof document === 'undefined') return false;
  var modal = opts.modal || document.getElementById('map-view-modal');
  if (!modal) return false;
  var home = opts.home || null;
  if (!home) {
    var prev = modal.parentNode;
    if (prev && prev.id === MAP_PREVIEW_HOST_ID) home = prev;
  }
  document.body.appendChild(modal);
  surface.resetModalToFullscreen(modal);
  // Same-container contract as MapView's own close path, so a close that
  // routes through MapView still returns the modal to this preview.
  modal._tdInlineHome = home || null;
  modal.classList.remove('hidden');
  modal.classList.add(MAP_PREVIEW_CLASS_EXPANDED);
  _previewExpanded = true;
  _previewExpandState = { modal: modal, home: home, onCollapse: opts.onCollapse, focusEl: opts.focusEl || null };
  if (!_previewExpandKeydown) {
    // Capture-phase so this runs BEFORE MapView's own document keydown
    // handler; without it both paths would race to hide/re-parent the
    // modal and the preview would come back empty.
    _previewExpandKeydown = function (e) {
      if (_previewExpanded && e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        collapseMapPreview();
      }
    };
    _previewExpandClick = function (e) {
      if (!_previewExpanded) return;
      var btn = document.getElementById('map-view-close');
      if (!btn) return;
      if (e.target === btn || (btn.contains && btn.contains(e.target))) {
        e.preventDefault();
        e.stopPropagation();
        collapseMapPreview();
      }
    };
    document.addEventListener('keydown', _previewExpandKeydown, true);
    document.addEventListener('click', _previewExpandClick, true);
  }
  var closeBtn = document.getElementById('map-view-close');
  if (closeBtn && typeof closeBtn.focus === 'function') { try { closeBtn.focus(); } catch (_) {} }
  _previewInvalidateLater();
  return true;
}

/**
 * Collapse an expanded preview back into its host. No-op when nothing is
 * expanded, so a caller may call it defensively on unmount.
 */
export function collapseMapPreview() {
  if (!_previewExpanded || typeof document === 'undefined') return false;
  _previewExpanded = false;
  if (_previewExpandKeydown) { document.removeEventListener('keydown', _previewExpandKeydown, true); _previewExpandKeydown = null; }
  if (_previewExpandClick) { document.removeEventListener('click', _previewExpandClick, true); _previewExpandClick = null; }
  var st = _previewExpandState || {};
  _previewExpandState = null;
  var modal = st.modal || document.getElementById('map-view-modal');
  if (modal) {
    modal.classList.remove(MAP_PREVIEW_CLASS_EXPANDED);
    modal._tdInlineHome = null;
    var home = st.home;
    if (home && home.isConnected && home.id === MAP_PREVIEW_HOST_ID) {
      surface.inlineMapModal(modal, home);
    } else {
      modal.classList.add('hidden');
    }
  }
  if (typeof st.onCollapse === 'function') { try { st.onCollapse(); } catch (_) {} }
  var focusTarget = st.focusEl || st.home || null;
  if (focusTarget && typeof focusTarget.focus === 'function') { try { focusTarget.focus(); } catch (_) {} }
  _previewInvalidateLater();
  return true;
}

// ── Private preview map (own Leaflet instance) ──────────────────────
/**
 * Tear down a renderMiniRouteMap instance and hide its host.
 */
export function destroyMiniRouteMap(host) {
  if (!host) return;
  if (host._tdLeafletMap) { try { host._tdLeafletMap.remove(); } catch (_) {} }
  host._tdLeafletMap = null;
  host._tdLeafletPolyline = null;
  host._tdLeafletPolyCovered = null;
  host._tdLeafletPolyRemaining = null;
  host._tdLeafletSplitIndex = -1;
  host._tdLeafletPosMarker = null;
  host._tdLeafletMarkers = null;
  host._tdLeafletStopLayer = null;
  host._tdLeafletStopLayerMap = null;
  host.hidden = true;
}

/**
 * Repaint the stop pins of a private preview.
 *
 * The route's two ends already wear their 📍 / 🏁 glyphs, so the pins are the
 * INTERMEDIATE stops: one ordinal chip per stop, sitting on the geometry
 * vertex the route actually passes through. Where that vertex is comes from
 * `RouteUiHelpers.routeStopPositions` and is resolved by the CALLER — this
 * seam draws, it does not decide where a stop belongs (that rule has one owner,
 * so the Trip Route panel, the designer card and the Map panel mark the same
 * point for the same stop).
 *
 * Pins live in their own layer group, rebuilt from scratch on every call: a
 * stop added, removed or reordered between renders must not leave a stale chip
 * behind. Returns the number of pins drawn (0 for a two-stop route).
 */

/**
 * Enrich a stops array with dayIndex + arrivalTime so the mini map pins can
 * state when each stop is reached. Day index comes from the trip's distance
 * fraction (the SAME rule the Conditions envelope uses); arrival time is a
 * linear interpolation from the trip's start + base pace. Callers that already
 * have richer data (real check-in pace, per-day departure plan) can pre-fill
 * these fields and this function is a no-op for them.
 */
export function enrichStopsWithDayAndTime(stops, opts) {
  if (!Array.isArray(stops) || !stops.length) return stops;
  opts = opts || {};
  var state = opts.state;
  var totalKm = (typeof opts.totalKm === 'number' && opts.totalKm > 0) ? opts.totalKm : 0;
  var totalSec = (typeof opts.totalSec === 'number' && opts.totalSec > 0) ? opts.totalSec : 0;
  var basePace = 4.5; // km/h default walking pace
  if (totalKm > 0 && totalSec > 0) basePace = (totalKm / totalSec) * 3600;
  var startDate = null;
  if (state && state.startDate) {
    try { startDate = new Date(state.startDate); } catch (_) {}
  }
  var days = (state && typeof state.durationDays === 'number' && state.durationDays > 0)
    ? Math.ceil(state.durationDays) : 1;
  // Cumulative distance from routeStopPositions: each stop carries an `alongKm`
  // if the caller computed it, else estimate from its position in the array.
  var result = [];
  for (var i = 0; i < stops.length; i++) {
    var s = Object.assign({}, stops[i]);
    // Day index: fraction of total distance → day number.
    if (totalKm > 0 && days > 1 && typeof s.lat === 'number') {
      var distFrac = 0;
      if (typeof s.alongKm === 'number' && s.alongKm >= 0) {
        distFrac = Math.min(1, s.alongKm / totalKm);
      } else {
        // Rough estimate: position in the stops array.
        distFrac = stops.length > 2 ? (i / (stops.length - 1)) : 0;
      }
      s.dayIndex = Math.min(days - 1, Math.round(distFrac * (days - 1)));
    }
    // Arrival time: start + distance / pace.
    if (startDate && totalKm > 0 && typeof s.alongKm === 'number' && s.alongKm >= 0) {
      var elapsedSec = (s.alongKm / basePace) * 3600;
      var arrivalMs = startDate.getTime() + elapsedSec * 1000;
      var d = new Date(arrivalMs);
      var h = d.getHours();
      var m = d.getMinutes();
      s.arrivalTime = (h < 10 ? '0' : '') + h + ':' + (m < 10 ? '0' : '') + m;
    }
    result.push(s);
  }
  return result;
}

function syncMiniRouteStops(host, stops) {
  if (!host || !host._tdLeafletMap) return 0;
  var list = Array.isArray(stops) ? stops.filter(function (s) {
    return s && typeof s.lat === 'number' && typeof s.lon === 'number'
      && isFinite(s.lat) && isFinite(s.lon);
  }) : [];
  // The group must belong to the CURRENT instance: a host whose map was torn
  // down and rebuilt elsewhere (a route applied after a teardown nulls
  // `_tdLeafletMap` but cannot know about a layer group) would otherwise keep
  // painting into a detached one — pins that simply never appear again.
  if (!host._tdLeafletStopLayer || host._tdLeafletStopLayerMap !== host._tdLeafletMap) {
    // The LINE is this preview's contract; the pins are annotation on it. A
    // Leaflet build (or a host that stubbed one) without a layer group must
    // therefore cost the pins and NOT the map — a preview that silently
    // disappears is far worse than one missing its numbers.
    try {
      host._tdLeafletStopLayer = window.L.layerGroup();
      host._tdLeafletStopLayer.addTo(host._tdLeafletMap);
      host._tdLeafletStopLayerMap = host._tdLeafletMap;
    } catch (_) {
      host._tdLeafletStopLayer = null;
      host._tdLeafletStopLayerMap = null;
      globalThis._Logger?.warn('[mapLeaflet] stop pins unavailable — this Leaflet has no layer group');
      return 0;
    }
  }
  try { host._tdLeafletStopLayer.clearLayers(); } catch (_) {}
  // The ends are marked already (📍 / 🏁), so only what sits between them is a pin.
  if (list.length < 3) return 0;
  var drawn = 0;
  for (var i = 1; i < list.length - 1; i++) {
    var stop = list[i];
    // The ordinal is the stop's position in the WHOLE chain (1-based), matching
    // the row numbers the panels list — a pin reading "3" must be the third
    // stop, so `index` (the position the caller gave it) wins over this loop's
    // own position, which shifts when an unlocatable stop is dropped.
    var ordinal = (typeof stop.ordinal === 'number') ? stop.ordinal
      : ((typeof stop.index === 'number') ? stop.index + 1 : (i + 1));
    var label = (stop.name && String(stop.name).trim()) ? String(stop.name).trim() : '';
    var marker;
    try {
      marker = window.L.marker([stop.lat, stop.lon], {
        icon: window.L.divIcon({
          className: 'td-leaflet-stop-icon',
          html: '<span>' + ordinal + '</span>',
          // Centred on the vertex: these sit ON the line, they do not point at it.
          iconSize: [20, 20],
          iconAnchor: [10, 10]
        })
      });
    } catch (_) { continue; }
    if (!marker) continue;
    // A numbered chip carries no text a screen reader can name, so the stop's
    // own name lives on the element (same contract as the location pin).
    var title = label ? (ordinal + ' \u00b7 ' + label) : pinFallbackLabel() + ' ' + ordinal;
    // Enrich with day and arrival time when the caller provides them.
    if (typeof stop.dayIndex === 'number') {
      title += ' (Day ' + (stop.dayIndex + 1) + ')';
    }
    if (typeof stop.arrivalTime === 'string' && stop.arrivalTime) {
      title += ' • ' + stop.arrivalTime;
    }
    labelPinElement(marker, title);
    if (typeof marker.bindTooltip === 'function') {
      try { marker.bindTooltip(escHtml(title), { direction: 'top' }); } catch (_) { /* best-effort */ }
    }
    announceStopPress(host, marker, {
      ordinal: ordinal,
      index: (typeof stop.index === 'number') ? stop.index : (i - 1),
      name: label
    });
    try { host._tdLeafletStopLayer.addLayer(marker); } catch (_) { continue; }
    drawn++;
  }
  return drawn;
}

/** Put the pin's accessible name + hover title on its element once it exists. */
function labelPinElement(marker, title) {
  try {
    marker.on('add', function () {
      try {
        var el = marker.getElement && marker.getElement();
        if (!el || typeof el.setAttribute !== 'function') return;
        el.setAttribute('role', 'img');
        el.setAttribute('aria-label', title);
        el.setAttribute('title', title);
        // It answers a press, so it must LOOK like it does. This rides the
        // same `add` as the name: a second `marker.on('add', ...)` registration
        // used to carry the cursor, and on the pin stubs that replace rather
        // than append handler lists it silently ate the accessible name.
        if (el.style) el.style.cursor = 'pointer';
      } catch (_) { /* the name is best-effort — the pin still renders */ }
    });
  } catch (_) { /* no event API (mock Leaflet) — the pin still renders */ }
}

/**
 * Make a stop chip ANNOUNCE its stop when it is pressed.
 *
 * This is the seam's whole half of stop-pin navigation: ONE bubbled
 * `td-stop-pin-click` on the host, carrying the chip's own ORDINAL (the number
 * it paints, its position in the whole chain) plus the chain index and name.
 * What a press means is decided in one listener elsewhere — the seam never
 * learns about panels, so a pin on ANY private preview reaches the same
 * destination, and a new preview surface gets the behaviour for free.
 *
 * Each chip gets its OWN closure — this is a function, not an inline loop
 * body, on purpose: a `var` in the caller's loop is shared by every chip, so
 * the LAST stop would answer for all of them.
 */
function announceStopPress(host, marker, stop) {
  var detail = {
    ordinal: stop && stop.ordinal,
    index: stop && stop.index,
    name: (stop && stop.name) || ''
  };
  try {
    marker.on('click', function (ev) {
      // The chip sits INSIDE a host that is often one big tap target (the trip
      // designer's preview card opens the Map panel from a press anywhere on
      // it). A pin press means "this stop", so the host's own tap must not
      // also fire — one press would otherwise open two different panels.
      try {
        var orig = ev && ev.originalEvent;
        if (orig && typeof orig.stopPropagation === 'function') orig.stopPropagation();
      } catch (_) { /* no DOM event behind this click — nothing to stop */ }
      try {
        host.dispatchEvent(new CustomEvent('td-stop-pin-click', { detail: detail, bubbles: true }));
      } catch (_) { /* no dispatchEvent on a mock host — the pin still draws */ }
    });
  } catch (_) { /* no event API (mock Leaflet) — the pin still draws */ }
}

/** The unnamed-stop fallback ("Waypoint 3"), resolved without hard-wiring the
 *  dictionary: the ordinal alone still reads as a stop when none is loaded. */
function pinFallbackLabel() {
  var key = 'panel.map.waypointLabel';
  var UH = (typeof window !== 'undefined' && window.RouteUiHelpers) || null;
  if (UH && typeof UH.t === 'function') {
    try { return UH.t(key, 'Waypoint') || 'Waypoint'; } catch (_) { /* fall through */ }
  }
  if (typeof window !== 'undefined' && typeof window.globalT === 'function') {
    try { return window.globalT(key) || 'Waypoint'; } catch (_) { /* fall through */ }
  }
  return 'Waypoint';
}

/**
 * Canonical PRIVATE preview map: a compact, non-interactive Leaflet
 * instance drawn on the caller's own host. Used by surfaces that must
 * show a preview while the shared #map-view-modal singleton is held by
 * another panel (the Trip Designer canvas renders next to the inspector
 * Map panel). Same base layer, route colour and start/end glyphs as the
 * shared map, so one route renders one shape everywhere.
 *
 * Creates, updates or tears the instance down in place; the host's
 * `_tdLeafletMap` / `_tdLeafletPolyline` / `_tdLeafletMarkers` /
 * `_tdLeafletStopLayer` slots are the canonical handles for caller-side
 * teardown.
 *
 * opts: {
 *   host: Element,
 *   points: [{lat,lon}],
 *   stops?: [{lat,lon,name?,ordinal?}]  intermediate stops to pin ON the line
 *                                       (positions from routeStopPositions),
 *   fitPadding?: [n,n], weight?: number
 * }
 * Returns true when a live map is showing.
 */
// ── The ONE covered/remaining route track ────────────────────────────────
//
// A live trip draws its line as TWO polylines: a solid GREEN track behind the
// user (the ground the check-ins already cover) and a lighter dashed slate line
// ahead. The rule for WHERE the split is lives
// in RouteUiHelpers.routeCoveredEndIndex (the check-ins decide it); this seam
// owns HOW it is drawn, so the inspector's Trip Route panel and the Active Trip
// Trip Route card cannot paint the same trip two ways — the card used to draw
// one solid line, because it built its own polylines instead of asking here.
//
// The remaining colour is deliberately the same slate every other
// "ahead of you" affordance uses, and the position dot marks the split vertex:
// the last stop the user checked in, which is the only place a check-in can
// honestly put them.
var ROUTE_TRACK_COVERED_COLOR = '#10b981';
var ROUTE_TRACK_REMAINING_COLOR = '#94a3b8';
var ROUTE_TRACK_REMAINING_DASH = '8 6';
var ROUTE_TRACK_POS_CLASS = 'td-leaflet-pos-icon';
var ROUTE_TRACK_POS_HTML = '<span style="display:inline-block;width:12px;height:12px;'
  + 'border-radius:50%;background:#06b6d4;border:2px solid #fff;'
  + 'box-shadow:0 0 6px rgba(6,182,212,0.6);"></span>';

/**
 * Is this a usable split for a line of `pointCount` vertices? A split at the
 * first or last vertex is not a split at all (one of the two segments would be
 * empty), so those read as "no split" and the caller draws the plain line.
 */
export function normalizeRouteSplitIndex(coveredEndIndex, pointCount) {
  var i = (typeof coveredEndIndex === 'number') ? coveredEndIndex : -1;
  if (!(i > 0)) return -1;
  if (typeof pointCount === 'number' && i >= pointCount - 1) return -1;
  return i;
}

/**
 * How far the WALKED track goes, in vertices — the split normalizer above
 * answers "is there a mid-line split for two halves?", which is a different
 * question: a chain whose last stop is the route's last vertex has no mid-line
 * split, yet every metre of it is walked. That case drew the plain BLUE line,
 * so a finished trip looked untouched (user report 2026-11-21: "currently we
 * paint in blue the whole route"). This returns the last vertex for it.
 */
function walkedEndIndex(coveredEndIndex, pointCount) {
  var i = (typeof coveredEndIndex === 'number' && isFinite(coveredEndIndex))
    ? Math.floor(coveredEndIndex) : -1;
  if (!(i > 0) || !(pointCount >= 2)) return -1;
  return (i >= pointCount - 1) ? pointCount - 1 : i;
}

/**
 * Build (but do not add) the route's track layers for a map instance:
 * `{ line, covered, remaining, position, splitIndex }`.
 *
 * With a split, `line` is null and `covered`/`remaining` carry the two halves;
 * without one, `line` carries the whole route and the others are null. A caller
 * only ever needs `line || covered` as "the route line" — which is what
 * `renderMiniRouteMap` stores as the host's polyline.
 */
export function buildRouteTrackLayers(L, latlngs, opts) {
  opts = opts || {};
  var weight = (typeof opts.weight === 'number') ? opts.weight : 3;
  // The walked end includes a COMPLETE chain (last vertex): the whole track is
  // covered then, and the remaining half simply does not exist.
  var splitIndex = walkedEndIndex(opts.coveredEndIndex, latlngs.length);
  var complete = splitIndex > 0 && splitIndex >= latlngs.length - 1;
  var line = null, covered = null, remaining = null, position = null;
  if (splitIndex > 0) {
    var walked = complete ? latlngs : latlngs.slice(0, splitIndex + 1);
    covered = createRoutePolyline(walked, { weight: weight });
    if (!covered) covered = L.polyline(walked, { color: ROUTE_TRACK_COVERED_COLOR, weight: weight, opacity: 0.9 });
    // The WALKED track changes colour on the first check-in (user request
    // 2026-11-21: "if checked in a waypoint, change the color of the done
    // waypoint polyline"). Done is the app's success green, so the split reads
    // as progress at a glance, not as two shades of the same route.
    if (covered && typeof covered.setStyle === 'function') {
      covered.setStyle({ color: ROUTE_TRACK_COVERED_COLOR, opacity: 0.95 });
    }
    if (!complete) {
      remaining = L.polyline(latlngs.slice(splitIndex), {
        color: ROUTE_TRACK_REMAINING_COLOR,
        weight: Math.max(2, weight - 1),
        opacity: 0.5,
        dashArray: ROUTE_TRACK_REMAINING_DASH
      });
    }
    position = L.marker(latlngs[splitIndex], {
      icon: L.divIcon({ className: ROUTE_TRACK_POS_CLASS, html: ROUTE_TRACK_POS_HTML, iconSize: [12, 12], iconAnchor: [6, 6] }),
      zIndexOffset: 1000
    });
  } else {
    line = createRoutePolyline(latlngs, { weight: weight });
    if (!line) line = L.polyline(latlngs, { color: '#06b6d4', weight: weight, opacity: 0.9 });
  }
  return { line: line, covered: covered, remaining: remaining, position: position, splitIndex: splitIndex, weight: weight };
}

/** Add a track's layers to a map (the position dot draws above the line). */
export function addRouteTrackLayers(map, layers) {
  if (!map || !layers) return layers;
  if (layers.line) layers.line.addTo(map);
  if (layers.covered) layers.covered.addTo(map);
  if (layers.remaining) layers.remaining.addTo(map);
  if (layers.position) layers.position.addTo(map);
  return layers;
}

/** Release a track's layers. Safe on a partially-built or already-removed set. */
export function removeRouteTrackLayers(layers) {
  if (!layers) return;
  var each = [layers.line, layers.covered, layers.remaining, layers.position];
  for (var i = 0; i < each.length; i++) {
    if (each[i] && typeof each[i].remove === 'function') { try { each[i].remove(); } catch (_) {} }
  }
}

/**
 * The public one-shot: build a track for `latlngs` and add it to `map`.
 * Consumers that own their own preview instance (the Active Trip Trip Route
 * card) call this instead of building a private polyline, so the covered /
 * remaining vocabulary is stated once for the whole app.
 */
export function drawRouteTrack(map, latlngs, opts) {
  var layers = buildRouteTrackLayers(window.L, latlngs, opts);
  return addRouteTrackLayers(map, layers);
}

/**
 * Re-point an existing track at new vertices (a refreshed route) and move its
 * position dot. Rebuilds the layers when the SPLIT changed, because the two
 * halves are separate polylines and their vertex ranges move with it.
 */
export function updateRouteTrack(map, layers, latlngs, opts) {
  opts = opts || {};
  var next = walkedEndIndex(opts.coveredEndIndex, latlngs.length);
  if (!layers || layers.splitIndex !== next) {
    removeRouteTrackLayers(layers);
    return addRouteTrackLayers(map, buildRouteTrackLayers(window.L, latlngs, opts));
  }
  if (layers.line) layers.line.setLatLngs(latlngs);
  if (layers.covered) layers.covered.setLatLngs(latlngs.slice(0, next + 1));
  if (layers.remaining) layers.remaining.setLatLngs(latlngs.slice(next));
  if (layers.position) {
    if (next > 0) layers.position.setLatLng(latlngs[next]);
    else { removeRouteTrackLayers(layers); return addRouteTrackLayers(map, buildRouteTrackLayers(window.L, latlngs, opts)); }
  }
  return layers;
}

export function renderMiniRouteMap(opts) {
  opts = opts || {};
  var host = opts.host;
  if (!host || typeof document === 'undefined') return false;
  var pts = (opts.points || []).filter(function (p) {
    return p && typeof p.lat === 'number' && typeof p.lon === 'number'
      && isFinite(p.lat) && isFinite(p.lon);
  });
  if (pts.length < 2) { destroyMiniRouteMap(host); return false; }
  if (typeof window === 'undefined') return false;
  if (!window.L) {
    // Lazy-load Leaflet through the shared loader so a coordinate route
    // renders tiles even when no map surface has booted yet.
    surface.ensureLeaflet()
      .then(function () {
        if (typeof host.isConnected === 'boolean' && !host.isConnected) return;
        renderMiniRouteMap(opts);
      })
      .catch(function () { /* offline — caller keeps its SVG fallback */ });
    return false;
  }
  var latlngs = pts.map(function (p) { return [p.lat, p.lon]; });
  var weight = (typeof opts.weight === 'number') ? opts.weight : 3;
  try {
    if (!host._tdLeafletMap) {
      host.hidden = false;
      var interactive = !!opts.interactive;
      var map = window.L.map(host, {
        zoomControl: !!interactive, attributionControl: true, dragging: !!interactive,
        scrollWheelZoom: interactive ? 'center' : false, doubleClickZoom: !!interactive, boxZoom: !!interactive,
        keyboard: !!interactive, tap: !!interactive, touchZoom: !!interactive,
        zoomSnap: 0.25, zoomDelta: 0.5, wheelPxPerZoomLevel: 120, wheelDebounceTime: 40,
        inertia: !!interactive, inertiaDeceleration: 3000, easeLinearity: 0.2,
        zoomAnimation: true, fadeAnimation: true
      });
      surface.createBaseLayer(window.L, activeTileId()).addTo(map);
      // The route line: one plain polyline, or the covered/remaining pair when
      // opts.coveredEndIndex says where the walked track ends (see
      // buildRouteTrackLayers — it also draws the position dot at that vertex).
      var track = addRouteTrackLayers(map, buildRouteTrackLayers(window.L, latlngs, {
        weight: weight,
        coveredEndIndex: opts.coveredEndIndex
      }));
      // ONE MARKER LANGUAGE (user request 2026-11-27: "unify the map preview
      // route's symbols"): the sidebar preview draws numbered teardrop chips
      // (`.tr-marker`, owned by TripRouteWidget) while this shared preview drew
      // 📍/🏁 emoji — two alphabets for the same two points on two surfaces that
      // sit side by side. The numbered chip is the route's own vocabulary (stops
      // are 1…n everywhere else), so the shared preview adopts it. Callers that
      // know the real ordinal pass startLabel/endLabel; the default still names
      // the two ends of a plain start→end line.
      var startLabel = (opts.startLabel != null) ? String(opts.startLabel) : '1';
      // The end chip states the DESTINATION'S ORDINAL, so a caller that knows
      // the route's own numbering passes it (the full panel does). The default
      // stays 2: `stops` here is an arbitrary subset, and counting it invented
      // an ordinal instead of stating one.
      var endLabel = (opts.endLabel != null) ? String(opts.endLabel) : '2';
      var startM = window.L.marker(latlngs[0], {
        icon: window.L.divIcon({
          className: 'tr-marker tr-marker--start',
          html: '<span>' + startLabel + '</span>',
          iconSize: [22, 22], iconAnchor: [11, 22]
        })
      }).addTo(map);
      var endM = window.L.marker(latlngs[latlngs.length - 1], {
        icon: window.L.divIcon({
          className: 'tr-marker tr-marker--dest',
          html: '<span>' + endLabel + '</span>',
          iconSize: [22, 22], iconAnchor: [11, 22]
        })
      }).addTo(map);
      host._tdLeafletMap = map;
      host._tdLeafletPolyline = track.line || track.covered;
      host._tdLeafletPolyCovered = track.covered;
      host._tdLeafletPolyRemaining = track.remaining;
      host._tdLeafletSplitIndex = track.splitIndex;
      host._tdLeafletMarkers = [startM, endM];
      host._tdLeafletPosMarker = track.position;

      if (interactive) {
        host._tdLeafletInitialBounds = window.L.latLngBounds(latlngs);
        host._tdLeafletFitPadding = pad;
        try {
          var _pt = function (key, fallback) {
            try { var tf = (typeof globalThis !== 'undefined' ? globalThis.t : null); if (typeof tf === 'function') { var v = tf(key); if (v && v !== key) return v; } } catch (_) {}
            return fallback;
          };
          var zoomBar = host.querySelector('.leaflet-bar.leaflet-control-zoom');
          if (zoomBar) {
            var zoomIn = zoomBar.querySelector('.leaflet-control-zoom-in');
            var zoomOut = zoomBar.querySelector('.leaflet-control-zoom-out:not(.map-fit-zoom-btn)');
            if (zoomIn) {
              zoomIn.innerHTML = '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M12 5v14"></path><path d="M5 12h14"></path></svg>';
              zoomIn.title = _pt('map.control.zoomIn', 'Zoom in'); zoomIn.setAttribute('aria-label', zoomIn.title);
            }
            if (zoomOut) {
              zoomOut.innerHTML = '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M5 12h14"></path></svg>';
              zoomOut.title = _pt('map.control.zoomOut', 'Zoom out'); zoomOut.setAttribute('aria-label', zoomOut.title);
            }
            if (!zoomBar.querySelector('.map-fit-zoom-btn')) {
              var fitLabel = _pt('map.control.fitAll', 'Fit all waypoints');
              var fitBtn = window.L.DomUtil.create('a', 'leaflet-control-zoom-out map-fit-zoom-btn', zoomBar);
              fitBtn.href = '#';
              fitBtn.title = fitLabel;
              fitBtn.setAttribute('aria-label', fitLabel);
              fitBtn.innerHTML = '<span aria-hidden="true"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M16 3h5v5M21 3l-6 6M8 21H3v-5M3 21l6-6"></path></svg></span>';
              window.L.DomEvent.on(fitBtn, 'click', function (e) {
                window.L.DomEvent.preventDefault(e); window.L.DomEvent.stopPropagation(e);
                try { map.fitBounds(host._tdLeafletInitialBounds || window.L.latLngBounds(latlngs), { padding: host._tdLeafletFitPadding || pad }); } catch (_) {}
              });
            }
          }

          var ActionsCtrl = window.L.Control.extend({
            options: { position: 'topleft' },
            onAdd: function () {
              var div = window.L.DomUtil.create('div', 'leaflet-bar leaflet-control map-actions-ctrl');
              var locLabel = _pt('map.control.locate', 'Locate me');
              var locBtn = window.L.DomUtil.create('a', 'map-action-btn map-action-locate', div);
              locBtn.href = '#'; locBtn.title = locLabel; locBtn.setAttribute('aria-label', locLabel);
              locBtn.innerHTML = '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><circle cx="12" cy="12" r="3"></circle><path d="M12 2v3"></path><path d="M12 19v3"></path><path d="M2 12h3"></path><path d="M19 12h3"></path></svg>';
              window.L.DomEvent.on(locBtn, 'click', function (e) {
                window.L.DomEvent.preventDefault(e); window.L.DomEvent.stopPropagation(e);
                var gpsApi = (typeof window !== 'undefined') ? window.TripDialedGps : null;
                if (gpsApi && typeof gpsApi.getFix === 'function') {
                  gpsApi.getFix({ timeout: 10000 }).then(function (fix) {
                    try { map.setView([fix.lat, fix.lon], Math.max(map.getZoom(), 15), { animate: true }); } catch (_) {}
                  }).catch(function () {});
                  return;
                }
                if (!navigator.geolocation) return;
                navigator.geolocation.getCurrentPosition(function (pos) {
                  try { map.setView([pos.coords.latitude, pos.coords.longitude], Math.max(map.getZoom(), 15), { animate: true }); } catch (_) {}
                });
              });

              var resetLabel = _pt('map.control.resetView', 'Reset view to home');
              var resetBtn = window.L.DomUtil.create('a', 'map-action-btn map-action-reset', div);
              resetBtn.href = '#'; resetBtn.title = resetLabel; resetBtn.setAttribute('aria-label', resetLabel);
              resetBtn.innerHTML = '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M3 10.5 12 3l9 7.5"></path><path d="M5.5 9.5V20h13V9.5"></path><path d="M10 20v-5h4v5"></path></svg>';
              window.L.DomEvent.on(resetBtn, 'click', function (e) {
                window.L.DomEvent.preventDefault(e); window.L.DomEvent.stopPropagation(e);
                try { map.fitBounds(host._tdLeafletInitialBounds || window.L.latLngBounds(latlngs), { padding: host._tdLeafletFitPadding || pad }); } catch (_) {}
              });

              if (opts.measure) {
                var measLabel = _pt('map.control.measure', 'Measure distance');
                var measBtn = window.L.DomUtil.create('a', 'map-action-btn map-action-measure', div);
                measBtn.href = '#'; measBtn.title = measLabel; measBtn.setAttribute('aria-label', measLabel);
                measBtn.innerHTML = '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M3 7v10"></path><path d="M21 7v10"></path><path d="M7 9v6"></path><path d="M11 8v8"></path><path d="M15 9v6"></path><path d="M3 12h18"></path></svg>';
                window.L.DomEvent.on(measBtn, 'click', function (e) {
                  window.L.DomEvent.preventDefault(e); window.L.DomEvent.stopPropagation(e);
                });
              }
              return div;
            }
          });
          map.addControl(new ActionsCtrl());
        } catch (_) { /* controls are progressive enhancement */ }
      }
    } else {
      host.hidden = false;
      // Re-render the track in place (updateRouteTrack rebuilds the two halves
      // when the split moved, and just re-points them when it did not).
      var prevTrack = {
        line: (host._tdLeafletPolyline && host._tdLeafletPolyline !== host._tdLeafletPolyCovered)
          ? host._tdLeafletPolyline : null,
        covered: host._tdLeafletPolyCovered || null,
        remaining: host._tdLeafletPolyRemaining || null,
        position: host._tdLeafletPosMarker || null,
        splitIndex: (typeof host._tdLeafletSplitIndex === 'number') ? host._tdLeafletSplitIndex : -1
      };
      var nextTrack = updateRouteTrack(host._tdLeafletMap, prevTrack, latlngs, {
        weight: weight,
        coveredEndIndex: opts.coveredEndIndex
      });
      host._tdLeafletPolyline = nextTrack.line || nextTrack.covered;
      host._tdLeafletPolyCovered = nextTrack.covered;
      host._tdLeafletPolyRemaining = nextTrack.remaining;
      host._tdLeafletSplitIndex = nextTrack.splitIndex;
      host._tdLeafletPosMarker = nextTrack.position;
      host._tdLeafletMarkers[0].setLatLng(latlngs[0]);
      host._tdLeafletMarkers[1].setLatLng(latlngs[latlngs.length - 1]);
      try { host._tdLeafletInitialBounds = window.L.latLngBounds(latlngs); } catch (_) {}
      host._tdLeafletFitPadding = pad;
    }
    // A labelled, focusable container needs a ROLE or the name is dropped by
    // assistive tech: an interactive preview is an application (it owns its own
    // pan/zoom keys), a read-only one is an image of the route.
    try {
      if (typeof host.setAttribute === 'function') {
        host.setAttribute('role', opts.interactive ? 'application' : 'img');
        if (typeof host.getAttribute !== 'function' || !host.getAttribute('aria-label')) {
          host.setAttribute('aria-label', opts.ariaLabel || 'Route map');
        }
      }
    } catch (_) {}
    // The stops between the ends, on their own vertices (see syncMiniRouteStops).
    syncMiniRouteStops(host, opts.stops);
    // THE WALK SO FAR (user request 2026-11-28: record the user's movement and
    // draw it on the map, one source of truth, in every map). The route frames
    // the box; the recorded line is drawn inside it and never changes the fit —
    // a walk that wandered off would otherwise zoom the plan out of view.
    renderRecordedTrail(host._tdLeafletMap);
    var pad = Array.isArray(opts.fitPadding) ? opts.fitPadding : [24, 24];
    host._tdLeafletMap.fitBounds(window.L.latLngBounds(latlngs), { padding: pad });
    return true;
  } catch (err) {
    // NEVER silent. A preview that fails here is indistinguishable from one
    // with nothing to draw, which is how a missing cross-seam import (a bare
    // `createRoutePolyline` call, ReferenceError on every render) shipped a
    // permanently blank map nobody could triage. The caller still keeps its
    // SVG fallback.
    globalThis._Logger?.warn('[mapLeaflet] private preview map failed to render', (err && err.message) || String(err));
    return false;
  }
}

// ── Private single-LOCATION preview map (own Leaflet instance) ──────
/**
 * Tear down a renderLocationPreview instance and hide its host.
 */
export function destroyLocationPreview(host) {
  if (!host) return;
  if (host._tdLeafletMap) { try { host._tdLeafletMap.remove(); } catch (_) {} }
  // The re-measure observer belongs to the instance: leaving it wired would
  // keep a detached host (and its map) alive for the life of the page.
  if (host._tdPreviewResizeObserver) {
    try { host._tdPreviewResizeObserver.disconnect(); } catch (_) {}
  }
  host._tdPreviewResizeObserver = null;
  host._tdLeafletMap = null;
  host._tdLocationMarker = null;
  host._tdLocationPreviewView = null;
  host.hidden = true;
}

/**
 * Is the instance's cached container size out of step with the DOM?
 *
 * Leaflet measures the container ONCE at creation and caches the result, so a
 * preview built while its host was hidden (`display:none` — a collapsed
 * widget, a closed sheet) keeps drawing into that stale box. A host with no
 * laid-out box at all is not "stale": there is nothing to re-measure yet.
 */
function previewSizeStale(host, map) {
  try {
    var w = Number(host.clientWidth) || 0;
    var h = Number(host.clientHeight) || 0;
    if (w <= 0 || h <= 0) return false;
    var size = map.getSize();
    return Math.abs(size.x - w) > 1 || Math.abs(size.y - h) > 1;
  } catch (_) {
    return false;
  }
}

/**
 * Re-measure a live preview when its box has changed, then re-apply the view.
 *
 * `invalidateSize()` alone leaves the map centred on the OLD box, so the place
 * drifts off by half the delta — the stored view is re-applied after it. This
 * is the ONE repair both owners call: the per-render size check and the host's
 * ResizeObserver (see observePreviewHost).
 */
function remeasurePreview(host) {
  if (!host || !host._tdLeafletMap) return false;
  if (typeof host.isConnected === 'boolean' && !host.isConnected) return false;
  if (!previewSizeStale(host, host._tdLeafletMap)) return false;
  try { host._tdLeafletMap.invalidateSize(); } catch (_) { return false; }
  var view = host._tdLocationPreviewView;
  if (view) {
    try { host._tdLeafletMap.setView([view.lat, view.lon], view.zoom); } catch (_) { /* view re-applied best-effort */ }
  }
  return true;
}

/**
 * Watch ONE preview host for box changes (idempotent).
 *
 * The reported bug: a dashboard map card that was collapsed and re-expanded
 * showed a CUT-OFF map until the window was resized — because Leaflet's only
 * automatic re-measure is the browser's own `resize` event, and the host's own
 * show/hide never fires one. The observer fires on exactly that transition
 * (display:none → a laid-out box), so the instance repairs itself without the
 * host having to re-render, know about Leaflet, or schedule timed retries.
 * Absent ResizeObserver (older engines / a partial boot) the per-render size
 * check in renderLocationPreview still covers every explicit re-render.
 */
function observePreviewHost(host) {
  if (!host || host._tdPreviewResizeObserver) return;
  if (typeof ResizeObserver !== 'function') return;
  try {
    var ro = new ResizeObserver(function () { remeasurePreview(host); });
    ro.observe(host);
    host._tdPreviewResizeObserver = ro;
  } catch (_) {
    host._tdPreviewResizeObserver = null;
  }
}

/**
 * Canonical PRIVATE single-location preview: a compact, non-interactive
 * Leaflet instance showing ONE place on the caller's own host.
 *
 * The single-location sibling of renderMiniRouteMap, for the same reason
 * that one exists: the shared #map-view-modal singleton can only live in
 * one container at a time, and a place-details preview is regularly on
 * screen next to another preview that already holds it (the Favourites /
 * Discovery detail subpanel STACKS, so the Add/Edit subpanel's canonical
 * SetLocationPicker preview is mounted underneath it).
 *
 * Draws the shared base layer for the user's ACTIVE basemap
 * (createBaseLayer + activeTileId), so the preview honours the tile
 * preference and shows the same tiles the service worker has cached for a
 * downloaded area — the static tile.openstreetmap.org background these\r
 * surfaces used to paint could do neither (a topo-warmed offline route
 * still rendered an empty box). Marks the place with the canonical
 * LOCATION pin through makeLocationMarker, never a route waypoint chip.
 *
 * Creates, updates or tears the instance down in place; the host's
 * `_tdLeafletMap` / `_tdLocationMarker` slots are the canonical handles for
 * caller-side teardown (destroyLocationPreview).
 *
 * opts: {
 *   host: Element, lat: number, lon: number,
 *   label?: string (accessible name for the pin),
 *   zoom?: number (default 13),
 *   interactive?: boolean (default true — hover shows the label). A PASSIVE
 *     preview whose host owns the click (the dashboard card is one tap target)
 *     passes false so the pin never offers a pointer cursor for nothing.
 *   trail?: boolean (default true). Pass false to keep the recorded walk off
 *     this map — the dashboard's location card is not a trip surface, and a
 *     track there leaks the active trip's GPS. A line already drawn on a
 *     reused instance is removed, so a re-render cannot resurrect it.
 * }
 * Returns true when a live map is showing.
 */
export function renderLocationPreview(opts) {
  opts = opts || {};
  var host = opts.host;
  if (!host || typeof document === 'undefined') return false;
  var lat = Number(opts.lat);
  var lon = Number(opts.lon);
  if (!isFinite(lat) || !isFinite(lon)) { destroyLocationPreview(host); return false; }
  if (typeof window === 'undefined') return false;
  if (!window.L) {
    // Lazy-load Leaflet through the shared loader so a place preview renders
    // tiles even when no map surface has booted yet. Offline (or a failed
    // load) leaves the caller's own placeholder in place, deliberately.
    surface.ensureLeaflet()
      .then(function () {
        if (typeof host.isConnected === 'boolean' && !host.isConnected) return;
        renderLocationPreview(opts);
      })
      .catch(function () { /* offline — the caller keeps its placeholder */ });
    return false;
  }
  var zoom = (typeof opts.zoom === 'number' && isFinite(opts.zoom)) ? opts.zoom : 13;
  var label = opts.label ? String(opts.label) : '';
  try {
    var firstDraw = !host._tdLeafletMap;
    if (firstDraw) {
      host.hidden = false;
      // Same interaction options as the other previews: a preview is read-
      // only, so it never steals a drag/scroll from the panel it sits in.
      var map = window.L.map(host, {
        zoomControl: false, attributionControl: true, dragging: false,
        scrollWheelZoom: false, doubleClickZoom: false, boxZoom: false,
        keyboard: false, tap: false, touchZoom: false
      });
      surface.createBaseLayer(window.L, activeTileId()).addTo(map);
      var marker = makeLocationMarker(window.L, lat, lon, {
        label: label,
        interactive: opts.interactive
      });
      if (marker) marker.addTo(map);
      host._tdLeafletMap = map;
      host._tdLocationMarker = marker || null;
      observePreviewHost(host);
    } else {
      host.hidden = false;
      if (host._tdLocationMarker) host._tdLocationMarker.setLatLng([lat, lon]);
    }
    // The view the repair re-applies, so invalidateSize() never re-centres the
    // preview on a box the caller has since moved past.
    var previousView = host._tdLocationPreviewView;
    host._tdLocationPreviewView = { lat: lat, lon: lon, zoom: zoom };
    // A REUSED instance whose host was hidden (collapsed widget, closed sheet)
    // still carries the stale size Leaflet measured at creation — repair it
    // before drawing so this render is not the one that shows a cut-off map.
    remeasurePreview(host);
    // setView re-projects and repaints every tile, so calling it with the view
    // already on screen is pure flicker — and callers re-render on mount plus
    // each refresh. Only move the map when the place or zoom actually changed.
    var sameView = !firstDraw && previousView
      && previousView.lat === lat && previousView.lon === lon && previousView.zoom === zoom;
    if (!sameView) host._tdLeafletMap.setView([lat, lon], zoom);
    // Live GPS trail (one source of truth: GpsTrail). Drawn under the marker;
    // renderRecordedTrail is a no-op when <2 fixes exist. A caller that owns no
    // trip passes `trail:false`: the walk belongs to the surfaces tracking it,
    // never to a card that merely shows where someone lives (user report
    // 2026-11-29 — the dashboard preview was drawing the active trip's track).
    try { renderRecordedTrail(host._tdLeafletMap, { show: opts.trail !== false }); } catch (_) {}
    return true;
  } catch (err) {
    // NEVER silent (same rule as renderMiniRouteMap): a preview that fails
    // here is indistinguishable from one with nothing to draw.
    globalThis._Logger?.warn('[mapLeaflet] location preview failed to render', (err && err.message) || String(err));
    return false;
  }
}

/* ── The RECORDED trail, drawn on any map ───────────────────────────────── */
/**
 * Where the walker actually went, as one line on whatever map is asked.
 *
 * The breadcrumbs have ONE owner — `js/gps-trail.mjs` (`td_gps_breadcrumbs`) —
 * and this is their ONE drawing seam: every private preview (the Trip Route
 * card, the full route panel, the saved-route card) calls it, so the walk looks
 * the same everywhere instead of each surface keeping its own track. The Map
 * panel keeps its richer overlays (snapped / off-trail) drawn from the same
 * fixes.
 *
 * The line is drawn UNDER the route and is never interactive: it is a record,
 * not a control. An empty or single-fix trail removes the layer, so a cleared
 * trail cannot linger on a map that was already open.
 */
/** Take the recorded line off a map (idempotent). Exported as part of the
 *  seam's contract through `renderRecordedTrail(map, { show: false })`; this
 *  helper only exists so "draw" and "remove" cannot disagree about which
 *  layer is the walk. */
function clearRecordedTrail(map) {
  if (!map || !map._tdRecordedTrail) return false;
  try { map.removeLayer(map._tdRecordedTrail); } catch (_) {}
  map._tdRecordedTrail = null;
  return true;
}

export function renderRecordedTrail(map, opts) {
  try {
    if (!map || !window.L) return false;
    opts = opts || {};
    // A map that must NOT show the walk asks for that here, and a line left by
    // an earlier render on the same instance goes with it.
    if (opts.show === false) { clearRecordedTrail(map); return false; }
    var GT = window.GpsTrail;
    var fixes = (GT && typeof GT.getFixes === 'function') ? (GT.getFixes() || []) : [];
    var pts = [];
    for (var i = 0; i < fixes.length; i++) {
      var f = fixes[i] || {};
      var la = Number(f.lat), lo = Number(f.lon);
      if (isFinite(la) && isFinite(lo)) pts.push([la, lo]);
    }
    if (pts.length < 2) {
      clearRecordedTrail(map);
      return false;
    }
    if (map._tdRecordedTrail) {
      try { map._tdRecordedTrail.setLatLngs(pts); } catch (_) {}
      return true;
    }
    map._tdRecordedTrail = window.L.polyline(pts, {
      color: opts.color || '#22d3ee',
      weight: opts.weight || 3,
      opacity: 0.85,
      dashArray: '6 6',
      interactive: false,
      // Beneath the route and its stops: the plan is what the map is about, the
      // walk is the trace over it.
      pane: opts.pane || undefined
    });
    try { map._tdRecordedTrail.addTo(map); } catch (_) { return false; }
    return true;
  } catch (_) { return false; }
}

/* ── window.mapLeaflet surface (existing members, unchanged) ───────────── */
provide({
  mapPreviewHtml: mapPreviewHtml,
  bootMapPreview: bootMapPreview,
  locationPinIcon: locationPinIcon,
  makeLocationMarker: makeLocationMarker,
  LOCATION_PIN_CLASS: LOCATION_PIN_CLASS,
  expandMapPreview: expandMapPreview,
  collapseMapPreview: collapseMapPreview,
  renderMiniRouteMap: renderMiniRouteMap,
  destroyMiniRouteMap: destroyMiniRouteMap,
  renderRecordedTrail: renderRecordedTrail,
  // The covered/remaining route track: the ONE place that decides how a live
  // trip's walked-vs-remaining line is drawn (the WHERE rule is
  // RouteUiHelpers.routeCoveredEndIndex). Owned by the Active Trip Trip Route
  // card and the inspector's Trip Route panel — never re-implemented locally.
  drawRouteTrack: drawRouteTrack,
  buildRouteTrackLayers: buildRouteTrackLayers,
  addRouteTrackLayers: addRouteTrackLayers,
  removeRouteTrackLayers: removeRouteTrackLayers,
  updateRouteTrack: updateRouteTrack,
  normalizeRouteSplitIndex: normalizeRouteSplitIndex,
  renderLocationPreview: renderLocationPreview,
  destroyLocationPreview: destroyLocationPreview,
  // Styling contract constants (the host exposed them as getters; the values
  // are static strings, so plain properties are the same contract).
  MAP_PREVIEW_HOST_ID: MAP_PREVIEW_HOST_ID,
  MAP_PREVIEW_HOST_CLASS: MAP_PREVIEW_HOST_CLASS,
});
