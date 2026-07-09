// ============================================================
// Phase 2: Native compat layer
// ------------------------------------------------------------
// Replaces the 4 highest-frequency GAS-only globals (Utilities,
// Session, CacheService, PropertiesService) with native Node
// implementations. The shim continues to provide HtmlService,
// SpreadsheetApp, UrlFetchApp, and DriveApp for the few remaining
// call sites in this file (see note at the bottom of this block).
//
// This file is server-side-only — it's loaded into the Node VM by
// `server.js` via `vm.runInContext()` and never reaches the browser
// (the HTMLs don't `<script src>` it). So we can use Node built-ins
// like `require('crypto')` freely without a browser-compat shim.
//
// MUST be at the very top of the file: the very first const
// (APP_VERSION) references Utilities and Session, so these const
// declarations must be processed first. If the layer were below
// APP_VERSION, V8 would throw "Cannot access 'Utilities' before
// initialization" because the const shadow is uninitialized when
// the reference at line ~3 runs.
// ============================================================

// ── Utilities: native replacement ──────────────────────────────
const Utilities = {
  DigestAlgorithm: {
    MD5: 'MD5', SHA_1: 'SHA-1', SHA_256: 'SHA-256', SHA_512: 'SHA-512'
  },
  // formatDate(date, _tz, format): supports the yyyy/MM/dd/HH/mm/ss
  // tokens the rest of this file uses. `_tz` is ignored — Node
  // formatting always runs in the process's local timezone, which
  // matches the legacy `Session.getScriptTimeZone()` default of
  // "Europe/Madrid" in the dev environment.
  formatDate(date, _tz, format) {
    const d = (date instanceof Date) ? date : new Date(date);
    const pad = (n) => String(n).padStart(2, '0');
    const tok = {
      'yyyy': d.getFullYear(),
      'MM':   pad(d.getMonth() + 1),
      'dd':   pad(d.getDate()),
      'HH':   pad(d.getHours()),
      'mm':   pad(d.getMinutes()),
      'ss':   pad(d.getSeconds())
    };
    return String(format).replace(/yyyy|MM|dd|HH|mm|ss/g, (m) => tok[m]);
  },
  // computeDigest(algorithm, value): Node crypto fallback. The only
  // caller is SessionService._generateCacheKey() which runs server-
  // side only, so we don't need a browser polyfill.
  computeDigest(algorithm, value) {
    try {
      const algo = String(algorithm).toLowerCase().replace('_', '');
      const hash = require('crypto').createHash(algo);
      hash.update(value);
      return Array.from(new Int8Array(hash.digest()));
    } catch (_) { return []; }
  },
  // parseCsv(csvString): local CSV parser (parity with the legacy
  // shim implementation). Handles quoted fields, escaped quotes,
  // and empty lines per RFC 4180.
  parseCsv(csvString) {
    const rows = [];
    const lines = String(csvString).split(/\r?\n/);
    for (const line of lines) {
      if (line.trim() === '') { rows.push([]); continue; }
      const row = [];
      let inQuote = false, cell = '';
      for (let i = 0; i < line.length; i++) {
        const ch = line[i];
        if (ch === '"') {
          if (inQuote && line[i + 1] === '"') { cell += '"'; i++; }
          else inQuote = !inQuote;
        } else if (ch === ',' && !inQuote) {
          row.push(cell); cell = '';
        } else {
          cell += ch;
        }
      }
      row.push(cell);
      rows.push(row);
    }
    return rows;
  }
};

// ── Session: native replacement ────────────────────────────────
//
// GAS Session.getScriptTimeZone() returned the deployment's
// configured timezone. In the Node + Express world the equivalent
// is `Intl.DateTimeFormat().resolvedOptions().timeZone`, which
// returns the process's local IANA zone. Both return strings like
// "Europe/Madrid" / "UTC" / "America/New_York" — so the return
// value is shape-compatible.
const Session = {
  getScriptTimeZone() {
    try {
      return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
    } catch (_) { return 'UTC'; }
  }
};

// ── CacheService: in-memory Map replacement ────────────────────
//
// The GAS CacheService provided cross-request, per-user caching
// with TTL. The shim implemented this as a per-process Map (also
// not cross-instance — the same in-process store would have
// served the original GAS deployment on a single-instance GAS
// runtime). The native implementation below is byte-equivalent
// to the shim's; the per-process scope is fine because the server
// is a single Node process and the cache is only used as a
// short-lived "stash the last result" hint.
const _appGlobalsCacheStore = new Map();
function _appGlobalsMakeCacheHandle() {
  return {
    get(key) {
      const entry = _appGlobalsCacheStore.get(key);
      if (entry && entry.expiry > Date.now()) return entry.val;
      if (entry) _appGlobalsCacheStore.delete(key);
      return null;
    },
    put(key, val, ttl = 600) {
      _appGlobalsCacheStore.set(key, { val, expiry: Date.now() + (ttl * 1000) });
    },
    removeAll() { _appGlobalsCacheStore.clear(); }
  };
}
const CacheService = {
  getScriptCache: _appGlobalsMakeCacheHandle,
  getUserCache:   _appGlobalsMakeCacheHandle
};

// ── PropertiesService: process.env replacement ─────────────────
//
// Most config keys (MONGODB_API_KEY, LAST_SYNC_TIMESTAMP, etc.)
// are read directly from `process.env` (sourced from `.env` at
// boot via dotenv). The shim's write-through `setProperty` is
// also preserved so the existing `setSyncTimestamp` caller
// continues to work.
//
// The per-user API key paths (OPENWEATHER_KEY, NASA_API_KEY,
// IPGEOLOCATION_KEY) require per-user lookup with a developer
// fallback. The shim's implementation reads `currentUserRef.value`
// (populated by the /api/rpc dispatcher in server.js). The native
// version below mirrors that logic verbatim — it pulls the current
// user from `globalThis.__currentUser` (set by the shim's
// Object.defineProperty getter, which reads from the same
// currentUserRef), then applies the userKeyMap + dev fallback.
//
// This delegation is what makes the native layer a true drop-in
// replacement: validateLocation(), _generateCacheKey(),
// getLastUpdatedTimestamp(), and setSyncTimestamp() all see
// identical behavior to the shim's PropertiesService.
function _appGlobalsNormalizeEnv(raw) {
  let val = (raw == null ? '' : String(raw));
  val = val.trim();
  if (val.endsWith(';')) val = val.slice(0, -1).trim();
  if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
    val = val.slice(1, -1);
  }
  return val;
}
// Per-user API key mapping. Mirrors the shim's userKeyMap exactly:
// the userKeyMap KEY is the GAS Script Property name; the VALUE is
// the per-user apiKeys slot. The /api/rpc dispatcher in server.js
// populates `globalThis.__currentUser.apiKeys` from the User
// document (see server.js's context.currentUser assignment in the
// /api/rpc handler).
const _APP_GLOBALS_USER_KEY_MAP = {
  'OPENWEATHER_KEY': 'openweather',
  'NASA_API_KEY': 'nasa',
  'IPGEOLOCATION_KEY': 'ipgeolocation'
};
const PropertiesService = {
  getScriptProperties() {
    return {
      getProperty(key) {
        // Per-user API key lookup: replicate the shim's logic exactly.
        // Reading `globalThis.__currentUser` works because the shim
        // defines it via Object.defineProperty with a getter that
        // pulls from the same currentUserRef the /api/rpc dispatcher
        // writes to. If the shim hasn't installed the getter (e.g. a
        // future test environment without the shim), we fall back
        // to process.env, which is what the old classic-script
        // behavior was when no request was in flight.
        if (Object.prototype.hasOwnProperty.call(_APP_GLOBALS_USER_KEY_MAP, key)) {
          const user = (typeof globalThis !== 'undefined' && globalThis.__currentUser) || null;
          if (user && !user.isDeveloper && user.apiKeys && user.apiKeys[_APP_GLOBALS_USER_KEY_MAP[key]]) {
            return user.apiKeys[_APP_GLOBALS_USER_KEY_MAP[key]];
          }
          if (user && user.isDeveloper) {
            return _appGlobalsNormalizeEnv(process.env[key]);
          }
          return '';
        }
        // Static config keys: read directly from process.env.
        if (key === 'MONGODB_API_KEY') return process.env.MONGO_URI || '';
        if (typeof process !== 'undefined' && process.env) {
          return _appGlobalsNormalizeEnv(process.env[key]);
        }
        return '';
      },
      setProperty(key, val) {
        if (typeof process !== 'undefined' && process.env) process.env[key] = val;
      },
      deleteProperty(key) {
        if (typeof process !== 'undefined' && process.env) delete process.env[key];
      },
      getKeys() {
        return (typeof process !== 'undefined' && process.env) ? Object.keys(process.env) : [];
      }
    };
  },
  getUserProperties() {
    return {
      getProperty(_k) { return ''; },
      setProperty(_k, _v) { },
      deleteProperty(_k) { }
    };
  }
};

// NOTE: HtmlService, SpreadsheetApp, UrlFetchApp, and DriveApp are
// still sourced from the shim (server/gas-shim.js) for the few
// remaining call sites in this file. The migration is staged:
//   • HtmlService (used in `include()` + getSyncedGearNames)
//     → next pass: replace with `fs.readFileSync` (Node) — the
//     HTML includes are already resolved by renderTemplate() so
//     this is dead code in the production path.
//   • SpreadsheetApp (getSheetUrl, getSyncedGearNames,
//     confirmAndMigrateToMongo, confirmAndClearAllCaches) → next
//     pass: replace with no-op / MongoDB-only equivalents.
//   • UrlFetchApp.fetch (used in validateLocation,
//     globalEnrichLocationMetadata, fetchOSMNearby,
//     fetchWikipediaNearby, fetchGooglePlacesNearby, getWikipedia
//     PageImage, migrateToMongoDB) → next pass: replace with
//     native `fetch` (Node 18+ has it built-in).
//   • DriveApp.getFilesByName (getExcelSyncStatus, importDefault
//     Rules) → next pass: replace with `fs.readFileSync` on the
//     `fixtures/` directory.

/**
 * Application Versioning
 */
const APP_VERSION = "v1.4.0-" + Utilities.formatDate(new Date(), Session.getScriptTimeZone(), "yyyyMMdd.HHmm");

/**
 * Global helper function for templates and scriptlets to include nested files.
 */
function include(filename) {
  return HtmlService.createHtmlOutputFromFile(filename).getContent();
}

/**
 * CommonUtils: Shared utility methods for string processing and HTML manipulation.
 */
const CommonUtils = {
  /**
   * Debounces a function execution.
   */
  debounce(func, wait) {
    let timeout;
    return function (...args) {
      clearTimeout(timeout);
      timeout = setTimeout(() => {
        func.apply(this, args);
      }, wait);
    };
  },

  /**
   * Normalizes a gear name for matching by stripping HTML, emojis, and common modifiers.
   */
  normalizeGearName(s) {
    if (!s) return "";
    return s.toString()
      .replace(APP_CONSTANTS.REGEX.HTML, '')
      .replace(APP_CONSTANTS.REGEX.EMOJI, '')
      .replace(APP_CONSTANTS.REGEX.GEAR_MODIFIERS, '')
      .replace(/\s+/g, ' ') // Collapse extra whitespace
      .trim()
      .toLowerCase();
  },

  stripHtml(s) {
    return s ? s.toString().replace(APP_CONSTANTS.REGEX.HTML, '') : "";
  },

  /**
   * Calculates the approximate distance between two points in km.
   */
  calculateDistance(lat1, lon1, lat2, lon2) {
    if (!lat1 || !lon1 || !lat2 || !lon2) return null;
    const R = 6371; // km
    const dLat = (lat2 - lat1) * Math.PI / 180;
    const dLon = (lon2 - lon1) * Math.PI / 180;
    const a = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
      Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) *
      Math.sin(dLon / 2) * Math.sin(dLon / 2);
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    return R * c;
  },

  stripEmojis(s) {
    return s ? s.toString().replace(APP_CONSTANTS.REGEX.EMOJI, '') : "";
  },

  capitalize(s) {
    return s ? s.charAt(0).toUpperCase() + s.slice(1) : "";
  }
};

/**
 * ServiceRegistry: Manages singletons and lazy initialization of core services.
 */
const ServiceRegistry = {
  _instances: {},

  getGearRepository() {
    if (!this._instances.repo) {
      this._instances.repo = new GearRepository(CONFIG.DATA_SOURCE, CONFIG.API_CONFIG);
    }
    return this._instances.repo;
  },

  getMissionPlanner(settings) {
    if (!this._instances.planner) {
      this._instances.planner = new MissionPlanner(this.getGearRepository(), settings);
    }
    return this._instances.planner;
  },

  getAstroEventsService() {
    if (!this._instances.astroEvents) {
      this._instances.astroEvents = AstroEventsService; // AstroEventsService is a static object
    }
    return this._instances.astroEvents;
  }
};

/**
 * InputValidator: Centralized validation logic for RPC parameters.
 */
const InputValidator = {
  validateMissionParams(params) {
    const { cityInput, lat, lon, weatherMode, userWeight, dogWeight, dogComing, userCount, petCount } = params;

    const isObject = (typeof cityInput === 'object' && cityInput !== null);
    const locName = isObject ? cityInput.name : cityInput;
    let effectiveLat = isObject ? (cityInput.lat ?? lat) : lat;
    let effectiveLon = isObject ? (cityInput.lon ?? lon) : lon;

    const trimmedLoc = (locName || "").trim();

    // Location Validation
    if (weatherMode !== 'manual') {
      const hasCoords = (effectiveLat !== null && effectiveLon !== null);
      if (!trimmedLoc && !hasCoords) throw new Error("Please enter a destination to fetch the forecast.");
      if (trimmedLoc.length < 2 && !hasCoords) throw new Error("Location name is too short. Please enter a valid city or coordinates.");

      // Pre-flight check: If only a name is provided, validate it before proceeding.
      // This catches invalid location names "earlier" in the process.
      if (trimmedLoc && !hasCoords) {
        console.log(`> [VALIDATOR] Pre-flight check for location: "${trimmedLoc}"`);
        const validationResult = validateLocation(trimmedLoc);
        if (!validationResult.success) {
          const suggestions = new OpenWeatherMapProvider().getGeocodingSuggestions(trimmedLoc);
          let suggestionMessage = "";
          if (suggestions && suggestions.length > 0) {
            suggestionMessage = `\n\nDid you mean: ${suggestions.join(' | ')}?`;
          }
          throw new Error(`Location not found: '${trimmedLoc}'. Please check the location name and try again.${suggestionMessage}`);
        }
        // If validation is successful, use the precise coordinates and name.
        params.cityInput = validationResult.name;
        effectiveLat = validationResult.lat;
        effectiveLon = validationResult.lon;
      }
    }

    // Weight Validation
    const { USER, DOG } = APP_CONSTANTS.WEIGHT_SLIDER_SETTINGS;
    const parsedUserWeight = parseFloat(userWeight);
    if (isNaN(parsedUserWeight) || parsedUserWeight < USER.MIN || parsedUserWeight > USER.MAX) {
      throw new Error(`Please select a weight between ${USER.MIN}kg and ${USER.MAX}kg.`);
    }

    const parsedDogWeight = parseFloat(dogWeight);
    if (dogComing) {
      if (isNaN(parsedDogWeight) || parsedDogWeight < DOG.MIN || parsedDogWeight > DOG.MAX) {
        throw new Error(`Please select a partner weight between ${DOG.MIN}kg and ${DOG.MAX}kg.`);
      }
    }

    // Member & Pet Count Validation
    const parsedUserCount = parseInt(userCount) || 1;
    if (parsedUserCount < 1 || parsedUserCount > 10) throw new Error("Group size must be between 1 and 10.");

    let parsedPetCount = parseInt(petCount) || 0;
    if (dogComing && parsedPetCount < 1) parsedPetCount = 1; // Default to 1 if pet participation is toggled
    if (!dogComing) parsedPetCount = 0;
    if (parsedPetCount > 5) throw new Error("Nutrition planning is limited to a maximum of 5 pets.");

    return { ...params, cityInput: params.cityInput || trimmedLoc, lat: effectiveLat, lon: effectiveLon, userCount: parsedUserCount, petCount: parsedPetCount };
  }
};

