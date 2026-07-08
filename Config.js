/**
 * Sleep Mode Constants
 */
const SLEEP_MODE_ULTRALIGHT = 'ultralight';
const SLEEP_MODE_COMFORT = 'comfort';

/**
 * CONFIGURATION: Centralized "Magic Numbers" for easy tuning
 */
const CONFIG = {
  APP_NAME: 'Trip Dialed',
  // Set your primary data source: 'SHEETS' or 'MONGODB'
  DATA_SOURCE: 'MONGODB', // Connect directly to MongoDB Atlas Data API
  // API Configuration (only used if DATA_SOURCE is 'MONGODB')
  get API_CONFIG() {
    let appId = PropertiesService.getScriptProperties().getProperty("MONGODB_API_KEY_public");
    if (appId === "vkdfbfde") {
      console.warn("> [CONFIG] Detected incorrect client app ID 'vkdfbfde'. Correcting to 'gpnpzyda'.");
      try {
        PropertiesService.getScriptProperties().setProperty("MONGODB_API_KEY_public", "gpnpzyda");
      } catch (e) {
        console.error("> [CONFIG] Failed to update script property MONGODB_API_KEY_public: " + e.message);
      }
      appId = "gpnpzyda";
    }
    appId = appId || "gpnpzyda";
    return {
      BASE_URL: `https://data.mongodb-api.com/app/${appId}/endpoint/data/v1`,
      CLUSTER_NAME: "Cluster0",
      DATABASE_NAME: "trip-planner"
    };
  },
  EMAIL: {
    DEV_onboarding: "onboarding@resend.dev",
    DEV_to_email: "atb1983@gmail.com",
    PRODUCTION_onboarding: "onboarding@tripdialed.com"
  },
  // Google Sheet Names (only used if DATA_SOURCE is 'SHEETS')
  SHEETS: {
    CLOTHING: "Clothing & Activities",
    SLEEP: "Sleep System",
    MASTER_GEAR: "Master Gear" // Name of your master gear sheet
  }
};

const APP_URLS = {
  EXTERNAL: {
    GOOGLE_MAPS: "https://www.google.com/maps/search/?api=1&query=",
    OPEN_WEATHER_CITY: "https://openweathermap.org/city/",
    SKY_MAP: "https://theskylive.com/planetarium",
    WIKIPEDIA_QUERY: "https://en.wikipedia.org/w/api.php",
    WIKIPEDIA_PAGE: "https://en.wikipedia.org/?curid=",
    WIKIVOYAGE: "https://en.wikivoyage.org/wiki/Special:Search?search=",
    IP_GEOLOCATION: "https://api.ipgeolocation.io/ipgeo",
    OPEN_AI: "https://api.openai.com/v1/chat/completions"
  },
  ASSETS: {
    WEATHER_RAIN: "https://images.unsplash.com/photo-1515694346937-94d85e41e6f0?auto=format&fit=crop&w=1200&q=80",
    WEATHER_CLEAR: "https://images.unsplash.com/photo-1506744038136-46273834b3fb?auto=format&fit=crop&w=1200&q=80",
    WEATHER_CLOUDS: "https://images.unsplash.com/photo-1534088568595-a066f410bcda?auto=format&fit=crop&w=1200&q=80",
    WEATHER_FOG: "https://images.unsplash.com/photo-1485236715568-ddc5ee6ca227?auto=format&fit=crop&w=1200&q=80",
    WEATHER_DEFAULT: "https://images.unsplash.com/photo-1504608524841-42fe6f032b4b?auto=format&fit=crop&w=1200&q=80"
  }
};

