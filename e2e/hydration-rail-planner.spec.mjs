/**
 * e2e/hydration-rail-planner.spec.mjs — the planner is ONE surface, however you
 * reach it
 * ==========================================================================
 *
 * Three doorways, one destination: the Active Trip rail tab, the compact
 * widget's meal line, and the rail's own badge. They used to disagree — the AT
 * tab mounted the planner into the narrow side column, the widget's line went
 * through the static `getContent()` modal (markup with no handlers), and the
 * tab had no counter at all.
 *
 * What this measures, in order:
 *   1. the AT rail tab opens the FULL planner sheet (mountPanel + fullscreen),
 *      not a slice painted into the Active Trip side column;
 *   2. the compact widget's meal line opens that same sheet;
 *   3. the rail badge counts the plan's meals from the store (distinct meals
 *      with servings), and a meal change moves it without a reload.
 */

import { test, expect } from '@playwright/test';

const TRIP = {
  created: true,
  createdAt: '2026-10-01T09:00:00Z',
  tripId: 'e2e-rail-planner-trip',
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

async function boot(page, trip) {
  await page.addInitScript((t) => {
    try { localStorage.setItem('td_shell_designer_draft', JSON.stringify(t)); } catch (_) { /* storage unavailable */ }
  }, trip);
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(
    () => !!(window._sharedPanel && window.globalShellMode),
    null,
    { timeout: 20_000 },
  );
  await dismissOverlays(page);
}

/** The sheet's geometry + whether the Active Trip side column got the panel. */
const plannerSurface = (page) => page.evaluate(() => {
  const wrapper = document.querySelector('.rail-sheet-wrapper');
  const panel = wrapper ? wrapper.querySelector('.rail-sheet-panel') : null;
  const rect = panel ? panel.getBoundingClientRect() : null;
  return {
    wrapperClass: wrapper ? String(wrapper.className) : null,
    panelWidth: rect ? Math.round(rect.width) : null,
    viewportWidth: window.innerWidth,
    root: !!document.querySelector('[data-hnp]'),
    inAtSideColumn: !!document.querySelector('#at-canvas-inspector [data-hnp]'),
  };
});

test.describe('Hydration & Nutrition: one planner, three doorways', () => {
  test('the Active Trip rail tab opens the full planner sheet', async ({ page }) => {
    test.setTimeout(90_000);
    await boot(page, TRIP);
    await page.evaluate(() => {
      localStorage.setItem('td_active_trip_confirm_state', JSON.stringify({
        tripState: 'active', isLive: true, weatherConfirmed: true, packedComplete: true,
      }));
      window.globalShellMode.set('deployed');
    });
    const tab = page.locator('.rail-tab[data-tab="hydration-and-nutrition"]');
    await tab.waitFor({ state: 'visible', timeout: 25_000 });
    await tab.click();
    await page.waitForSelector('[data-hnp]', { timeout: 15_000 });

    const surface = await plannerSurface(page);
    expect(surface.wrapperClass, 'the planner rides the full rail sheet').toContain('fullscreen');
    expect(surface.panelWidth).toBe(surface.viewportWidth);
    expect(surface.inAtSideColumn,
      'the planner is the sheet, not a slice painted into the AT side column').toBe(false);
    // Non-vacuous: the probe can see the AT side column when the panel IS there.
    expect(await page.locator('#at-canvas-inspector').count(), 'the AT side column exists').toBeGreaterThan(0);
  });

  test('the compact widget\u2019s meal line opens the same full planner', async ({ page }) => {
    test.setTimeout(90_000);
    await boot(page, TRIP);
    // The card sits in the dashboard's collapsed "Everything else" section and
    // defaults to mini (body hidden), so its meal line is not a pointer target
    // until the user opens the card. This test measures the DOORWAY (the line's
    // own listener → globalShowPanel), not the section's disclosure, so it
    // dispatches the line's click directly once the widget has painted.
    await page.waitForFunction(
      () => !!document.querySelector('.hydration-tracker-widget [data-ht-meals]'),
      null,
      { timeout: 25_000 },
    );
    await page.evaluate(() => {
      document.querySelector('.hydration-tracker-widget [data-ht-meals]').click();
    });
    await page.waitForSelector('[data-hnp]', { timeout: 15_000 });

    const surface = await plannerSurface(page);
    expect(surface.wrapperClass).toContain('fullscreen');
    expect(surface.panelWidth).toBe(surface.viewportWidth);
  });

  test('the rail badge counts the plan\u2019s meals and follows a meal change', async ({ page }) => {
    test.setTimeout(90_000);
    await boot(page, TRIP);

    const seeded = await page.evaluate(() => {
      const draft = (typeof window.tdReadCreatedDraft === 'function') ? window.tdReadCreatedDraft() : null;
      const key = window.MealLibrary.surfaceTripKey(draft);
      const doc = {
        version: 1, meals: [], favorites: {}, dismissed: {},
        selection: {}, pantry: {}, extras: {},
      };
      doc.selection[key] = { oat: 2, bar: 1, gone: 0 };
      localStorage.setItem('td_meal_library', JSON.stringify(doc));
      window.globalRefreshSidebarBadges();
      const badge = document.querySelector('.rail-badge[data-badge-for="hydration-and-nutrition"]');
      return {
        key,
        text: badge ? badge.textContent : null,
        visible: badge ? badge.style.display !== 'none' : false,
      };
    });
    expect(seeded.key, 'the created draft names a real trip bucket').toContain('id:');
    expect(seeded.text, 'distinct meals with servings, not servings and not empty rows').toBe('2');
    expect(seeded.visible).toBe(true);

    // A meal change announces itself; the rail re-reads the store instead of
    // trusting a payload, so the number is the store's own answer.
    const after = await page.evaluate(() => {
      const doc = JSON.parse(localStorage.getItem('td_meal_library'));
      const key = window.MealLibrary.surfaceTripKey(window.tdReadCreatedDraft());
      doc.selection[key] = { oat: 1 };
      localStorage.setItem('td_meal_library', JSON.stringify(doc));
      window.dispatchEvent(new CustomEvent('td:meals-changed'));
      const badge = document.querySelector('.rail-badge[data-badge-for="hydration-and-nutrition"]');
      return { text: badge ? badge.textContent : null, visible: badge ? badge.style.display !== 'none' : false };
    });
    expect(after.text).toBe('1');
    expect(after.visible).toBe(true);

    // An empty plan hides the badge (updateBadge's 0-hides rule).
    const empty = await page.evaluate(() => {
      const doc = JSON.parse(localStorage.getItem('td_meal_library'));
      doc.selection = {};
      localStorage.setItem('td_meal_library', JSON.stringify(doc));
      window.dispatchEvent(new CustomEvent('td:meals-changed'));
      const badge = document.querySelector('.rail-badge[data-badge-for="hydration-and-nutrition"]');
      return { text: badge ? badge.textContent : null, visible: badge ? badge.style.display !== 'none' : false };
    });
    expect(empty.text, 'a zero is written, not left stale').toBe('0');
    expect(empty.visible).toBe(false);
  });
});
