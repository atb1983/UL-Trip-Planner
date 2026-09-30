/**
 * favourites-delete-pending.spec.mjs — the favourite delete the cloud never heard.
 *
 * The gear closet's report ("we delete locally but not on the server … I
 * restart and I see them again") has the same shape here, one layer up: a
 * favourite is pruned locally and its delete request fails, so the row stays
 * on the server while the panel's copy is gone. Two halves of the panel's
 * contract were missing and this spec drives the REAL app through both:
 *
 *   1. THE READ FILTER. The next mount/refresh asks `getFavouritePlaces` and
 *      the answer still carries the row. Before the fix it was applied
 *      unfiltered and the deleted favourite came straight back — the panel's
 *      own status line was the only hint that a delete was still owed.
 *      `_withoutPendingDeletes` hides exactly the ids with a pending delete.
 *   2. THE BOOT DRAIN. `_retrySync` used to run only from the window's `online`
 *      event, so a failure that happened while the browser WAS online had no
 *      event to wait for. Mounting now attempts the queue once, so a reload
 *      drains it.
 *
 * The journey: force the delete to fail → select + delete one favourite → the
 * row leaves the panel but the server keeps it and the pending record is on
 * disk → reload → the panel paints the other two and NOT the deleted one,
 * while the server still has all three → allow deletes again and reload → the
 * boot drain lands the queued delete (the server drops to two and the pending
 * record clears) → a final reload shows two with nothing hidden.
 */

import { test, expect } from '@playwright/test';

const HOST = 'e2e-fav-host';

const readPending = (page) => page.evaluate(() => {
  try {
    const parsed = JSON.parse(window.localStorage.getItem('td_fav_pending_sync') || 'null');
    return Array.isArray(parsed) ? parsed : [];
  } catch (_) { return []; }
});

// The GRID container is the 1:1 list of favourites — the panel renders both
// the condensed and the full layouts, and a table view beside the grid, so a
// panel-wide `.fav-v2-card-chk` count double-counts.
const paintedIds = (page) => page.evaluate((id) => {
  const host = document.getElementById(id);
  if (!host) return [];
  return Array.from(host.querySelectorAll('#fav-grid-container .fav-v2-card-chk'))
    .map((chk) => chk.getAttribute('data-chk-id'))
    .filter(Boolean);
}, HOST);

const fetchCount = async (request) => {
  const state = await (await request.get('/api/e2e/fav-state')).json();
  return state.rpcCalls.filter(([m]) => m === 'getFavouritePlaces').length;
};

const serverItems = async (request) => (await (await request.get('/api/e2e/fav-state')).json()).items;

/** Wait until the harness has answered one more `getFavouritePlaces`. */
async function waitForFetch(request, before) {
  await expect.poll(async () => fetchCount(request), { timeout: 20_000 }).toBeGreaterThan(before);
}

/** Mount the real panel into a test-owned host and wait for it to paint rows. */
async function mountFavourites(page) {
  await page.waitForFunction(() => typeof window.API === 'object' && typeof window.API.rpc === 'function', null, { timeout: 60_000 });
  await page.waitForFunction(() => !!window.FavouritesPanel, null, { timeout: 60_000 });
  await page.evaluate((id) => {
    const host = document.createElement('div');
    host.id = id;
    host.style.cssText = 'position:fixed;inset:0;overflow:auto;background:#0b1220;z-index:5;';
    document.body.appendChild(host);
    window.FavouritesPanel.mount(host, {});
  }, HOST);
  await expect.poll(() => paintedIds(page).then((ids) => ids.length), { timeout: 30_000 }).toBeGreaterThan(0);
}

test.describe('Favourites: a delete the cloud has not confirmed', () => {
  test('a reload does not paint the row back, and the queued delete lands on the next boot', async ({ page, request }) => {
    await request.post('/api/e2e/fav-reset');
    await request.post('/api/e2e/fav-fail-deletes', { data: { fail: true } });
    expect((await serverItems(request)).length, 'precondition: three favourites seeded').toBe(3);

    // ── 1. Delete one favourite while the server refuses the delete ───────
    await page.goto('/', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('#shell')).toBeVisible({ timeout: 30_000 });
    await mountFavourites(page);
    await expect.poll(() => paintedIds(page).then((ids) => ids.length), { timeout: 30_000 }).toBe(3);

    await page.evaluate((hostId) => {
      // The panel reads the dialog helper at click time; auto-confirming it
      // keeps its own chrome (covered elsewhere) out of this journey.
      window.globalShowConfirmDialogV2 = (opts) => { if (opts && typeof opts.onConfirm === 'function') opts.onConfirm(); };
      const chk = document.querySelector('#' + hostId + ' #fav-grid-container .fav-v2-card-chk[data-chk-id="fav-e2e-1"]');
      if (chk) chk.click();
      const btn = document.querySelector('#' + hostId + ' #fav-bulk-delete');
      if (btn) btn.click();
    }, HOST);

    // The row leaves the panel immediately (optimistic), the delete is queued,
    // and the server still holds all three.
    await expect.poll(async () => (await readPending(page)).filter((c) => c.type === 'delete').length, { timeout: 15_000 }).toBe(1);
    await expect.poll(() => paintedIds(page).then((ids) => ids.length), { timeout: 15_000 }).toBe(2);
    expect((await serverItems(request)).length, 'the failed delete left the server row alone').toBe(3);

    // ── 2. Reload: the fetch answers with all three, the panel paints two ──
    const before = await fetchCount(request);
    await page.reload({ waitUntil: 'domcontentloaded' });
    await expect(page.locator('#shell')).toBeVisible({ timeout: 30_000 });
    await mountFavourites(page);
    await waitForFetch(request, before);
    await expect.poll(() => paintedIds(page).then((ids) => ids.sort().join(',')), { timeout: 15_000 }).toBe('fav-e2e-2,fav-e2e-3');
    expect((await serverItems(request)).length, 'the server still has the row the panel is hiding').toBe(3);

    // ── 3. Allow deletes again and reload: the boot drain lands the queue ──
    await request.post('/api/e2e/fav-fail-deletes', { data: { fail: false } });
    await page.reload({ waitUntil: 'domcontentloaded' });
    await expect(page.locator('#shell')).toBeVisible({ timeout: 30_000 });
    await mountFavourites(page);
    await expect.poll(async () => (await serverItems(request)).length, { timeout: 20_000 }).toBe(2);
    await expect.poll(async () => (await readPending(page)).length, { timeout: 15_000 }).toBe(0);

    // ── 4. Final reload: two rows, nothing hidden any more ────────────────
    await page.reload({ waitUntil: 'domcontentloaded' });
    await expect(page.locator('#shell')).toBeVisible({ timeout: 30_000 });
    await mountFavourites(page);
    await expect.poll(() => paintedIds(page).then((ids) => ids.sort().join(',')), { timeout: 15_000 }).toBe('fav-e2e-2,fav-e2e-3');
    expect((await readPending(page)).length, 'no outstanding change remains').toBe(0);
  });
});
