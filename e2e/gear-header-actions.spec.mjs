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

test('header cluster keeps only the two destination shortcuts', async ({ page }) => {
  test.setTimeout(90_000);
  const pageErrors = [];
  page.on('pageerror', (e) => pageErrors.push(String(e)));

  await page.goto('/', { waitUntil: 'domcontentloaded' });
  await stripFirstRunOverlays(page);
  await openEditPack(page);

  // Real DOM shape: the two DESTINATIONS only — How to Pack and Summary are
  // stages of the pack flow strip now, not header reports.
  const shape = await page.evaluate(() => {
    const head = document.querySelector('.gp-em-head-actions');
    if (!head) return null;
    const btns = Array.from(head.querySelectorAll('[data-gp-em-act]'))
      .map((b) => b.getAttribute('data-gp-em-act'));
    return { btns, seps: head.querySelectorAll('.gp-em-head-sep').length };
  });
  expect(shape, 'the header action cluster must render').not.toBeNull();
  expect(shape.btns).toEqual(['closet', 'optimizer']);
  expect(shape.seps, 'no separator — there is only one pair left').toBe(0);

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

test('Gear Optimizer button closes the dialog and mounts the optimizer panel fullscreen', async ({ page }) => {
  test.setTimeout(90_000);
  const pageErrors = [];
  page.on('pageerror', (e) => pageErrors.push(String(e)));

  await page.goto('/', { waitUntil: 'domcontentloaded' });
  await stripFirstRunOverlays(page);
  await openEditPack(page);

  await page.evaluate(() => {
    window.__hdrCalls = [];
    const insp = window.globalRightInspector || (window.globalRightInspector = {});
    insp.mountPanel = function (id, args, opts) {
      window.__hdrCalls.push({ id, fullscreen: !!(opts && opts.fullscreen) });
      return true;
    };
  });

  await page.locator('.gp-em [data-gp-em-act="optimizer"]').click();

  await expect(page.locator('.gp-em'), 'the dialog must close before the destination mounts')
    .toHaveCount(0, { timeout: 10000 });

  const calls = await page.evaluate(() => window.__hdrCalls);
  expect(calls.length, 'mountPanel must be called').toBeGreaterThan(0);
  expect(calls[0].id, 'the optimizer routes to the gear-optimizer panel').toBe('gear-optimizer');
  expect(calls[0].fullscreen, 'the panel mounts fullscreen').toBe(true);

  expect(pageErrors, 'no page errors while routing to the optimizer').toEqual([]);
});
