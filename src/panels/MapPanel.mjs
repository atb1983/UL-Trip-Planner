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

function _escM(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;')
    .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function mapPanelMount(slotEl, props) {
  if (!slotEl) return;
  var lat = null, lon = null, name = '';
  // Read from props first, then localStorage.
  if (props && typeof props.lat === 'number' && typeof props.lon === 'number') {
    lat = props.lat; lon = props.lon; name = props.name || '';
  } else {
    try {
      var locRaw = window.localStorage && window.localStorage.getItem('td_home_location');
      if (locRaw) {
        var loc = JSON.parse(locRaw);
        if (loc && typeof loc.lat === 'number') {
          lat = loc.lat; lon = loc.lon; name = loc.city || loc.name || '';
        }
      }
    } catch (_) { /* fall through */ }
    if (lat === null) {
      try {
        var coordRaw = window.localStorage && window.localStorage.getItem('user_location_coords');
        if (coordRaw) {
          var coord = JSON.parse(coordRaw);
          if (coord && typeof coord.lat === 'number') {
            lat = coord.lat; lon = coord.lon;
          }
        }
        var nameRaw = window.localStorage && window.localStorage.getItem('user_location_name');
        if (nameRaw && !name) name = nameRaw;
      } catch (_) { /* fall through */ }
    }
  }
  var html = '<div style="padding:16px 20px 8px">'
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
  // CTA to open full-screen map.
  html += '<button type="button" style="display:block;width:calc(100% - 40px);margin:12px 20px;'
    + 'padding:10px;border:1px solid rgba(6,182,212,.3);border-radius:8px;background:rgba(6,182,212,.08);'
    + 'color:#06b6d4;font-size:12px;font-weight:700;cursor:pointer;text-align:center" '
    + 'id="map-panel-open-full">Open Full Map</button>';
  slotEl.innerHTML = html;
  var cta = slotEl.querySelector('#map-panel-open-full');
  if (cta) {
    cta.addEventListener('click', function () {
      try {
        if (typeof window.globalOpenMapView === 'function') {
          if (lat !== null && lon !== null) window.globalOpenMapView(lat, lon, name);
          else window.globalOpenMapView();
        } else if (typeof window.globalShowPanel === 'function') {
          window.globalShowPanel('map');
        }
      } catch (_) {}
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
  refresh: mapPanelRefresh
};

if (typeof window !== 'undefined') {
  window.MapPanel = MapPanel;
}
