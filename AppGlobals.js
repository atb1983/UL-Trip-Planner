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
  saveParams(params) { PropertiesService.getUserProperties().setProperty('LAST_MISSION_STATE', JSON.stringify(params)); },
  saveResult(result) { PropertiesService.getUserProperties().setProperty('LAST_RESULT', JSON.stringify(result)); },
  clear() {
    PropertiesService.getUserProperties().deleteProperty('LAST_MISSION_STATE');
    PropertiesService.getUserProperties().deleteProperty('LAST_RESULT');
    PropertiesService.getUserProperties().deleteProperty('PACKED_ITEMS');
  }
};

const PackingService = {
  getPackedItems() {
    const stored = PropertiesService.getUserProperties().getProperty('PACKED_ITEMS');
    return stored ? JSON.parse(stored) : [];
  },
  setPackedItems(items) {
    PropertiesService.getUserProperties().setProperty('PACKED_ITEMS', JSON.stringify(items));
  }
};

function onOpen() {
  SpreadsheetApp.getUi().createMenu('🏔️ Trip Planner')
    .addItem('🔍 Calculate my gear', 'showGearDialog')
    .addSeparator()
    .addItem('🔄 Sync from PackWizard', 'showSyncDialog')
    .addSeparator()
    .addItem('🧹 Clear Cache & Fix Errors', 'clearAllCaches')
    .addToUi();
}

/**
 * Web App Entry Point.
 * Serves the UI from Dialog.html.
 */
function doGet() {
  return HtmlService.createTemplateFromFile('Dialog')
    .evaluate().setTitle('Trip Planner & Gear Calc')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL)
    .addMetaTag('viewport', 'width=device-width, initial-scale=1');
}

function showGearDialog() {
  // Using the exact casing 'Dialog' is critical.
  const html = HtmlService.createTemplateFromFile('Dialog')
      .evaluate()
      .setWidth(1100)
      .setHeight(850);
      
  SpreadsheetApp.getUi().showModalDialog(html, 'Trip Planner');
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

function showSyncDialog() {
  const template = HtmlService.createTemplateFromFile('SyncDialog');
  const html = template.evaluate()
      .setWidth(500)
      .setHeight(450);
      
  SpreadsheetApp.getUi().showModalDialog(html, 'Sync PackWizard Library');
}

/**
 * Main RPC bridge called from Dialog.html
 */
function getGearData(activity, manualTemp, cityInput, weatherMode, sleepMode = "none", duration, dogComing, userWeight, dogWeight, forceRefresh = false, startDate = "0", mockScenario = "clear") {
  try {
    const trimmedLoc = (cityInput || "").trim();

    // Validation: Ensure location is provided for Live/Mock modes
    if (weatherMode !== 'manual') {
      if (!trimmedLoc) throw new Error("Please enter a destination to fetch the forecast.");
      if (trimmedLoc.length < 2) throw new Error("Location name is too short. Please enter a valid city or coordinates.");
    }

    // Validation: Ensure weights are present and valid positive numbers
    const parsedUserWeight = parseFloat(userWeight);
    if (isNaN(parsedUserWeight) || parsedUserWeight <= 0) {
      throw new Error("Please enter a valid weight for the user.");
    }
    const parsedDogWeight = parseFloat(dogWeight);
    if (dogComing && (isNaN(parsedDogWeight) || parsedDogWeight <= 0)) {
      throw new Error("Please enter a valid weight for your dog.");
    }

    const params = { activity, manualTemp, cityInput: trimmedLoc, sleepMode, duration, dogComing, userWeight, dogWeight, startDate, weatherMode, mockScenario };
    SessionService.saveParams(params);

    const settings = getUserSettings();
    const repo = new GearRepository();
    const planner = new MissionPlanner(repo, settings);
    const result = planner.plan(params, forceRefresh);

    SessionService.saveResult(result);
    return result;
  } catch(e) {
    return ErrorHandler.format(e);
  }
}

/**
 * RPC to toggle the packed status of a gear item.
 */
function toggleItemPacked(itemName, isPacked) {
  const packed = PackingService.getPackedItems();
  const index = packed.indexOf(itemName);
  if (isPacked && index === -1) packed.push(itemName);
  else if (!isPacked && index !== -1) packed.splice(index, 1);
  
  PackingService.setPackedItems(packed);
  return true;
}

/**
 * RPC to toggle the packed status of multiple gear items at once.
 */
function toggleMultipleItemsPacked(itemNames, isPacked) {
  const packed = PackingService.getPackedItems();
  itemNames.forEach(name => {
    const index = packed.indexOf(name);
    if (isPacked && index === -1) packed.push(name);
    else if (!isPacked && index !== -1) packed.splice(index, 1);
  });
  PackingService.setPackedItems(packed);
  return true;
}

function getLastMissionState() {
  const props = PropertiesService.getUserProperties();
  const storedState = props.getProperty('LAST_MISSION_STATE');
  
  // Default configuration for a fresh start: Walking selected, Solo highlighted
  const defaults = {
    activity: "walking",
    manualTemp: "gt18",
    cityInput: "",
    weatherMode: "live",
    sleepMode: "comfort",
    duration: "day",
    dogComing: false, // Ensures "Solo" is selected
    userWeight: 75,
    dogWeight: 0,
    startDate: "0",
    mockScenario: "clear"
  };

  return {
    params: storedState ? JSON.parse(storedState) : defaults,
    // Load the last result only if a valid session (params) exists.
    // If the cache was reset (storedState is null), we force result to null
    // to ensure the app starts at Step 1.
    result: storedState ? JSON.parse(props.getProperty('LAST_RESULT') || 'null') : null
  };
}

function clearMissionState() { SessionService.clear(); }

function clearLastResult() { PropertiesService.getUserProperties().deleteProperty('LAST_RESULT'); }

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
  return SituationReportView.renderEnvTactics(moonPhase, windDeg, isOvernight, windSpeed, temp, humidity, month, moonrise, moonset, rain, recentRain);
}

