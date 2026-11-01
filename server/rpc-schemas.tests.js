/**
 * server/rpc-schemas.tests.js — PR-R1.3 contract tests for the RPC
 * allowlist schemas.
 *
 * Two layers:
 *   1. Real-shape tests — every schema accepts the exact wire shape its
 *      audited call sites produce (after cachedRpc strips the trailing
 *      opts object). These lock the on-the-wire contract so a caller
 *      change fails here before it 400s in production.
 *   2. Malformed + bounds tests — oversized strings/arrays and wrong
 *      types/arities are rejected with a failed safeParse (the dispatcher
 *      turns that into HTTP 400 + VALIDATION_ERROR).
 *   3. Static gate — server/rpc-schemas.js must contain no `z.any()` and
 *      no `permissive` catch-all. PR-R1.3 removed them all; if a future
 *      schema reintroduces one, this test fails and forces a documented
 *      exception (per the roadmap acceptance criterion).
 */
'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const { rpcSchemas, ALLOWLIST } = require('./rpc-schemas');

const OK = (schema, args, label) => {
  const r = schema.safeParse(args);
  assert.equal(r.success, true, `${label} should be ACCEPTED but was rejected: ${JSON.stringify(args).slice(0, 140)}`);
};
const REJECT = (schema, args, label) => {
  const r = schema.safeParse(args);
  assert.equal(r.success, false, `${label} should be REJECTED but was accepted: ${JSON.stringify(args).slice(0, 140)}`);
};

const loc = { lat: 40.4, lon: -3.7, name: 'Madrid' };

