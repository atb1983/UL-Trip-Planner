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

// User report: the journal's Weather card opened "Not set" with "No forecast
// recorded" beside it over a trip whose Conditions card was already showing a
// forecast. The card's forecast now comes from the SAME place the designer
// cached it — read through one seam, never a second fetch.
test('tripWeatherSeed reads the forecast the designer cached', async function (t) {
  var { tripWeatherSeed } = await import('./JournalService.mjs');
  var prevWindow = global.window;
  function win(draft) {
    return {
      localStorage: {
        getItem: function () { return draft ? JSON.stringify(draft) : null; },
        setItem: function () {},
        removeItem: function () {}
      }
    };
  }
  try {
    // A name-only destination is cached under its NAME (the only key that can
    // exist before it is geocoded) — that is the entry the card reads back.
    global.window = win({ destination: 'Luciana' });
    global.window.AppCache = {
      get: function (method, key) {
        return (method === 'getCurrentWeather' && key === 'Luciana')
          ? { temp: 10, tempMin: 4, tempMax: 12, condition: 'Clouds' } : null;
      }
    };
    var seed = tripWeatherSeed({ destination: 'Luciana' }, 0);
    assert.ok(seed, 'the cached forecast answers');
    assert.strictEqual(seed.condition, 'Clouds', 'the name-keyed entry is the source');
    assert.strictEqual(seed.minTemp, '4', '…its low');
    assert.strictEqual(seed.maxTemp, '12', '…and its high');

    // A placed destination is cached under { lat, lon, name } in THE FETCH'S key
    // order — the AppCache key is a hash, so another order reads nothing.
    var asked = [];
    var draftCoords = { destination: 'Luciana', destinationLat: 39.16, destinationLon: -4.68 };
    global.window = win(draftCoords);
    global.window.AppCache = {
      get: function (method, key) {
        asked.push(key);
        return (key && typeof key === 'object' && key.lat === 39.16 && key.lon === -4.68)
          ? { tempMin: 2, tempMax: 9, condition: 'Rainy', days: null } : null;
      }
    };
    var seed2 = tripWeatherSeed(draftCoords, 0);
    assert.ok(seed2, 'the coordinate entry answers');
    assert.strictEqual(seed2.condition, 'Rainy');
    assert.strictEqual(seed2.minTemp, '2');
    var objKey = asked.filter(function (k) { return k && typeof k === 'object'; })[0];
    assert.deepStrictEqual(Object.keys(objKey), ['lat', 'lon', 'name'],
      'the cache key is built in the fetch\u2019s own key order');

    // The flat payload the card rendered is the last resort — and a NEGATIVE
    // low survives it (a "positive number" reader would drop the one reading a
    // winter trip needs).
    global.window = win({});
    global.window.__tdLastWeatherData = { temp: 7, tempMin: -3, tempMax: 7, condition: 'Clear' };
    var seed3 = tripWeatherSeed({}, 0);
    assert.ok(seed3, 'the rendered payload answers');
    assert.strictEqual(seed3.minTemp, '-3', 'a negative low is not dropped');
    assert.strictEqual(seed3.maxTemp, '7');

    // Nothing cached → null, never an invented forecast.
    global.window = win({ destination: 'Nowhere' });
    assert.strictEqual(tripWeatherSeed({ destination: 'Nowhere' }, 0), null,
      'no cache means no seed (the card stays honestly empty)');
  } finally {
    if (prevWindow === undefined) delete global.window; else global.window = prevWindow;
  }
});

// User report: the Hydration & Nutrition plan's Water Carry row said 0.4 L while
// the journal's Water row said 0.5 L for the same trip. The pack row is derived
// from the SCENARIO (the human share of its demand), so the day opens on that
// same figure — the stored `hydrationTarget` is only a fallback now.
test('hydrateJournalFromTrip: the day\u2019s water is the plan the pack row shows', async function (t) {
  var { hydrateJournalFromTrip, createEmptyDay } = await import('./JournalService.mjs');
  var prevWindow = global.window;
  var pristine = function () {
    return {
      version: 1, tripName: '', tripDesc: '', tripPhotoUrl: '', activeDay: 'D0',
      days: { D0: createEmptyDay('D0') }
    };
  };
  var winFor = function (draft, scenario) {
    return {
      localStorage: {
        getItem: function (k) {
          return k === 'td_shell_designer_draft' ? JSON.stringify(draft) : null;
        },
        setItem: function () {},
        removeItem: function () {}
      },
      // The engine's own result: a human share inside the human + pets total.
      HydrationScenarioCalculator: {
        tripDraftScenario: function (d) { return d || {}; },
        calculate: function () { return scenario; }
      }
    };
  };
  try {
    global.window = winFor(
      { activity: 'hike', origin: 'Madrid', durationDays: 1, hydrationTarget: 0.5 },
      { totalWater: 0.6, humanWater: 0.4, petWater: 0.2, tripDays: 1 }
    );
    var oneDay = hydrateJournalFromTrip(pristine());
    assert.strictEqual(oneDay.days.D0.waterConsumed, '0.4',
      'the day opens on the plan\u2019s human share (the pack row\u2019s number), not the stale target');
    assert.strictEqual(oneDay.days.D0.prefilled.waterConsumed, '0.4',
      'and it is recorded as the app\u2019s seed, not the user\u2019s log');

    // A multi-day trip's carry is a TRIP total; the journal's row is a DAY.
    global.window = winFor(
      { activity: 'hike', origin: 'Madrid', durationDays: 3, hydrationTarget: 9 },
      { totalWater: 9, humanWater: 9, tripDays: 3, waterPerDay: 3 }
    );
    var threeDays = hydrateJournalFromTrip(pristine());
    assert.strictEqual(threeDays.days.D0.waterConsumed, '3',
      'a multi-day trip seeds the PER-DAY figure, not the trip total');
    assert.strictEqual(threeDays.days.D2.waterConsumed, '3', 'on every day');
  } finally {
    if (prevWindow === undefined) delete global.window; else global.window = prevWindow;
  }
});

