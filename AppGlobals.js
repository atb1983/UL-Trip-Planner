/**
 * Application Versioning
 */
const APP_VERSION = "v1.3.71-2024.04.26"; // UI: Standardized weather icons and fixed wind consistency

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
      .setWidth(700)
      .setHeight(850);
      
  SpreadsheetApp.getUi().showModalDialog(html, 'Trip Planner');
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
    // Validation: Ensure location is provided for Live/Mock modes
    if (weatherMode !== 'manual' && (!cityInput || cityInput.trim() === "")) {
      throw new Error("Please enter a destination to fetch the forecast.");
    }

    const params = { activity, manualTemp, cityInput, sleepMode, duration, dogComing, userWeight, dogWeight, startDate, weatherMode, mockScenario };
    SessionService.saveParams(params);

    const repo = new GearRepository();
    const planner = new MissionPlanner(repo);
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
  
  // Default configuration for a fresh start (Solo Mission)
  const defaults = {
    activity: "hiking",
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
    result: JSON.parse(props.getProperty('LAST_RESULT') || 'null')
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
  const names = ["TODAY", "TOMORROW", "DAY AFTER", "FOLLOWING"];
  return { icon: icons[idx] || "🗓️", name: names[idx] || "FUTURE", color: "#aaa" };
}

function verifyOpenWeatherKey() {
  const key = PropertiesService.getScriptProperties().getProperty("OPENWEATHER_KEY");
  if (!key) return "Missing Key";
  try {
    const response = UrlFetchApp.fetch(`https://api.openweathermap.org/data/2.5/weather?q=London&appid=${key}`, { muteHttpExceptions: true });
    return response.getResponseCode() === 200 ? "Valid Key" : "Invalid Key";
  } catch (e) { return ErrorHandler.format(e); }
}

function renderEnvTactics(moonPhase, windDeg, isOvernight, windSpeed, temp, humidity, month, moonrise, moonset) {
  return SituationReportView.renderEnvTactics(moonPhase, windDeg, isOvernight, windSpeed, temp, humidity, month, moonrise, moonset);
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