/**
 * e2e/hydration-open-full.spec.mjs — "Open full planner" must still work after
 * the planner repaints itself
 * ==========================================================================
 *
 * WHY THIS LIVES IN THE BROWSER SUITE
 * -----------------------------------
 * The CTA was wired to the button NODE once, in `mount()`. The panel rebuilds
 * its whole body on every refresh (`root.innerHTML = _bodyHtml(...)`), so the
 * wired node was discarded and the re-created button was inert — the button
 * "worked" only until the user's first meal pick. No unit suite could see that
 * split: the build, the wiring, and the repaint all pass on their own.
 *
 * What this measures, in order:
 *   1. the sheet starts narrow and NOT fullscreen,
 *   2. a store announcement repaints the panel (the button node is replaced —
 *      asserted by identity, so the test cannot pass against the old node),
 *   3. pressing the CTA still expands the sheet to the viewport width.
 *
 * The repaint is triggered through the panel's own listener contract
 * (`td:meals-changed`), the same event its meal-picking writes announce.
 */

import { test, expect } from '@playwright/test';

/** The harness's boot chrome (onboarding, RPC diagnostics) blocks pointer input. */
async function dismissOverlays(page) {
  await page.evaluate(() => {
    document.querySelectorAll('.shared-modal-overlay, .modal-overlay, .cta-spotlight')
      .forEach((el) => el.remove());
    const loader = document.getElementById('loader');
    if (loader) loader.classList.add('hidden');
  });
}

const sheet = (page) => page.evaluate(() => {
  const wrapper = document.querySelector('.rail-sheet-wrapper');
  const panel = wrapper ? wrapper.querySelector('.rail-sheet-panel') : null;
  const rect = panel ? panel.getBoundingClientRect() : null;
  return {
    wrapperClass: wrapper ? String(wrapper.className) : null,
    panelWidth: rect ? Math.round(rect.width) : null,
    viewportWidth: window.innerWidth,
  };
});

test.describe('Hydration & Nutrition: Open full planner', () => {
  test('expands the sheet, and keeps working after the panel repaints', async ({ page }) => {
    await page.goto('/', { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(
      () => !!(window._sharedPanel && window.globalShellMode),
      null,
      { timeout: 20_000 },
    );
    await dismissOverlays(page);
    await page.locator('.rail-tab', { hasText: 'Hydration' }).first().click();
    await page.waitForSelector('#hnp-open-full', { timeout: 15_000 });
    await page.waitForTimeout(400);

    const before = await sheet(page);
    expect(before.wrapperClass).not.toContain('fullscreen');
    expect(before.panelWidth).toBeLessThan(before.viewportWidth - 100);

    // The panel repaints its body on a store announcement; the CTA is rebuilt.
    const repainted = await page.evaluate(() => {
      const first = document.getElementById('hnp-open-full');
      first.__identity = 'original';
      window.dispatchEvent(new CustomEvent('td:meals-changed'));
      const second = document.getElementById('hnp-open-full');
      return {
        replaced: !!second && second !== first && second.__identity === undefined,
        stillThere: !!second,
      };
    });
    expect(repainted.stillThere).toBe(true);
    expect(repainted.replaced,
      'the body was re-created — otherwise this test would measure the node the old code wired').toBe(true);

    await page.locator('#hnp-open-full').click();

    await expect.poll(async () => (await sheet(page)).wrapperClass, { timeout: 5_000 })
      .toContain('fullscreen');
    const after = await sheet(page);
    expect(after.panelWidth).toBe(after.viewportWidth);
  });
});
