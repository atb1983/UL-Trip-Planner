/**
 * ActiveTripTimeline.missed.tests.js — a recommendation that was never logged
 * is MARKED, not merely dimmed.
 * ============================================================================
 *
 * The log dims rows that have passed, which is right for history and wrong for a
 * recommendation nobody answered: the one intake line that needed a decision
 * looked exactly like the twelve that had simply happened (user request
 * 2026-11-28: "if we miss it we should indicate it").
 *
 * These assertions pin the contract that fixes it:
 *   • past + unlogged + older than the grace window  → missed;
 *   • logged, still to come, or only just due        → not missed;
 *   • the mark is a WORD in the row's text and in its accessible name, so it is
 *     never colour-only, and the row stays a button (a late log is a record);
 *   • both locales carry the copy, and they are not the same string.
 *
 * The renderer cannot be mounted in this process (see ActiveTripView.tests.js,
 * which crashes at baseline), so this reads the source contract — the same
 * approach ActiveTripTimeline.next-only.tests.js takes for this file.
 *
 * Run:    node src/views/ActiveTripTimeline.missed.tests.js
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
const HTML = fs.readFileSync(path.join(__dirname, 'ActiveTripView.html'), 'utf8');
const DICT = fs.readFileSync(path.join(ROOT, 'js', 'i18n-dict.mjs'), 'utf8');

// ── the rule ────────────────────────────────────────────────────────────────
assert(/var MISSED_AFTER_MS = AT_TIMELINE_MISSED_MS;/.test(VIEW)
  && /var AT_TIMELINE_MISSED_MS = 20 \* 60000;/.test(VIEW),
  'a grace window exists — one home, because the renderer and the clock both apply it');

assert(/var adviceMissed = !!adviceLogKey && !adviceDone && rowPast[\s\S]{0,120}nowMs - Number\(row\.at\)\) > MISSED_AFTER_MS;/.test(VIEW),
  'missed = has a log key (started trip), not logged yet, past, and older than the window');
assert(/if \(adviceMissed\) rowCls \+= ' is-missed';/.test(VIEW),
  'the state reaches the row class');
assert(VIEW.indexOf("var rowCls = 'at-tl-row'") < VIEW.indexOf("if (adviceMissed) rowCls += ' is-missed';"),
  'and the class is appended after rowCls was built (not read while still undefined)');

// ── the evidence in the row ─────────────────────────────────────────────────
assert(/' <span class="at-tl-missed">'/.test(VIEW),
  'the row carries a visible Missed pill');
assert(/adviceMissed \? missedWord \+ ' \\u00B7 ' : ''/.test(VIEW),
  'and its accessible name opens with the same word');
assert(/\(adviceLogKey && !readOnlyLog\)[\s\S]{0,400}?adviceDone[\s\S]{0,600}?<button type="button"/.test(VIEW),
  'a missed row is still a button: a late log is a real record, and logging clears the mark');
assert(/\.at-tl-row\.is-missed \{[^}]*--at-cat: var\(--warning/.test(HTML),
  'the category rail and wash turn to the warning colour');
assert(/\.at-tl-missed \{[^}]*text-transform: uppercase/.test(HTML),
  'the pill is a word, not a coloured dot');

// ── a missed row is never folded away ───────────────────────────────────────
// The log folds rows older than two hours into an "Earlier" disclosure. A missed
// recommendation older than two hours would land there — hidden exactly when the
// gap matters most — so the fold must skip it.
assert(/if \(adviceMissed\) skipEarlier = true;/.test(VIEW),
  'a missed row is excluded from the Earlier fold');
assert(/if \(!noFoldEarlier && tripHasStarted && !skipEarlier && \(isStartHistoryRow \|\| row\.at < earlierCut\)\)/.test(VIEW),
  'and the fold still reads that flag (the exclusion is wired, not decorative)');

// ── the clock keeps the mark current ────────────────────────────────────────
// A row is drawn once and then left alone, so the mark has to be re-decided by
// the clock while the log sits open — in place, without rebuilding the list.
assert(/function atPatchTimelineClock\(\)/.test(VIEW), 'the log has its own clock patch');
assert(/atEnsureTimelineClock\(\);\n\s+return true;/.test(VIEW),
  'the render starts that clock (once per log, not once per paint)');
assert(/if \(atPatchTimelineClock\(\) === 0\) atClearTimelineClock\(\);/.test(VIEW),
  'and the clock clears itself when the log is gone');
assert(/atClearNowRefreshInterval\(\);\n\s+\/\/ …and the log's clock/.test(VIEW),
  'leaving the view stops it');
assert(/var MISSED_AFTER_MS = AT_TIMELINE_MISSED_MS;/.test(VIEW)
  && /var AT_TIMELINE_MISSED_MS = 20 \* 60000;/.test(VIEW),
  'and the grace window has ONE home, read by the renderer and the clock alike');

// ── copy, in both locales ───────────────────────────────────────────────────
assert(/'at\.timeline\.missed': 'Missed'/.test(DICT), 'English copy exists');
assert(/'at\.timeline\.missed': 'Omitido'/.test(DICT), 'Spanish copy exists, and is not the English value');
// One read per surface: the renderer and the clock each read it once and use the
// same string for the pill and the accessible name.
assert((VIEW.match(/at\.timeline\.missed/g) || []).length === 2,
  'the copy is read once per surface and shared inside it');

console.log('\n' + passed + ' passed, ' + failed + ' failed');
if (failed) process.exit(1);
