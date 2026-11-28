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
// The stamp is the PRESS's moment when one is handed over (a queued press keeps
// its own clock through a replay) and now otherwise.
assert(/if \(consumed === true && !wasOn\) _stampConsumedAt\(dateISO, key, isFinite\(actMs\) && actMs > 0 \? actMs : Date\.now\(\)\);/.test(STORE),
  'a set that turns the flag on stamps the moment');
assert(/else if \(consumed !== true\) _stampConsumedAt\(dateISO, key, 0\);/.test(STORE),
  'taking the flag back forgets the moment');
assert(/if \(state\[String\(dateISO\)\]\[key\] === true && !prev\) _stampConsumedAt\(dateISO, key, Date\.now\(\)\);/.test(STORE),
  'a toggle stamps it too — every door writes the same two facts');
assert(/getConsumedAt: getConsumedAt,/.test(STORE), 'and it is published for classic-include consumers');
assert(/resetConsumption\(\) \{[\s\S]{0,240}CONSUMED_AT_KEY/.test(STORE),
  'a new trip clears the act times with the flags');

// ── the row prints the act, not the suggestion ──────────────────────────────
assert(/adviceLoggedAt = Number\(adviceStore\.getConsumedAt\(adviceDayISO, adviceLogKey\)\) \|\| 0;/.test(VIEW),
  'the row asks the store when it was logged, on the day the row belongs to');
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

// ── the row's OWN day ───────────────────────────────────────────────────────
// Flags are stored per calendar day, and a multi-day trip's log holds rows from
// more than one. Reading and writing every row against "today" hid yesterday's
// logged advice and wrote false records into today's map (bug 2026-11-28).
assert(/var adviceDayISO = atTimelineDayISO\(row\.at\) \|\| atTimelineTodayISO\(\);/.test(VIEW),
  'a row resolves the day from its own stamp');
assert(/getConsumption\(adviceDayISO\)/.test(VIEW) && /getConsumedAt\(adviceDayISO, adviceLogKey\)/.test(VIEW),
  'and reads its logged state there');
assert(/data-at-tl-day="' \+ escapeHtml\(adviceDayISO\)/.test(VIEW),
  'the button carries that day for the press');
assert(/data-at-tl-undo-day="' \+ escapeHtml\(adviceDayISO\)/.test(VIEW),
  'and so does its undo');
assert(/dateISO: intakeDayISO,/.test(VIEW), 'the press writes to the row\u2019s day');
assert(/dateISO: undoDayISO,/.test(VIEW), 'the undo takes back from the same day');
assert(!/dateISO: atTimelineTodayISO\(\),/.test(VIEW),
  'no advice write still hardcodes today');

// The helper itself, run from source: a stamp belongs to ITS day, whatever the
// clock says now.
(() => {
  const a = VIEW.indexOf('function atTimelineDayISO(');
  const b = VIEW.indexOf('function atTimelineTodayISO(');
  assert(a > 0 && b > a, 'the day helper is where this test expects it');
  const makeDay = new Function(VIEW.slice(a, b) + '\nreturn atTimelineDayISO;')();
  const stamp = new Date(2026, 10, 26, 23, 40).getTime();
  assert(makeDay(stamp) === '2026-11-26', 'a late-evening stamp keeps its own date (got ' + makeDay(stamp) + ')');
  const early = new Date(2026, 10, 27, 0, 20).getTime();
  assert(makeDay(early) === '2026-11-27', 'and the next day\u2019s first minutes do not borrow it');
  assert(makeDay('nonsense') === '', 'an unreadable stamp states no day rather than a wrong one');
  assert(makeDay(Date.now()) === makeDay(undefined), 'no argument means now');
})();

console.log('\n' + passed + ' passed, ' + failed + ' failed');
if (failed) process.exit(1);
