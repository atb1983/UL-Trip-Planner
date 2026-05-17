/**
 * Sleep Mode Constants
 */
const SLEEP_MODE_ULTRALIGHT = 'ultralight';
const SLEEP_MODE_COMFORT = 'comfort';

/**
 * CONFIGURATION: Centralized "Magic Numbers" for easy tuning
 */
const CONFIG = {
  // Set your primary data source: 'SHEETS' or 'MONGODB'
  //DATA_SOURCE: 'MONGODB', // Change to 'MONGODB' when your API is ready
  DATA_SOURCE: 'SHEETS', // Change to 'MONGODB' when your API is ready
  // API Configuration (only used if DATA_SOURCE is 'MONGODB')
  API_CONFIG: {
    BASE_URL: "https://your-api-endpoint.com/api/v1", // Replace with your ngrok tunnel or deployed server URL
    AUTH_TOKEN: "your_secure_api_token" // Match this in your Node.js .env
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
    STELLARIUM: "https://stellarium-web.org/skymap",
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
  DURATION_MAP: { 'quick': 4, 'day': 14, 'overnight': 36 },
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
  HYDRATION_RATES: {
    aerobic:  { hWR: 14, dWR: 20, hCR: 12, dCR: 16 }, // Run/Cycle (High output)
    standard: { hWR: 9,  dWR: 14, hCR: 7.5, dCR: 9.5 }, // Hike
    low:      { hWR: 4.5, dWR: 7.5, hCR: 5.5, dCR: 5.5 } // Walk (Revised for safer minimums)
  },
  DOG: {
    WATER_BASE: 40, // ml per kg per day (base)
    REST_WATER: 1.2, // Improved baseline for canine recovery
    REST_CAL: 1.6,   // Revised resting metabolic rate
    ACTIVE_HRS_OVERNIGHT: 10, // 10h movement, 14h rest/camp
    REST_HRS_OVERNIGHT: 14
  },
  WEATHER: {
    CACHE_VERSION: "weather_v9", // Added recentRain to SituationReportView.renderEnvTactics
    CACHE_TTL: 900 // 15 mins
  },
  ASTRO: {
    CACHE_TTL: 43200 // 12 hours
  },
  HUMAN: {
    REST_WATER: 1.4, // Targeted ~1.5L daily baseline at rest for 70kg
    REST_CAL: 1.4,   // Revised resting metabolic rate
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
  GEAR_CATEGORIES: {
    'strategy':    { color: '#f1c40f', alpha: 0.05, label: '💡 Planning' },
    'logistics':   { color: '#e67e22', alpha: 0.05, label: '⚙️ Details' },
    'environment': { color: '#1abc9c', alpha: 0.1, label: '🌍 Environment' },
    'thermal':     { color: '#5dade2', alpha: 0.05, label: '🌡️ Comfort' },
    'navigation':  { color: '#a29bfe', alpha: 0.05, label: '🧭 Navigation' },
    'safety':      { color: '#e74c3c', alpha: 0.05, label: '🩹 Care' },
    'medical':     { color: '#ff7675', alpha: 0.05, label: '⚕️ Medical' },
    'intel':       { color: '#34495e', alpha: 0.05, label: '🧠 Insights' },
    'nutrition':   { color: '#2ecc71', alpha: 0.05, label: '🍎 Nutrition' },
    'base':        { color: '#3498db', alpha: 0.05, label: '⚙️ Base Gear' },
    'other':       { color: '#9b59b6', alpha: 0.05, label: '📦 Other' }
  },
  COLORS: {
    TEXT_MAIN: '#fff',
    TEXT_DIM: 'rgba(255,255,255,0.4)',
    TEXT_MUTE: '#777',
    TEXT_SOFT: '#bdc3c7',
    TEXT_LIGHT_GRAY: '#cbd5e0',
    BORDER_LIGHT: 'rgba(255,255,255,0.05)',
    BG_GLASS: 'rgba(0,0,0,0.25)',
    HIGHLIGHT_GOLD: '#f1c40f'
  },
  SECTIONS_CONFIG: [
    { id: 'weather', title: 'Live Forecast' },
    { id: 'trends', title: 'Environmental Trends' },
    { id: 'tactical-pulse', title: 'Tactical Pulse' },
    { id: 'pitch-assistant', title: 'Camping Guide' },
    { id: 'sky-timeline', title: 'Sky Timeline' },
    { id: 'trip-logic', title: 'Smart Logic' },
    { id: 'advice-tips', title: 'Advice & Tips' }
  ]
};