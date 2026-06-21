(function(){
// assets/js/map-dialog.js
/*
  Premium Map Dialog implementation
  Features:
  - Dynamic loading of Leaflet (and optional Google Maps) libraries
  - Search with OSM Nominatim autocomplete
  - GPS "my location" button
  - Dark‑mode toggle (CSS variables)
  - Saved places list (localStorage)
  - Share‑link generation (hash parameters)
  - Marker clustering (Leaflet.markercluster)
  - Simple route to GPX upload (existing logic retained)
*/

// Utility: Load external CSS/JS only once
function _loadCSS(href) {
  return new Promise((resolve, reject) => {
    if (document.querySelector(`link[href="${href}"]`)) return resolve();
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = href;
    link.onload = () => resolve();
    link.onerror = () => reject(new Error('Failed to load CSS: ' + href));
    document.head.appendChild(link);
  });
}

function _loadScript(src) {
  return new Promise((resolve, reject) => {
    if (document.querySelector(`script[src="${src}"]`)) return resolve();
    const script = document.createElement('script');
    script.src = src;
    script.async = true;
    script.onload = () => resolve();
    script.onerror = () => reject(new Error('Failed to load script: ' + src));
    document.body.appendChild(script);
  });
}

// Global map state
if (typeof window === 'undefined') {
  // Not a browser environment; skip executing map dialog code.
  return;
}
// Initialize map state
window._mapDialogState = {
  api: 'openstreetmap',
  mapObj: null,
  markerCluster: null,
  gpxLayer: null,
  savedPlaces: []
};

// ---------- UI Handlers ----------
function _closeMapDialog() {
  const overlay = document.getElementById('map-dialog-overlay');
  if (overlay) overlay.classList.add('hidden');
  // Clean up Leaflet / Google instances
  if (window._mapDialogState.mapObj) {
    window._mapDialogState.mapObj.remove();
    window._mapDialogState.mapObj = null;
  }
  if (window._mapDialogState.markerCluster) {
    window._mapDialogState.markerCluster = null;
  }
  if (window._mapDialogState.gpxLayer) {
    window._mapDialogState.gpxLayer.remove();
    window._mapDialogState.gpxLayer = null;
  }
}

function _changeMapAPI(select) {
  window._mapDialogState.api = select.value;
  _initMap();
}

function _handleGPXUpload(event) {
  const file = event.target.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = function (e) {
    const gpxText = e.target.result;
    if (window._mapDialogState.gpxLayer) {
      window._mapDialogState.mapObj.removeLayer(window._mapDialogState.gpxLayer);
    }
    const gpx = new L.GPX(gpxText, { async: true })
      .on('loaded', function (e) {
        window._mapDialogState.mapObj.fitBounds(e.target.getBounds());
      })
      .addTo(window._mapDialogState.mapObj);
    window._mapDialogState.gpxLayer = gpx;
  };
  reader.readAsText(file);
}

function _toggleDarkMode() {
  const html = document.documentElement;
  html.classList.toggle('dark');
  // Persist preference
  localStorage.setItem('mapDialogDark', html.classList.contains('dark') ? '1' : '0');
}

function _initDarkMode() {
  const saved = localStorage.getItem('mapDialogDark');
  if (saved === '1') document.documentElement.classList.add('dark');
}

// Search using OSM Nominatim (simple fetch, no API key required)
let _searchTimeout = null;
function _setupSearch() {
  const input = document.getElementById('map-search');
  input.addEventListener('input', (e) => {
    const query = e.target.value.trim();
    if (!query) return;
    if (_searchTimeout) clearTimeout(_searchTimeout);
    _searchTimeout = setTimeout(() => {
      fetch(`https://nominatim.openstreetmap.org/search?format=json&q=${encodeURIComponent(query)}`)
        .then((r) => r.json())
        .then((results) => {
          if (results.length) {
            const { lat, lon } = results[0];
            if (window._mapDialogState.mapObj) {
              window._mapDialogState.mapObj.setView([lat, lon], 13);
            }
          }
        })
        .catch(console.error);
    }, 300);
  });
}

// GPS button
function _setupGPS() {
  const btn = document.getElementById('gps-btn');
  btn.addEventListener('click', () => {
    if (!navigator.geolocation) return alert('Geolocation not supported');
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const { latitude, longitude } = pos.coords;
        if (window._mapDialogState.mapObj) {
          window._mapDialogState.mapObj.setView([latitude, longitude], 13);
        }
      },
      (err) => alert('Unable to retrieve location')
    );
  });
}

// Save / Load saved places (simple name + lat/lng)
function _loadSavedPlaces() {
  const stored = localStorage.getItem('mapDialogSavedPlaces');
  if (stored) {
    try {
      window._mapDialogState.savedPlaces = JSON.parse(stored);
    } catch { window._mapDialogState.savedPlaces = []; }
  }
  _renderSavedPlaces();
}

function _renderSavedPlaces() {
  const list = document.getElementById('saved-places-list');
  if (!list) return;
  list.innerHTML = '';
  window._mapDialogState.savedPlaces.forEach((place, idx) => {
    const li = document.createElement('li');
    li.style.cursor = 'pointer';
    li.textContent = place.name;
    li.addEventListener('click', () => {
      window._mapDialogState.mapObj.setView([place.lat, place.lng], 13);
    });
    const del = document.createElement('button');
    del.textContent = '✕';
    del.style.marginLeft = '8px';
    del.addEventListener('click', (e) => {
      e.stopPropagation();
      window._mapDialogState.savedPlaces.splice(idx, 1);
      localStorage.setItem('mapDialogSavedPlaces', JSON.stringify(window._mapDialogState.savedPlaces));
      _renderSavedPlaces();
    });
    li.appendChild(del);
    list.appendChild(li);
  });
}