/**
 * Global helper to resolve a weather emoji using the Processing Service.
 */
function globalGetWeatherEmoji(condition, isNight = false, temp = null) {
  const c = (condition || "").toLowerCase();
  if (c.includes("thunderstorm")) return "⛈️";
  if (c.includes("rain") || c.includes("drizzle")) return "🌧️";
  if (c.includes("snow")) return "❄️";
  if (temp !== null && temp <= 10) return "🧊"; // Prioritize cold visuals over sun
  if (c.includes("clear") || c.includes("sun")) return isNight ? "🌙" : "☀️";
  if (c.includes("cloud")) return "☁️";
  if (c.includes("mist") || c.includes("fog") || c.includes("haze")) return "🌫️";
  return isNight ? "🌙" : "🌡️";
}

/**
 * Server-side helper to generate a consistent weather metric breakdown for tooltips.
 * Maintains parity with the client-side version in Global_UI_Renderers.html.
 *
 * @param {Object} day - The day data object.
 * @param {Object} forecastSummary - The hazard summary object.
 * @returns {string} Combined HTML tooltip content.
 */
function globalWeatherTooltip(day, forecastSummary) {
  let detailedTooltip = "";
  if (day) {
    const dayCondition = day.peak?.condition || "Clear";
    const highVal = Math.round(parseFloat(day.peak?.temp || 0));
    const lowVal = Math.round(parseFloat(day.cold?.temp || highVal));
    const windVal = parseInt(day.peak?.wind || 0);
    const rainVal = parseInt(day.peak?.rain || 0);
    const humVal = parseInt(day.peak?.humidity || 0);
    const feel = day.peak?.feel || "--";

    detailedTooltip = `<div style="font-weight: 800; border-bottom: 1px solid rgba(255,255,255,0.1); padding-bottom: 5px; margin-bottom: 8px; display: flex; justify-content: space-between;">` +
      `<span>${day.weekday} ${day.dateLabel}</span>` +
      `<span>${dayCondition}</span>` +
      `</div>` +
      `<div style="display: grid; grid-template-columns: 1fr 1fr; gap: 8px; font-size: 11px;">` +
      `<div style="display: flex; align-items: center; gap: 4px;"><span style="filter: drop-shadow(0 0 2px ${THEME.VISUALIZATION.TEMP.HOT}88);">🌡️</span> High: <b>${highVal}°C</b></div>` +
      `<div style="display: flex; align-items: center; gap: 4px;"><span style="filter: drop-shadow(0 0 2px ${THEME.VISUALIZATION.TEMP.COLD}88);">🧊</span> Low: <b>${lowVal}°C</b></div>` +
      `<div style="display: flex; align-items: center; gap: 4px;"><span style="filter: drop-shadow(0 0 2px ${THEME.VISUALIZATION.WIND.MOD}88);">💨</span> Wind: <b>${windVal}km/h</b></div>` +
      `<div style="display: flex; align-items: center; gap: 4px;"><span style="filter: drop-shadow(0 0 2px ${THEME.VISUALIZATION.RAIN.LOW}88);">🌧️</span> Rain: <b>${rainVal}%</b></div>` +
      `<div style="display: flex; align-items: center; gap: 4px;"><span style="filter: drop-shadow(0 0 2px ${THEME.PALETTE.PURPLE_SOFT}88);">💧</span> Humid: <b>${humVal}%</b></div>` +
      `<div style="display: flex; align-items: center; gap: 4px;"><span style="filter: drop-shadow(0 0 2px ${THEME.PALETTE.BLUE_SKY}88);">✨</span> Feel: <b>${feel}</b></div>` +
      `</div>`;
  }
  return detailedTooltip + (forecastSummary?.tooltipSection || "");
}

/**
 * Global helper to render a fully contextual weather icon with overlays, tooltips, and animations.
 * Primarily used in the Situation Report dashboard.
 */
function globalRenderWeatherIconForPlan(condition, isNight, size = '36px', temp = null, extraStyles = "", isCountdown = false, extraClasses = "", tooltipHtml = "") {
  // Proxies to the View component which handles the actual HTML construction
  return SituationReportView.renderWeatherIcon(condition, isNight, size, temp, extraStyles, isCountdown, "", extraClasses, tooltipHtml);
}

/**
 * Global helper to render a weather icon with an optional night moon overlay.
 */
function globalRenderWeatherIconWithOverlay(icon, isNight, size, extraStyles = "") {
  return SituationReportView.renderWeatherIconWithOverlay(icon, isNight, size, extraStyles);
}

/**
 * AppGlobals: RPC Entry points, Error Handling, and Session Management
 */
