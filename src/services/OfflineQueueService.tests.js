import assert from 'node:assert/strict';
import { OfflineQueueService } from './OfflineQueueService.mjs';

// Setup mock localStorage in globalThis if missing
if (!globalThis.localStorage) {
  const store = new Map();
  globalThis.localStorage = {
    getItem: (k) => store.get(k) || null,
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: (k) => store.delete(k),
    clear: () => store.clear(),
  };
}

console.log('src/services/OfflineQueueService.tests.js — running tests\n');

// 1. Initial State
OfflineQueueService.clearQueue();
assert.equal(OfflineQueueService.getPendingCount(), 0, 'queue starts empty');

// 2. Enqueue
const id1 = OfflineQueueService.enqueue('gear_toggle', { itemId: 'pack_1', checked: true });
assert.ok(id1.startsWith('mut_'), 'generated valid mutation ID');
assert.equal(OfflineQueueService.getPendingCount(), 1, 'count increments');

const id2 = OfflineQueueService.enqueue('note_save', { note: 'Tent staked' });
assert.equal(OfflineQueueService.getPendingCount(), 2, 'two items enqueued');

// 3. Remove single
OfflineQueueService.remove(id1);
assert.equal(OfflineQueueService.getPendingCount(), 1, 'one item remaining after remove');
assert.equal(OfflineQueueService.getQueue()[0].id, id2, 'correct item remaining');

// 4. Register handler and flush
let handledPayload = null;
OfflineQueueService.registerHandler('note_save', async (payload) => {
  handledPayload = payload;
});

const res = await OfflineQueueService.flush();
assert.equal(res.processed, 1, 'processed 1 item');
assert.equal(res.remaining, 0, '0 items remaining in queue');
assert.deepEqual(handledPayload, { note: 'Tent staked' }, 'handler received expected payload');
assert.equal(OfflineQueueService.getPendingCount(), 0, 'queue empty after successful flush');

console.log('✅ All OfflineQueueService tests passed!\n');

// ── Runtime bridge regression ────────────────────────────────────────────
// Proves the page-load path materializes `window.OfflineQueueService` on the
 // SAME module instance the gear panels (GearClosetPanel)
// call via window.OfflineQueueService.enqueue / registerHandler. This is the
// fix for the dead-code bug where src/services/OfflineQueueService.mjs was
// never loaded, so offline gear deletes/edits were silently dropped.
// Load the raw source under a mocked `window` so the self-attach boot block
// runs (the ESM `import` above shares the real module scope, no window).
{
  const fs = await import('node:fs');
  const path = await import('node:path');
  const vm = await import('node:vm');
  let src = fs.readFileSync(path.join(import.meta.dirname, 'OfflineQueueService.mjs'), 'utf8');
  // vm can't execute ESM `export` as classic-script — strip both forms (the
  // module leaves its window bridge + boot intact, which is all this block needs).
  src = src.replace(/^export default OfflineQueueService;\s*$/m, '/* export stripped */')
    .replace(/^export \{ OfflineQueueService \};\s*$/m, '/* export stripped */');

  // Keep shared module-scope mutations (store/clearQueue) from leaking into
  // this block; build an isolated localStorage map per sandbox instead.
  const store = new Map();
  const ls = {
    getItem: (k) => store.get(k) ?? null,
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: (k) => store.delete(k),
    clear: () => store.clear(),
  };
  const win = { localStorage: ls, addEventListener: () => {}, ConnectionMonitor: { onChange: () => ({}) } };
  const sandbox = {
    window: win,
    globalThis: win,
    localStorage: ls,
    addEventListener: () => {},
    document: { readyState: 'complete', addEventListener: () => {} },
    ConnectionMonitor: { onChange: () => ({}) },
    Date,
    Math,
    Promise,
    console,
  };
  sandbox.window.ConnectionMonitor = sandbox.ConnectionMonitor;
  sandbox.window.addEventListener = sandbox.addEventListener;
  vm.createContext(sandbox);
  vm.runInContext(src, sandbox);

  assert.ok(win.OfflineQueueService, 'window.OfflineQueueService is materialized at boot');
  assert.ok(win.OfflineQueueService.enqueue, 'bridge exposes enqueue');
  assert.ok(win.OfflineQueueService.registerHandler, 'bridge exposes registerHandler');

  const bridgedId = win.OfflineQueueService.enqueue('gear_item_delete', { name: 'Tent' });
  assert.ok(bridgedId && bridgedId.startsWith('mut_'), 'bridge enqueue persists an item');
  assert.ok(win.OfflineQueueService.getPendingCount() >= 1, 'bridge queue retains the enqueued mutation');
  win.OfflineQueueService.clearQueue();

  // The gear panel handlers subscribe via registerHandler; prove a registered
  // handler is called through the window bridge on flush.
  let handled = null;
  win.OfflineQueueService.registerHandler('gear_item_delete', async (payload) => { handled = payload.name; });
  win.OfflineQueueService.enqueue('gear_item_delete', { name: 'Tarp' });
  await win.OfflineQueueService.flush();
  assert.equal(handled, 'Tarp', 'window-bridge registerHandler is invoked by flush (gear deletes queue)');
  win.OfflineQueueService.clearQueue();

  console.log('✅ OfflineQueueService runtime bridge regression passed!\n');
}

