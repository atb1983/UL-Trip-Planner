/**
 * e2e/shell.spec.mjs — PR-A12 slice 1: shell boot contract (desktop).
 * Runs against the built frontend served by e2e/harness.mjs.
 *
 * These are smoke/contract tests, not exhaustive UI coverage: they prove
 * the real built shell mounts in a real browser, that its chrome renders,
 * and that the auth/CSRF plumbing the browser relies on behaves.
 */

import { test, expect } from '@playwright/test';

test.describe('shell boot (harness, authenticated stub)', () => {
  test('index boots and mounts the #shell chrome', async ({ page }) => {
    await page.goto('/', { waitUntil: 'domcontentloaded' });

    // The workspace shell owns the app surface.
    await expect(page.locator('#shell')).toBeVisible({ timeout: 20_000 });

    // Topbar brand + canvas slot are the shell's minimum chrome. The rail
    // may be a bottom bar, an edge-reopen tab, or the left column depending
    // on tier/sidebar state — asserted separately.
    await expect(page.locator('#shell-topbar')).toBeVisible();
    await expect(page.locator('#shell-canvas')).toBeVisible();
  });    test('rail can be revealed (left rail, edge-reopen tab, or bottom bar)', async ({ page }) => {
      await page.goto('/', { waitUntil: 'domcontentloaded' });
      // The rail might be hidden (basic-tier canvas-first default) — but a
      // navigation affordance must always exist: left rail, the floating
      // reopen edge tab, or the mobile bottom bar.
      await expect(page.locator('#shell-topbar')).toBeVisible({ timeout: 20_000 });
      const navCount = await page.locator(
        '#shell-rail, #shell-rail .rail-tab, .sidebar-edge-tab--reopen, .sidebar-edge-tab--peek'
      ).count();
      expect(navCount).toBeGreaterThan(0);
    });

  test('landing page renders with the login CTA', async ({ page }) => {
    await page.goto('/landing.html', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('a[href="/login.html"]').first()).toBeVisible({ timeout: 15_000 });
  });
});