function getSheetUrl() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getSheetByName(CONFIG.SHEETS.CLOTHING);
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
 * Updates the sync timestamp property with the current time.
 */
function setSyncTimestamp() {
  const now = new Date();
  const formatted = Utilities.formatDate(now, Session.getScriptTimeZone(), "yyyy-MM-dd HH:mm");
  PropertiesService.getScriptProperties().setProperty("LAST_SYNC_TIMESTAMP", formatted);
}

/**
 * Emergency Reset: Clears Script Cache and User Properties.
 * Use this if you see "TypeError" or "Server Error" after code updates.
 */
function clearAllCaches() {
  try {
    const cache = CacheService.getScriptCache();
    cache.removeAll(); 
    SessionService.clear();
    SpreadsheetApp.getUi().alert('✅ Cache and Session cleared. \n\nIMPORTANT: If the error persists, go to "Deploy > Manage Deployments" and create a NEW VERSION.');
  } catch (e) {
    SpreadsheetApp.getUi().alert('❌ Error: ' + e.message);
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
function updateSingleWeightOverride(name, weight, isConsumable, isWorn) {
  const overrides = getWeightOverrides();
  // Clean name to remove icons for consistent mapping in User Properties
  const cleanKey = name.replace(/[\u2700-\u27BF]|[\uE000-\uF8FF]|\uD83C[\uDC00-\uDFFF]|\uD83D[\uDC00-\uDFFF]|[\u2011-\u26FF]|\uD83E[\uDD10-\uDDFF]/g, '').trim();
  overrides[cleanKey] = { weight, isConsumable, isWorn };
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
  const defaults = { ulTarget: CONFIG.SCORE_THRESHOLDS.UL_TARGET_WEIGHT };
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

function getSettingsData() {
  return {
    estimates: MissionPlanner.GEAR_WEIGHT_ESTIMATES,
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
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const clothingSheet = ss.getSheetByName(CONFIG.SHEETS.CLOTHING);
    const sleepSheet = ss.getSheetByName(CONFIG.SHEETS.SLEEP);
    
    let names = [];
    const extractNames = (sheet) => {
      if (!sheet) return;
      const data = sheet.getDataRange().getValues();
      // Skip header (index 0) and take the first column
      data.slice(1).forEach(row => { if (row[0]) names.push(row[0].toString().trim()); });
    };

    extractNames(clothingSheet);
    extractNames(sleepSheet);
    return [...new Set(names)];
  } catch (e) {
    console.error("Failed to fetch synced gear names: " + e.message);
    return [];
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