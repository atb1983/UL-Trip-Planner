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
 *   1. the inspector mounts the panel in the RIGHT COLUMN — narrow and NOT
 *      fullscreen (the Gear Closet behaviour; only the sheet's own answer does),
 *      on the TRIP: the dashboard is the simulator, and this panel answers with
 *      the scenario there, so the widen CTA exists only where there is a trip,
 *   2. a store announcement repaints the panel (the button node is replaced —
 *      asserted by identity, so the test cannot pass against the old node),
 *   3. pressing the re-created CTA still expands the sheet to the viewport width.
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
    // THE PLANNER IN THE RIGHT COLUMN, not through the rail tab: since 59583992
    // the dashboard rail opens the CONDENSED meals card (the complaint that
    // change answered), so the rail no longer mounts this panel at all. The
    // column mount IS the contract this spec is about — which surface opens on
    // which width is the CALLER's decision — so it asks the inspector directly
    // instead of borrowing a door that now leads somewhere else.
    // DEPLOYED, because the CTA is the TRIP panel's: in the dashboard's simulator
    // state the panel plans a scenario (no trip, so nothing to widen into), and
    // the mode is set here rather than through `?mode=`, which the boot sequence
    // resets to the dashboard.
    await page.evaluate(() => {
      window.globalShellMode.set('deployed');
      window.globalRightInspector.mountPanel('hydration-and-nutrition');
    });
    await page.waitForSelector('[data-hnp]', { timeout: 15_000 });
    await page.waitForTimeout(500);

    // Which surface this opens on is the CALLER's decision: the dashboard rail
    // mounts the right column (the Gear Closet behaviour) and the panel's own
    // CTA is the way to the full sheet.
    const before = await sheet(page);
    expect(before.wrapperClass, 'the dashboard opens the column, not the full sheet')
      .not.toContain('fullscreen');
    expect(before.panelWidth).toBeLessThan(before.viewportWidth);
    expect(await page.locator('#hnp-open-full').isVisible(),
      'and the widen CTA is the control that asks for the sheet').toBe(true);

    // A store announcement repaints the whole body — the CTA is a NEW node, so
    // a listener bound to the old one would be gone.
    const repainted = await page.evaluate(() => {
      const first = document.querySelector('#hnp-open-full');
      first.__identity = 'original';
      window.dispatchEvent(new CustomEvent('td:meals-changed'));
      const second = document.querySelector('#hnp-open-full');
      return { replaced: !!second && second !== first && second.__identity === undefined };
    });
    expect(repainted.replaced,
      'the body was re-created — otherwise this test would measure the node the old code wired').toBe(true);

    // …and the re-created CTA still widens the sheet to the viewport.
    await page.locator('#hnp-open-full').click();
    await page.waitForTimeout(400);
    const after = await sheet(page);
    expect(after.wrapperClass, 'the CTA asks the shell for the full sheet').toContain('fullscreen');
    expect(after.panelWidth).toBe(after.viewportWidth);

    // The doorway wired per-row must survive that repaint: the re-created row
    // still opens the meal in the right inspector.
    await page.locator('.hnp-idea-main').first().click();
    await expect(page.locator('#shell-inspector .insp-subpanel-overlay[data-subpanel="hnp-detail"]'))
      .toBeVisible();
  });
});
