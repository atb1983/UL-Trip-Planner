/**
 * JournalService.tests.js — Unit test suite for JournalService.
 */

'use strict';

var test = require('node:test');
var assert = require('node:assert');

test('JournalService schema & state management', async function (t) {
  var {
    createEmptyDay,
    migrateJournalState,
    calculateGearDelta,
    countSectionsNeedingAttention,
    generateId
  } = await import('./JournalService.mjs');

  await t.test('generateId creates unique stable IDs with prefix', function () {
    var id1 = generateId('mom');
    var id2 = generateId('mom');
    assert.ok(id1.startsWith('mom_'));
    assert.ok(id2.startsWith('mom_'));
    assert.notStrictEqual(id1, id2);
  });

  await t.test('createEmptyDay returns clean defaults without hardcoded numbers', function () {
    var day = createEmptyDay('D0');
    assert.strictEqual(day.rating, 0);
    assert.strictEqual(day.distance, '');
    assert.strictEqual(day.elevation, '');
    assert.strictEqual(day.sleep, '');
    assert.strictEqual(day.energy, '');
    assert.strictEqual(day.nutritionCalories, '');
    assert.strictEqual(day.nutritionProtein, '');
    assert.strictEqual(day.nutritionFoodKg, '');
    assert.deepStrictEqual(day.moments, []);
    assert.deepStrictEqual(day.links, []);
    assert.deepStrictEqual(day.tags, []);
  });

  await t.test('migrateJournalState handles legacy keys, trip metadata and missing fields', function () {
    var legacy = {
      tripName: 'Pacific Crest Trail',
      tripDesc: 'Section A hike',
      tripPhotoUrl: 'https://images.unsplash.com/photo-123',
      activeDay: 'D1',
      days: {
        D1: {
          title: 'Pass Summit',
          weatherCondition: 'Rain',
          rating: '4.5',
          nutritionCalories: '2400',
          nutritionProtein: '80',
          nutritionFoodKg: '1.2',
          moments: [{ icon: '⛰️', text: 'Summit', time: '12:00' }]
        }
      }
    };
    var migrated = migrateJournalState(legacy);
    assert.strictEqual(migrated.version, 1);
    assert.strictEqual(migrated.tripName, 'Pacific Crest Trail');
    assert.strictEqual(migrated.tripDesc, 'Section A hike');
    assert.strictEqual(migrated.tripPhotoUrl, 'https://images.unsplash.com/photo-123');
    assert.strictEqual(migrated.activeDay, 'D1');
    assert.strictEqual(migrated.days.D1.title, 'Pass Summit');
    assert.strictEqual(migrated.days.D1.actualCondition, 'Rain');
    assert.strictEqual(migrated.days.D1.rating, 4.5);
    assert.strictEqual(migrated.days.D1.nutritionCalories, '2400', 'nutrition fields migrate through');
    assert.strictEqual(migrated.days.D1.nutritionProtein, '80');
    assert.strictEqual(migrated.days.D1.nutritionFoodKg, '1.2');
    assert.strictEqual(migrated.days.D1.moments.length, 1);
    assert.ok(migrated.days.D1.moments[0].id.startsWith('mom_'));
  });

  await t.test('calculateGearDelta computes correct difference', function () {
    assert.strictEqual(calculateGearDelta('5.2 kg', '4.9 kg'), '-0.3 kg');
    assert.strictEqual(calculateGearDelta('5.0 kg', '5.5 kg'), '+0.5 kg');
    assert.strictEqual(calculateGearDelta('', '5.0 kg'), '');
  });

  await t.test('countSectionsNeedingAttention returns appropriate count', function () {
    var emptyDay = createEmptyDay('D0');
    assert.strictEqual(countSectionsNeedingAttention(emptyDay), 10);

    var partiallyFilled = createEmptyDay('D0');
    partiallyFilled.title = 'Day 0 Hike';
    partiallyFilled.rating = 4.0;
    partiallyFilled.distance = '10 km';
    assert.strictEqual(countSectionsNeedingAttention(partiallyFilled), 8);

    var nutritionOnly = createEmptyDay('D0');
    nutritionOnly.nutritionCalories = '2400';
    assert.strictEqual(countSectionsNeedingAttention(nutritionOnly), 9, 'nutrition counts toward hydration section');
  });
});

