/**
 * e2e/gear-edit-destinations.spec.mjs — the Edit Pack dialog's destination
 * buttons hand off to a surface the user can leave again.
 * ============================================================================
 *
 * User report: tapping Gear Optimizer, Gear Closet or ✕ freezes the app.
 *
 * The dialog is a body-mounted overlay that inerts everything else and locks
 * scrolling. A destination button closes it through the controller and then
 * mounts a FULLSCREEN inspector panel (that is why the rail is covered
 * afterwards — expected, not the bug). What must hold is that the destination
 * is reachable, its own ✕ closes it, and the page underneath is interactive
 * again. ✕ alone is covered by gear-edit-close.spec.mjs; this spec drives the
 * destinations, which take a second path through the same teardown.
 *
 * THE DESTINATIONS ARE TWO DIFFERENT DOORS NOW. The dialog header keeps only
 * the Closet (the reports became stages of the flow strip), and the Optimizer
 * is reached from the pack card's own ⚙ — so the optimizer cases start on the
 * card rather than clicking a header button that no longer exists. Both doors
 * end in the same FULLSCREEN panel, which is what this file measures.
 */

import { test, expect } from '@playwright/test';

async function stripFirstRunOverlays(page) {
  await page.evaluate(() => {
    for (const sel of ['.shared-modal-overlay', '.modal-overlay', '.cta-spotlight']) {
      document.querySelectorAll(sel).forEach((el) => el.remove());
    }
  });
}

async function openEditPack(page, props) {
  await page.waitForFunction(() => typeof window.mountGearPackWidget === 'function'
    && typeof window.gearPackOpenEditModal === 'function', null, { timeout: 20000 });
  await page.evaluate((modalProps) => {
    let slot = document.getElementById('gp-dest-e2e-slot');
    if (!slot) {
      slot = document.createElement('div');
      slot.id = 'gp-dest-e2e-slot';
      document.body.appendChild(slot);
      window.mountGearPackWidget(slot, {});
    }
    window.gearPackOpenEditModal(slot, modalProps);
  }, props || {});
  await expect(page.locator('.gp-em [data-gp-em-close]')).toBeVisible({ timeout: 15000 });
}

/** A round trip through the page: hangs when the main thread is stuck. */
async function provesResponsive(page, label) {
  const answer = await Promise.race([
    page.evaluate(() => 1 + 1),
    new Promise((resolve) => setTimeout(() => resolve('timeout'), 8000)),
  ]);
  expect(answer, label + ' leaves the main thread able to evaluate').not.toBe('timeout');
}

async function openCard(page) {
  await page.waitForFunction(() => typeof window.mountGearPackWidget === 'function',
    null, { timeout: 20000 });
  await page.evaluate(() => {
    // The card's destination buttons are gated on plugin entitlement, which the
    // harness's demo user has no opinion on. These cases own the hand-off, not
    // the gate, so the plugins are enabled the way a subscribed account has them.
    window.globalIsPluginEnabled = function () { return true; };
    let slot = document.getElementById('gp-dest-e2e-slot');
    if (!slot) {
      slot = document.createElement('div');
      slot.id = 'gp-dest-e2e-slot';
      document.body.appendChild(slot);
      window.mountGearPackWidget(slot, {});
    }
  });
}

/** Open a destination the way the shipped UI offers it. */
async function openDestination(page, action, props) {
  if (action === 'closet') {
    await openEditPack(page, props);
    await page.locator('.gp-em [data-gp-em-act="closet"]').click();
    return;
  }
  await openCard(page);
  await page.evaluate(() => {
    const el = document.querySelector('#gp-dest-e2e-slot [data-gp-action="open-gear-optimizer"]');
    if (!el) throw new Error('no optimizer control on the pack card');
    el.click();
  });
}

const CASES = [
  { label: 'Gear Closet', action: 'closet', shape: 'card props', props: {} },
  { label: 'Gear Closet', action: 'closet', shape: 'AT props (confirm gate + compact)', props: { showConfirm: true, compact: true } },
  { label: 'Gear Optimizer', action: 'optimizer', shape: 'pack card ⚙', props: {} },
];

for (const { label, action, shape, props } of CASES) {
  test(label + ' opens a dismissible destination and releases the app — ' + shape, async ({ page }) => {
    test.setTimeout(120_000);
    const pageErrors = [];
    page.on('pageerror', (e) => pageErrors.push(String(e)));

    await page.goto('/', { waitUntil: 'domcontentloaded' });
    await stripFirstRunOverlays(page);
    await openDestination(page, action, props);

    // The gear dialog is gone (empty when this door was never the dialog);
    // the destination panel took over.
    await expect(page.locator('.gp-em'), 'the dialog must close before the destination opens')
      .toHaveCount(0, { timeout: 15000 });
    await expect(page.locator('#shell-inspector.inspector-open'), 'the destination mounts')
      .toHaveCount(1, { timeout: 15000 });
    expect(await page.evaluate(() => {
      const shell = document.getElementById('shell');
      return !!(shell && (shell.inert || shell.getAttribute('aria-hidden') === 'true'));
    }), 'the app root is not left inert behind the panel').toBe(false);

    await provesResponsive(page, label + ' open');

    // The destination's own ✕ must give the app back.
    const close = page.locator('#shell-inspector button[aria-label="Close"], #shell-inspector [data-inspector-close], #shell-inspector .inspector-close').first();
    await expect(close, 'the destination has a close control').toBeVisible({ timeout: 10000 });
    await close.click({ timeout: 10000 });
    await expect(page.locator('#shell-inspector.inspector-open'), 'the panel closes')
      .toHaveCount(0, { timeout: 15000 });
    await provesResponsive(page, label + ' closed');

    const state = await page.evaluate(() => ({
      bodyOverflow: document.body.style.overflow || '',
      rootOverflow: document.documentElement.style.overflow || '',
    }));
    expect(['', 'visible'], 'body scroll lock must be released').toContain(state.bodyOverflow);
    expect(['', 'visible'], 'root scroll lock must be released').toContain(state.rootOverflow);

    // And a real pointer press on the rail lands again.
    const railTab = page.locator('.rail-tab').first();
    await expect(railTab).toBeVisible();
    await railTab.click({ timeout: 10000 });

    expect(pageErrors, 'no page errors during the handoff').toEqual([]);
  });
}
