/**
 * gear-rename-collision.tests.js — PR-SEP-4b, audit D3.
 *
 * "I renamed one thing and later deleted it and an unrelated item vanished too."
 * Severity HIGH, and the worst shape in the ledger: a rename that appears to
 * succeed, then a DELETE months later silently removes an item the user never
 * touched. The failure is attributed to the wrong action, so the user has no way
 * to connect the two events.
 *
 * The mechanism was the two stores disagreeing about a collision. `gear_items`
 * has a unique index, so a rename onto an owned name merges to ONE document. The
 * sheets mirror — the store the closet actually reads — was called with the
 * ORIGINAL name and renamed that row, leaving TWO rows sharing a name. Then
 * `removeRowsFromMasterGearSheet` filters on the name and drops every match.
 *
 * Two halves are pinned: the server must refuse BEFORE either store is touched
 * (once the sheets row is renamed there is nothing to un-rename), and the inline
 * client path — which mutates the local cache BEFORE it asks the server — must
 * roll the edit back rather than warn into the void.
 */
'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..', '..');
const SERVER = fs.readFileSync(path.join(ROOT, 'server', 'rpc', 'gear-items.js'), 'utf8');
const PANEL = fs.readFileSync(path.join(ROOT, 'src', 'panels', 'GearClosetPanel.mjs'), 'utf8');

// The server's own key, so "owned" is judged the same way here as in the guard.
const km = /function normGearKeyForMatch\(n\) \{([\s\S]*?)\n {6}\}/.exec(SERVER);
assert.ok(km, 'normGearKeyForMatch not found');
// eslint-disable-next-line no-new-func
const key = new Function('return (function(n) {' + km[1] + '\n})')();

test('the rename guard refuses BEFORE the sheets mirror is called', () => {
  const block = /if \(method === 'editGearItemServer'\) \{([\s\S]*?)\n {8}await ensureGearIndex\(collection\);/.exec(SERVER);
  assert.ok(block, 'the guard is missing or sits after ensureGearIndex');
  const guard = block[1];
  assert.match(guard, /allowDuplicate/, 'the opt-in must exist, as on the create path');
  assert.match(guard, /code: 'DUPLICATE_NAME'/, 'the refusal must use the create path’s code');
  // The ordering IS the fix: after upsertRowToMasterGearSheet renames the row
  // there is no way back, so the check has to be first.
  const mirrorAt = SERVER.indexOf('upsertRowToMasterGearSheet', SERVER.indexOf("if (method === 'editGearItemServer')"));
  const guardAt = SERVER.indexOf("code: 'DUPLICATE_NAME'", SERVER.indexOf("if (method === 'editGearItemServer')"));
  assert.ok(guardAt < mirrorAt, 'the refusal must come BEFORE the sheets mirror, or the stores have already diverged');
});

test('a rename is not a collision with ITSELF', () => {
  // Case-only and punctuation-only edits must not be refused, or users cannot
  // fix the capitalisation of an item at all.
  assert.equal(key('Puffy Jacket'), key('puffy jacket'));
  assert.equal(key('Sea to Summit'), key('sea-to-summit'));
  assert.notEqual(key('Puffy Jacket'), key('Rain Shell'));
});

test('the guard excludes the item being renamed, and only that item', () => {
  const guard = /if \(method === 'editGearItemServer'\) \{([\s\S]*?)\n {8}await ensureGearIndex\(collection\);/.exec(SERVER)[1];
  assert.match(guard, /if \(rowName === origName\) return false;/,
    'the item being renamed must not collide with itself');
  assert.match(guard, /wantedKey !== normGearKeyForMatch\(origName\)/,
    'a no-op rename must short-circuit before the scan');
});

test('the inline path ROLLS BACK a refused rename instead of warning', () => {
  // The local cache is mutated before the RPC, so a refusal with no rollback
  // leaves the closet showing a name the server never accepted.
  assert.match(PANEL, /var originalItem = it;/, 'the pre-edit item must be captured for the rollback');
  assert.match(PANEL, /_rollbackInlineRename\(slotEl, idx, originalItem, res\.existingName \|\| res\.name\)/,
    'a duplicate result must trigger the rollback');
});

test('the rollback actually restores the item and tells the user', () => {
  const fn = /function _rollbackInlineRename\(slotEl, idx, originalItem, takenName\) \{([\s\S]*?)\n {2}\}/.exec(PANEL);
  assert.ok(fn, 'the rollback seam is missing');
  const body = fn[1];
  assert.match(body, /now\[idx\] = originalItem/, 'the original item must be put back');
  // This used to assert `localStorage.setItem('td_gear_closet'` — the hand-written
  // key pair. That assertion was CONTRADICTED by the one-writer migration
  // (delete-durability, 28124fee), which replaced the pair with `_persistCloset`
  // precisely so the two keys cannot be written apart, and
  // GearClosetPanel.storage-writes.tests.js now asserts the OPPOSITE for this
  // same function. This file was missed by that change, so it had been failing
  // ever since. The contract that matters is the seam, not the key spelling:
  // both keys are rewritten because ONE writer rewrites both.
  assert.match(body, /_persistCloset\(now\)/,
    'the restore must go through the one writer, so BOTH storage keys are rewritten');
  assert.doesNotMatch(body, /setItem\('td_gear_closet'/,
    '…and must not hand-write half the pair again');
  assert.match(body, /globalShowToast/, 'the user must be told the rename was cancelled');
  assert.match(body, /mount\(slotEl\)/, 'the panel must repaint the restored name');
});

test('the create path’s guard is untouched (D1 must not regress)', () => {
  const add = /if \(method === 'addGearItemServer'\) \{([\s\S]*?)\n {8}await ensureGearIndex/.exec(SERVER);
  assert.ok(add, 'the create guard is gone');
  assert.match(add[1], /code: 'DUPLICATE_NAME'/, 'D1’s refusal must still be in place');
});
