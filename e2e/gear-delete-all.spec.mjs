/**
 * gear-delete-all.spec.mjs — Gear Closet select-all delete, end to end.
 *
 * THE REPORTED JOURNEY (user report): "it deletes a few. locally it seems to
 * delete them all, but if I restart, the app fetches again and I see a few
 * remaining items."
 *
 * WHAT THIS SPEC PROVES, and what it deliberately does not:
 *   • the real built panel fetches its items through the real RPC client;
 *   • select-all + delete issues ONE `bulkModifyGearLibraryCsvServer(names,
 *     'delete')` request — not one `deleteGearItemServer` per item, which is
 *     the fan-out that raced on the server's single Master Gear document;
 *   • every queued delete intent is cleared only because the server answered
 *     without those names in `missing`;
 *   • after a RELOAD the closet is empty and stays empty — the resurrection
 *     half of the report.
 *
 * The server-side race itself is pinned where it lives:
 * `server/rpc/gear-items.delete-race.tests.js` (67 parallel deletes left 66
 * rows behind before the fix). The harness gear store implements the same
 * atomic contract, so this spec fails if the client regresses to per-item
 * fan-out or stops verifying the response.
 *
 * The confirmation dialog is stubbed for the click only — its chrome has its
 * own coverage, and the panel reads `window.globalShowDeleteConfirmModal` at
 * click time, so the real call shape is still exercised.
 */

import { test, expect } from '@playwright/test';

const SEED = Number(process.env.E2E_GEAR_SEED || 12);

/** Mount the real panel into a test-owned host and wait for its fetch. */
async function mountCloset(page, hostId, expectedCount) {
  await page.waitForFunction(() => typeof window.API === 'object' && typeof window.API.rpc === 'function', null, { timeout: 60_000 });
  await page.waitForFunction(() => !!window.GearClosetPanel, null, { timeout: 60_000 });
  await page.evaluate((id) => {
    const host = document.createElement('div');
    host.id = id;
    host.style.cssText = 'position:fixed;inset:0;overflow:auto;background:#0b1220;';
    document.body.appendChild(host);
    window.GearClosetPanel.mount(host);
  }, hostId);
  await page.waitForFunction(
    (n) => Array.isArray(window.cachedGearItems) && window.cachedGearItems.length === n,
    expectedCount,
    { timeout: 30_000 },
  );
}

test.describe('Gear Closet: select-all delete survives a reload', () => {
  test('one batch call deletes every item, and none return after reload', async ({ page, request }) => {
    await request.post('/api/e2e/gear-reset');
    const seeded = await (await request.get('/api/e2e/gear-state')).json();
    expect(seeded.items.length, 'precondition: the gear store is seeded').toBe(SEED);

    await page.goto('/', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('#shell')).toBeVisible({ timeout: 30_000 });
    await mountCloset(page, 'e2e-gear-host', SEED);

    // Select all through the panel's own control, then delete through its own
    // button (the confirm dialog is stubbed for the click only).
    await page.evaluate(() => {
      // The panel's select-all now lives in the bottom bulk bar, which stays
      // hidden until something is selected — the search-toolbar box this spec
      // used to reach for (#gc-select-all-search) has no markup any more. Tick
      // one row to reveal the bar, then tick the bar's own select-all.
      const host = document.querySelector('#e2e-gear-host');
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
      window.__e2eDeleteOpts = null;
      window.globalShowDeleteConfirmModal = function (opts) {
        window.__e2eDeleteOpts = opts || null;
        if (opts && typeof opts.onConfirm === 'function') opts.onConfirm();
      };
      const btn = document.querySelector('#e2e-gear-host .gc-bulk-delete');
      if (!btn) throw new Error('bulk delete button not found');
      btn.click();
    });

    // The local prune is immediate and persisted; wait for it to land.
    await page.waitForFunction(() => {
      try {
        const saved = JSON.parse(window.localStorage.getItem('td_gear_closet') || 'null');
        return Array.isArray(saved) && saved.length === 0;
      } catch (_) { return false; }
    }, null, { timeout: 20_000 });

    // Then wait for the SERVER half. The prune is synchronous and the request
    // is not, so asserting immediately would race the very call this spec is
    // about — the same read-after-write shape the fix removes.
    await page.waitForFunction(async () => {
      const res = await fetch('/api/e2e/gear-state');
      const state = await res.json();
      return Array.isArray(state.items) && state.items.length === 0;
    }, null, { timeout: 20_000 });

    const afterDelete = await (await request.get('/api/e2e/gear-state')).json();
    expect(afterDelete.items.length, 'the server store is empty').toBe(0);

    const batchCalls = afterDelete.rpcCalls.filter(([m]) => m === 'bulkModifyGearLibraryCsvServer');
    const perItemCalls = afterDelete.rpcCalls.filter(([m]) => m === 'deleteGearItemServer');
    expect(batchCalls.length, 'ONE batch call for the whole selection').toBe(1);
    expect(batchCalls[0][1].length, 'the batch carries every selected name').toBe(SEED);
    expect(batchCalls[0][2], "with the delete action").toBe('delete');
    expect(perItemCalls.length, 'no per-item delete fan-out — that is the race').toBe(0);

    // Reload: the closet must fetch and find nothing to resurrect.
    await page.reload({ waitUntil: 'domcontentloaded' });
    await expect(page.locator('#shell')).toBeVisible({ timeout: 30_000 });
    await mountCloset(page, 'e2e-gear-host-2', 0);

    const cardsAfterReload = await page.locator('#e2e-gear-host-2 .gc-card').count();
    expect(cardsAfterReload, 'no item comes back after the reload').toBe(0);
    const finalState = await (await request.get('/api/e2e/gear-state')).json();
    expect(finalState.items.length, 'and nothing was re-created on the server').toBe(0);
    expect(
      finalState.rpcCalls.filter(([m]) => m === 'deleteGearItemServer').length,
      'the reload must not fire per-item deletes either',
    ).toBe(0);
  });
});