const APP_CONSTANTS = {
  REGEX: {
    EMOJI: /[\u2700-\u27BF]|[\uE000-\uF8FF]|\uD83C[\uDC00-\uDFFF]|\uD83D[\uDC00-\uDFFF]|[\u2011-\u26FF]|\uD83E[\uDD10-\uDDFF]/g,
    HTML: /<[^>]*>?/gm,
    GEAR_MODIFIERS: /\b(ul|ultra-light|ultralight|technical|standard|extra|heavy duty|heavy|light|thin|thick)\b/gi
  },
  DYNAMIC_GEAR_KEYWORDS: ["water", "food", "electrolytes", "sunscreen", "repellent", "tweezers", "bivy", "satellite"],
  OVERNIGHT_ONLY_GEAR: ["Stakes", "Ground Sheet", "Towel", "Toothbrush", "Backpack"],
  MISSION_DEFAULTS: {
    ACTIVITY: "Walking 🚶",
    USER_WEIGHT: 75,
    DOG_WEIGHT: 10,
    TEMP_BUCKET: "gt18"
  },
  WEIGHT_SLIDER_SETTINGS: {
    USER: { MIN: 30, MAX: 150, STEP: 1 },
    DOG: { MIN: 1, MAX: 70, STEP: 0.5 }
  },
  DURATION_MAP: { 'quick': 4, 'day': 14, 'overnight': 32 },
  DURATION_SUB_DESCRIPTIONS: {
    QUICK: '2-4 hours',
    DAY: 'Single day',
    OVERNIGHT: '2 Days / 1 Night'
  },
  INTENSITY_MAP: { 'walk': 1, 'hike': 2, 'run': 3, 'cycling': 3 },
  SYSTEM_QUOTA_BYTES: 512000,
  AVG_ITEM_WEIGHT: 0.380, // kg
  GEAR_WEIGHT_ESTIMATES: {
    "01. Clothing - Layer 1 (Thermal)": {
      "merino": { weight: 0.18, icon: "🐑" },
      "baselayer": { weight: 0.16, icon: "👕" },
      "sun hoodie": { weight: 0.15, icon: "☀️" },
      "uv protection shirt": { weight: 0.15, icon: "☀️" },
    },
    "02. Clothing - Layer 2 (Insulation)": {
      "thermal layer": { weight: 0.25, icon: "👔" },
      "fleece": { weight: 0.3, icon: "🧥" },
      "down jacket": { weight: 0.4, icon: "🧥" },
      "puffy jacket": { weight: 0.4, icon: "🧥" },
    },
    "03. Clothing - Layer 3 (Outer)": {
      "ul windbreaker": { weight: 0.09, icon: "🌬️" },
      "windbreaker": { weight: 0.18, icon: "🌬️" },
      "hardshell jacket": { weight: 0.48, icon: "🛡️" },
      "technical shell jacket": { weight: 0.48, icon: "🛡️" },
      "rain shell": { weight: 0.25, icon: "🧥" },
    },
    "04. Clothing - Bottoms": {
      "shorts": { weight: 0.15, icon: "🩳" },
      "hiking pants": { weight: 0.35, icon: "👖" },
      "leggings": { weight: 0.18, icon: "👖" },
      "rain pants": { weight: 0.2, icon: "☔" },
    },
    "05. Clothing - Extremities": {
      "thick gloves": { weight: 0.12, icon: "🧤" },
      "thin gloves": { weight: 0.03, icon: "🧤" },
      "insulated gloves": { weight: 0.1, icon: "🧤" },
      "gloves": { weight: 0.05, icon: "🧤" },
      "socks": { weight: 0.03, icon: "🧦" },
      "liners (gloves/socks)": { weight: 0.05, icon: "🧤" },
      "insulated socks": { weight: 0.08, icon: "🧦" },
      "beanie": { weight: 0.06, icon: "🧶" },
      "cap": { weight: 0.05, icon: "🧢" },
    },
    "06. Footwear": {
      "hiking shoes": { weight: 0.75, icon: "👟" },
      "trail runners": { weight: 0.6, icon: "👟" },
      "boots": { weight: 1.2, icon: "🥾" },
      "camp shoes": { weight: 0.2, icon: "👡" },
    },
    "07. Essentials - Safety": {
      "repellent": { weight: 0.05, icon: "🦟" },
      "tick tweezers": { weight: 0.01, icon: "🕷️" },
      "sunscreen": { weight: 0.05, icon: "🧴" },
      "first aid kit": { weight: 0.12, icon: "🩹" },
      "emergency bivy": { weight: 0.1, icon: "🆘" },
    },
    "08. Essentials - Electronics": {
      "headlamp": { weight: 0.06, icon: "🔦" },
      "powerbank": { weight: 0.22, icon: "🔋" },
      "charging cables": { weight: 0.04, icon: "🔌" },
      "satellite messenger": { weight: 0.1, icon: "🛰️" },
    },
    "09. Shelter & Sleep": {
      "tent": { weight: 1.5, icon: "⛺" },
      "tarp": { weight: 0.3, icon: "🏕️" },
      "sleeping bag": { weight: 0.8, icon: "🛌" },
      "sleeping pad": { weight: 0.5, icon: "📏" },
      "pillow": { weight: 0.06, icon: "☁️" },
    },
    "10. Packs": {
      "daypack": { weight: 0.35, icon: "👜" },
      "backpack": { weight: 1.2, icon: "🎒" },
      "pack cover": { weight: 0.08, icon: "☔" },
    },
    "11. Hydration & Cooking": {
      "water filter": { weight: 0.09, icon: "💧" },
      "stove": { weight: 0.2, icon: "🔥" },
      "cook pot": { weight: 0.15, icon: "🍳" },
      "spork": { weight: 0.01, icon: "🥄" },
      "water bottle": { weight: 0.04, icon: "🍼" },
    }
  },
  MANUAL_TEMP_BUCKETS: {
    gt18: { label: ">18º", temp: 21 },
    range15_18: { label: "15–18°C", temp: 16 },
    range12_15: { label: "12–15°C", temp: 13 },
    range8_12: { label: "8–12°C", temp: 10 },
    range5_8: { label: "5–8°C", temp: 6 },
    range2_5: { label: "2–5°C", temp: 3 },
    range0_2: { label: "0–2°C", temp: 1 },
    lt0: { label: "<0°C", temp: -1 }
  },
  THRESHOLDS: [
    { max: 0, label: "<0°C" }, { max: 2, label: "0–2°C" }, { max: 5, label: "2–5°C" },
    { max: 8, label: "5–8°C" }, { max: 12, label: "8–12°C" }, { max: 15, label: "12–15°C" },
    { max: 18, label: "15–18°C" },
    { max: 99, label: ">18º" } // Ensure any high temp maps to the top gear tier
  ],
  SCORE_THRESHOLDS: {
    // Intensity
    INTENSITY_PENALTY: 10,

    // Unified Hazard Thresholds (Synced with Severity Logic)
    WIND_ADVISORY: 15,
    WIND_CRITICAL: 30,
    WIND_PENALTY_FACTOR_NORMAL: 1,
    WIND_PENALTY_FACTOR_HIGH: 1.5,

    RAIN_ADVISORY: 20,
    RAIN_CRITICAL: 40,
    RAIN_PENALTY_FACTOR: 3.5, // divisor for rain %

    // Temperature Shift Penalties (Overnight)
    TEMP_SHIFT_THRESHOLD: 8, // °C
    TEMP_SHIFT_PENALTY: 10,
    WIND_SHIFT_THRESHOLD: 20, // km/h
    WIND_SHIFT_PENALTY: 15,

    // Severity Penalties
    SEVERITY_RED_PENALTY: 35,
    SEVERITY_YELLOW_PENALTY: 15,

    // Thermal Thresholds
    THERMAL_CRITICAL_HIGH: 35,
    THERMAL_CRITICAL_LOW: 0,
    THERMAL_FEEL_LOW: -2,
    THERMAL_ADVISORY_LOW: 10,
    THERMAL_ADVISORY_HIGH_NORMAL: 30,
    THERMAL_ADVISORY_HIGH_INTENSITY: 25,

    // UV Penalties
    UVI_HIGH: 8, UVI_EXTREME: 11, UVI_PENALTY_HIGH: 10, UVI_PENALTY_EXTREME: 20,

    // Radiant Heat Penalties
    RADIANT_HEAT_TEMP: 28, // °C
    RADIANT_HEAT_PENALTY: 10,

    // Darkness & Visibility Penalties
    DARK_START_PENALTY: 15,
    OVERNIGHT_DARK_PENALTY: 5,
    LOW_VISIBILITY_PENALTY: 10,
    NO_HEADLAMP_PENALTY: 25,

    // Pack Weight Limits
    PACK_WEIGHT_LIMIT: 7.5, // kg - Threshold for the weight warning color
    UL_TARGET_WEIGHT: 5.0  // kg - The target "Ultralight" goal
  },
  NUTRITION: {
    KCAL_PER_KG: 4000,
    ELECTROLYTE_UNIT_WEIGHT: 0.005 // kg
  },
  HYDRATION_RATES: {
    aerobic: { hWR: 12, dWR: 20, hCR: 12, dCR: 16 }, // Run/Cycle (High output) - Reduced hWR
    standard: { hWR: 9, dWR: 14, hCR: 7.5, dCR: 9.5 }, // Hike
    low: { hWR: 4.5, dWR: 7.5, hCR: 5.5, dCR: 5.5 } // Walk (Revised for safer minimums)
  },
  DOG: {
    WATER_BASE: 40, // ml per kg per day (base)
    REST_WATER: 1.2, // Improved baseline for canine recovery
    REST_CAL: 1.6,   // Revised resting metabolic rate
    ACTIVE_HRS_OVERNIGHT: 10, // 10h movement, 14h rest/camp
    REST_HRS_OVERNIGHT: 14
  },
  WEATHER: {
    CACHE_VERSION: "weather_v9", // Added recentRain to SituationReportView.renderPitchAssistantContent
    CACHE_TTL: 900 // 15 mins
  },
  ASTRO: {
    CACHE_TTL: 43200 // 12 hours
  },
  HUMAN: {
    REST_WATER: 0.9, // Revised to ~1.5L daily baseline at rest for 70kg (1.5L / 24h / 70kg = 0.89 ml/kg/hr)
    REST_CAL: 1.0,   // Revised resting metabolic rate (approx. BMR)
    ACTIVE_HRS_OVERNIGHT: 10,
    REST_HRS_OVERNIGHT: 14
  },
  BASE_GEAR: [
    { name: "🎒 Backpack", weight: 0.85 },
    { name: "📍 Stakes", weight: 0.08 },
    { name: "🕸️ Ground Sheet / Net", weight: 0.15 },
    { name: "🔦 Headlamp", weight: 0.06 },
    { name: "🩹 First Aid Kit", weight: 0.12 },
    { name: "💧 Water Filter", weight: 0.09 },
    { name: "🔋 Powerbank", weight: 0.22 },
    { name: "🧼 Microfiber Towel", weight: 0.04 },
    { name: "🪥 Toothbrush & Paste", weight: 0.03 }
  ],
  get GEAR_CATEGORIES() { return THEME.GEAR_CATEGORIES; },
  get COLORS() {
    return {
      TEXT_MAIN: THEME.SEMANTIC.TEXT_MAIN,
      TEXT_DIM: THEME.SEMANTIC.TEXT_DIM,
      TEXT_MUTE: THEME.SEMANTIC.TEXT_MUTE,
      TEXT_SOFT: THEME.SEMANTIC.TEXT_SOFT,
      BORDER_LIGHT: THEME.SEMANTIC.BORDER_LIGHT,
      BG_GLASS: THEME.SEMANTIC.BG_GLASS,
      HIGHLIGHT_GOLD: THEME.SEMANTIC.HIGHLIGHT
    };
  }
};

