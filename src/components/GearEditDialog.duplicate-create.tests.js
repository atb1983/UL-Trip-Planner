/**
 * GearEditDialog.duplicate-create.tests.js — PR-SEP-3, the closet half of
 * audit D1 (blocker, data loss).
 *
 * PR-SEP-2 made the server refuse a create whose normalized name is already
 * owned, answering `{ duplicate: true, code: 'DUPLICATE_NAME' }`. This pins the
 * client half of that contract: a refusal must become a QUESTION, never a
 * success toast.
 *
 * The bug it guards is the worst in the ledger because it is silent in both
 * directions — the dialog toasted "added to gear closet" while the owned item's
 * brand, description, photo, URL and tags were blanked underneath it, and the
 * row count stayed flat. A test that only asserts "an RPC was called" would pass
 * on the broken version; these assert the REFUSAL changes the user's world.
 *
 * Source-pinned, like the other legacy-file pins in this repo: GearEditDialog is
 * a classic inlined block, so the assertions read the shipped source rather than
 * a re-implementation that could drift from it.
 */
'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..', '..');
const SRC = fs.readFileSync(
  path.join(ROOT, 'src', 'components', 'GearEditDialog.html'), 'utf8');

test('the create path routes a duplicate refusal to the prompt, not to success', () => {
  // The refusal is an ordinary resolved value from the server, NOT a rejection,
  // so it lands in .then(). If it went to handleSuccess the user gets a success
  // toast for an item that was not created.
  // The call now carries an optional third arg (PR-SEP-3b: the caller may have
  // already asked, so the opt-in rides the first attempt). Matched loosely
  // enough to survive that signature change — the CONTRACT asserted below is
  // unchanged, only the argument list moved.
  // Anchored on the OUTER structure (… handleSuccess(result); }) .catch(…)), not
  // on the first `.catch(handleFailure)` — the deliberate-duplicate re-issue
  // contains an inner one, and matching that truncated the block mid-way.
  const branch = /API\.rpc\('addGearItemServer', updatedItem[\s\S]{0,2000}?handleSuccess\(result\);\s*\}\)\s*\.catch\(handleFailure\)/.exec(SRC);
  assert.ok(branch, 'the create branch is gone — this test would pass on a build that dropped the guard entirely');

  // Asserted against the WHOLE anchored branch rather than a captured inner
  // block: the deliberate-duplicate re-issue ends in `{ allowDuplicate: true })`,
  // so a non-greedy `.*?\}\)` capture stopped inside that call and missed the
  // rest. Because the branch regex is anchored on the outer structure, asserting
  // on branch[0] is now both simpler and stricter.
  assert.match(branch[0], /result\s*&&\s*result\.duplicate/, 'the create branch must test the duplicate signal');
  assert.match(branch[0], /!window\._editingGearItemData\?\._allowDuplicate/,
    'the prompt must still stand for a caller that has NOT already asked');
  assert.match(branch[0], /askDuplicateCreate\(result,\s*updatedItem\)/, 'a duplicate must be routed to the prompt');
  assert.match(branch[0], /handleSuccess\(result\)/, 'every non-duplicate result must still take the original success path');
});

