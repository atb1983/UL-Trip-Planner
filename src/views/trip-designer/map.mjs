/**
 * TripDesignerView Leaflet map integration.
 * Extracted from TripDesignerView.mjs to separate map logic from UI.
 */

/** Leaflet origin icon. */
export function tdLeafletOriginIcon(L) {
  if (!L || !L.icon) return null;
  return L.icon({
    iconUrl: 'https://unpkg.com/leaflet@1.9.4/dist/images/marker-icon.png',
    iconRetinaUrl: 'https://unpkg.com/leaflet@1.9.4/dist/images/marker-icon-2x.png',
    shadowUrl: 'https://unpkg.com/leaflet@1.9.4/dist/images/marker-shadow.png',
    iconSize: [25, 41],
    iconAnchor: [12, 41],
    popupAnchor: [1, -34],
    shadowSize: [41, 41],
  });
}

/**
 * Initialize Leaflet map in inspector preview.
 * @param {Element} rootEl - Root element containing map container
 * @param {Object} state - Form state
 * @returns {Object|null} Map API {map, marker, destroy}
 */
export function tdTryInitLeafletMap(rootEl, state) {
  if (!rootEl || !state) return null;

  const container = rootEl.querySelector('.td-insp-map');
  if (!container) return null;

  // Check if Leaflet is available
  if (typeof window === 'undefined' || !window.L) {
    container.innerHTML = '<div class="map-placeholder">Map preview requires Leaflet</div>';
    return null;
  }

  const L = window.L;

  // Get coordinates
  const loc = state.origin && tdLooksLikeCoords(state.origin)
    ? parseCoords(state.origin)
    : { lat: 40.416775, lon: -3.703790 }; // Default to Madrid

  // Initialize map
  const map = L.map(container, {
    center: [loc.lat, loc.lon],
    zoom: 10,
    zoomControl: false,
    attributionControl: false,
    dragging: false,
    scrollWheelZoom: false,
    doubleClickZoom: false,
    boxZoom: false,
    keyboard: false,
    tap: false,
  });

  // Add tile layer
  L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19,
    attribution: '&copy; OpenStreetMap contributors',
  }).addTo(map);

  // Add origin marker
  const originIcon = tdLeafletOriginIcon(L);
  const marker = L.marker([loc.lat, loc.lon], { icon: originIcon }).addTo(map);

  // Update overlay text
  const coordsEl = container.querySelector('[data-bind="insp-map-coords"]');
  const zoomEl = container.querySelector('[data-bind="insp-map-zoom"]');
  if (coordsEl) coordsEl.textContent = (typeof loc.lat === 'number' && typeof loc.lon === 'number')
    ? `${loc.lat.toFixed(4)}, ${loc.lon.toFixed(4)}`
    : '';
  if (zoomEl) zoomEl.textContent = `Zoom ${map.getZoom()}`;

  // Show pin
  const pin = container.querySelector('[data-bind="insp-map-pin"]');
  if (pin) pin.style.display = 'block';

  // Return API
  return {
    map,
    marker,
    destroy() {
      try {
        if (marker) marker.remove();
        if (map) map.remove();
      } catch (_) {}
    },
  };
}

/**
 * Mark preview as tappable (opens full map).
 * @param {Element} mapContainer - Map container element
 * @param {number} lat - Latitude
 * @param {number} lon - Longitude
 * @param {Object} destCoords - Destination coordinates
 * @returns {void}
 */
export function tdMarkPreviewTappable(mapContainer, lat, lon, destCoords) {
  if (!mapContainer) return;
  mapContainer.style.cursor = 'pointer';
  mapContainer.title = 'Click to open full map';
  
  mapContainer.addEventListener('click', () => {
    if (typeof window !== 'undefined' && window.MapService && window.MapService.open) {
      window.MapService.open({ lat, lon, destCoords });
    }
  });
}

/**
 * Initialize canvas route map (when saved route is applied).
 * @param {Element} canvasEl - Canvas element
 * @param {Object} route - Route object with waypoints
 * @returns {Object|null} Map API
 */
export function tdTryInitCanvasRouteMap(canvasEl, route) {
  if (!canvasEl || !route || !route.waypoints?.length) return null;

  const host = canvasEl.querySelector('#td-canvas-leaflet-host');
  if (!host) return null;

  if (typeof window === 'undefined' || !window.L) return null;

  const L = window.L;

  // Clean up existing map
  if (host._tdLeafletMap) {
    try { host._tdLeafletMap.remove(); } catch (_) {}
  }

  const waypoints = route.waypoints;
  const center = [waypoints[0].lat, waypoints[0].lon];

  const map = L.map(host, {
    center,
    zoom: 12,
    zoomControl: true,
    attributionControl: true,
  });

  L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19,
    attribution: '&copy; OpenStreetMap contributors',
  }).addTo(map);

  // Add route polyline
  const latlngs = waypoints.map(wp => [wp.lat, wp.lon]);
  const polyline = L.polyline(latlngs, {
    color: '#06b6d4',
    weight: 4,
    opacity: 0.8,
    lineCap: 'round',
    lineJoin: 'round',
  }).addTo(map);

  // Add start/end markers
  const startMarker = L.marker(latlngs[0], {
    icon: L.divIcon({
      className: 'td-route-marker td-route-start',
      html: '<span>🚀</span>',
      iconSize: [30, 30],
    }),
  }).addTo(map);

  const endMarker = L.marker(latlngs[latlngs.length - 1], {
    icon: L.divIcon({
      className: 'td-route-marker td-route-end',
      html: '<span>🏁</span>',
      iconSize: [30, 30],
    }),
  }).addTo(map);

  // Fit bounds
  map.fitBounds(polyline.getBounds().pad(0.1));

  host._tdLeafletMap = map;
  host._tdLeafletPolyline = polyline;
  host._tdLeafletMarkers = [startMarker, endMarker];

  return {
    map,
    polyline,
    markers: [startMarker, endMarker],
    destroy() {
      try {
        if (polyline) polyline.remove();
        if (startMarker) startMarker.remove();
        if (endMarker) endMarker.remove();
        if (map) map.remove();
      } catch (_) {}
    },
  };
}

/**
 * Check if OpenWeather API key is available.
 * @returns {boolean}
 */
export function tdHasOpenWeatherKey() {
  if (typeof window === 'undefined' || !window.localStorage) return false;
  try {
    return !!window.localStorage.getItem('openweather_key');
  } catch (_) {
    return false;
  }
}

// Re-export needed functions
export { tdLooksLikeCoords, parseCoords } from './location.mjs';

/**
 * Parse coordinates string.
 * @param {string} str - Coordinate string "lat, lon"
 * @returns {Object|null} {lat, lon} or null
 */
function parseCoords(str) {
  if (!str || typeof str !== 'string') return null;
  const parts = str.split(',').map(s => parseFloat(s.trim()));
  if (parts.length === 2 && !isNaN(parts[0]) && !isNaN(parts[1])) {
    return { lat: parts[0], lon: parts[1] };
  }
  return null;
}