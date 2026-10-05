/**
 * e2e/error-overlay-escape.spec.mjs — the server-error overlay must never be a
 * dead screen (PR-A12 browser suite).
 * ============================================================================
 *
 * WHY THIS LIVES IN THE BROWSER SUITE
 * ----------------------------------
 * The defect is a hit-testing + modality contract that no DOM or unit test can
 * see. `globalShowErrorOverlay` mounts `#smc-server-error` as a
 * `position: fixed`, full-viewport `.shared-modal-overlay` with
 * `pointer-events: auto`, and it used to be mounted with `noClose: true`:
 *
 *   • no ✕ close button (noClose hides it),
 *   • backdrop-click dismissal disabled,
 *   • the global ESC handler explicitly SKIPPING it (`data-no-close`).
 *
 * So while it was up it ate every click in the app, and the only ways out were
 * its own action buttons — Copy Error, Clear Cache & Reload (destructive),
 * Reload App, Report Bug. Measured consequence, in a real browser against the
 * shipped build: the Active Trip "🏕️ Camp Checklist" button was completely
 * inert, `document.elementFromPoint` at its centre returned `#smc-error-box`,
 * and the same real click worked the instant the overlay was removed. One
 * transient RPC failure froze the whole UI.
 *
 * The fix is `escapeClose: true` (ESC closes a noClose modal) plus a Dismiss
 * button. This test is the regression: it uses REAL mouse events and REAL key
 * presses, because a synthetic `element.click()` skips hit testing and would
 * have passed against the broken build.
 */

import { test, expect } from '@playwright/test';

/** Remove the harness's first-run chrome so the widget grid is reachable. */
async function stripFirstRunOverlays(page) {
  await page.evaluate(() => {
    for (const sel of ['.shared-modal-overlay', '.modal-overlay', '.cta-spotlight']) {
      document.querySelectorAll(sel).forEach((el) => el.remove());
    }
    const loader = document.getElementById('loader');
    if (loader) loader.classList.add('hidden');
  });
}

/** Open the real error overlay the way a failed RPC does. */
async function openServerErrorOverlay(page) {
  await page.evaluate(() => {
    window.globalShowErrorOverlay({
      error: 'e2e: deliberate RPC failure',
      fileName: 'e2e.spec.mjs',
      lineNumber: 1,
      stack: 'e2e',
    });
  });
  await page.waitForSelector('#smc-server-error', { timeout: 10_000 });
}

test.describe('the server-error overlay never traps the user', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/', { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('[data-widget]', { timeout: 20_000 });
    await page.waitForTimeout(2000);
    await stripFirstRunOverlays(page);
  });

  test('it swallows clicks while open — the dead-screen symptom is real', async ({ page }) => {
    await openServerErrorOverlay(page);

    const state = await page.evaluate(() => {
      const overlay = document.getElementById('smc-server-error');
      if (!overlay) return { found: false };
      const r = overlay.getBoundingClientRect();
      const cs = getComputedStyle(overlay);
      return {
        found: true,
        coversViewport: r.width >= innerWidth * 0.9 && r.height >= innerHeight * 0.9,
        position: cs.position,
        pointerEvents: cs.pointerEvents,
        noClose: overlay.getAttribute('data-no-close'),
        escapeClose: overlay.getAttribute('data-escape-close'),
        hasDismiss: !!overlay.querySelector('[data-action="close-modal"]'),
      };
    });

    expect(state.found).toBe(true);
    // The overlay really does sit over the whole viewport and take pointer
    // events — this is the precondition the rest of the suite depends on.
    expect(state.coversViewport).toBe(true);
    expect(state.position).toBe('fixed');
    expect(state.pointerEvents).not.toBe('none');
    // The escape hatch is opted into, not merely documented.
    expect(state.noClose).toBe('true');
    expect(state.escapeClose).toBe('true');
    // A visible way out that is not "clear my cache" or "reload".
    expect(state.hasDismiss).toBe(true);
  });

  test('Escape closes it and the page becomes clickable again', async ({ page }) => {
    await openServerErrorOverlay(page);

    await page.keyboard.press('Escape');
    await expect(page.locator('#smc-server-error')).toHaveCount(0, { timeout: 5000 });

    // The point of the fix: a real click on app chrome now lands. The
    // widget-action trigger is plain chrome, present on every widget slot.
    await page.locator('[data-widget] .wam-trigger').first().click({ timeout: 8000 });
    await expect(page.locator('[data-widget] .wam-trigger').first()).toBeVisible();
  });

  test('the Dismiss button closes it too', async ({ page }) => {
    await openServerErrorOverlay(page);

    await page.locator('#smc-server-error [data-action="close-modal"]').first().click({ timeout: 8000 });
    await expect(page.locator('#smc-server-error')).toHaveCount(0, { timeout: 5000 });

    // Dismiss must not leave a backdrop behind that still eats clicks.
    const covered = await page.evaluate(() => {
      const el = document.elementFromPoint(Math.round(innerWidth / 2), Math.round(innerHeight / 2));
      return el ? el.tagName.toLowerCase() + '#' + (el.id || '') : null;
    });
    expect(covered === null || !String(covered).includes('smc-')).toBe(true);
  });

  test('a re-shown error overlay is escapable again (the guard does not latch)', async ({ page }) => {
    await openServerErrorOverlay(page);
    await page.keyboard.press('Escape');
    await expect(page.locator('#smc-server-error')).toHaveCount(0, { timeout: 5000 });

    await openServerErrorOverlay(page);
    await page.keyboard.press('Escape');
    await expect(page.locator('#smc-server-error')).toHaveCount(0, { timeout: 5000 });
  });
});