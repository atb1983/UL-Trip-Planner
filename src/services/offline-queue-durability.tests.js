/**
 * offline-queue-durability.tests.js — an interrupted write must survive the
 * session that made it.
 *
 * Reported as: "the deleted gear closet shows 0 after restarting the app for a
 * few seconds, then a fetch brings the previously deleted items back."
 *
 * The delete was never lost — it was never FINISHED. The local prune is
 * immediate and persisted, so the closet genuinely shows 0. The server delete
 * was a fire-and-forget request, and `OfflineQueueService` was only reached from
 * the FAILURE path. So closing or reloading the app mid-request aborted it,
 * nothing rejected, no `.catch` ran, and the intent evaporated with the tab. The
 * next boot then fetched the server's rows — which still had the items — and put
 * them straight back.
 *
 * Two halves, and both were needed:
 *
 *   1. **The write must be recorded before it is sent**, and cleared only once
 *      the server confirms. That is the panel's half (asserted in
 *      `GearClosetPanel.delete-persisted.tests.js`, beside the rest of the
 *      delete contract).
 *   2. **The queue must actually drain.** It only ever flushed on an `online` /
 *      connection-change event — a TRANSITION. A device that was already online
 *      when the app closed would never drain a queue persisted by that session
 *      at all, so even a correctly-recorded intent sat forever.
 *
 * This file is half 2.
 */
'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..', '..');
const SRC = fs.readFileSync(path.join(ROOT, 'src', 'services', 'OfflineQueueService.mjs'), 'utf8');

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
const CODE = code(SRC);

function blockAfter(marker) {
  const at = CODE.indexOf(marker);
  assert.notEqual(at, -1, 'not found: ' + marker);
  const open = CODE.indexOf('{', at);
  let depth = 0;
  for (let i = open; i < CODE.length; i += 1) {
    if (CODE[i] === '{') depth += 1;
    else if (CODE[i] === '}') { depth -= 1; if (depth === 0) return CODE.slice(open + 1, i); }
  }
  throw new Error('unbalanced: ' + marker);
}

/**
 * The flush() body. Its signature carries a `{}` default parameter, so the
 * first-brace walker above would capture that object literal instead of the
 * function — the signature's closing `)` is the reliable anchor.
 */
function flushBody() {
  const at = CODE.indexOf('async function flush(');
  assert.notEqual(at, -1, 'flush() is gone');
  const sigClose = CODE.indexOf(')', at);
  const open = CODE.indexOf('{', sigClose);
  let depth = 0;
  for (let i = open; i < CODE.length; i += 1) {
    if (CODE[i] === '{') depth += 1;
    else if (CODE[i] === '}') { depth -= 1; if (depth === 0) return CODE.slice(open + 1, i); }
  }
  throw new Error('unbalanced: flush()');
}