const PLUGIN_TIERS = {
  celestial: 'pro',
  lunar: 'pro',
  inspiration: 'pro',
  trends: 'basic',
  insights: 'basic',
  pitch: 'pro',
  sky: 'pro',
  tips: 'basic',
  locations: 'pro',
  packwizard: 'pro',
  mock: 'pro',
  history: 'basic',
  weather: 'basic',
  geolocation: 'basic',
  gearInventory: 'pro',
  logicManager: 'pro',
  adventureTeam: 'pro',
  nutrition: 'basic',
  ultralight: 'basic',
  map: 'pro'
};

/**
 * Map feature configuration. Drives Component_MapView.html and MapService.
 * Tile providers are all key-less + free. Routing uses OpenRouteService's
 * free foot-hiking tier (the user supplies their own free API key in
 * Preferences → API Keys). Overlays come from OpenStreetMap via Overpass.
 */
const MAP_CONFIG = {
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
    {
      id: 'water',
      icon: '💧',
      label: 'Water sources',
      // Overpass QL — [bbox] gets replaced at query time with south,west,north,east.
      // Capped at 50 results so a single bbox never overwhelms the Overpass instance.
      overpass: '[out:json][timeout:25];(node["natural"="spring"]({{bbox}});node["amenity"="drinking_water"]({{bbox}});way["amenity"="drinking_water"]({{bbox}});node["man_made"="water_well"]({{bbox}}););out body 50;',
      style: { color: '#3498db', fillColor: '#3498db', icon: '💧' }
    },
    {
      id: 'dog_friendly',
      icon: '🐕',
      label: 'Dog-friendly areas',
      overpass: '[out:json][timeout:25];(node["leisure"="dog_park"]({{bbox}});way["leisure"="dog_park"]({{bbox}});relation["leisure"="dog_park"]({{bbox}});way["leisure"="garden"]["dog"="yes"]({{bbox}}););out body 50;',
      style: { color: '#e67e22', fillColor: '#e67e22', icon: '🐕' }
    },
    {
      id: 'campgrounds',
      icon: '⛺',
      label: 'Campgrounds',
      overpass: '[out:json][timeout:25];(node["tourism"="camp_site"]({{bbox}});way["tourism"="camp_site"]({{bbox}});relation["tourism"="camp_site"]({{bbox}}););out body 50;',
      style: { color: '#2ecc71', fillColor: '#2ecc71', icon: '⛺' }
    },
    {
      id: 'viewpoints',
      icon: '⛰️',
      label: 'Viewpoints',
      overpass: '[out:json][timeout:25];(node["tourism"="viewpoint"]({{bbox}});way["tourism"="viewpoint"]({{bbox}}););out body 50;',
      style: { color: '#9b59b6', fillColor: '#9b59b6', icon: '⛰️' }
    },
    {
      id: 'food',
      icon: '🍽️',
      label: 'Food & cafés',
      overpass: '[out:json][timeout:25];(node["amenity"="restaurant"]({{bbox}});way["amenity"="restaurant"]({{bbox}});node["amenity"="cafe"]({{bbox}});way["amenity"="cafe"]({{bbox}});node["amenity"="fast_food"]({{bbox}}););out body 50;',
      style: { color: '#f1c40f', fillColor: '#f1c40f', icon: '🍽️' }
    },
    {
      id: 'toilets',
      icon: '🚻',
      label: 'Toilets',
      overpass: '[out:json][timeout:25];(node["amenity"="toilets"]({{bbox}}););out body 50;',
      style: { color: '#95a5a6', fillColor: '#95a5a6', icon: '🚻' }
    },
    {
      id: 'parking',
      icon: '🅿️',
      label: 'Parking',
      overpass: '[out:json][timeout:25];(node["amenity"="parking"]({{bbox}});way["amenity"="parking"]({{bbox}}););out body 50;',
      style: { color: '#7f8c8d', fillColor: '#7f8c8d', icon: '🅿️' }
    },
    {
      id: 'emergency',
      icon: '🏥',
      label: 'Emergency',
      overpass: '[out:json][timeout:25];(node["amenity"="hospital"]({{bbox}});way["amenity"="hospital"]({{bbox}});node["amenity"="pharmacy"]({{bbox}});node["amenity"="clinic"]({{bbox}}););out body 50;',
      style: { color: '#e74c3c', fillColor: '#e74c3c', icon: '🏥' }
    },
    {
      id: 'natural',
      icon: '🏞️',
      label: 'Peaks & waterfalls',
      overpass: '[out:json][timeout:25];(node["natural"="peak"]({{bbox}});node["waterway"="waterfall"]({{bbox}});way["waterway"="waterfall"]({{bbox}}););out body 50;',
      style: { color: '#16a085', fillColor: '#16a085', icon: '🏞️' }
    }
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
    userAgent: 'TripDialed/1.0'
  }
};

function getPluginTiers() {
  return PLUGIN_TIERS;
}

function getMapConfig() {
  return MAP_CONFIG;
}
