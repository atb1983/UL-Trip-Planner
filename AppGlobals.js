/**
 * Application Versioning
 */
const APP_VERSION = "v1.4.0-2024.04.28"; // UI: Integrated Checklist into Briefing

/**
 * GearUtils: Shared utility methods for gear processing.
 */
const GearUtils = {
  normalize(s) {
    if (!s) return "";
    return s.toString()
      .replace(/<[^>]*>?/gm, '') // Strip HTML tags
      .replace(/[\u2700-\u27BF]|[\uE000-\uF8FF]|\uD83C[\uDC00-\uDFFF]|\uD83D[\uDC00-\uDFFF]|[\u2011-\u26FF]|\uD83E[\uDD10-\uDDFF]/g, '') // Strip Emojis
      .replace(/\b(ul|ultra-light|ultralight|technical|standard|extra|heavy duty|heavy|light|thin|thick)\b/gi, '') // Strip UL modifiers
      .replace(/\s+/g, ' ') // Collapse extra whitespace
      .trim()
      .toLowerCase();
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
    const { cityInput, weatherMode, userWeight, dogWeight, dogComing } = params;
    const trimmedLoc = (cityInput || "").trim();

    // Location Validation
    if (weatherMode !== 'manual') {
      if (!trimmedLoc) throw new Error("Please enter a destination to fetch the forecast.");
      if (trimmedLoc.length < 2) throw new Error("Location name is too short. Please enter a valid city or coordinates.");
    }

    // Weight Validation
    const parsedUserWeight = parseFloat(userWeight);
    if (isNaN(parsedUserWeight) || parsedUserWeight <= 0) {
      throw new Error("Please enter a valid weight for the user.");
    }
    const parsedDogWeight = parseFloat(dogWeight);
    if (dogComing && (isNaN(parsedDogWeight) || parsedDogWeight <= 0)) {
      throw new Error("Please enter a valid weight for your dog.");
    }
    return { ...params, cityInput: trimmedLoc };
  }
};

/**
 * Includes a file's content into the template.
 * Using createTemplateFromFile ensures nested includes are also evaluated.
 */
function include(filename) {
  try {
    return HtmlService.createTemplateFromFile(filename).evaluate().getContent();
  } catch (e) {
    return `<!-- Error including ${filename}: ${e.message} -->`;
  }
}

/**
 * AppGlobals: RPC Entry points, Error Handling, and Session Management
 */
const ErrorHandler = {
  format(e) {
    const stack = e.stack || "";
    const match = stack.match(/at\s+(?:[^\s]+\s+)?\(?([^:\s]+):(\d+)/);
    let fileName = e.fileName || (match ? match[1] : "macros");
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
  saveParams(params) { 
    // Mission parameters are now managed client-side in localStorage to minimize PropertiesService usage.
    // Server-side persistence for raw parameter state is discontinued.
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
        console.log(`> [CACHE] Result stored. Key: ${key.substring(0, 15)}... Size: ${(data.length / 1024).toFixed(2)}KB`);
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
    props.setProperty('IS_MISSION_LOCKED', isLocked ? 'true' : 'false');
    if (isLocked) {
      props.setProperty('MISSION_DEPLOYED_AT', new Date().toLocaleString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }));
    } else {
      props.deleteProperty('MISSION_DEPLOYED_AT');
    }
  },

  getLocked() {
    return PropertiesService.getUserProperties().getProperty('IS_MISSION_LOCKED') === 'true';
  },

  getDeployedAt() {
    return PropertiesService.getUserProperties().getProperty('MISSION_DEPLOYED_AT') || '';
  },

  clear() {
    const props = PropertiesService.getUserProperties();
    props.deleteProperty('IS_MISSION_LOCKED');
    props.deleteProperty('MISSION_DEPLOYED_AT');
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
  }
};

