/**
 * GearClosetPanel.refused-delete.tests.js — PR-SEP-5, audit D10 (high).
 *
 * "I deleted something, it disappeared, and then it was back" — or, worse, "I
 * deleted it and something came back that I thought was gone."
 *
 * The delete paths are optimistic: `runDelete` prunes the item locally, then
 * `finishDelete` sets `slotEl._gearFetched = true` and re-mounts. Because
 * `mount()` fetches only `if (!slotEl._gearFetched)`, that flag deliberately
 * SKIPS the re-read and paints the pruned cache.
 *
 * On success that is a harmless optimisation. On failure it is a lie that
 * persists: the catch enqueues for replay and then called `finishDelete()`
 * anyway, so the item was gone from the panel and — with no fetch behind it —
 * STAYED gone for the rest of the session.
 *
 * These assert the two properties that make a refusal visible: the item comes
 * back, and the fetch flag is CLEARED (not set) so the next mount re-reads the
 * server rather than re-painting a local guess.
 *
 * Block extraction is by BRACE BALANCE, not by matching a guessed indentation.
 * Three earlier revisions of sibling suites in this area failed for exactly
 * that reason — a matcher written against one layout silently stopped matching
 * the next, and in two cases a mutation survived because of it. Balance does
 * not care how the block is indented.
 */
'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..', '..');
const RAW = fs.readFileSync(
  path.join(ROOT, 'src', 'panels', 'GearClosetPanel.mjs'), 'utf8');

/** Source with comments blanked, so assertions see code, not prose about code. */
const SRC = (() => {
  let out = '';
  for (let i = 0; i < RAW.length; i += 1) {
    const two = RAW.slice(i, i + 2);
    if (two === '/*') { const e = RAW.indexOf('*/', i + 2); i = e < 0 ? RAW.length : e + 1; out += ' '; continue; }
    if (two === '//' && RAW[i - 1] !== ':' && RAW[i - 1] !== '"' && RAW[i - 1] !== "'") {
      const e = RAW.indexOf('\n', i); i = e < 0 ? RAW.length : e; out += ' '; continue;
    }
    out += RAW[i];
  }
  return out;
})();

/** The balanced `{...}` body beginning at the first `{` after `marker`. */
function bodyOf(marker, from = 0) {
  const at = SRC.indexOf(marker, from);
  assert.notEqual(at, -1, 'not found: ' + marker);
  const open = SRC.indexOf('{', at);
  let depth = 0;
  for (let i = open; i < SRC.length; i += 1) {
    if (SRC[i] === '{') depth += 1;
    else if (SRC[i] === '}') { depth -= 1; if (depth === 0) return SRC.slice(open + 1, i); }
  }
  throw new Error('unbalanced block for ' + marker);
}

const single = bodyOf('window.globalDeleteGearItemFromDetail = function (idx)');
const restore = bodyOf('function _restoreRefusedDelete');

