/**
 * sticky-next.tests.js — the deploy bar names what the pack will contain.
 * =======================================================================
 *
 * User request: when the trip is an overnight one, say so and say that
 * sleep/shelter gear will be shown; same for a pet companion and its extra
 * kit. Both notices are gated on the Gear Manager: with it off there is no
 * pack to promise.
 *
 * The sandbox returns arrays from another realm, so comparisons are made on
 * the joined keys — structure-equal arrays from two realms are not
 * reference-equal under deepStrictEqual.
 *
 * Run: node js/views/trip-designer/sticky-next.tests.js
 */

'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert');

function buildSandbox(storage) {
  const sb = {
    console, Date, Math, JSON, isFinite, isNaN, parseInt, parseFloat,
    String, Number, Object, Array, Boolean, RegExp, setTimeout, clearTimeout,
  };
  sb.window = sb;
  sb.globalThis = sb;
  sb.document = {
    getElementById() { return null; },
    querySelector() { return null; },
    createElement() {
      return { style: {}, classList: { add() {}, remove() {} }, setAttribute() {}, appendChild() {} };
    },
  };
  sb.localStorage = {
    getItem(k) { return Object.prototype.hasOwnProperty.call(storage, k) ? storage[k] : null; },
    setItem(k, v) { storage[k] = String(v); },
  };
  // tdReadCrewMembers lives in conditions.mjs, which this focused sandbox does
  // not load; the real seam reads these two stores, so the stub does the same.
  sb.tdReadCrewMembers = function () {
    var out = [];
    ['crew_explorers_list', 'crew_partners_list'].forEach(function (k) {
      try {
        var arr = JSON.parse(storage[k] || '[]');
        if (Array.isArray(arr)) out = out.concat(arr);
      } catch (_) { /* malformed store contributes nothing */ }
    });
    return out;
  };
  vm.createContext(sb);
  vm.runInContext(
    fs.readFileSync(path.join(__dirname, 'misc-utils.mjs'), 'utf8').replace(/^\s*import\s+[^;]+;\s*$/gm, ''),
    sb,
  );
  return sb;
}

function keys(notes) {
  return (notes || []).join(',');
}

let passed = 0;
let failed = 0;
function check(name, fn) {
  try { fn(); passed++; }
  catch (e) { failed++; console.log('  \u2717 ' + name + ' — ' + (e && e.message)); }
}

// The roster's own stores (conditions.mjs → tdReadCrewMembers): people live in
// `crew_explorers_list`, companions in `crew_partners_list`.
const PEOPLE = JSON.stringify([{ id: 'prt-1', name: 'Ana' }]);
const PETS = JSON.stringify([{ id: 'pet-1', name: 'Nala', type: 'pet', petSize: 'medium' }]);
const ROSTER = { crew_explorers_list: PEOPLE, crew_partners_list: PETS };

check('an overnight plan states the sleep/shelter promise', () => {
  const sb = buildSandbox({});
  assert.strictEqual(keys(sb.tdStickyNextNotices({ durationSource: 'overnight', durationDays: 0.48 }, { gearOn: true })), 'overnight');
});

check('a multi-day plan flagged through tripType is recognised too', () => {
  const sb = buildSandbox({});
  assert.strictEqual(keys(sb.tdStickyNextNotices({ tripType: 'overnight', durationDays: 2 }, { gearOn: true })), 'overnight');
});

check('a selected pet companion states its extra gear', () => {
  const sb = buildSandbox(Object.assign({}, ROSTER));
  assert.strictEqual(keys(sb.tdStickyNextNotices({ durationDays: 1, crew: '__self__,pet-1' }, { gearOn: true })), 'pet');
});

check('a pet merely on the roster but not on this trip is not announced', () => {
  const sb = buildSandbox(Object.assign({}, ROSTER));
  assert.strictEqual(keys(sb.tdStickyNextNotices({ durationDays: 1, crew: '__self__,prt-1' }, { gearOn: true })), '');
  assert.strictEqual(keys(sb.tdStickyNextNotices({ durationDays: 1, crew: 'solo' }, { gearOn: true })), '');
});

check('both facts are stated in display order', () => {
  const sb = buildSandbox(Object.assign({}, ROSTER));
  assert.strictEqual(
    keys(sb.tdStickyNextNotices({ durationSource: 'overnight', durationDays: 0.5, crew: 'pet-1' }, { gearOn: true })),
    'overnight,pet',
  );
});

check('no Gear Manager means no promise about a pack', () => {
  const sb = buildSandbox(Object.assign({}, ROSTER));
  assert.strictEqual(
    keys(sb.tdStickyNextNotices({ durationSource: 'overnight', durationDays: 0.5, crew: 'pet-1' }, { gearOn: false })),
    '',
  );
});

check('the plugin probe reads the shared enabled seam', () => {
  const sb = buildSandbox({});
  sb.tdIsPluginEnabled = function (id) { return id === 'gearManager'; };
  assert.strictEqual(keys(sb.tdStickyNextNotices({ durationSource: 'overnight' })), 'overnight');
  sb.tdIsPluginEnabled = function () { return false; };
  assert.strictEqual(keys(sb.tdStickyNextNotices({ durationSource: 'overnight' })), '');
});

check('a day trip with no pet states nothing', () => {
  const sb = buildSandbox({});
  assert.strictEqual(keys(sb.tdStickyNextNotices({ durationDays: 1, crew: 'solo' }, { gearOn: true })), '');
});

console.log('\n' + passed + ' passed, ' + failed + ' failed');
process.exit(failed === 0 ? 0 : 1);
