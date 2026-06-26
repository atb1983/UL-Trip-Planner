/**
 * UIController: Manages Google Apps Script UI entry points and dialog launchers.
 */
function doGet() {
  return HtmlService.createTemplateFromFile('Dialog')
    .evaluate().setTitle('Trip Planner')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL)
    .addMetaTag('viewport', 'width=device-width, initial-scale=1');
}

function onOpen() {
  const ui = SpreadsheetApp.getUi();
  const optionsMenu = ui.createMenu('⚙️ System Options');
  
  if (CONFIG.DATA_SOURCE === 'SHEETS') {
    optionsMenu.addItem('📤 Migrate to MongoDB', 'confirmAndMigrateToMongo').addSeparator();
  }
  optionsMenu.addItem('🧹 Clear Cache & Fix Errors', 'confirmAndClearAllCaches');

  ui.createMenu('🏔️ Trip Planner')
    .addItem('🏔️ Plan Trip', 'showGearDialog')
    .addSubMenu(optionsMenu)
    .addToUi();
  // Prompt for sample data import if no data present
  if (!hasExistingData()) {
    showSampleDataDialog();
  }
}

function include(filename) {
  try {
    return HtmlService.createTemplateFromFile(filename).evaluate().getContent();
  } catch (e) {
    return `<!-- Error including ${filename}: ${e.message} -->`;
  }
}

function showGearDialog() {
  const html = HtmlService.createHtmlOutputFromFile('Dialog').setWidth(1100).setHeight(850);
  return html.getContent();
}

function showAstroEventsDialog(loc = null) {
  const config = AstroEventsPresenter.getDialogConfig(loc);
  const template = HtmlService.createTemplateFromFile('AstroEventsDialog');
  template.initialCoords = JSON.stringify(config.coords);
  template.events = JSON.stringify(config.events); // Events will be fetched client-side via RPC
  template.initialLocation = config.location;
  template.weatherMode = config.weatherMode;

  const html = template.evaluate().setWidth(750).setHeight(650);
  return html.getContent();
}

function showLunarPhaseDialog(loc = null) {
  const template = HtmlService.createTemplateFromFile('LunarPhaseDialog');
  const state = getLastMissionState();
  template.initialLocation = loc || state.params.cityInput || "";
  template.weatherMode = state.params.weatherMode || 'live';
  return template.evaluate().getContent();
}
function showSettingsDialog() {
  const template = HtmlService.createTemplateFromFile('SettingsDialog');
  template.initialData = getSettingsData();
  const html = template.evaluate().setWidth(850).setHeight(750);
return html.getContent();}

function showLogicManagerDialog() {
  const template = HtmlService.createTemplateFromFile('SettingsDialog');
  template.initialData = { ...getSettingsData(), focusLogic: true };
  const html = template.evaluate().setWidth(900).setHeight(750);
return html.getContent();}

function showSyncDialog() {
  const html = HtmlService.createTemplateFromFile('SyncDialog').evaluate().setWidth(500).setHeight(450);
  try { SpreadsheetApp.getUi().showModalDialog(html, 'Sync PackWizard Library'); } catch (e) { return html.getContent(); }
}

/**
 * Launches the Saved Locations List dialog. 
 * @param {boolean} isSelectionDisabled - If true, hides/disables the 'Select' button.
 */
function showBucketListDialog(isSelectionDisabled = false) {
  return SavedLocationsPresenter.getDialogConfig(isSelectionDisabled).html;
}

function showBucketListManagementDialog() {
  return showBucketListDialog(true);
}

function showMapDialog() {
  return HtmlService.createTemplateFromFile('Component_MapDialog').evaluate().getContent();
}
k 
/**
 * Client-side function to handle location selection from inspiration or saved lists.
 * This function is intended to be run in the client's browser, not on the server.
 * It updates the main destination input and triggers the planning process.
 */
function globalSelectLocation(name, lat, lon, activity = null, time = null) {
  console.log(`> [CLIENT] globalSelectLocation called:`, { name, lat, lon, activity, time });

  // This function will be executed in the browser context.
  // It needs to find the input elements and update them.
  const cityInput = document.getElementById('city-input');
  if (cityInput) {
    cityInput.value = name;
  }

  // Assuming there's a global function to trigger the main process
  if (window.process) {
    window.process(true); // Pass true to indicate a forced refresh/new selection
  } else {
    console.error("Client-side process() function not found.");
  }
}
window.globalSelectLocation = globalSelectLocation;
