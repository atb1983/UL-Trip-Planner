/**
 * GearClosetPanel.weight-type-persistence.tests.js — PR-SEP-4, audit D2.
 *
 * "I marked my puffy as worn and it went back to base weight when I reloaded
 * it." The Base/Worn/Consumable flip set the flag locally, wrote localStorage
 * and announced the change — and issued NO rpc at all, so it survived every
 * re-render and died on the next server fetch. Meanwhile worn weight was
 * excluded from base weight on every surface that reads it, so the weight budget
 * was quietly wrong the whole time.
 *
 * The seam already existed (setGearWeightTypeServer, allowlisted, fully
 * implemented, sheets-mirrored) with zero live callers, so this pins the CALL
 * and, more importantly, the ROUND TRIP: the value written must come back as a
 * NUMBER, because every reader in the app gates on
 * `typeof markedAsWeightType === 'number' && === 1`. A string "1" would persist
 * the flip and still never restore it — a fix that looks right and is not.
 */
'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..', '..');
const PANEL = fs.readFileSync(
  path.join(ROOT, 'src', 'panels', 'GearClosetPanel.mjs'), 'utf8');
const SERVER = fs.readFileSync(
  path.join(ROOT, 'server', 'rpc', 'gear-items-sheets.js'), 'utf8');
// The allowlist (GEAR_METHODS) stays in the RPC handler; only the sheet helpers moved.
const RPC = fs.readFileSync(
  path.join(ROOT, 'server', 'rpc', 'gear-items.js'), 'utf8');

// ── the reader every surface uses, lifted from the panel ──
const READER = /var isW = (?:it|item)\.isWorn === true \|\| \(typeof (?:it|item)\.markedAsWeightType === 'number' && (?:it|item)\.markedAsWeightType === 1\);/;
const isWorn = (it) => it.isWorn === true
  || (typeof it.markedAsWeightType === 'number' && it.markedAsWeightType === 1);
const isConsumable = (it) => it.isConsumable === true
  || (typeof it.markedAsWeightType === 'number' && it.markedAsWeightType === 2);

test('the reader really does require a NUMBER (the trap this fix could walk into)', () => {
  assert.match(PANEL, READER, 'the reader shape changed — re-check the round-trip below');
  // Proven, not assumed: a string "1" is NOT worn. This is why the server must
  // normalise, and why a naive "just save what we have" would not have worked.
  assert.equal(isWorn({ markedAsWeightType: 1 }), true);
  assert.equal(isWorn({ markedAsWeightType: '1' }), false, 'a STRING 1 must not read as worn');
  assert.equal(isConsumable({ markedAsWeightType: '2' }), false, 'a STRING 2 must not read as consumable');
});

test('the cycle-type handler now reaches the server', () => {
  const handler = /else if \(action === 'cycle-type'\) \{([\s\S]*?)\n {8}\}/.exec(PANEL);
  assert.ok(handler, 'the cycle-type handler is gone');
  assert.match(handler[1], /_persistWeightType\(itm, nextType\)/,
    'the flip must persist — this is the whole defect');
});

test('the persist seam calls the ALLOWLISTED method, with the model’s own value', () => {
  const seam = /function _persistWeightType\(itm, nextType\) \{([\s\S]*?)\n {2}\}/.exec(PANEL);
  assert.ok(seam, '_persistWeightType is missing');
  assert.match(seam[1], /api\.rpc\('setGearWeightTypeServer', name, nextType\)/,
    'must call the existing seam, not invent a second write path');
  assert.match(seam[1], /itm\.name \|\| itm\.item/, 'the name must come from the item');
  // Exactly ONE owner of the write — a second copy is how this drifts again.
  const calls = PANEL.match(/api\.rpc\('setGearWeightTypeServer'/g) || [];
  assert.equal(calls.length, 1, 'the write must have exactly one owner in the panel');
});

test('a failed save is REPORTED, never swallowed', () => {
  // D2's whole character is silence. A silent catch would recreate it on a
  // different day, so both the rejection path and the no-transport path must
  // tell the user their change is not saved.
  const seam = /function _persistWeightType\(itm, nextType\) \{([\s\S]*?)\n {2}\}/.exec(PANEL);
  assert.match(seam[1], /pending\.then\(null,/, 'a rejected save must be handled');
  assert.match(seam[1], /_reportWeightTypeFailure\(/, 'a failure must be reported');

  // The REJECTION path specifically. Asserting only "the seam mentions
  // _reportWeightTypeFailure" is not enough: the no-transport and catch branches
  // also call it, so replacing the rejection body with an empty function passed
  // the first version of this test. That mutation — the one that silently
  // re-creates D2 for the common case, a save that fails on the network — has
  // to fail here, so the handler passed to .then() is matched on its own.
  const rejection = /pending\.then\(null, function \(err\) \{([\s\S]*?)\n {8}\}\)/.exec(seam[1]);
  assert.ok(rejection, 'the rejection handler is gone — a failed save is now silent');
  assert.match(rejection[1], /_reportWeightTypeFailure\(/,
    'a REJECTED save must report; this is the network-failure case that made D2 invisible');
  assert.doesNotMatch(rejection[1], /console\.(log|warn|error)\(/,
    'console-only is still silence to the user');

  const report = /function _reportWeightTypeFailure\(name, reason\) \{([\s\S]*?)\n {2}\}/.exec(PANEL);
  assert.ok(report, 'the failure reporter is missing');
  assert.match(report[1], /globalShowToast/, 'the user must be told, not just the log');
});

test('ROUND TRIP: what the server stores comes back as the flag the user set', () => {
  // The server's own vocabulary, exercised through its real parser.
  const m = /function parseSheetWeightType\(value\) \{([\s\S]*?)\n\}/.exec(SERVER);
  assert.ok(m, 'parseSheetWeightType not found');
  const parse = new Function('return (function(value) {' + m[1] + '\n})')();

  // Cycle-type writes `String(nextType || 'g')`; the sheets column is written
  // as parseSheetWeightType(...) — a NUMBER, which is what the readers need.
  const serverStores = (n) => parse(String(n || 'g'));

  for (const [nextType, expectWorn, expectConsumable, label] of [
    [0, false, false, 'Base'],
    [1, true, false, 'Worn'],
    [2, false, true, 'Consumable'],
  ]) {
    const stored = serverStores(nextType);
    const rehydrated = { markedAsWeightType: stored };
    assert.equal(typeof stored, 'number', label + ': the stored value must be a NUMBER');
    assert.equal(isWorn(rehydrated), expectWorn, label + ': must rehydrate as worn=' + expectWorn);
    assert.equal(isConsumable(rehydrated), expectConsumable, label + ': must rehydrate as consumable=' + expectConsumable);
  }
});

test('the method the panel calls is the one the server allowlists', () => {
  const allow = /const GEAR_METHODS = new Set\(\[([\s\S]*?)\]\);/.exec(RPC);
  assert.ok(allow, 'GEAR_METHODS not found — it may have changed shape again');
  assert.match(allow[1], /'setGearWeightTypeServer'/,
    'the seam is no longer allowlisted — the call would be rejected at the transport');
});
