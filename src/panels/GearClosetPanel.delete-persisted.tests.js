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
  // The single path and the bulk path are separate code; the sibling suite
  // proved they can drift, and this bug is exactly what one of them missing
  // costs. Count the call sites, then require the check at each.
  const sites = [...PANEL_CODE.matchAll(/api\.rpc\('deleteGearItemServer'/g)];
  assert.equal(sites.length, 3,
    'expected 3 delete call sites (single + bulk + the offline replay handler); found '
    + sites.length + ' — a new UI path needs the same check, or this assertion measures nothing');

  for (const [i, m] of sites.entries()) {
    const window = PANEL_CODE.slice(m.index, m.index + 1400);
    const thenAt = window.indexOf('.then(');
    if (thenAt === -1) continue; // the replay handler returns the promise directly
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
  const sites = [...PANEL_CODE.matchAll(/res\.persisted\s*===\s*false/g)];
  assert.equal(sites.length, 2, 'expected the check on both delete paths; found ' + sites.length);
  for (const m of sites) {
    const after = PANEL_CODE.slice(m.index, m.index + 700);
    assert.match(after, /enqueue\('gear_item_delete'/,
      'a `persisted: false` delete must queue the intent for replay');
    assert.match(after, /_restoreRefusedDelete|notFound|refused/,
      'a `persisted: false` delete must restore the item / mark it refused, not let it vanish');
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
