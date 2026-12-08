/**
 * src/utils/Config.mjs
 * ─────────────────────────────────────────────────────────────────────────
 * Phase 2: GAS-to-Express migration — full ESM conversion of Config.js.
 *
 * The classic-script `Config.js` used `PropertiesService.getScriptProperties()`
 * to read `MONGODB_API_KEY_public` (a GAS Script Property that the legacy
 * deployment stored in the GAS dashboard). In the Node + Express world, that
 * key lives in `process.env` (sourced from `.env` at boot via dotenv).
 *
 * This .mjs is **shim-free**: it never touches `PropertiesService`, the
 * gas-shim, or any other GAS global. It works in BOTH environments:
 *
 *   • Node: reads `process.env.MONGODB_API_KEY_public` directly. If unset,
 *     falls back to the legacy default `'gpnpzyda'` so dev boot still works.
 *   • Browser: never reads API_CONFIG (it has no use for the MongoDB Data
 *     API key — the browser talks to this server, not to MongoDB directly).
 *     The getter is a no-op on the browser side; consumers that need
 *     `CONFIG` for non-API_CONFIG keys (EMAIL, SHEETS, etc.) work fine.
 *
 * Phase 6a §2.3 (P-data break): SCORE_THRESHOLDS + GEAR_WEIGHT_ESTIMATES
 * are no longer mirrored here. The JSON5 fixtures are the single source
 * of truth; consumers route through `config-accessor.mjs` which does the
 * dual-mode read (`window.X` in browser, `server/config-loader.mjs` in
 * Node). The ~100+ other call sites (CONFIG, APP_URLS, PLUGIN_TIERS,
 * MAP_CONFIG, UNIFIED_ACTIVITIES, etc.) keep working unchanged.
 *
 * Browser compat: all the `window.X = X` assignments from the old Config.js
 * are preserved at the bottom of the file, so the ~100+ HTML/JS call sites
 * that read `window.UNIFIED_ACTIVITIES` / `window.MAP_CONFIG` / etc. keep
 * working unchanged.
 */

import { THEME, UNIFIED_GEAR_TAXONOMY } from './Theme.mjs';

// ── env helper (works in both Node and browser) ─────────────────────
//
// On the Node side, `process.env` is provided by Node itself + dotenv.
// On the browser side, `process` is undefined, so we fall through to a
// hard-coded default. The defaults match the legacy `PropertiesService`
// fallback values so a fresh boot with no .env still works.
function readEnv(key, fallback) {
  try {
    if (typeof process !== 'undefined' && process.env && process.env[key]) {
      return process.env[key];
    }
  } catch (_) { /* process can be locked-down in some sandboxes; ignore */ }
  return fallback;
}

// ── Sleep Mode Constants ────────────────────────────────────────────
export const SLEEP_MODE_ULTRALIGHT = 'ultralight';
export const SLEEP_MODE_COMFORT = 'comfort';

// ── CONFIG: Centralized "Magic Numbers" for easy tuning ────────────
//
// `API_CONFIG` is intentionally a plain object (not a getter) on the
// .mjs side: the old Config.js used a getter so it could re-read
// PropertiesService on every access (in case a server admin rotated the
// key without a redeploy). In our world, the key comes from process.env
// which IS mutable (we could write back to it on rotation), so a plain
// object is fine. Rotation in practice is a redeploy anyway.
const MONGODB_APP_ID = readEnv('MONGODB_API_KEY_public', 'gpnpzyda');
if (MONGODB_APP_ID === 'vkdfbfde') {
  console.warn("> [CONFIG] Detected incorrect client app ID 'vkdfbfde'. Correcting to 'gpnpzyda'.");
}

