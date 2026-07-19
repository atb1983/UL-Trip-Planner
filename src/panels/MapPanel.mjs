/**
 * MapPanel — P5.2 / P.1 PR-N — inspector-slot adapter for the Map panel.
 * =======================================================================
 *
 * Renders a map status card into the inspector slot showing the user's
 * home location coordinates + a CTA to open the full-screen map overlay.
 *
 * P.1: Removed the auto-call to globalOpenMapView on mount (opens a
 * full-screen modal that competes with the inspector slot). The CTA
 * button now triggers the map overlay on user demand.
 *
 * NO `import` statements — GAS include-pipeline gotcha.
 * Tests: src/shell/shell.tests.js
 */

var MAP_PANEL_ID = 'map';

/**
 * MapPanel — P5.2 / P.1 PR-N — inspector-slot adapter for the Map panel.
 * =======================================================================
 *
 * Renders a map status card into the inspector slot showing the user's
 * home location coordinates + a CTA to open the full-screen map overlay.
 *
 * P.1: Removed the auto-call to globalOpenMapView on mount (opens a
 * full-screen modal that competes with the inspector slot). The CTA
 * button now triggers the map overlay on user demand.
 *
 * A.1 fix: read canonical Phase 104 PR-N home-location keys
 * (`user_location_coords` + `user_location_name`) FIRST. The old
 * `td_home_location` priority was an orphan key — every setter wrote
 * to the canonical keys, so this panel rendered empty for real users.
 * Legacy `td_home_location` is now the FALLBACK, not the primary.
 *
 * A.1 fix: added `getContent(props)` so `globalShowPanel('map')`
 * opens a real summary card via shared-modal instead of falling back
 * to the 'This panel opens in its own view' stub copy. The render
 * path is factored into `_buildBodyHtml(props)` reused by both
 * `mount` (renders + wires) and `getContent` (returns HTML string).
 *
 * NO `import` statements — GAS include-pipeline gotcha.
 * Tests: src/shell/shell.tests.js
 */

