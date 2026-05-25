/**
 * Application Versioning
 */
const APP_VERSION = "v1.4.0-" + Utilities.formatDate(new Date(), Session.getScriptTimeZone(), "yyyyMMdd.HHmm");

/**
 * CommonUtils: Shared utility methods for string processing and HTML manipulation.
 */
const CommonUtils = {
  /**
   * Debounces a function execution.
   */
  debounce(func, wait) {
    let timeout;
    return function(...args) {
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
    const a = Math.sin(dLat/2) * Math.sin(dLat/2) +
              Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) * 
              Math.sin(dLon/2) * Math.sin(dLon/2);
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1-a));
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
    const { cityInput, lat, lon, weatherMode, userWeight, dogWeight, dogComing } = params;
    
    const isObject = (typeof cityInput === 'object' && cityInput !== null);
    const locName = isObject ? cityInput.name : cityInput;
    const effectiveLat = isObject ? (cityInput.lat ?? lat) : lat;
    const effectiveLon = isObject ? (cityInput.lon ?? lon) : lon;

    const trimmedLoc = (locName || "").trim();

    // Location Validation
    if (weatherMode !== 'manual') {
      const hasCoords = (effectiveLat !== null && effectiveLon !== null);
      if (!trimmedLoc && !hasCoords) throw new Error("Please enter a destination to fetch the forecast.");
      if (trimmedLoc.length < 2 && !hasCoords) throw new Error("Location name is too short. Please enter a valid city or coordinates.");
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
        throw new Error(`Please select a dog weight between ${DOG.MIN}kg and ${DOG.MAX}kg.`);
      }
    }
    return { ...params, cityInput: trimmedLoc, lat: effectiveLat, lon: effectiveLon };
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
    if (!params) return;
    try {
      const props = PropertiesService.getUserProperties();
      // Prune heavy properties to stay within PropertiesService limits
      const safeParams = { ...params };
      delete safeParams.clientOverrides;
      delete safeParams.clientPackedState;
      delete safeParams.clientAnswers;

      // Anchor the draft to an absolute date for future intelligence
      if (!safeParams.originalToday) {
        safeParams.originalToday = MissionWindowService.getTodayString();
      }

      // Update recent locations
      if (params.cityInput && params.cityInput.trim()) {
          let recentLocations = this.getRecentLocations();
          const newLocationName = params.cityInput.trim();
          // Remove if already exists to move it to the top
          recentLocations = recentLocations.filter(loc => loc.name.toLowerCase() !== newLocationName.toLowerCase());
      
             // Try to include coordinates if available in params (often passed from client state)
          recentLocations.unshift({ name: newLocationName, lastUsed: Date.now(), lat: params.lat, lon: params.lon });
          recentLocations = recentLocations.slice(0, this.MAX_RECENT_LOCATIONS); // Keep only the latest N

          props.setProperty('RECENT_LOCATIONS', JSON.stringify(recentLocations));
      }
      props.setProperty('LAST_MISSION_PARAMS', JSON.stringify(safeParams));
    } catch (e) { console.warn("Session save failed:", e.message); }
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
    const props = PropertiesService.getUserProperties();
    const stored = props.getProperty('RECENT_LOCATIONS');
    try {
        return stored ? JSON.parse(stored) : [];
    } catch (e) {
        console.error("Error parsing RECENT_LOCATIONS:", e.message);
        return [];
    }
  },
  /**
   * Internal helper to create a unique fingerprint for a specific mission setup.
   */
  _generateCacheKey(p) {
    const syncTs = PropertiesService.getScriptProperties().getProperty("LAST_SYNC_TIMESTAMP") || "0";
    const rawKey = `${p.activity}_${p.cityInput}_${p.weatherMode}_${p.sleepMode}_${p.duration}_${p.startDate}_${p.mockScenario}_${syncTs}`;
    // Generate a deterministic MD5 hash to ensure key length < 250 characters
    const signature = Utilities.computeDigest(Utilities.DigestAlgorithm.MD5, rawKey);
    return "PLAN_" + signature.map(byte => (byte < 0 ? byte + 256 : byte).toString(16).padStart(2, '0')).join('');
  },

  setLocked(isLocked) {
    const props = PropertiesService.getUserProperties();
    props.setProperty('IS_TRIP_LOCKED', isLocked ? 'true' : 'false');
    
    if (isLocked) {
      // If locking (committing), set the trip start timestamp if it's missing
      if (!props.getProperty('TRIP_STARTED_AT')) {
        const now = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), "yyyy-MM-dd HH:mm");
        props.setProperty('TRIP_STARTED_AT', now);
      }
    } else {
      // If trip is unlocked, clear the start timestamp as it's no longer "active"
      props.deleteProperty('TRIP_STARTED_AT');
    }
  },

  getLocked() {
    return PropertiesService.getUserProperties().getProperty('IS_TRIP_LOCKED') === 'true';
  },
  getDeployedAt() {
    return PropertiesService.getUserProperties().getProperty('TRIP_STARTED_AT') || '';
  },

  clear() {
    const props = PropertiesService.getUserProperties();
    props.deleteProperty('IS_TRIP_LOCKED');
    props.deleteProperty('TRIP_STARTED_AT');
    props.deleteProperty('PACKED_ITEMS');
    clearLastResult();
  }
};

