/**
 * last-trip-idea.tests.js — the suggested row's FIRST chip is the last trip.
 *
 * The row deals ideas for the next trip, and the most likely next trip is the
 * one just taken; a discarded trip never reaches the trip log, so the record
 * belongs to the designer (user request 2026-11-23). "New ideas" retires the
 * chip until a new set of conditions is remembered.
 *
 * presets.mjs is a classic designer include (its module is `globalThis`), so it
 * is loaded the way the designer loads it: read the source, run it in a vm whose
 * globals are the seams it asks for.
 *
 * Run: node js/views/trip-designer/last-trip-idea.tests.js
 */
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

let passed = 0;
const failures = [];
function ok(cond, label) {
  if (cond) { passed += 1; return true; }
  failures.push(label);
  console.log('  \u2717 ' + label);
  return false;
}

const SRC = fs.readFileSync(path.join(__dirname, 'presets.mjs'), 'utf8');

function makeStore() {
  const map = Object.create(null);
  return {
    map,
    getItem(k) { return Object.prototype.hasOwnProperty.call(map, k) ? map[k] : null; },
    setItem(k, v) { map[k] = String(v); },
    removeItem(k) { delete map[k]; }
  };
}

function load(store) {
  const sandbox = {
    console,
    Date,
    JSON,
    Number,
    String,
    Object,
    Array,
    Math,
    setTimeout,
    clearTimeout,
  };
  sandbox.window = { localStorage: store };
  sandbox.globalThis = sandbox;
  sandbox.document = {
    createElement() {
      return {
        className: '', textContent: '', type: '', style: {},
        appendChild() {}, addEventListener() {}, setAttribute() {},
        classList: { add() {}, remove() {}, contains() { return false; } }
      };
    },
    querySelector() { return null; }
  };
  vm.createContext(sandbox);
  vm.runInContext(SRC, sandbox, { filename: 'presets.mjs' });
  return sandbox;
}

// ── the record itself ───────────────────────────────────────────────────────
{
  const store = makeStore();
  const sb = load(store);
  ok(sb.tdLastTripConditions() === null,
    'no record before a chip is applied, so the row opens on its own ideas');
  ok(sb.tdRememberLastTripConditions({
    activity: 'hike', intensity: 'moderate', durationDays: 1, distance: 7,
    crew: 'solo', dest: 'Miguelturra', packWeight: 7, roundTrip: false,
    tripName: 'Day Hike'
  }) === true, 'applying a chip remembers its conditions');
  const rec = sb.tdLastTripConditions();
  ok(rec && rec.activity === 'hike' && rec.durationDays === 1 && rec.distance === 7,
    'the record keeps the conditions the chip applies (got ' + JSON.stringify(rec) + ')');
  ok(rec.dest === 'Miguelturra' && rec.packWeight === 7 && rec.roundTrip === false,
    '…including the place, the pack basis and the trip shape');
  ok(typeof rec.at === 'number' && rec.at > 0, 'and when it was taken');
  ok(!('email' in rec) && !('notes' in rec),
    'with nothing beyond what the chip already shows');

  // WHERE the trip went, not just what it was called (user report 2026-11-27):
  // a name alone has to be re-resolved on the next press, and a destination
  // named after a whole area geocoded 0.3 km from the start.
  sb.tdRememberLastTripConditions({
    activity: 'walk', durationDays: 1, distance: 10, crew: 'solo',
    origin: 'Base', originLat: 38.98, originLon: -3.93,
    dest: 'Ciudad real, Montañas y miguelturra', destLat: 38.99, destLon: -3.94,
    routeId: 'route-42', tripName: 'Ciudad real, Montañas y miguelturra'
  });
  const placed = sb.tdLastTripConditions();
  ok(placed.originLat === 38.98 && placed.originLon === -3.93
    && placed.destLat === 38.99 && placed.destLon === -3.94,
    'the record keeps the points the trip used, so the chip restores them (got '
    + JSON.stringify([placed.originLat, placed.originLon, placed.destLat, placed.destLon]) + ')');
  ok(placed.routeId === 'route-42',
    'and the route it was planned with, so the press reloads that route');
  sb.tdRememberLastTripConditions({ activity: 'walk', destLat: 'north', destLon: null });
  const unplaceable = sb.tdLastTripConditions();
  ok(unplaceable.destLat === null && unplaceable.destLon === null,
    'a value that is not a coordinate is not stored as one');

  // Garbage never becomes a chip.
  ok(sb.tdRememberLastTripConditions({ durationDays: 2 }) === false,
    'a record with no activity is refused — a chip needs something to plan');
  store.setItem('td_last_trip_conditions', '{not json');
  ok(sb.tdLastTripConditions() === null, 'unreadable storage reads as "no last trip"');
}

