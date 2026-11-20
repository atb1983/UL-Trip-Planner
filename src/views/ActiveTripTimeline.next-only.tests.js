/**
 * ActiveTripTimeline.next-only.tests.js — "Next per category" is a real switch.
 * ============================================================================
 *
 * The log can hold a dozen intake rows before lunch, and the shape of the day
 * disappears in them (user request 2026-11-20: "add a toggle that only shows in
 * the timeline the next item for the next category instead of showing them all.
 * so it is not that overwhelming").
 *
 * These assertions pin the contract of that switch:
 *   • it exists as a pressed-state button in the category popover, with an
 *     accessible name and the same ✓ mark the category pills carry;
 *   • when on, each category keeps exactly ONE row — the soonest still ahead,
 *     or its latest row when nothing is left to come;
 *   • the choice is a READING preference: it persists through the same writer
 *     and the same stored document as the category switches;
 *   • both locales carry the copy.
 *
 * Run:    node src/views/ActiveTripTimeline.next-only.tests.js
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

// ── the control ─────────────────────────────────────────────────────────────
assert(/data-at-tl-next-only="1"/.test(VIEW),
  'the popover carries a next-only switch (data-at-tl-next-only)');
assert(/class="at-tl-filter-pill at-tl-next-pill' \+ \(nextOn \? ' on' : ''\)/.test(VIEW),
  'it is the canonical pill, with the pressed class driven by its state');
assert(/aria-pressed="' \+ \(nextOn \? 'true' : 'false'\)/.test(VIEW),
  'and it states its pressed state, not just its colour');
assert(/data-at-tl-next-only="1"[\s\S]{0,200}at-tl-filter-check/.test(VIEW),
  'it carries the ✓ mark the category pills use (no colour-only communication)');
assert(/at\.timeline\.nextPerCategoryAria/.test(VIEW),
  'the icon-free label is backed by an accessible name');
assert(/\+ nextPill \+ pills/.test(VIEW),
  'the switch is rendered ABOVE the category pills, before them in the group');

// ── one row per category ────────────────────────────────────────────────────
assert(/if \(atTimelineNextOnlyOn\(\)\) \{\n\s+nextKeep = \{\};/.test(VIEW),
  'the row loop builds a keep-map when the switch is on');
assert(/if \(nAt >= nextNowMs\) \{[\s\S]{0,220}\} else if \(!nRec\.past \|\| nAt > nRec\.pastAt\)/.test(VIEW),
  'it picks the SOONEST row ahead, falling back to the LATEST row behind');
assert(/nextKeep\[nc\] = nextPick\[nc\]\.ahead \|\| nextPick\[nc\]\.past;/.test(VIEW),
  'a category with nothing ahead still shows where it got to (never goes blank)');
assert(/if \(nextKeep && nextKeep\[row\.cat \|\| 'plan'\] !== row\) continue;/.test(VIEW),
  'the loop skips every row that is not its category\'s chosen one');
assert(/Number\(nrow\.at\)/.test(VIEW),
  'the choice is made on the row stamp, not on list position');

// ── a remembered preference ────────────────────────────────────────────────
assert(/var atTimelineNextOnly = false;/.test(VIEW) && /function atTimelineNextOnlyOn\(\)/.test(VIEW)
  && /function atTimelineNextOnlySet\(flag\)/.test(VIEW),
  'the switch has ONE owner (read + set), shared by the markup and the handler');
assert(/var payload = \{ hidden: hidden, nextOnly: atTimelineNextOnly === true \};/.test(VIEW),
  'it persists in the SAME document as the hidden categories');
assert(/atTimelineNextOnly = !!\(raw && typeof raw === 'object' && raw\.nextOnly === true\);/.test(VIEW),
  'and is read back through the same hydration (malformed → off)');
assert(/var nextToggle = target\.closest\('\[data-at-tl-next-only\]'\);[\s\S]{0,420}atTimelineFiltersPersist\(\);[\s\S]{0,320}atRenderBriefingTimeline/.test(VIEW),
  'a press flips it, persists it, and re-renders the SAME host');

// ── layout + copy ──────────────────────────────────────────────────────────
assert(/\.at-tl-next-pill \{ flex: 1 1 100%; \}/.test(HTML),
  'the switch is full width, so it does not read as a tenth category');
const en = (DICT.match(/'at\.timeline\.nextPerCategory'/g) || []).length;
const es = (DICT.match(/'at\.timeline\.nextPerCategoryAria'/g) || []).length;
assert(en === 2 && es === 2,
  'both copy keys exist once per locale (en + es), got ' + en + '/' + es);

console.log('\n' + passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
