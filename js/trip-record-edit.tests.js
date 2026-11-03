/**
 * js/trip-record-edit.tests.js — the two doors a finished trip may open.
 *
 * The contract this pins is mostly about what must NOT move: appending a note
 * or changing a used/unused answer may not touch the score, the stats or the
 * journal day entries, must never mutate the entry it was handed, and must
 * leave a stamp saying the record was edited after the trip. A module that got
 * those wrong would be a quiet rewrite of a logged trip — the exact thing the
 * read-only default exists to prevent.
 *
 * Loaded like js/trip-record.tests.js: the module is a plain IIFE that attaches
 * window.TripRecordEdit, so it runs through a vm sandbox.
 *
 * Run: node js/trip-record-edit.tests.js
 */

'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');

function loadModule(win) {
  const src = fs.readFileSync(path.join(__dirname, 'trip-record-edit.mjs'), 'utf8');
  const sb = { console };
  sb.window = win || {};
  vm.createContext(sb);
  vm.runInContext(src, sb);
  return sb.window.TripRecordEdit;
}

let passed = 0;
const failures = [];
function group(name, fn) {
  const t = {
    assert(cond, msg) {
      if (cond) passed++;
      else failures.push(name + ' — ' + msg);
    },
    assertEq(actual, expected, msg) {
      const ok = JSON.stringify(actual) === JSON.stringify(expected);
      if (ok) passed++;
      else failures.push(name + ' — ' + msg + ' (got ' + JSON.stringify(actual)
        + ', want ' + JSON.stringify(expected) + ')');
    },
  };
  try { fn(t); } catch (err) { failures.push(name + ' — threw: ' + err.message); }
}

/** A finished trip as the archive writes one: the review snapshot carries the
 *  pack, and the outcome lives beside it. */
function finishedTrip() {
  return {
    id: 'trip-1',
    activity: 'hiking',
    peak: 'Snowdon',
    score: 64,
    durationDays: 2,
    distanceKm: 24.5,
    advisories: [{ id: 'a1', severity: 'yellow' }],
    journal: { days: { d1: { moments: [{ text: 'saw a fox' }] } } },
    quickNotes: [{ text: 'rained all morning' }],
    review: {
      gear: [
        { name: 'Softshell', cat: 'Clothing', g: 480, worn: true, unused: false,      ico: '🧥',
      // A reason is part of the row's shape too — '' when none was given, so
      // every reader can test one value instead of three shapes.
      reason: ''
    },
        { name: 'UL Down Jacket', cat: 'Sleep', g: 320, worn: false, unused: true,      ico: '🧥',
      // A reason is part of the row's shape too — '' when none was given, so
      // every reader can test one value instead of three shapes.
      reason: ''
    },
        { name: 'Camp Stove', cat: 'Cook & Hydration', g: 260, worn: false, unused: false },
        { name: 'Sleep Mask / Earplugs', cat: 'Essentials', g: 25, worn: false, unused: true }
      ],
      hnp: { meals: [{ name: 'Oats', servings: 2 }] }
    }
  };
}

// ── 1. The bridge ────────────────────────────────────────────────────────────
group('bridge: the module publishes window.TripRecordEdit', (t) => {
  const M = loadModule({});
  t.assert(!!M, 'window.TripRecordEdit is attached');
  ['gearRows', 'deadWeightKg', 'notes', 'editedAt', 'editedAfterTrip',
    'appendNote', 'setUnused'].forEach((k) => {
    t.assert(typeof M[k] === 'function', 'exposes ' + k + '()');
  });
  // The caps are the module's own contract, so they are readable rather than
  // duplicated as a literal in every caller.
  t.assertEq(M.MAX_NOTE_CHARS, 2000, 'the note cap is stated');
  t.assertEq(M.MAX_NOTES, 50, 'the note-list cap is stated');
});

