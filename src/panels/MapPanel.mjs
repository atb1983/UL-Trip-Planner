/**
 * MapPanel — P5.2 PR-N — inspector-slot adapter for the Map panel.
 * ================================================================
 *
 * Thin wrapper that opens the existing full-screen map modal via
 * window.globalOpenMapView(). The MapView.html component renders its
 * own #map-view-modal overlay (Leaflet tiles, markers, routing),
 * so the panel adapter delegates to the existing global rather than
 * trying to mount Leaflet into the 420px inspector slot.
 *
 * This follows the same contract as PreferencesPanel (P5.1):
 *   mount(slotEl, props)  — opens the map modal
 *   unmount()             — closes the map modal
 *   refresh(props)        — re-centers on new coords if provided
 *
 * NO `import` statements — GAS include-pipeline gotcha.
 * Tests: src/shell/shell.tests.js
 */

var MAP_PANEL_ID = 'map';

/**
 * Mount — open the full-screen map modal.
 * @param {HTMLElement} slotEl — the #shell-inspector container (unused;
 *   the map renders in its own #map-view-modal overlay)
 * @param {object} [props] — optional { lat, lon, name } to center on
 */
function mapPanelMount(slotEl, props) {
  if (typeof window === 'undefined') return;
  // Always write a status card to the inspector slot so it doesn't appear empty.
  if (slotEl) {
    var statusHtml = '<div style="padding:20px;text-align:center;">'
      + '<div style="font-size:28px;margin-bottom:8px;">🗺️</div>'
      + '<div style="font-size:13px;font-weight:700;color:#fff;margin-bottom:4px;">Map</div>'
      + '<div style="font-size:11px;color:#94a3b8;">Full-screen map opened in overlay.</div>'
      + '</div>';
    slotEl.innerHTML = statusHtml;
  }
  if (typeof window.globalOpenMapView !== 'function') {
    if (slotEl) {
      slotEl.innerHTML = '<div style="padding:24px;color:#888;text-align:center;">Map unavailable.</div>';
    }
    return;
  }
  var lat = (props && typeof props.lat === 'number') ? props.lat : undefined;
  var lon = (props && typeof props.lon === 'number') ? props.lon : undefined;
  var name = (props && props.name) || undefined;
  if (lat !== undefined && lon !== undefined) {
    try { window.globalOpenMapView(lat, lon, name); } catch (_) { /* best-effort */ }
  } else {
    // No coords — let globalOpenMapView use its own defaults (last known
    // location or stored position). Call with no args if supported.
    try { window.globalOpenMapView(); } catch (_) { /* best-effort */ }
  }
}

/**
 * Unmount — close the map modal if MapService.close() is available.
 */
function mapPanelUnmount() {
  if (typeof window === 'undefined') return;
  if (window.MapService && typeof window.MapService.close === 'function') {
    try { window.MapService.close(); } catch (_) { /* best-effort */ }
  }
}

/**
 * Refresh — re-center on new coords if provided.
 * @param {HTMLElement} slotEl
 * @param {object} [props]
 */
function mapPanelRefresh(slotEl, props) {
  if (props && props.lat !== undefined && props.lon !== undefined) {
    mapPanelMount(slotEl, props);
  }
}

/** Panel definition object — consumed by InspectorSlot.registerPanel(). */
var MapPanel = {
  mount: mapPanelMount,
  unmount: mapPanelUnmount,
  refresh: mapPanelRefresh
};

// ── Window exposure ────────────────────────────────────────────────────
if (typeof window !== 'undefined') {
  window.MapPanel = MapPanel;
}