test('hydrateJournalFromTrip seeds a pristine journal from the trip draft', async function (t) {
  var {
    createEmptyDay,
    hydrateJournalFromTrip,
    readJournalState
  } = await import('./JournalService.mjs');

  function makeWindow(draft, weatherDaily, scenarioResult) {
    var store = {};
    if (draft !== undefined) store['td_shell_designer_draft'] = JSON.stringify(draft);
    return {
      localStorage: {
        getItem: function (k) { return Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null; },
        setItem: function (k, v) { store[k] = String(v); },
        removeItem: function (k) { delete store[k]; }
      },
      __tdWeatherService: weatherDaily ? {
        getWeatherData: function () { return { daily: weatherDaily }; }
      } : undefined,
      // The sanctioned HydrationScenarioCalculator bridge (set by the
      // Hydration & Nutrition tracker) — absent → draft-level fallbacks.
      HydrationScenarioCalculator: scenarioResult ? {
        tripDraftScenario: function (d) { return d || {}; },
        calculate: function () { return scenarioResult; }
      } : undefined
    };
  }
  var pristine = function () {
    return { version: 1, tripName: '', tripDesc: '', tripPhotoUrl: '', activeDay: 'D0', days: { D0: createEmptyDay('D0') } };
  };
  var prevWindow = global.window;
  try {
    // 1. Pristine + full draft → trip name, duration days, weight, weather,
    //    and hydration plan are all seeded.
    global.window = makeWindow({
      tripName: 'Sierra Loop',
      activity: 'hike',
      origin: 'Madrid', originName: 'Madrid, Spain',
      destination: 'Sierra de Guadarrama', destinationName: 'Sierra de Guadarrama',
      startDate: '2026-09-01T06:00',
      durationDays: 3,
      packWeight: 8,
      hydrationTarget: 4.4,
      electrolytes: '2 tabs',
      waterSources: '2 confirmed'
    }, [
      { peak: { temp: 24, condition: 'Clear' }, cold: { temp: 10 }, actualHigh: 25, actualLow: 9 },
      { peak: { temp: 21, condition: 'Mixed' }, cold: { temp: 8 }, actualHigh: 22, actualLow: 7 },
      { peak: { temp: 19, condition: 'Rain' }, cold: { temp: 6 }, actualHigh: 20, actualLow: 5 }
    ], {
      totalWater: 3.2,
      electrolytes: 6,
      humanCalories: 2400,
      totalCalories: 2400,
      protein: 85,
      foodKg: 1.15
    });
    var state = hydrateJournalFromTrip(pristine());
    assert.strictEqual(state.tripName, 'Sierra Loop', 'tripName seeded from the draft');
    assert.strictEqual(state.tripDesc, 'Hike · Madrid, Spain · Sierra de Guadarrama',
      'tripDesc built from activity + origin → destination');
    assert.strictEqual(Object.keys(state.days).length, 3, 'one day entry per planned duration day');
    assert.match(state.days.D0.title, /^Day 1/, 'D0 titled Day 1');
    assert.match(state.days.D2.title, /^Day 3/, 'last day titled Day 3');
    assert.match(state.days.D0.title, /9\/1/, 'day title carries the trip-start date');
    assert.strictEqual(state.days.D0.plannedWeight, '8', 'planned pack weight seeded (kg)');
    assert.strictEqual(state.days.D2.plannedWeight, '8', 'planned weight applied to every day');
    assert.strictEqual(state.days.D0.electrolytes, '2 tabs', 'electrolytes plan seeded');
    assert.strictEqual(state.days.D0.waterConsumed, '3.2', 'water seeded from the Hydration & Nutrition plan (L/day)');
    assert.strictEqual(state.days.D0.nutritionCalories, '2400', 'calories seeded from the nutrition plan');
    assert.strictEqual(state.days.D0.nutritionProtein, '85', 'protein seeded from the nutrition plan');
    assert.strictEqual(state.days.D0.nutritionFoodKg, '1.15', 'food weight seeded from the nutrition plan');
    assert.strictEqual(state.days.D2.nutritionCalories, '2400', 'nutrition applied to every planned day');
    assert.strictEqual(state.days.D0.predictedMaxTemp, '25', 'day-1 predicted high from the forecast');
    assert.strictEqual(state.days.D0.predictedMinTemp, '9', 'day-1 predicted low from the forecast');
    assert.strictEqual(state.days.D1.predictedCondition, 'Mixed', 'day-2 predicted condition');
    assert.strictEqual(state.days.D0.actualCondition, 'Clear', 'forecast prefills the actual weather row');
    assert.strictEqual(state.days.D0.actualMaxTemp, '25', 'forecast prefills actual high');
    assert.strictEqual(state.days.D0.actualMinTemp, '9', 'forecast prefills actual low');
    assert.strictEqual(state.days.D1.actualCondition, 'Mixed', 'per-day forecast prefills each day actuals');
    assert.match(state.days.D0.hydrationNotes, /4\.4 L\/day target/, 'hydration plan summary on day 1');

    // 2. Non-pristine journal (user data) → untouched.
    var used = pristine();
    used.days.D0.rating = 4;
    var kept = hydrateJournalFromTrip(used);
    assert.strictEqual(kept.tripName, '', 'user-written journal is never seeded');
    assert.strictEqual(Object.keys(kept.days).length, 1, 'user-written journal keeps its single day');

    // 3. No draft → untouched.
    global.window = makeWindow(undefined);
    var noDraft = hydrateJournalFromTrip(pristine());
    assert.strictEqual(noDraft.tripName, '', 'no draft: journal stays pristine');
    assert.strictEqual(Object.keys(noDraft.days).length, 1, 'no draft: single day kept');

    // 4. Missing trip name → falls back through route/destination/origin.
    global.window = makeWindow({ origin: 'Lone Pine', destinationName: 'Summit Ridge', durationDays: 1 });
    var fb = hydrateJournalFromTrip(pristine());
    assert.strictEqual(fb.tripName, 'Summit Ridge', 'name falls back to destinationName');

    // 5. Duration cap + sub-day trips.
    global.window = makeWindow({ tripName: 'T', origin: 'X', durationDays: 30 });
    var capped = hydrateJournalFromTrip(pristine());
    assert.strictEqual(Object.keys(capped.days).length, 14, 'day entries capped at 14');
    global.window = makeWindow({ tripName: 'T', origin: 'X', durationDays: 0.1 });
    var quick = hydrateJournalFromTrip(pristine());
    assert.strictEqual(Object.keys(quick.days).length, 1, 'sub-day trip gets a single day');

    // 6. readJournalState auto-seeds a stored pristine journal when a draft
    //    is present (the widget mount path).
    global.window = makeWindow({ tripName: 'Auto', origin: 'X', durationDays: 2, packWeight: 6 });
    global.window.localStorage.setItem('td_active_trip_journal', JSON.stringify(pristine()));
    var viaRead = readJournalState();
    assert.strictEqual(viaRead.tripName, 'Auto', 'readJournalState seeds the pristine journal');
    assert.strictEqual(Object.keys(viaRead.days).length, 2, 'readJournalState expands the days');
    assert.strictEqual(viaRead.days.D0.plannedWeight, '6', 'readJournalState applies planned weight');
  } finally {
    global.window = prevWindow;
  }
});