test('start() drains a queue a PREVIOUS session left behind', () => {
  // The `online` listener only fires on a TRANSITION. A device that was already
  // online when the tab closed — the normal case — would never drain at all.
  const start = blockAfter('function start()');
  assert.match(start, /flush\(/,
    'start() never flushes: a queue persisted by the last session only drains if the network '
    + 'happens to toggle, so an interrupted delete never replays');
  // And it must be guarded — start() runs at module load.
  assert.match(start, /try\s*\{\s*flush\(/,
    'the boot flush must be best-effort: start() runs during module evaluation and a throw here '
    + 'would take the whole service down');
  // ABANDONED work is included at a session boundary: the app was closed, so
  // the connection state the give-up was based on is no longer known.
  assert.match(start, /flush\(\{\s*includeFailed:\s*true\s*\}\)/,
    'start() skips items the last session abandoned: an abandoned delete would never be retried, '
    + 'which is exactly the silent loss the failure record exists to prevent');
});

test('registering a handler is itself a drain trigger', () => {
  // The moment a persisted intent becomes ACTIONABLE. Without it, a delete
  // recorded by a panel that mounted after `start()` would sit until the next
  // network transition — and `start()`'s own boot flush finds no handler yet,
  // because the panel has not mounted, so it preserves the item for later.
  // "Later" had no trigger at all.
  const reg = blockAfter('function registerHandler(');
  assert.match(reg, /flush\(/,
    'registerHandler never drains: a queued intent whose handler arrives after boot has no trigger');
  // Including abandoned items: this is the moment they become retryable again
  // (their handler did not exist when the last session gave up).
  assert.match(reg, /flush\(\{\s*includeFailed:\s*true\s*\}\)/,
    'registerHandler preserves abandoned items forever: the handler they were waiting for is '
    + 'exactly what just arrived');
  // Deferred, so registering during module evaluation cannot re-enter flush().
  assert.match(reg, /setTimeout/,
    'the drain must be deferred — registerHandler can run mid-evaluation and flush() is async');
  assert.match(reg, /try\s*\{/,
    'the deferred drain must be best-effort; it runs with no caller to catch it');
});

test('flush() still preserves an item whose handler is not registered yet', () => {
  // The safety the two new triggers depend on. Without it, a boot flush would
  // DISCARD every queued item written by a panel that has not mounted yet —
  // turning a durability fix into data loss.
  const flush = flushBody();
  assert.match(flush, /if\s*\(!handler\)/,
    'flush() no longer checks for a missing handler, so a boot flush would drop live intents');
  assert.match(flush, /remaining\.push\(item\)/,
    'an item with no handler must be preserved for later, not dropped');
});

test('a confirmed handler result removes the item, so the replay is not repeated', () => {
  // The other end of the write-ahead: an intent that is honoured must not be
  // retried on the next drain, or a delete would re-run forever.
  const flush = flushBody();
  assert.match(flush, /await handler\(/,
    'flush() no longer awaits the handler, so a failed replay would be counted as processed');
  assert.match(flush, /attempts\s*<\s*MAX_ATTEMPTS/,
    'the retry ceiling is gone — an item whose handler always throws would be retried forever');
});

test('giving up RECORDS the item and tells its owner — it is never dropped', () => {
  // The defect this guards: the ceiling branch pushed nothing to `remaining`,
  // so a delete that failed three times left the queue entirely. The tombstone
  // kept hiding the row until its 7-day TTL aged out, and the item reappeared
  // with nothing to explain it — or never, while the user believed the delete
  // had happened.
  const flush = flushBody();
  const ceiling = flush.slice(flush.indexOf('attempts < MAX_ATTEMPTS'));
  assert.match(ceiling, /remaining\.push\(item\)/,
    'the ceiling branch drops the item instead of preserving it — the intent vanishes and the '
    + 'app reports work it never did');
  assert.match(ceiling, /item\.failedAt\s*=/,
    'a given-up item must carry failedAt: without it the record cannot be reported (getFailed), '
    + 'retried (retryFailed) or reasoned about after a reload');
  assert.match(ceiling, /item\.lastError\s*=/,
    'the reason must be kept with the record — a bare "failed" tells the user and the next '
    + 'debugger nothing');
  assert.match(ceiling, /_notifyFailure\(item\)/,
    'the owning surface is never told: the queue would be the only thing that knows, and the '
    + 'tombstone would keep hiding the row');

  assert.match(flush, /if\s*\(item\.failedAt\s*&&\s*!includeFailed\)/,
    'a plain flush must preserve abandoned items — retrying them forever is the other failure mode');
});

test('an abandoned item is COUNTED, not just stored', () => {
  // The durable half: the footer popover reads getFailedCount(), so the record
  // survives a reload and a panel that never mounts again. getPendingCount()
  // must NOT include it, or the popover would claim failed work is pending.
  const pending = blockAfter('function getPendingCount(');
  assert.match(pending, /!item\.failedAt/,
    'getPendingCount() counts abandoned items as pending work');
  const failedSrc = blockAfter('function getFailedCount(');
  assert.match(failedSrc, /getFailed\(\)/,
    'getFailedCount() must read the same record getFailed() exposes');
  const retry = blockAfter('async function retryFailed(');
  assert.match(retry, /includeFailed:\s*true/,
    'retryFailed() must actually re-attempt the abandoned items');
});

test('the module still publishes the seam the delete path writes through', () => {
  // The write-ahead depends on `enqueue` returning a usable id and `remove`
  // existing to clear it. Asserted because a silent change to either would make
  // the intent un-clearable and the queue would grow without bound.
  assert.match(CODE, /function enqueue\(/, 'enqueue is gone');
  assert.match(CODE, /function remove\(/, 'remove is gone — a confirmed delete could never clear its intent');
  assert.match(CODE, /return item\.id;/, 'enqueue must return the item id the caller needs to remove it');
  const remove = blockAfter('function remove(');
  assert.match(remove, /item\.id\s*!==\s*id/, 'remove must match on the queued item id');
});