// ── 2. Reading the pack back ─────────────────────────────────────────────────
group('gearRows / deadWeightKg: read the record, derive the weight', (t) => {
  const M = loadModule({});
  const trip = finishedTrip();
  const rows = M.gearRows(trip);
  t.assertEq(rows.length, 4, 'every row is read');
  t.assertEq(rows[0], { name: 'Softshell', cat: 'Clothing', g: 480, worn: true, unused: false,      ico: '🧥',
      // A reason is part of the row's shape too — '' when none was given, so
      // every reader can test one value instead of three shapes.
      reason: ''
    },
    'a row keeps its name, category, weight, role, verdict and glyph');
  t.assertEq(rows[2].ico, '', 'a record without a glyph reads as an empty glyph, not a guess');
  // 320 + 25 = 345 g of what was carried and never used.
  t.assertEq(M.deadWeightKg(trip), 0.345, 'dead weight is the sum of the UNUSED rows, in kg');
  t.assertEq(M.deadWeightKg({}), 0, 'a record with no pack answers 0, not NaN');
  t.assertEq(M.gearRows(null), [], 'no entry → no rows');
  t.assertEq(M.gearRows({ review: { gear: [{}, { name: '   ' }, null] } }), [],
    'nameless rows are skipped rather than rendered as blanks');
});

// ── 3. Notes: append-only ────────────────────────────────────────────────────
group('appendNote: appends, trims, stamps — and nothing else moves', (t) => {
  const M = loadModule({});
  const trip = finishedTrip();
  const before = JSON.stringify(trip);
  const res = M.appendNote(trip, '  Forgot to say: the bothy was full.  ', 1750000000000);
  t.assert(!!res && !!res.entry, 'a note returns the new entry');
  t.assertEq(res.note, { text: 'Forgot to say: the bothy was full.', at: 1750000000000 },
    'the note carries the trimmed text and the write time');
  t.assertEq(M.notes(res.entry), [{ text: 'Forgot to say: the bothy was full.', at: 1750000000000 }],
    'and reads back through notes()');
  t.assertEq(JSON.stringify(trip), before, 'the entry it was handed is NOT mutated');
  t.assertEq(res.entry.score, 64, 'the score is untouched');
  t.assertEq(res.entry.durationDays, 2, 'the stats are untouched');
  t.assertEq(res.entry.distanceKm, 24.5, 'the distance is untouched');
  t.assertEq(res.entry.quickNotes, [{ text: 'rained all morning' }],
    'the trail notes are untouched — an after-the-trip note is not a trail note');
  t.assertEq(res.entry.journal.days.d1.moments.length, 1,
    'the journal day entries are untouched (so the moments count cannot move)');
  t.assertEq(res.entry.editedAfterTripAt, 1750000000000, 'the entry is stamped as edited after the trip');
  t.assertEq(M.editedAfterTrip(res.entry), true, 'and editedAfterTrip() says so');
  t.assertEq(M.editedAt(res.entry), 1750000000000, 'editedAt() returns the stamp');
  t.assertEq(M.editedAfterTrip(trip), false, 'the untouched record is not stamped');
  t.assertEq(M.editedAt(trip), null, 'editedAt() is null on a record nobody edited');

  // Ordering: notes append, oldest first — the list is a log, not a stack.
  const second = M.appendNote(res.entry, 'Second thought.', 1750000009999);
  t.assertEq(M.notes(second.entry).map((n) => n.text),
    ['Forgot to say: the bothy was full.', 'Second thought.'],
    'notes append in the order they were written');
  t.assertEq(second.entry.postTripNotes.length, 2, 'the list grows by one each time');
});

