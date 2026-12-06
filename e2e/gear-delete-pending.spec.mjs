/**
 * gear-delete-pending.spec.mjs — the delete the server has not heard about yet.
 *
 * THE REPORTED JOURNEY (user report): "maybe we delete items locally but not on
 * the server? maybe it is because I close the app too quickly and locally those
 * are deleted but we haven't synced yet … if I restart, the app fetches again
 * and I see a few remaining items."
 *
 * That is not a failed delete and it is not a lost one — it is a delete that has
 * not LANDED yet. The local prune is immediate and persisted; the request is in
 * flight, queued, or was aborted with the tab. While it is owed, the server
 * still answers `getGearLibraryFull` with rows the user has already thrown away.
 *
 * `gear-delete-all.spec.mjs` covers the happy path (one batch call, nothing
 * returns). This spec covers the in-between state, which is the one the report
 * describes, and it drives the REAL app through it:
 *
 *   1. the delete RPC is HELD (the harness records it and never answers — the
 *      client-side equivalent of closing the app mid-write);
 *   2. select-all + delete → the local closet is empty, the tombstones and the
 *      queued intents are on disk, and the SERVER still holds every row;
 *   3. reload → the fetch returns all of them, and the closet paints NONE —
 *      the half that was missing before the tombstones existed;
 *   4. release the hold and reload → the queued delete replays, the server
 *      empties, and every tombstone is CLEARED by that confirmation;
 *   5. a final reload → still empty, and nothing is being hidden any more.
 *
 * The confirmation dialog is stubbed for the click only (its chrome has its own
 * coverage) and the panel reads `window.globalShowDeleteConfirmModal` at click
 * time, so the real call shape is still exercised.
 */

import { test, expect } from '@playwright/test';

const SEED = Number(process.env.E2E_GEAR_SEED || 12);

/** The closets' on-disk state, as the app itself would read it. */
const readLocal = (page) => page.evaluate(() => {
  const parse = (key) => {
    try { return JSON.parse(window.localStorage.getItem(key) || 'null'); } catch (_) { return null; }
  };
  const tomb = parse('td_gear_closet_tombstones');
  const queue = parse('offline_mutations_v1');
  return {
    closet: parse('td_gear_closet'),
    tombstones: tomb && typeof tomb === 'object' && !Array.isArray(tomb) ? Object.keys(tomb) : [],
    pendingDeletes: Array.isArray(queue) ? queue.filter((i) => i && i.type === 'gear_item_delete').length : 0,
  };
});

/** Mount the real panel into a test-owned host. */
async function mountCloset(page, hostId) {
  await page.waitForFunction(() => typeof window.API === 'object' && typeof window.API.rpc === 'function', null, { timeout: 60_000 });
  await page.waitForFunction(() => !!window.GearClosetPanel, null, { timeout: 60_000 });
  await page.evaluate((id) => {
    const host = document.createElement('div');
    host.id = id;
    host.style.cssText = 'position:fixed;inset:0;overflow:auto;background:#0b1220;';
    document.body.appendChild(host);
    window.GearClosetPanel.mount(host);
  }, hostId);
}

/** Wait until the harness has answered one more `getGearLibraryFull`. */
async function waitForFetch(request, before) {
  await expect.poll(async () => {
    const state = await (await request.get('/api/e2e/gear-state')).json();
    return state.rpcCalls.filter(([m]) => m === 'getGearLibraryFull').length;
  }, { timeout: 20_000 }).toBeGreaterThan(before);
}

const fetchCount = async (request) => {
  const state = await (await request.get('/api/e2e/gear-state')).json();
  return state.rpcCalls.filter(([m]) => m === 'getGearLibraryFull').length;
};