function onOpen() {
  const ui = SpreadsheetApp.getUi();
  const optionsMenu = ui.createMenu('⚙️ System Options')
    .addItem('🔭 Astro Events Outlook', 'showAstroEventsDialog')
    .addItem('🌙 Lunar Phase Forecast', 'showLunarPhaseDialog')
    .addItem('🤖 Gear Logic Manager', 'showLogicManagerDialog')
    .addItem('⚖️ Gear Weight Settings', 'showSettingsDialog')
    .addSeparator();

  // Only show migration option if currently using Sheets
  if (CONFIG.DATA_SOURCE === 'SHEETS') {
    optionsMenu.addItem('📤 Migrate to MongoDB', 'confirmAndMigrateToMongo')
               .addSeparator();
  }

  optionsMenu.addItem('🧹 Clear Cache & Fix Errors', 'confirmAndClearAllCaches');

  ui.createMenu('🏔️ Trip Planner')
    .addItem('🏔️ Plan my Adventure', 'showGearDialog')
    .addItem('🔄 Sync My Gear', 'showSyncDialog')
    .addSeparator()
    .addSubMenu(optionsMenu)
    .addToUi();
}

/**
 * Web App Entry Point.
 * Serves the UI from Dialog.html.
 */
function doGet() {
  return HtmlService.createTemplateFromFile('Dialog')
    .evaluate().setTitle('UL Adventure Planner')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL)
    .addMetaTag('viewport', 'width=device-width, initial-scale=1');
}

function showGearDialog() {
  // Using the exact casing 'Dialog' is critical.
  const html = HtmlService.createTemplateFromFile('Dialog')
      .evaluate()
      .setWidth(1100)
      .setHeight(850);

  SpreadsheetApp.getUi().showModalDialog(html, 'Adventure Planner');
}

function showAstroEventsDialog(loc = null) {
  const template = HtmlService.createTemplateFromFile('AstroEventsDialog');
  
  // Auto-detect location for initial UI state, matching Step 2 logic
  const state = getLastMissionState();
  const weatherMode = state.params?.weatherMode || "live";
  let target = loc;

  if (weatherMode === 'mock') target = "Mock City";
  else if (!target) target = state.result?.weather?.location || state.params?.cityInput || "London";

  // Extract coordinates for Stellarium links (defaults to Madrid for fresh starts)
  const coords = state.result?.weather?.coord || { lat: 40.41, lon: -3.70 };
  template.initialCoords = JSON.stringify(coords);

  // Pass already fetched astro events if available for instant loading
  const lastResult = state.result;
  const initialEvents = lastResult?.weather?.astroEvents || [];
  template.events = JSON.stringify(initialEvents);

  template.initialLocation = target;
  template.weatherMode = weatherMode;

  const html = template.evaluate()
      .setWidth(750)
      .setHeight(650);

  try {
    SpreadsheetApp.getUi().showModalDialog(html, 'Astronomical Events Outlook');
  } catch (e) {
    return html.getContent();
  }
}

function showLunarPhaseDialog(loc = null) {
  const template = HtmlService.createTemplateFromFile('LunarPhaseDialog');

  // Auto-detect location for initial UI state, matching Step 2 logic
  const state = getLastMissionState();
  const weatherMode = state.params?.weatherMode || "live";
  let target = loc;

  if (weatherMode === 'mock') target = "Mock City";
  else if (!target) target = state.result?.weather?.location || state.params?.cityInput || "London";

  // Extract coordinates for Stellarium links (defaults to Madrid for fresh starts)
  const coords = state.result?.weather?.coord || { lat: 40.41, lon: -3.70 };
  template.initialCoords = JSON.stringify(coords);

  // Pass already fetched astro events if available from the last mission result
  const lastResult = getLastMissionState().result;
  const initialEvents = lastResult?.weather?.astroEvents || []; // Ensure it's an array
  template.events = JSON.stringify(initialEvents); // Renamed variable

  template.initialLocation = target;
  template.weatherMode = weatherMode;

  const html = template.evaluate()
      .setWidth(750)
      .setHeight(650);

  try {
    SpreadsheetApp.getUi().showModalDialog(html, 'Lunar Phase Forecast');
  } catch (e) {
    return html.getContent();
  }
}