group('appendNote: refuses what it cannot store honestly', (t) => {
  const M = loadModule({});
  const trip = finishedTrip();
  t.assertEq(M.appendNote(trip, ''), null, 'an empty body is refused');
  t.assertEq(M.appendNote(trip, '   \n  '), null, 'a whitespace body is refused');
  t.assertEq(M.appendNote(trip, null), null, 'null is refused');
  t.assertEq(M.appendNote(null, 'hello'), null, 'a missing entry is refused');
  t.assertEq(M.appendNote('not an object', 'hello'), null, 'a non-object entry is refused');

  const long = M.appendNote(trip, 'x'.repeat(5000), 1);
  t.assertEq(long.note.text.length, M.MAX_NOTE_CHARS, 'an over-long note is capped, not refused');

  // At the cap the write is refused — never silently dropped into a void.
  let full = trip;
  for (let i = 0; i < M.MAX_NOTES; i++) full = M.appendNote(full, 'note ' + i, 1000 + i).entry;
  t.assertEq(M.notes(full).length, M.MAX_NOTES, 'the list fills to its cap');
  t.assertEq(M.appendNote(full, 'one too many', 9999), null, 'past the cap the write is refused');

  // A CRLF body is normalized, so a pasted paragraph does not store carriage
  // returns that render as boxes in the modal.
  const crlf = M.appendNote(trip, 'a\r\nb', 5);
  t.assertEq(crlf.note.text, 'a\nb', 'CRLF is normalized to LF');
  t.assertEq(M.notes({ postTripNotes: [{ text: 'ok', at: '12' }, { text: '' }, null, { text: '   ' }] }),
    [{ text: 'ok', at: 12 }], 'notes() skips empty/malformed entries and coerces the stamp');
});

// ── 4. Reopening the audit ───────────────────────────────────────────────────
group('setUnused: flips one row, derives the weight, stamps the edit', (t) => {
  const M = loadModule({});
  const trip = finishedTrip();
  const before = JSON.stringify(trip);

  // The row the user really did use after all: Camp Stove was never dead weight.
  const used = M.setUnused(trip, 'UL Down Jacket', false, 1750000123456);
  t.assert(!!used, 'a row in the record can be re-answered');
  t.assertEq(JSON.stringify(trip), before, 'the entry it was handed is NOT mutated');
  t.assertEq(M.deadWeightKg(used), 0.025, 'dead weight drops to the remaining unused row');
  t.assertEq(M.gearRows(used)[1].unused, false, 'the row is the one that changed');
  t.assertEq(M.gearRows(used)[2].unused, false, 'its neighbours are unchanged');
  t.assertEq(used.review.gear.length, 4, 'no row is added or removed');
  t.assertEq(used.editedAfterTripAt, 1750000123456, 'the edit is stamped');
  t.assertEq(used.review.auditedAt, 1750000123456, 'the audit carries its own answer time');
  t.assertEq(used.score, 64, 'the score is untouched by the audit');
  t.assertEq(used.advisories.length, 1, 'the hazards are untouched');
  t.assertEq(used.review.hnp.meals.length, 1, 'the meal log is untouched');
  t.assertEq(M.deadWeightKg({ review: { gear: [{ name: 'A', g: 100 }] } }), 0,
    'a row with no verdict is not dead weight (absent is not "unused")');

  // …and the other direction: an item the user now admits was carried for
  // nothing becomes dead weight, because that is the correction they asked for.
  const unused = M.setUnused(trip, 'Camp Stove', true, 42);
  t.assertEq(M.deadWeightKg(unused), 0.605, 'marking a carried item unused adds its grams');

  // Matching is forgiving about case/spacing (the row name comes back from a
  // checklist row), and NEVER invents a row for a name the trip did not carry.
  t.assertEq(M.setUnused(trip, '  ul down jacket  ', false, 7).review.gear[1].unused, false,
    'matching ignores case and surrounding space');
  t.assertEq(M.setUnused(trip, 'Parachute', true, 7), null, 'a name the record does not carry is refused');
  t.assertEq(M.setUnused(trip, '', true, 7), null, 'an empty name is refused');
  t.assertEq(M.setUnused({ review: { gear: [] } }, 'Softshell', true, 7), null,
    'a record with no pack is refused (nothing to audit)');
  t.assertEq(M.setUnused(trip, 'Softshell', true, 7).review.gear[0].worn, true,
    'a worn row keeps its role when its verdict changes');
});

