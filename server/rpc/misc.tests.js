'use strict';

const assert = require('node:assert/strict');
const { MISC_METHODS, createMiscHandler } = require('./misc');

async function run() {
  // Context fake with the pieces getGearData needs.
  const context = {
    SLEEP_MODE_COMFORT: 'comfort',
    MissionPlanner: class {
      constructor(repo, opts, svc) { this.repo = repo; this.svc = svc; }
      async plan(params, force) { return { planned: true, params, force }; }
    },
    GearRepositoryInstance: { name: 'gear-repo' },
    ServiceRegistry: { getWeatherService: () => ({ name: 'weather-svc' }) },
    ErrorHandler: { format(e) { return { error: e.message }; } },
    getPluginTiers: () => [{ id: 'overview', tier: 'basic' }],
  };
  const ctx = () => context;

  // Mock DB for getLastMissionState tests
  const mockMissionStates = {};
  const mockDb = {
    collection(name) {
      return {
        async findOne(query) {
          if (name === 'mission_states') return mockMissionStates[query.userId] || null;
          return null;
        },
      };
    },
  };
  const miscHandler = createMiscHandler({ getContext: ctx, getDb: () => mockDb });

  assert.ok(MISC_METHODS.has('getGearData'));
  assert.ok(MISC_METHODS.has('getLastMissionState'));
  assert.ok(MISC_METHODS.has('getPluginTiers'));
  assert.equal(miscHandler.canHandle('getInspirationData'), true);
  assert.equal(miscHandler.canHandle('nope'), false);

  // getGearData — MissionPlanner orchestration
  const plan = await miscHandler.execute('getGearData', [{ lat: 40.4, lon: -3.7 }], 'user-a');
  assert.equal(plan.planned, true);
  assert.equal(plan.params.cityInput, undefined);
  // getGearData rejects without city or coords
  const invalid = await miscHandler.execute('getGearData', [{ lat: 'not-a-number' }], 'user-a');
  assert.deepEqual(invalid, { error: 'Please enter a destination to fetch the forecast.' });

  // No-ops
  // getLastMissionState — returns default when no state persisted
  assert.deepEqual(await miscHandler.execute('getLastMissionState', [], 'user-a'),
    { params: { weatherMode: 'live' }, result: { weather: null, briefing: null } });
  // getLastMissionState — returns persisted state when available
  mockMissionStates['user-b'] = { state: { params: { weatherMode: 'mock' }, result: { weather: { temp: 20 }, briefing: 'sunny' } } };
  assert.deepEqual(await miscHandler.execute('getLastMissionState', [], 'user-b'),
    { params: { weatherMode: 'mock' }, result: { weather: { temp: 20 }, briefing: 'sunny' } });
  // getLastMissionState — unauthenticated returns default
  assert.deepEqual(await miscHandler.execute('getLastMissionState', [], ''),
    { params: { weatherMode: 'live' }, result: { weather: null, briefing: null } });
  assert.deepEqual(await miscHandler.execute('setMissionLockState', [true], 'user-a'),
    { success: true, persisted: false, lockState: true, note: 'Phase 34 no-op stub (no canonical per-user mission-lock state yet)' });
  assert.deepEqual(await miscHandler.execute('toggleMultipleItemsPacked', [['a', 'b'], true], 'user-a'),
    { success: true, persisted: false, toggled: 2, target: true, note: 'Phase 34 no-op stub (no canonical per-user packing state yet)' });
  assert.deepEqual(await miscHandler.execute('getInspirationData', [], 'user-a'), {});
  assert.match(await miscHandler.execute('globalRenderInspirationCard', [1], 'user-a'), /Inspiration Card Server Stub/);
  assert.equal(await miscHandler.execute('getSheetUrl', [], 'user-a'), '');
  assert.equal(await miscHandler.execute('searchUnsplash', ['sierra'], 'user-a'), '');
  assert.deepEqual(await miscHandler.execute('getImportProgress', [], 'user-a'),
    { done: true, percent: 100, error: null, note: 'Phase 32 no-op stub' });
  assert.deepEqual(await miscHandler.execute('importFromExcelFallback', [], 'user-a'),
    { success: true, imported: 0, skipped: true, note: 'Phase 32 no-op stub' });
  assert.deepEqual(await miscHandler.execute('getPluginTiers', [], 'user-a'),
    [{ id: 'overview', tier: 'basic' }]);

  // getPluginTiers without context fn → []
  const bareHandler = createMiscHandler({ getContext: () => ({}) });
  assert.deepEqual(await bareHandler.execute('getPluginTiers', [], 'user-a'), []);
  // getLastMissionState without getDb → default
  assert.deepEqual(await bareHandler.execute('getLastMissionState', [], 'user-a'),
    { params: { weatherMode: 'live' }, result: { weather: null, briefing: null } });

  await assert.rejects(() => miscHandler.execute('nope', [], 'user-a'), /Unsupported misc RPC method/);
  assert.throws(() => createMiscHandler({}), /requires getContext/);

  console.log('misc.tests.js: all assertions passed');
}

if (require.main === module) {
  run().catch((error) => {
    console.error('misc.tests.js FAILED:', error);
    process.exitCode = 1;
  });
}

module.exports = { run };