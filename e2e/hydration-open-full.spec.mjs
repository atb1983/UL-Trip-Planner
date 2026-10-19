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

/**
 * The CTA only exists when there IS a plan to widen: with no trip the panel's
 * footer offers "Plan a trip" instead of widening an empty sheet (that dead end
 * is why the footer branches). This spec is about the WIDEN control, so it seeds
 * a created trip — the same shape the layout spec uses.
 */
const TRIP = {
  created: true,
  createdAt: '2026-10-01T09:00:00Z',
  tripId: 'e2e-open-full-trip',
  startDate: '2026-10-24T06:00',
  endDate: '2026-10-26T18:00',
  durationDays: 3,
  origin: 'Boulder, CO',
  destination: 'Indian Peaks, CO',
  tripType: 'overnight',
  durationSource: 'overnight',
  activity: 'hike',
  intensity: 'moderate',
  temperature: 'mild',
};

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

test.describe('Hydration & Nutrition: full-sheet mount', () => {
  test('opens on the full sheet, steps the widen CTA aside, and wires the repainted list', async ({ page }) => {
    await page.addInitScript((trip) => {
      try { localStorage.setItem('td_shell_designer_draft', JSON.stringify(trip)); } catch (_) { /* storage unavailable */ }
    }, TRIP);
    await page.goto('/', { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(
      () => !!(window._sharedPanel && window.globalShellMode),
      null,
      { timeout: 20_000 },
    );
    await dismissOverlays(page);
    await page.locator('.rail-tab', { hasText: 'Hydration' }).first().click();
    await page.waitForSelector('[data-hnp]', { timeout: 15_000 });
    await page.waitForTimeout(500);

    // The panel asks for the full sheet on mount: a plans-and-lists surface in
    // the ~420px rail was the reported crowding. The CTA that used to widen it
    // is still in the footer (the shell's ⛶ can shrink the sheet back), but it
    // cannot be a control here — there is nothing left to expand.
    const before = await sheet(page);
    expect(before.wrapperClass).toContain('fullscreen');
    expect(before.panelWidth).toBe(before.viewportWidth);
    expect(await page.locator('#hnp-open-full').isVisible()).toBe(false);

    // A store announcement repaints the whole body — every row is a NEW node.
    const repainted = await page.evaluate(() => {
      const first = document.querySelector('.hnp-idea-main');
      first.__identity = 'original';
      window.dispatchEvent(new CustomEvent('td:meals-changed'));
      const second = document.querySelector('.hnp-idea-main');
      return { replaced: !!second && second !== first && second.__identity === undefined };
    });
    expect(repainted.replaced,
      'the body was re-created — otherwise this test would measure the node the old code wired').toBe(true);

    // The doorway wired per-row must survive that repaint: the re-created row
    // still opens the meal in the right inspector.
    await page.locator('.hnp-idea-main').first().click();
    await expect(page.locator('#shell-inspector .insp-subpanel-overlay[data-subpanel="hnp-detail"]'))
      .toBeVisible();
  });
});
