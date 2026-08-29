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
// SAME module instance the gear panels (GearClosetPanel, GearOptimizerPanel)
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
