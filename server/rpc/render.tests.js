'use strict';

const assert = require('node:assert/strict');
const { RENDER_METHODS, createRenderHandler } = require('./render');

async function run() {
  const renderTemplateCalls = [];
  const renderTemplate = (name, vars) => {
    renderTemplateCalls.push([name, vars]);
    return `<html>${name}</html>`;
  };
  const gearRepo = { async getGearLibraryFull() { return [{ item: 'Tent' }]; } };
  const gearManager = { render(items, viewMode, weightUnit) { return `gear:${items.length}:${viewMode}:${weightUnit}`; } };
  const gearLogicService = {
    async getClothingLogicData(overrides) { return [['clothing']]; },
    async getSleepLogicData(overrides, activity) { return [['sleep', activity]]; },
  };
  const astroPresenter = {
    getForecast(locationInfo, mode, forceRefresh) {
      if (mode === 'error') return { error: true, message: '<script>alert(1)</script>' };
      return {
        events: [{ id: 'e1' }],
        location: 'Madrid',
        coords: { lat: 40.41, lon: -3.70 },
      };
    },
  };
  const lunarPresenter = {
    getLunarForecastData(locationInfo, mode) {
      if (mode === 'error') return { error: 'boom' };
      return { forecast: [{ date: 'x' }], location: 'Luna' };
    },
  };
  const renderHandler = createRenderHandler({
    renderTemplate,
    getRepo: () => gearRepo,
    getGearLogicService: () => gearLogicService,
    getAstroPresenter: () => astroPresenter,
    getLunarPresenter: () => lunarPresenter,
    getAllGearManager: () => gearManager,
  });

  assert.deepEqual([...RENDER_METHODS].sort(), [
    'getAllGearHtml', 'getGearLogicHtml', 'globalOpenBucketListModal',
    'showAstroEventsDialog', 'showLunarPhaseDialog',
  ]);
  assert.equal(renderHandler.canHandle('getAllGearHtml'), true);
  assert.equal(renderHandler.canHandle('nope'), false);

  // getAllGearHtml → Component_AllGearManager.render
  const gearHtml = await renderHandler.execute('getAllGearHtml', ['list', 'g'], 'user-a');
  assert.equal(gearHtml, 'gear:1:list:g');

  // getGearLogicHtml → static reconstruction placeholder
  const logicHtml = await renderHandler.execute('getGearLogicHtml', [{ o: 1 }, 'hiking', false], 'user-a');
  assert.match(logicHtml, /Rules Engine Under Reconstruction/);

  // globalOpenBucketListModal → DialogSavedLocation render
  const bucketHtml = await renderHandler.execute('globalOpenBucketListModal', [], 'user-a');
  assert.equal(bucketHtml, '<html>src/views/DialogSavedLocation</html>');
  assert.deepEqual(renderTemplateCalls.at(-1), ['src/views/DialogSavedLocation', { isSelectionDisabled: false }]);

  // showAstroEventsDialog → dialog render with events
  const astroHtml = await renderHandler.execute('showAstroEventsDialog', [null, 'live', false], 'user-a');
  assert.equal(astroHtml, '<html>src/views/AstroEventsDialog</html>');
  assert.equal(renderTemplateCalls.at(-1)[0], 'src/views/AstroEventsDialog');

  // showLunarPhaseDialog → dialog render with forecast
  const lunarHtml = await renderHandler.execute('showLunarPhaseDialog', [null, 'live'], 'user-a');
  assert.equal(lunarHtml, '<html>src/views/LunarPhaseDialog</html>');

  // Error paths → renderErrorHtml placeholders (never throw)
  const errAstro = await renderHandler.execute('showAstroEventsDialog', [null, 'error', false], 'user-a');
  assert.match(errAstro, /Could not load celestial events/);
  assert.doesNotMatch(errAstro, /<script>/i, 'error message is escaped (output boundary)');

  const errLunar = await renderHandler.execute('showLunarPhaseDialog', [null, 'error'], 'user-a');
  assert.match(errLunar, /Could not load lunar forecast/);

  // Missing deps → graceful placeholder
  const missingHandler = createRenderHandler({
    renderTemplate,
    getRepo: () => null,
    getGearLogicService: () => null,
    getAstroPresenter: () => null,
    getLunarPresenter: () => null,
    getAllGearManager: () => null,
  });
  assert.match(await missingHandler.execute('getAllGearHtml', [], 'user-a'), /Could not load your gear inventory/);
  assert.match(await missingHandler.execute('getGearLogicHtml', [], 'user-a'), /Could not load the pack list optimizer/);
  assert.match(await missingHandler.execute('showAstroEventsDialog', [], 'user-a'), /Could not load celestial events/);
  assert.match(await missingHandler.execute('showLunarPhaseDialog', [], 'user-a'), /Could not load lunar forecast/);

  await assert.rejects(() => renderHandler.execute('nope', [], 'user-a'), /Unsupported render RPC method/);
  assert.throws(() => createRenderHandler({}), /requires renderTemplate/);

  console.log('render.tests.js: all assertions passed');
}

if (require.main === module) {
  run().catch((error) => {
    console.error('render.tests.js FAILED:', error);
    process.exitCode = 1;
  });
}

module.exports = { run };