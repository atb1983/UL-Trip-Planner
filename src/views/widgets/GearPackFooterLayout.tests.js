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
  ok(/\.gp-em-foot \.gw-progress-card\{[^}]*grid-template-columns:minmax\(0,1fr\) auto minmax\(150px,min-content\)/.test(block),
    'progress, the actions and Confirm are the grid three columns');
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

group('the wide layout keeps the shipped column floors', () => {
  ok(/@container \(min-width:620px\)\{[\s\S]*?minmax\(140px,1fr\) auto minmax\(190px,240px\)/.test(SRC),
    'past 620px the footer keeps its measured 140/190-240 column floors');
});

console.log('\n' + passed + ' passed');
if (process.exitCode) console.error('FAIL');
