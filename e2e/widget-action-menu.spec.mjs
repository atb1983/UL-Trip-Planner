/**
 * e2e/widget-action-menu.spec.mjs — real-pointer regression for the ⋯ widget
 * action menu (PR-A12 browser suite).
 * ============================================================================
 *
 * WHY THIS LIVES IN THE BROWSER SUITE
 * ----------------------------------
 * The bug it guards is pure hit-testing and cannot be reproduced by a DOM or
 * unit test: while the ⋯ dropdown was open, `.widget .w-h:active { opacity }`
 * created a stacking context on the header row (the dropdown's containing
 * block), which trapped the dropdown's z-index and let the widget BODY paint
 * over it for the duration of the press. The browser then hit-tested the body
 * at mouseup, so the click never reached the menu item (the click event's
 * target became the widget card) and the card-tap handler opened the widget's
 * full panel instead — user report: "I cannot click the Collapse action".
 *
 * The test therefore uses REAL mouse events (page.mouse.*) rather than
 * element.click(), because only real events are hit-tested by the browser.
 */

import { test, expect } from '@playwright/test';

/** Slots exercised, in priority order. At least one must be present. */
const WIDGET_NAMES = ['TripDialer', 'Forecast'];

async function stripFirstRunOverlays(page) {
  // Onboarding / welcome overlays are first-run chrome (the harness has no
  // backend), not widget chrome — remove them so the grid is reachable.
  await page.evaluate(() => {
    for (const sel of ['.shared-modal-overlay', '.modal-overlay', '.cta-spotlight']) {
      document.querySelectorAll(sel).forEach((el) => el.remove());
    }
  });
}

test.describe('widget action menu (real pointer hit-testing)', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/', { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('[data-widget] .wam-trigger', { timeout: 20_000 });
    // Let the deferred mini-state / WAM re-apply passes settle.
    await page.waitForTimeout(2500);
    await stripFirstRunOverlays(page);

    // Record every request to open a widget's full panel: the action menu must
    // never trigger one.
    await page.evaluate(() => {
      window.__e2eFullPanelOpens = [];
      const orig = window.globalOpenWidgetFullPanel;
      if (typeof orig === 'function') {
        window.globalOpenWidgetFullPanel = function (name) {
          window.__e2eFullPanelOpens.push(String(name));
          return orig.apply(this, arguments);
        };
      }
    });
  });

  test('a real click on Collapse collapses the widget and opens no full panel', async ({ page }) => {
    let exercised = 0;

    // The bug was widget-agnostic (any body painted below the header covered
    // the open dropdown), so exercise every expanded slot the profile mounts —
    // with the two known-stable widgets first so the collapse outcome is
    // asserted even if a profile change reorders the grid.
    const mounted = await page.evaluate(() =>
      Array.from(document.querySelectorAll('[data-widget]'))
        .filter((s) => s.querySelector('.wam-trigger'))
        .map((s) => s.getAttribute('data-widget'))
        .filter(Boolean)
    );
    const names = [...WIDGET_NAMES.filter((n) => mounted.includes(n)), ...mounted.filter((n) => !WIDGET_NAMES.includes(n))];

    for (const name of names) {
      const slot = page.locator(`[data-widget="${name}"]`).first();
      if ((await slot.count()) === 0) continue;

      const trigger = slot.locator('.wam-trigger').first();
      if ((await trigger.count()) === 0) continue;
      // Slots inside a collapsed "Everything else" section are not rendered.
      if (!(await trigger.isVisible())) continue;

      await slot.scrollIntoViewIfNeeded();
      await stripFirstRunOverlays(page);

      const before = await slot.getAttribute('data-widget-state');
      // Only exercise a card that starts expanded so "Collapse" is the action.
      // (Not test.skip — that would skip the whole test, not this iteration.)
      if (before === 'mini') continue;

      await trigger.click({ timeout: 10_000 });

      const item = slot.locator('.wam-menu').first().locator('[data-wam-action="toggle"]').first();
      await expect(item).toBeVisible({ timeout: 5_000 });

      // Real pointer press: this is the step that used to unseat the dropdown.
      const box = await item.boundingBox();
      expect(box, `${name} menu item must have a layout box`).toBeTruthy();
      const cx = box.x + box.width / 2;
      const cy = box.y + box.height / 2;

      // The dropdown must still be the topmost hit at its own centre while the
      // pointer is pressed — the exact regression this test exists for.
      await page.mouse.move(cx, cy);
      await page.mouse.down();
      const topWhilePressed = await page.evaluate(
        ({ x, y }) => {
          const el = document.elementFromPoint(x, y);
          return el ? el.closest('.wam-menu') !== null : false;
        },
        { x: cx, y: cy }
      );
      expect(topWhilePressed, `${name}: open dropdown must stay hit-testable while pressed`).toBe(true);
      await page.mouse.up();

      // The widget actually collapsed…
      await expect(slot).toHaveAttribute('data-widget-state', 'mini');
      const wrapperState = await slot.evaluate((s) => {
        const w = s.querySelector(':scope > .widget');
        return w ? w.getAttribute('data-widget-state') : null;
      });
      expect(wrapperState, `${name} wrapper mirror state`).toBe('mini');

      // …the menu closed, and no full panel was opened in its place.
      await expect(slot.locator('.wam-menu').first()).toBeHidden();
      expect(await page.evaluate(() => window.__e2eFullPanelOpens)).toEqual([]);

      exercised += 1;
    }

    // The base profile mounts several expanded focus widgets; requiring more
    // than one keeps the guard widget-agnostic instead of pinned to a single
    // card that could later be collapsed by default.
    expect(exercised, `expanded widget slots exercised (of ${names.length} mounted)`).toBeGreaterThan(1);
  });
});
