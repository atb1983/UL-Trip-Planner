/**
 * gear-offline-queue.tests.js — PR-SEP-5b, audit D6.
 *
 * "An offline add or edit is announced as success and then vanishes."
 *
 * Three separate holes, all with the same consequence — work that reports
 * itself done and never arrives:
 *
 * 1. `gear_item_add` did not exist ANYWHERE. An offline add was written to the
 *    local cache and announced, with no route to the server even in principle.
 * 2. `gear_item_edit` existed, but its handler was registered by the Gear
 *    OPTIMIZER panel — so a queued closet edit replayed as a no-op unless that
 *    panel happened to have been mounted in the same session.
 * 3. The closet's `_persistInlineEdit` failure was a `console.warn`, and the
 *    dialog's `handleFailure` queued nothing at all.
 *
 * The governing rule is the one worth stating: a queue type must be registered
 * by the panel that PRODUCES it. A type whose handler lives in a different
 * panel drops work silently, arriving minutes later and attributed to nothing.
 */
'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..', '..');
const PANEL = fs.readFileSync(
  path.join(ROOT, 'src', 'panels', 'GearClosetPanel.mjs'), 'utf8');
const DIALOG = fs.readFileSync(
  path.join(ROOT, 'src', 'components', 'GearEditDialog.html'), 'utf8');

const strip = (s) => s
  .replace(/\/\*[\s\S]*?\*\//g, '')
  .replace(/(^|[^:'"])\/\/[^\n]*/g, '$1');

const panel = strip(PANEL);
const dialog = strip(DIALOG);

/** Balanced `{...}` body after `marker`, so indentation cannot matter. */
function bodyOf(src, marker) {
  const at = src.indexOf(marker);
  assert.notEqual(at, -1, 'not found: ' + marker);
  const open = src.indexOf('{', at);
  let depth = 0;
  for (let i = open; i < src.length; i += 1) {
    if (src[i] === '{') depth += 1;
    else if (src[i] === '}') { depth -= 1; if (depth === 0) return src.slice(open + 1, i); }
  }
  throw new Error('unbalanced: ' + marker);
}

test('the CLOSET registers every queue type it can produce', () => {
  for (const type of ['gear_item_add', 'gear_item_edit', 'gear_item_delete']) {
    assert.match(panel, new RegExp("registerHandler\\('" + type + "'"),
      'the closet must register ' + type + ' — a type whose handler lives in another panel drops work silently');
  }
});

test('gear_item_add exists at all — it used to exist nowhere', () => {
  const handler = bodyOf(panel, "registerHandler('gear_item_add'");
  assert.match(handler, /api\.rpc\('addGearItemServer'/,
    'the add handler must call the allowlisted write');
});

test('a queued add replays with the deliberate-duplicate opt-in it was made under', () => {
  // Without this, PR-SEP-2 refuses the replay and the user's item vanishes a
  // SECOND time — later, and with no prompt, because the user already answered.
  const handler = bodyOf(panel, "registerHandler('gear_item_add'");
  assert.match(handler, /payload\.allowDuplicate \? \{ allowDuplicate: true \} : undefined/,
    'the replay must preserve the opt-in, or a deliberate duplicate is refused on replay');
});

// Anchored on the FUNCTION, not on a log string. The first version anchored on
// '[GearCloset] inline edit' — the very console.warn this change removes — so
// the suite could not find its own subject once the fix landed. A test must not
// be pinned to the line it deletes.
const inlineEdit = bodyOf(panel, 'function _persistInlineEdit');

test('the closet’s inline edit QUEUES on failure instead of warning', () => {
  assert.doesNotMatch(inlineEdit, /console\.warn/,
    'a console-only failure is the defect: a queued edit is not a saved one');
  assert.match(inlineEdit, /enqueue\('gear_item_edit'/,
    'an offline inline edit must be queued, or it is discarded at the next fetch');
  assert.match(inlineEdit, /origName: originalName, payload: vocab/,
    'the payload must carry the name being edited, or the replay cannot apply it');
});

test('a queued edit is also TOLD to the user', () => {
  assert.match(inlineEdit, /globalShowToast/,
    'silence is the defect: the user must know the change is queued, not saved');
  assert.match(inlineEdit, /queued/i, 'the message must say it is queued');
});

test('the dialog queues BOTH add and edit failures', () => {
  const failure = bodyOf(dialog, 'const handleFailure = (err) =>');
  assert.match(failure, /enqueue\('gear_item_edit'/,
    'a failed edit must be queued');
  assert.match(failure, /enqueue\('gear_item_add'/,
    'a failed add must be queued — this queue type did not exist before');
  assert.match(failure, /if \(isEdit\)/, 'the two must be distinguished by which RPC ran');
});

test('the dialog tells the user a queued write is not a saved one', () => {
  const failure = bodyOf(dialog, 'const handleFailure = (err) =>');
  assert.match(failure, /globalShowToast/, 'the user must be told');
  assert.match(failure, /queued/i, 'and told it is queued');
});

test('a REFUSAL is never queued — it is a question, not a failed write', () => {
  // DUPLICATE_NAME arrives as a RESOLVED value and is routed to
  // askDuplicateCreate before handleFailure. If that routing were removed, a
  // refusal would be queued and would replay later as a real write — turning a
  // question the user can answer into a silent duplicate.
  assert.match(dialog, /result && result\.duplicate/,
    'the refusal routing is gone');
  assert.match(dialog, /askDuplicateCreate\(result, updatedItem\)/,
    'a refusal must go to the prompt, not into the failure path');
  // And the create RPC must reject (not resolve) for a transport error, so the
  // two can never be confused.
  assert.match(dialog, /\.then\(function \(result\) \{/,
    'the create branch must distinguish a resolved refusal from a rejection');
});