function showSettingsDialog() {
  const template = HtmlService.createTemplateFromFile('SettingsDialog');
  template.initialData = getSettingsData();
  const html = template.evaluate();
  try {
    SpreadsheetApp.getUi().showModalDialog(html.setWidth(850).setHeight(750), 'Gear Weight Settings');
  } catch (e) {
    // showModalDialog fails when running as a standalone Web App.
    // Return evaluated HTML content string for the client-side to render an overlay.
    return html.getContent();
  }
}

/**
 * Shows the standalone Gear Logic Manager dialog.
 */
function showLogicManagerDialog() {
  const template = HtmlService.createTemplateFromFile('SettingsDialog');
  // We flag this so the HTML knows to scroll straight to the Logic Manager
  template.initialData = { ...getSettingsData(), focusLogic: true };
  const html = template.evaluate();
  try {
    SpreadsheetApp.getUi().showModalDialog(html.setWidth(900).setHeight(750), '🤖 Gear Logic Manager');
  } catch (e) {
    return html.getContent();
  }
}

function showSyncDialog() {
  const template = HtmlService.createTemplateFromFile('SyncDialog');
  const html = template.evaluate()
      .setWidth(500)
      .setHeight(450);

  try {
    SpreadsheetApp.getUi().showModalDialog(html, 'Sync PackWizard Library');
  } catch (e) {
    return html.getContent();
  }
}

/**
 * Main RPC bridge called from Dialog.html
 */
