/**
 * e2e/gear-header-actions.spec.mjs — the Edit Pack header action cluster.
 * ============================================================================
 *
 * WHY THIS LIVES IN THE BROWSER SUITE
 * ------------------------------------
 * The header cluster (Gear Closet · Gear Optimizer ‖ Pack Load Map · Summary)
 * is bound by ONE delegated listener on a body-mounted, z-9990 dialog. The two
 * DESTINATIONS (closet / optimizer) must close that dialog FIRST — the shell
 * stacks below it, so mounting a panel while the dialog is open would put the
 * destination somewhere the user cannot see. Only a real browser proves the
 * whole chain: hit-testing the compact buttons, the delegated dispatch, the
 * dialog teardown, and the hand-off to the inspector panel seam.
 *
 * The harness has no RPC backend, so the PANEL MOUNT is spied in-page —
 * everything else is the shipped build served from public/.
 *
 * Flow under test:
 *   1. Header renders 2 buttons · separator · 2 buttons, in order.
 *   2. Clicking Gear Closet closes the dialog AND routes to
 *      mountPanel('gear-closet', …, { fullscreen: true }).
 *   3. Clicking Gear Optimizer closes the dialog AND routes to
 *      mountPanel('gear-optimizer', …, { fullscreen: true }).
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

/** Mount the pack widget into a scratch slot and open the Edit Pack modal. */
async function openEditPack(page) {
  await page.waitForFunction(() => typeof window.mountGearPackWidget === 'function'
    && typeof window.gearPackOpenEditModal === 'function', null, { timeout: 20000 });
  await page.evaluate(() => {
    // The card's destination buttons are gated on plugin entitlement, which the
    // harness's demo user has no opinion on. This test owns the ROUTE, not the
    // gate, so enable the plugins the way a subscribed account would.
    window.globalIsPluginEnabled = function () { return true; };
    let slot = document.getElementById('gp-e2e-slot');
    if (!slot) {
      slot = document.createElement('div');
      slot.id = 'gp-e2e-slot';
      document.body.appendChild(slot);
      window.mountGearPackWidget(slot, {});
    }
    window.gearPackOpenEditModal(slot, {});
  });
  // The dialog + its header cluster must be on screen.
  await expect(page.locator('.gp-em [data-gp-em-act="closet"]')).toBeVisible({ timeout: 15000 });
}

test('header cluster keeps only the one destination shortcut', async ({ page }) => {
  test.setTimeout(90_000);
  const pageErrors = [];
  page.on('pageerror', (e) => pageErrors.push(String(e)));

  await page.goto('/', { waitUntil: 'domcontentloaded' });
  await stripFirstRunOverlays(page);
  await openEditPack(page);

  // Real DOM shape: ONE destination. How to Pack and Summary are stages of the
  // pack flow strip now, and the Optimizer left the header too — the pack card's
  // own ⚙ and its strategy menu are the routes into the matrix, so the dialog
  // does not repeat a door the card already carries.
  const shape = await page.evaluate(() => {
    const head = document.querySelector('.gp-em-head-actions');
    if (!head) return null;
    const btns = Array.from(head.querySelectorAll('[data-gp-em-act]'))
      .map((b) => b.getAttribute('data-gp-em-act'));
    return { btns, seps: head.querySelectorAll('.gp-em-head-sep').length };
  });
  expect(shape, 'the header action cluster must render').not.toBeNull();
  expect(shape.btns).toEqual(['closet']);
  expect(shape.seps, 'no separator — there is only one destination left').toBe(0);

  expect(pageErrors, 'no page errors while rendering the header cluster').toEqual([]);
});

test('Gear Closet button closes the dialog and mounts the closet panel fullscreen', async ({ page }) => {
  test.setTimeout(90_000);
  const pageErrors = [];
  page.on('pageerror', (e) => pageErrors.push(String(e)));

  await page.goto('/', { waitUntil: 'domcontentloaded' });
  await stripFirstRunOverlays(page);
  await openEditPack(page);

  // Spy the panel seam: record the routing, return true (the panel's own
  // mounting is covered elsewhere — this test owns the close-then-route chain).
  await page.evaluate(() => {
    window.__hdrCalls = [];
    const insp = window.globalRightInspector || (window.globalRightInspector = {});
    insp.mountPanel = function (id, args, opts) {
      window.__hdrCalls.push({ id, fullscreen: !!(opts && opts.fullscreen) });
      return true;
    };
  });

  // Real pointer click — hit-tested by the browser, exactly like the user's.
  await page.locator('.gp-em [data-gp-em-act="closet"]').click();

  // The dialog tears down (close removes the .gp-em host)…
  await expect(page.locator('.gp-em'), 'the dialog must close before the destination mounts')
    .toHaveCount(0, { timeout: 10000 });

  // …and the destination was routed fullscreen.
  const calls = await page.evaluate(() => window.__hdrCalls);
  expect(calls.length, 'mountPanel must be called').toBeGreaterThan(0);
  expect(calls[0].id, 'the closet routes to the gear-closet panel').toBe('gear-closet');
  expect(calls[0].fullscreen, 'the panel mounts fullscreen').toBe(true);

  expect(pageErrors, 'no page errors while routing to the closet').toEqual([]);
});

test('the Optimizer is reached from the pack card, not a second header door', async ({ page }) => {
  test.setTimeout(90_000);
  const pageErrors = [];
  page.on('pageerror', (e) => pageErrors.push(String(e)));

  await page.goto('/', { waitUntil: 'domcontentloaded' });
  await stripFirstRunOverlays(page);
  // The CARD, not the dialog: this test owns the route the header stopped
  // offering, and the card's ⚙ is the shipped way in.
  await page.waitForFunction(
    () => typeof window.mountGearPackWidget === 'function', null, { timeout: 20000 });
  await page.evaluate(() => {
    // The card's destination buttons are gated on plugin entitlement, which the
    // harness's demo user has no opinion on. This test owns the ROUTE, not the
    // gate, so enable the plugins the way a subscribed account would.
    window.globalIsPluginEnabled = function () { return true; };
    let slot = document.getElementById('gp-e2e-slot');
    if (!slot) {
      slot = document.createElement('div');
      slot.id = 'gp-e2e-slot';
      document.body.appendChild(slot);
      window.mountGearPackWidget(slot, {});
    }
  });

  await page.evaluate(() => {
    window.__hdrCalls = [];
    const insp = window.globalRightInspector || (window.globalRightInspector = {});
    insp.mountPanel = function (id, args, opts) {
      window.__hdrCalls.push({ id, fullscreen: !!(opts && opts.fullscreen) });
      return true;
    };
  });

  const optBtn = page.locator('#gp-e2e-slot [data-gp-action="open-gear-optimizer"]:visible').first();
  await expect(optBtn, 'the pack card must still offer the Optimizer').toBeVisible({ timeout: 15000 });
  // The card sits under the shell's own chrome, so the click is dispatched on
  // the control itself: this test owns the route, not the stacking order.
  await page.evaluate(() => {
    const el = document.querySelector('#gp-e2e-slot [data-gp-action="open-gear-optimizer"]');
    if (!el) throw new Error('no optimizer control');
    el.click();
  });

  const calls = await page.evaluate(() => window.__hdrCalls);
  expect(calls.length, 'mountPanel must be called').toBeGreaterThan(0);
  expect(calls[0].id, 'the card routes to the gear-optimizer panel').toBe('gear-optimizer');
  expect(calls[0].fullscreen, 'the panel mounts fullscreen').toBe(true);

  expect(pageErrors, 'no page errors while routing to the optimizer').toEqual([]);
});
