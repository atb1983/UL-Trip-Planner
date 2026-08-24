/**
 * e2e/network.spec.mjs — PR-A12 slice 2: offline + CSRF/cookie contract.
 * Runs against the built frontend served by e2e/harness.mjs (authenticated
 * stub — see the harness header). These tests exercise REAL browser network
 * behavior against the real client transport:
 *   - offline short-circuit (ConnectionMonitor → offline-aware-fetch → OFFLINE)
 *   - CSRF token acquisition + cookie flags through the browser
 *   - /api/auth/check identity plumbing into window.__userIdentity
 */

import { test, expect } from '@playwright/test';

const seedProTier = `
  try { localStorage.setItem('user_tier', 'pro'); } catch (_) {}
`;

test.describe('network resilience (harness)', () => {
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(seedProTier);
  });

  test('offline short-circuits an RPC with a stable OFFLINE error', async ({ page }) => {
    await page.goto('/', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('#shell')).toBeVisible({ timeout: 20_000 });

    // Take the browser offline and attempt an RPC through the real client
    // transport. offline-aware-fetch reports OFFLINE (via ConnectionMonitor)
    // before any network attempt — the client must surface that, never a
    // raw fetch TypeError.
    await page.context().setOffline(true);
    const offlineErr = await page.evaluate(async () => {
      try {
        await window.API.rpc('getFavoritePlaces');
        return null;
      } catch (err) {
        return { message: err && err.message, code: err && err.code };
      }
    });
    expect(offlineErr).not.toBeNull();
    expect(offlineErr.code).toBe('OFFLINE');

    // Restore and confirm the same RPC now reaches the harness's stub
    // fail-fast (proves the transport wasn't wedged by the offline state).
    await page.context().setOffline(false);
    const onlineErr = await page.evaluate(async () => {
      try {
        await window.API.rpc('getFavoriteWeights');
        return null;
      } catch (err) {
        return { code: err && err.code, message: err && err.message };
      }
    });
    // The harness has no implementation → the transport throws the stub error.
    expect(onlineErr).not.toBeNull();
    expect(String(onlineErr.message)).toContain('no implementation');
  });

  test('CSRF token is issued with non-HttpOnly cookie mirror (browser contract)', async ({ page }) => {
    await page.goto('/', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('#shell')).toBeVisible({ timeout: 20_000 });

    // The client warms the CSRF token at boot (getCsrfToken → /api/auth/csrf).
    const cookies = await page.context().cookies();
    const csrfCookie = cookies.find((c) => c.name === 'td_csrf_token');
    expect(csrfCookie, 'td_csrf_token cookie is set').toBeTruthy();
    // The mirror cookie must be readable by JS (non-HttpOnly) for sendBeacon.
    expect(csrfCookie.httpOnly).toBe(false);

    const token = await page.evaluate(async () => window.API.getCsrfToken());
    expect(typeof token).toBe('string');
    expect(token.length).toBeGreaterThan(16);
    // The cookie mirrors the same token the client caches.
    expect(csrfCookie.value).toBe(token);
  });

  test('identity contract: /api/auth/check → window.__userIdentity', async ({ page }) => {
    await page.goto('/', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('#shell')).toBeVisible({ timeout: 20_000 });

    const identity = await page.evaluate(() => window.__userIdentity);
    expect(identity).toBeTruthy();
    expect(identity.email).toBe('e2e@example.test');
    expect(identity.displayName).toBe('E2E Demo');
    // The public DTO never exposes secrets.
    expect(identity.password).toBeUndefined();
    expect(identity.apiKeys).toBeUndefined();
  });
});