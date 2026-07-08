/**
 * Config_App.js
 * Centralized client-side configuration for shared constants like activities and temperature ranges.
 */

const UNIFIED_ACTIVITIES = [
  // 'all' is a special case for rules, not a user-selectable activity for planning.
  { value: 'walk', icon: '🚶', label: 'Walk', planningLabel: 'Walk 🚶', tooltip: '<b>LOW INTENSITY</b><br>Baseline metabolism. Calculations use standard 1x hydration and energy multipliers.' },
  { value: 'hike', icon: '🏔️', label: 'Hike', planningLabel: 'Hiking 🏔️', tooltip: '<b>MEDIUM INTENSITY</b><br>Calculations include a 20% boost to energy and hydration needs based on trail dynamics.' },
  { value: 'run', icon: '🏃', label: 'Run', planningLabel: 'Running 🏃', tooltip: '<b>HIGH INTENSITY</b><br>Accelerated depletion (+50% hydration). Triggers chafe alerts and stricter pet safety thresholds.' },
  { value: 'cycle', icon: '🚴', label: 'Cycle', planningLabel: 'Cycling 🚴', tooltip: '<b>HIGH INTENSITY</b><br>Peak hydration needs. Triggers wind stability alerts and increased convective cooling.' }
];

const UNIFIED_ACTIVITIES_WITH_ALL = [
    { value: 'all', label: 'All Activities', icon: '🌐' },
    ...UNIFIED_ACTIVITIES.map(a => ({ value: a.value, label: `${a.icon} ${a.label}`, icon: a.icon }))
];

const UNIFIED_TEMP_RANGES = [
  { val: 'any', label: 'ANY TEMP (default)', i: '🌡️' },
  { val: 'gt18', label: '>18º', i: '🔥' },
  { val: 'range15_18', label: '15–18°C', i: '☀️' },
  { val: 'range12_15', label: '12–15°C', i: '🍃' },
  { val: 'range8_12', label: '8–12°C', i: '🌤️' },
  { val: 'range5_8', label: '5–8°C', i: '🥶' },
  { val: 'range2_5', label: '2–5°C', i: '❄️' },
  { val: 'range0_2', label: '0–2°C', i: '🧊' },
  { val: 'lt0', label: '<0°C', i: '🏔️' }
];

