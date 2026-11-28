/**
 * ActiveTripTimeline.logged-time.tests.js — a logged recommendation prints WHEN
 * IT WAS LOGGED, not when the plan suggested it.
 * ============================================================================
 *
 * The tick is a record of an act, and the act happened at its own hour. A row
 * that says "Nov 28 · 18:00 ✓" when the reader actually answered it at 19:40
 * makes the day's log read wrong (user request 2026-11-28: "if the user logs
 * this, we should update the date time of this to when the user logged it, not
 * when it is suggested. if the user undo we can show again the recommended
 * time").
 *
 * These assertions pin the contract:
 *   • the act time comes from the ONE store, beside the flag it belongs to;
 *   • the row prints it only when there IS one (a log predating this, or no log
 *     at all, keeps the suggestion instead of inventing a time);
 *   • undoing the log clears the stored time, so the suggestion returns;
 *   • the row keeps its suggested POSITION in the list (`row.at` still sorts).
 *
 * The renderer cannot be mounted here (ActiveTripView.tests.js crashes at
 * baseline), so this reads the source contract — the approach
 * ActiveTripTimeline.next-only.tests.js already takes for this file.
 *
 * Run:    node src/views/ActiveTripTimeline.logged-time.tests.js
 */

'use strict';

const fs = require('fs');
const path = require('path');

let passed = 0;
let failed = 0;
function assert(cond, msg) {
  if (cond) passed++;
  else { failed++; console.log('  ✗ ' + msg); }
}

const ROOT = path.join(__dirname, '..', '..');
const VIEW = fs.readFileSync(path.join(__dirname, 'ActiveTripView.mjs'), 'utf8');
const STORE = fs.readFileSync(path.join(ROOT, 'src', 'stores', 'hnpConsumptionStore.mjs'), 'utf8');

// ── the store owns the act time, beside the flag ────────────────────────────
assert(/const CONSUMED_AT_KEY = 'td_hnp_consumption_at';/.test(STORE),
  'the act time has its own key, not a timestamp smuggled into a boolean map');
assert(/export function getConsumedAt\(dateISO, itemName\)/.test(STORE),
  'the store exposes the time it recorded');
assert(/if \(consumed === true && !wasOn\) _stampConsumedAt\(dateISO, key, Date\.now\(\)\);/.test(STORE),
  'a set that turns the flag on stamps the moment');
assert(/else if \(consumed !== true\) _stampConsumedAt\(dateISO, key, 0\);/.test(STORE),
  'taking the flag back forgets the moment');
assert(/if \(state\[String\(dateISO\)\]\[key\] === true && !prev\) _stampConsumedAt\(dateISO, key, Date\.now\(\)\);/.test(STORE),
  'a toggle stamps it too — every door writes the same two facts');
assert(/getConsumedAt: getConsumedAt,/.test(STORE), 'and it is published for classic-include consumers');
assert(/resetConsumption\(\) \{[\s\S]{0,240}CONSUMED_AT_KEY/.test(STORE),
  'a new trip clears the act times with the flags');

// ── the row prints the act, not the suggestion ──────────────────────────────
assert(/adviceLoggedAt = Number\(adviceStore\.getConsumedAt\(atTimelineTodayISO\(\), adviceLogKey\)\) \|\| 0;/.test(VIEW),
  'the row asks the store when it was logged');
assert(/if \(adviceWhenLogged\) when = adviceWhenLogged;/.test(VIEW),
  'the printed stamp becomes the act time — and only when one exists');
assert(VIEW.indexOf("var when = atTimelineWhen(row.at);") < VIEW.indexOf('if (adviceWhenLogged) when = adviceWhenLogged;'),
  'it is applied after the scheduled stamp, so the scheduled one is the default');
assert(/if \(!when\) continue;/.test(VIEW), 'a row with no stamp at all is still dropped, never printed blank');
assert(!/row\.at = adviceLoggedAt/.test(VIEW),
  'the row keeps its suggested position: only the printed stamp moves');

// ── undo is the inverse, in the same store ──────────────────────────────────
assert(/data-at-tl-undo-intake=/.test(VIEW), 'a logged row offers its undo');
// The press logs the intake entry under the ROW's text, and `removeIntake`
// matches that label exactly — so the undo has to carry the same string, or the
// drink stays in the day's total while the flag flips off.
assert(/data-at-tl-undo-what="' \+ escapeHtml\(adviceText \|\| label\)/.test(VIEW),
  'and it names exactly what the press named (the row text, not the full sentence)');
assert(/data-at-tl-what="' \+ escapeHtml\(adviceText \|\| label\)/.test(VIEW),
  'the press takes its name from the same expression');
assert(/itemName: undoKey,[\s\S]{0,200}source: 'activeTripTimeline'/.test(VIEW),
  'the undo goes through the same composer (a toggle), which clears the act time');

console.log('\n' + passed + ' passed, ' + failed + ' failed');
if (failed) process.exit(1);