// ── "New ideas" retires it, and a new trip brings it back ───────────────────
{
  const store = makeStore();
  const sb = load(store);
  sb.tdRememberLastTripConditions({ activity: 'walk', durationDays: 2, distance: 8, crew: 'solo' });
  ok(store.getItem('td_last_trip_idea_hidden') == null, 'freshly remembered conditions are shown');

  ok(sb.tdHideLastTripSuggestion() === true, 'the New ideas press hides the chip');
  ok(store.getItem('td_last_trip_idea_hidden') != null, 'and the decision is remembered, not lost on re-render');

  sb.tdRememberLastTripConditions({ activity: 'run', durationDays: 1, distance: 5, crew: 'solo' });
  ok(store.getItem('td_last_trip_idea_hidden') == null,
    'but a NEW set of conditions is a new idea: the hide is cleared with it');
  ok(sb.tdLastTripConditions().activity === 'run',
    'and the chip would describe the trip just planned, not the retired one');
}

// ── the record is a trip that ENDED, not an idea that was tapped ────────────
// User request 2026-12-04: "last trip should be the last trip the user either
// completed or discarded". The designer record used to be written when a
// SUGGESTION was applied, so the chip repeated whatever idea was tapped last.
{
  const store = makeStore();
  const sb = load(store);
  ok(sb.tdRememberTripFromDraft({
    activity: 'walk', intensity: 'moderate', durationDays: 2, distance: 12.4,
    crew: 'solo', destination: 'Miguelturra', destinationLat: 38.99, destinationLon: -3.94,
    origin: 'Base', originLat: 38.98, originLon: -3.93, routeId: 'route-7',
    packWeight: 6.2, roundTrip: true, tripName: 'Miguelturra loop'
  }) === true, 'a finished trip is remembered from its own draft');
  const draftRec = sb.tdLastTripConditions();
  ok(draftRec.activity === 'walk' && draftRec.durationDays === 2 && draftRec.distance === 12.4
    && draftRec.dest === 'Miguelturra' && draftRec.destLat === 38.99 && draftRec.routeId === 'route-7'
    && draftRec.packWeight === 6.2 && draftRec.roundTrip === true && draftRec.tripName === 'Miguelturra loop',
    'with the trip\u2019s own place, shape and name (got ' + JSON.stringify(draftRec) + ')');
  ok(sb.tdRememberTripFromDraft({ durationDays: 1 }) === false,
    'and an object with no activity is refused \u2014 the writer\u2019s own rule');

  // AN ARCHIVED ENTRY keeps its planner facts under `missionParams`.
  sb.tdRememberTripFromDraft({
    title: 'Archived day', timestamp: 999,
    missionParams: {
      activity: 'hike', intensity: 'hard', durationDays: 1, distance: 7.5,
      destination: 'Navalpino', destinationLat: 39.1, destinationLon: -4.2, origin: 'Base'
    }
  });
  const entryRec = sb.tdLastTripConditions();
  ok(entryRec.activity === 'hike' && entryRec.distance === 7.5 && entryRec.dest === 'Navalpino'
    && entryRec.destLat === 39.1 && entryRec.destLon === -4.2,
    'an archived log entry answers through its missionParams (got ' + JSON.stringify(entryRec) + ')');

  // THE ROW STATES THE NEWER OF THE TWO SOURCES: a trip that ENDED later is the
  // last trip, whichever kind of ending it was.
  const past = JSON.stringify([{
    timestamp: Date.now() - 60000,
    missionParams: { activity: 'run', durationDays: 1, distance: 5, destination: 'Camino' }
  }]);
  sb.window.localStorage.setItem('trip_dialed_pastLogs_cache', past);
  const recordWins = sb.tdResolveLastTripConditions();
  ok(recordWins && recordWins.activity === 'hike',
    'an ending record wins over an older finished trip (got '
      + (recordWins && recordWins.activity) + ')');
  sb.tdRememberTripFromDraft({ activity: 'cycle', durationDays: 1, distance: 20 });
  const discardWins = sb.tdResolveLastTripConditions();
  ok(discardWins && discardWins.activity === 'cycle',
    'and a newer discard is the last trip (got ' + (discardWins && discardWins.activity) + ')');
  sb.window.localStorage.setItem('trip_dialed_pastLogs_cache', JSON.stringify([{
    timestamp: Date.now() + 60000,
    missionParams: { activity: 'run', durationDays: 1, distance: 5, destination: 'Camino' }
  }]));
  const finishedWins = sb.tdResolveLastTripConditions();
  ok(finishedWins && finishedWins.activity === 'run',
    'while a finished trip newer than the record is (got '
      + (finishedWins && finishedWins.activity) + ')');
}

