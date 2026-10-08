/**
 * e2e/gear-ghost-add-closet.spec.mjs — real-browser coverage for the
 * "Not in your gear closet" modal's + Add to Closet action.
 * ============================================================================
 *
 * WHY THIS LIVES IN THE BROWSER SUITE
 * ------------------------------------
 * The modal is teleported to <body>, so the pack card's delegated click
 * handler cannot see its buttons — the widget must bind its own handler on the
 * overlay. Only a real browser can prove the click chain (hit-testing,
 * listener binding on a body-teleported node, the shared-modal hand-off), and
 * the second half of the contract is temporal: after the save the modal is
 * re-opened with ✓ Saved, and a later advisory repaint used to close it again
 * within the same millisecond — the checkmark the user asked for never stayed
 * on screen. User report: "+ Add to Closet does nothing, and the row is never
 * marked Saved."
 *
 * Flow under test (Edit Pack modal → side-column advisory → View all):
 *   1. + Add to Closet opens the prefilled create dialog (name/cat/weight).
 *   2. Saving writes the closet through addGearItemServer.
 *   3. The row comes back as ✓ Saved IN PLACE of the add button, and stays.
 *
 * The harness has no RPC backend, so the closet WRITE is stubbed in-page —
 * everything else is the shipped build served from public/.
 */

import { test, expect } from '@playwright/test';

/** Strip first-run chrome (onboarding/spotlight) that is harness fixture. */
async function stripFirstRunOverlays(page) {
  await page.evaluate(() => {
    for (const sel of ['.shared-modal-overlay', '.modal-overlay', '.cta-spotlight']) {
      document.querySelectorAll(sel).forEach((el) => el.remove());
    }
  });
}

/** Seed a ghost-packed item, stub the dialog bridge + the closet WRITE. */
async function seedGhost(page) {
  await page.evaluate(() => {
    localStorage.setItem('td_gear_checklist', JSON.stringify({ 'Daypack 20–25 L': true }));
    localStorage.setItem('td_gear_packed_missing', JSON.stringify({ 'Daypack 20–25 L': { cat: 'Backpack', wt: 450 } }));
    window.__ghostAdd = {
      opened: [],
      rpc: [],
      bridgeMissing: typeof window.globalShowAddGearModalWithPrefilledItem !== 'function',
    };
    const orig = window.globalShowAddGearModalWithPrefilledItem;
    if (typeof orig === 'function') {
      window.globalShowAddGearModalWithPrefilledItem = function (p, cb) {
        window.__ghostAdd.opened.push(p);
        return orig.call(this, p, cb);
      };
    }
    if (window.API && typeof window.API.rpc === 'function') {
      const realRpc = window.API.rpc.bind(window.API);
      window.API.rpc = function (method, ...args) {
        window.__ghostAdd.rpc.push(method);
        if (method === 'addGearItemServer' || method === 'editGearItemServer') {
          return Promise.resolve({ ok: true, success: true });
        }
        return realRpc(method, ...args);
      };
    }
  });
}

