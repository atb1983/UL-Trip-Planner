/**
 * GearPackWidget.duplicate-promise.tests.js — PR-SEP-3b, audit D4 (part one).
 *
 * The pack's duplicate prompt (shipped in PR-GP-7) says: *"Creating a second row
 * with the same name makes the pack read the item oddly — packed and unpacked at
 * once. Pack the one you own, or create a separate item."*
 *
 * Its "create a separate item" branch re-entered the launch with the SAME name
 * and no opt-in. Given D1, that destroyed the first row instead of adding a
 * second — so the copy promised a parallel item and delivered the opposite, in
 * the one case where a user is explicitly choosing to have two.
 *
 * PR-SEP-2 gave the server a real `allowDuplicate` opt-in. This pins that the
 * pack's promise is actually threaded to it, so the user is asked ONCE rather
 * than answering the same question twice.
 */
'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..', '..', '..');
const WIDGET = fs.readFileSync(
  path.join(ROOT, 'src', 'views', 'widgets', 'GearPackWidget.mjs'), 'utf8');
const DIALOG = fs.readFileSync(
  path.join(ROOT, 'src', 'components', 'GearEditDialog.html'), 'utf8');

test('the prompt’s "create a separate item" branch actually opts in', () => {
  const ask = /function _gpAskDuplicateCreate\([^)]*\) \{([\s\S]*?)\n {4}\}/.exec(WIDGET);
  assert.ok(ask, '_gpAskDuplicateCreate is missing');
  // Trailing `fromGhostOv` is the ghost-modal confirmation seam — it must
  // ride along, never replace the deliberate-duplicate flag.
  assert.match(ask[1], /_gpLaunchClosetCreate\(slotEl, props, name, cat, wt, true(?:, fromGhostOv)?\)/,
    'the proceed branch must pass the deliberate-duplicate flag — this is the promise the copy makes');
});

test('the flag rides the prefill to the dialog', () => {
  const launch = /function _gpLaunchClosetCreate\([^)]*allowDuplicate[^)]*\) \{([\s\S]*?)\n {4}\}/.exec(WIDGET);
  assert.ok(launch, 'the launch no longer takes allowDuplicate');
  assert.match(launch[1], /if \(allowDuplicate\) prefill\._allowDuplicate = true;/,
    'the flag must reach the prefill');
  // `_forceCreate` sets the precedent: the dialog keeps the prefill WHOLE as
  // `_editingGearItemData`, while `updatedItem` is rebuilt from DOM fields and
  // would silently drop the flag.
  assert.match(launch[1], /globalShowAddGearModalWithPrefilledItem\(prefill,/,
    'the prefill object is what crosses into the dialog');
});

test('the FIRST attempt already carries the opt-in (no second prompt)', () => {
  assert.match(DIALOG,
    /window\.API\.rpc\('addGearItemServer', updatedItem,\s*\n\s*window\._editingGearItemData\?\._allowDuplicate \? \{ allowDuplicate: true \} : undefined\)/,
    'the create must send the opt-in up front when the caller asked for it');
});

test('without the flag, the duplicate prompt still stands', () => {
  // The opt-in is a deliberate caller signal, not a way to disable the guard.
  // If this ever inverts, every create in the app would silently overwrite.
  assert.match(DIALOG, /if \(result && result\.duplicate && !window\._editingGearItemData\?\._allowDuplicate\) \{/,
    'the refusal must still prompt when nobody asked for a duplicate');
  const first = /API\.rpc\('addGearItemServer', updatedItem,\s*\n\s*window\._editingGearItemData\?\._allowDuplicate \? \{ allowDuplicate: true \} : undefined\)/.exec(DIALOG);
  assert.ok(first, 'the create call must still be conditional — an unconditional opt-in would defeat PR-SEP-2');
});

test('the pack’s copy is no longer a promise the code cannot keep', () => {
  // The body text itself is unchanged from GP-7 — it became TRUE because the
  // behaviour changed, not because the words were rewritten. That is the
  // stronger fix: a prompt that describes what actually happens.
  const ask = /function _gpAskDuplicateCreate\([^)]*\) \{([\s\S]*?)\n {4}\}/.exec(WIDGET)[1];
  assert.match(ask, /create a separate item/, 'the copy is the contract — if it is removed, this test should fail loudly');
});

test('the server opt-in is still default-refuse (PR-SEP-2 must not regress)', () => {
  const SERVER = fs.readFileSync(path.join(ROOT, 'server', 'rpc', 'gear-items.js'), 'utf8');
  const add = /if \(method === 'addGearItemServer'\) \{([\s\S]*?)\n {8}await ensureGearIndex/.exec(SERVER);
  assert.ok(add, 'the create guard is gone');
  assert.match(add[1], /const allowDuplicate = !!/, 'the guard must still default to refusing');
  assert.match(add[1], /code: 'DUPLICATE_NAME'/, 'the typed refusal must still exist');
});