function _addCurrentLocationAsPlace() {
  if (!window._mapDialogState.mapObj) return;
  const center = window._mapDialogState.mapObj.getCenter();
  const name = prompt('Enter a name for this place:', `Place ${Date.now()}`);
  if (!name) return;
  const place = { name, lat: center.lat, lng: center.lng };
  window._mapDialogState.savedPlaces.push(place);
  localStorage.setItem('mapDialogSavedPlaces', JSON.stringify(window._mapDialogState.savedPlaces));
  _renderSavedPlaces();
}

// Share link – encode map parameters into hash
function _setupShare() {
  const btn = document.getElementById('share-btn');
  if (!btn) return;
  btn.addEventListener('click', () => {
    if (!window._mapDialogState.mapObj) return;
    const center = window._mapDialogState.mapObj.getCenter();
    const zoom = window._mapDialogState.mapObj.getZoom();
    const api = window._mapDialogState.api;
    const hash = `#map=${api}:${center.lat.toFixed(5)},${center.lng.toFixed(5)}:${zoom}`;
    const url = `${window.location.origin}${window.location.pathname}${hash}`;
    navigator.clipboard.writeText(url).then(() => alert('Link copied to clipboard'));
  });
}

// Init map based on selected API – currently only OSM (Leaflet) is fully featured
async function _initMap() {
  const container = document.getElementById('map');
  if (!container) return console.error('Map container not found');
  container.innerHTML = '';

  if (window._mapDialogState.api === 'openstreetmap') {
    // Load Leaflet + markercluster + GPX plugin
    await Promise.all([
      _loadCSS('https://unpkg.com/leaflet/dist/leaflet.css'),
      _loadScript('https://unpkg.com/leaflet/dist/leaflet.js'),
      _loadCSS('https://unpkg.com/leaflet.markercluster/dist/MarkerCluster.css'),
      _loadCSS('https://unpkg.com/leaflet.markercluster/dist/MarkerCluster.Default.css'),
      _loadScript('https://unpkg.com/leaflet.markercluster/dist/leaflet.markercluster.js'),
      _loadScript('https://unpkg.com/leaflet-gpx@1.5.1/leaflet-gpx.js')
    ]);
    const map = L.map(container).setView([0, 0], 2);
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap contributors'
    }).addTo(map);
    // Marker clustering group
    const markers = L.markerClusterGroup();
    map.addLayer(markers);
    window._mapDialogState.mapObj = map;
    window._mapDialogState.markerCluster = markers;
  } else if (window._mapDialogState.api === 'google') {
    const apiKey = 'YOUR_GOOGLE_MAPS_API_KEY'; // placeholder – replace with real key
    await _loadScript(`https://maps.googleapis.com/maps/api/js?key=${apiKey}`);
    const map = new google.maps.Map(container, {
      center: { lat: 0, lng: 0 },
      zoom: 2,
      mapTypeId: 'terrain'
    });
    window._mapDialogState.mapObj = map;
    // Google Maps clusters could be added via markerclustererplus, omitted for brevity
  }

  // Re‑attach saved‑place click handler (click on map to add a place)
  if (window._mapDialogState.mapObj && window._mapDialogState.api === 'openstreetmap') {
    window._mapDialogState.mapObj.on('contextmenu', (e) => {
      const name = prompt('Save this point as a place?', 'Untitled');
      if (!name) return;
      const place = { name, lat: e.latlng.lat, lng: e.latlng.lng };
      window._mapDialogState.savedPlaces.push(place);
      localStorage.setItem('mapDialogSavedPlaces', JSON.stringify(window._mapDialogState.savedPlaces));
      _renderSavedPlaces();
    });
  }
}

// Global function used by other parts of the app to open the dialog
function globalOpenMapDialog(event, source, api = 'openstreetmap') {
  if (event) event.stopPropagation();
  window._mapDialogState.api = api;
  const overlay = document.getElementById('map-dialog-overlay');
  if (!overlay) return console.error('Overlay not found');
  document.getElementById('map-dialog-title').innerText = api === 'google' ? 'Google Map' : 'OpenStreetMap';
  overlay.classList.remove('hidden');
  _initMap();
}

// Helper wrapper used by menu action
function globalOpenMap() {
  globalOpenMapDialog(null, null, 'openstreetmap');
}


// Initialise UI once DOM is ready
function _initUI() {
  // Dark‑mode button
  const dmBtn = document.getElementById('dark-mode-toggle');
  if (dmBtn) dmBtn.addEventListener('click', _toggleDarkMode);
  _initDarkMode();

  // Search & GPS
  _setupSearch();
  _setupGPS();

  // Saved places
  _loadSavedPlaces();

  // Share link
  _setupShare();
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', _initUI);
} else {
  _initUI();
}

// Export globals for external callers (e.g., other scripts)
if (typeof window !== 'undefined') {
  window.globalOpenMapDialog = globalOpenMapDialog;
  window.globalOpenMap = globalOpenMap;
  window._closeMapDialog = _closeMapDialog;
  window._handleGPXUpload = _handleGPXUpload;
  window._changeMapAPI = _changeMapAPI;
}
})();