test.describe('Gear Closet: a delete the server has not confirmed', () => {
  test('a reload repaints none of it, and the queued delete still lands', async ({ page, request }) => {
    await request.post('/api/e2e/gear-reset');
    await request.post('/api/e2e/gear-hold', { data: { hold: true } });
    const seeded = await (await request.get('/api/e2e/gear-state')).json();
    expect(seeded.items.length, 'precondition: the gear store is seeded').toBe(SEED);

    // ── 1. Delete everything while the server cannot answer ────────────────
    await page.goto('/', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('#shell')).toBeVisible({ timeout: 30_000 });
    await mountCloset(page, 'e2e-pending-host');
    await expect.poll(() => page.evaluate(() => (window.cachedGearItems || []).length), { timeout: 30_000 }).toBe(SEED);

    await page.evaluate(() => {
      // Select-all lives in the bottom bulk bar, hidden until a row is picked;
      // the old search-toolbar box (#gc-select-all-search) no longer exists.
      const host = document.querySelector('#e2e-pending-host');
      const first = host.querySelector('.gc-item-checkbox[data-idx]');
      if (!first) throw new Error('no gear row checkbox found');
      first.checked = true;
      first.dispatchEvent(new Event('change', { bubbles: true }));
      const bulkAll = host.querySelector('#gc-bulk-select-all');
      if (!bulkAll) throw new Error('bulk select-all control not found');
      if (!bulkAll.checked) {
        bulkAll.checked = true;
        bulkAll.dispatchEvent(new Event('change', { bubbles: true }));
      }
    });
    await page.evaluate(() => {
      window.globalShowDeleteConfirmModal = function (opts) {
        if (opts && typeof opts.onConfirm === 'function') opts.onConfirm();
      };
      const btn = document.querySelector('#e2e-pending-host .gc-bulk-delete');
      if (!btn) throw new Error('bulk delete button not found');
      btn.click();
    });

    await expect.poll(async () => (await readLocal(page)).closet.length, { timeout: 20_000 })
      .toBe(0);

    const afterDelete = await readLocal(page);
    expect(afterDelete.tombstones.length,
      'every deleted name must be recorded as owed — without that record the next fetch repaints them')
      .toBe(SEED);
    expect(afterDelete.pendingDeletes,
      'and every delete must still be queued for delivery').toBe(SEED);

    const heldState = await (await request.get('/api/e2e/gear-state')).json();
    expect(heldState.items.length,
      'precondition: the held request means the server still has every row').toBe(SEED);
    const fetchBeforeReload = heldState.rpcCalls.filter(([m]) => m === 'getGearLibraryFull').length;

    // ── 2. Reload: the fetch answers with all of them, the panel paints none ─
    await page.reload({ waitUntil: 'domcontentloaded' });
    await expect(page.locator('#shell')).toBeVisible({ timeout: 30_000 });
    await mountCloset(page, 'e2e-pending-host-2');
    await waitForFetch(request, fetchBeforeReload);
    await page.waitForTimeout(500); // let the resolve be applied (or discarded)

    const cardsAfterReload = await page.locator('#e2e-pending-host-2 .gc-card').count();
    expect(cardsAfterReload,
      'a boot fetch repainted items whose delete is still owed — this is the reported bug').toBe(0);
    expect(await page.evaluate(() => (window.cachedGearItems || []).length),
      'and the fetched rows must not have been written back into the closet either').toBe(0);
    const stillPending = await (await request.get('/api/e2e/gear-state')).json();
    expect(stillPending.items.length, 'the server still has them (nothing was delivered yet)').toBe(SEED);
    // Recorded even while held, so this is the baseline the release has to beat.
    const perItemCallsWhileHeld = stillPending.rpcCalls.filter(([m]) => m === 'deleteGearItemServer').length;

    // ── 3. Release: the queued delete replays and the server empties ───────
    await request.post('/api/e2e/gear-hold', { data: { hold: false } });
    await page.reload({ waitUntil: 'domcontentloaded' });
    await expect(page.locator('#shell')).toBeVisible({ timeout: 30_000 });
    await mountCloset(page, 'e2e-pending-host-3');

    await expect.poll(async () => (await (await request.get('/api/e2e/gear-state')).json()).items.length,
      { timeout: 30_000 }).toBe(0);
    await expect.poll(async () => (await readLocal(page)).tombstones.length,
      { timeout: 30_000 }).toBe(0);

    // ── 4. A final reload: empty, and nothing is being hidden ─────────────
    await page.reload({ waitUntil: 'domcontentloaded' });
    await expect(page.locator('#shell')).toBeVisible({ timeout: 30_000 });
    await mountCloset(page, 'e2e-pending-host-4');
    await page.waitForTimeout(1000);
    expect(await page.locator('#e2e-pending-host-4 .gc-card').count(),
      'the closet is genuinely empty — no tombstones are propping it up').toBe(0);
    const finalLocal = await readLocal(page);
    expect(finalLocal.tombstones.length, 'every tombstone was cleared by the confirmation').toBe(0);
    expect((finalLocal.closet || []).length, 'and the closet itself is empty').toBe(0);
    // The replay must have used the per-name RPC: the batch call is issued by the
    // UI, and a replay has no selection to batch.
    const finalState = await (await request.get('/api/e2e/gear-state')).json();
    const perItemCalls = finalState.rpcCalls.filter(([m]) => m === 'deleteGearItemServer').length;
    expect(perItemCalls - perItemCallsWhileHeld,
      'the queue must deliver every owed delete through the per-name RPC (a replay has no '
      + 'selection to batch). Held attempts: ' + perItemCallsWhileHeld + ', total: ' + perItemCalls)
      .toBeGreaterThanOrEqual(SEED);
  });
});