function getGearData(activity, manualTemp, cityInput, weatherMode, sleepMode = "none", duration, dogComing, userWeight, dogWeight, forceRefresh = false, startDate = "0", mockScenario = "clear") {
  try {
    console.log(`> [RPC] getGearData initiated: Loc="${cityInput}", Act="${activity}", Mode="${weatherMode}", Duration="${duration}"`);

    const props = PropertiesService.getUserProperties();
    const isLocked = SessionService.getLocked();
    let forceDueToUnlock = false;

    // Detect if we just unlocked and the data is older than 30 minutes
    if (!isLocked && props.getProperty('WAS_LOCKED_BEFORE') === 'true' && !forceRefresh) { // Only check staleness if not already forcing refresh
       const lastTs = parseInt(props.getProperty('LAST_RESULT_TS') || '0');
       if (Date.now() - lastTs > 1800000) { // 30 mins
         forceDueToUnlock = true;
       }
       props.deleteProperty('WAS_LOCKED_BEFORE');
    }
    
    if (forceRefresh) {
      console.log("> [RPC] Force refresh requested. Clearing Mission Lock...");
      SessionService.setLocked(false);
    }


    let params = { activity, manualTemp, cityInput, sleepMode, duration, dogComing, userWeight, dogWeight, startDate, weatherMode, mockScenario };

    // Perform validation and normalization
    params = InputValidator.validateMissionParams(params);

    // Cache Lookup: Bypass if forceRefresh is active or we just unlocked (requires fresh weather)
    if (!forceRefresh && !forceDueToUnlock) {
      const cachedResult = SessionService.getResult(params);
      if (cachedResult) return cachedResult;
    }

    SessionService.saveParams(params);

    const settings = getUserSettings();
    const planner = new MissionPlanner(ServiceRegistry.getGearRepository(), settings);
    const result = planner.plan(params, forceRefresh || forceDueToUnlock);
    
    if (forceDueToUnlock) {
      result.weatherRefreshedOnUnlock = true;
    }

    // Store timestamp for staleness check
    props.setProperty('LAST_RESULT_TS', Date.now().toString());

    console.log(`> [RPC] getGearData success. Items: ${result.totalList?.length || 0}. Final Weight: ${result.weight}kg.`);
    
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
function getAstroEventsData(location = null, mode = null) {
  try {
    // Prioritize passed parameters for "Fast-Path" execution
    let weatherMode = mode || "live";
    let targetLoc = location;
    const state = getLastMissionState();

    // Only fall back to slow session lookup if parameters are missing
    if (!location || !mode) {
      weatherMode = mode || state.params?.weatherMode || "live";
      targetLoc = location || (weatherMode === 'mock' ? "Mock City" : (state.result?.weather?.location || state.params?.cityInput || "London"));
    }

    const coords = state.result?.weather?.coord || { lat: 40.41, lon: -3.70 };

    const service = ServiceRegistry.getAstroEventsService();
    // Fetch for a wide 180-day window for the standalone outlook
    const rawEvents = service.fetchEvents(targetLoc, new Date(), 180, weatherMode) || [];

    // CRITICAL: google.script.run cannot serialize Date objects. 
    // Defensive mapping to ensure a clean, flat JSON structure
    const events = rawEvents.map(ev => {
      const d = (ev.date instanceof Date) ? ev.date : new Date(ev.date);
      return {
        name: String(ev.name || "Unknown Event"),
        date: isNaN(d.getTime()) ? new Date().toISOString() : d.toISOString(),
        type: String(ev.type || "other"),
        zhr: Number(ev.zhr || 0),
        dist: ev.dist ? Number(ev.dist) : null,
        link: String(ev.link || "")
      };
    });

    console.log(`> [ASTRO] RPC Success: Sending ${events.length} events for ${targetLoc}`);

    // Return both the events and the location name for the UI
    return { events, location: targetLoc, coords: coords };
  } catch (e) {
    return ErrorHandler.format(e);
  }
}

/**
 * RPC to fetch lunar phase data for the UI.
 */
function getLunarForecastData(location = null, mode = null) {
  try {
    console.log(`> [RPC] getLunarForecastData initiated for ${location || 'Session Loc'}`);
    let forecast = [];
    let weatherMode = mode;
    let targetLoc = location;

    if (!weatherMode) {
      const state = getLastMissionState();
      weatherMode = state.params?.weatherMode || "live";
      if (!targetLoc) targetLoc = (weatherMode === 'mock') ? "Mock City" : (state.result?.weather?.location || state.params?.cityInput || "London");
    }

    const nowTs = Math.floor(Date.now() / 1000);
    // Generate 60 days of lunar data
    for (let i = 0; i < 60; i++) {
      const dt = nowTs + (i * 86400);
      const date = new Date(dt * 1000);
      // Rough approximation consistent with WeatherInteractor logic
      const phase = (dt % 2551443) / 2551443;

      // Approximate moonrise/set based on phase
      // Phase 0 (New) rises at ~06:00, Phase 0.5 (Full) rises at ~18:00
      const riseHour = (6 + (phase * 24)) % 24;
      const setHour = (riseHour + 12) % 24;
      
      const formatTime = (h) => {
        const hh = Math.floor(h);
        const mm = Math.floor((h - hh) * 60);
        return `${hh.toString().padStart(2, '0')}:${mm.toString().padStart(2, '0')}`;
      };

      forecast.push({
        date: date.toISOString(),
        phase: phase,
        moonrise: formatTime(riseHour),
        moonset: formatTime(setHour)
      });
    }

    // Ensure targetLoc is normalized for return if still null
    if (!targetLoc) targetLoc = "London";

    return { forecast, location: targetLoc };
  } catch (e) {
    return ErrorHandler.format(e);
  }
}

/**
 * RPC to add an astronomical event to the user's default Google Calendar.
 */
function addAstroEventToCalendar(name, dateString, description = "") {
  try {
    const date = new Date(dateString);
    // Create an all-day event for the celestial peak
    CalendarApp.getDefaultCalendar().createAllDayEvent(name, date, { description: description });
    return true;
  } catch (e) {
    throw new Error("Calendar Integration Failed: " + e.message);
  }
}

/**
 * RPC to toggle the packed status of a gear item.
 */
function toggleItemPacked(itemName, isPacked) {
  const packedMap = PackingService.getPackedMap();
  if (isPacked) packedMap[itemName] = true;
  else delete packedMap[itemName];
  PackingService.setPackedMap(packedMap);
  return true;
}

/**
 * RPC to toggle the packed status of multiple gear items at once.
 */
function toggleMultipleItemsPacked(itemNames, isPacked) {
  const packedMap = PackingService.getPackedMap();
  itemNames.forEach(name => {
    if (isPacked) packedMap[name] = true;
    else delete packedMap[name];
  });
  PackingService.setPackedMap(packedMap);
  return true;
}

/**
 * Sanity Check: Removes items from the packed list that no longer exist 
 * in the user's library, base gear, or valid dynamic categories (nutrition/safety).
 */
function runPackingSanityCheck() {
  try {
    const libraryNames = getSyncedGearNames();
    const baseNames = (typeof APP_CONSTANTS !== 'undefined' && APP_CONSTANTS.BASE_GEAR) ? APP_CONSTANTS.BASE_GEAR.map(g => g.name) : [];
    const dynamicKeywords = ["water", "food", "electrolytes", "sunscreen", "repellent", "tweezers", "bivy", "satellite"];
    
    const validNormNames = [...libraryNames, ...baseNames].map(n => GearUtils.normalize(n));
    const packed = PackingService.getPackedItems();
    
    const cleaned = packed.filter(itemName => {
      const norm = GearUtils.normalize(itemName);
      if (validNormNames.includes(norm)) return true;
      // Keep items that match dynamic mission keywords
      return dynamicKeywords.some(k => norm.includes(k));
    });

    if (packed.length !== cleaned.length) {
      PackingService.setPackedItems(cleaned);
    }
  } catch (e) { console.error("Sanity check failed: " + e.message); }
}

function getLastMissionState() {
  const props = PropertiesService.getUserProperties();
  // Default configuration for a fresh start: Walking selected, Solo highlighted
  const defaults = {
    activity: "Walk 🚶",
    manualTemp: "gt18",
    cityInput: "",
    weatherMode: "live",
    sleepMode: "comfort",
    duration: "day",
    dogComing: false, // Ensures "Solo" is selected
    userWeight: 75,
    dogWeight: 10,
    startDate: "0",
    mockScenario: "clear"
  };

  return {
    params: defaults,
    result: null, // Managed client-side in localStorage
    isLocked: SessionService.getLocked(),
    deployedAt: SessionService.getDeployedAt()
  };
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

function clearMissionState() { SessionService.clear(); }

function clearLastResult() { 
  const props = PropertiesService.getUserProperties();
  // The full result object is no longer stored in PropertiesService.
  // Only parameters and lock state are managed server-side.
} 

/**
 * Clears session state and re-opens the main gear dialog.
 */
function resetAppAndReloadDialog() {
  clearMissionState();
  showGearDialog();
}

function getMissionDayLabel(idx) {
  const icons = ["🗓️", "⏭️", "📅", "📆"];
  const names = ["Today", "Tomorrow", "Day After", "Following"];
  return { icon: icons[idx] || "🗓️", name: names[idx] || "FUTURE", color: "#aaa" };
}

function verifyOpenWeatherKey() {
  const key = PropertiesService.getScriptProperties().getProperty("OPENWEATHER_KEY");
  if (!key) return "Missing Key";
  try {
    // Reverted to legacy 2.5 check
    const response = UrlFetchApp.fetch(`https://api.openweathermap.org/data/2.5/weather?q=London&appid=${key}`, { muteHttpExceptions: true });
    return response.getResponseCode() === 200 ? "Valid Key" : "Invalid Key";
  } catch (e) { return ErrorHandler.format(e); }
}

function renderEnvTactics(moonPhase, windDeg, isOvernight, windSpeed, temp, humidity, month, moonrise, moonset, rain, recentRain) {
  return SituationReportView.renderEnvTacticsContent(moonPhase, windDeg, isOvernight, windSpeed, temp, humidity, month, moonrise, moonset, rain, recentRain);
}

function getSheetUrl() {
  const ss = SpreadsheetApp.getActiveSpreadsheet(); // Always uses SpreadsheetApp for this
  const sheet = ss.getSheetByName(CONFIG.SHEETS.CLOTHING); // Uses new CONFIG.SHEETS
  return ss.getUrl() + "#gid=" + (sheet ? sheet.getSheetId() : "");
}

function getLocationLabel(cityInput) {
  if (typeof cityInput === "string") return cityInput || "Manual Location";
  return "Manual Location";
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
    const totalQuota = 512000; 
    const percent = Math.min(100, (bytes / totalQuota) * 100).toFixed(1);
    return { bytes, percent, totalQuota };
  } catch (e) {
    return { bytes: 0, percent: "0.0", error: e.message };
  }
}

/**
 * Emergency Reset: Clears Script Cache and User Properties.
 * Use this if you see "TypeError" or "Server Error" after code updates.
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

    // Clear USER properties (safe loop)
    const userProps = PropertiesService.getUserProperties();
    userProps.getKeys().forEach(key => userProps.deleteProperty(key));

    // Clear SCRIPT properties selectively (preserve API keys)
    const scriptProps = PropertiesService.getScriptProperties();
    const keys = scriptProps.getKeys();

    keys.forEach(key => {
      if (key !== "OPENWEATHER_KEY" && key !== "NASA_API_KEY" && key !== "IPGEOLOCATION_KEY")  { // preserve important keys
        scriptProps.deleteProperty(key);
      }
    });

    console.log("> [SYSTEM] Reset complete.");
    return { success: true };

  } catch (e) {
    console.error("> [SYSTEM] Reset failed: " + e.message);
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
  const cleanKey = name.replace(/[\u2700-\u27BF]|[\uE000-\uF8FF]|\uD83C[\uDC00-\uDFFF]|\uD83D[\uDC00-\uDFFF]|[\u2011-\u26FF]|\uD83E[\uDD10-\uDDFF]/g, '').trim();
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
  const repo = ServiceRegistry.getGearRepository(); // Now uses the configured data source
  const sheetValues = repo.getClothingValues(); // Now uses the configured data source
  if (!sheetValues || sheetValues.length < 2) return [];
  
  const overrides = JSON.parse(PropertiesService.getUserProperties().getProperty('CLOTHING_LOGIC_OVERRIDES') || '{}');
  
  // Transform sheet rows into Rule objects
  return sheetValues.slice(1).map(row => {
    const activity = row[0];
    const temp = row[1];
    const loadout = row[2] || "comfort";
    const key = `${activity}_${temp}_${loadout}`.toLowerCase().replace(/\s+/g, '');
    return { activity, temp, loadout, key, gear: row[3], override: overrides[key] || null };
  });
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
    return SituationReportView.renderGearLogicManager(rules);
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
function exportMissionPdf(missionResult) {
  try {
    const r = missionResult;
    const loc = r.weather?.location || r.cityInput || "Manual Location";
    const date = new Date(r.timestamp || Date.now()).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
    const act = r.activity || "Mission";

    // Build a high-density, printable HTML structure containing comprehensive trip data
    let html = `
      <html>
      <head>
        <style>
          body { font-family: 'Helvetica', Arial, sans-serif; color: #333; padding: 25px; line-height: 1.4; font-size: 11px; }
          .header { border-bottom: 2px solid #3498db; padding-bottom: 8px; margin-bottom: 15px; display: table; width: 100%; }
          .title-group { display: table-cell; vertical-align: bottom; }
          .title { font-size: 20px; font-weight: bold; color: #2c3e50; margin: 0; }
          .subtitle { font-size: 10px; color: #7f8c8d; text-transform: uppercase; letter-spacing: 0.5px; }
          .section { margin-top: 15px; }
          .section-title { background: #f0f4f8; border-left: 4px solid #3498db; padding: 4px 10px; font-weight: bold; text-transform: uppercase; margin-bottom: 8px; }
          .row { border-bottom: 1px solid #f0f0f0; padding: 6px 0; display: table; width: 100%; }
          .label { display: table-cell; font-weight: bold; color: #555; width: 130px; }
          .val { display: table-cell; }
          .score-card { border: 1px solid #e0e0e0; border-radius: 6px; padding: 12px; margin-bottom: 10px; border-left: 6px solid ${r.briefing?.score?.color || '#3498db'}; background: #fafafa; }
          .gear-grid { display: table; width: 100%; }
          .gear-row { display: table-row; }
          .gear-cell { display: table-cell; padding: 3px 5px; border-bottom: 1px solid #eee; }
          .gear-weight { text-align: right; width: 60px; font-family: monospace; color: #777; }
          .summary-box { background: #fdfdfd; border: 1px solid #eee; padding: 10px; font-size: 10px; border-radius: 4px; }
          .footer { margin-top: 30px; font-size: 8px; color: #aaa; text-align: center; border-top: 1px solid #eee; padding-top: 8px; }
        </style>
      </head>
      <body>
        <div class="header">
          <div class="title-group">
            <div class="title">${loc.toUpperCase()}</div>
            <div class="subtitle">${act} &bull; ${r.duration} &bull; ${date}</div>
          </div>
        </div>

        <div class="score-card">
          <div style="font-size: 14px; font-weight: bold; color: ${r.briefing?.score?.color || '#333'};">Safety Score: ${r.briefing?.score?.value}/100</div>
          <div style="font-size: 10px; margin-top: 4px; white-space: pre-line;">${r.briefing?.score?.explanation || ''}</div>
        </div>

        <div class="section">
          <div class="section-title">Environment & Outlook</div>
          <div class="row"><div class="label">Conditions</div><div class="val">${r.weather?.current?.condition || 'N/A'} (${r.weather?.current?.temp}&deg;C)</div></div>
          <div class="row"><div class="label">Solar Windows</div><div class="val">Sunrise: ${r.weather?.sunrise} / Sunset: ${r.weather?.sunset}</div></div>
          <div class="row"><div class="label">Target Thermal</div><div class="val">${r.tempUsed}&deg;C (Feels) &mdash; ${r.gearRange} Loadout Profile</div></div>
        </div>

        <div class="section">
          <div class="section-title">Mission Logistics</div>
          <div class="row"><div class="label">Total Loadout Weight</div><div class="val"><b>${r.weight} kg</b></div></div>
          <div class="row"><div class="label">Tactical Advice</div><div class="val">${(r.gearLogistics?.advice || 'Standard layers.').replace(/<[^>]*>?/gm, '')}</div></div>
          <div class="row"><div class="label">Nutrition (Human)</div><div class="val">${r.nutritionMeta?.totalWater.toFixed(1)}L Water &bull; ${r.nutritionMeta?.totalCals.toLocaleString()} kcal</div></div>
          ${r.overallReflection ? `<div class="row"><div class="label">Overall Reflection</div><div class="val">${r.overallReflection}</div></div>` : ''}
          ${r.dogComing ? `<div class="row"><div class="label">Nutrition (Dog)</div><div class="val">${r.nutritionMeta?.totalDogWater.toFixed(1)}L Water &bull; ${r.nutritionMeta?.totalDogCals.toLocaleString()} kcal</div></div>` : ''}
        </div>

        <div class="section">
          <div class="section-title">Complete Equipment Checklist</div>
          <div class="gear-grid">
            ${(r.totalList || []).map(item => `
              <div class="gear-row">
                <div class="gear-cell">&bull; ${item.name}</div>
                <div class="gear-cell gear-weight">${item.weight.toFixed(3)}kg</div>
              </div>
            `).join('')}
          </div>
        </div>
        
        ${r.journalTechNotes ? `
        <div class="section">
          <div class="section-title">Technical Mission Summary</div>
          <div class="summary-box" style="white-space: pre-line;">${r.journalTechNotes}</div>
        </div>` : ''}

        <div class="footer">
          UL Adventure Planner &bull; ${APP_VERSION} &bull; Generated from live mission parameters
        </div>
      </body>
      </html>
    `;

    // Convert HTML to PDF Blob and return Base64 string for client download
    const blob = Utilities.newBlob(html, "text/html", "Mission_Report.html").getAs("application/pdf");
    return Utilities.base64Encode(blob.getBytes());
  } catch (e) {
    console.error("PDF Export Error: " + e.message);
    return ErrorHandler.format(e);
  }
}

/**
 * Saves a trip log entry.
 * @param {Object} logEntry - The trip log data.
 */
function saveTripLog(logEntry) {
  const logs = getTripLogs();
  logs.push(logEntry);
  PropertiesService.getUserProperties().setProperty('TRIP_LOGS', JSON.stringify(logs));
}

/**
 * Retrieves all stored trip logs.
 */
function getTripLogs() {
  const stored = PropertiesService.getUserProperties().getProperty('TRIP_LOGS');
  return stored ? JSON.parse(stored) : [];
}

/**
 * Deletes a specific trip log entry by index.
 * @param {number} index - The index of the log to delete.
 */
function deleteTripLog(index) {
  const logs = getTripLogs();
  if (index >= 0 && index < logs.length) {
    logs.splice(index, 1);
    PropertiesService.getUserProperties().setProperty('TRIP_LOGS', JSON.stringify(logs));
  }
  return true;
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
function getFavoritePlaces() {
  const props = PropertiesService.getUserProperties();
  const stored = props.getProperty('FAVORITE_PLACES');
  if (stored) return JSON.parse(stored);
  
  // Return some defaults for first-time users
  return [
    { name: "Yosemite, US", wiki: "https://en.wikipedia.org/wiki/Yosemite_National_Park", img: "https://images.unsplash.com/photo-1533106497176-45ae19e68ba2?auto=format&fit=crop&w=400&q=80" },
    { name: "Chamonix, FR", wiki: "https://en.wikipedia.org/wiki/Chamonix", img: "https://images.unsplash.com/photo-1549405626-4d0f622d091e?auto=format&fit=crop&w=400&q=80" },
    { name: "Torres del Paine, CL", wiki: "https://en.wikipedia.org/wiki/Torres_del_Paine_National_Park", img: "https://images.unsplash.com/photo-1502790671504-542ad7f679c4?auto=format&fit=crop&w=400&q=80" }
  ];
}

function saveFavoritePlace(place) {
  const places = getFavoritePlaces();
  const existing = places.findIndex(p => p.name === place.name);
  if (existing > -1) places[existing] = place;
  else places.push(place);
  PropertiesService.getUserProperties().setProperty('FAVORITE_PLACES', JSON.stringify(places));
  return true;
}

function deleteFavoritePlace(name) {
  const places = getFavoritePlaces();
  const filtered = places.filter(p => p.name !== name);
  PropertiesService.getUserProperties().setProperty('FAVORITE_PLACES', JSON.stringify(filtered));
  return true;
}

function resetFavoritesToDefault() {
  PropertiesService.getUserProperties().deleteProperty('FAVORITE_PLACES');
  return getFavoritePlaces();
}

/**
 * RPC to search Wikipedia for a given query and return the first article URL.
 * @param {string} query - The search term.
 * @returns {string} The URL of the first Wikipedia article, or empty string if not found.
 */
function searchWikipedia(query) {
  try {
    const encodedQuery = encodeURIComponent(query);
    const url = `https://en.wikipedia.org/w/api.php?action=opensearch&search=${encodedQuery}&limit=1&format=json`;
    const response = UrlFetchApp.fetch(url, { muteHttpExceptions: true });
    const data = JSON.parse(response.getContentText());
    if (data && data[3] && data[3].length > 0) {
      return data[3][0]; // Returns the URL of the first result
    }
  } catch (e) {
    console.error("Wikipedia search failed: " + e.message);
  }
  return "";
}

/**
 * RPC to search Unsplash for an image related to the query.
 * Requires an UNSPLASH_KEY in Script Properties.
 * @param {string} query - The search term.
 * @returns {string} The URL of a random image, or empty string if not found.
 */
function searchUnsplash(query) {
  const unsplashKey = PropertiesService.getScriptProperties().getProperty("UNSPLASH_KEY");
  if (!unsplashKey) {
    console.warn("UNSPLASH_KEY is not set in Script Properties. Unsplash image search will not work.");
    return "";
  }
  try {
    const encodedQuery = encodeURIComponent(query);
    const url = `https://api.unsplash.com/search/photos?query=${encodedQuery}&per_page=1&client_id=${unsplashKey}`;
    const response = UrlFetchApp.fetch(url, { muteHttpExceptions: true });
    const data = JSON.parse(response.getContentText());
    if (data && data.results && data.results.length > 0) {
      return data.results[0].urls.regular; // Returns the regular size image URL
    }
  } catch (e) {
    console.error("Unsplash search failed: " + e.message);
  }
  return "";
}

/**
 * Serves the Bucket List management dialog.
 */
function showBucketListDialog() {
  const template = HtmlService.createTemplateFromFile('BucketListDialog');
  return template.evaluate().getContent();
}