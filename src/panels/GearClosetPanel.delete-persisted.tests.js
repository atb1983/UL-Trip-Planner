/**
 * GearClosetPanel.delete-persisted.tests.js — a delete that removed nothing.
 *
 * The sibling suite above (`refused-delete`, PR-SEP-5 / D10) covers the
 * failure where the RPC REJECTS. This one covers the failure the sibling could
 * never reach, and it is the one users actually hit:
 *
 *   "I deleted the gear closet items, I tried to delete all, but when I refresh
 *    I still see 35 of them."
 *
 * No error toast, no console output, and the items came back.
 *
 * WHY D10's RECOVERY PATH COULD NOT CATCH IT. `deleteGearItemServer` returned
 * `{ success: true, persisted: true, … }` with both flags HARDCODED, and
 * `deletedCount` / `sheetRemoved` were returned but never read by any client.
 * So when the name matched no row in either store — no `gear_items` row and no
 * `sheets` Master Gear row — the promise RESOLVED and looked exactly like a
 * successful delete. The panel pruned its local copy, set `_gearFetched = true`
 * so the re-mount would not re-read, and reported success. Nothing was ever
 * deleted server-side, so the next real fetch restored every item.
 *
 * That is silent data loss wearing the costume of a successful write, and the
 * reason it survived every gate: the client's refusal logic is written against
 * a rejection, and no test asserted the response was CONSISTENT with what it
 * deleted.
 *
 * The fix has two halves and both are load-bearing:
 *   - the server COMPUTES `persisted` from `deletedCount` instead of asserting
 *     it, and warns when it matches nothing;
 *   - the client checks `persisted` on both the single and the bulk path, and
 *     routes a `false` into the SAME restore + toast + queue machinery D10
 *     built. It stays a resolved call on purpose — throwing would make the
 *     offline queue's replay of an already-deleted item reject forever, and
 *     would change the cross-user isolation contract, where a delete matching
 *     no row of another user's is a legitimate `deletedCount: 0`.
 */
'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..', '..');
const PANEL = path.join(ROOT, 'src', 'panels', 'GearClosetPanel.mjs');
const RPC = path.join(ROOT, 'server', 'rpc', 'gear-items.js');
const PANEL_SRC = fs.readFileSync(PANEL, 'utf8');
const RPC_SRC = fs.readFileSync(RPC, 'utf8');

/** Source with comments blanked, so assertions see code, not prose about code. */
function code(src) {
  let out = '';
  for (let i = 0; i < src.length; i += 1) {
    const two = src.slice(i, i + 2);
    if (two === '/*') { const e = src.indexOf('*/', i + 2); i = e < 0 ? src.length : e + 1; out += ' '; continue; }
    if (two === '//' && src[i - 1] !== ':' && src[i - 1] !== '"' && src[i - 1] !== "'") {
      const e = src.indexOf('\n', i); i = e < 0 ? src.length : e; out += ' '; continue;
    }
    out += src[i];
  }
  return out;
}
const PANEL_CODE = code(PANEL_SRC);
const RPC_CODE = code(RPC_SRC);

/** The `deleteGearItemServer` branch, by brace balance. */
function deleteBranch(src) {
  const at = src.indexOf("method === 'deleteGearItemServer'");
  assert.notEqual(at, -1, 'deleteGearItemServer branch not found');
  const open = src.indexOf('{', at);
  let depth = 0;
  for (let i = open; i < src.length; i += 1) {
    if (src[i] === '{') depth += 1;
    else if (src[i] === '}') { depth -= 1; if (depth === 0) return src.slice(open, i + 1); }
  }
  throw new Error('unbalanced deleteGearItemServer branch');
}

test('the server does not hardcode `persisted: true`', () => {
  const branch = deleteBranch(RPC_CODE);
  // The exact old shape, which is the whole defect.
  assert.doesNotMatch(branch, /persisted:\s*true\s*,\s*name\s*,/,
    'the server still asserts `persisted: true` unconditionally — a delete that removed '
    + 'nothing will be reported as persisted and the item will come back on the next fetch');
  assert.match(branch, /persisted:\s*deletedCount\s*>\s*0/,
    '`persisted` must be COMPUTED from what was actually deleted');
});