const ErrorHandler = {
  format(e) {
    const stack = e.stack || "";
    const match = stack.match(/at\s+(?:[^\s]+\s+)?\(?([^:\s]+):(\d+)/);
    // Ensure fileName is always a string, even if undefined
    // This prevents issues with `fileName.includes` later if match is null
    let fileName = (e.fileName || (match && match[1]) || "macros").toString();
    const lineNumber = e.lineNumber || (match ? match[2] : "Unknown");
    if (fileName && !fileName.includes('.')) fileName += ".gs";
    return {
      error: e.message || e.toString(),
      stack: stack, fileName: fileName, lineNumber: lineNumber,
      snippet: "// Source lookup unavailable in refactored build."
    };
  }
};

const SessionService = {
  MAX_RECENT_LOCATIONS: 5, // Define a constant for max recent locations

  saveParams(params) {
    // Server-side persistence disabled.
    // Params are managed via client-side globalPreferenceManager.
  },

  /**
   * Persists the planned mission result to the user's high-speed cache.
   * Includes the gear sync timestamp in the key to ensure data integrity.
   */
  saveResult(params, result) {
    try {
      const cache = CacheService.getUserCache();
      const key = this._generateCacheKey(params);
      const data = JSON.stringify(result);

      // CacheService limit is 100KB per entry.
      if (data.length < 100000) {
        cache.put(key, data, 21600); // Cache for 6 hours
        console.log(`> [CACHE] Plan stored. Key: ${key.substring(0, 15)}... Size: ${(data.length / 1024).toFixed(2)}KB`);
      } else {
        console.warn("> [CACHE] Result too large for server-side cache. Skipping.");
      }
    } catch (e) {
      console.error("> [CACHE] Save failed:", e.message);
    }
  },

  /**
   * Attempts to retrieve a cached plan for the specific configuration.
   */
  getResult(params) {
    try {
      const cache = CacheService.getUserCache();
      const key = this._generateCacheKey(params);
      const cached = cache.get(key);
      if (cached) {
        console.log(`> [CACHE] Hit! Serving cached plan for ${params.cityInput} (${params.sleepMode})`);
        return JSON.parse(cached);
      }
    } catch (e) {
      console.error("> [CACHE] Retrieval error:", e.message);
    }
    return null;
  },

  /**
   * Retrieves the list of recently used locations.
   */
  getRecentLocations() {
    return []; // Handled client-side via globalPreferenceManager.KEYS.LOCATION_HISTORY
  },
  _generateCacheKey(p) {
    const syncTs = PropertiesService.getScriptProperties().getProperty("LAST_SYNC_TIMESTAMP") || "0";
    const rawKey = `${p.activity}_${p.cityInput}_${p.weatherMode}_${p.sleepMode}_${p.duration}_${p.startDate}_${p.mockScenario}_${p.customStartTs || 0}_${p.customDurationHours || 0}_${syncTs}`;
    // Generate a deterministic MD5 hash to ensure key length < 250 characters
    const signature = Utilities.computeDigest(Utilities.DigestAlgorithm.MD5, rawKey);
    return "PLAN_" + signature.map(byte => (byte < 0 ? byte + 256 : byte).toString(16).padStart(2, '0')).join('');
  },

  setLocked(isLocked) { /* State managed client-side in globalPreferenceManager */ },
  getLocked() { return false; }, // Managed client-side
  getDeployedAt() { return ''; }, // Managed client-side

  clear() {
    clearLastResult();
  }
};

const PackingService = {
  getPackedMap() {
    return {}; // Packed state is passed from client in params.clientPackedState
  },
  setPackedMap(map) {
    // No-op: client manages packed state
  },
  getPackedItems() { return []; },
  /**
   * Sanity Check: Removes items from the packed list that no longer exist
   */
  runSanityCheck() {
    try {
      const repo = ServiceRegistry.getGearRepository();
      const libraryNames = repo.getSyncedGearNames();
      const baseNames = (typeof APP_CONSTANTS !== 'undefined' && APP_CONSTANTS.BASE_GEAR) ? APP_CONSTANTS.BASE_GEAR.map(g => g.name) : [];

      const validNormNames = [...libraryNames, ...baseNames].map(n => CommonUtils.normalizeGearName(n));
      const packed = this.getPackedItems();

      const cleaned = packed.filter(itemName => {
        const norm = CommonUtils.normalizeGearName(itemName);
        return validNormNames.includes(norm) || APP_CONSTANTS.DYNAMIC_GEAR_KEYWORDS.some(k => norm.includes(k));
      });

      if (packed.length !== cleaned.length) this.setPackedItems(cleaned);
    } catch (e) { console.error("Sanity check failed: " + e.message); }
  }
};


/**
 * Main RPC bridge called from Dialog.html
 */
function getGearData(params) {
  try {
    const forceRefresh = params.forceRefresh || false;

    if (params.customStartTs || params.customDurationHours) {
      console.log(`> [RPC] Custom Window Detected: StartTs=${params.customStartTs}, Duration=${params.customDurationHours}h.`);
    }

    console.log(`> [RPC] Trip Planning: Loc="${params.cityInput}", Act="${params.activity}", Mode="${params.weatherMode}", Duration="${params.duration}"`);
    const forceDueToUnlock = false; // Logic moved to client process()

    if (forceRefresh) {
      console.log("> [RPC] Force refresh requested. Clearing Trip Lock...");
      SessionService.setLocked(false);
    }

    // Map client-side field names to internal MissionPlanner keys
    if (params.clientAnswers && !params.answers) params.answers = params.clientAnswers;

    // Perform validation and normalization
    params = InputValidator.validateMissionParams(params);

    if (!forceRefresh && !forceDueToUnlock) {
      const cachedResult = SessionService.getResult(params);
      if (cachedResult) {
        cachedResult.isNewTrip = false;
        return cachedResult;
      }
    }

    // Mark as new trip so the planner and presenter can trigger initialization logic
    params.isNewTrip = true;

    // Use client-provided settings and overrides
    const planner = new MissionPlanner(ServiceRegistry.getGearRepository(), params.clientSettings);
    const result = planner.plan(params, forceRefresh || forceDueToUnlock);

    if (forceDueToUnlock) {
      result.weatherRefreshedOnUnlock = true;
    }

    // Mark this as a new trip since no cached result was found.
    result.isNewTrip = true;

    // Add forecastSummary, daySummary, and daylightRemaining to weather object as requested
    if (result.weather && result.briefing) {
      result.weather.forecastSummary = result.briefing.forecastSummary;
      result.weather.daySummary = result.briefing.daySummary;
      result.weather.daylightRemaining = result.briefing.daylightRemaining;

      // Include isNight flag directly in the weather object for self-contained rendering
      const w = result.weather;
      result.weather.isNight = (w.dt < (w.sunriseRaw || 0) || w.dt > (w.sunsetRaw || 0));
    }

    // Store in cache for future rapid access
    SessionService.saveResult(params, result);

    // Also save to the database for persistent history
    try {
      JournalService.saveLog({ ...params, ...result, isHistory: true });
    } catch (e) {
      console.error("> [HISTORY] Failed to save mission to database:", e.message);
    }

    return result;
  } catch (e) {
    return ErrorHandler.format(e);
  }
}

/**
 * RPC to fetch astronomical events for the UI.
 */
function getAstroEventsData(location = null, mode = null, forceRefresh = false) {
  return AstroEventsPresenter.getForecast(location, mode, forceRefresh);
}

/**
 * RPC to fetch all configuration metadata required for the Mission Setup UI.
 * Consolidates start dates and context-aware durations in one trip.
 */
function getMissionSetupMetadata(startIdx = "0") {
  return {
    startDates: MissionWindowService.START_DATE_OPTIONS,
    durations: MissionWindowService.getAvailableDurationOptions(startIdx)
  };
}

/**
 * RPC to fetch available duration options based on start date.
 * Ensures UI labels ("Rest of Day" vs "Full Day") stay in sync.
 */
function getAvailableDurationOptions(startIdx) {
  return MissionWindowService.getAvailableDurationOptions(startIdx);
}

/**
 * RPC to fetch lunar phase data for the UI.
 */
function getLunarForecastData(location = null, mode = null) {
  return LunarPhasePresenter.getLunarForecastData(location, mode);
}

/**
 * RPC to toggle the packed status of a gear item.
 */
function toggleItemPacked(itemName, isPacked) {
  try {
    const packedMap = PackingService.getPackedMap();
    if (isPacked) packedMap[itemName] = true;
    else delete packedMap[itemName];
    PackingService.setPackedMap(packedMap);
    return { success: true, itemName, isPacked };
  } catch (e) { return ErrorHandler.format(e); }
}

/**
 * RPC to clear all packed items.
 */
function clearChecklistState() {
  PackingService.setPackedMap({});
  return true;
}

/**
 * RPC to toggle the packed status of multiple gear items at once.
 */
function toggleMultipleItemsPacked(itemNames, isPacked) {
  try {
    const packedMap = PackingService.getPackedMap();
    itemNames.forEach(name => {
      if (isPacked) packedMap[name] = true;
      else delete packedMap[name];
    });
    PackingService.setPackedMap(packedMap);
    return { success: true, count: itemNames.length, isPacked };
  } catch (e) { return ErrorHandler.format(e); }
}

/**
 * Sanity Check: Removes items from the packed list that no longer exist
 * in the user's library, base gear, or valid dynamic categories (nutrition/safety).
 */
function runPackingSanityCheck() {
  PackingService.runSanityCheck();
}

async function getLastMissionState() {
  // Mission parameters are managed via client-side globalPreferenceManager.
  let lastParams = null;
  let notification = null;

  try {
    lastParams = await JournalService.getLogs(true); // Get the most recent mission
  } catch(e) {
    console.warn("> [HISTORY] Failed to retrieve last mission state from DB:", e.message);
  }

  // Intelligence: Re-anchor the draft to the current clock
  if (lastParams && lastParams.originalToday) {
    const originalIdx = lastParams.startDate;
    const reanchoredIdx = MissionWindowService.reanchorStart(lastParams.startDate, lastParams.originalToday);

    if (reanchoredIdx === null) {
      console.log("> [SESSION] Past trip detected. Wiping stale draft.");
      lastParams = null;
    } else if (lastParams.startDate !== 'custom') {
      if (reanchoredIdx !== originalIdx) {
        const shift = parseInt(originalIdx) - parseInt(reanchoredIdx);
        const dayWord = shift === 1 ? 'day' : 'days';
        const newLabel = MissionWindowService.START_DATE_OPTIONS[parseInt(reanchoredIdx)]?.label || "Today";

        notification = {
          type: 'info',
          message: `Your draft has been updated: Start day is now <b>${newLabel}</b>.`,
          reason: `We've shifted your trip forward by ${shift} ${dayWord} to match the current date.`
        };
      }
      lastParams.startDate = reanchoredIdx;
    } else {
      console.log("> [SESSION] Manual window detected. Skipping chronological re-anchoring.");
    }
  }

  // Attempt to recover the last calculated result from the server cache.
  // This is essential for server-side dialogs (Astro/Lunar) to access location data.
  let lastResult = null;
  if (lastParams) {
    lastResult = SessionService.getResult(lastParams);
  }

  // Resolve the default activity: prefer the first item in the synced library
  // to ensure the UI can correctly highlight a valid option after a reset.
  let defaultActivity = APP_CONSTANTS.MISSION_DEFAULTS.ACTIVITY;
  try {
    const syncedNames = getSyncedGearNames();
    if (syncedNames.length > 0) defaultActivity = syncedNames[0];
  } catch (e) { console.warn("Default activity resolution failed:", e.message); }

  // Default setup for a fresh start: Walking selected, Solo highlighted
  const defaults = {
    activity: defaultActivity,
    manualTemp: APP_CONSTANTS.MISSION_DEFAULTS.TEMP_BUCKET,
    cityInput: "",
    weatherMode: "live",
    sleepMode: SLEEP_MODE_COMFORT,
    duration: "day",
    dogComing: false, // Ensures "Solo" is selected
    userWeight: APP_CONSTANTS.MISSION_DEFAULTS.USER_WEIGHT,
    dogWeight: APP_CONSTANTS.MISSION_DEFAULTS.DOG_WEIGHT,
    startDate: "0",
    customStartTs: null,
    customDurationHours: null,
    mockScenario: "clear"
  };

  // Prepare trip inspiration for the initial dashboard screen
  let inspirationHtml = "";

  return {
    params: lastParams || defaults,
    result: lastResult,
    isLocked: SessionService.getLocked(),
    deployedAt: SessionService.getDeployedAt(),
    inspirationHtml: inspirationHtml,
    notification: notification,
    // Metadata to drive the Step 3 UI
    startDateOptions: MissionWindowService.START_DATE_OPTIONS
  };
}

/**
 * RPC Bridge: Renders a trip inspiration card for the client.
 */
function globalRenderInspirationCard(choice) {
  return InspirationComponent.render(choice);
}

/**
 * Updates the mission lock state and flags potential staleness on unlock.
 */
function setMissionLockState(isLocked) {
  // Lock state is now managed client-side.
  SessionService.setLocked(isLocked);
  return true;
}

function clearTripState() { SessionService.clear(); }

function clearLastResult() {
  // No-op: Results are managed via client-side cache and local preference manager.
}

/**
 * Clears session state and re-opens the main gear dialog.
 */
function resetAppAndReloadDialog() {
  clearTripState();
  showGearDialog();
}

function getTripDayLabel(idx) {
  const opt = MissionWindowService.START_DATE_OPTIONS[idx] || { label: "FUTURE", icon: "🗓️" };
  return { icon: opt.icon, name: opt.label, color: THEME.PALETTE.GRAY_DIM };
}

function verifyOpenWeatherKey() {
  return WeatherCoordinator.verifyOpenWeatherKey();
}

/**
 * RPC to fetch the user's approximate location via IP.
 */
function getIpLocation() {
  return WeatherCoordinator.getIpLocation();
}

function renderPitchAssistantContent(moonPhase, windDeg, isOvernight, windSpeed, temp, humidity, month, moonrise, moonset, rain, recentRain) {
  return WeatherCoordinator.renderPitchAssistantContent(moonPhase, windDeg, isOvernight, windSpeed, temp, humidity, month, moonrise, moonset, rain, recentRain);
}

function getSheetUrl() {
  const ss = SpreadsheetApp.getActiveSpreadsheet(); // Always uses SpreadsheetApp for this
  const sheet = ss.getSheetByName(CONFIG.SHEETS.CLOTHING); // Uses new CONFIG.SHEETS
  return ss.getUrl() + "#gid=" + (sheet ? sheet.getSheetId() : "");
}

function getLocationLabel(cityInput) {
  if (typeof cityInput === "string") return cityInput || "Custom Location";
  return "Custom Location";
}

/**
 * Returns the last successful sync timestamp stored in Script Properties.
 */
function getLastUpdatedTimestamp() {
  return PropertiesService.getScriptProperties().getProperty("LAST_SYNC_TIMESTAMP") || "Never";
}

/**
 * RPC to check the status of the remote Excel fallback file.
 */
function getExcelSyncStatus() {
  try {
    const clothingFiles = DriveApp.getFilesByName("UL Hiking System - Clothing & Activities.csv");
    const sleepFiles = DriveApp.getFilesByName("UL Hiking System - Sleep System.csv");
    if (clothingFiles.hasNext() && sleepFiles.hasNext()) {
      const clothingFile = clothingFiles.next();
      const sleepFile = sleepFiles.next();
      const cDate = clothingFile.getLastUpdated();
      const sDate = sleepFile.getLastUpdated();
      const latest = cDate > sDate ? cDate : sDate;
      const date = Utilities.formatDate(latest, Session.getScriptTimeZone(), "yyyy-MM-dd HH:mm");
      return { exists: true, date: date, name: "CSV Fallback Files" };
    }
    return { exists: false, date: null };
  } catch (e) {
    return { exists: false, error: e.message };
  }
}

/**
 * Fallback RPC: Imports data from the CSV file in Drive if sheets are missing.
 */
function importFromExcelFallback() {
  // This feature has been disabled as per user request.
  // The system now relies solely on the database as the source of truth for gear.
  console.warn("> [FALLBACK] CSV fallback import is disabled.");
  const err = new Error("CSV fallback import is no longer supported. Please manage gear data directly in the database.");
  return ErrorHandler.format(err);
}

/**
 * RPC to get progress of the import process.
 */
function getImportProgress() {
  try {
    const cache = CacheService.getScriptCache();
    const status = cache.get('IMPORT_PROGRESS_STATUS');
    return status ? JSON.parse(status) : { percent: 0, message: 'Waiting to start...' };
  } catch (e) {
    return { percent: -1, error: e.message };
  }
}

/**
 * Updates the sync timestamp property with the current time.
 */
function setSyncTimestamp() {
  const now = new Date();
  const formatted = Utilities.formatDate(now, Session.getScriptTimeZone(), "yyyy-MM-dd HH:mm");
  PropertiesService.getScriptProperties().setProperty("LAST_SYNC_TIMESTAMP", formatted);
}

/**
 * RPC to calculate PropertiesService usage for the current user.
 */
function getStorageUsage() {
  try {
    let bytes = 0; // User properties are no longer used.
    // Total quota for UserProperties is generally 500KB.
    const totalQuota = APP_CONSTANTS.SYSTEM_QUOTA_BYTES;
    const percent = Math.min(100, (bytes / totalQuota) * 100).toFixed(1);
    return { bytes, percent, totalQuota };
  } catch (e) {
    return { bytes: 0, percent: "0.0", error: e.message };
  }
}

/**
 * Emergency Reset: Clears Script Cache and User Properties.
 * Use this if you see "TypeError" or "Server Error" after code updates.
 * This function performs a "HARD" reset, wiping all user-specific data.
 */
function clearAllCaches() {
  try {
    // Clear caches
    try {
      CacheService.getScriptCache().removeAll();
      console.log("> [SYSTEM] Script Cache cleared.");
    } catch (cacheError) {
      console.warn("> [SYSTEM] Failed to clear Script Cache:", cacheError.message);
    }
    try {
      CacheService.getUserCache().removeAll();
      console.log("> [SYSTEM] User Cache cleared.");
    } catch (cacheError) {
      console.warn("> [SYSTEM] Failed to clear User Cache:", cacheError.message);
    }

    // Clear SCRIPT properties selectively (preserve API keys)
    const scriptProps = PropertiesService.getScriptProperties();
    const keys = scriptProps.getKeys();

    keys.forEach(key => {
      if (key !== "OPENWEATHER_KEY" && key !== "NASA_API_KEY" && key !== "IPGEOLOCATION_KEY" && key !== "MONGO_URI" && key !== "MONGODB_CONNECTION_URL" && key !== "MONGODB_API_KEY_public") { // preserve important keys
        scriptProps.deleteProperty(key);
      }
    });

    console.log("> [SYSTEM] Full Factory Reset completed successfully.");
    return { success: true, message: "All mission data, locations, and preferences have been purged." };

  } catch (e) {
    console.error("> [SYSTEM] Reset failed: " + e.message);
    throw e;
  }
}

/**
 * Soft Cache Clear: Clears only the CacheService (script and user caches).
 * This is intended for scenarios like new version detection to ensure fresh data
 * without affecting user properties or preferences.
 */
function clearSoftCaches() {
  try {
    // Clear caches
    try {
      CacheService.getScriptCache().removeAll();
      console.log("> [SYSTEM] Script Cache (soft) cleared.");
    } catch (cacheError) {
      console.warn("> [SYSTEM] Failed to clear Script Cache (soft):", cacheError.message);
    }
    try {
      CacheService.getUserCache().removeAll();
      console.log("> [SYSTEM] User Cache (soft) cleared.");
    } catch (cacheError) {
      console.warn("> [SYSTEM] Failed to clear User Cache (soft):", cacheError.message);
    }
    console.log("> [SYSTEM] Soft cache clear complete.");
    return { success: true };
  } catch (e) {
    console.error("> [SYSTEM] Soft cache clear failed: " + e.message);
    throw e;
  }
}
/**
 * Spreadsheet Menu Wrapper: Shows confirmation and storage usage before clearing.
 */
function confirmAndClearAllCaches() {
  const ui = SpreadsheetApp.getUi();
  const usage = getStorageUsage();

  // Format bytes for display
  const sizeStr = usage.bytes > 1024
    ? (usage.bytes / 1024).toFixed(2) + " KB"
    : usage.bytes + " bytes";

  const msg = `This will clear all temporary mission data, cached weather, and system flags.\n\n` +
    `Current User Storage Usage: ${sizeStr} (${usage.percent}% of quota)\n\n` +
    `Do you want to proceed with the factory reset?`;

  const response = ui.alert('🧹 Confirm Factory Reset', msg, ui.ButtonSet.YES_NO);

  if (response === ui.Button.YES) {
    const result = clearAllCaches();
    if (result.success) {
      ui.alert('✅ Reset Successful', result.message, ui.ButtonSet.OK);
    } else {
      ui.alert('❌ Reset Failed', result.error || "An unknown error occurred.", ui.ButtonSet.OK);
    }
  }
}

/**
 * Saves a map of item keywords/names to specific weights (kg).
 * @param {Object} overrides - e.g. { "Socks": 0.045, "Hardshell": 0.520 }
 */
function saveWeightOverrides(overrides) { /* Managed Client-side */ }

function getWeightOverrides() {
  // Weight overrides are managed client-side and passed via RPC.
  return {};
}

/**
 * Deletes all custom weight overrides.
 */
function resetWeightOverrides() {
  // Managed Client-side.
}

/**
 * Updated to support weight, consumable, and worn status.
 */
function updateSingleWeightOverride(name, weight, isConsumable, isWorn, category) {
  const overrides = getWeightOverrides();
  // Clean name to remove icons for consistent mapping in User Properties
  const cleanKey = name.replace(APP_CONSTANTS.REGEX.EMOJI, '').trim();
  // update logic removed, client sends full overrides object in RPC
}

/**
function saveUserSettings(settings) { /* Managed Client-side */
function getUserSettings() { return { ulTarget: 5.0 }; }

/**
 * Combined save function to reduce RPC round-trips.
 */
function saveAllGearSettings(overrides, userSettings) {
  saveWeightOverrides(overrides);
  saveUserSettings(userSettings);
  return true;
}

/**
 * Returns a list of all unique gear names from the user's Master Gear sheet.
 */
function getAllGearItems() {
  const repo = ServiceRegistry.getGearRepository();
  const masterGear = repo.getMasterGearValues(); // Now uses the configured data source
  if (!masterGear || masterGear.length < 2) return [];

  const names = new Set();
  masterGear.slice(1).forEach(row => {
    if (row[0]) names.add(row[0].toString().trim());
  });
  return Array.from(names).sort();
}

/**
 * Returns full objects for all gear items in the user's Master Gear sheet.
 */
function getGearLibraryFull() {
  try {
    return ServiceRegistry.getGearRepository().getGearLibraryFull();
  } catch (e) {
    console.error("Failed to fetch rich gear library:", e.message);
    return ErrorHandler.format(e);
  }
}

/**
 * Appends a custom item to the user's Master Gear sheet for future trips.
 */
function saveCustomItemToLibrary(item) {
  try {
    return ServiceRegistry.getGearRepository().saveCustomItem(item);
  } catch (e) {
    console.error("Library sync failed: " + e.message);
    return false;
  }
}

/**
 * CLOTHING LOGIC OVERRIDES
 * Maps {Activity}_{TempBucket}_{Loadout} to a specific gear string.
 */
function updateGearOverride(section, ruleKey, gearObject) {
  // Persistence moved to browser localStorage per policy.
  return true;
}

function resetGearOverride(section, ruleKey) {
  // Persistence moved to browser localStorage per policy.
}

function deleteLogicRule(section, key) {
  try {
    const repo = ServiceRegistry.getGearRepository();
    const sheetName = section === 'sleep' ? CONFIG.SHEETS.SLEEP : CONFIG.SHEETS.CLOTHING;
    const values = repo._getValues(sheetName);
    if (!values || values.length < 2) throw new Error("Cannot delete rule: the " + section + " rules table is empty.");

    let headerRowIdx = 0;
    if (section === 'sleep') {
      headerRowIdx = values.findIndex(row => row && row[0] && row[0].toString().toLowerCase().includes("min temp"));
      if (headerRowIdx === -1) headerRowIdx = 0;
    }
    const headers = values[headerRowIdx].map(h => h ? h.toString().toLowerCase().trim() : '');
    const findIdx = (keys) => headers.findIndex(h => keys.some(k => h.includes(k)));
    const idxAct = findIdx(["activity"]);
    const idxTemp = findIdx(["temp", "min expected"]);
    const idxLoadout = findIdx(["loadout", "mode", "system"]);

    const newValues = [];
    // Keep everything up to the header row (inclusive)
    for (let i = 0; i <= headerRowIdx; i++) {
      newValues.push(values[i]);
    }

    for (let i = headerRowIdx + 1; i < values.length; i++) {
      const row = values[i];
      // Skip empty spacer lines or secondary header rows
      if (!row || row.length === 0 || (row[0] && row[0].toString().toLowerCase().includes("min temp"))) {
        newValues.push(row);
        continue;
      }
      const activity = idxAct !== -1 ? row[idxAct] : (row[0] || "");
      const temp = idxTemp !== -1 ? row[idxTemp] : (row[1] || "");
      const loadout = idxLoadout !== -1 ? (row[idxLoadout] || 'comfort') : (row[2] || 'comfort');
      const rowKey = `${activity}_${temp}_${loadout}`.toLowerCase().replace(/\s+/g, '');
      if (rowKey !== key) {
        newValues.push(row);
      }
    }

    repo.seedCategory(sheetName, newValues);
    return true;
  } catch (e) {
    console.error("[LOGIC RULES] deleteLogicRule failed:", e);
    throw new Error("Failed to delete rule: " + (e.message || e.toString()));
  }
}

function copyLogicRule(section, key) {
  try {
    const repo = ServiceRegistry.getGearRepository();
    const sheetName = section === 'sleep' ? CONFIG.SHEETS.SLEEP : CONFIG.SHEETS.CLOTHING;
    const values = repo._getValues(sheetName);
    console.log("[LOGIC RULES] copyLogicRule: section=" + section + " key=" + key + " existingRows=" + (values ? values.length : 0));
    if (!values || values.length < 2) throw new Error("Cannot duplicate rule: the " + section + " rules table is empty.");

    let headerRowIdx = 0;
    if (section === 'sleep') {
      headerRowIdx = values.findIndex(row => row && row[0] && row[0].toString().toLowerCase().includes("min temp"));
      if (headerRowIdx === -1) headerRowIdx = 0;
    }
    const headers = values[headerRowIdx].map(h => h ? h.toString().toLowerCase().trim() : '');
    const findIdx = (keys) => headers.findIndex(h => keys.some(k => h.includes(k)));
    const idxAct = findIdx(["activity"]);
    const idxTemp = findIdx(["temp", "min expected"]);
    const idxLoadout = findIdx(["loadout", "mode", "system"]);

    let rowToCopy = null;
    let loadout = 'comfort';
    for (let i = headerRowIdx + 1; i < values.length; i++) {
      const row = values[i];
      if (!row || row.length === 0 || (row[0] && row[0].toString().toLowerCase().includes("min temp"))) continue;
      const activity = idxAct !== -1 ? row[idxAct] : (row[0] || "");
      const temp = idxTemp !== -1 ? row[idxTemp] : (row[1] || "");
      const currentLoadout = idxLoadout !== -1 ? (row[idxLoadout] || 'comfort') : (row[2] || 'comfort');
      const rowKey = `${activity}_${temp}_${currentLoadout}`.toLowerCase().replace(/\s+/g, '');
      if (rowKey === key) {
        rowToCopy = [...row];
        loadout = currentLoadout;
        break;
      }
    }

    if (rowToCopy) {
      // Keep the exact same activity name without adding '(Copy)' as requested

      let newValues;
      if (section === 'sleep') {
        const headerIndices = [];
        values.forEach((row, idx) => {
          if (row && row[0] && row[0].toString().toLowerCase().includes("min temp")) {
            headerIndices.push(idx);
          }
        });

        if (loadout === 'ultralight' || headerIndices.length < 2) {
          newValues = [...values, rowToCopy];
        } else {
          const insertIdx = headerIndices[1];
          newValues = [
            ...values.slice(0, insertIdx),
            rowToCopy,
            ...values.slice(insertIdx)
          ];
        }
      } else {
        newValues = [...values, rowToCopy];
      }
      repo.seedCategory(sheetName, newValues);
      return true;
    }
    throw new Error("Could not find the rule to duplicate.");
  } catch (e) {
    console.error("[LOGIC RULES] copyLogicRule failed:", e);
    throw new Error("Failed to duplicate rule: " + (e.message || e.toString()));
  }
}

function addLogicRule(section, newRule) {
  try {
    const repo = ServiceRegistry.getGearRepository();
    const sheetName = section === 'sleep' ? CONFIG.SHEETS.SLEEP : CONFIG.SHEETS.CLOTHING;
    let values = repo._getValues(sheetName);
    console.log("[LOGIC RULES] addLogicRule: section=" + section + " sheetName=" + sheetName + " existingRows=" + (values ? values.length : 0));

    // If the sheet is empty, create the header row first so the first rule can be saved.
    if (!values || values.length === 0) {
      console.log("[LOGIC RULES] addLogicRule: sheet is empty, creating header row for section=" + section);
      if (section === 'sleep') {
        values = [["Min Temp", "Pad", "Tent", "Bag", "Base Top", "Base Bottom", "Accessories", "Dog"]];
      } else {
        values = [["Activity", "Min Expected Temp", "Loadout", "Active", "Static", "Shell", "Bottom", "Socks", "Shoes", "Gloves", "Accessories", "Dog"]];
      }
    }

    let headerRowIdx = 0;
    if (section === 'sleep') {
      headerRowIdx = values.findIndex(row => row && row[0] && row[0].toString().toLowerCase().includes("min temp"));
      if (headerRowIdx === -1) headerRowIdx = 0;
    }
    const headers = values[headerRowIdx].map(h => h ? h.toString().toLowerCase().trim() : '');
    const newRow = new Array(headers.length).fill("-");

    const findIdx = (keys) => headers.findIndex(h => keys.some(k => h.includes(k)));

    const idx = {
      act: findIdx(["activity"]),
      temp: findIdx(["temp", "min expected"]),
      loadout: findIdx(["loadout", "mode", "system"]),
      active: findIdx(["active"]),
      static: findIdx(["static", "carry"]),
      shell: findIdx(["shell"]),
      bottom: findIdx(["bottom"]),
      socks: findIdx(["socks"]),
      shoes: findIdx(["shoes"]),
      gloves: findIdx(["gloves"]),
      acc: findIdx(["accessories", "accesories", "acc"]),
      dog: findIdx(["dog"]),
      pad: findIdx(["pad"]),
      tent: findIdx(["tent"]),
      bag: findIdx(["bag"]),
      base: findIdx(["base", "top"])
    };

    if (idx.act !== -1) newRow[idx.act] = newRule.activity || "All";
    if (idx.temp !== -1) newRow[idx.temp] = newRule.temp || "any";
    if (idx.loadout !== -1) newRow[idx.loadout] = newRule.loadout || "comfort";

    if (section === 'sleep') {
      if (idx.pad !== -1) newRow[idx.pad] = newRule.pad || "-";
      if (idx.tent !== -1) newRow[idx.tent] = newRule.tent || "-";
      if (idx.bag !== -1) newRow[idx.bag] = newRule.bag || "-";
      if (idx.base !== -1) {
        const baseVal = newRule.base || "-";
        const parts = baseVal.split('+').map(p => p.trim());
        newRow[idx.base] = parts[0] || "-";
        if (idx.base + 1 < newRow.length) {
          newRow[idx.base + 1] = parts[1] || "-";
        }
      }
      if (idx.acc !== -1) newRow[idx.acc] = newRule.accessories || "-";
      if (idx.dog !== -1) newRow[idx.dog] = newRule.dog || "-";
    } else {
      if (idx.active !== -1) newRow[idx.active] = newRule.active || "-";
      if (idx.static !== -1) newRow[idx.static] = newRule.static || "-";
      if (idx.shell !== -1) newRow[idx.shell] = newRule.shell || "-";
      if (idx.bottom !== -1) newRow[idx.bottom] = newRule.bottom || "-";
      if (idx.socks !== -1) newRow[idx.socks] = newRule.socks || "-";
      if (idx.shoes !== -1) newRow[idx.shoes] = newRule.shoes || "-";
      if (idx.gloves !== -1) newRow[idx.gloves] = newRule.gloves || "-";
      if (idx.acc !== -1) newRow[idx.acc] = newRule.accessories || "-";
      if (idx.dog !== -1) newRow[idx.dog] = newRule.dog || "-";
    }

    let newValues;
    if (section === 'sleep') {
      const headerIndices = [];
      values.forEach((row, idx) => {
        if (row && row[0] && row[0].toString().toLowerCase().includes("min temp")) {
          headerIndices.push(idx);
        }
      });

      if (newRule.loadout === 'ultralight' || headerIndices.length < 2) {
        newValues = [...values, newRow];
      } else {
        const insertIdx = headerIndices[1];
        newValues = [
          ...values.slice(0, insertIdx),
          newRow,
          ...values.slice(insertIdx)
        ];
      }
    } else {
      newValues = [...values, newRow];
    }

    console.log("[LOGIC RULES] addLogicRule: seeding " + sheetName + " with " + newValues.length + " rows");
    repo.seedCategory(sheetName, newValues);
    console.log("[LOGIC RULES] addLogicRule: successfully saved new rule to " + section);
    return true;
  } catch (e) {
    console.error("[LOGIC RULES] addLogicRule failed:", e);
    throw new Error("Failed to save rule: " + (e.message || e.toString()));
  }
}

function importCSVRules(section, csvRules) {
  try {
    const repo = ServiceRegistry.getGearRepository();
    const sheetName = section === 'sleep' ? CONFIG.SHEETS.SLEEP : CONFIG.SHEETS.CLOTHING;
    let values = repo._getValues(sheetName);
    console.log("[LOGIC RULES] importCSVRules: section=" + section + " sheetName=" + sheetName + " existingRows=" + (values ? values.length : 0) + " importCount=" + (csvRules ? csvRules.length : 0));

    // If the sheet is empty, create the header row first.
    if (!values || values.length === 0) {
      console.log("[LOGIC RULES] importCSVRules: sheet is empty, creating header row for section=" + section);
      if (section === 'sleep') {
        values = [["Min Temp", "Pad", "Tent", "Bag", "Base Top", "Base Bottom", "Accessories", "Dog"]];
      } else {
        values = [["Activity", "Min Expected Temp", "Loadout", "Active", "Static", "Shell", "Bottom", "Socks", "Shoes", "Gloves", "Accessories", "Dog"]];
      }
    }

    let headerRowIdx = 0;
    if (section === 'sleep') {
      headerRowIdx = values.findIndex(row => row && row[0] && row[0].toString().toLowerCase().includes("min temp"));
      if (headerRowIdx === -1) headerRowIdx = 0;
    }
    const headers = values[headerRowIdx].map(h => h ? h.toString().toLowerCase().trim() : '');
    const findIdx = (keys) => headers.findIndex(h => keys.some(k => h.includes(k)));

    const idx = {
      act: findIdx(["activity"]),
      temp: findIdx(["temp", "min expected"]),
      loadout: findIdx(["loadout", "mode", "system"]),
      active: findIdx(["active"]),
      static: findIdx(["static", "carry"]),
      shell: findIdx(["shell"]),
      bottom: findIdx(["bottom"]),
      socks: findIdx(["socks"]),
      shoes: findIdx(["shoes"]),
      gloves: findIdx(["gloves"]),
      acc: findIdx(["accessories", "accesories", "acc"]),
      dog: findIdx(["dog"]),
      pad: findIdx(["pad"]),
      tent: findIdx(["tent"]),
      bag: findIdx(["bag"]),
      base: findIdx(["base", "top"])
    };

    const existingKeys = new Set();
    for (let i = headerRowIdx + 1; i < values.length; i++) {
      const row = values[i];
      if (!row || row.length === 0 || (row[0] && row[0].toString().toLowerCase().includes("min temp"))) continue;
      const activity = idx.act !== -1 ? row[idx.act] : "";
      const temp = idx.temp !== -1 ? row[idx.temp] : "";
      const loadout = idx.loadout !== -1 ? row[idx.loadout] : "comfort";
      const rowKey = `${activity}_${temp}_${loadout}`.toLowerCase().replace(/\s+/g, '');
      existingKeys.add(rowKey);
    }

    let addedCount = 0;
    const newValues = [...values];
    for (const newRule of csvRules) {
      const activity = newRule.activity || "All";
      const temp = newRule.temp || "any";
      const loadout = newRule.loadout || "comfort";
      const rowKey = `${activity}_${temp}_${loadout}`.toLowerCase().replace(/\s+/g, '');

      if (!existingKeys.has(rowKey)) {
        const newRow = new Array(headers.length).fill("-");
        if (idx.act !== -1) newRow[idx.act] = activity;
        if (idx.temp !== -1) newRow[idx.temp] = temp;
        if (idx.loadout !== -1) newRow[idx.loadout] = loadout;

        if (section === 'sleep') {
          if (idx.pad !== -1) newRow[idx.pad] = newRule.pad || "-";
          if (idx.tent !== -1) newRow[idx.tent] = newRule.tent || "-";
          if (idx.bag !== -1) newRow[idx.bag] = newRule.bag || "-";
          if (idx.base !== -1) newRow[idx.base] = newRule.base || "-";
          if (idx.acc !== -1) newRow[idx.acc] = newRule.accessories || "-";
          if (idx.dog !== -1) newRow[idx.dog] = newRule.dog || "-";
        } else {
          if (idx.active !== -1) newRow[idx.active] = newRule.active || "-";
          if (idx.static !== -1) newRow[idx.static] = newRule.static || "-";
          if (idx.shell !== -1) newRow[idx.shell] = newRule.shell || "-";
          if (idx.bottom !== -1) newRow[idx.bottom] = newRule.bottom || "-";
          if (idx.socks !== -1) newRow[idx.socks] = newRule.socks || "-";
          if (idx.shoes !== -1) newRow[idx.shoes] = newRule.shoes || "-";
          if (idx.gloves !== -1) newRow[idx.gloves] = newRule.gloves || "-";
          if (idx.acc !== -1) newRow[idx.acc] = newRule.accessories || "-";
          if (idx.dog !== -1) newRow[idx.dog] = newRule.dog || "-";
        }

        // Insert in the correct section for sleep system
        if (section === 'sleep') {
          const headerIndices = [];
          newValues.forEach((row, idx) => {
            if (row && row[0] && row[0].toString().toLowerCase().includes("min temp")) {
              headerIndices.push(idx);
            }
          });
          if (loadout === 'ultralight' || headerIndices.length < 2) {
            newValues.push(newRow);
          } else {
            const insertIdx = headerIndices[1];
            newValues.splice(insertIdx, 0, newRow);
          }
        } else {
          newValues.push(newRow);
        }

        existingKeys.add(rowKey);
        addedCount++;
      }
    }

    if (addedCount > 0) {
      console.log("[LOGIC RULES] importCSVRules: seeding " + sheetName + " with " + newValues.length + " rows (added " + addedCount + ")");
      repo.seedCategory(sheetName, newValues);
    } else {
      console.log("[LOGIC RULES] importCSVRules: no new rules to add (all duplicates)");
    }
    return addedCount;
  } catch (e) {
    console.error("[LOGIC RULES] importCSVRules failed:", e);
    throw new Error(e.message);
  }
}

function exportLogicRules(section) {
  try {
    const repo = ServiceRegistry.getGearRepository();
    const sheetName = section === 'sleep' ? CONFIG.SHEETS.SLEEP : CONFIG.SHEETS.CLOTHING;
    const values = repo._getValues(sheetName);
    return values || [];
  } catch (e) {
    console.error("exportLogicRules failed:", e);
    throw new Error(e.message);
  }
}

function importDefaultRules(section) {
  try {
    const repo = ServiceRegistry.getGearRepository();
    const importOne = (sec) => {
      const sheetName = sec === 'sleep' ? CONFIG.SHEETS.SLEEP : CONFIG.SHEETS.CLOTHING;
      const fileName = sec === 'sleep' ? "UL Hiking System - Sleep System.csv" : "UL Hiking System - Clothing & Activities.csv";
      const files = DriveApp.getFilesByName(fileName);
      if (!files.hasNext()) {
        throw new Error(`Default rule file not found: ${fileName}`);
      }
      const csvContent = files.next().getBlob().getDataAsString();
      const rows = Utilities.parseCsv(csvContent);
      repo.seedCategory(sheetName, rows);
    };

    if (section === 'all') {
      importOne('clothing');
      importOne('sleep');
    } else {
      importOne(section);
    }
    return true;
  } catch (e) {
    console.error("importDefaultRules failed:", e);
    return false;
  }
}

/**
 * RPC for Settings: Compiles the full logic table (Sheet + Overrides)
 */
function getClothingLogicData(clientOverrides) {
  return GearLogicService.getClothingLogicData(clientOverrides);
}

function getSleepLogicData(clientOverrides, currentActivity) {
  return GearLogicService.getSleepLogicData(clientOverrides, currentActivity);
}

/**
 * RPC to fetch alternative gear suggestions for a given activity, section, and gear category.
 * This is used by the client-side logic tuner to provide alternative options.
 * @param {string} section - The gear section (e.g., "clothing", "sleep", "dog").
 * @param {string} activity - The activity (e.g., "Hiking").
 * @param {string} gearCategoryKey - The specific gear category key (e.g., "active", "pad", "dogActive").
 * @returns {Array<Object>} A list of alternative clothing items with their temp ranges.
 */
function getGearAlternatives(section, activity, gearCategoryKey) {
  try {
    const repo = ServiceRegistry.getGearRepository();
    let sheetValues;

    if (section === 'clothing' || section === 'dog') { // Dog clothing is often in the same sheet as human clothing
      sheetValues = repo.getClothingValues();
    } else if (section === 'sleep') {
      sheetValues = repo.getSleepValues();
    } else {
      console.warn(`Unsupported section for alternatives: ${section}`);
      return [];
    }

    if (!sheetValues || sheetValues.length < 2) return [];

    const header = sheetValues[0].map(h => h ? h.toString().trim() : "");
    let activityColIdx = -1;
    let tempRangeColIdx = -1;
    let targetCategoryColIdx = -1;

    if (section === 'sleep') {
      tempRangeColIdx = header.findIndex(h => h.toLowerCase().includes("temp") || h.toLowerCase().includes("min temp"));

      let targetTerm = gearCategoryKey.toLowerCase();
      if (targetTerm === 'base') targetTerm = 'top';
      else if (targetTerm === 'accessories') targetTerm = 'acces';
      else if (targetTerm === 'pad') targetTerm = 'pad';
      else if (targetTerm === 'bag') targetTerm = 'bag';
      else if (targetTerm === 'tent') targetTerm = 'tent';
      else if (targetTerm === 'dog') targetTerm = 'dog';

      targetCategoryColIdx = header.findIndex(h => h.toLowerCase().includes(targetTerm));
    } else {
      activityColIdx = header.findIndex(h => h.toLowerCase().includes("activity"));
      tempRangeColIdx = header.findIndex(h => h.toLowerCase().includes("temp") || h.toLowerCase().includes("min expected temp"));

      let targetTerm = gearCategoryKey.toLowerCase();
      if (targetTerm === 'dogactive' || targetTerm === 'dog') targetTerm = 'dog';
      else if (targetTerm === 'static') targetTerm = 'carry';
      else if (targetTerm === 'active') targetTerm = 'active';

      targetCategoryColIdx = header.findIndex(h => h.toLowerCase().includes(targetTerm));
    }

    if (tempRangeColIdx === -1 || targetCategoryColIdx === -1 || (section !== 'sleep' && activityColIdx === -1)) {
      console.warn(`Missing expected column in sheet for category keyword: ${gearCategoryKey}`);
      return [];
    }

    const alternatives = new Map();
    const emojiRegex = /[\u2700-\u27BF]|[\uE000-\uF8FF]|\uD83C[\uDC00-\uDFFF]|\uD83D[\uDC00-\uDFFF]|[\u2011-\u26FF]|\uD83E[\uDD10-\uDDFF]/g;
    const cleanActivity = activity ? activity.replace(emojiRegex, '').trim() : '';
    const targetActivity = cleanActivity ? cleanActivity.split(' ')[0].toLowerCase() : 'hiking';

    sheetValues.slice(1).forEach(row => {
      const sheetActivity = section === 'sleep' ? '' : (row[activityColIdx] || "").toString().toLowerCase();
      if (section === 'sleep' || sheetActivity.includes(targetActivity)) {
        const tempRange = row[tempRangeColIdx];
        const itemsInCell = row[targetCategoryColIdx];

        if (itemsInCell) {
          itemsInCell.split(" + ").forEach(itemStr => {
            const cleanName = itemStr.replace(/<[^>]*>?/gm, '').trim();
            let typeIcon = '🎒'; // Default to packable
            if (section === 'clothing' || (section === 'dog' && gearCategoryKey === 'active')) {
              typeIcon = '👕'; // Wearable
            } else if (section === 'sleep') {
              typeIcon = '🛌'; // Sleep item
            }
            // Consumable icon is not directly determined here, but can be added if needed.

            if (cleanName && !alternatives.has(cleanName)) { // Only add if not already present
              alternatives.set(cleanName, { name: cleanName, category: gearCategoryKey, tempRange: tempRange, icon: typeIcon });
            }
          });
        }
      }
    });

    return Array.from(alternatives.values());
  } catch (e) {
    console.error("Error fetching clothing alternatives:", e);
    return ErrorHandler.format(e);
  }
}

/**
 * Combined RPC: Fetches and renders Gear Logic Manager HTML in one trip.
 */
/**
 * Centralised function to run soft updates across the app (recalculating/re-rendering mission gear lists without page refreshes).
 */
function globalSoftUpdate() {
  if (typeof window !== 'undefined') {
    try {
      const targetWin = window.parent || window;
      const processFn = targetWin.process || window.process;
      if (typeof processFn === 'function') {
        processFn(true, true, 'gear');
      }
    } catch (e) {
      console.warn("globalSoftUpdate failed:", e);
    }
  }
}
if (typeof window !== 'undefined') {
  window.globalSoftUpdate = globalSoftUpdate;
}

function getGearLogicHtml(clientOverrides, currentActivity = 'hiking') {
  try {
    const clothingRules = getClothingLogicData(clientOverrides);
    const sleepRules = GearLogicService.getSleepLogicData(clientOverrides, currentActivity);
    return GearLogicManagerComponent.render(clothingRules, sleepRules);
  } catch (e) {
    console.error("Logic Manager HTML Gen Error:", e);
    return `<div style="padding:20px; color:#ff7675;">Failed to generate logic view.</div>`;
  }
}

/**
 * Combined RPC: Fetches and renders All Gear Manager (Master Gear Library) HTML in one trip.
 */
function getAllGearHtml(viewMode = 'list', currentWeightUnit = 'g') {
  try {
    const items = getGearLibraryFull();
    return Component_AllGearManager.render(items, viewMode, currentWeightUnit);
  } catch (e) {
    console.error("All Gear Manager HTML Gen Error:", e);
    return `<div style="padding:20px; color:#ff7675; text-align:center; font-weight:bold;">
      Failed to generate gear library view.<br>
      <span style="font-size:12px; font-weight:normal; opacity:0.8;">Error: ${e.message}</span>
    </div>`;
  }
}


function getSettingsData() {
  return {
    estimates: APP_CONSTANTS.GEAR_WEIGHT_ESTIMATES,
    overrides: getWeightOverrides(),
    userSettings: getUserSettings()
  };
}

/**
 * Returns a list of all gear names from the user's repository.
 * Directly queries the sheets to avoid dependencies on missing class methods.
 */
function getSyncedGearNames() {
  try {
    let names = [];

    if (CONFIG.DATA_SOURCE === 'SHEETS') {
      const ss = SpreadsheetApp.getActiveSpreadsheet();
      const clothingSheet = ss.getSheetByName(CONFIG.SHEETS.CLOTHING);
      const sleepSheet = ss.getSheetByName(CONFIG.SHEETS.SLEEP);
      const extractNamesFromSheet = (sheet) => {
        if (!sheet) return;
        const data = sheet.getDataRange().getValues();
        data.slice(1).forEach(row => { if (row[0]) names.push(row[0].toString().trim()); });
      };
      extractNamesFromSheet(clothingSheet);
      extractNamesFromSheet(sleepSheet);
    } else { // MONGODB
      const repo = ServiceRegistry.getGearRepository();
      const clothingData = repo.getClothingValues();
      const sleepData = repo.getSleepValues();
      [clothingData, sleepData].forEach(data => data.slice(1).forEach(row => { if (row[0]) names.push(row[0].toString().trim()); }));
    }
    return [...new Set(names)];
  } catch (e) {
    console.error("Failed to fetch synced gear names: " + e.message);
    return [];
  }
}

/**
 * RPC to export the full mission result to PDF format.
 * @param {Object} missionResult - The mission result data to be exported
 * @returns {string} Base64 encoded PDF data.
 */
function exportMissionPdf(missionResult) {
  return Global_PDF_Service.exportPdf(missionResult);
}

/**
 * Saves a trip log entry.
 * @param {Object} logEntry - The trip log data.
 */
function saveTripLog(logEntry) {
  return JournalService.saveLog(logEntry);
}

/**
 * RPC to generate a preview of the adventure narrative.
 * @param {Object} journalData - The current journal draft.
 * @param {Object} missionData - The last mission result.
 */
function getAdventureNarrative(journalData, missionData) {
  return JournalService.generateAdventureNarrative(journalData, missionData);
}

/**
 * RPC to generate a short, emoji-rich version of the adventure narrative for social sharing.
 * @param {Object} journalData - The current journal draft.
 * @param {Object} missionData - The last mission result.
 */
function getShortAdventureNarrative(journalData, missionData) {
  return JournalService.generateShortAdventureNarrative(journalData, missionData);
}

/**
 * RPC to generate the HTML for a social sharing card.
 * @param {Object} journalData - The current journal draft.
 * @param {Object} missionData - The last mission result.
 */
function generateSocialShareHtml(journalData, missionData) {
  return JournalService.generateSocialShareHtml(journalData, missionData);
}

/**
 * RPC to export only the journal report as a PDF.
 * @param {Object} missionResult - The mission result data including journal.
 * @returns {string} Base64 encoded PDF data.
 */
function exportJournalOnlyPdf(missionResult) {
  return Global_PDF_Service.exportPdf(missionResult);
}
/**
 * Retrieves all stored trip logs.
 */
async function getTripLogs() {
  return await JournalService.getLogs();
}

/**
 * Deletes a specific trip log entry by index.
 * @param {number} index - The index of the log to delete.
 */
async function deleteTripLog(index) {
  return await JournalService.deleteLog(index);
}
/**
 * RPC to fetch all data required for the inspiration card in a single call.
 */
async function getInspirationData(userLocName, userLat, userLon, weatherMode, forceRefresh, fetchAstro = true, fetchNearby = true) {
  const favoritePlaces = await getFavoritePlaces(null, null); // Fetch without client-side lat/lon for distance calculation

  let astroEventsData = null;
  if (fetchAstro) {
    astroEventsData = getAstroEventsData({ name: userLocName, lat: userLat, lon: userLon }, weatherMode, forceRefresh);
  }

  let discoveryPlaces = null;
  if (fetchNearby && userLat && userLon) {
    discoveryPlaces = fetchNearbyLocations(userLat, userLon, false, 10000, 'all', forceRefresh);
  }

  return { favoritePlaces, astroEventsData, discoveryPlaces };
}

/**
 * MIGRATION UTILITY
 * Transfers data from Spreadsheet to your MongoDB backend.
 * Triggered from the System Options menu.
 */
function confirmAndMigrateToMongo() {
  const ui = SpreadsheetApp.getUi();
  const response = ui.alert('🚀 Confirm Database Migration',
    'This will push all current data from "Clothing & Activities", "Sleep System", and "Master Gear" directly to MongoDB Atlas.\n\n' +
    'Ensure your MONGODB_API_KEY and CONFIG.API_CONFIG are configured. Proceed?',
    ui.ButtonSet.YES_NO);

  if (response === ui.Button.YES) {
    const report = migrateToMongoDB();
    ui.alert('Migration Results', report, ui.ButtonSet.OK);
  }
}

function migrateToMongoDB() {
  const categories = [CONFIG.SHEETS.CLOTHING, CONFIG.SHEETS.SLEEP, "Master Gear"];
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let log = "";

  categories.forEach(name => {
    const sheet = ss.getSheetByName(name);
    if (!sheet) {
      log += `⚠️ Sheet "${name}" not found.\n`;
      return;
    }

    const rows = sheet.getDataRange().getValues();
    try {
      const payload = {
        dataSource: CONFIG.API_CONFIG.CLUSTER_NAME || "Cluster0",
        database: CONFIG.API_CONFIG.DATABASE_NAME || "trip-planner",
        collection: "sheets",
        filter: { category: name },
        update: { $set: { category: name, rows: rows } },
        upsert: true
      };
      const response = UrlFetchApp.fetch(`${CONFIG.API_CONFIG.BASE_URL}/action/updateOne`, {
        method: "post",
        contentType: "application/json",
        headers: { "api-key": PropertiesService.getScriptProperties().getProperty("MONGODB_API_KEY") }, // Use the correct API key
        payload: JSON.stringify(payload),
        muteHttpExceptions: true
      });

      if (response.getResponseCode() === 200) {
        log += `✅ ${name}: ${rows.length} rows migrated directly to Atlas.\n`;
      } else {
        log += `❌ ${name}: Server Error (${response.getContentText().substring(0, 50)}...)\n`;
      }
    } catch (e) {
      log += `❌ ${name}: Connection Failed (${e.message})\n`;
    }
  });
  return log;
}

/**
 * FAVORITE PLACES: CRUD operations for user bucket list.
 */
async function getFavoritePlaces(lat = null, lon = null, sortBy = 'title') {
  console.log(`> [BUCKET-SERVER] === Entering getFavoritePlaces function ===`);
  console.log(`> [BUCKET] getFavoritePlaces called. Lat: ${lat}, Lon: ${lon}, Sort: ${sortBy}`);

  try {
    const repo = new FavoritePlacesRepository(globalThis.db);
    let favorites = await repo.getAll();

    // Enrich with distance if user location is known
    if (lat !== null && lon !== null) {
      favorites.forEach(f => {
        if (f.lat && f.lon) f.distance = CommonUtils.calculateDistance(lat, lon, f.lat, f.lon);
      });
    }

    console.log(`> [BUCKET] Retrieved ${favorites.length} favorite places from database.`);
    return favorites;
  } catch (e) {
    console.error(`> [BUCKET] Failed to fetch favorites: ${e.message}`);
    // Return null (NOT an empty array) on error so the client can
    // distinguish "user genuinely has no favourites" ([]) from
    // "server error, keep the local cache" (null). Returning [] here was
    // a real bug: a transient MongoDB blip would clobber the user's
    // localStorage cache with an empty array, making the list appear
    // empty every time they reopened the dialog. The client now
    // branches on null vs [] to handle each case correctly.
    return null;
  }
}

/**
 * RPC to fetch nearby interesting locations for the inspiration engine.
 */
function fetchNearbyLocations(lat, lon, forceMock = false, radius = 10000, category = 'all', forceRefresh = false) {
  const timestamp = new Date().toLocaleTimeString();
  console.log(`> [NEARBY-SERVER] Discovery Scan Initiated @ ${timestamp}`);
  console.log(`> [NEARBY-SERVER] Params -> Lat: ${lat}, Lon: ${lon}, Radius: ${radius}m, Category: ${category}`);

  try {
    if (forceMock === true || forceMock === "true") {
      return getMockNearbySpots(lat, lon);
    }

    const cache = CacheService.getScriptCache();
    const cacheKey = `NEARBY_${Math.round(lat * 1000)}_${Math.round(lon * 1000)}_${radius}_${category}`;

    if (!forceRefresh) {
      const cached = cache.get(cacheKey);
      if (cached) {
        console.log(`> [NEARBY-SERVER] Cache Hit for key: ${cacheKey}`);
        return JSON.parse(cached);
      }
    }

    // Primary Fallback: OpenStreetMap (Overpass API)
    // No radius limit, free, and excellent for outdoor features.
    console.log(`> [NEARBY-SERVER] BREADCRUMB: Scanning OpenStreetMap (Overpass)...`);
    let results = fetchOSMNearby(lat, lon, radius, category);
    if (!results || results.length === 0) {
      // Final Fallback: Wikipedia (Hard 10km limit)
      console.log(`> [NEARBY-SERVER] BREADCRUMB: Final fallback to Wikipedia...`);
      results = fetchWikipediaNearby(lat, lon, radius);
    }

    if (results && results.length > 0) {
      cache.put(cacheKey, JSON.stringify(results), 21600);
    }

    return results;

  } catch (e) {
    console.error(`> [NEARBY-SERVER] Discovery Failed: ${e.message}`);
    throw new Error(JSON.stringify(ErrorHandler.format(e)));
  }
}

/**
 * Internal helper for OpenStreetMap (Overpass) discovery.
 */
function fetchOSMNearby(lat, lon, radius, category = 'all') {
  console.log(`> [NEARBY-SERVER] Helper: fetchOSMNearby starting (Radius: ${radius}m)...`);
  try {
    const effectiveRadius = Math.min(radius, 200000);
    const geoFilter = `(around:${effectiveRadius},${lat},${lon})`;

    let categoryQuery = '';
    if (category === 'nature') {
      categoryQuery = `node${geoFilter}["natural"~"peak|viewpoint|water|volcano"];way${geoFilter}["natural"~"peak|viewpoint|water|volcano"];`;
    } else if (category === 'historic') {
      categoryQuery = `node${geoFilter}["historic"];way${geoFilter}["historic"];`;
    } else if (category === 'tourist') {
      categoryQuery = `node${geoFilter}["tourism"];way${geoFilter}["tourism"];`;
    } else {
      // Default "All" query
      categoryQuery = `node${geoFilter}["tourism"];way${geoFilter}["tourism"];node${geoFilter}["natural"~"peak|viewpoint"];node${geoFilter}["historic"];`;
    }

    // Overpass QL: Filtered by area and category
    const query = `[out:json][timeout:30];(${categoryQuery});out center;`;

    const url = "https://overpass-api.de/api/interpreter";
    const options = {
      method: "post",
      payload: "data=" + encodeURIComponent(query),
      headers: {
        "User-Agent": "ULTripPlanner/1.4 (Technical Adventure System)",
        "Accept": "application/json"
      },
      muteHttpExceptions: true
    };

    const response = UrlFetchApp.fetch(url, options);
    if (response.getResponseCode() !== 200) {
      console.warn(`> [NEARBY-SERVER] OSM API HTTP Error: ${response.getResponseCode()}`);
      return [];
    }

    const data = JSON.parse(response.getContentText());
    const elements = data.elements || [];
    console.log(`> [NEARBY-SERVER] OSM scan found ${elements.length} landmarks.`);

    // Map raw OSM nodes/ways to our internal format
    const items = elements.slice(0, 25).map(e => {
      const tags = e.tags || {};
      const name = tags.name || tags.description || "Unnamed Highlight";
      const latVal = e.lat || (e.center ? e.center.lat : null);
      const lonVal = e.lon || (e.center ? e.center.lon : null);

      if (!latVal || !lonVal || !tags.name) return null;

      // Category Mapping
      let mainCategory = "Landmark";
      if (tags.natural) mainCategory = "Nature";
      else if (tags.historic) mainCategory = "Historic";
      else if (tags.tourism) mainCategory = "Tourist";

      // Scoring: Peaks and Viewpoints get higher priority
      let priority = 0;
      if (tags.natural === "peak") priority += 10;
      if (tags.tourism === "viewpoint") priority += 8;
      if (tags.historic) priority += 5;
      return {
        name: name,
        lat: parseFloat(latVal),
        lon: parseFloat(lonVal),
        img: "https://images.unsplash.com/photo-1501555088652-021faa106b9b?auto=format&fit=crop&w=800&q=80",
        details: `Discovered via OpenStreetMap. Type: ${mainCategory}.`,
        wiki: tags.wikipedia ? `https://en.wikipedia.org/wiki/${tags.wikipedia.replace('en:', '')}` : `https://www.openstreetmap.org/${e.type}/${e.id}`,
        wikiTag: tags.wikipedia || null,
        isLocal: true,
        priority: priority,
        category: mainCategory
      };
    }).filter(i => !!i);

    // Batch enrich items with Wikipedia info
    enrichItemsWithWikipedia(items);

    return items.sort((a, b) => b.priority - a.priority);
  } catch (e) {
    console.error(`> [NEARBY-SERVER] OSM Helper Failed: ${e.message}`);
    return [];
  }
}

function enrichItemsWithWikipedia(items) {
  if (!items || items.length === 0) return items;

  const langGroups = {};
  items.forEach(item => {
    let lang = 'en';
    let title = item.name;

    if (item.wikiTag) {
      const match = item.wikiTag.match(/^([a-z]+):(.*)/i);
      if (match) {
        lang = match[1].toLowerCase();
        title = match[2].replace(/_/g, ' ');
      } else {
        title = item.wikiTag.replace(/_/g, ' ');
      }
    }

    if (title) {
      if (!langGroups[lang]) {
        langGroups[lang] = [];
      }
      langGroups[lang].push({ item, title });
    }
  });

  for (const [lang, group] of Object.entries(langGroups)) {
    const titles = group.map(g => g.title);
    const uniqueTitles = Array.from(new Set(titles)).slice(0, 20);
    if (uniqueTitles.length === 0) continue;

    const url = `https://${lang}.wikipedia.org/w/api.php?action=query&titles=${encodeURIComponent(uniqueTitles.join('|'))}&prop=pageimages|extracts&exintro&explaintext&exchars=200&pithumbsize=600&format=json&origin=*&redirects=1`;

    try {
      const response = UrlFetchApp.fetch(url, { muteHttpExceptions: true });
      if (response.getResponseCode() === 200) {
        const data = JSON.parse(response.getContentText());
        const pages = data.query?.pages;

        // Build a map of normalized redirected titles or from titles
        const redirectMap = new Map(); // maps page title (lowercase) -> set of original query titles (lowercase)

        // Populate with self-mapping first
        group.forEach(g => {
          const lower = g.title.toLowerCase();
          if (!redirectMap.has(lower)) redirectMap.set(lower, new Set());
          redirectMap.get(lower).add(lower);
        });

        // Add redirects maps if any
        const redirects = data.query?.redirects;
        if (redirects) {
          redirects.forEach(r => {
            const fromLower = r.from.toLowerCase();
            const toLower = r.to.toLowerCase();
            if (!redirectMap.has(toLower)) redirectMap.set(toLower, new Set());
            redirectMap.get(toLower).add(fromLower);
          });
        }

        if (pages) {
          Object.values(pages).forEach(page => {
            const pageTitleLower = page.title.toLowerCase();

            // Find which items match this page title (directly or via redirects)
            const matchedQueryTitles = new Set();
            if (redirectMap.has(pageTitleLower)) {
              redirectMap.get(pageTitleLower).forEach(t => matchedQueryTitles.add(t));
            }
            // Fallback checking in case redirects list is incomplete
            group.forEach(g => {
              const lower = g.title.toLowerCase();
              if (lower === pageTitleLower || pageTitleLower.includes(lower)) {
                matchedQueryTitles.add(lower);
              }
            });

            group.forEach(g => {
              if (matchedQueryTitles.has(g.title.toLowerCase())) {
                if (page.thumbnail && page.thumbnail.source) {
                  g.item.img = page.thumbnail.source;
                }
                if (page.extract) {
                  g.item.details = page.extract;
                }
                // Also update wiki link if redirected or if lang subdomain differs
                if (page.title) {
                  g.item.wiki = `https://${lang}.wikipedia.org/wiki/${encodeURIComponent(page.title.replace(/ /g, '_'))}`;
                }
              }
            });
          });
        }
      }
    } catch (e) {
      console.warn(`> [NEARBY-SERVER] Wikipedia batch enrichment failed for lang ${lang}:`, e.message);
    }
  }
  return items;
}

/**
 * Internal helper for Google Places discovery.
 */
function fetchGooglePlacesNearby(lat, lon, maxRadius, minRadius, apiKey) {
  console.log(`> [NEARBY-SERVER] Helper: fetchGooglePlacesNearby starting...`);
  try {
    const effectiveRadius = Math.min(maxRadius, 50000);
    // Encode pipes for UrlFetchApp compatibility
    const types = encodeURIComponent("tourist_attraction|park|natural_feature");
    const url = `https://maps.googleapis.com/maps/api/place/nearbysearch/json?location=${lat},${lon}&radius=${effectiveRadius}&type=${types}&key=${apiKey}`;

    console.log(`> [NEARBY-SERVER] Dispatching Google Places Request (Radius: ${effectiveRadius}m)`);
    const response = UrlFetchApp.fetch(url, { muteHttpExceptions: true });
    if (response.getResponseCode() !== 200) {
      console.warn(`> [NEARBY-SERVER] Google API HTTP Error: ${response.getResponseCode()}`);
      return [];
    }

    const data = JSON.parse(response.getContentText());
    console.log(`> [NEARBY-SERVER] Google API Status: ${data.status}`);

    if (data.status !== "OK") {
      if (data.error_message) {
        console.error(`> [NEARBY-SERVER] Google API Error Detail: ${data.error_message}`);
      }
      return [];
    }

    return data.results.map(p => {
      const dLat = p.geometry.location.lat;
      const dLon = p.geometry.location.lng;
      const distKm = CommonUtils.calculateDistance(lat, lon, dLat, dLon);

      // Filter by minimum radius
      if (distKm < minRadius / 1000) return null;

      const photoRef = p.photos && p.photos.length > 0 ? p.photos[0].photo_reference : null;
      const imgUrl = photoRef
        ? `https://maps.googleapis.com/maps/api/place/photo?maxwidth=600&photoreference=${photoRef}&key=${apiKey}`
        : "https://images.unsplash.com/photo-1501555088652-021faa106b9b?auto=format&fit=crop&w=800&q=80";

      return {
        name: p.name,
        lat: p.geometry.location.lat,
        lon: p.geometry.location.lng,
        img: imgUrl,
        details: p.vicinity || "Local point of interest.",
        wiki: `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(p.name)}&query_place_id=${p.place_id}`,
        isLocal: false,
        priority: p.rating ? Math.round(p.rating * 2) : 0
      };
    });
  } catch (e) {
    console.error(`> [NEARBY-SERVER] Google Places Helper Failed: ${e.message}`);
    return [];
  }
}

/**
 * Internal helper for Wikipedia discovery.
 */
function fetchWikipediaNearby(lat, lon, radius) {
  console.log(`> [NEARBY-SERVER] Helper: fetchWikipediaNearby starting...`);
  // Wikipedia geosearch is strictly capped at 10,000m.
  const effectiveRadius = Math.min(radius, 10000);
  const coordStr = `${Number(lat).toFixed(6)}%7C${Number(lon).toFixed(6)}`;

  try {
    const geoUrl = `https://en.wikipedia.org/w/api.php?action=query&list=geosearch&gscoord=${coordStr}&gsradius=${effectiveRadius}&gslimit=40&format=json`;
    console.log(`> [NEARBY-SERVER] Dispatching Wikipedia Geosearch (Radius: ${effectiveRadius}m)`);
    const geoRes = UrlFetchApp.fetch(geoUrl, { muteHttpExceptions: true });
    if (geoRes.getResponseCode() !== 200) {
      console.warn(`> [NEARBY-SERVER] Wiki Geo Error: ${geoRes.getResponseCode()}`);
      return [];
    }

    const geoData = JSON.parse(geoRes.getContentText());
    const results = geoData.query?.geosearch || [];
    if (results.length === 0) {
      console.log(`> [NEARBY-SERVER] No Wiki results found in sector.`);
      return [];
    }

    const pageIds = results.map(r => r.pageid).join('%7C');
    const enrichedUrl = `https://en.wikipedia.org/w/api.php?action=query&pageids=${pageIds}&prop=pageimages%7Cextracts&exintro&explaintext&exchars=140&pithumbsize=600&format=json`;
    console.log(`> [NEARBY-SERVER] Requesting Wiki Enrichment for ${results.length} pages.`);
    const enrichedRes = UrlFetchApp.fetch(enrichedUrl, { muteHttpExceptions: true });
    if (enrichedRes.getResponseCode() !== 200) return [];

    const enrichedData = JSON.parse(enrichedRes.getContentText());
    const pages = enrichedData.query?.pages || {};

    return results.map(r => {
      const page = pages[r.pageid] || {};

      return {
        name: r.title,
        lat: parseFloat(r.lat),
        lon: parseFloat(r.lon),
        img: page.thumbnail ? page.thumbnail.source : "https://images.unsplash.com/photo-1501555088652-021faa106b9b?auto=format&fit=crop&w=800&q=80",
        details: page.extract || `Regional landmark identified approx ${Math.round(r.dist)}m from search area.`,
        wiki: `https://en.wikipedia.org/?curid=${r.pageid}`,
        isLocal: true,
        priority: 0,
        category: "Tourist"
      };
    }).filter(i => !!i);
  } catch (e) {
    console.error(`> [NEARBY-SERVER] Wikipedia Helper Failed: ${e.message}`);
    return [];
  }
}

/**
 * Returns mock spots for simulation.
 */
function getMockNearbySpots(lat, lon) {
  return [
    {
      name: "Mystic Hollow Trail (MOCK)",
      lat: parseFloat(lat) + 0.015, lon: parseFloat(lon) - 0.02,
      img: "https://images.unsplash.com/photo-1441974231531-c6227db76b6e?auto=format&fit=crop&w=800&q=80",
      details: "A legendary mock trail through dense fog and ancient pines.",
      wiki: "https://en.wikipedia.org/wiki/Hiking_trail",
      isLocal: true, priority: 5
    },
    {
      name: "Echo Lake Sanctuary",
      lat: parseFloat(lat) - 0.04, lon: parseFloat(lon) + 0.03,
      img: "https://images.unsplash.com/photo-1439853949127-fa647821eba0?auto=format&fit=crop&w=800&q=80",
      details: "Silent waters that perfectly reflect the surrounding peaks in this simulation.",
      wiki: "https://en.wikipedia.org/wiki/Lake",
      isLocal: true, priority: 4
    }
  ];
}

/**
 * Consolidated RPC: Validates, enriches, and saves a favorite place in one trip.
 * Significantly improves "Add" speed by reducing round-trips.
 */
async function addFavoritePlaceEnriched(queryOrInfo, lat = null, lon = null) {
  try {
    const locationInfo = (typeof queryOrInfo === 'object' && queryOrInfo !== null) ? queryOrInfo : { name: queryOrInfo, lat, lon };
    console.log(`> [PLACES] Fast-track save initiated for: ${locationInfo.name || 'Unknown'}`);

    const validation = validateLocation(locationInfo);
    if (!validation.success) return validation;

    const meta = globalEnrichLocationMetadata(validation.name);
    const place = {
      name: validation.name,
      lat: validation.lat,
      lon: validation.lon,
      img: meta.img,
      details: meta.details,
      wiki: meta.wiki,
      voyage: `https://en.wikivoyage.org/wiki/Special:Search?search=${encodeURIComponent(validation.name)}`
    };

    await saveFavoritePlace(place);
    return { success: true, name: validation.name, place: place };
  } catch (e) {
    return { success: false, error: e.message || e.toString() };
  }
}

/**
 * RPC to get enriched recent locations for the Step 2 overview.
 */
function getEnrichedRecentLocations(userLat = null, userLon = null) {
  const recents = SessionService.getRecentLocations();
  // Strictly enforce the limit for UI consistency
  return recents.slice(0, SessionService.MAX_RECENT_LOCATIONS).map(loc => {
    let distance = null;
    if (userLat !== null && userLon !== null && loc.lat && loc.lon) {
      distance = CommonUtils.calculateDistance(userLat, userLon, loc.lat, loc.lon);
    }
    const enrichedLoc = {
      ...loc,
      distance: distance,
      distanceLabel: distance ? `${distance.toFixed(1)} km away` : "Distance unknown"
    };
    // Return structured data for client-side rendering
    return enrichedLoc;
  });
}

async function saveFavoritePlace(place) {
  console.log(`> [BUCKET] saveFavoritePlace initiated for: ${place?.name}`);
  try {
    const repo = new FavoritePlacesRepository(globalThis.db);
    await repo.add(place);
    console.log(`> [BUCKET] Successfully saved to database: ${place?.name}`);
    return true;
  } catch (e) {
    console.error(`> [BUCKET] Failed to save favorite place: ${e.message}`);
    throw e;
  }
}

async function updateFavoriteNote(name, note) {
  try {
    const repo = new FavoritePlacesRepository(globalThis.db);
    const success = await repo.updateByName(name, { note: note });
    console.log(`> [BUCKET] Note ${success ? 'updated' : 'failed to update'} for: ${name}`);
    return success;
  } catch (e) {
    console.error(`> [BUCKET] Failed to update note: ${e.message}`);
    return false;
  }
}

/**
 * Generic field update for a favourite place. Used by the saved-list
 * star toggle (isFavorite) and any future per-card field edits.
 * Validates that `updates` is a plain object with primitive values so the
 * RPC surface cannot be abused to push arbitrary Mongo operators.
 */
async function updateFavoritePlace(name, updates) {
  try {
    if (!name || typeof name !== 'string') throw new Error('updateFavoritePlace: name is required');
    if (!updates || typeof updates !== 'object' || Array.isArray(updates)) {
      throw new Error('updateFavoritePlace: updates must be a plain object');
    }
    // Whitelist of editable fields. Anything outside this set is dropped.
    const ALLOWED = new Set(['note', 'isFavorite', 'details', 'img', 'wiki', 'voyage']);
    const sanitized = {};
    Object.keys(updates).forEach(k => {
      if (ALLOWED.has(k)) {
        const v = updates[k];
        if (v === null || ['string', 'number', 'boolean'].includes(typeof v)) {
          sanitized[k] = v;
        }
      }
    });
    if (Object.keys(sanitized).length === 0) {
      throw new Error('updateFavoritePlace: no editable fields supplied');
    }
    const repo = new FavoritePlacesRepository(globalThis.db);
    const success = await repo.updateByName(name, sanitized);
    console.log(`> [BUCKET] Place ${success ? 'updated' : 'not found'} for: ${name} (fields: ${Object.keys(sanitized).join(', ')})`);
    return success;
  } catch (e) {
    console.error(`> [BUCKET] Failed to update favorite place: ${e.message}`);
    return false;
  }
}

function validateLocation(queryOrInfo) {
  const isObject = (typeof queryOrInfo === 'object' && queryOrInfo !== null);
  const query = isObject ? queryOrInfo.name : queryOrInfo;

  try {
    const latIn = isObject ? (queryOrInfo.lat ?? null) : null;
    const lonIn = isObject ? (queryOrInfo.lon ?? null) : null;

    // Fast-path: If we already have coordinates and a name, we're good
    if (latIn !== null && lonIn !== null && query) {
      return { success: true, name: query, lat: latIn, lon: lonIn };
    }

    const trimmed = (query || "").trim();

    if (!trimmed || trimmed.length < 2) {
      if (latIn !== null && lonIn !== null) return reverseGeocode(latIn, lonIn);
      throw new Error("Location name is too short.");
    }

    // Correct Forward Geocoding: We need name, lat, and lon for a query string.
    const apiKey = PropertiesService.getScriptProperties().getProperty("OPENWEATHER_KEY");
    if (!apiKey) throw new Error("System configuration error: API Key missing.");

    // Detect Coordinate Pair
    const coordMatch = trimmed.match(/^(-?\d+\.?\d*)[,\s]+(-?\d+\.?\d*)$/);

    if (coordMatch) {
      const lat = parseFloat(coordMatch[1]);
      const lon = parseFloat(coordMatch[2]);

      // Try to resolve a friendly name for these coordinates
      try {
        const url = `https://api.openweathermap.org/geo/1.0/reverse?lat=${lat}&lon=${lon}&limit=1&appid=${apiKey}`;
        const res = UrlFetchApp.fetch(url, { muteHttpExceptions: true });
        const data = JSON.parse(res.getContentText());

        if (res.getResponseCode() === 200 && data && data.length > 0) {
          const loc = data[0];
          const officialName = loc.state ? `${loc.name}, ${loc.state}, ${loc.country}` : `${loc.name}, ${loc.country}`;
          return { success: true, name: officialName, lat, lon };
        }
      } catch (e) { console.warn("Reverse geocode during validation failed:", e.message); }

      return { success: true, name: `${lat.toFixed(4)}, ${lon.toFixed(4)}`, lat, lon };
    }

    // Standard Name Lookup
    const url = `https://api.openweathermap.org/geo/1.0/direct?q=${encodeURIComponent(query)}&limit=1&appid=${apiKey}`;
    const res = UrlFetchApp.fetch(url, { muteHttpExceptions: true });
    const data = JSON.parse(res.getContentText());

    if (res.getResponseCode() !== 200 || !data || data.length === 0) {
      console.warn(`> [BUCKET] OWM Geocode failed for "${query}". Code: ${res.getResponseCode()}`);
      throw new Error("Location not found. Please be more specific (e.g. 'City, Country').");
    }

    const loc = data[0];
    const officialName = loc.state ? `${loc.name}, ${loc.state}, ${loc.country}` : `${loc.name}, ${loc.country}`;

    console.log(`> [BUCKET] Geocode Resolved: "${officialName}" at ${loc.lat}, ${loc.lon}`);

    return { success: true, name: officialName, lat: loc.lat, lon: loc.lon };
  } catch (e) {
    console.error(`> [BUCKET] Validation failed for "${query}": ${e.message}`);
    // Return object instead of throwing to prevent client-side "validating..." hang
    return { success: false, error: e.message };
  }
}

/**
 * RPC: Resolves coordinates to a city name or validates a query string.
 */
function reverseGeocode(latOrInfo, lon = null, query = null) {
  try {
    const result = WeatherCoordinator.reverseGeocode(latOrInfo, lon, query);
    if (result && typeof result === 'object') return result;

    const isObject = (typeof latOrInfo === 'object' && latOrInfo !== null);
    const lat = isObject ? latOrInfo.lat : latOrInfo;
    const effectiveLon = isObject ? latOrInfo.lon : lon;

    return { success: true, name: result || "Unknown Location", lat, lon: effectiveLon };
  } catch (e) {
    return { success: false, error: e.message };
  }
}

async function deleteFavoritePlace(name) {
  try {
    const repo = new FavoritePlacesRepository(globalThis.db);
    const success = await repo.deleteByName(name);
    console.log(`> [BUCKET] Delete ${success ? 'successful' : 'failed'} for: ${name}`);
    return success;
  } catch (e) {
    console.error(`> [BUCKET] Failed to delete favorite place: ${e.message}`);
    return false;
  }
}

/**
 * RPC to remove a specific location from the user's recent history.
 */
function deleteRecentLocation(name) {
  try {
    return { success: true }; // No-op: Managed browser-side.
  } catch (e) {
    return ErrorHandler.format(e);
  }
}

/**
 * RPC Proxy for DuckDuckGo Instant Answer API.
 */
function globalEnrichLocationMetadata(queryOrInfo) {
  const out = { img: '', details: '', wiki: '', source: 'none' };
  if (!queryOrInfo) return out;

  const name = (typeof queryOrInfo === 'object' && queryOrInfo !== null) ? queryOrInfo.name : queryOrInfo;
  if (!name) return out;

  const cleanName = name.split(',')[0].trim(); // "Madrid, ES" -> "Madrid"

  try {
    // 1. Primary: DuckDuckGo (Fast, wide coverage)
    const url = `https://api.duckduckgo.com/?q=${encodeURIComponent(cleanName)}&format=json&no_html=1&skip_disambig=1`;
    const res = UrlFetchApp.fetch(url, { muteHttpExceptions: true });
    if (res.getResponseCode() === 200) {
      const data = JSON.parse(res.getContentText());
      out.img = data.Image || "";
      out.details = data.AbstractText || "";
      out.wiki = data.AbstractURL || "";
      if (out.details) out.source = 'ddg';
    }

    // 2. Fallback: Wikivoyage (Travel-specific metadata)
    if (!out.details) {
      const voyageUrl = `https://en.wikivoyage.org/w/api.php?action=query&prop=extracts&exintro&explaintext&titles=${encodeURIComponent(cleanName)}&format=json&exchars=200&origin=*`;
      const vRes = UrlFetchApp.fetch(voyageUrl, { muteHttpExceptions: true });
      if (vRes.getResponseCode() === 200) {
        const vData = JSON.parse(vRes.getContentText());
        const pages = vData.query.pages;
        const pageId = Object.keys(pages)[0];
        if (pageId !== "-1") {
          out.details = pages[pageId].extract || "";
          out.wiki = `https://en.wikivoyage.org/wiki/${encodeURIComponent(cleanName)}`;
          out.source = 'voyage';
        }
      }
    }

    // 3. Fallback: Wikipedia Extract (General knowledge)
    if (!out.details) {
      const wikiUrl = `https://en.wikipedia.org/w/api.php?action=query&prop=extracts&exintro&explaintext&titles=${encodeURIComponent(cleanName)}&format=json&exchars=140&origin=*`;
      const wikiRes = UrlFetchApp.fetch(wikiUrl, { muteHttpExceptions: true });
      if (wikiRes.getResponseCode() === 200) {
        const wData = JSON.parse(wikiRes.getContentText());
        const pages = wData.query.pages;
        const pageId = Object.keys(pages)[0];
        if (pageId !== "-1") {
          out.details = pages[pageId].extract || "";
          out.source = 'wiki';
        }
      }
    }

    // 4. Image Logic: Try Wikipedia Page Image if DDG failed
    if (!out.img) out.img = getWikipediaPageImage(cleanName);

    // 5. Final Visual Fallback: Premium Nature Image if nothing else found
    if (!out.img) out.img = "https://images.unsplash.com/photo-1501555088652-021faa106b9b?auto=format&fit=crop&w=800&q=80";

    if (!out.details) out.details = "Regional destination identified for exploration.";

    return out;
  } catch (e) { return out; }
}

function resetFavoritesToDefault() {
  // Managed browser-side.
  return getFavoritePlaces();
}

/**
 * Specifically fetches the primary image thumbnail from a Wikipedia page.
 */
function getWikipediaPageImage(queryOrInfo) {
  const name = (typeof queryOrInfo === 'object' && queryOrInfo !== null) ? queryOrInfo.name : queryOrInfo;
  if (!name) return "";
  try {
    // 1. Use opensearch to find the most relevant article title first.
    // Searching for "Madrid, ES" directly might fail, but opensearch finds "Madrid".
    const searchUrl = `https://en.wikipedia.org/w/api.php?action=opensearch&search=${encodeURIComponent(name)}&limit=1&namespace=0&format=json`;
    const searchRes = UrlFetchApp.fetch(searchUrl, { muteHttpExceptions: true });
    if (searchRes.getResponseCode() !== 200) return "";

    const searchData = JSON.parse(searchRes.getContentText());
    if (!searchData[1] || searchData[1].length === 0) return "";

    const bestTitle = searchData[1][0];

    // 2. Fetch the primary thumbnail for the discovered title.
    const url = `https://en.wikipedia.org/w/api.php?action=query&titles=${encodeURIComponent(bestTitle)}&prop=pageimages&format=json&pithumbsize=600&origin=*`;
    const response = UrlFetchApp.fetch(url, { muteHttpExceptions: true });
    if (response.getResponseCode() === 200) {
      const data = JSON.parse(response.getContentText());
      const pages = data.query.pages;
      const pageId = Object.keys(pages)[0];
      if (pageId !== "-1" && pages[pageId].thumbnail) return pages[pageId].thumbnail.source;
    }
  } catch (e) { console.warn("Wiki Image search failed:", e.message); }
  return "";
}

/**
 * RPC to search Wikipedia for a given query and return the first article URL.
 * @param {string} query - The search term.
 * @returns {string} The URL of the first Wikipedia article, or empty string if not found.
 */
function searchWikipedia(query) {
  return JournalService.searchWikipedia(query);
}

/**
 * RPC to search Unsplash for an image related to the query.
 * Requires an UNSPLASH_KEY in Script Properties.
 * @param {string} query - The search term.
 * @returns {string} The URL of a random image, or empty string if not found.
 */
function searchUnsplash(query) {
  return JournalService.searchUnsplash(query);
}

/**
 * Serves the Bucket List management dialog.
 */
function globalOpenBucketListModal(isSelectionDisabled = false) {
  return SavedLocationsPresenter.getDialogConfig(isSelectionDisabled).html;
}

/**
 * RPC to save multiple places to the user's favorites in a single operation.
 * Handles deduplication against existing saved records.
 */
function saveMultipleFavoritePlaces(newPlaces) {
  if (!Array.isArray(newPlaces) || newPlaces.length === 0) return false;
  try {
    const repo = new FavoritePlacesRepository(globalThis.db); // Pass the MongoDB client
    const result = repo.addMany(newPlaces);
    console.log(`> [PLACES] Batch saved ${result.insertedCount} places to database.`);
    return true;
  } catch (e) {
    console.error(`> [PLACES] Failed to batch save places: ${e.message}`);
    return false;
  }
}

/**
 * RPC: Returns professional HTML cards for the user's bucket list.
 */
async function getSavedLocationsHtml(lat = null, lon = null, isSelectionDisabled = false) {
  try {
    const places = await getFavoritePlaces(lat, lon);
    if (!places.length) return `<div style="text-align:center; padding:40px; opacity:0.5;">🌟 Your bucket list is empty. Add locations to start planning!</div>`;

    return places.map(p => SituationReportView.renderLocationCard(p, false, isSelectionDisabled)).join('');
  } catch (e) { return `<div style="color:#ff7675;">Failed to load Favourite Locations.</div>`; }
}

/**
 * RPC: Returns professional discovery cards for nearby points of interest.
 */
function getNearbyDiscoveryHtml(lat, lon, radius = 10000) {
  try {
    const spots = fetchNearbyLocations(lat, lon, false, radius);
    if (!spots.length) return `<div style="text-align:center; padding:40px; opacity:0.5;">🛰️ No landmarks discovered in this sector. Try increasing the radius.</div>`;

    return spots.map(s => SituationReportView.renderLocationCard(s, true, false)).join('');
  } catch (e) { return `<div style="color:#ff7675;">Discovery engine offline.</div>`; }
}

/**
 * RPC: Returns the global CSS and header structure for the Location Dialog.
 */
function getLocationDialogShell() {
  return {
    styles: SituationReportView.getLocationDialogStyles(),
    tabs: SituationReportView.renderLocationTabs()
  };
}

/**
 * Helper to modify the atb1983's Pack.csv library file on Google Drive.
 */
function modifyGearLibraryCsv(itemName, action) {
  try {
    return ServiceRegistry.getGearRepository().modifyGearItem(itemName, action);
  } catch (e) {
    console.error("modifyGearLibraryCsv error:", e.message);
    throw e;
  }
}

function stringifyCsvDataHelper(data) {
  return data.map(row => {
    return row.map(cell => {
      const str = (cell === null || cell === undefined) ? "" : cell.toString();
      if (str.includes(",") || str.includes("\"") || str.includes("\n") || str.includes("\r")) {
        return `"${str.replace(/"/g, '""')}"`;
      }
      return str;
    }).join(",");
  }).join("\n");
}

function toggleGearWornServer(itemName) {
  return modifyGearLibraryCsv(itemName, 'worn');
}

function toggleGearConsumableServer(itemName) {
  return modifyGearLibraryCsv(itemName, 'consumable');
}

function setGearWeightTypeServer(itemName, weightType) {
  return modifyGearLibraryCsv(itemName, 'setWeightType:' + weightType);
}

function deleteGearItemServer(itemName) {
  return modifyGearLibraryCsv(itemName, 'delete');
}

function editGearItemServer(originalItemName, updatedItem) {
  try {
    return ServiceRegistry.getGearRepository().editGearItem(originalItemName, updatedItem);
  } catch (e) {
    console.error("editGearItemServer error:", e.message);
    throw e;
  }
}

function addGearItemServer(newItem) {
  try {
    return ServiceRegistry.getGearRepository().addGearItem(newItem);
  } catch (e) {
    console.error("addGearItemServer error:", e.message);
    throw e;
  }
}

function bulkModifyGearLibraryCsvServer(itemNames, action) {
  try {
    return ServiceRegistry.getGearRepository().bulkModifyGear(itemNames, action);
  } catch (e) {
    console.error("bulkModifyGearLibraryCsvServer error:", e.message);
    throw e;
  }
}

function seedCategoryServer(categoryName, rows) {
  try {
    return ServiceRegistry.getGearRepository().seedCategory(categoryName, rows);
  } catch (e) {
    console.error("seedCategoryServer error:", e.message);
    throw e;
  }
}

function getCategoryValuesServer(categoryName) {
  try {
    const repo = ServiceRegistry.getGearRepository();
    if (categoryName === 'Clothing & Activities') {
      return repo.getClothingValues();
    } else if (categoryName === 'Sleep System') {
      return repo.getSleepValues();
    } else {
      return repo.getMasterGearValues();
    }
  } catch (e) {
    console.error("getCategoryValuesServer error:", e.message);
    return [];
  }
}

async function getUserProfileStats() {
  // Lightweight mem-cache for the four count tiles, so rapid profile
  // open/close cycles don't repeatedly hit MongoDB + Sheets + script cache.
  // 10-second TTL keeps the displayed counts tight enough that the
  // user-visible latency from a recent add/delete is small without forcing
  // an explicit invalidation hook on every save path. The counts are cheap
  // to recompute on miss, so the cost of an extra miss is bounded.
  const _PROFILE_STATS_CACHE_KEY = 'PROFILE_STATS_v1';
  const _PROFILE_STATS_TTL_S = 10;
  try {
    const cache = CacheService.getScriptCache();
    const cachedStats = cache.get(_PROFILE_STATS_CACHE_KEY);
    if (cachedStats) {
      console.log('> [STATS] Profile stats cache hit; serving without DB round-trip');
      return JSON.parse(cachedStats);
    }
  } catch (e) {
    // Cache miss is fine; we'll compute fresh below.
  }
  try {
    const favoritePlaces = await getFavoritePlaces(null, null) || [];
    const tripLogs = await getTripLogs() || [];
    let gearItems = [];
    let engineRulesCount = 0;
    try {
      gearItems = getGearLibraryFull() || [];
    } catch (e) {
      console.warn("Failed to get gear library full in profile stats:", e.message);
    }
    // Engine Rules: count rows in the Clothing + Sleep rule sheets, skipping header
    // rows, blank spacer rows, and any secondary header row whose first cell
    // starts with "Min Temp" (the Sleep sheet inserts two such headers: COMFORT
    // + ULTRALIGHT, and the regex tolerates "Min Temp (°C)" / locale variants).
    // Tested against the v1.4 2-section Sleep schema. If a NEW section header
    // sneaks in, the predicate logs a console.warn so the divergence is loud,
    // not silent.
    const SECONDARY_HEADER_RE = /^min\s+temp\b/i;
    try {
      const repo = ServiceRegistry.getGearRepository();
      const clothing = repo.getClothingValues() || [];
      const sleep = repo.getSleepValues() || [];
      const isRuleRow = (row) => {
        if (!row || row.length === 0) return false;
        if (row[0] == null) return false;
        const first = String(row[0]).trim();
        if (first === '') return false;
        if (SECONDARY_HEADER_RE.test(first)) {
          // Recognised section header — exclude from the count. Anything that
          // *looks like* a new section header but doesn't match the regex
          // would silently inflate the count; if it does match the regex
          // pattern but is a NEW header, we still want a heads-up.
          if (first.toLowerCase() !== 'min temp') {
            console.warn(`[EngineRules] New Sleep section header detected: "${first}". Update SECONDARY_HEADER_RE if intentional.`);
          }
          return false;
        }
        return true;
      };
      engineRulesCount =
        (clothing.length > 1 ? clothing.slice(1).filter(isRuleRow).length : 0) +
        (sleep.length > 1 ? sleep.slice(1).filter(isRuleRow).length : 0);
    } catch (e) {
      console.warn("Failed to count engine rules in profile stats:", e.message);
    }
    const stats = {
      tripsCount: tripLogs.length,
      favoritesCount: favoritePlaces.length,
      gearCount: gearItems.length,
      engineRulesCount: engineRulesCount
    };
    try {
      CacheService.getScriptCache().put(_PROFILE_STATS_CACHE_KEY, JSON.stringify(stats), _PROFILE_STATS_TTL_S);
    } catch (e) { /* non-fatal memo write */ }
    return stats;
  } catch (e) {
    console.error("getUserProfileStats error:", e);
    return { tripsCount: 0, favoritesCount: 0, gearCount: 0, engineRulesCount: 0 };
  }
}

function hasUserGearData() {
  console.log("> [SERVER] Starting hasUserGearData check...");
  try {
    const repo = ServiceRegistry.getGearRepository();
    const clothing = repo.getClothingValues() || [];
    const sleep = repo.getSleepValues() || [];
    const master = repo.getMasterGearValues() || [];

    const hasClothing = clothing && clothing.length > 1;
    const hasSleep = sleep && sleep.length > 1;
    const hasMaster = master && master.length > 1;

    const result = hasClothing || hasSleep || hasMaster;
    console.log(`> [SERVER] hasUserGearData check finished. Result: ${result}`);
    return result;
  } catch (e) {
    console.error("Error in hasUserGearData:", e);
    return false;
  }
}

/**
 * Serves the Astro Events dialog HTML.
 */
function showAstroEventsDialog(location = null, mode = null) {
  try {
    const config = AstroEventsPresenter.getDialogConfig(location, mode);
    const forecast = AstroEventsPresenter.getForecast(location, mode);
    const template = HtmlService.createTemplateFromFile('AstroEventsDialog');
    template.initialLocation = config.location;
    template.initialCoords = config.coords;
    template.weatherMode = config.weatherMode;
    template.events = forecast.events || [];
    return template.evaluate().getContent();
  } catch (e) {
    console.error("showAstroEventsDialog error:", e);
    return `<div style="padding:20px; color:#ff7675;">Failed to load Celestial Outlook: ${e.message}</div>`;
  }
}

/**
 * Serves the Lunar Phase Forecast dialog HTML.
 *
 * Pre-computes the 60-day forecast server-side so the dialog renders
 * immediately on window.onload and skips a redundant getLunarForecastData()
 * RPC. LunarPhasePresenter caches the heavy loop in CacheService, so even
 * cold visits after the first one are sub-millisecond. Errors from the
 * presenter come back as { error, ... } — we treat that as an empty forecast
 * and let the client fast-path fall back to the RPC.
 */
function showLunarPhaseDialog(location = null, mode = null) {
  try {
    const config = LunarPhasePresenter.getDialogConfig(location, mode);
    const forecastResult = LunarPhasePresenter.getLunarForecastData(location, mode);
    const forecastArray = (forecastResult && Array.isArray(forecastResult.forecast))
      ? forecastResult.forecast
      : [];
    const template = HtmlService.createTemplateFromFile('LunarPhaseDialog');
    template.initialLocation = config.location;
    template.weatherMode = config.weatherMode;
    template.forecast = forecastArray;
    return template.evaluate().getContent();
  } catch (e) {
    console.error("showLunarPhaseDialog error:", e);
    return `<div style="padding:20px; color:#ff7675;">Failed to load Lunar Forecast: ${e.message}</div>`;
  }
}
