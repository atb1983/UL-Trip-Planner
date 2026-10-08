/**
 * e2e/boot-smoke.spec.mjs — the shell must boot without uncaught errors.
 * ========================================================================
 *
 * Regression for a real boot crash: the trip stores moved from classic
 * in-body includes to the shell module block (`import '/js/stores/*.mjs'`),
 * but no build mirror served `public/js/stores/`, so the import 404'd, the
 * `window.TripLifecycle` bridge never installed, and the classic boot code
 * threw at `load` ("can't access property restoreFromStorage of
 * undefined").
 *
 * Three contracts, all measured in the real browser against the BUILT
 * frontend:
 *   1. the ESM store modules answer 200 (build mirror exists),
 *   2. the window bridges are installed after load,
 *   3. no uncaught page error mentions the lifecycle during boot.
 */

import { test, expect } from '@playwright/test';

test('shell boots: store modules load, TripLifecycle bridge installed, no lifecycle page errors', async ({ page }) => {
  const pageErrors = [];
  const storeHttpErrors = [];

  page.on('pageerror', (err) => pageErrors.push(String(err)));
  page.on('response', (res) => {
    if (res.url().includes('/js/stores/') && res.status() >= 400) {
      storeHttpErrors.push(res.status() + ' ' + res.url());
    }
  });

  await page.goto('/');
  await page.waitForLoadState('load');
  // The crash fired inside the classic `load` handler — give boot handlers
  // a beat to run before asserting.
  await page.waitForTimeout(1500);

  expect(storeHttpErrors, 'the ESM store modules must be served (no 404)').toEqual([]);

  const bridges = await page.evaluate(() => ({
    restore: typeof ((window.TripLifecycle || {}).restoreFromStorage),
    apiGet: typeof ((window.ApiResults || {}).get),
  }));
  expect(bridges.restore, 'window.TripLifecycle.restoreFromStorage is callable after its module evaluates').toBe('function');
  expect(bridges.apiGet, 'window.ApiResults.get is callable after its module evaluates').toBe('function');

  const lifecycleErrors = pageErrors.filter((e) => /TripLifecycle|restoreFromStorage|ApiResults/.test(e));
  // Surface every boot error in the run log (the assertion stays scoped to
  // the lifecycle/bridge family so unrelated pre-existing noise can't mask
  // this regression — but the log keeps the full picture visible).
  if (pageErrors.length) console.log('[boot-smoke] page errors at boot:', pageErrors);
  expect(lifecycleErrors, 'no uncaught lifecycle/bridge errors during boot').toEqual([]);

  // The reported symptom, asserted directly: the boot handler must have run
  // its instant-resume step without throwing.
  const resumeOk = await page.evaluate(() => {
    try {
      (globalThis.TripLifecycle || window.TripLifecycle).restoreFromStorage();
      return true;
    } catch (e) {
      return String(e);
    }
  });
  expect(resumeOk, 'restoreFromStorage is callable after boot').toBe(true);
});
