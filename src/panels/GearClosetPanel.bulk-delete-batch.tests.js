/**
 * GearClosetPanel.bulk-delete-batch.tests.js — the Gear Closet select-all
 * delete (user report: "it deletes a few … if I restart … a few remaining
 * items").
 *
 * WHY THE OLD SHAPE COULD NOT WORK. The bulk path fired one
 * `deleteGearItemServer` per selected item, all in parallel. `gear_items` is
 * per-document, but the Gear Closet reads the ONE Master Gear document in
 * `sheets`, whose removal is a read-modify-write — so concurrent calls read
 * the same snapshot and the later write restored the earlier one's rows.
 * Measured against the real handler (server/rpc/gear-items.delete-race.tests.js):
 * 67 parallel calls left 66 of 67 rows in place while EVERY call reported
 * `persisted: true`, so the client believed a delete the server had not kept.
 *
 * The fix is structural, and that is what this suite pins:
 *   • a multi-item delete goes through the EXISTING batch RPC
 *     (`bulkModifyGearLibraryCsvServer(names, 'delete')`), which removes all
 *     rows in ONE guarded write, so the race is gone by construction;
 *   • the write-ahead intent per name is still recorded BEFORE the request, so
 *     an app closed mid-flight replays every owed delete;
 *   • intents are cleared only for names the server did NOT report as
 *     `missing`; missing names stay queued and are routed into the same
 *     restore + toast + re-read machinery a rejection reaches.
 *
 * The sibling suites keep covering the single-selection path and the refusal
 * machinery; this one covers the batch.
 */
'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..', '..');
const RAW = fs.readFileSync(path.join(ROOT, 'src', 'panels', 'GearClosetPanel.mjs'), 'utf8');

