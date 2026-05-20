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
  
  if (CONFIG.DATA_SOURCE === 'SHEETS') {
    optionsMenu.addItem('📤 Migrate to MongoDB', 'confirmAndMigrateToMongo').addSeparator();
  }
  optionsMenu.addItem('🧹 Clear Cache & Fix Errors', 'confirmAndClearAllCaches');

  ui.createMenu('🏔️ Trip Planner')
    .addItem('🏔️ Plan Trip', 'showGearDialog')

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
  const html = HtmlService.createTemplateFromFile('Dialog').evaluate().setWidth(1100).setHeight(850); // setWidth and setHeight are ignored when returning getContent()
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
  const config = LunarPhasePresenter.getDialogConfig(loc);
  const template = HtmlService.createTemplateFromFile('LunarPhaseDialog');
  template.initialCoords = JSON.stringify(config.coords);
  template.events = JSON.stringify(config.events);
  template.initialLocation = config.location;
  template.weatherMode = config.weatherMode;

  const html = template.evaluate().setWidth(750).setHeight(650);
return html.getContent();}

function showLunarPhaseDialog2(loc = null) {
  const config = LunarPhasePresenter.getDialogConfig(loc);
  const template = HtmlService.createTemplateFromFile('LunarPhaseDialog2');
  template.initialCoords = JSON.stringify(config.coords);
  template.events = JSON.stringify(config.events);
  template.initialLocation = config.location;
  template.weatherMode = config.weatherMode;

  const html = template.evaluate().setWidth(750).setHeight(650);
return html.getContent();}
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
  const template = HtmlService.createTemplateFromFile('Dialog_SavedLocation');
  template.isSelectionDisabled = isSelectionDisabled;
  return template.evaluate().getContent();
}

function showBucketListManagementDialog() {
  return showBucketListDialog(true);
}