test('hydrateJournalFromTrip seeds a pristine journal from the trip draft', async function (t) {
  var {
    createEmptyDay,
    hydrateJournalFromTrip,
    readJournalState,
    sectionStatusForDay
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
      // The loaded route's own figures (user request): distance + ascent on the
      // draft, the routing ETA on the route record (SECONDS, as
      // RouteUiHelpers keeps it).
      distance: 22.4,
      ascent: 1250,
      route: { duration: 17640 },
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
    // The designer's free-text description IS the trip description (user
    // request): it must reach the journal box — and therefore the summary —
    // instead of being replaced by the composed activity/place line.
    global.window = makeWindow({
      tripName: 'Sierra Loop',
      notes: 'Resupply at White Pass, microspikes for the pass.',
      activity: 'hike',
      origin: 'Madrid', originName: 'Madrid, Spain',
      destination: 'Sierra de Guadarrama', destinationName: 'Sierra de Guadarrama',
      startDate: '2026-09-01T06:00',
      durationDays: 3
    });
    var withNotes = hydrateJournalFromTrip(pristine());
    assert.strictEqual(withNotes.tripDesc, 'Resupply at White Pass, microspikes for the pass.',
      'the drafted description wins over the composed activity/place line');
    // A journal seeded by an earlier build with the composed line must adopt
    // the authored description — that stored line was the seed, not the user.
    var seeded = pristine();
    seeded.tripDesc = 'Hike · Madrid, Spain · Sierra de Guadarrama';
    assert.strictEqual(hydrateJournalFromTrip(seeded).tripDesc,
      'Resupply at White Pass, microspikes for the pass.',
      'a stale composed seed is replaced by the drafted description');
    // The trip's own description field (`desc`) is the canonical copy, and
    // outranks the legacy `notes` alias the designer used to write.
    global.window = makeWindow({
      tripName: 'Sierra Loop',
      desc: 'Three days along the ridge, resupply at White Pass.',
      notes: 'Older note text.',
      activity: 'hike', origin: 'Madrid', durationDays: 3
    });
    assert.strictEqual(hydrateJournalFromTrip(pristine()).tripDesc,
      'Three days along the ridge, resupply at White Pass.',
      'the trip description outranks the legacy notes alias');
    // Words the user typed are theirs, and always win.
    var edited = pristine();
    edited.tripDesc = 'My own words about this trip.';
    assert.strictEqual(hydrateJournalFromTrip(edited).tripDesc, 'My own words about this trip.',
      'a user-edited description is never overwritten');
    assert.strictEqual(Object.keys(state.days).length, 3, 'one day entry per planned duration day');
    assert.match(state.days.D0.title, /^Day 1/, 'D0 titled Day 1');
    assert.match(state.days.D2.title, /^Day 3/, 'last day titled Day 3');
    assert.match(state.days.D0.title, /9\/1/, 'day title carries the trip-start date');
    assert.strictEqual(state.days.D0.plannedWeight, '8', 'planned pack weight seeded (kg)');
    assert.strictEqual(state.days.D2.plannedWeight, '8', 'planned weight applied to every day');
    assert.strictEqual(state.days.D0.electrolytes, '2 tabs', 'electrolytes plan seeded');
    // The TRIP's target, not the live scenario total: this is the figure the
    // pack's Water Carry row is written from and the one the journal's own
    // plan-vs-actual delta compares against (user report: 0.4 L in the pack vs
    // 0.5 L in the journal).
    assert.strictEqual(state.days.D0.waterConsumed, '4.4', 'water seeded from the trip water target (L/day)');
    // A day whose water an earlier build seeded from the live scenario total
    // (3.2) still holds that number; it is the SEED, so the trip target (4.4)
    // wins. Re-seat the trip window first: the note/draft windows below carry
    // no target and no scenario, so nothing would upgrade.
    var waterWindow = function () {
      global.window = makeWindow({
        tripName: 'S', activity: 'hike', origin: 'Madrid',
        durationDays: 1, hydrationTarget: 4.4
      }, null, { totalWater: 3.2 });
    };
    waterWindow();
    var staleWater = pristine();
    staleWater.days.D0.waterConsumed = '3.2';
    staleWater.days.D0.prefilled = { waterConsumed: '3.2' };
    assert.strictEqual(hydrateJournalFromTrip(staleWater).days.D0.waterConsumed, '4.4',
      'a value seeded from the old scenario total is replaced by the trip target');
    // A figure the user entered is theirs, and always wins.
    waterWindow();
    var ownWater = pristine();
    ownWater.days.D0.waterConsumed = '2.0';
    assert.strictEqual(hydrateJournalFromTrip(ownWater).days.D0.waterConsumed, '2.0',
      'a user-entered water amount is never overwritten');
    // The draft's weather snapshot may be the daily ARRAY itself (the designer
    // and some archived records store it that way); the Weather card must open
    // on that forecast instead of "No forecast recorded" (user report).
    global.window = makeWindow({
      tripName: 'Forecast Trip',
      origin: 'Madrid',
      durationDays: 1,
      weather: [{ peak: { temp: 20, condition: 'Clear' }, cold: { temp: 5 } }]
    });
    var fromSnapshot = hydrateJournalFromTrip(pristine());
    assert.strictEqual(fromSnapshot.days.D0.predictedCondition, 'Clear',
      'the array-shaped weather snapshot seeds the day condition');
    assert.strictEqual(fromSnapshot.days.D0.predictedMinTemp, '5', '…its low');
    assert.strictEqual(fromSnapshot.days.D0.predictedMaxTemp, '20', '…and its high');
    assert.strictEqual(fromSnapshot.days.D0.actualCondition, 'Clear',
      'and the actual row opens on the forecast for the user to correct');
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

    // The loaded route/trip figures seed the day rows too (22.4 km, 1250 m and
    // a 4.9 h routing ETA over 3 planned days → the rounded per-day share),
    // and every one of them is recorded as prefilled so it counts as the app's
    // plan, not the user's measurement.
    assert.strictEqual(state.days.D0.distance, '7.5', 'distance seeded per day (22.4 km / 3)');
    assert.strictEqual(state.days.D2.distance, '7.5', 'distance applied to every planned day');
    assert.strictEqual(state.days.D0.elevation, '417', 'ascent seeded per day (1250 m / 3, rounded)');
    assert.strictEqual(state.days.D0.movingTime, '1.6', 'estimated duration seeded in HOURS (4.9 h / 3)');
    assert.strictEqual(state.days.D0.prefilled.distance, '7.5', 'seeded distance is marked prefilled');
    assert.strictEqual(state.days.D0.prefilled.movingTime, '1.6', 'seeded duration is marked prefilled');
    var seededStatus = sectionStatusForDay(state.days.D0, function () { return true; });
    assert.strictEqual(
      seededStatus.sections.filter(function (s) { return s.key === 'activity'; })[0].done, false,
      'a route-seeded Activity section does not open already ticked');
    assert.strictEqual(
      seededStatus.sections.filter(function (s) { return s.key === 'hydration'; })[0].done, false,
      'the plan summary note does not tick Hydration either');

    // A route with no ETA seeds distance/ascent but never invents a duration.
    global.window = makeWindow({ tripName: 'No ETA', origin: 'X', durationDays: 1, distance: '12.4' });
    var noEta = hydrateJournalFromTrip(pristine());
    assert.strictEqual(noEta.days.D0.distance, '12.4', 'distance seeds without a route ETA');
    assert.strictEqual(noEta.days.D0.movingTime, '', 'no ETA → no invented moving time');

    // The trip's OWN payload is a forecast source: a journal opened where the
    // weather bridge has not been built still gets the planner's forecast
    // (user report: the Weather card said "No forecast recorded" over a trip
    // that had one).
    global.window = makeWindow({ tripName: 'Payload Only', origin: 'Madrid', durationDays: 1, startDate: '2026-09-01T06:00' });
    global.window.lastApiResult = {
      weather: { daily: [{ tempMin: 7, tempMax: 19, condition: 'Clouds' }] }
    };
    var fromPayload = hydrateJournalFromTrip(pristine());
    assert.strictEqual(fromPayload.days.D0.predictedCondition, 'Clouds',
      'the mission payload forecast seeds the condition');
    assert.strictEqual(fromPayload.days.D0.predictedMinTemp, '7',
      '…the low, in the bridge\u2019s tempMin spelling');
    assert.strictEqual(fromPayload.days.D0.predictedMaxTemp, '19',
      '…and the high');
    assert.strictEqual(noEta.days.D0.elevation, '', 'no ascent on the draft → no invented elevation');

    // A multi-day trip splits the total; a single-day trip carries it whole,
    // and a draft without any route figures leaves the rows blank.
    global.window = makeWindow({ tripName: 'T', origin: 'X', durationDays: 1, distance: 9.3, ascent: 400,
      route: { duration: 7200 } });
    var oneDay = hydrateJournalFromTrip(pristine());
    assert.strictEqual(oneDay.days.D0.distance, '9.3', 'single-day trip keeps the whole distance');
    assert.strictEqual(oneDay.days.D0.movingTime, '2', '2 h ETA seeds 2 h');
    global.window = makeWindow({ tripName: 'T', origin: 'X', durationDays: 2 });
    var none = hydrateJournalFromTrip(pristine());
    assert.strictEqual(none.days.D0.distance, '', 'no route figures → rows stay blank');
    assert.strictEqual(none.days.D0.movingTime, '', 'no route figures → no duration');

    // 2. Non-pristine journal (user data) → their values are KEPT, and the
    //    trip's plan fills the rows they left blank. The prefill used to bail
    //    out entirely unless the journal was pristine, so one seeded title (or
    //    one logged rating) switched it off for good and the field log opened
    //    empty over a fully planned trip (user report: "we should fill the
    //    journal with the data available").
    // A fully planned trip (the same draft section 1 used) — the point is what
    // happens to a journal the USER has written in, not what the draft holds.
    global.window = makeWindow({
      tripName: 'Sierra Loop', activity: 'hike',
      origin: 'Madrid', originName: 'Madrid, Spain',
      destination: 'Sierra de Guadarrama', destinationName: 'Sierra de Guadarrama',
      startDate: '2026-09-01T06:00', durationDays: 3,
      distance: 22.4, ascent: 1250, packWeight: 8
    });
    var used = pristine();
    used.days.D0.rating = 4;
    used.days.D0.notes = 'Mine.';
    var kept = hydrateJournalFromTrip(used);
    assert.strictEqual(kept.days.D0.rating, 4, 'a user-written value is never overwritten');
    assert.strictEqual(kept.days.D0.notes, 'Mine.', 'nor is the user\u2019s story text');
    assert.strictEqual(kept.tripName, 'Sierra Loop', 'the trip identity still fills the blank fields');
    assert.strictEqual(kept.tripDesc, 'Hike · Madrid, Spain · Sierra de Guadarrama',
      'and so does the description built from the draft');
    assert.strictEqual(kept.days.D0.plannedWeight, '8', 'and the planned pack weight (kg)');
    assert.strictEqual(kept.days.D0.distance, '7.5', 'and the route distance');
    assert.strictEqual(Object.keys(kept.days).length, 3,
      'the planned days are added around the day the user wrote');

    // 2b. No designer packWeight → the plan's weight comes from the GEAR PACK's
    //     own bridge (kg), which is where the plan actually lives: the
    //     designer's Pack Weight control was removed, so `packWeight` is
    //     normally 0 while the checklist holds a real pack.
    global.window = makeWindow({ tripName: 'Pack Plan', origin: 'X', durationDays: 1 });
    global.window.gearPackChecklistProgress = { packWeightKg: function () { return 6.4; } };
    var fromPack = hydrateJournalFromTrip(pristine());
    assert.strictEqual(fromPack.days.D0.plannedWeight, '6.4',
      'planned kg seeded from the gear pack when the draft carries none');
    // The pack's own weight is also the only actual gear figure the app holds,
    // so the Actual slider opens on it and the plan-vs-actual delta works
    // (user request: "this should be filled in with the actual gear info … so
    // the user can do the delta"). It is a PREFILL, not a logged measurement.
    assert.strictEqual(fromPack.days.D0.actualWeight, '6.4',
      'the Actual slider opens at the pack the trip carries');
    assert.strictEqual(fromPack.days.D0.prefilled.actualWeight, '6.4',
      '…and is marked prefilled, so Gear does not open already logged');
    assert.strictEqual(sectionStatusForDay(fromPack.days.D0).sections
      .filter(function (s) { return s.key === 'gear'; })[0].done, false,
      'the seeded pair does not tick the Gear section');
    // A weight the user logged is theirs, and always wins.
    var ownWeight = pristine();
    ownWeight.days.D0.actualWeight = '7.1';
    assert.strictEqual(hydrateJournalFromTrip(ownWeight).days.D0.actualWeight, '7.1',
      'a user-logged actual weight is never overwritten by the pack');
    global.window.gearPackChecklistProgress = { packWeightKg: function () { return 0; } };
    var noPack = hydrateJournalFromTrip(pristine());
    assert.strictEqual(noPack.days.D0.plannedWeight, '',
      'an empty pack still invents no planned weight');
    assert.strictEqual(noPack.days.D0.actualWeight, '',
      'and invents no actual weight either');
    // Packed-and-confirmed weight wins over total pack weight for Gear: Plan.
    global.window.gearPackChecklistProgress = {
      packedWeightKg: function () { return 3.2; },
      packWeightKg: function () { return 6.4; }
    };
    var packedOnly = hydrateJournalFromTrip(pristine());
    assert.strictEqual(packedOnly.days.D0.plannedWeight, '3.2',
      'planned kg seeded from packed-and-confirmed weight when available');
    global.window.gearPackChecklistProgress = { packWeightKg: function () { return 0; } };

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

// ── Journal audit 2026-09 regression group ────────────────────────────────
// J1  legacy quick-notes array must be rehomed, never flattened
// J13 the pitch/camp fields must survive a read (they were silently wiped)
// J2  app-seeded (prefilled) values must not count as logged — and must stop
//     being "app-seeded" the moment the user supplies them
// J3  one completeness model, plugin-aware denominator
/**
 * The intake log (D-3).
 *
 * A check-in is an EVENT, not a figure: the dialer's reminder reads the events,
 * and `waterConsumed` is only a summary the journal shows. Two contracts matter
 * most — the log survives a save from a stale editor (the lost-update bug the
 * journal key has already had once), and an entry without a kind is still a
 * valid entry, because the shape grew rather than changed.
 */
test('JournalService — intake log: append, read, and the merge that keeps it', async function (t) {
  var mod = await import('./JournalService.mjs');
  var appendIntake = mod.appendIntake;
  var readIntake = mod.readIntake;
  var readJournalState = mod.readJournalState;
  var saveJournalState = mod.saveJournalState;
  var migrateJournalState = mod.migrateJournalState;
  var STORAGE_KEY = mod.STORAGE_KEY;

  var prevWindow = global.window;
  try {
    var store = {};
    // The announcement other surfaces listen for (`td:intake-changed`).
    var events = [];
    global.window = {
      CustomEvent: function (type, init) { this.type = type; this.detail = (init || {}).detail; },
      dispatchEvent: function (ev) { events.push(ev); return true; },
      localStorage: {
        getItem: function (k) { return Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null; },
        setItem: function (k, v) { store[k] = String(v); },
        removeItem: function (k) { delete store[k]; },
      },
    };

    await t.test('a water check-in is stored, read back, and adds to the day\u2019s litres', function () {
      var saved = appendIntake({ kind: 'water', amountMl: 500, time: '09:30' });
      assert.ok(saved && saved.id && saved.kind === 'water' && saved.amountMl === 500);
      var list = readIntake();
      assert.strictEqual(list.length, 1);
      assert.strictEqual(list[0].time, '09:30');
      var day = readJournalState().days.D0;
      assert.strictEqual(day.waterConsumed, '0.5', 'the journal\u2019s hydration figure counts the log');
      assert.ok(events.some(function (e) { return e.type === 'td:intake-changed'; }),
        'the write announces itself so an open surface re-reads the log');
    });

    await t.test('a food check-in carries a label and never invents calories', function () {
      var saved = appendIntake({ kind: 'food', label: '  Half a   bag of nuts ', grams: 90, time: '11:00' });
      assert.strictEqual(saved.kind, 'food');
      assert.strictEqual(saved.label, 'Half a bag of nuts', 'whitespace is normalised');
      assert.strictEqual(saved.grams, 90, 'stated grams ride along — the plugin covers its meals with them');
      assert.strictEqual(saved.amountMl, undefined);
      assert.strictEqual(saved.kcal, undefined, 'no kcal is ever fabricated');
    });

    await t.test('a counted check-in keeps its units, on the write and on every re-read', function () {
      // User report 2026-12-05: pressing a \u00d72 meal row updated nothing. The
      // dialog logged one serving, but the day's normaliser dropped `units`, so
      // the row read back 0 eaten and looked untouched.
      var saved = appendIntake({ kind: 'food', units: 1, source: 'onTrail', label: 'Muesli, cold-soak', time: '08:10' });
      assert.strictEqual(saved.units, 1, 'the serving is on the entry it wrote');
      var again = readIntake();
      var row = again.filter(function (e) { return e.label === 'Muesli, cold-soak'; })[0];
      assert.ok(row, 'the entry is in the day\u2019s log');
      assert.strictEqual(row.units, 1, 'and a re-read keeps the count \u2014 this is what the row totals');
      var normalized = migrateJournalState(readJournalState());
      var kept = normalized.days.D0.intake.filter(function (e) { return e.label === 'Muesli, cold-soak'; })[0];
      assert.strictEqual(kept.units, 1, 'migration keeps it too');
      assert.strictEqual(appendIntake({ kind: 'food', units: 0, label: 'no count' }).units, undefined,
        'a row with no count stores no count rather than a zero');
      mod.removeIntake({ source: 'onTrail', label: 'Muesli, cold-soak' });
      mod.removeIntake({ label: 'no count' });
    });

    await t.test('an entry with no kind is allowed — the shape grew, it did not change', function () {
      var saved = appendIntake({ time: '12:00' });
      assert.ok(saved && saved.id);
      assert.strictEqual(saved.kind, undefined);
      assert.strictEqual(readIntake().length, 3);
    });

    await t.test('removal can be scoped to one row label', function () {
      var before = readIntake().length;
      appendIntake({ kind: 'water', amountMl: 200, source: 'onTrail', label: 'Water Carry 0.4L' });
      appendIntake({ kind: 'water', amountMl: 200, source: 'onTrail', label: 'Water Carry 0.8L' });
      var removed = mod.removeIntake({ kind: 'water', source: 'onTrail', label: 'Water Carry 0.4L' });
      assert.strictEqual(removed, 1, 'only the row it names goes, even at the same amount');
      var left = readIntake();
      assert.strictEqual(left.length, before + 1);
      assert.ok(left.some(function (e) { return e.label === 'Water Carry 0.8L'; }),
        'the other row keeps its drink');
      mod.removeIntake({ source: 'onTrail' });
    });

    await t.test('removal can be scoped to one amount, leaving other drinks', function () {
      var before = readIntake().length;
      appendIntake({ kind: 'water', amountMl: 250, source: 'nearbyTrails' });
      appendIntake({ kind: 'water', amountMl: 250, source: 'nearbyTrails' });
      appendIntake({ kind: 'water', amountMl: 500, source: 'nearbyTrails' });
      var removed = mod.removeIntake({ kind: 'water', amountMl: 250, source: 'nearbyTrails', limit: 1 });
      assert.strictEqual(removed, 1, 'one matching statement is removed');
      var left = readIntake();
      assert.strictEqual(left.length, before + 2, 'the other drinks stay (got ' + left.length + ')');
      assert.ok(left.some(function (e) { return e.amountMl === 500; }),
        'including the one of a different amount');
      assert.strictEqual(mod.removeIntake({ source: 'nearbyTrails' }), 2,
        'and the same criterion without a limit still sweeps the rest');
    });

    await t.test('a save from a STALE editor does not drop the check-ins it never saw', function () {
      // The editor holds the whole state in memory and writes it whole. Take a
      // copy, log a drink behind its back, then let it save its old copy.
      var stale = JSON.parse(JSON.stringify(readJournalState()));
      var before = readIntake().length;
      var logged = appendIntake({ kind: 'water', amountMl: 250, time: '13:00' });
      assert.strictEqual(readIntake().length, before + 1);
      stale.days.D0.title = 'Edited while the log grew';
      saveJournalState(stale);
      var after = readIntake();
      assert.strictEqual(after.length, before + 1, 'the merged write keeps the entry');
      assert.ok(after.some(function (e) { return e.id === logged.id; }), 'and keeps the exact entry');
      assert.strictEqual(readJournalState().days.D0.title, 'Edited while the log grew',
        'while the editor\u2019s own field still wins');
    });

    await t.test('the merge is id-based: a re-save never duplicates', function () {
      var count = readIntake().length;
      saveJournalState(readJournalState());
      assert.strictEqual(readIntake().length, count);
    });

    await t.test('malformed or old data reads as an empty log, never as garbage', function () {
      var migrated = migrateJournalState({ days: { D0: { intake: 'nonsense' } } });
      assert.deepStrictEqual(migrated.days.D0.intake, []);
      var kept = migrateJournalState({ days: { D0: { intake: [{ time: '08:00' }, null, { kind: 'water', amountMl: '400' }] } } });
      assert.strictEqual(kept.days.D0.intake.length, 2, 'objects survive, junk does not');
      assert.strictEqual(kept.days.D0.intake[1].amountMl, 400, 'a numeric string is read as a number');
    });
  } finally {
    global.window = prevWindow;
  }
});

test('JournalService — audit 2026-09 regressions (J1/J2/J3/J13)', async function (t) {
  var {
    createEmptyDay,
    migrateJournalState,
    readJournalState,
    saveJournalState,
    sectionStatusForDay,
    sectionDone,
    claimPrefilledValues,
    journalCompletion,
    countSectionsNeedingAttention,
    dayDateISO,
    dayDateLabel,
    JOURNAL_SECTIONS
  } = await import('./JournalService.mjs');

  function makeWindow(seed) {
    var store = {};
    if (seed) {
      Object.keys(seed).forEach(function (k) { store[k] = String(seed[k]); });
    }
    return {
      localStorage: {
        getItem: function (k) { return Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null; },
        setItem: function (k, v) { store[k] = String(v); },
        removeItem: function (k) { delete store[k]; }
      },
      __store: store
    };
  }
  var prevWindow = global.window;

  try {
    // J13 — every field the user can type in must survive a read round-trip.
    await t.test('J13: pitch/camp fields survive a read and a save', function () {
      global.window = makeWindow();
      var day = createEmptyDay('D0');
      day.pitchGround = 'Comfortable';
      day.pitchWind = 'Sheltered';
      day.pitchNoise = 'Very quiet';
      day.pitchSleep = 'Slept great';
      day.pitchNotes = 'flat spot by the creek';
      day.notes = 'great day';
      day.actualWeight = '9.9';
      global.window.localStorage.setItem('td_active_trip_journal', JSON.stringify(
        { version: 1, tripName: 'T', tripDesc: '', tripPhotoUrl: '', activeDay: 'D0', days: { D0: day } }
      ));

      var out = readJournalState().days.D0;
      assert.strictEqual(out.pitchGround, 'Comfortable', 'pitchGround survives');
      assert.strictEqual(out.pitchWind, 'Sheltered', 'pitchWind survives');
      assert.strictEqual(out.pitchNoise, 'Very quiet', 'pitchNoise survives');
      assert.strictEqual(out.pitchSleep, 'Slept great', 'pitchSleep survives');
      assert.strictEqual(out.pitchNotes, 'flat spot by the creek', 'pitchNotes survives');

      saveJournalState(readJournalState());
      var persisted = JSON.parse(global.window.localStorage.getItem('td_active_trip_journal')).days.D0;
      assert.strictEqual(persisted.pitchGround, 'Comfortable', 'pitch survives the save too');
    });

    // J1 — the legacy array shape must be MOVED to the notes key, not lost.
    await t.test('J1: a legacy quick-notes array is rehomed to the notes key', function () {
      var legacy = [
        { text: 'Legacy note one', createdAt: '2026-08-01T09:00:00.000Z' },
        { text: 'Legacy note two', createdAt: '2026-08-02T09:00:00.000Z' }
      ];
      global.window = makeWindow({ td_active_trip_journal: JSON.stringify(legacy) });

      var state = readJournalState();
      var notes = JSON.parse(global.window.localStorage.getItem('td_active_trip_journal_notes'));
      assert.strictEqual(notes.length, 2, 'both legacy notes moved to the notes key');
      assert.strictEqual(notes[0].text, 'Legacy note one');
      assert.strictEqual(
        global.window.localStorage.getItem('td_active_trip_journal'), null,
        'the structured key is freed for the journal'
      );
      assert.ok(state.days && state.days.D0, 'a clean journal is returned');

      // A save afterwards must NOT destroy the rehomed notes.
      saveJournalState(state);
      var notesAfter = JSON.parse(global.window.localStorage.getItem('td_active_trip_journal_notes'));
      assert.strictEqual(notesAfter.length, 2, 'notes survive a subsequent journal save');
    });

    await t.test('J1: rehoming is idempotent and appends to existing notes', function () {
      global.window = makeWindow({
        td_active_trip_journal: JSON.stringify([{ text: 'Legacy', createdAt: 'c1' }]),
        td_active_trip_journal_notes: JSON.stringify([{ text: 'Already here', createdAt: 'c0' }])
      });
      readJournalState();
      var notes = JSON.parse(global.window.localStorage.getItem('td_active_trip_journal_notes'));
      assert.strictEqual(notes.length, 2, 'existing notes kept, legacy appended');
      assert.strictEqual(notes[0].text, 'Already here');
      assert.strictEqual(notes[1].text, 'Legacy');

      // Re-running with the same legacy payload must not duplicate.
      global.window.localStorage.setItem('td_active_trip_journal',
        JSON.stringify([{ text: 'Legacy', createdAt: 'c1' }]));
      readJournalState();
      var again = JSON.parse(global.window.localStorage.getItem('td_active_trip_journal_notes'));
      assert.strictEqual(again.length, 2, 'a re-run does not duplicate the note');
    });

    // J2 — app-seeded values must not read as "logged".
    await t.test('J2: a purely prefilled day reports nothing logged', function () {
      var day = createEmptyDay('D0');
      // What hydrateJournalFromTrip seeds on a fresh trip.
      day.actualCondition = 'Clear';
      day.actualMinTemp = '5';
      day.actualMaxTemp = '17';
      day.waterConsumed = '4.4';
      day.electrolytes = '2';
      day.nutritionCalories = '2400';
      day.nutritionProtein = '80';
      day.nutritionFoodKg = '1.2';
      day.plannedWeight = '8';
      day.prefilled = {
        actualCondition: 'Clear', actualMinTemp: '5', actualMaxTemp: '17',
        waterConsumed: '4.4', electrolytes: '2', nutritionCalories: '2400',
        nutritionProtein: '80', nutritionFoodKg: '1.2', plannedWeight: '8'
      };

      assert.strictEqual(sectionDone(day, 'weather'), false, 'Weather is not logged from the forecast');
      assert.strictEqual(sectionDone(day, 'hydration'), false, 'Hydration is not logged from the plan');
      assert.strictEqual(sectionDone(day, 'gear'), false, 'Gear is not logged from the plan weight');

      // The user corrects the weather → the section counts.
      day.actualCondition = 'Overcast';
      assert.strictEqual(sectionDone(day, 'weather'), true, 'a corrected value counts as logged');
    });

    // J2, the other half (2026-09 user report): provenance must not be
    // PERMANENT. A value the user supplies belongs to them, so the day's
    // summary cards (a presence test, which said "Done") and the canonical
    // section pills can never disagree about the same day again.
    await t.test('J2: claimPrefilledValues hands a supplied value to the user', function () {
      var day = createEmptyDay('D0');
      day.waterConsumed = '2.5';
      day.electrolytes = '4';
      day.actualCondition = 'Clear';
      day.plannedWeight = '8';
      day.prefilled = { waterConsumed: '2.5', electrolytes: '4', actualCondition: 'Clear', plannedWeight: '8' };

      assert.strictEqual(sectionDone(day, 'hydration'), false, 'still the plan before the user touches it');
      claimPrefilledValues(day, ['waterConsumed']);
      assert.strictEqual(sectionDone(day, 'hydration'), true,
        'the water the user supplied now counts — even at the value the plan seeded');
      assert.strictEqual(sectionDone(day, 'weather'), false,
        'claiming one field leaves the rest of the day prefilled');
      assert.strictEqual(day.prefilled.electrolytes, '4', 'only the claimed field loses provenance');

      // A full-form submit (no field list) takes the whole day.
      claimPrefilledValues(day);
      assert.deepStrictEqual(day.prefilled, {}, 'a full submit claims every prefilled field');
      assert.strictEqual(sectionDone(day, 'weather'), true, 'and the Weather section follows');
      assert.strictEqual(sectionDone(day, 'gear'), true, 'and Gear (plan vs actual weight) follows');

      // Idempotent, and safe on days with nothing prefilled.
      claimPrefilledValues(day);
      claimPrefilledValues(day, ['nope']);
      assert.deepStrictEqual(day.prefilled, {}, 're-claiming is a no-op');
      assert.strictEqual(claimPrefilledValues(createEmptyDay('D1')).prefilled !== undefined, true,
        'an unseeded day keeps its (empty) prefilled map');
      assert.strictEqual(claimPrefilledValues(null), null, 'null-safe');
    });

    await t.test('J2: prefilled provenance survives migration', function () {
      var day = createEmptyDay('D0');
      day.actualCondition = 'Clear';
      day.prefilled = { actualCondition: 'Clear' };
      var migrated = migrateJournalState({ days: { D0: day } });
      assert.deepStrictEqual(migrated.days.D0.prefilled, { actualCondition: 'Clear' },
        'prefilled carries through the migrator');
      assert.strictEqual(sectionDone(migrated.days.D0, 'weather'), false,
        'and the migrated day still reports Weather as unlogged');
    });

    // J3 — one model, plugin-aware denominator.
    await t.test('J3: the denominator follows the enabled plugin set', function () {
      var day = createEmptyDay('D0');
      var all = sectionStatusForDay(day, function () { return true; });
      assert.strictEqual(all.total, JOURNAL_SECTIONS.length, 'all sections when every plugin is on');
      assert.strictEqual(all.total, 10, 'ten canonical sections');

      var weatherAndPitchOff = sectionStatusForDay(day, function (id) {
        return id !== 'weather' && id !== 'pitch';
      });
      assert.strictEqual(weatherAndPitchOff.total, 8, 'gated sections leave the denominator');
      assert.strictEqual(
        weatherAndPitchOff.sections.filter(function (s) { return s.key === 'weather'; }).length, 0,
        'the Weather section is not counted at all when the plugin is off'
      );

      // A day that fully satisfies the reduced set must read 100%, which the
      // old hardcoded /10 could never do.
      var full = createEmptyDay('D0');
      full.moments = [{ id: 'm1', text: 'x' }];
      full.rating = 5;
      full.distance = '12';
      full.crewMorale = 'high';
      full.links = [{ id: 'l1', url: 'https://example.com' }];
      full.notes = 'n';
      full.actualWeight = '9';
      full.waterConsumed = '3';
      var reduced = sectionStatusForDay(full, function (id) {
        return id !== 'weather' && id !== 'pitch';
      });
      assert.strictEqual(reduced.done, reduced.total, 'every applicable section is logged');
      assert.strictEqual(reduced.pct, 100, 'and the percentage reaches 100');
    });

    // J3 follow-up (2026-09 user report): a section's NUMBER and its DOM anchor
    // are its CANONICAL position, never its index in the filtered list. With
    // two plugins off the survivors were renumbered, so the pill a user read as
    // "7. Hydration" carried data-jump-sec="sec-7" — the Weather article.
    await t.test('J3: section numbers stay canonical when plugins are off', function () {
      var day = createEmptyDay('D0');
      var all = sectionStatusForDay(day, function () { return true; });
      for (var i = 0; i < all.sections.length; i++) {
        assert.strictEqual(all.sections[i].num, i + 1,
          'unfiltered: num is the position in JOURNAL_SECTIONS');
      }
      assert.strictEqual(all.sections.filter(function (s) { return s.key === 'hydration'; })[0].num, 9,
        'Hydration is canonically #9');

      var reduced = sectionStatusForDay(day, function (id) {
        return id !== 'adventureTeam' && id !== 'gearManager';
      });
      var hyd = reduced.sections.filter(function (s) { return s.key === 'hydration'; })[0];
      var wx = reduced.sections.filter(function (s) { return s.key === 'weather'; })[0];
      assert.strictEqual(hyd.num, 9,
        'Hydration still anchors at #sec-9 (it sits at filtered index 7)');
      assert.strictEqual(wx.num, 7, 'and #sec-7 is still Weather');
      assert.notStrictEqual(hyd.num, reduced.sections.indexOf(hyd) + 1,
        'the filtered index is NOT the section number');
      assert.strictEqual(reduced.sections.length, 8, 'gated sections still leave the list');
    });

    await t.test('J3: the legacy count delegates to the canonical model', function () {
      var day = createEmptyDay('D0');
      var all = sectionStatusForDay(day, null);
      assert.strictEqual(countSectionsNeedingAttention(day), all.total - all.done,
        'countSectionsNeedingAttention agrees with sectionStatusForDay');
      assert.strictEqual(countSectionsNeedingAttention(day), 10, 'an empty day needs all ten');
    });

    await t.test('J3: journalCompletion sums every day with one denominator', function () {
      var state = { days: { D0: createEmptyDay('D0'), D1: createEmptyDay('D1') } };
      var none = journalCompletion(state, null);
      assert.strictEqual(none.total, 20, 'two days x ten sections');
      assert.strictEqual(none.pct, 0, 'nothing logged');

      state.days.D0.moments = [{ id: 'm1', text: 'x' }];
      var one = journalCompletion(state, null);
      assert.strictEqual(one.done, 1);
      assert.strictEqual(one.pct, 5, '1 of 20');

      assert.strictEqual(journalCompletion({ days: {} }, null), null, 'no days -> null');
      assert.strictEqual(journalCompletion({}, null), null, 'no state.days -> null');
    });

    await t.test('J9: one day-date seam answers in label and ISO form', function () {
      var start = '2026-07-14T07:00';
      assert.strictEqual(dayDateISO('D0', start), '2026-07-14', 'first day is the start date');
      assert.strictEqual(dayDateISO('D2', start), '2026-07-16', 'day index offsets by whole days');
      assert.strictEqual(dayDateLabel('D0', start, 'en'), 'Tue 14', 'the label reads the same day');
      assert.strictEqual(dayDateISO('D1', Date.parse(start)), '2026-07-15', 'epoch-ms archive starts work');
      assert.strictEqual(dayDateISO('D0', ''), '', 'no readable start -> no fabricated date');
      assert.strictEqual(dayDateLabel('D0', '', 'en'), '', 'the label stays blank too');
    });
  } finally {
    global.window = prevWindow;
  }
});


test('JournalService share card: a canonical null score stays unscored', async function (t) {
  var svc = await import('./JournalService.mjs');
  var draft = { origin: 'Test City', intensity: 'mod', durationDays: 1 };
  var prevWindow = globalThis.window;
  try {
    // No canonical loaded (a pre-boot share): the legacy intensity heuristic is
    // the documented stand-in.
    globalThis.window = {};
    var legacy = svc.generateSocialShareHtml(draft, null);
    assert.match(legacy, /\d+\/100/, 'the no-canonical fallback still scores');

    // Canonical answered, but with no forecast. That is FINAL: the share card
    // must not turn a calm payload into a number.
    globalThis.window = {
      atComputeTripScore: function () { return { score: null, hasLiveWeather: false }; }
    };
    var unscored = svc.generateSocialShareHtml(draft, { current: { wind: 5, rain: 0, temp: 15 } });
    assert.ok(!/\d+\/100/.test(unscored), 'a canonical null renders no score badge');

    // Canonical answered with a number: the card uses THAT number and does not
    // re-derive a second, weather-only score from the payload.
    globalThis.window = {
      atComputeTripScore: function () { return { score: 77, hasLiveWeather: true }; }
    };
    var scored = svc.generateSocialShareHtml(draft, { current: { wind: 90, rain: 100, temp: 40 } });
    assert.match(scored, /77\/100/, 'the canonical number wins over the weather heuristic');
  } finally {
    if (prevWindow === undefined) delete globalThis.window; else globalThis.window = prevWindow;
  }
});