function _escM(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;')
    .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

/**
 * Resolve the user's home coords + name from the canonical Phase 104
 * PR-N localStorage pair. Falls back to legacy `td_home_location`
 * shape `{lat, lon, city, name}` so cached legacy users see real values.
 * Pure + defensive — try/catch on every read.
 */
function _mapPanelReadHome(props) {
  if (props && typeof props.lat === 'number' && typeof props.lon === 'number') {
    return { lat: props.lat, lon: props.lon, name: props.name || '' };
  }
  if (typeof window === 'undefined' || !window.localStorage) return { lat: null, lon: null, name: '' };
  // Canonical keys first (Phase 104 PR-N contract).
  try {
    var coordRaw = window.localStorage.getItem('user_location_coords');
    if (coordRaw) {
      var coord = JSON.parse(coordRaw);
      if (coord && typeof coord.lat === 'number' && typeof coord.lon === 'number') {
        var name = '';
        try { name = String(window.localStorage.getItem('user_location_name') || ''); } catch (_) {}
        return { lat: coord.lat, lon: coord.lon, name: name };
      }
    }
  } catch (_) { /* fall through */ }
  // Legacy `td_home_location` fallback (cached legacy users).
  try {
    var locRaw = window.localStorage.getItem('td_home_location');
    if (locRaw) {
      var loc = JSON.parse(locRaw);
      if (loc && typeof loc.lat === 'number') {
        return { lat: loc.lat, lon: loc.lon, name: loc.city || loc.name || '' };
      }
    }
  } catch (_) { /* swallow */ }
  return { lat: null, lon: null, name: '' };
}

/**
 * Build the panel body HTML string. Extracted so `getContent()` (called
 * by `globalShowPanel`) can return the HTML without mutating a real DOM
 * node — the globalShowPanel modal path lives on a different mount path
 * and shouldn't trigger the map-leaflet side-effect of `mount()`.
 * A.1 — returns the inspector-style card body (matches the on-mount render).
 */
function _buildBodyHtml(props) {
  var home = _mapPanelReadHome(props);
  var lat = home.lat, lon = home.lon, name = home.name;
  // ── Condensed view ──
  var html = '<div class="sheet-condensed">'
    + '<div style="padding:16px 20px 8px">'
    + '<div style="font-size:22px;margin-bottom:6px">🗺️</div>'
    + '<div style="font-size:14px;font-weight:800;color:#f8fafc">Map</div>'
    + '<div style="font-size:11px;color:#94a3b8;margin-top:2px">Location overview</div></div>';
  if (lat !== null && lon !== null) {
    html += '<div style="padding:12px 20px;border-bottom:1px solid rgba(255,255,255,.06)">'
      + '<div style="font-size:13px;font-weight:700;color:#f8fafc">📍 ' + _escM(name || 'Home Location') + '</div>'
      + '<div style="font-size:11px;color:#94a3b8;margin-top:4px">'
      + lat.toFixed(4) + ', ' + lon.toFixed(4) + '</div></div>';
  } else {
    html += '<div style="padding:32px 20px;text-align:center;color:#94a3b8;font-size:12px">'
      + 'No home location set.<br>Set your location to see it on the map.</div>';
  }
  html += '<button type="button" style="display:block;width:calc(100% - 40px);margin:12px 20px;'
    + 'padding:10px;border:1px solid rgba(6,182,212,.3);border-radius:8px;background:rgba(6,182,212,.08);'
    + 'color:#06b6d4;font-size:12px;font-weight:700;cursor:pointer;text-align:center" '
    + 'id="map-panel-open-full">Open Full Map</button>'
    + '</div>';
  // ── Full-only view ──
  html += '<div class="sheet-full-only">'
    + '<div style="padding:24px 20px 8px"><div style="font-size:22px;margin-bottom:6px">🗺️</div>'
    + '<div style="font-size:14px;font-weight:800;color:#f8fafc">Map</div>'
    + '<div style="font-size:11px;color:#94a3b8;margin-top:2px">Full map view — expanded mode</div></div>';
  if (lat !== null && lon !== null) {
    html += '<div style="padding:12px 20px;color:#94a3b8;font-size:12px;line-height:1.6">'
      + '<p><strong style="color:#f8fafc">' + _escM(name || 'Home Location') + '</strong></p>'
      + '<p>Latitude: ' + lat.toFixed(6) + '<br>Longitude: ' + lon.toFixed(6) + '</p>'
      + '<p style="margin-top:8px">Click "Open Full Map" to explore terrain, saved locations, '
      + 'and route overlays on the interactive map.</p>'
      + '</div>';
  } else {
    html += '<div style="padding:12px 20px;color:#94a3b8;font-size:12px;line-height:1.6">'
      + '<p>Set your home location from the dashboard or Trip Designer to see '
      + 'detailed coordinates and activate the interactive map.</p>'
      + '</div>';
  }
  html += '</div>';
  return html;
}

function mapPanelMount(slotEl, props) {
  if (!slotEl) return;
  var home = _mapPanelReadHome(props);
  var lat = home.lat, lon = home.lon, name = home.name;
  slotEl.innerHTML = _buildBodyHtml(props);
  var cta = slotEl.querySelector('#map-panel-open-full');
  if (cta) {
    cta.addEventListener('click', function () {
      // A.7 — call the real full-view opener directly. The previous
      // fallback `globalShowPanel('map')` was itself a self-loop (the
      // panel ID matches the registerPanel ID) and is dead code in
      // production (the opener always loads via MapView). Also upgrades
      // the silent catch(_) to console.warn per the A.2 reviewer
      // standing recommendation.
      try {
        if (typeof window.globalOpenMapView === 'function') {
          if (lat !== null && lon !== null) window.globalOpenMapView(lat, lon, name);
          else window.globalOpenMapView();
        }
      } catch (err) { console.warn('[MapPanel] open-full click threw:', err); }
    });
  }
}

function mapPanelUnmount() {
  if (typeof window !== 'undefined') {
    if (window.MapService && typeof window.MapService.close === 'function') {
      try { window.MapService.close(); } catch (_) {}
    }
  }
}

function mapPanelRefresh(slotEl, props) { mapPanelMount(slotEl, props); }

var MapPanel = {
  mount: mapPanelMount,
  unmount: mapPanelUnmount,
  refresh: mapPanelRefresh,
  // A.1 — returns body HTML without renderer side-effects, so
  // `globalShowPanel('map')` opens a real summary card via shared-modal
  // instead of the "This panel opens in its own view…" stub fallback.
  getContent: function (props) { return _buildBodyHtml(props); }
};

if (typeof window !== 'undefined') {
  window.MapPanel = MapPanel;
}