export const CONFIG = {
  APP_NAME: 'Trip Dialed',
  DATA_SOURCE: 'MONGODB',
  API_CONFIG: {
    BASE_URL: `https://data.mongodb-api.com/app/${MONGODB_APP_ID}/endpoint/data/v1`,
    CLUSTER_NAME: 'Cluster0',
    DATABASE_NAME: 'trip-planner'
  },
  EMAIL: {
    DEV_onboarding: 'onboarding@resend.dev',
    DEV_to_email: 'atb1983@gmail.com',
    PRODUCTION_onboarding: 'onboarding@tripdialed.com'
  },
  SHEETS: {
    CLOTHING: 'Clothing & Activities',
    SLEEP: 'Sleep',
    MASTER_GEAR: 'Master Gear'
  }
};

export const APP_URLS = {
  EXTERNAL: {
    GOOGLE_MAPS: 'https://www.google.com/maps/search/?api=1&query=',
    OPEN_WEATHER_CITY: 'https://openweathermap.org/city/',
    SKY_MAP: 'https://theskylive.com/planetarium',
    WIKIPEDIA_QUERY: 'https://en.wikipedia.org/w/api.php',
    WIKIPEDIA_PAGE: 'https://en.wikipedia.org/?curid=',
    WIKIVOYAGE: 'https://en.wikivoyage.org/wiki/Special:Search?search=',
    OPEN_AI: 'https://api.openai.com/v1/chat/completions'
  }
};

