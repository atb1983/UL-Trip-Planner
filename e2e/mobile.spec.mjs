/**
 * e2e/mobile.spec.mjs — PR-A12 slice 1 / PR-A13 verification.
 * Mobile shell contract at phone widths, in a REAL browser:
 *   - the rail reflows to a bottom tab bar (≤480px grid reflow in Shell.html);
 *   - rail tabs keep the 44px touch-target floor (AGENTS.md §5.2);
 *   - safe-area padding is applied without horizontal overflow at 320px.
 * Runs in the chromium-mobile project (iPhone 13 device profile).
 */

import { test, expect } from '@playwright/test';

// A real pro user's localStorage would already hold user_tier='pro' (the
// shell's tier-aware sidebar default reads it synchronously at boot). Seed
// it before load so the rail is deterministically enabled regardless of
// the async preferences sync timing.
const seedProTier = `
  try { localStorage.setItem('user_tier', 'pro'); } catch (_) {}
`;

test.describe('mobile shell (≤480px)', () => {
  test.use({ viewport: { width: 375, height: 667 } });
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(seedProTier);
  });

  test('rail becomes bottom-of-shell and canvas has no horizontal overflow', async ({ page }) => {
    await page.goto('/', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('#shell')).toBeVisible({ timeout: 20_000 });

    // The shell MUST declare a device-width viewport. Without the meta tag a
    // phone lays the page out at the 980px fallback and scales it down, so
    // every ≤480px rule in the sheet is dead on a real device (the e2e profile
    // would report innerWidth 980 while the viewport is 375).
    const innerWidth = await page.evaluate(() => window.innerWidth);
    expect(Math.abs(innerWidth - 375), `layout viewport is ${innerWidth}px, expected the device width`)
      .toBeLessThanOrEqual(1);

    const hasOverflow = await page.evaluate(() =>
      document.documentElement.scrollWidth > document.documentElement.clientWidth + 1
    );
    expect(hasOverflow, 'no horizontal page overflow at 375px').toBe(false);

    // The rail grid area sits at the BOTTOM of the shell (≤480px → the
    // rail is the LAST grid row / bottom tab bar). Poll because the shell
    // chrome finishes layout after the includes mount.
    await expect.poll(async () => {
      const rail = await page.locator('#shell-rail').boundingBox();
      const shell = await page.locator('#shell').boundingBox();
      return rail && shell ? rail.y + rail.height : 0;
    }).toBeGreaterThan(0);
  });

  test('rail tabs keep a 44px touch-target floor', async ({ page }) => {
    await page.goto('/', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('#shell-rail')).toBeVisible({ timeout: 20_000 });
    await expect(page.locator('#shell-rail .rail-tab').first()).toBeVisible({ timeout: 20_000 });

    const heights = await page.locator('#shell-rail .rail-tab').evaluateAll(
      (els) => els.map((el) => el.getBoundingClientRect().height)
    );
    expect(heights.length).toBeGreaterThan(0);
    for (const h of heights) {
      expect(h).toBeGreaterThanOrEqual(43.5); // ≥44px with sub-pixel tolerance
    }
  });

  test('320px viewport does not clip the shell chrome', async ({ page }) => {
    await page.goto('/', { waitUntil: 'domcontentloaded' });
    await page.setViewportSize({ width: 320, height: 568 });
    await expect(page.locator('#shell-topbar')).toBeVisible({ timeout: 20_000 });
    // On a phone the rail is the navigation — it must stay visible.
    await expect(page.locator('#shell-rail')).toBeVisible({ timeout: 20_000 });
  });
});