/** Source with comments blanked, so assertions see code, not prose about code. */
function stripComments(src) {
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
const SRC = stripComments(RAW);

/** The balanced `{...}` body beginning at the first `{` after `marker`. */
function bodyOf(marker) {
  const at = SRC.indexOf(marker);
  assert.notEqual(at, -1, 'not found: ' + marker);
  const open = SRC.indexOf('{', at);
  let depth = 0;
  for (let i = open; i < SRC.length; i += 1) {
    if (SRC[i] === '{') depth += 1;
    else if (SRC[i] === '}') { depth -= 1; if (depth === 0) return SRC.slice(open + 1, i); }
  }
  throw new Error('unbalanced block for ' + marker);
}

const batch = bodyOf('if (api && itemNames.length > 1)');

test('a multi-item delete uses the batch RPC, not one request per item', () => {
  assert.match(batch, /api\.rpc\('bulkModifyGearLibraryCsvServer', itemNames, 'delete'\)/,
    'the multi-item path must go through the batch RPC — one guarded write cannot race itself');
  assert.doesNotMatch(batch, /api\.rpc\('deleteGearItemServer'/,
    'the batch branch must not ALSO fire per-item deletes: that is the parallel read-modify-write '
    + 'on the shared Master Gear document which let most rows come back');
});

test('every name is written ahead before the batch request goes out', () => {
  const enqueueAt = batch.indexOf("enqueue('gear_item_delete'");
  const rpcAt = batch.indexOf("api.rpc('bulkModifyGearLibraryCsvServer'");
  assert.ok(enqueueAt > -1, 'the batch path must record an intent per name');
  assert.ok(rpcAt > -1 && enqueueAt < rpcAt,
    'the intent must be recorded BEFORE the request — an app closed mid-flight otherwise loses the delete');
  assert.match(batch, /batchIntents\.push\(\{ name: nm, id: intentId \}\)/,
    'each intent must be kept with its name so it can be cleared or kept per item');
  // And the queue is asked for one intent per selected name, not one for the batch.
  assert.match(batch, /itemNames\.forEach\(function \(nm\) \{/,
    'intents are per name, so a partial server answer can keep exactly the owed ones');
});

test('intents are cleared only for names the server did not report missing', () => {
  assert.match(batch, /Array\.isArray\(res\.missing\)/,
    'the client must read the per-name answer the server added for exactly this check');
  assert.match(batch, /missingKeys\[key\]/, 'missing names are matched by normalized name');
  // The missing branch pushes the name into refusedNames (restore + toast +
  // re-read) and does NOT remove the intent.
  const missingBranch = bodyOf('if (missingKeys[key])');
  assert.match(missingBranch, /refusedNames/,
    'a missing name must reach the refusal machinery, or the item vanishes locally while still on the server');
  assert.doesNotMatch(missingBranch, /remove\(/,
    'a missing name is still owed — its queued intent must survive');
  // The success branch clears the intent.
  const clearAt = batch.indexOf('remove(entry.id)');
  assert.ok(clearAt > -1, 'a name the server did remove must clear its queued intent');
  assert.ok(clearAt > batch.indexOf('if (missingKeys[key])'),
    'the intent clear must be the non-missing path, not an unconditional cleanup after the call');
  assert.doesNotMatch(batch, /enqueue\('gear_item_delete', \{ name: nm \}\);\n\s*\}\s*\);\n\s*[^\n]*remove\(/,
    'no blanket cleanup that clears intents regardless of the answer');
});

test('a transport failure keeps every intent and re-reads the truth', () => {
  // The batch request's own catch, extracted by brace balance from the call.
  const rpcAt = batch.indexOf("api.rpc('bulkModifyGearLibraryCsvServer'");
  assert.ok(rpcAt > -1);
  const catchAt = batch.indexOf('.catch(function ()', rpcAt);
  assert.ok(catchAt > -1, 'the batch request must have its own catch');
  const open = batch.indexOf('{', catchAt);
  let depth = 0;
  let catchBody = null;
  for (let i = open; i < batch.length; i += 1) {
    if (batch[i] === '{') depth += 1;
    else if (batch[i] === '}') { depth -= 1; if (depth === 0) { catchBody = batch.slice(open + 1, i); break; } }
  }
  assert.ok(catchBody !== null, 'unbalanced batch catch');
  // A transport failure — including the abort a reload causes — is NOT a
  // refusal. Routing it to the refusal list restored the rows and released the
  // tombstones, so the next boot fetched them all back (measured: 12 deleted
  // offline, reload → 12 rows, 0 tombstones). It goes to `unconfirmedNames`:
  // the delete stays owed and hidden.
  assert.match(catchBody, /unconfirmedNames/,
    'an aborted batch keeps every delete owed — hidden, not restored');
  assert.doesNotMatch(catchBody, /refusedNames/,
    'a failed batch must not reach the refusal restore (that releases the tombstones)');
  assert.match(catchBody, /batchIntents\[ci\]\.name/,
    'every selected name must stay owed, not just the first');
  assert.doesNotMatch(catchBody, /remove\(/,
    'a failed batch removes nothing — no intent may be cleared');
});

test('an unanswered batch is never treated as a confirmation', () => {
  // The handler answers `{ removed, missing }`. A resolve without that shape
  // used to default `missing` to [] and confirm EVERY name — wiping the
  // tombstones and dropping the intents with nothing deleted server-side.
  assert.match(batch, /!Array\.isArray\(res\.missing\)/,
    'the client must reject an answer that does not state what it matched');
  const guard = bodyOf('!Array.isArray(res.missing)');
  assert.match(guard, /unconfirmedNames/,
    'an unshaped answer must leave every name owed');
  assert.match(SRC, /var unconfirmedNames = \[\];/, 'the delete path must track owed-but-unanswered names');

  const unconfirmed = bodyOf('if (unconfirmedNames && unconfirmedNames.length)');
  assert.match(unconfirmed, /_gearFetched = false/,
    'an unanswered delete must not claim the data is freshly fetched');
  assert.doesNotMatch(unconfirmed, /_clearDeleteTombstones/,
    'an unanswered delete must keep its tombstones — releasing them is the resurrection');
  assert.match(unconfirmed, /deletePendingSync/, 'the user is told the deletes are queued');
});

test('the batch branch is gated on MORE THAN ONE item, so single deletes keep their path', () => {
  assert.match(SRC, /if \(api && itemNames\.length > 1\)/,
    'a single-item selection must keep the per-item path (and its `persisted` check)');
  assert.match(SRC, /else if \(api && itemNames\.length\)/,
    'the per-item branch must still exist for a single selection');
});

test('the partial-failure branch still re-reads the server', () => {
  // The batch path joins the same finally: refused names → fetch flag cleared,
  // re-mount, toast. Without it, missing items stay invisible for the session.
  const fin = bodyOf('Promise.all(promises).finally');
  assert.match(fin, /if \(refusedNames && refusedNames\.length\)/);
  assert.match(fin, /_gearFetched = false/);
  assert.match(fin, /_gearFetched = true;\s*mount\(slotEl\);/);
});
