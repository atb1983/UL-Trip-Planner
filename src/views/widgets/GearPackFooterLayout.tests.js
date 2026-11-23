/**
 * GearPackFooterLayout.tests.js — the pack footer's CTAs in ONE row.
 *
 * The footer carries three groups: the progress column, the bulk writes
 * (Pack All / Unpack All) and the Confirm CTA. The layout used to answer the
 * WINDOW only, so a 480px editor embedded in a wide screen stacked the groups
 * while a cramped 700px window still kept them side by side (user request
 * 2026-11-13: "if width is available try to place the CTAs in 1 row").
 *
 * The rule is a CONTAINER query on `.gp-em-foot`, so it measures the space the
 * footer actually has. These assertions pin both halves: three columns when
 * there is room, the phone stack when there is not.
 *
 * Run: node src/views/widgets/GearPackFooterLayout.tests.js
 */
'use strict';

const fs = require('fs');
const path = require('path');

const SRC = fs.readFileSync(path.join(__dirname, 'GearPackEditModal.mjs'), 'utf8');

let passed = 0;
function ok(cond, msg) {
  if (!cond) { console.error('  ✗ ' + msg); process.exitCode = 1; return; }
  passed++;
}

function group(name, fn) {
  console.log('\n' + name);
  fn();
}

group('the footer measures ITSELF, not the window', () => {
  ok(SRC.indexOf('.gp-em-foot{container-type:inline-size;}') !== -1,
    'the footer declares a container, so the rules follow the space it has');
  ok(/@container \(min-width:430px\)\{/.test(SRC),
    'the one-row rule starts at 430px of footer width');
});

group('three groups, one row, when there is room', () => {
  const block = SRC.slice(SRC.indexOf('@container (min-width:430px)'));
  // FOUR tracks: the Export PDF control joined the row beside Confirm, so the
  // card is progress · bulk actions · Export · Confirm. These assertions still
  // named the three-track row from before that control existed, which is why
  // they read as failures over a layout that ships correctly.
  ok(/\.gp-em-foot \.gw-progress-card\{[^}]*grid-template-columns:minmax\(0,1fr\) auto auto minmax\(170px,auto\)/.test(block),
    'progress, the bulk actions, Export and Confirm are the grid four columns');
  ok(/\.gp-em-foot \.gw-confirm-btn\{width:(auto|fit-content);\}/.test(block),
    'Confirm keeps its content width instead of the phone rules full width');
  ok(/\.gp-em-foot \.gw-pp-actions,.gp-em-foot \.gp-em-dw-acts\{width:auto;\}/.test(block),
    'both action rows keep their content width');
});

group('the phone stack is still the answer when there is not', () => {
  ok(/@media \(max-width:600px\)\{[^\n]*\.gp-em-foot\{flex-direction:column/.test(SRC),
    'below the container floor the existing 600px stack still applies');
  ok(SRC.indexOf('@container (max-width') === -1,
    'no container rule re-stacks what the phone media queries already stack');
});

group('the review footer is three cells, so its CTAs sit at the right edge', () => {
  // The review card holds the progress column and the two CTAs and nothing
  // else. Under the shared four-track grid its empty fourth track kept its
  // 180-200px, so Export and Done stopped short of the edge and the progress
  // bar never grew into that room (user request 2026-11-23: "justify the ctas
  // to the right (let the progress bar grow the available width)").
  const reviewRules = SRC.match(/\.gp-em-foot \.gw-progress-card\.gp-em-foot--review\{[^}]*\}/g) || [];
  ok(reviewRules.length > 0,
    'the review card is TARGETED by its own class pair — a descendant selector never matched the card itself');
  ok(reviewRules.some((r) => /grid-template-columns:minmax\(0,1fr\) auto auto;/.test(r)),
    'and it lays out exactly three tracks: progress (grows), Export, Done');
  ok(!reviewRules.some((r) => /minmax\(\d+px,auto\);\}/.test(r)),
    'with no empty trailing track left reserving width for a fourth child');
  ok(/\.gp-em-foot \.gw-progress-card\.gp-em-foot--review \.gw-pp-col\{[^}]*width:100%/.test(SRC),
    'the progress column takes the width the CTAs leave');
  ok(/\.gp-em-foot \.gw-progress-card\.gp-em-foot--review \.gp-em-foot-export,\.gp-em-foot \.gw-progress-card\.gp-em-foot--review \.gw-confirm-wrap\{justify-self:end;\}/.test(SRC),
    'and both CTAs are flush with the right edge');
});

group('the wide layout keeps the shipped column floors', () => {
  ok(/@container \(min-width:620px\)\{[\s\S]*?minmax\(90px,1fr\) auto auto minmax\(200px,auto\)/.test(SRC),
    'past 620px the footer keeps its measured 90/200 column floors');
});

console.log('\n' + passed + ' passed');
if (process.exitCode) console.error('FAIL');