/** Every `.catch(function (…) {…})` body inside `src`, by balance. */
function catchBodies(src) {
  const out = [];
  const re = /\.catch\(function \(/g;
  let m;
  while ((m = re.exec(src)) !== null) {
    const open = src.indexOf('{', m.index);
    let depth = 0;
    for (let i = open; i < src.length; i += 1) {
      if (src[i] === '{') depth += 1;
      else if (src[i] === '}') { depth -= 1; if (depth === 0) { out.push(src.slice(open + 1, i)); break; } }
    }
  }
  return out;
}

test('a refused delete does NOT call finishDelete', () => {
  // The whole defect in one line: finishDelete is the "render the pruned cache
  // with no re-read" call, and running it after a catch is what made the
  // refusal invisible for the rest of the session.
  const catches = catchBodies(single);
  assert.ok(catches.length >= 1, 'the delete catch is missing');
  for (const c of catches) {
    assert.doesNotMatch(c, /finishDelete\(\)/,
      'a failed delete must not run finishDelete — that is the lie that persisted');
    assert.match(c, /_restoreRefusedDelete\(/, 'a failed delete must put the item back');
  }
  // ...and the success path still finishes, or nothing would ever be removed.
  //
  // Asserted as INTENT, not as a literal: the success path used to be exactly
  // `.then(function () { finishDelete(); })`, and pinning that string meant any
  // guard added to the success path broke this test rather than informing it.
  // A `persisted: false` answer now routes to the same refusal machinery as a
  // rejection (audit: a delete that removed nothing is not a delete), so the
  // `.then` legitimately takes a parameter and branches — while the happy path
  // must still finish, which is what this asks.
  const thenBody = (() => {
    const at = single.indexOf('.then(function (');
    if (at === -1) return null;
    const open = single.indexOf('{', at);
    let depth = 0;
    for (let i = open; i < single.length; i += 1) {
      if (single[i] === '{') depth += 1;
      else if (single[i] === '}') { depth -= 1; if (depth === 0) return single.slice(open + 1, i); }
    }
    return null;
  })();
  assert.ok(thenBody !== null, 'the success path is missing its .then');
  assert.match(thenBody, /finishDelete\(\)/,
    'a successful delete must still finish — this test must not pass by neutering the happy path');
});

test('the enqueue is kept — the user’s intent must survive the refusal', () => {
  // Restoring the item is not a retraction: the request is still queued and will
  // replay. Silently dropping the enqueue would be a DIFFERENT data loss, and an
  // easier one to write.
  assert.ok(catchBodies(single).some((c) => /enqueue\('gear_item_delete'/.test(c)),
    'the offline enqueue must remain on the failure path');
});

test('the no-transport branch is treated as a refusal, not a success', () => {
  // No API at all is the same situation: the server still has the item.
  const at = SRC.indexOf('} else {', SRC.indexOf('globalDeleteGearItemFromDetail'));
  assert.notEqual(at, -1, 'the no-transport branch is missing');
  const branch = bodyOf('', at);
  assert.doesNotMatch(branch, /finishDelete\(\)/,
    'with no transport the delete did not happen — it must not be painted as one');
  assert.match(branch, /_restoreRefusedDelete\(/, 'the item must be restored');
});

test('the restore CLEARS the fetch flag so the next mount re-reads', () => {
  // Setting it true is the original mechanism of the lie. This is the single
  // most important assertion in the file.
  assert.match(restore, /_gearFetched = false/,
    'the fetch flag must be CLEARED — setting it re-creates D10 exactly');
  assert.doesNotMatch(restore, /_gearFetched = true/,
    'a refused delete must never mark the data as freshly fetched');
});

test('the restore re-inserts at the original position, by identity first', () => {
  assert.match(restore, /splice\(at, 0, item\)/, 'the item must go back where it was');
  // Adding a second copy of an item a refetch already restored would be a new bug.
  assert.match(restore, /already/, 'a duplicate restore must be prevented');
});

test('the user is told it is QUEUED, not deleted', () => {
  assert.match(restore, /globalShowToast/, 'the user must be told');
  // The GUARD, not just the call. A mutation that neutered the branch
  // (`if (false) { … globalShowToast(…) }`) passed a bare /globalShowToast/
  // assertion, because the call text survives inside an unreachable block —
  // so the test described the code rather than the behaviour. The `typeof … ===
  // 'function'` guard is the sanctioned availability check, and pinning it
  // catches a toast that can never be shown.
  assert.match(restore, /if \(typeof window\.globalShowToast === 'function'\)/,
    'the toast must be behind a real availability check, not a constant');
  assert.match(restore, /queued/i, 'the message must say the delete is queued, not done');
  assert.doesNotMatch(restore, /['"]Deleted/, 'must not claim the item was deleted');
});

test('a PARTIAL bulk failure is not painted as a finished delete', () => {
  assert.match(SRC, /var refusedNames = \[\];/, 'the bulk path must track refusals');
  const fin = bodyOf('Promise.all(promises).finally');
  assert.match(fin, /if \(refusedNames && refusedNames\.length\)/,
    'the finally must branch on a partial failure');
  assert.match(fin, /_gearFetched = false/, 'a partial failure must re-read the server');
  // The all-succeeded path keeps the optimisation — otherwise every bulk
  // delete would refetch, and this test would pass by making things worse.
  assert.match(fin, /_gearFetched = true;\s*mount\(slotEl\);/,
    'a fully successful bulk delete should still skip the re-read');
});

test('no console-only reporting remains on the delete paths', () => {
  for (const c of catchBodies(single)) {
    assert.doesNotMatch(c, /console\.warn/,
      'console-only is silence to the user — D10 is the defect, not the diagnosis');
  }
});
