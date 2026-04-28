/**
 * Application Versioning
 */
const APP_VERSION = "v1.3.74-2024.04.26"; // Feature: 3-hour focus for Quick Missions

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

function getLastMissionState() {
  const props = PropertiesService.getUserProperties();
  const storedState = props.getProperty('LAST_MISSION_STATE');
  
  // Default configuration for a fresh start: Walking selected, Solo highlighted
  const defaults = {
    activity: "walking",
    manualTemp: "gt18",
    cityInput: "",
    weatherMode: "live",
    sleepMode: "none",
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

function renderEnvTactics(moonPhase, windDeg, isOvernight, windSpeed, temp, humidity, month, moonrise, moonset, rain) {
  return SituationReportView.renderEnvTactics(moonPhase, windDeg, isOvernight, windSpeed, temp, humidity, month, moonrise, moonset, rain);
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

/**
 * Generates a PDF report for the current mission.
 * @param {Object} data - The mission result data.
 * @return {string} - Base64 encoded PDF blob.
 */
function exportMissionPdf(data) {
  const date = new Date(data.timestamp).toLocaleDateString();
  const location = data.weather?.location || data.cityInput || "Manual Location";
  
  let gearHtml = data.totalList.map(item => `
    <tr style="border-bottom: 1px solid #eee;">
      <td style="padding: 8px 0; font-size: 12px;">${item.name}</td>
      <td style="padding: 8px 0; text-align: right; font-size: 12px;">${item.weight.toFixed(2)}kg</td>
    </tr>`).join('');

  const html = `
    <div style="font-family: 'Segoe UI', Arial, sans-serif; padding: 30px; color: #2c3e50;">
      <h1 style="color: #2980b9; border-bottom: 2px solid #3498db; padding-bottom: 10px; margin-bottom: 5px;">Mission Report: ${location}</h1>
      <p style="font-size: 12px; color: #7f8c8d;"><b>Date:</b> ${date} | <b>Safety Score:</b> ${data.briefing.score.value}/100</p>
      <div style="background: #ecf0f1; padding: 15px; border-radius: 8px; margin: 15px 0; border-left: 5px solid #3498db;">
        <h3 style="margin-top: 0; color: #2980b9; font-size: 14px; text-transform: uppercase;">Tactical Briefing</h3>
        <p style="line-height: 1.4; font-size: 13px;">${data.briefing.sections.join('<br><br>').replace(/&nbsp;/g, ' ')}</p>
      </div>
      <h3 style="color: #2980b9; font-size: 14px; text-transform: uppercase;">Gear Selection</h3>
      <table style="width: 100%; border-collapse: collapse;">
        <thead><tr style="border-bottom: 2px solid #3498db;"><th style="text-align: left; padding: 8px 0; font-size: 12px;">ITEM</th><th style="text-align: right; padding: 8px 0; font-size: 12px;">WEIGHT</th></tr></thead>
        <tbody>${gearHtml}</tbody>
        <tfoot><tr style="border-top: 2px solid #3498db;"><td style="padding: 10px 0; font-weight: bold; font-size: 13px;">TOTAL PACK WEIGHT</td><td style="padding: 10px 0; text-align: right; font-weight: bold; font-size: 13px;">${data.weight}kg</td></tr></tfoot>
      </table>
    </div>`;

  const blob = HtmlService.createHtmlOutput(html).getAs('application/pdf');
  return Utilities.base64Encode(blob.getBytes());
}