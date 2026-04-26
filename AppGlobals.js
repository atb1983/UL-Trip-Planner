function include(filename) {
  return HtmlService.createHtmlOutputFromFile(filename).getContent();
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

function doGet() {
  return HtmlService.createTemplateFromFile('Dialog')
    .evaluate().setTitle('Trip Planner & Gear Calc')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL)
    .addMetaTag('viewport', 'width=device-width, initial-scale=1');
}

function showGearDialog() {
  const html = HtmlService.createHtmlOutputFromFile('Dialog').setWidth(700).setHeight(850); 
  SpreadsheetApp.getUi().showModalDialog(html, 'Trip Planner');
}

function showSyncDialog() {
  const html = HtmlService.createHtmlOutputFromFile('SyncDialog').setWidth(500).setHeight(450);
  SpreadsheetApp.getUi().showModalDialog(html, 'Sync PackWizard Library');
}

/**
 * Main RPC bridge called from Dialog.html
 */
function getGearData(activity, manualTemp, cityInput, weatherMode, sleepMode = "none", duration, dogComing, userWeight, dogWeight, forceRefresh = false, startDate = "0", mockScenario = "clear") {
  try {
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
  return {
    params: JSON.parse(props.getProperty('LAST_MISSION_STATE') || 'null'),
    result: JSON.parse(props.getProperty('LAST_RESULT') || 'null')
  };
}

function clearMissionState() { SessionService.clear(); }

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

function getSheetUrl() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getSheetByName(CONFIG.SHEETS.CLOTHING);
  return ss.getUrl() + "#gid=" + (sheet ? sheet.getSheetId() : "");
}

function getLocationLabel(cityInput) {
  if (typeof cityInput === "string") return cityInput || "Manual Location";
  return "Manual Location";
}