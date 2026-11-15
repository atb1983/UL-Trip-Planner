/**
 * e2e/trip-designer-create-refresh.spec.mjs — Create trip refreshes the forecast.
 * ==============================================================================
 *
 * User request 2026-11: "if the user creates trips we should refresh the forecast
 * automatically, then cache it". The Conditions card states a payload's age (the
 * Stale chip) and each place's own "No forecast cached" badge, and the user was
 * meeting both on a trip they had just launched.
 *
 * This asserts the behaviour at the seam that can prove it: the deploy handler
 * calls the SAME trip-wide refresh the Stale chip calls (tdEnvRefreshTripForecast),
 * whose answers go into AppCache through cachedRpc. The seam is stubbed so the
 * test measures the wiring, not the network.
 */

import { test, expect } from '@playwright/test';

test.describe('Trip Designer refreshes the forecast on Create trip', () => {
  test.beforeEach(async ({ page }) => {
    await page.clock.install({ time: new Date('2026-09-20T08:00:00Z') });
    await page.goto('/', { waitUntil: 'domcontentloaded' });
    await page.evaluate(() => {
      if (window.globalShellMode && typeof window.globalShellMode.set === 'function') {
        window.globalShellMode.set('designing');
      }
    });
    await page.waitForSelector('#tripdesigner-view', { timeout: 20_000 });
    await page.waitForSelector('#td-btn-deploy-sticky', { timeout: 20_000 });
  });

  test('creating a trip fetches its conditions before they are cached', async ({ page }) => {
    // A complete trip + stubbed refresh seams. The stub records the call and
    // answers like the real one (a promise that resolves to a coverage object).
    const required = await page.evaluate(() => {
      window.__forecastRefreshes = 0;
      window.__forecastRefreshedState = null;
      window.tdEnvRefreshTripForecast = function (canvasEl, state) {
        window.__forecastRefreshes += 1;
        window.__forecastRefreshedState = state ? state.origin || '' : '';
        return Promise.resolve({ complete: true });
      };
      window.tdForecastRefreshAvailable = function () { return true; };
      const st = window.__tripDesignerState;
      st.origin = 'Keswick';
      st.originName = 'Keswick';
      st.originLat = 54.6;
      st.originLon = -3.1;
      st.destination = 'Buttermere';
      st.destinationName = 'Buttermere';
      st.activity = 'hike';
      st.intensity = 'mod';
      st.startDate = '2026-09-21T08:00';
      st.durationDays = 1;
      st.crew = 'solo';
      if (typeof window.tdRefreshCompletion === 'function') {
        window.tdRefreshCompletion(document.getElementById('shell-canvas'), st);
      }
      return typeof window.tdAllRequiredComplete === 'function'
        ? window.tdAllRequiredComplete(st) : 'unknown';
    });
    expect(required, 'the seeded trip counts as complete (else the CTA is disabled)').toBe(true);

    await page.evaluate(() => {
      document.getElementById('td-btn-deploy-sticky').click();
    });

    await page.waitForFunction(() => window.__forecastRefreshes > 0, null, { timeout: 10_000 });
    const seen = await page.evaluate(() => ({
      count: window.__forecastRefreshes,
      origin: window.__forecastRefreshedState,
    }));
    expect(seen.count, 'the trip-wide refresh fires exactly once per create').toBe(1);
    expect(seen.origin, 'it refreshes THIS trip, not a global').toBe('Keswick');
  });
});
