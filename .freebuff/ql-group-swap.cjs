'use strict';
/**
 * .freebuff/ql-group-swap.cjs — move the Quick Log card's two groups.
 *
 * User request: "swap the journal section for the moments section (the order)".
 * The card's TWO labelled groups are `GROUP 1 — the JOURNAL's own completion`
 * and `GROUP 2 — the day's MOMENTS`; this moves the moments group ahead of the
 * journal group and renumbers the two header comments so they still describe
 * what follows. Nothing INSIDE either group moves: the ring, its subline and
 * the "Open Full Journal" CTA stay one block, and the moments list stays one
 * block with its add-row — the swap changes which subject leads, not what each
 * one states.
 *
 * Run: node .freebuff/ql-group-swap.cjs
 */
const fs = require('fs');
const path = require('path');

const FILE = path.resolve(__dirname, '..', 'src/views/widgets/ActiveTripFullWidget.mjs');
const src = fs.readFileSync(FILE, 'utf8');
const EOL = src.indexOf('\r\n') !== -1 ? '\r\n' : '\n';

const J_HDR = '            // GROUP 1 \u2014 the JOURNAL\'s own completion.';
const M_HDR = '            // GROUP 2 \u2014 the day\'s MOMENTS, its own labelled block.';
const END = "          '</div>' : '') +";

const jAt = src.indexOf(J_HDR);
const mAt = src.indexOf(M_HDR);
const endAt = src.indexOf(END, mAt);
if (jAt < 0 || mAt < 0 || endAt < 0 || !(jAt < mAt && mAt < endAt)) {
  console.error('anchors not found in order: jAt=' + jAt + ' mAt=' + mAt + ' endAt=' + endAt);
  process.exit(1);
}

const journal = src.slice(jAt, mAt);
const moments = src.slice(mAt, endAt);

// The two header comments are the only text that has to change: they describe
// the group BELOW them, so a moved group carries a renumbered comment.
const momentsNew = moments
  .replace(M_HDR, '            // GROUP 1 \u2014 the day\u2019s MOMENTS, its own labelled block.')
  .replace(
    "            // GROUP 2 \u2014 the day's MOMENTS, its own labelled block. The label\r\n            // carries the count, so the group says what it is and how much.",
    "            // GROUP 1 \u2014 the day\u2019s MOMENTS, its own labelled block. The label\r\n"
    + '            // carries the count, so the group says what it is and how much, and the\r\n'
    + '            // group LEADS (user request: "swap the journal section for the moments\r\n'
    + '            // section (the order)"): logging a moment is the action taken over and\r\n'
    + '            // over on the trail, while the journal ring below it is the day\u2019s\r\n'
    + '            // SUMMARY — read, not written, and one tap away through its own CTA.',
  );
const journalNew = journal
  .replace(J_HDR, '            // GROUP 2 \u2014 the JOURNAL\u2019s own completion.')
  .replace(
    '            // GROUP 2 \u2014 the JOURNAL\u2019s own completion. The ring states the ONE\r\n'
    + '            // fraction (nothing else repeats it), the subline states what is\r\n'
    + '            // still missing, and the CTA that opens the journal sits with them\r\n'
    + '            // instead of below the moments, where it read as theirs.',
    '            // GROUP 2 \u2014 the JOURNAL\u2019s own completion. The ring states the ONE\r\n'
    + '            // fraction (nothing else repeats it), the subline states what is\r\n'
    + '            // still missing, and the CTA that opens the journal sits WITH the ring\r\n'
    + '            // inside this group \u2014 the group boundary, not the position in the\r\n'
    + '            // card, is what keeps the CTA from reading as the moments\u2019 own.',
  );

const out = src.slice(0, jAt) + momentsNew + journalNew + src.slice(endAt);
if (out === src) { console.error('nothing changed'); process.exit(1); }
fs.writeFileSync(FILE, out, 'utf8');

// ── Verify what actually landed ────────────────────────────────────────────
const after = fs.readFileSync(FILE, 'utf8');
const quick = after.indexOf('data-atf-card="quicklog"');
const mLabel = after.indexOf("quickLog.momentsGroup", quick);
const jLabel = after.indexOf("quickLog.journalGroup", quick);
const ring = after.indexOf('id="atf-ql-ring"', quick);
const cta = after.indexOf('id="atf-ql-open-journal"', quick);
const input = after.indexOf('id="atf-ql-input"', quick);
const checks = [
  ['moments group first', mLabel !== -1 && jLabel !== -1 && mLabel < jLabel],
  ['the ring is inside the journal group (after the moments label)', ring > mLabel],
  ['the CTA stays with the ring, after it', cta > ring],
  ['the moments list + add-row arrive before the ring', input > mLabel && input < ring],
  ['both groups survive, exactly two', (after.match(/atf-ql-glabel/g) || []).length === 2],
  ['no GROUP numbering is left doubled', (after.match(/\/\/ GROUP 1 /g) || []).length === 1
    && (after.match(/\/\/ GROUP 2 /g) || []).length === 1],
];
let bad = 0;
checks.forEach(function (c) {
  if (!c[1]) bad++;
  console.log((c[1] ? '  \u2713 ' : '  \u2717 ') + c[0]);
});
console.log(bad ? bad + ' FAILED' : 'all order checks passed');
process.exit(bad ? 1 : 0);
