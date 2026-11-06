/**
 * e2e/gear-confirm-freeze.spec.mjs — the Edit Pack dialog's Confirm CTA must
 * finish, close the dialog and leave the page interactive.
 * ============================================================================
 *
 * User report: "it also freezes when tapping here" with the markup of the
 * dialog footer's `Confirm gear packed (0/14)` button. The press runs
 * `globalFinishPacking`, which repaints the trip UI and closes the gear tool
 * panel; then the dialog closes through its own controller. If any step throws
 * or re-enters while the overlay has the page inert, the dialog stays up with a
 * dead main thread — which reads as a freeze.
 *
 * A DOM test can see that the controller was asked to close; only the browser
 * can prove the press actually returns and the shell answers the next click.
 */

import { test, expect } from '@playwright/test';

async function stripFirstRunOverlays(page) {
  await page.evaluate(() => {
    for (const sel of ['.shared-modal-overlay', '.modal-overlay', '.cta-spotlight']) {
      document.querySelectorAll(sel).forEach((el) => el.remove());
    }
  });
}

async function openEditPack(page) {
  await page.waitForFunction(() => typeof window.mountGearPackWidget === 'function'
    && typeof window.gearPackOpenEditModal === 'function', null, { timeout: 20000 });
  // The REAL surface: `globalFinishPacking` repaints the trip UI, which
  // force-remounts `#slot-gearpack-at`. A scratch body slot skips that re-mount
  // entirely, which is why the confirm path looked clean there.
  await page.evaluate(() => {
    const canvas = document.getElementById('shell-canvas');
    if (!canvas) throw new Error('the shell canvas is missing');
    let slot = document.getElementById('slot-gearpack-at');
    if (!slot) {
      slot = document.createElement('div');
      slot.id = 'slot-gearpack-at';
      canvas.appendChild(slot);
    }
    window.mountGearPackWidget(slot, { showConfirm: true });
    window.gearPackOpenEditModal(slot, {});
  });
  await expect(page.locator('.gp-em .gp-em-foot [data-gw-confirm]')).toBeVisible({ timeout: 15000 });
}

test('Confirm gear packed closes the dialog and leaves the page interactive', async ({ page }) => {
  test.setTimeout(120_000);
  const pageErrors = [];
  page.on('pageerror', (e) => pageErrors.push(String(e)));

  await page.goto('/', { waitUntil: 'domcontentloaded' });
  await stripFirstRunOverlays(page);
  await openEditPack(page);

  // A real pointer press, hit-tested by the browser.
  const confirm = page.locator('.gp-em .gp-em-foot [data-gw-confirm]');
  await confirm.click({ timeout: 15000 });

  // The press must RETURN: the dialog closes instead of leaving an inert
  // overlay over a stuck page.
  await expect(page.locator('.gp-em'), 'the dialog must close after confirming').toHaveCount(0, { timeout: 15000 });

  const released = await page.evaluate(() => {
    const shell = document.getElementById('shell');
    return {
      shellInert: !!(shell && shell.inert),
      bodyOverflow: document.body.style.overflow || '',
      rootOverflow: document.documentElement.style.overflow || '',
    };
  });
  expect(released.shellInert, 'the app root must not stay inert').toBe(false);
  expect(['', 'visible'], 'body scroll lock must be released').toContain(released.bodyOverflow);
  expect(['', 'visible'], 'root scroll lock must be released').toContain(released.rootOverflow);

  // And the shell still answers a real interaction.
  const railTab = page.locator('.rail-tab').first();
  await expect(railTab).toBeVisible();
  await railTab.click({ timeout: 10000 });

  expect(pageErrors, 'no page errors while confirming').toEqual([]);
});