// Map feature configuration (client-side). Mirrors the MAP_CONFIG block in
// Config.js so the modal has tiles / overlays / routing endpoints in the
// bundled `window.MAP_CONFIG` global. Server-side code keeps using Config.js
// because the build pipeline does NOT inline Config.js (it has GAS-only
// PropertiesService calls). When you change one, mirror the change in the
// other — there's no single source of truth until we move to JSON config.
const MAP_CONFIG = {
  pluginTier: 'pro',
  defaults: {
    zoom: 12,
    minZoom: 2,
    maxZoom: 19,
    tileId: 'osm'
  },
  tiles: [
    {
      id: 'osm',
      name: 'OpenStreetMap',
      url: 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
      maxZoom: 19
    },
    {
      id: 'topo',
      name: 'OpenTopoMap (Hiking)',
      url: 'https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png',
      attribution: 'Map data: &copy; OpenStreetMap, SRTM | Tiles: &copy; <a href="https://opentopomap.org">OpenTopoMap</a> (CC-BY-SA)',
      maxZoom: 17
    },
    {
      id: 'satellite',
      name: 'Esri World Imagery',
      url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
      attribution: 'Tiles &copy; Esri &mdash; Source: Esri, Maxar, Earthstar Geographics',
      maxZoom: 19
    }
  ],
  overlays: [
    { id: 'water',        icon: '💧',  label: 'Water sources',         overpass: '[out:json][timeout:25];(node["natural"="spring"]({{bbox}});node["amenity"="drinking_water"]({{bbox}});way["amenity"="drinking_water"]({{bbox}});node["man_made"="water_well"]({{bbox}}););out body 50;', style: { color: '#3498db', fillColor: '#3498db' } },
    { id: 'dog_friendly', icon: '🐕',  label: 'Dog-friendly areas',    overpass: '[out:json][timeout:25];(node["leisure"="dog_park"]({{bbox}});way["leisure"="dog_park"]({{bbox}});relation["leisure"="dog_park"]({{bbox}});way["leisure"="garden"]["dog"="yes"]({{bbox}}););out body 50;', style: { color: '#e67e22', fillColor: '#e67e22' } },
    { id: 'campgrounds',   icon: '⛺',  label: 'Campgrounds',           overpass: '[out:json][timeout:25];(node["tourism"="camp_site"]({{bbox}});way["tourism"="camp_site"]({{bbox}});relation["tourism"="camp_site"]({{bbox}}););out body 50;', style: { color: '#2ecc71', fillColor: '#2ecc71' } },
    { id: 'viewpoints',   icon: '⛰️',  label: 'Viewpoints',            overpass: '[out:json][timeout:25];(node["tourism"="viewpoint"]({{bbox}});way["tourism"="viewpoint"]({{bbox}}););out body 50;', style: { color: '#9b59b6', fillColor: '#9b59b6' } },
    { id: 'food',         icon: '🍽️',  label: 'Food & cafés',          overpass: '[out:json][timeout:25];(node["amenity"="restaurant"]({{bbox}});way["amenity"="restaurant"]({{bbox}});node["amenity"="cafe"]({{bbox}});way["amenity"="cafe"]({{bbox}});node["amenity"="fast_food"]({{bbox}}););out body 50;', style: { color: '#f1c40f', fillColor: '#f1c40f' } },
    { id: 'toilets',      icon: '🚻',  label: 'Toilets',               overpass: '[out:json][timeout:25];(node["amenity"="toilets"]({{bbox}}););out body 50;', style: { color: '#95a5a6', fillColor: '#95a5a6' } },
    { id: 'parking',      icon: '🅿️',  label: 'Parking',               overpass: '[out:json][timeout:25];(node["amenity"="parking"]({{bbox}});way["amenity"="parking"]({{bbox}}););out body 50;', style: { color: '#7f8c8d', fillColor: '#7f8c8d' } },
    { id: 'emergency',    icon: '🏥',  label: 'Emergency',             overpass: '[out:json][timeout:25];(node["amenity"="hospital"]({{bbox}});way["amenity"="hospital"]({{bbox}});node["amenity"="pharmacy"]({{bbox}});node["amenity"="clinic"]({{bbox}}););out body 50;', style: { color: '#e74c3c', fillColor: '#e74c3c' } },
    { id: 'natural',      icon: '🏞️',  label: 'Peaks & waterfalls',    overpass: '[out:json][timeout:25];(node["natural"="peak"]({{bbox}});node["waterway"="waterfall"]({{bbox}});way["waterway"="waterfall"]({{bbox}}););out body 50;', style: { color: '#16a085', fillColor: '#16a085' } }
  ],
  routing: {
    provider: 'openrouteservice',
    profile: 'foot-hiking',
    endpoint: 'https://api.openrouteservice.org/v2/directions/foot-hiking/geojson',
    apiKeyStorageKey: 'openrouteservice_api_key'
  },
  geocoding: {
    provider: 'nominatim',
    endpoint: 'https://nominatim.openstreetmap.org/search',
    // Note: fetch() in browsers ignores a custom User-Agent header, so this
    // string is informational only — Nominatim will see the browser's UA.
    userAgent: 'TripDialed/1.0'
  }
};

// Returns style object for a given temperature range value
function getTempStyles(val) {
  switch (val) {
    case 'gt18':
      return { bg: 'rgba(230, 126, 34, 0.12)', border: 'rgba(230, 126, 34, 0.4)', text: '#e67e22' };
    case 'range15_18':
      return { bg: 'rgba(241, 196, 15, 0.12)', border: 'rgba(241, 196, 15, 0.4)', text: '#f1c40f' };
    case 'range12_15':
      return { bg: 'rgba(46, 204, 113, 0.15)', border: 'rgba(46, 204, 113, 0.4)', text: '#2ecc71' };
    case 'range8_12':
      return { bg: 'rgba(26, 188, 156, 0.15)', border: 'rgba(26, 188, 156, 0.4)', text: '#1abc9c' };
    case 'range5_8':
      return { bg: 'rgba(52, 152, 219, 0.15)', border: 'rgba(52, 152, 219, 0.4)', text: '#5dade2' };
    case 'range2_5':
      return { bg: 'rgba(139, 92, 246, 0.15)', border: 'rgba(139, 92, 246, 0.4)', text: '#a29bfe' };
    case 'range0_2':
      return { bg: 'rgba(155, 89, 182, 0.15)', border: 'rgba(155, 89, 182, 0.4)', text: '#d284f6' };
    case 'lt0':
      return { bg: 'rgba(76, 29, 149, 0.25)', border: 'rgba(124, 58, 237, 0.5)', text: '#c084fc' };
    default:
      return { bg: 'rgba(255,255,255,0.05)', border: 'rgba(255,255,255,0.2)', text: '#eee' };
  }
}

// Expose to global scope for access in other components and iframes
if (typeof window !== 'undefined') {
  window.UNIFIED_ACTIVITIES = UNIFIED_ACTIVITIES;
  window.UNIFIED_ACTIVITIES_WITH_ALL = UNIFIED_ACTIVITIES_WITH_ALL;
  window.UNIFIED_TEMP_RANGES = UNIFIED_TEMP_RANGES;
  window.getTempStyles = getTempStyles;
  window.MAP_CONFIG = MAP_CONFIG;
}
