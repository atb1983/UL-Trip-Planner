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
  const optionsMenu = ui.createMenu('⚙️ System Options')
    .addItem('🔭 Astro Events Outlook', 'showAstroEventsDialog')
    .addItem('🌙 Lunar Phase Forecast', 'showLunarPhaseDialog')
    .addItem('🤖 Gear Logic Manager', 'showLogicManagerDialog')
    .addItem('⚖️ Gear Weight Settings', 'showSettingsDialog')
    .addItem('🌟 SAVED LOCATIONS Manager', 'showBucketListManagementDialog')
    .addItem('🔄 Refresh App', 'showGearDialog')
    .addSeparator();

  if (CONFIG.DATA_SOURCE === 'SHEETS') {
    optionsMenu.addItem('📤 Migrate to MongoDB', 'confirmAndMigrateToMongo').addSeparator();
  }
  optionsMenu.addItem('🧹 Clear Cache & Fix Errors', 'confirmAndClearAllCaches');

  ui.createMenu('🏔️ Trip Planner')
    .addItem('🏔️ Plan Trip', 'showGearDialog')
    .addItem('🔄 Sync My Gear', 'showSyncDialog')
    .addSeparator()
    .addSubMenu(optionsMenu)
    .addToUi();
}

function include(filename) {
  try {
    return HtmlService.createTemplateFromFile(filename).evaluate().getContent();
  } catch (e) {
    return `<!-- Error including ${filename}: ${e.message} -->`;
  }
}

function showGearDialog() {
  const html = HtmlService.createTemplateFromFile('Dialog').evaluate().setWidth(1100).setHeight(850);
  SpreadsheetApp.getUi().showModalDialog(html, 'Trip Planner');
}

function showAstroEventsDialog(loc = null) {
  const state = getLastMissionState();
  const weatherMode = state.params?.weatherMode || "live";
  const target = loc || (weatherMode === 'mock' ? "Mock City" : (state.result?.weather?.location || state.params?.cityInput || "London"));
  const coords = state.result?.weather?.coord || { lat: 40.41, lon: -3.70 };
  
  const template = HtmlService.createTemplateFromFile('AstroEventsDialog');
  template.initialCoords = JSON.stringify(coords);
  template.events = JSON.stringify(state.result?.weather?.astroEvents || []);
  template.initialLocation = target;
  template.weatherMode = weatherMode;

  const html = template.evaluate().setWidth(750).setHeight(650);
  try { SpreadsheetApp.getUi().showModalDialog(html, 'Astronomical Events Outlook'); } catch (e) { return html.getContent(); }
}

function showLunarPhaseDialog(loc = null) {
  const state = getLastMissionState();
  const weatherMode = state.params?.weatherMode || "live";
  const target = loc || (weatherMode === 'mock' ? "Mock City" : (state.result?.weather?.location || state.params?.cityInput || "London"));
  const coords = state.result?.weather?.coord || { lat: 40.41, lon: -3.70 };

  const template = HtmlService.createTemplateFromFile('LunarPhaseDialog');
  template.initialCoords = JSON.stringify(coords);
  template.events = JSON.stringify(state.result?.weather?.astroEvents || []);
  template.initialLocation = target;
  template.weatherMode = weatherMode;

  const html = template.evaluate().setWidth(750).setHeight(650);
  try { SpreadsheetApp.getUi().showModalDialog(html, 'Lunar Phase Forecast'); } catch (e) { return html.getContent(); }
}

function showSettingsDialog() {
  const template = HtmlService.createTemplateFromFile('SettingsDialog');
  template.initialData = getSettingsData();
  const html = template.evaluate().setWidth(850).setHeight(750);
  try { SpreadsheetApp.getUi().showModalDialog(html, 'Gear Weight Settings'); } catch (e) { return html.getContent(); }
}

function showLogicManagerDialog() {
  const template = HtmlService.createTemplateFromFile('SettingsDialog');
  template.initialData = { ...getSettingsData(), focusLogic: true };
  const html = template.evaluate().setWidth(900).setHeight(750);
  try { SpreadsheetApp.getUi().showModalDialog(html, '🤖 Gear Logic Manager'); } catch (e) { return html.getContent(); }
}

function showSyncDialog() {
  const html = HtmlService.createTemplateFromFile('SyncDialog').evaluate().setWidth(500).setHeight(450);
  try { SpreadsheetApp.getUi().showModalDialog(html, 'Sync PackWizard Library'); } catch (e) { return html.getContent(); }
}

/**
 * Launches the Bucket List dialog. 
 * @param {boolean} isSelectionDisabled - If true, hides/disables the 'Select' button.
 */
function showBucketListDialog(isSelectionDisabled = false) {
  const template = HtmlService.createTemplateFromFile('Dialog_SavedLocation');
  template.isSelectionDisabled = isSelectionDisabled;
  const html = template.evaluate().setWidth(600).setHeight(700);
  try { SpreadsheetApp.getUi().showModalDialog(html, '🌟 My Bucket List'); } catch (e) { return html.getContent(); }
}

function showBucketListManagementDialog() {
  return showBucketListDialog(true);
}