test('the prompt offers a choice, and only the user can write the duplicate', () => {
  const fn = /const askDuplicateCreate = \(result, item\) => \{([\s\S]*?)\n    \};\n/.exec(SRC);
  assert.ok(fn, 'askDuplicateCreate is missing');
  const body = fn[1];

  // A native confirm() is banned (AGENTS §5.3) — the shared dialog is the seam.
  assert.match(body, /globalShowConfirmDialogV2/, 'must use the shared confirmation dialog');
  assert.doesNotMatch(body, /window\.confirm\(/, 'no new native dialogs');

  // Both branches must exist, and the destructive one must be behind an explicit
  // opt-in. This is the line between "the user chose" and "the app overwrote".
  assert.match(body, /onConfirm/, 'there must be a way to proceed');
  assert.match(body, /onCancel/, 'there must be a way to stop');
  assert.match(body, /addGearItemServer', item, \{ allowDuplicate: true \}/,
    'proceeding must pass allowDuplicate — the server refuses by default (PR-SEP-2)');
});

test('with no confirm dialog available, the refusal is a REFUSAL, never a write', () => {
  // A pre-boot host without the shared dialog must not fall through to a write.
  // The old code's default was "proceed"; here the default has to be "stop",
  // because the whole branch exists to prevent an unrecoverable overwrite.
  const fn = /const askDuplicateCreate = \(result, item\) => \{([\s\S]*?)\n    \};\n/.exec(SRC);
  const body = fn[1];
  const guard = /if \(typeof window\.globalShowConfirmDialogV2 !== 'function'\) \{([\s\S]*?)\n\s*\}/.exec(body);
  assert.ok(guard, 'the no-dialog fallback is missing');
  assert.match(guard[1], /handleFailure\(/, 'without the dialog the create must fail closed');
  assert.doesNotMatch(guard[1], /allowDuplicate/, 'the fallback must never opt in to a duplicate');
  // ...and it must not be a silent success either.
  assert.doesNotMatch(guard[1], /handleSuccess\(/, 'the fallback must not report success');
});

test('cancelling writes NOTHING (the dialog stays open to rename)', () => {
  const fn = /const askDuplicateCreate = \(result, item\) => \{([\s\S]*?)\n    \};\n/.exec(SRC);
  const body = fn[1];
  const cancel = /onCancel: function \(\) \{([\s\S]*?)\n\s{8}\}/.exec(body);
  assert.ok(cancel, 'the cancel branch is missing');
  assert.doesNotMatch(cancel[1], /API\.rpc/, 'cancel must not call the API');
  assert.doesNotMatch(cancel[1], /allowDuplicate/, 'cancel must never opt in to a duplicate');
});

test('a successful save also refreshes the closet cache the pack reads', () => {
  // User report: "I added the element but this list is not updated after I
  // added it, nor the gear checklist as the element says 'not in closet'." The
  // dialog wrote the server and the AllGearManager modal only; every local
  // reader (Gear Pack, Gear Weight, Pitch, the optimizer) resolves through
  // `gearClosetStore` → `td_gear_closet`, so the new item was invisible there
  // and the pack kept its ghost row. `refresh()` is the store's one path that
  // rewrites both keys and announces the change; the tombstone is cleared
  // first, or a name the user had deleted would be filtered straight back out.
  const success = /const handleSuccess = \(result\) => \{([\s\S]*?)\n    \};\n/.exec(SRC);
  assert.ok(success, 'handleSuccess is missing — this test would pass on a build with no success path');
  const body = success[1];
  assert.match(body, /gearClosetStore\?\.refresh\?\.\(\)/,
    'a saved item must reach the cache the pack reads, not just the server');
  assert.match(body, /clearTombstones\?\.\(\[itemLabel\]\)/,
    'and a re-added name must stop being filtered by an owed delete');
  assert.match(body, /_onEditGearSaveCallback\(updatedItem\)/,
    'the caller\u2019s own refresh must still run (the hosting panel repaints)');
  assert.ok(body.indexOf('gearClosetStore?.refresh') < body.indexOf('_onEditGearSaveCallback(updatedItem)'),
    'the cache is asked for before the callback remounts the surface');
});

test('the edit path is untouched — only creates are guarded', () => {
  // A rename legitimately reaches the server, and editGearItemServer has its own
  // semantics. Guarding it here would break every save of an existing item.
  const edit = /API\.rpc\('editGearItemServer', originalName, updatedItem\)[\s\S]{0,200}?\.catch\(handleFailure\)/.exec(SRC);
  assert.ok(edit, 'the edit path is missing');
  assert.doesNotMatch(edit[0], /askDuplicateCreate/, 'the edit path must not be routed to the create prompt');
  assert.match(edit[0], /\.then\(handleSuccess\)/, 'the edit path keeps its original handling');
});
