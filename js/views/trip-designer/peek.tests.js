/**
 * peek.tests.js — the collapsed Where header states the STOPS it has.
 * ==================================================================
 *
 * The peek printed only start ➔ end, so a trip with an intermediate stop
 * peeked as a two-point route the Where pills and the Conditions card both
 * contradicted (user report 2026-11: the trip is ciudad real → pozuelo de
 * calatrava → madrid and the header said "ciudad real, es ➔ madrid").
 *
 * The stops now ride between the two ends in travel order — the same order the
 * pills chain uses — and a long chain is the stylesheet's ellipsis problem, not
 * the copy's (`.td-sec-peek` is capped at 260px).
 *
 * Run: node js/views/trip-designer/peek.tests.js
 */

'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert');

function buildSandbox() {
  const sb = {
    console, Date, Math, JSON, isFinite, isNaN, parseInt, parseFloat,
    String, Number, Object, Array, Boolean, RegExp, setTimeout, clearTimeout,
  };
  sb.window = sb;
  sb.globalThis = sb;
  sb.document = {
    getElementById() { return null; },
    querySelector() { return null; },
    addEventListener() {},
    createElement() {
      return { style: {}, classList: { add() {}, remove() {} }, setAttribute() {}, appendChild() {} };
    },
  };
  sb.localStorage = { getItem() { return null; }, setItem() {}, removeItem() {} };
  vm.createContext(sb);
  vm.runInContext(
    fs.readFileSync(path.join(__dirname, 'flash.mjs'), 'utf8')
      .replace(/^\s*import\s+[^;]+;\s*$/gm, ''),
    sb
  );
  // The seams the peek delegates to. Only the Where branch runs for these
  // states, but every branch's setText is reached, so the readers are stubbed.
  sb.tdResolveBadgeText = function (key, fallback) { return fallback || key; };
  sb.tdIsPluginEnabled = function () { return true; };
  sb.tdFormatLocation = function (s) { return String(s == null ? '' : s); };
  sb.tdCrewPeekLabel = function () { return ''; };
  return sb;
}

function peekFor(state) {
  const sb = buildSandbox();
  const el = { textContent: '' };
  const canvas = {
    querySelector(sel) { return sel === '[data-peek="where"]' ? el : null; },
  };
  sb.tdRefreshSectionPeeks(canvas, state);
  return el.textContent;
}

let passed = 0;
let failed = 0;
function check(name, fn) {
  try { fn(); passed++; }
  catch (e) { failed++; console.log('  \u2717 ' + name + ' — ' + (e && e.message)); }
}

check('a trip with one stop states it between the ends', () => {
  assert.strictEqual(
    peekFor({ origin: 'ciudad real, es', destinations: ['pozuelo de calatrava, es'], destination: 'madrid' }),
    'ciudad real, es ➔ pozuelo de calatrava, es ➔ madrid');
});

check('two stops keep travel order', () => {
  assert.strictEqual(
    peekFor({ origin: 'A', destinations: ['B', 'C'], destination: 'D' }),
    'A ➔ B ➔ C ➔ D');
});

check('no stops keeps the plain start ➔ end peek', () => {
  assert.strictEqual(peekFor({ origin: 'A', destinations: [], destination: 'D' }), 'A ➔ D');
});

check('round trip still ends with its marker', () => {
  assert.strictEqual(
    peekFor({ origin: 'A', destinations: ['B'], destination: 'D', roundTrip: true }),
    'A ➔ B ➔ D ↺');
});

check('an empty stop entry never prints a bare arrow', () => {
  assert.strictEqual(
    peekFor({ origin: 'A', destinations: ['', null], destination: 'D' }), 'A ➔ D');
});

check('a start-only trip still peeks the start alone', () => {
  assert.strictEqual(peekFor({ origin: 'A', destinations: [] }), 'A');
});

console.log('\n' + passed + ' passed, ' + failed + ' failed');
if (failed) process.exit(1);