export const APP_CONSTANTS = {
  REGEX: {
    EMOJI: /[\u2700-\u27BF]|[\uE000-\uF8FF]|\uD83C[\uDC00-\uDFFF]|\uD83D[\uDC00-\uDFFF]|[\u2011-\u26FF]|\uD83E[\uDD10-\uDDFF]/g,
    HTML: /<[^>]*>?/gm,
    GEAR_MODIFIERS: /\b(ul|ultra-light|ultralight|technical|standard|extra|heavy duty|heavy|light|thin|thick)\b/gi
  },
  DYNAMIC_GEAR_KEYWORDS: ['water', 'food', 'electrolytes', 'sunscreen', 'repellent', 'tweezers', 'bivy', 'satellite'],
  OVERNIGHT_ONLY_GEAR: ['Stakes', 'Ground Sheet', 'Towel', 'Toothbrush', 'Backpack'],
  MISSION_DEFAULTS: {
    ACTIVITY: 'Walking 🚶',
    USER_WEIGHT: 75,
    DOG_WEIGHT: 10,
    TEMP_BUCKET: 'gt18'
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
  MANUAL_TEMP_BUCKETS: {
    gt18: { label: "21°C+", temp: 22 },
    range15_18: { label: "17–20°C", temp: 18 },
    range12_15: { label: "13–16°C", temp: 14 },
    range8_12: { label: "9–12°C", temp: 10 },
    range5_8: { label: "5–8°C", temp: 6 },
    range2_5: { label: "1–4°C", temp: 2 },
    range0_2: { label: "−4–0°C", temp: -2 },
    lt0: { label: "≤−5°C", temp: -1 },
  },
  THRESHOLDS: [
    { max: -4.000001, label: "≤−5°C" },
    { max: 0.999999, label: "−4–0°C" },
    { max: 4.999999, label: "1–4°C" },
    { max: 8.999999, label: "5–8°C" },
    { max: 12.999999, label: "9–12°C" },
    { max: 16.999999, label: "13–16°C" },
    { max: 20.999999, label: "17–20°C" },
    { max: 99, label: "21°C+" }
  ],
  NUTRITION: {
    KCAL_PER_KG: 4000,
    ELECTROLYTE_UNIT_WEIGHT: 0.005 // kg
  },
  HYDRATION_RATES: {
    aerobic: { hWR: 12, dWR: 20, hCR: 12, dCR: 16 },
    standard: { hWR: 9, dWR: 14, hCR: 7.5, dCR: 9.5 },
    low: { hWR: 4.5, dWR: 7.5, hCR: 5.5, dCR: 5.5 }
  },
  DOG: {
    WATER_BASE: 40,
    REST_WATER: 1.2,
    REST_CAL: 1.6,
    ACTIVE_HRS_OVERNIGHT: 10,
    REST_HRS_OVERNIGHT: 14
  },
  WEATHER: {
    CACHE_VERSION: 'weather_v9',
    CACHE_TTL: 21600 // 6 hours
  },
  // Server-side these are fed from the environment (see .env.example) through
  // `readEnv` above. In the browser `process` is undefined, so every value
  // falls back to its default and WeatherNextProvider reports itself disabled —
  // the client copy is deliberately inert. Only IDs and a table/horizon live
  // here; no secret is ever read into this shared config.
  WEATHER_NEXT: {
    PROJECT_ID: readEnv('WEATHER_NEXT_PROJECT_ID', ''),
    DATASET_ID: readEnv('WEATHER_NEXT_DATASET_ID', ''),
    TABLE: readEnv('WEATHER_NEXT_TABLE', 'weathernext_3_0_0_0p1deg'),
    MAX_HOURS: Number(readEnv('WEATHER_NEXT_MAX_HOURS', 120)) || 120,
  },
  ASTRO: {
    CACHE_TTL: 43200 // 12 hours
  },
  HUMAN: {
    REST_WATER: 0.9,
    REST_CAL: 1.0,
    ACTIVE_HRS_OVERNIGHT: 10,
    REST_HRS_OVERNIGHT: 14
  },
  BASE_GEAR: [
    { name: '🎒 Backpack', weight: 0.85 },
    { name: '📍 Stakes', weight: 0.08 },
    { name: '🕸️ Ground Sheet / Net', weight: 0.15 },
    { name: '🔦 Headlamp', weight: 0.06 },
    { name: '🩹 First Aid Kit', weight: 0.12 },
    { name: '💧 Water Filter', weight: 0.09 },
    { name: '🔋 Powerbank', weight: 0.22 },
    { name: '🧼 Microfiber Towel', weight: 0.04 },
    { name: '🪥 Toothbrush & Paste', weight: 0.03 }
  ],
  // The original Config.js had `get GEAR_CATEGORIES()` + `get COLORS()` as
  // getters that read THEME at access time. In ESM, getters on object
  // literals work the same way (they re-evaluate on every access), so the
  // semantics are preserved — a future theme switch still propagates here.
  get GEAR_CATEGORIES() { return THEME.GEAR_CATEGORIES; },
  UNIFIED_GEAR_TAXONOMY,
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

// ── JSON5 SOT loader (dual-mode) ───────────────────────────────────
//
// In the BROWSER, the build script inlines the JSON5 as
// `<script>window.GEAR_WEIGHT_ESTIMATES = {...};</script>` (see
// `server/build-legacy-pipeline.js` + `vite.config.mjs`), and we copy that onto
// APP_CONSTANTS so the existing call sites
// (`APP_CONSTANTS.GEAR_WEIGHT_ESTIMATES`) keep working.
//
// In NODE, we lazily `await import()` the JSON5 loader (which parses
// fixtures/gear-weight-estimates.json5 + fixtures/score-thresholds.json5
// via the shared `config-loader.mjs` helper). The lazy import is wrapped in
// a top-level `await` so the module body resolves before the first
// consumer reads APP_CONSTANTS.GEAR_WEIGHT_ESTIMATES.
//
// `typeof window !== 'undefined'` is the canonical browser-vs-Node
// detector. Classic-script callers and ES-module callers both see the
// same value for `window` (object in browser, undefined in Node), so
// the guard works the same way.
// ── JSON5 SOT access removed (Phase 6a §2.3 / P-data break) ────────
//
// The dual-mode `loadJson5()` helper that previously populated
// APP_CONSTANTS.SCORE_THRESHOLDS + APP_CONSTANTS.GEAR_WEIGHT_ESTIMATES is
// RETIRED. Consumers route through `config-accessor.mjs` which reads
// `window.X` (browser) or `server/config-loader.mjs` (Node) directly.
// Hand-maintaining the mirror here was the P-data drift risk — editing
// the JSON5 fixture required editing a copy of the same data in this file
// too, with no compile/lint check that the two stayed in sync.

// Phase 129 PR-N — boot-log line. Server.js requires the canonical
// .mjs; the browser uses `window.__bootLog` defined inline at the top
// of src/views/index-shell.html <head>. The `typeof` guard is harmless
// for the server (always true → log emitted via the require'd module
// later) and safe for the browser (the inline IIFE runs synchronously
// before Config.mjs's deferred top-level code).
if (typeof globalThis !== 'undefined' && typeof globalThis.__bootLog === 'function') {
  globalThis.__bootLog('CONFIG', 'Loaded APP_CONSTANTS, MAP_CONFIG, PLUGIN_TIERS, UNIFIED_ACTIVITIES');
}

export const PLUGIN_TIERS = {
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
  gearManager: 'basic',
  adventureTeam: 'pro',
  nutrition: 'basic',
  ultralight: 'basic',
  map: 'pro',
  sponsorslideshow: 'basic'
};

export const MAP_CONFIG = {
  pluginTier: 'pro',
  // No `tileId` here: the default basemap is the first entry of `tiles` above,
  // resolved by mapLeaflet.activeTileId() — a second declaration could only
  // disagree with it.
  defaults: {
    zoom: 12,
    minZoom: 2,
    maxZoom: 19
  },
  // The ONE basemap list. Every map surface builds its tile picker from this
  // array through mapLeaflet.tileOptions() — never from a hardcoded id list —
  // so adding a tile here puts it in the picker everywhere, and `label`/`icon`
  // are how it is presented (both optional: an entry with only id/name/url
  // still appears, labelled with its `name`). `name` is the long, attribute-
  // worthy name; `label` is the short picker label. ORDER matters: the FIRST
  // entry is the default basemap (mapLeaflet.activeTileId/createBaseLayer),
  // which is why there is no separate `defaults.tileId` to disagree with it.
  tiles: [
    {
      id: 'osm',
      name: 'OpenStreetMap',
      label: 'Street',
      icon: '🌍',
      url: 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
      maxZoom: 19
    },
    {
      id: 'topo',
      name: 'OpenTopoMap (Hiking)',
      label: 'Topo',
      icon: '⛰️',
      url: 'https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png',
      attribution: 'Map data: &copy; OpenStreetMap, SRTM | Tiles: &copy; <a href="https://opentopomap.org">OpenTopoMap</a> (CC-BY-SA)',
      maxZoom: 17
    },
    {
      id: 'cyclosm',
      name: 'CyclOSM (Bike lanes & trails)',
      label: 'Bike',
      icon: '🚲',
      url: 'https://{s}.tile-cyclosm.openstreetmap.fr/cyclosm/{z}/{x}/{y}.png',
      attribution: 'Map data: &copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors | Style: <a href="https://www.cyclosm.org/">CyclOSM</a> (CC-BY-SA)',
      maxZoom: 18
    },
    {
      id: 'satellite',
      name: 'Esri World Imagery',
      label: 'Satellite',
      icon: '🛰️',
      url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
      attribution: 'Tiles &copy; Esri &mdash; Source: Esri, Maxar, Earthstar Geographics',
      maxZoom: 19
    },
    {
      id: 'terrain',
      name: 'Esri World Hillshade',
      label: 'Terrain',
      icon: '🏔️',
      url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Shaded_Relief/MapServer/tile/{z}/{y}/{x}',
      attribution: 'Tiles &copy; Esri &mdash; Source: Esri, USGS',
      maxZoom: 16
    }
  ],
  routing: {
    provider: 'openrouteservice',
    profile: 'foot-hiking',
    // HeiGIT addresses each service under its own prefix; without
    // /openrouteservice the URL is an nginx 404, not a route.
    endpoint: 'https://api.heigit.org/openrouteservice/v2/directions/foot-hiking/geojson',
    // PR-A3: legacy metadata — the localStorage ORS-key fallback was removed;
    // this constant is retained read-only so old references resolve. Do not
    // revive the localStorage credential store.
    apiKeyStorageKey: 'openrouteservice_api_key'
  },
  geocoding: {
    provider: 'nominatim',
    endpoint: 'https://nominatim.openstreetmap.org/search',
    userAgent: 'TripDialed/1.0'
  }
};

export function getPluginTiers() { return PLUGIN_TIERS; }
export function getMapConfig() { return MAP_CONFIG; }

// ── Browser-only config (merged from Config_App.js) ─────────────────
// ONE activity order across the app: Walk, Hike, Cycling, Running
// (user request). Every surface that lists activities reads this catalog, so
// the order in this array is the order the Preferences grid, the plugin
// manager, the activities config and the import pickers render.
export const UNIFIED_ACTIVITIES = [
  { value: 'walk',  icon: '🚶',  label: 'Walk',  planningLabel: 'Walk 🚶',     tooltip: '<b>LOW INTENSITY</b><br>Baseline metabolism. Calculations use standard 1x hydration and energy multipliers.' },
  { value: 'hike',  icon: '🏔️', label: 'Hike',  planningLabel: 'Hiking 🏔️',  tooltip: '<b>MEDIUM INTENSITY</b><br>Calculations include a 20% boost to energy and hydration needs based on trail dynamics.' },
  { value: 'cycle', icon: '🚴',  label: 'Cycle', planningLabel: 'Cycling 🚴',  tooltip: '<b>HIGH INTENSITY</b><br>Peak hydration needs. Triggers wind stability alerts and increased convective cooling.' },
  { value: 'run',   icon: '🏃',  label: 'Run',   planningLabel: 'Running 🏃',   tooltip: '<b>HIGH INTENSITY</b><br>Accelerated depletion (+50% hydration). Triggers chafe alerts and stricter pet safety thresholds.' }
];

export const UNIFIED_ACTIVITIES_WITH_ALL = [
  { value: 'all', label: 'All Activities', icon: '🌐' },
  ...UNIFIED_ACTIVITIES.map(a => ({ value: a.value, label: `${a.icon} ${a.label}`, icon: a.icon }))
];

export const UNIFIED_TEMP_RANGES = [
  { val: "any", label: "ANY TEMP (default)", i: "🌡️", enabled: true },
  { val: "gt18", label: "21°C+", i: "🔥", enabled: true },
  { val: "range15_18", label: "17–20°C", i: "☀️", enabled: true },
  { val: "range12_15", label: "13–16°C", i: "🍃", enabled: true },
  { val: "range8_12", label: "9–12°C", i: "🌤️", enabled: true },
  { val: "range5_8", label: "5–8°C", i: "🥶", enabled: true },
  { val: "range2_5", label: "1–4°C", i: "❄️", enabled: true },
  { val: "range0_2", label: "−4–0°C", i: "🧊", enabled: true },
  { val: "lt0", label: "≤−5°C", i: "🏔️", enabled: true }
];

// Temperature badge styling. Single source of truth: the canonical GearKit
// TEMPS palette (the SAME grading the Gear Optimizer matrix, the pack's
// picker column and the Add Gear dialog's temp pills use). When the kit is
// loaded (window.GearKit) its band colors win; the flat fallback below only
// serves pre-boot / classic surfaces that ran before the module block.
export function getTempStyles(val) {
  var fallback = {
    'gt18':       { bg: 'rgba(230, 126, 34, 0.12)', border: 'rgba(230, 126, 34, 0.4)', text: '#e67e22' },
    'range15_18': { bg: 'rgba(241, 196, 15, 0.12)', border: 'rgba(241, 196, 15, 0.4)', text: '#f1c40f' },
    'range12_15': { bg: 'rgba(46, 204, 113, 0.15)', border: 'rgba(46, 204, 113, 0.4)', text: '#2ecc71' },
    'range8_12':  { bg: 'rgba(26, 188, 156, 0.15)', border: 'rgba(26, 188, 156, 0.4)', text: '#1abc9c' },
    'range5_8':   { bg: 'rgba(52, 152, 219, 0.15)', border: 'rgba(52, 152, 219, 0.4)', text: '#5dade2' },
    'range2_5':   { bg: 'rgba(139, 92, 246, 0.15)', border: 'rgba(139, 92, 246, 0.4)', text: '#a29bfe' },
    'range0_2':   { bg: 'rgba(155, 89, 182, 0.15)', border: 'rgba(155, 89, 182, 0.4)', text: '#d284f6' },
    'lt0':        { bg: 'rgba(76, 29, 149, 0.25)',  border: 'rgba(124, 58, 237, 0.5)', text: '#c084fc' },
    'any':        { bg: 'rgba(255,255,255,0.05)',  border: 'rgba(255,255,255,0.2)', text: '#eee' }
  };
  try {
    if (typeof window !== 'undefined' && window.GearKit && typeof window.GearKit.normTempKey === 'function' && typeof window.GearKit.tempByKey === 'function') {
      var key = window.GearKit.normTempKey(val);
      if (key === 'any') return fallback['any'];
      var band = window.GearKit.tempByKey(key);
      if (band) {
        return {
          bg: band.color + '1f',
          border: band.color + '66',
          text: band.color
        };
      }
    }
  } catch (_) { /* fall through to the legacy palette */ }
  return fallback[val] || fallback['any'];
}

// ── Browser compat: expose everything on `window` for legacy classic-
// script consumers (the ~100+ HTML/JS call sites that read
// `window.UNIFIED_ACTIVITIES`, `window.MAP_CONFIG`, etc.). No-op in
// Node (no `window` global).
if (typeof window !== 'undefined') {
  window.CONFIG = CONFIG;
  // Canonical gear taxonomy for classic-script consumers
  // (window.CONFIG.UNIFIED_GEAR_TAXONOMY — consumed by GearClosetPanel's
  // subcategory-icon resolution; also reachable as
  // window.APP_CONSTANTS.UNIFIED_GEAR_TAXONOMY). Same object identity:
  // APP_CONSTANTS carries the canonical copy, CONFIG mirrors it so the
  // documented panel contract holds.
  window.CONFIG.UNIFIED_GEAR_TAXONOMY = UNIFIED_GEAR_TAXONOMY;
  window.APP_URLS = APP_URLS;
  window.APP_CONSTANTS = APP_CONSTANTS;
  window.PLUGIN_TIERS = PLUGIN_TIERS;
  window.MAP_CONFIG = MAP_CONFIG;
  window.getPluginTiers = getPluginTiers;
  window.getMapConfig = getMapConfig;
  window.UNIFIED_ACTIVITIES = UNIFIED_ACTIVITIES;
  window.UNIFIED_ACTIVITIES_WITH_ALL = UNIFIED_ACTIVITIES_WITH_ALL;
  window.UNIFIED_TEMP_RANGES = UNIFIED_TEMP_RANGES;
  window.getTempStyles = getTempStyles;
  window.SLEEP_MODE_ULTRALIGHT = SLEEP_MODE_ULTRALIGHT;
  window.SLEEP_MODE_COMFORT = SLEEP_MODE_COMFORT;
}

// Phase 6a §2.3 closeout: the prior TLA-yield that mirrored JSON5 onto
// APP_CONSTANTS is REMOVED. Consumers reach SCORE_THRESHOLDS +
// GEAR_WEIGHT_ESTIMATES via `config-accessor.mjs` (see imports at the top
// of src/services/WeatherProcessingService.mjs / src/services/WarningService.mjs / src/services/MissionPlanner.mjs
// / src/views/SituationReportView.mjs / src/services/LogisticsEvaluator.mjs). The shared-modal
// window.* assignments below stay — they cover the ~100+ other unrelated
// call sites (UNIFIED_ACTIVITIES, MAP_CONFIG, CONFIG, etc.).