// ── Give-up contract: an item that fails repeatedly is REPORTED, not dropped ──
// The defect: the ceiling branch pushed nothing to `remaining`, so a queued
// gear delete that failed three times left the queue entirely. The tombstone
// kept hiding the row until its 7-day TTL aged out and the item reappeared with
// no explanation — or never, while the user believed it had been deleted.
{
  OfflineQueueService.clearQueue();
  OfflineQueueService.unregisterFailureHandler('gear_item_delete');

  let attemptsSeen = 0;
  let handlerWorks = false;
  OfflineQueueService.registerHandler('gear_item_delete', async () => {
    attemptsSeen += 1;
    if (!handlerWorks) throw new Error('network down');
  });
  // registerHandler schedules its own deferred drain; let it run before the
  // queue has anything in it, so this group's attempt counts are its own.
  await new Promise((resolve) => setTimeout(resolve, 5));

  const abandoned = [];
  OfflineQueueService.registerFailureHandler('gear_item_delete', (item) => abandoned.push(item));

  const id = OfflineQueueService.enqueue('gear_item_delete', { name: 'Puffy Jacket' });
  for (let i = 0; i < OfflineQueueService.MAX_ATTEMPTS; i += 1) {
    const r = await OfflineQueueService.flush();
    assert.equal(r.failed, i === OfflineQueueService.MAX_ATTEMPTS - 1 ? 1 : 0,
      'the item counts as failed only once the ceiling is reached');
  }

  assert.equal(attemptsSeen, OfflineQueueService.MAX_ATTEMPTS, 'exactly MAX_ATTEMPTS attempts');
  assert.equal(OfflineQueueService.getPendingCount(), 0, 'an abandoned item is not pending work');
  assert.equal(OfflineQueueService.getFailedCount(), 1, 'it is a FAILED record instead of being dropped');
  const rec = OfflineQueueService.getFailed()[0];
  assert.equal(rec.id, id, 'the record is the same queued item');
  assert.equal(rec.payload.name, 'Puffy Jacket', 'with its payload intact');
  assert.ok(rec.failedAt > 0, 'and the moment it was given up on');
  assert.match(String(rec.lastError), /network down/, 'and why');
  assert.equal(abandoned.length, 1, 'the owning surface was told exactly once');
  assert.equal(abandoned[0].payload.name, 'Puffy Jacket', 'the report names the item');
  assert.equal(abandoned[0].error, rec.lastError, 'the report carries the reason');
  assert.equal(abandoned[0].type, 'gear_item_delete', 'and the queue type the surface registered for');

  const plain = await OfflineQueueService.flush();
  assert.equal(attemptsSeen, OfflineQueueService.MAX_ATTEMPTS,
    'a plain flush must not loop on abandoned work');
  assert.equal(plain.failed, 1, 'and must still report the failed record');
  assert.equal(OfflineQueueService.getFailedCount(), 1, 'the record survives a re-read (a reload)');

  // Recovery: the handler works again, so retryFailed lands it.
  handlerWorks = true;
  const retried = await OfflineQueueService.retryFailed();
  assert.equal(retried.processed, 1, 'retryFailed re-attempts the abandoned item');
  assert.equal(OfflineQueueService.getFailedCount(), 0, 'and clears the record once it lands');
  assert.equal(OfflineQueueService.getQueue().length, 0, 'nothing is left in the queue');

  // A retry that fails AGAIN is reported again: a second give-up is a second
  // event, not a state the user was already told about.
  handlerWorks = false;
  const id2 = OfflineQueueService.enqueue('gear_item_delete', { name: 'Tarp' });
  for (let i = 0; i < OfflineQueueService.MAX_ATTEMPTS; i += 1) await OfflineQueueService.flush();
  assert.equal(abandoned.length, 2, 'the second item is reported when it is abandoned');
  assert.equal(abandoned[1].payload.name, 'Tarp');
  await OfflineQueueService.retryFailed();
  assert.equal(abandoned.length, 3, 'a retry that fails again re-reports the item');
  assert.equal(abandoned[2].payload.name, 'Tarp');
  assert.equal(OfflineQueueService.getFailedCount(), 1, 'and it is still a failed record, not a dropped one');

  // Removing it is the only way out — a confirmed replay, or a deliberate clear.
  OfflineQueueService.remove(id2);
  assert.equal(OfflineQueueService.getFailedCount(), 0, 'remove(id) clears the record');
  assert.equal(OfflineQueueService.getQueue().length, 0, 'and the queue is empty');
  OfflineQueueService.unregisterFailureHandler('gear_item_delete');

  console.log('✅ OfflineQueueService give-up contract passed!\n');
}