function run() {
  let passed = 0;
  const T = (fn) => { fn(); passed++; };
  const assertOk = (schema, args, label) => T(() => OK(schema, args, label));
  const assertReject = (schema, args, label) => T(() => REJECT(schema, args, label));

  // ── 1. Real on-the-wire shapes (audited call sites) ────────────────
  assertOk(rpcSchemas.getLunarForecastData, [loc, 'live'],
    'getLunarForecastData 2-arg (LunarPhaseDialog/LunarForecastPanel)');
  assertOk(rpcSchemas.getLunarForecastData, [loc],
    'getLunarForecastData 1-arg (loc only)');

  assertOk(rpcSchemas.getAstroEventsData, [loc, 'live', false],
    'getAstroEventsData 3-arg (CelestialOutlookWidget)');
  assertOk(rpcSchemas.getAstroEventsData, [loc, 'live'],
    'getAstroEventsData 2-arg (CelestialOutlookPanel)');

  assertOk(rpcSchemas.getCurrentWeather, [loc, 'live', false],
    'getCurrentWeather 3-arg (weather callers)');
  assertOk(rpcSchemas.getWeatherForecast, [loc, 'live', false],
    'getWeatherForecast 3-arg (ForecastWidget/ForecastFullWidget)');
  assertOk(rpcSchemas.getAirPollution, [40.4168, -3.7038],
    'getAirPollution 2-arg (lat, lon)');
  assertOk(rpcSchemas.getDailyForecast16, [40.4168, -3.7038],
    'getDailyForecast16 2-arg (lat, lon)');
  assertOk(rpcSchemas.getWeatherSources, [],
    'getWeatherSources 0-arg (WeatherConfigPanel availability probe)');

  assertOk(rpcSchemas.seedCategoryServer, ['Master Gear', [['Item A', '100'], ['Item B', '200']]],
    'seedCategoryServer 2-arg (Onboarding/ImportDialog 2D rows)');
  assertOk(rpcSchemas.seedCategoryServer, ['Master Gear', [['Item A', 100]], { flag: true }],
    'seedCategoryServer 3-arg (legacy opts object tolerated)');
  // Merge mode copies store rows back into the payload, and JSON turns an
  // absent cell into null — a null column must not reject the whole seed.
  assertOk(rpcSchemas.seedCategoryServer,
    ['Master Gear', [['item', 'weight', 'brand'], ['Bivy', 500, null]]],
    'seedCategoryServer accepts a NULL cell (merged store rows / JSON holes)');

  assertOk(rpcSchemas.importGearBatch,
    [['brand', 'item'], [['Acme', 'Tent'], ['X', 'Bag']], true],
    'importGearBatch 3-arg (gearClosetDialogs batch upload)');

  assertOk(rpcSchemas.bulkModifyGearLibraryCsvServer,
    [['Tent', 'Bag'], 'setWeightType:g'],
    'bulkModifyGearLibraryCsvServer 2-arg (gearClosetData bulk action)');

  assertOk(rpcSchemas.setMissionLockState, [true],
    'setMissionLockState boolean (NavigationController/DashboardController)');
  assertOk(rpcSchemas.setMissionLockState, [false],
    'setMissionLockState false');

  assertOk(rpcSchemas.showLunarPhaseDialog, [],
    'showLunarPhaseDialog 0-arg (ModalsController)');
  assertOk(rpcSchemas.globalOpenBucketListModal, [],
    'globalOpenBucketListModal 0-arg (ModalsController)');

  assertOk(rpcSchemas.globalRenderInspirationCard, [1],
    'globalRenderInspirationCard 1-arg number (legacy choice)');

  assertOk(rpcSchemas.getGearData, [{ activity: 'hiking', lat: 1, lon: 2 }],
    'getGearData 1-object (index-shell/DashboardController)');

  assertOk(rpcSchemas.fetchNearbyLocations, [40.4, -3.7, false, 10000, 'all'],
    'fetchNearbyLocations 5-arg (DialogSavedLocation/DiscoveryPanel)');
  assertOk(rpcSchemas.fetchNearbyLocations, [40.4, -3.7, true, 5000],
    'fetchNearbyLocations 4-arg legacy (no categoryFilter)');
  assertOk(rpcSchemas.fetchNearbyLocations, ['40.4', '-3.7', false, '10000', 'all'],
    'fetchNearbyLocations coerces legacy string coords (td_home_location)');

  assertOk(rpcSchemas.searchUnsplash, ['sierra nevada'],
    'searchUnsplash 1-string (JournalView/MapWidget)');

  assertOk(rpcSchemas.getInspirationData, ['Madrid', 40.4, -3.7, 'live', false, true, true],
    'getInspirationData 7-arg with coords (inspirationWidget)');
  assertOk(rpcSchemas.getInspirationData, ['Base', null, null, 'live', false, false, false],
    'getInspirationData with null coords (no saved location)');

  assertOk(rpcSchemas.getAdventureNarrative, [{ title: 'Day 1' }, null],
    'getAdventureNarrative (draft, lastApiResult=null)');
  assertOk(rpcSchemas.getShortAdventureNarrative, [{ title: 'Day 1' }, { weather: {} }],
    'getShortAdventureNarrative (draft, result)');
  assertOk(rpcSchemas.generateSocialShareHtml, [{ title: 'Day 1' }, null],
    'generateSocialShareHtml (draft, lastApiResult)');

  // J10: `exportJournalOnlyPdf` / `exportMissionPdf` were allowlisted no-op
  // stubs with no caller; their schemas went with the handler branches, so the
  // names must NOT resolve any more (absent = the transport has nothing to
  // validate or invoke).
  assert.equal(rpcSchemas.exportJournalOnlyPdf, undefined,
    'exportJournalOnlyPdf schema is gone (dead RPC surface removed)');
  assert.equal(rpcSchemas.exportMissionPdf, undefined,
    'exportMissionPdf schema is gone (dead RPC surface removed)');

  assertOk(rpcSchemas.importFromExcelFallback, [],
    'importFromExcelFallback 0-arg');
  assertOk(rpcSchemas.getImportProgress, [],
    'getImportProgress 0-arg');
  assertOk(rpcSchemas.getSheetUrl, [],
    'getSheetUrl 0-arg');
  assertOk(rpcSchemas.hasUserGearData, [],
    'hasUserGearData 0-arg');
  assertOk(rpcSchemas.getCategoryValuesServer, ['Clothing & Activities'],
    'getCategoryValuesServer 1-string (ImportDialog)');
  assertOk(rpcSchemas.getPluginTiers, [],
    'getPluginTiers 0-arg');

  // importCSVRules real 2-arg shape. The previous
  // z.tuple([z.array(looseObj)]) rejected this every time — live bug.
  assertOk(rpcSchemas.importCSVRules, ['Logic', [{ key: 'cold', section: 'clothing' }]],
    'importCSVRules 2-arg (section + parsedRules)');

  // ── 2. Malformed shapes are rejected ──────────────────────────────
  assertReject(rpcSchemas.getLunarForecastData, [loc, 'live', true],
    'getLunarForecastData rejects 3rd arg (max 2)');
  assertReject(rpcSchemas.getLunarForecastData, ['not-an-object'],
    'getLunarForecastData rejects non-object loc');
  assertReject(rpcSchemas.getAstroEventsData, [loc, 'live', false, 'extra'],
    'getAstroEventsData rejects 4th arg');
  assertReject(rpcSchemas.getAstroEventsData, [loc, 42],
    'getAstroEventsData rejects non-string mode');
  assertReject(rpcSchemas.getCurrentWeather, [loc, 'live', 'not-bool'],
    'getCurrentWeather rejects non-boolean forceRefresh');
  assertReject(rpcSchemas.getAirPollution, ['40.4', -3.7],
    'getAirPollution rejects non-number lat');
  assertReject(rpcSchemas.getAirPollution, [95, -3.7],
    'getAirPollution rejects out-of-range lat (>90)');
  assertReject(rpcSchemas.getAirPollution, [40.4, -181],
    'getAirPollution rejects out-of-range lon (<-180)');  assertReject(rpcSchemas.getDailyForecast16, [40.4],
    'getDailyForecast16 rejects missing lon');
  assertReject(rpcSchemas.getDailyForecast16, [40.4, -3.7, 0],
    'getDailyForecast16 rejects 3rd arg');
  assertReject(rpcSchemas.setMissionLockState, ['true'],
    'setMissionLockState rejects string (was z.any())');
  assertReject(rpcSchemas.importGearBatch, [['brand'], [[['row']]], true],
    'importGearBatch rejects 3-level nesting (rows are 2D)');
  assertReject(rpcSchemas.seedCategoryServer, ['Master Gear', 'not-rows'],
    'seedCategoryServer rejects non-array rows');
  assertReject(rpcSchemas.seedCategoryServer, ['Master Gear', [['item'], [{ nested: true }]]],
    'seedCategoryServer still rejects a non-scalar cell (null tolerance is not a passthrough)');
  assertReject(rpcSchemas.seedCategoryServer, ['Master Gear', [['ok']], { flag: true }, 'extra'],
    'seedCategoryServer rejects 4th arg');
  assertReject(rpcSchemas.bulkModifyGearLibraryCsvServer, [['Tent'], 42],
    'bulkModifyGearLibraryCsvServer rejects non-string action');
  assertReject(rpcSchemas.fetchNearbyLocations, [{ lat: 40.4 }, -3.7, false, 10000, 'all'],
    'fetchNearbyLocations rejects non-coercible lat (object)');
  assertReject(rpcSchemas.fetchNearbyLocations, [40.4, -3.7, false],
    'fetchNearbyLocations rejects 3-arg call');
  assertReject(rpcSchemas.searchUnsplash, [['not-a-string']],
    'searchUnsplash rejects array query');
  assertReject(rpcSchemas.getCategoryValuesServer, [42],
    'getCategoryValuesServer rejects non-string category');
  assertReject(rpcSchemas.globalRenderInspirationCard, [],
    'globalRenderInspirationCard rejects 0 args');
  assertReject(rpcSchemas.globalRenderInspirationCard, ['x', 'y'],
    'globalRenderInspirationCard rejects 2 args');
  assertReject(rpcSchemas.showLunarPhaseDialog, ['a', 'b', 'c', 'd'],
    'dialog openers reject 4 args (bounded to 3)');
  assertReject(rpcSchemas.importCSVRules, [[{ key: 'x' }]],
    'importCSVRules rejects 1-arg rows-array (real contract is section + rows)');
  assertReject(rpcSchemas.importCSVRules, ['Logic', 'not-array'],
    'importCSVRules rejects non-array rows');

  // ── 3. Bounds ─────────────────────────────────────────────────────
  assertReject(rpcSchemas.duplicateLogicRule,
    ['x'.repeat(201), 'y'], 'duplicateLogicRule rejects 200+ char key');
  assertReject(rpcSchemas.searchUnsplash, ['x'.repeat(501)],
    'searchUnsplash rejects 500+ char query');
  assertReject(rpcSchemas.fetchNearbyLocations, [40.4, -3.7, false, 10000, 'x'.repeat(101)],
    'fetchNearbyLocations rejects 100+ char category');
  assertReject(rpcSchemas.seedCategoryServer,
    ['Master Gear', [Array.from({ length: 501 }, () => 'x')]],
    'seedCategoryServer rejects row with 500+ columns');
  assertReject(rpcSchemas.importGearBatch,
    [[], [Array.from({ length: 100001 }, () => ['x'])], true],
    'importGearBatch rejects 100000+ row batch');
  assertReject(rpcSchemas.bulkModifyGearLibraryCsvServer,
    [Array.from({ length: 5001 }, () => 'x'), 'delete'],
    'bulkModifyGearLibraryCsvServer rejects 5000+ names');

  // ── 4. Static gate: no z.any() / permissive left ──────────────────
  const src = fs.readFileSync(path.join(__dirname, 'rpc-schemas.js'), 'utf8');
  // Strip comments before the gate so prose that merely *mentions* the
  // old shapes (e.g. "the previous z.array(z.any())") doesn't false-
  // positive. Only actual schema code matters.
  const codeOnly = src
    .replace(/\/\*[\s\S]*?\*\//g, '')   // block comments
    .replace(/\/\/[^\n]*/g, '');          // line comments
  T(() => {
    assert.equal(/z\.any\(\)/.test(codeOnly), false,
      'rpc-schemas.js schema code must not contain z.any() (PR-R1.3 removed them all)');
    assert.equal(/permissive/.test(codeOnly), false,
      'rpc-schemas.js schema code must not reference a permissive catch-all');
  });

  // ── 5. Allowlist integrity ────────────────────────────────────────
  T(() => {
    assert.ok(Array.isArray(ALLOWLIST) && ALLOWLIST.length > 50,
      `ALLOWLIST still enumerates the full registry (${ALLOWLIST.length} methods)`);
    for (const m of ALLOWLIST) {
      assert.ok(rpcSchemas[m] && typeof rpcSchemas[m].safeParse === 'function',
        `every allowlisted method has a Zod schema: ${m}`);
    }
  });

  console.log(`rpc-schemas.tests.js: ${passed} assertions passed`);
  return passed;
}

if (require.main === module) {
  try {
    run();
    process.exit(0);
  } catch (e) {
    console.error('FAIL:', e.message);
    process.exit(1);
  }
}

module.exports = { run };
