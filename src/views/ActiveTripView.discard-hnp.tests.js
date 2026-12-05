/**
 * ActiveTripView.discard-hnp.tests.js — a discarded trip's HYDRATION state goes
 * with it.
 * ============================================================================
 *
 * WHY THIS SUITE EXISTS
 * ---------------------
 * "PLAN NEW TRIP" on the dashboard discards the running trip and opens the
 * designer. The teardown walks `AT_ACTIVE_TRIP_KEYS`, and the hydration trip
 * state was NOT in it:
 *
 *   - `td_hnp_frozen_plan` — the plan the finished trip started with. A snapshot
 *     is trusted whenever the shell still reports a trip running (it falls back
 *     to the stamp the record itself carries), so a discard that left it behind
 *     answered the NEXT trip with the PREVIOUS one's figures.
 *   - `td_hnp_plan_adjust` — the stepped amounts of that trip.
 *   - `td_hydration_scenario` — the simulator's dialled patch.
 *
 * (user report 2026-12-05: "we do need to discard!!! anything related to a
 * previous trip".)
 *
 * WHAT IS PINNED
 * --------------
 *   1. the three keys are in the ONE list every teardown door iterates;
 *   2. the teardown removes every key in that list (no hand-written subset);
 *   3. the history keys are still NOT in it — a discard must not erase the
 *      archive of completed trips.
 *
 * Run:    node src/views/ActiveTripView.discard-hnp.tests.js
 */

'use strict';

const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const SRC = fs.readFileSync(path.join(__dirname, 'ActiveTripView.mjs'), 'utf8');

let passed = 0;
const failures = [];
function ok(cond, message) {
  if (cond) { passed += 1; return; }
  failures.push(message);
  console.log('  ✗ ' + message);
}

/** The `AT_ACTIVE_TRIP_KEYS` array literal, evaluated. */
function activeTripKeys() {
  const start = SRC.indexOf('var AT_ACTIVE_TRIP_KEYS = [');
  if (start === -1) throw new Error('AT_ACTIVE_TRIP_KEYS is gone');
  let depth = 0;
  let from = SRC.indexOf('[', start);
  for (let i = from; i < SRC.length; i += 1) {
    if (SRC[i] === '[') depth += 1;
    else if (SRC[i] === ']') {
      depth -= 1;
      if (depth === 0) {
        const literal = SRC.slice(from, i + 1);
        // The list is written with the module's own constants; the suite only
        // needs their NAMES resolved so the literal can be evaluated.
        const sandbox = {
          AT_DRAFT_KEY: 'td_shell_designer_draft',
          AT_CONFIRM_STATE_KEY: 'td_at_confirm',
          AT_JOURNAL_KEY: 'td_journal',
          AT_JOURNAL_NOTES_KEY: 'td_journal_notes',
          AT_TRAIL_LAUNCHED_KEY: 'td_trail_launched',
          AT_PITCH_SHOWN_KEY: 'td_pitch_guide_shown',
        };
        vm.createContext(sandbox);
        return vm.runInContext('(' + literal + ')', sandbox);
      }
    }
  }
  throw new Error('unterminated AT_ACTIVE_TRIP_KEYS');
}

console.log('\n1. THE HYDRATION TRIP STATE IS DISCARDED WITH THE TRIP');
{
  const keys = activeTripKeys();
  ok(Array.isArray(keys) && keys.length > 10, 'the list is the trip teardown (got ' + keys.length + ' keys)');
  ok(keys.indexOf('td_hnp_frozen_plan') !== -1,
    'the frozen plan is discarded — a leftover answers the next trip with the last one\\u2019s figures');
  ok(keys.indexOf('td_hnp_plan_adjust') !== -1, 'and its stepped amounts');
  ok(keys.indexOf('td_hydration_scenario') !== -1, 'and the simulator patch every card reads');
  ok(keys.indexOf('mission_deployed_at') !== -1, 'the deploy stamp still goes (the trip is over)');
  ok(keys.every((k, i) => keys.indexOf(k) === i), 'no key is listed twice');
}

console.log('\n2. EVERY DOOR WALKS THE ONE LIST');
{
  const teardown = SRC.slice(SRC.indexOf('function atClearActiveTripState('), SRC.indexOf('function atStampMissionCompletion('));
  ok(teardown.length > 0, 'the canonical teardown exists');
  ok(/var keys = AT_ACTIVE_TRIP_KEYS\.slice\(\)/.test(teardown),
    'it copies the published list rather than naming keys by hand');
  ok(/for \(var ki = 0; ki < keys\.length; ki\+\+\)[\s\S]{0,200}removeItem\(keys\[ki\]\)/.test(teardown),
    'and removes every key in it');
  // The dashboard's PLAN NEW TRIP path and the modal gate both route here.
  const dashboard = fs.readFileSync(path.join(__dirname, 'DashboardView.mjs'), 'utf8');
  ok(dashboard.indexOf('atClearActiveTripState') !== -1,
    'PLAN NEW TRIP discards through that one teardown');
  ok(/window\.AT_ACTIVE_TRIP_KEYS/.test(dashboard),
    'and its load-order fallback reads the published list too (no private copy to drift)');
}

console.log('\n3. HISTORY IS NOT DISCARDED');
{
  const keys = activeTripKeys();
  ['mission_history_logs', 'trip_dialed_pastLogs_cache'].forEach((k) => {
    ok(keys.indexOf(k) === -1, k + ' survives a discard (it is the archive, not the trip)');
  });
}

console.log('\n────────────────────────────────────────');
console.log('discard-hnp tests: ' + passed + ' passed / ' + failures.length + ' failed');
if (failures.length) process.exitCode = 1;