const PackingService = {
  getPackedMap() {
    const stored = PropertiesService.getUserProperties().getProperty('PACKED_ITEMS');
    if (!stored) return {};
    let parsed;
    try { parsed = JSON.parse(stored); } catch (e) { return {}; }
    
    if (Array.isArray(parsed)) {
      // Migration: Convert legacy array to map for O(1) performance
      const map = {};
      parsed.forEach(item => { if (item) map[item] = true; });
      return map;
    }
    return parsed || {};
  },
  setPackedMap(map) {
    PropertiesService.getUserProperties().setProperty('PACKED_ITEMS', JSON.stringify(map));
  },
  getPackedItems() {
    return Object.keys(this.getPackedMap());
  },
  setPackedItems(items) {
    const map = {};
    items.forEach(item => { if (item) map[item] = true; });
    this.setPackedMap(map);
  },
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
function getGearData(activity, manualTemp, cityInput, lat = null, lon = null, weatherMode = 'live', sleepMode = "none", duration, dogComing, userWeight, dogWeight, forceRefresh = false, startDate = "0", mockScenario = "clear", clientOverrides = {}, clientSettings = {}, clientPackedState = {}, clientBriefingOrder = [], clientAnswers = {}) {
  try {
    console.log(`> [RPC] Trip Planning: Loc="${cityInput}", Act="${activity}", Mode="${weatherMode}", Duration="${duration}"`);
    
    const props = PropertiesService.getUserProperties();
    const isLocked = SessionService.getLocked();
    let forceDueToUnlock = false;

    // Detect if we just unlocked and the data is older than 30 minutes
    if (!isLocked && props.getProperty('WAS_LOCKED_BEFORE') === 'true' && !forceRefresh) {
       const lastTs = parseInt(props.getProperty('LAST_RESULT_TS') || '0');
       if (Date.now() - lastTs > 1800000) { // 30 mins
         forceDueToUnlock = true;
       }
       props.deleteProperty('WAS_LOCKED_BEFORE');
    }
    
    if (forceRefresh) {
      console.log("> [RPC] Force refresh requested. Clearing Trip Lock...");
      SessionService.setLocked(false);
    }


    let params = { activity, manualTemp, cityInput, lat, lon, sleepMode, duration, dogComing, userWeight, dogWeight, startDate, weatherMode, mockScenario, clientOverrides, clientSettings, clientPackedState, clientBriefingOrder, answers: clientAnswers };

    // Perform validation and normalization
    params = InputValidator.validateMissionParams(params);

    if (!forceRefresh && !forceDueToUnlock) {
      const cachedResult = SessionService.getResult(params);
      if (cachedResult) {
        cachedResult.isNewTrip = false;
        return cachedResult;
      }
    }

    SessionService.saveParams(params);

    // Mark as new trip so the planner and presenter can trigger initialization logic
    params.isNewTrip = true;

    // Use client-provided settings and overrides
    const planner = new MissionPlanner(ServiceRegistry.getGearRepository(), clientSettings);
    const result = planner.plan(params, forceRefresh || forceDueToUnlock);
    
    if (forceDueToUnlock) {
      result.weatherRefreshedOnUnlock = true;
    }

    // Mark this as a new trip since no cached result was found.
    result.isNewTrip = true;

    // Store timestamp for staleness check
    props.setProperty('LAST_RESULT_TS', Date.now().toString());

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
    return result;
  } catch(e) {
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

function getLastMissionState() {
  const props = PropertiesService.getUserProperties();
  
  // Recover last used mission parameters if available on the server
  const savedParams = props.getProperty('LAST_MISSION_PARAMS');
  let lastParams = savedParams ? JSON.parse(savedParams) : null;
  let notification = null;

  // Intelligence: Re-anchor the draft to the current clock
  if (lastParams && lastParams.originalToday) {
    const originalIdx = lastParams.startDate;
    const reanchoredIdx = MissionWindowService.reanchorStart(lastParams.startDate, lastParams.originalToday);

    if (reanchoredIdx === null) {
      console.log("> [SESSION] Past trip detected. Wiping stale draft.");
      props.deleteProperty('LAST_MISSION_PARAMS');
      lastParams = null; 
    } else {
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
    mockScenario: "clear"
  };

  // Prepare trip inspiration for the initial dashboard screen
  let inspirationHtml = "";
  try {
    const loc = SituationReportPresenter._selectInspirationLocation({ cityInput: "" });
    if (loc) {
      const choice = {
        badge: '🌲 ADVENTURE IDEA',
        icon: '🥾',
        text: `Exploration near <span class="insp-highlight-loc">${loc.name.split(',')[0]}</span>`,
        img: loc.img || 'https://images.unsplash.com/photo-1464822759023-fed622ff2c3b?w=600',
        place: loc,
        activity: 'Hiking 🏔️',
        time: '2',
        fromTo: 'ADVENTURE OPPORTUNITY'
      };
      inspirationHtml = SituationReportView.renderInspirationCard(choice);
    }
  } catch (e) { 
    console.warn("> [SYSTEM] Initial inspiration prep failed:", e.message); 
  }

  return {
    params: lastParams || defaults,
    result: lastResult, 
    isLocked: SessionService.getLocked(),
    deployedAt: SessionService.getDeployedAt(),
    inspirationHtml: inspirationHtml,
    notification: notification
  };
}

/**
 * RPC Bridge: Renders a trip inspiration card for the client.
 */
function globalRenderInspirationCard(choice) {
  return SituationReportView.renderInspirationCard(choice);
}

/**
 * Updates the mission lock state and flags potential staleness on unlock.
 */
function setMissionLockState(isLocked) {
  const currentLock = SessionService.getLocked();
  if (currentLock && !isLocked) {
    PropertiesService.getUserProperties().setProperty('WAS_LOCKED_BEFORE', 'true');
  }
  SessionService.setLocked(isLocked);
  return true;
}

function clearTripState() { SessionService.clear(); }

function clearLastResult() { 
  const props = PropertiesService.getUserProperties();
  // The full result object is no longer stored in PropertiesService.
  // Only parameters and lock state are managed server-side.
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
    const files = DriveApp.getFilesByName("UL Hiking System.xlsx");
    if (files.hasNext()) {
      const file = files.next();
      const date = Utilities.formatDate(file.getLastUpdated(), Session.getScriptTimeZone(), "yyyy-MM-dd HH:mm");
      return { exists: true, date: date, name: file.getName() };
    }
    return { exists: false, date: null };
  } catch (e) {
    return { exists: false, error: e.message };
  }
}

/**
 * Fallback RPC: Imports data from the Excel file in Drive if sheets are missing.
 * Note: Requires Advanced Drive Service for seamless conversion, 
 * or utilizes temp file creation logic.
 */
function importFromExcelFallback() {
  try {
    const files = DriveApp.getFilesByName("UL Hiking System.xlsx");
    if (!files.hasNext()) throw new Error("Excel file 'UL Hiking System.xlsx' not found in Drive.");
    
    const excelFile = files.next();
    // Convert Excel to Google Sheets (Temporary)
    const blob = excelFile.getBlob();
    const resource = {
      title: "[TEMP] Excel Import",
      mimeType: MimeType.GOOGLE_SHEETS
    };
    
    // This uses the Drive API to convert the file
    const tempFile = Drive.Files.insert(resource, blob);
    const tempSs = SpreadsheetApp.openById(tempFile.id);
    
    // Sync logic similar to PackWizard import
    const clothingData = tempSs.getSheetByName(CONFIG.SHEETS.CLOTHING).getDataRange().getValues(); // Uses new CONFIG.SHEETS
    const sleepData = tempSs.getSheetByName(CONFIG.SHEETS.SLEEP).getDataRange().getValues();     // Uses new CONFIG.SHEETS
    
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    ss.getSheetByName(CONFIG.SHEETS.CLOTHING).clear().getRange(1,1,clothingData.length, clothingData[0].length).setValues(clothingData);
    ss.getSheetByName(CONFIG.SHEETS.SLEEP).clear().getRange(1,1,sleepData.length, sleepData[0].length).setValues(sleepData);
    
    // Cleanup
    Drive.Files.remove(tempFile.id);
    setSyncTimestamp();
    
    return { success: true, message: "Successfully synced from Excel fallback." };
  } catch (e) {
    return ErrorHandler.format(e);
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
    const props = PropertiesService.getUserProperties().getProperties();
    let bytes = 0;
    for (const key in props) {
      bytes += key.length + String(props[key]).length;
    }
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

    // Clear all USER properties (gear overrides, settings, saved locations/FAVORITE_PLACES)
    PropertiesService.getUserProperties().deleteAllProperties();
    console.log("> [SYSTEM] All User Properties and Saved Locations wiped.");

    // Clear SCRIPT properties selectively (preserve API keys)
    const scriptProps = PropertiesService.getScriptProperties();
    const keys = scriptProps.getKeys();

    keys.forEach(key => {
      if (key !== "OPENWEATHER_KEY" && key !== "NASA_API_KEY" && key !== "IPGEOLOCATION_KEY")  { // preserve important keys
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
function saveWeightOverrides(overrides) {
  PropertiesService.getUserProperties().setProperty('GEAR_WEIGHT_OVERRIDES', JSON.stringify(overrides));
}

/**
 * Retrieves the user's custom weight overrides.
 */
function getWeightOverrides() {
  const stored = PropertiesService.getUserProperties().getProperty('GEAR_WEIGHT_OVERRIDES');
  return stored ? JSON.parse(stored) : {};
}

/**
 * Deletes all custom weight overrides.
 */
function resetWeightOverrides() {
  PropertiesService.getUserProperties().deleteProperty('GEAR_WEIGHT_OVERRIDES');
}

/**
 * Updated to support weight, consumable, and worn status.
 */
function updateSingleWeightOverride(name, weight, isConsumable, isWorn, category) {
  const overrides = getWeightOverrides();
  // Clean name to remove icons for consistent mapping in User Properties
  const cleanKey = name.replace(APP_CONSTANTS.REGEX.EMOJI, '').trim();
  overrides[cleanKey] = { weight, isConsumable, isWorn, category };
  saveWeightOverrides(overrides);
}

/**
 * Global App Settings (e.g. UL Target)
 */
function saveUserSettings(settings) {
  PropertiesService.getUserProperties().setProperty('USER_APP_SETTINGS', JSON.stringify(settings));
}

function getUserSettings() {
  const stored = PropertiesService.getUserProperties().getProperty('USER_APP_SETTINGS');
  const defaults = { ulTarget: APP_CONSTANTS.SCORE_THRESHOLDS.UL_TARGET_WEIGHT };
  return stored ? JSON.parse(stored) : defaults;
}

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
    const repo = ServiceRegistry.getGearRepository();
    const masterGear = repo.getMasterGearValues(); 
    if (!masterGear || masterGear.length < 2) return [];

    return masterGear.slice(1).map(row => ({
      name: row[0] ? row[0].toString().trim() : "",
      displayName: row[1] ? row[1].toString().trim() : "", // New column for Display Name
      weight: parseFloat(row[2]) || 0, // Shifted index
      category: row[3] || "Other", // Shifted index
      isConsumable: row[4] === true || row[4] === "TRUE", // Shifted index
      isWorn: row[5] === true || row[5] === "TRUE", // Shifted index
      icon: row[6] || "📦", // Shifted index
      desc: row[7] || "", // Shifted index
      tempRange: row[8] || "", // Shifted index
      imgUrl: row[9] || "" // Shifted index
    })).filter(i => !!i.name);
  } catch (e) {
    console.error("Failed to fetch rich gear library:", e.message);
    return [];
  }
}

/**
 * Appends a custom item to the user's Master Gear sheet for future trips.
 */
function saveCustomItemToLibrary(item) {
  try {
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const sheet = ss.getSheetByName("Master Gear") || ss.insertSheet("Master Gear");
    if (sheet.getLastRow() === 0) {
      sheet.appendRow(["Item Name", "Display Name", "Weight", "Category", "Consumable", "Worn", "Icon", "Description", "Temp Range", "Image URL"]);
    }
    
    sheet.appendRow([item.name, item.displayName || '', item.weight, item.category, item.isConsumable, item.isWorn, item.icon, item.desc, item.tempRange, item.imgUrl]);
    return true;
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
  const props = PropertiesService.getUserProperties();
  const propKey = `${section.toUpperCase()}_LOGIC_OVERRIDES`;
  const overrides = JSON.parse(props.getProperty(propKey) || '{}');
  overrides[ruleKey] = gearObject; // Store the entire gear object
  props.setProperty(propKey, JSON.stringify(overrides));
  return true;
}

function resetGearOverride(section, ruleKey) {
  const props = PropertiesService.getUserProperties();
  const propKey = `${section.toUpperCase()}_LOGIC_OVERRIDES`;
  const overrides = JSON.parse(props.getProperty(propKey) || '{}');
  delete overrides[ruleKey];
  props.setProperty(propKey, JSON.stringify(overrides));
}

/**
 * RPC for Settings: Compiles the full logic table (Sheet + Overrides)
 */
function getClothingLogicData() {
  return GearLogicService.getClothingLogicData();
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

    const header = sheetValues[0];
    const activityColIdx = header.indexOf("Activity");
    const tempRangeColIdx = header.indexOf("Temp Range");
    const targetCategoryColIdx = header.findIndex(h => h.toLowerCase().includes(gearCategoryKey.toLowerCase())); // More flexible search

    if (activityColIdx === -1 || tempRangeColIdx === -1 || targetCategoryColIdx === -1) {
      console.warn(`Missing expected column in sheet for category keyword: ${gearCategoryKey}`);
      return [];
    }

    const alternatives = new Map(); // Use a Map to store unique items by name
    const targetActivity = activity.split(' ')[0].toLowerCase(); // e.g. "Hiking" from "Hiking 🏔️"

    sheetValues.slice(1).forEach(row => {
      const sheetActivity = (row[activityColIdx] || "").toString().toLowerCase();
      // More robust matching: Check if sheet activity name is contained within the app activity label
      if (sheetActivity.includes(targetActivity)) {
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
function getGearLogicHtml() {
  try {
    const rules = getClothingLogicData();
    return GearLogicManagerComponent.render(rules);
  } catch (e) {
    console.error("Logic Manager HTML Gen Error:", e);
    return `<div style="padding:20px; color:#ff7675;">Failed to generate logic view.</div>`;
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
 * RPC to export the mission report as a PDF.
 * @param {Object} missionResult - The mission result data including journalTechNotes.
 * @returns {string} Base64 encoded PDF data.
 */
/**
 * Export mission result to PDF format
 * @param {Object} missionResult - The mission result data to be exported
 * @returns {Promise} A promise that resolves with the exported PDF data
 */
function exportMissionPdf(missionResult) {
  return JournalService.exportPdf(missionResult);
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
  return JournalService.exportJournalPdf(missionResult);
}
/**
 * Retrieves all stored trip logs.
 */
function getTripLogs() {
  return JournalService.getLogs();
}

/**
 * Deletes a specific trip log entry by index.
 * @param {number} index - The index of the log to delete.
 */
function deleteTripLog(index) {
  return JournalService.deleteLog(index);
}
/**
 * RPC to fetch all data required for the inspiration card in a single call.
 */
function getInspirationData(userLocName, userLat, userLon, weatherMode, forceRefresh) {
  const favoritePlaces = getFavoritePlaces(null, null); // Fetch without client-side lat/lon for distance calculation
  const astroEventsData = getAstroEventsData({ name: userLocName, lat: userLat, lon: userLon }, weatherMode, forceRefresh);

  let discoveryPlaces = [];
  if (userLat && userLon) {
    discoveryPlaces = fetchNearbyLocations(userLat, userLon, false, 10000, 'all');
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
    'This will push all current data from "Clothing & Activities", "Sleep System", and "Master Gear" to MongoDB.\n\n' +
    'Ensure your Node.js server and ngrok tunnel are active.\n\nProceed?', 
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
      const response = UrlFetchApp.fetch(`${CONFIG.API_CONFIG.BASE_URL}/gear/seed`, {
        method: "post",
        contentType: "application/json",
        headers: { "Authorization": `Bearer ${CONFIG.API_CONFIG.AUTH_TOKEN}` },
        payload: JSON.stringify({ category: name, rows: rows }),
        muteHttpExceptions: true
      });

      if (response.getResponseCode() === 200) {
        log += `✅ ${name}: ${rows.length} rows migrated.\n`;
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
function getFavoritePlaces(lat = null, lon = null, sortBy = 'title') {
  console.log(`> [BUCKET-SERVER] === Entering getFavoritePlaces function ===`); // New log for entry confirmation
  console.log(`> [BUCKET] getFavoritePlaces called. Lat: ${lat}, Lon: ${lon}, Sort: ${sortBy}`);

  const props = PropertiesService.getUserProperties();
  const stored = props.getProperty('FAVORITE_PLACES');
    console.log(`> [BUCKET] Raw storage retrieval length: ${stored ? stored.length : 0} chars.`);

   let favorites = [];
  try {
    favorites = stored ? JSON.parse(stored) : [];
    if (!Array.isArray(favorites)) {
      console.warn("> [BUCKET] Data retrieved is not an array. Resetting to empty.");
      favorites = [];
    }
  } catch (e) { favorites = []; }
  
    // Enrich with distance if user location is known
  if (lat !== null && lon !== null) {
    favorites.forEach(f => {
      if (f.lat && f.lon) f.distance = CommonUtils.calculateDistance(lat, lon, f.lat, f.lon);
    });
  }

  // Proximity lookup is now decoupled and handled client-side via fetchNearbyLocations 
  // to ensure the initial load of saved locations is near-instant.
  return favorites;
}

/**
 * RPC to fetch nearby interesting locations for the inspiration engine.
 */
function fetchNearbyLocations(lat, lon, forceMock = false, radius = 10000, category = 'all') {
  const timestamp = new Date().toLocaleTimeString();
  console.log(`> [NEARBY-SERVER] Discovery Scan Initiated @ ${timestamp}`);
  console.log(`> [NEARBY-SERVER] Params -> Lat: ${lat}, Lon: ${lon}, Radius: ${radius}m, Category: ${category}`);
  
  try {
    if (forceMock === true || forceMock === "true") {
      return getMockNearbySpots(lat, lon);
    }

    // Primary Fallback: OpenStreetMap (Overpass API)
    // No radius limit, free, and excellent for outdoor features.
    console.log(`> [NEARBY-SERVER] BREADCRUMB: Scanning OpenStreetMap (Overpass)...`);
    const osmResults = fetchOSMNearby(lat, lon, radius, category);
    if (osmResults && osmResults.length > 0) return osmResults;

    // Final Fallback: Wikipedia (Hard 10km limit)
    console.log(`> [NEARBY-SERVER] BREADCRUMB: Final fallback to Wikipedia...`);
    return fetchWikipediaNearby(lat, lon, radius);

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
        isLocal: true,
        priority: priority,
        category: mainCategory
      };
    }).filter(i => !!i);

    // Optional: Enrich the top few results with images from Wikipedia for better visuals
    items.slice(0, 5).forEach(item => {
      const wikiImg = getWikipediaPageImage(item.name);
      if (wikiImg) item.img = wikiImg;
    });

    return items.sort((a, b) => b.priority - a.priority);
  } catch (e) {
    console.error(`> [NEARBY-SERVER] OSM Helper Failed: ${e.message}`);
    return [];
  }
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
 * RPC to toggle the 'isFavorite' status of a bucket list item.
 */
function toggleFavoriteMarker(name, isFav) {
  let places = getFavoritePlaces(null, null);
  const target = name.trim().toLowerCase();
  const idx = places.findIndex(p => p.name && p.name.trim().toLowerCase() === target);
  
  if (idx > -1) {
    places[idx].isFavorite = isFav;
    PropertiesService.getUserProperties().setProperty('FAVORITE_PLACES', JSON.stringify(places));
    return true;
  }
  return false;
}

/**
 * Consolidated RPC: Validates, enriches, and saves a favorite place in one trip.
 * Significantly improves "Add" speed by reducing round-trips.
 */
function addFavoritePlaceEnriched(queryOrInfo, lat = null, lon = null) {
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

    saveFavoritePlace(place);
    return { success: true, name: validation.name, place: place };
  } catch (e) {
    return { success: false, error: e.message };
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

function saveFavoritePlace(place) {
  console.log(`> [BUCKET] saveFavoritePlace initiated for: ${place?.name}`);
  // Force retrieval of only saved items by passing nulls to bypass discovery merging
  let places = getFavoritePlaces(null, null);
  console.log(`> [BUCKET] Existing persistent records before save: ${places.length}`);
  if (!Array.isArray(places)) places = [];
    const target = place.name.trim().toLowerCase();

  const existing = places.findIndex(p => p.name && p.name.trim().toLowerCase() === target);
  if (existing > -1) {
      console.log(`> [BUCKET] Updating existing record at index ${existing}.`);
    places[existing] = place;
  } else { 
    console.log(`> [BUCKET] Adding new unique record.`);
    places.push(place);
  }

  console.log(`> [BUCKET] Writing to PropertiesService: ${place.name} (${place.lat}, ${place.lon})`);
  PropertiesService.getUserProperties().setProperty('FAVORITE_PLACES', JSON.stringify(places));  
  console.log(`> [BUCKET] Save complete. New list size: ${places.length}`);
  return true;
}

function updateFavoriteNote(name, note) {
  const places = getFavoritePlaces(null, null); // Skip distance calculations for data update
  const target = name.trim().toLowerCase();
  const idx = places.findIndex(p => p.name.trim().toLowerCase() === target);
  if (idx > -1) {
    places[idx].note = note;
    PropertiesService.getUserProperties().setProperty('FAVORITE_PLACES', JSON.stringify(places));
    return true;
  }
  return false;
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

function deleteFavoritePlace(name) {
  let places = getFavoritePlaces(null, null);
  if (!Array.isArray(places)) return true;

  const target = name.trim().toLowerCase();
  const filtered = places.filter(p => p.name && p.name.trim().toLowerCase() !== target);
  PropertiesService.getUserProperties().setProperty('FAVORITE_PLACES', JSON.stringify(filtered));
  return true;
}

/**
 * RPC to remove a specific location from the user's recent history.
 */
function deleteRecentLocation(name) {
  try {
    const props = PropertiesService.getUserProperties();
    let recentLocations = SessionService.getRecentLocations();
    const target = (name || "").trim().toLowerCase();
    
    const filtered = recentLocations.filter(loc => (loc.name || "").trim().toLowerCase() !== target);
    props.setProperty('RECENT_LOCATIONS', JSON.stringify(filtered));
    return { success: true };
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
  PropertiesService.getUserProperties().deleteProperty('FAVORITE_PLACES');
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
function showBucketListDialog(isSelectionDisabled = false) {
  const template = HtmlService.createTemplateFromFile('Dialog_SavedLocation');
  template.isSelectionDisabled = isSelectionDisabled;
  return template.evaluate().getContent();
}

/**
 * RPC to save multiple places to the user's favorites in a single operation.
 * Handles deduplication against existing saved records.
 */
function saveMultipleFavoritePlaces(newPlaces) {
  if (!Array.isArray(newPlaces) || newPlaces.length === 0) return false;
  console.log(`> [PLACES] Batch saving ${newPlaces.length} trip spots.`);
  
  const props = PropertiesService.getUserProperties();
  const stored = props.getProperty('FAVORITE_PLACES');
  let favorites = [];
  try {
    favorites = stored ? JSON.parse(stored) : [];
    if (!Array.isArray(favorites)) favorites = [];
  } catch (e) { favorites = []; }

  newPlaces.forEach(place => {
    const target = (place.name || "").trim().toLowerCase();
    if (!target) return;
    const exists = favorites.some(f => (f.name || "").trim().toLowerCase() === target);
    if (!exists) favorites.push({ ...place, isFavorite: false, note: '' });
  });

  props.setProperty('FAVORITE_PLACES', JSON.stringify(favorites));
  return true;
}

/**
 * RPC: Returns professional HTML cards for the user's bucket list.
 */
function getSavedLocationsHtml(lat = null, lon = null, isSelectionDisabled = false) {
  try {
    const places = getFavoritePlaces(lat, lon);
    if (!places.length) return `<div style="text-align:center; padding:40px; opacity:0.5;">🌟 Your bucket list is empty. Add locations to start planning!</div>`;
    
    return places.map(p => SituationReportView.renderLocationCard(p, false, isSelectionDisabled)).join('');
  } catch (e) { return `<div style="color:#ff7675;">Failed to load saved locations.</div>`; }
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