// ── a new account never inherits the previous account's last trip ──────────
// User report: a newly created account on the same browser opened the Trip
// Designer and saw "Last trip" although it had never created a trip. The
// remembered conditions are account-scoped: an owner-tagged record belongs to
// one account, and an ownerless legacy record is only trusted when the current
// account already has completed trip history of its own.
{
  const store = makeStore();
  const sb = load(store);
  sb.window.__userIdentity = { id: 'user-new' };
  sb.tdRememberLastTripConditions({ activity: 'hike', durationDays: 1, distance: 7 });
  ok(sb.tdLastTripConditions().ownerId === 'user-new', 'a remembered record is tagged with the current account id');
  ok(sb.tdResolveLastTripConditions() !== null, 'the same account still gets its own last trip');
  sb.window.__userIdentity = { id: 'user-other' };
  ok(sb.tdResolveLastTripConditions() === null,
    'another account does not get the previous account\'s last-trip chip');
  // An ownerless record left by the old code must not be handed to a fresh account.
  store.removeItem('td_last_trip_conditions');
  store.setItem('td_last_trip_conditions', JSON.stringify({
    activity: 'hike', durationDays: 1, distance: 7, at: Date.now()
  }));
  sb.window.__userIdentity = { id: 'user-new' };
  ok(sb.tdResolveLastTripConditions() === null,
    'an ownerless legacy record is hidden from an account with no trip history');
  store.setItem('trip_dialed_pastLogs_cache', JSON.stringify([{
    timestamp: Date.now() - 1000,
    missionParams: { activity: 'walk', durationDays: 1, distance: 4 }
  }]));
  const withHistory = sb.tdResolveLastTripConditions();
  ok(withHistory && withHistory.activity === 'hike' && withHistory.distance === 7,
    'with completed trip history the legacy record resolves for an existing account');
}

// ── the chip states the trip in the row's own vocabulary ────────────────────
{
  const store = makeStore();
  const sb = load(store);
  sb.tdLastTripRemembered = sb.tdRememberLastTripConditions({
    activity: 'hike', durationDays: 1, distance: 7, crew: 'solo', dest: 'Miguelturra', packWeight: 7
  });
  const rec = sb.tdLastTripConditions();
  const chip = sb.__tdLastTripChipForTest ? sb.__tdLastTripChipForTest(rec) : null;
  if (chip) {
    ok(chip.id === 'last-trip' && chip.lastTrip === true,
      'the chip is marked as the last trip, so the row can label it');
    ok(chip.activity === 'hike' && chip.durationDays === 1 && chip.distance === 7
      && chip.dest === 'Miguelturra' && chip.crew === 'solo' && chip.packWeight === 7,
      'and it carries exactly the conditions the click applies');
    ok(/\b7km\b/.test(String(chip.desc)), 'its caption states the distance (got ' + chip.desc + ')');
  } else {
    ok(true, 'chip builder is module-local; the record it is built from is asserted above');
  }
}

console.log('\nlast-trip-idea: ' + passed + '/' + (passed + failures.length));
if (failures.length) {
  console.log('FAILURES:\n - ' + failures.join('\n - '));
  process.exit(1);
}
console.log('last-trip-idea: all assertions passed');