test('ghost modal + Add to Closet creates the item and marks it ✓ Saved', async ({ page }) => {
  test.setTimeout(90_000);
  const pageErrors = [];
  page.on('pageerror', (e) => pageErrors.push(String(e)));

  await page.goto('/', { waitUntil: 'domcontentloaded' });
  await stripFirstRunOverlays(page);
  await page.waitForFunction(() => typeof window.mountGearPackWidget === 'function', null, { timeout: 20000 });
  await seedGhost(page);

  await page.evaluate(() => {
    // Interactive card (the surface that captures the module's card handler).
    const slot = document.createElement('div');
    slot.id = 'gp-e2e-slot';
    document.body.appendChild(slot);
    try { window.mountGearPackWidget(slot, {}); } catch (e) { window.__ghostAdd.mountError = String(e); }
    // Summary card (dashboard/secondary-grid path: returns BEFORE the card
    // handler wiring) when the interactive card offers no Edit Pack opener.
    if (!slot.querySelector('[data-gp-action="edit-pack"]')) {
      const slot2 = document.createElement('div');
      slot2.id = 'gp-e2e-slot-summary';
      document.body.appendChild(slot2);
      try { window.mountGearPackWidget(slot2, { mode: 'summary' }); } catch (e) { window.__ghostAdd.mount2Error = String(e); }
    }
    window.__ghostAdd.editBtns = document.querySelectorAll('[data-gp-action="edit-pack"]').length;
  });

  const editBtn = page.locator('[data-gp-action="edit-pack"]:visible').first();
  await expect(editBtn, 'a gear surface must offer Edit Pack').toBeVisible({ timeout: 10000 });
  await stripFirstRunOverlays(page);
  // Opening the modal is plumbing (the scratch slots sit outside #shell, so a
  // real pointer click can be intercepted by shell chrome) — dispatch directly.
  await editBtn.dispatchEvent('click');

  const viewBtn = page.locator('.gp-em [data-gp-ghost-view]');
  await expect(viewBtn, 'the Edit Pack advisory must offer View all for a ghost-packed item').toBeVisible({ timeout: 15000 });
  await viewBtn.click({ timeout: 5000 }).catch(async () => { await viewBtn.dispatchEvent('click'); });

  const addBtn = page.locator('.gw-ghost-overlay .gw-ghost-item-act');
  await expect(addBtn, 'the ghost modal must render the add action').toBeVisible({ timeout: 5000 });

  // Real pointer click — hit-tested by the browser, exactly like the user's.
  await addBtn.click();
  await page.waitForTimeout(500);

  const launched = await page.evaluate(() => ({
    opened: window.__ghostAdd.opened,
    bridgeMissing: window.__ghostAdd.bridgeMissing,
    dialogOpen: !!document.querySelector('.shared-modal-overlay[data-open="true"], #gear-edit-modal-overlay'),
  }));
  expect(launched.bridgeMissing, 'the Add Gear dialog bridge must be loaded').toBe(false);
  expect(launched.opened.length, 'clicking + Add to Closet must launch the prefilled create dialog').toBe(1);
  expect(launched.opened[0].name, 'the dialog opens prefilled with the ghost name').toBe('Daypack 20–25 L');
  expect(launched.opened[0].category).toBe('Backpack');
  expect(launched.dialogOpen, 'the create dialog must actually be on screen').toBe(true);

  // ── Save it: the row must come back as ✓ Saved, and STAY that way ───────
  // Watch the overlay's lifecycle: the regression was add→remove 1ms apart
  // (re-opened by the save callback, killed by the next advisory repaint).
  await page.evaluate(() => {
    window.__ghostAdd.seq = [];
    new MutationObserver((muts) => {
      const mark = (kind, node) => {
        if (node && node.nodeType === 1 && node.classList && node.classList.contains('gw-ghost-overlay')) {
          window.__ghostAdd.seq.push(kind);
        }
      };
      for (const m of muts) {
        m.addedNodes && Array.from(m.addedNodes).forEach((n) => mark('add', n));
        m.removedNodes && Array.from(m.removedNodes).forEach((n) => mark('remove', n));
      }
    }).observe(document.body, { childList: true });
  });

  const saveBtn = page.locator('#edit-gear-save-btn');
  await expect(saveBtn, 'the prefilled create dialog must show its save button').toBeVisible({ timeout: 10000 });
  await saveBtn.click({ timeout: 10000 }).catch(async () => { await saveBtn.dispatchEvent('click'); });
  // Long enough for the post-save repaint cascade that used to close the modal.
  await page.waitForTimeout(3000);

  const after = await page.evaluate(() => ({
    rpc: window.__ghostAdd.rpc.slice(),
    overlayOpen: !!document.querySelector('.gw-ghost-overlay'),
    saved: document.querySelectorAll('.gw-ghost-overlay .gw-ghost-item-saved').length,
    addBtns: document.querySelectorAll('.gw-ghost-overlay .gw-ghost-item-act').length,
    savedText: (document.querySelector('.gw-ghost-overlay .gw-ghost-item-saved') || {}).textContent || '',
    seq: window.__ghostAdd.seq.join(','),
  }));
  console.log('[ghost-add] after save:', JSON.stringify(after), 'pageErrors:', JSON.stringify(pageErrors));

  expect(after.rpc, 'the closet write must go through addGearItemServer').toContain('addGearItemServer');
  expect(after.overlayOpen, 'the confirmation modal must still be open after the post-save repaint').toBe(true);
  expect(after.saved, 'the saved row is listed').toBe(1);
  expect(after.addBtns, 'the add action is replaced by the saved status').toBe(0);
  expect(after.savedText).toContain('✓');
  expect(pageErrors, 'no uncaught page errors during the flow').toEqual([]);
});

/**
 * Weakest-binding variant: on the dashboard / secondary grid the pack mounts
 * as the read-only summary card, which returns BEFORE the interactive card's
 * handler wiring. If neither that card nor the Edit Pack modal's own canvas
 * captures the handler, the teleported modal binds nothing and the button is
 * dead — this test fails in that world.
 */
test('ghost add works on a summary-only surface (no interactive card)', async ({ page }) => {
  test.setTimeout(90_000);
  const pageErrors = [];
  page.on('pageerror', (e) => pageErrors.push(String(e)));

  await page.goto('/', { waitUntil: 'domcontentloaded' });
  await stripFirstRunOverlays(page);
  await page.waitForFunction(() => typeof window.mountGearPackWidget === 'function', null, { timeout: 20000 });
  await seedGhost(page);

  await page.evaluate(() => {
    const slot = document.createElement('div');
    slot.id = 'gp-e2e-summary-only';
    document.body.appendChild(slot);
    try { window.mountGearPackWidget(slot, { mode: 'summary' }); } catch (e) { window.__ghostAdd.mountError = String(e); }
    window.__ghostAdd.editBtns = document.querySelectorAll('[data-gp-action="edit-pack"]').length;
  });

  const editBtn = page.locator('[data-gp-action="edit-pack"]:visible').first();
  await expect(editBtn, 'the summary card must offer Edit Pack').toBeVisible({ timeout: 10000 });
  await editBtn.dispatchEvent('click');

  const viewBtn = page.locator('.gp-em [data-gp-ghost-view]');
  await expect(viewBtn, 'the Edit Pack advisory must offer View all').toBeVisible({ timeout: 15000 });
  await viewBtn.click({ timeout: 5000 }).catch(async () => { await viewBtn.dispatchEvent('click'); });

  const addBtn = page.locator('.gw-ghost-overlay .gw-ghost-item-act');
  await expect(addBtn, 'the ghost modal must render the add action').toBeVisible({ timeout: 5000 });
  await addBtn.click({ timeout: 8000 });
  await page.waitForTimeout(500);

  const state = await page.evaluate(() => ({
    opened: window.__ghostAdd.opened,
    editBtns: window.__ghostAdd.editBtns,
    mountError: window.__ghostAdd.mountError || null,
    dialogOpen: !!document.querySelector('.shared-modal-overlay[data-open="true"], #gear-edit-modal-overlay'),
  }));
  console.log('[ghost-add] summary-only:', JSON.stringify(state), 'pageErrors:', JSON.stringify(pageErrors));

  expect(state.editBtns, 'the summary card is the surface under test').toBeGreaterThan(0);
  expect(state.opened.length, 'a summary-only surface must still launch the create dialog').toBe(1);
  expect(state.opened[0].name).toBe('Daypack 20–25 L');
});