test('a delete that matched nothing is recorded, not swallowed', () => {
  const branch = deleteBranch(RPC_CODE);
  assert.match(branch, /logger\.warn/,
    'a no-match delete must leave a server-side trace — the user reported "no console log", '
    + 'and the only place that could have said anything is here');
  // And the response must still be a resolved call, deliberately: throwing
  // would make the offline queue replay an already-deleted item forever.
  assert.match(branch, /return\s*\{\s*success:\s*true/,
    'the call must still resolve (offline replay + cross-user isolation depend on it)');
});

test('BOTH client delete paths verify `persisted` before believing the delete', () => {
  // The two PER-ITEM call sites (single-selection and the offline replay
  // handler) are separate code; the sibling suite proved they can drift, and
  // this bug is exactly what one of them missing costs. Count the call sites,
  // then require the check at each.
  //
  // A multi-item selection no longer reaches this RPC at all — it goes through
  // ONE `bulkModifyGearLibraryCsvServer(names, 'delete')` call, whose per-name
  // answer is `missing`. That contract is pinned by
  // GearClosetPanel.bulk-delete-batch.tests.js and end-to-end by
  // e2e/gear-delete-all.spec.mjs.
  const sites = [...PANEL_CODE.matchAll(/api\.rpc\('deleteGearItemServer'/g)];
  assert.equal(sites.length, 3,
    'expected 3 per-item delete call sites (the detail-view delete + the single-selection branch '
    + '+ the offline replay handler); found ' + sites.length + ' — a new UI path needs the same '
    + 'check, or this assertion measures nothing');
  // The REPLAY handler is excluded by name, the same exclusions the sibling
  // test below states: on replay a `persisted: false` is SUCCESS (the item is
  // already gone, which is what the queued delete wanted), so demanding a
  // refusal branch there would demand a bug. It now has a `.then` of its own —
  // to release the closet's delete tombstone — and that `.then` deliberately
  // does not branch on `persisted` for exactly this reason.
  const replayAt = PANEL_CODE.indexOf("registerHandler('gear_item_delete'");
  assert.ok(replayAt > -1, 'the gear_item_delete replay handler is gone');

  for (const [i, m] of sites.entries()) {
    if (m.index > replayAt) continue;
    const window = PANEL_CODE.slice(m.index, m.index + 1400);
    const thenAt = window.indexOf('.then(');
    if (thenAt === -1) continue;
    const thenBlock = window.slice(thenAt, thenAt + 900);
    assert.match(thenBlock, /res\.persisted\s*===\s*false/,
      'delete call site #' + i + ' does not check `persisted` — a resolved promise is not a '
      + 'deleted item, and this is the check that makes the difference');
  }
});

test('the offline replay handler deliberately does NOT treat `persisted:false` as a failure', () => {
  // The asymmetry is the point, so it is pinned rather than left to the next
  // reader to "fix" symmetrically.
  //
  // On the two UI paths `persisted: false` means "the server never had it, put
  // it back and tell the user". On REPLAY it means the opposite: the item is
  // already gone, which is exactly what the queued delete wanted. Treating it
  // as a failure there would retry a delete that can never succeed, forever.
  const at = PANEL_CODE.indexOf("registerHandler('gear_item_delete'");
  assert.ok(at > -1, 'the gear_item_delete replay handler is gone');
  const handler = PANEL_CODE.slice(at, at + 600);
  assert.match(handler, /return api\.rpc\('deleteGearItemServer'/,
    'the replay handler must still forward the queued delete');
  assert.doesNotMatch(handler, /persisted/,
    'the replay handler now inspects `persisted` — if that is deliberate, the offline queue has '
    + 'to agree on what a no-match means, or it will retry an already-satisfied delete forever');
});

test('a `persisted: false` delete is routed into the D10 recovery machinery', () => {
  // Checking is not enough: the refusal has to reach the same restore + toast
  // + queue path a rejection reaches, or the item still vanishes silently.
  //
  // Anchored on the delete CALL SITES rather than on a count of the string
  // `persisted === false`. The write-ahead path mentions the field a second
  // time per call site (the guard that clears the queued intent only on a real
  // delete), so counting occurrences reported four for two paths and would have
  // failed on correct code — the same brittleness that made
  // `refused-delete` pin a literal `.then(function () {…})` shape.
  const sites = [...PANEL_CODE.matchAll(/api\.rpc\('deleteGearItemServer'/g)];
  assert.equal(sites.length, 3,
    'expected 3 per-item delete call sites (the detail-view delete + the single-selection branch '
    + '+ the replay handler); found ' + sites.length);
  // Same exclusion as above, same reason: the replay's own `.then` releases the
  // tombstone and must not gain a refusal branch.
  const replayAt = PANEL_CODE.indexOf("registerHandler('gear_item_delete'");
  assert.ok(replayAt > -1, 'the gear_item_delete replay handler is gone');
  for (const [i, m] of sites.entries()) {
    if (m.index > replayAt) continue;
    const window = PANEL_CODE.slice(m.index, m.index + 1400);
    const thenAt = window.indexOf('.then(');
    if (thenAt === -1) continue;
    // Wide enough to clear the write-ahead comment block that now precedes the
    // success branch — a window sized to the old shape would report correct
    // code as missing its recovery, which is worse than no assertion.
    const thenBlock = window.slice(thenAt, thenAt + 2200);
    assert.match(thenBlock, /res\.persisted\s*===\s*false/,
      'delete call site #' + i + ' does not branch on `persisted`');
    assert.match(thenBlock, /enqueue\('gear_item_delete'/,
      'delete call site #' + i + ' must keep the intent queued when the server matched nothing');
    assert.match(thenBlock, /_restoreRefusedDelete|notFound|refused/,
      'delete call site #' + i + ' must restore the item / mark it refused, not let it vanish');
  }
});

test('a delete records its intent BEFORE sending, and clears it only on a real delete', () => {
  // The durability half. Reported as: "the closet shows 0 after restarting,
  // then a fetch brings the previously deleted items back" — the delete was
  // never lost, it was never FINISHED. The local prune is immediate and
  // persisted; the server delete was fire-and-forget and the queue was reached
  // only from the FAILURE path, so closing the app mid-request aborted it,
  // nothing rejected, and the intent evaporated with the tab.
  //
  // So the intent is written ahead of the request and cleared only once the
  // server confirms — and `persisted: false` (matched no row) must NOT clear
  // it, because the delete is still owed.
  // The REPLAY handler is the queue's own consumer: it is where a queued
  // intent is honoured, so requiring it to record an intent first would be
  // asking it to queue itself. It is excluded by name, and the exclusion is
  // asserted rather than assumed.
  const replayAt = PANEL_CODE.indexOf("registerHandler('gear_item_delete'");
  assert.ok(replayAt > -1, 'the gear_item_delete replay handler is gone');
  const sites = [...PANEL_CODE.matchAll(/api\.rpc\('deleteGearItemServer'/g)];
  for (const [i, m] of sites.entries()) {
    if (m.index > replayAt) continue; // the replay handler
    const before = PANEL_CODE.slice(Math.max(0, m.index - 1400), m.index);
    const after = PANEL_CODE.slice(m.index, m.index + 2400);
    assert.match(before, /enqueue\('gear_item_delete'/,
      'delete call site #' + i + ' sends the request with no intent recorded first — an app closed '
      + 'mid-flight loses the delete entirely');
    const thenAt = after.indexOf('.then(');
    assert.ok(thenAt > -1, 'delete call site #' + i + ' has no .then');
    const thenBlock = after.slice(thenAt, thenAt + 2200);
    assert.match(thenBlock, /remove\(intentId\)/,
      'delete call site #' + i + ' never clears the queued intent on success');
    assert.match(thenBlock, /!\(res && res\.persisted === false\)/,
      'delete call site #' + i + ' clears the intent even when the server matched nothing — the '
      + 'delete is still owed and must replay');
  }
});

test('the premise: nothing in the client reads `deletedCount` or `sheetRemoved`', () => {
  // This is what made the bug invisible rather than merely unhandled. The
  // response carried the evidence the whole time and no client looked at it.
  // If a client starts reading either field, this test says so — the server
  // contract may then be able to tighten, and that should be a decision rather
  // than a drift.
  const all = [...PANEL_SRC.matchAll(/deletedCount|sheetRemoved/g)];
  assert.equal(all.length, 0,
    'a client now reads deletedCount/sheetRemoved (' + all.length + ' sites) — revisit whether the '
    + 'server should still resolve a no-match delete instead of rejecting it');
});
