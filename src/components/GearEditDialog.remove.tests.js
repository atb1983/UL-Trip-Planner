/**
 * GearEditDialog.remove.tests.js — the Remove button and the caller's repaint.
 *
 * User report (2026-12-13): an item removed with the edit dialog's own
 * "Remove item" button stayed in its Gear Optimizer cell — the modal closed,
 * the server row was gone, and the matrix still drew the chip. The dialog
 * already runs the caller's refresh callback on SAVE (`handleSuccess`), so a
 * delete left every hosting panel (optimizer, closet, pack) showing an item
 * that no longer exists.
 *
 * Source-pinned, like the other legacy-file pins in this repo: GearEditDialog
 * is a classic inlined block, so the assertions read the shipped source rather
 * than a re-implementation that could drift from it.
 */
'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..', '..');
const SRC = fs.readFileSync(path.join(ROOT, 'src', 'components', 'GearEditDialog.html'), 'utf8');

/** The delete handler's success branch (everything after the RPC resolves). */
function deleteSuccess() {
  const start = SRC.indexOf("deleteBtnEl.addEventListener('click'");
  assert.ok(start !== -1, 'the Remove button handler is gone');
  const rpc = SRC.indexOf("API.rpc('deleteGearItemServer'", start);
  assert.ok(rpc !== -1, 'the handler no longer deletes through deleteGearItemServer');
  const end = SRC.indexOf('.catch(function (err) {', rpc);
  assert.ok(end !== -1, 'the delete RPC has no catch branch — this anchor is stale');
  return SRC.slice(rpc, end);
}

test('the delete path runs the caller’s refresh callback, like a save does', () => {
  const body = deleteSuccess();
  assert.match(body, /_onEditGearSaveCallback/,
    'a delete must run the caller’s refresh callback — without it the hosting panel keeps a row that no longer exists');
  assert.match(body, /_onEditGearSaveCallback\(\{ removed: true, name: originalName \}\)/,
    'the callback is told what happened (the item it removes), not called blind');
  // The store re-read comes first, so a callback that renders from the store
  // sees the new list rather than the one it was opened on.
  const storeAt = body.indexOf('gearClosetStore');
  const cbAt = body.indexOf('_onEditGearSaveCallback({');
  assert.ok(storeAt !== -1 && storeAt < cbAt,
    'the closet store is re-read BEFORE the callback renders from it');
});

test('the delete path still clears its own caches and the pack bridge', () => {
  const body = deleteSuccess();
  // Preconditions the fix must not have replaced: the local cache is filtered,
  // the library cache is cleared, and the pack drops the row by name.
  assert.match(body, /cachedGearItems = window\.cachedGearItems\.filter/,
    'the local closet cache still drops the deleted item');
  assert.match(body, /_gpClearGearLibraryCache/, 'the gear library cache is still cleared');
  assert.match(body, /closetItemRemoved\(originalName\)/,
    'the pack is still told the row left the closet');
});