// ── 5. The write contract the UI depends on ──────────────────────────────────
group('the caller can decide what to save', (t) => {
  const M = loadModule({});
  const trip = finishedTrip();
  // Both doors return a whole NEW entry (never a patch), so the wrap-up can
  // hand the same object to both history stores — the two-key write the finish
  // path already performs. A patch would have to be re-applied twice, and the
  // second store would silently keep the old record.
  const noted = M.appendNote(trip, 'a note', 10).entry;
  const audited = M.setUnused(noted, 'Camp Stove', true, 11);
  t.assertEq(M.notes(audited).length, 1, 'a note survives an audit edit');
  t.assertEq(M.deadWeightKg(audited), 0.605, 'and the audit still derives from the rows');
  t.assertEq(audited.editedAfterTripAt, 11, 'the newest edit is the stamp');
  t.assert(JSON.stringify(audited).indexOf('"quickNotes"') !== -1,
    'the rest of the entry travels with it (it is the whole record)');
});

// ── 6. Why an item came home unused ─────────────────────────────────────────
// A reason is written on the ITEM's own row, never into the trip-wide note
// list: the next reader has to know which item it describes. It is a note
// about a verdict, not a verdict — the used/unused answer and the dead weight
// derived from it must not move when one is added.
group('setReason writes the answer on the ITEM row', (t) => {
  const M = loadModule({});
  const trip = finishedTrip();
  const before = JSON.stringify(trip);
  const next = M.setReason(trip, 'camp stove', 'Never got cold enough', 21);
  t.assertEq(JSON.stringify(trip), before, 'the entry handed in is untouched');
  const rowOf = (e) => e.review.gear.filter((r) => r.name === 'Camp Stove')[0] || {};
  t.assertEq(rowOf(next).reason, 'Never got cold enough',
    'the reason lands on the row it is about (matched case-insensitively)');
  t.assertEq(next.editedAfterTripAt, 21, 'and the edit is stamped');
  t.assertEq(M.gearRows(next).filter((r) => r.reason).length, 1,
    'gearRows reports it for exactly the answered row');
  t.assertEq(M.gearRows(next).filter((r) => r.reason)[0].reason,
    'Never got cold enough', 'in one shape, so every reader tests one value');

  const audited = M.setUnused(trip, 'Camp Stove', true, 5);
  const explained = M.setReason(audited, 'Camp Stove', 'Too heavy for the ridge', 6);
  t.assertEq(rowOf(explained).unused, true,
    'adding a reason does not flip the used/unused answer');
  t.assertEq(M.deadWeightKg(explained), M.deadWeightKg(audited),
    'and the dead weight derived from the flags is unchanged');

  const cleared = M.setReason(explained, 'Camp Stove', '   ', 7);
  t.assert(!('reason' in rowOf(cleared)),
    'an empty answer CLEARS the reason (a stored \'\' would read as answered)');
  t.assertEq(cleared.editedAfterTripAt, 7, 'clearing is a stamped edit too');

  t.assertEq(M.setReason(trip, 'Hovercraft', 'nope', 8), null,
    'a name the trip never carried is refused (no invented row)');
  t.assertEq(M.setReason({ id: 'no-pack' }, 'Camp Stove', 'why', 8), null,
    'an entry with no pack is refused');
  const longRow = M.gearRows(M.setReason(trip, 'Camp Stove', 'x'.repeat(600), 9))
    .filter((r) => r.name === 'Camp Stove')[0] || {};
  t.assertEq(String(longRow.reason || '').length, M.MAX_REASON_CHARS,
    'the answer is bounded on write');
});

if (failures.length) {
  console.log('\n✗ js/trip-record-edit.tests.js failures:');
  for (const f of failures) console.log('  · ' + f);
  console.log('\n' + passed + ' passed, ' + failures.length + ' failed\n');
  process.exit(1);
}
console.log('js/trip-record-edit.tests.js: ' + passed + ' passed, 0 failed');
