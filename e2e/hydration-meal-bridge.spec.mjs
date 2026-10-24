/**
 * e2e/hydration-meal-bridge.spec.mjs — the panel loads the meal planner itself
 * ===========================================================================
 *
 * WHY THIS LIVES IN THE BROWSER SUITE
 * -----------------------------------
 * The panel is a CLASSIC include, so it cannot `import` — it read the shell's
 * `window.MealLibrary` / `window.MealPlanner` / `window.HydrationScenarioCalculator`
 * bridges at call time. That fixed the include-ORDER race but left one case with
 * no fix at all: a page where the module block never publishes them (an early
 * throw, a stale service-worker copy of the shell, a skipped chunk). The panel
 * then said "Reload the page and try again", which replays the same failure, and
 * hid meal ideas that were one dynamic import away.
 *
 * The panel now resolves its own copy through dynamic `import()` when the
 * globals are missing. Only a real browser can prove that: a vm unit sandbox
 * rejects every dynamic import, so `HydrationAndNutritionTrackerPanel.tests.js`
 * can pin the failure copy but never the success path. This spec removes the
 * three bridges, opens the panel, and requires the plan to arrive anyway.
 *
 * It also pins the ownership rule that made the fallback safe: the panel keeps
 * its copy in module locals, so after a successful self-load the three globals
 * are STILL unset — it is not a second writer on the baselined bridges
 * (AGENTS.md §8 global ownership).
 */

import { test, expect } from '@playwright/test';

/** The harness's boot chrome (onboarding, RPC diagnostics) blocks pointer input. */
async function dismissOverlays(page) {
  await page.evaluate(() => {
    document.querySelectorAll('.shared-modal-overlay, .modal-overlay, .cta-spotlight')
      .forEach((el) => el.remove());
    const loader = document.getElementById('loader');
    if (loader) loader.classList.add('hidden');
  });
}

test.describe('Hydration & Nutrition: self-loading meal planner', () => {
  test('derives a plan with all three shell bridges removed', async ({ page }) => {
    await page.goto('/', { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(
      () => !!(window._sharedPanel && window.globalShellMode && window.HydrationScenarioCalculator),
      null,
      { timeout: 20_000 },
    );

    // A trip, written at the panel's OWN draft key (never a hardcoded one), so
    // the panel has something to plan for and cannot fall back to the no-trip
    // state — a plan card is then proof the engine loaded, not proof of a header.
    const removed = await page.evaluate(() => {
      const key = (typeof window.tdDraftKey === 'function') ? window.tdDraftKey() : 'td_shell_designer_draft';
      // `created: true` is the created-trip marker: since 7232682b a draft
      // without it reads as an abandoned prefill, and the panel correctly shows
      // its no-trip state — which this spec would misread as "the engine never
      // loaded". The seed has to look like a trip the user actually made.
      window.localStorage.setItem(key, JSON.stringify({
        startDate: '2026-08-01T06:00',
        originName: 'Boulder',
        durationDays: 3,
        activity: 'hike',
        created: true,
      }));
      // The bridge globals the shell would normally publish.
      delete window.MealLibrary;
      delete window.MealPlanner;
      delete window.HydrationScenarioCalculator;
      return {
        meals: typeof window.MealLibrary,
        planner: typeof window.MealPlanner,
        scenario: typeof window.HydrationScenarioCalculator,
      };
    });
    expect(removed).toEqual({ meals: 'undefined', planner: 'undefined', scenario: 'undefined' });

    // The PLANNER itself, mounted in the inspector column — not through the rail
    // tab, which opens the condensed card since 59583992 (a different surface,
    // with its own test). This spec is about the panel loading its own engine.
    await page.evaluate(() => {
      // The plan card is the TRIP panel's: the dashboard is the simulator and
      // states a scenario there instead. This spec is about the engine loading
      // itself, so it asks from the surface that shows the plan.
      window.globalShellMode.set('deployed');
      window.globalRightInspector.mountPanel('hydration-and-nutrition');
    });
    await page.waitForSelector('[data-hnp]', { timeout: 15_000 });

    // The load is asynchronous: the first paint may say "Loading the meal
    // planner…". What matters is that it RESOLVES without a reload.
    await page.waitForFunction(() => {
      const root = document.querySelector('[data-hnp]');
      const text = root ? root.textContent : '';
      return text.indexOf('Meal plan') !== -1;
    }, null, { timeout: 15_000 });

    const state = await page.evaluate(() => {
      const root = document.querySelector('[data-hnp]');
      const text = root ? root.textContent : '';
      // The hero's target pills (the Gear Closet shape since the banner
      // redesign); `.hnp-need-val` was the pre-redesign class and matched zero
      // elements, so this spec was asserting against an empty list.
      const targets = Array.from(root ? root.querySelectorAll('.hnp-hero-stat-val') : [])
        .map((el) => el.textContent.trim());
      return {
        text,
        targets,
        globalsStillUnset: typeof window.MealLibrary === 'undefined'
          && typeof window.MealPlanner === 'undefined'
          && typeof window.HydrationScenarioCalculator === 'undefined',
      };
    });

    expect(state.text, 'the load succeeded — no failure line is left behind').not.toContain('could not load');
    expect(state.text, 'and nothing is left waiting on a load that never finishes')
      .not.toContain('Loading the meal planner');
    expect(state.text, 'the trip is still recognised').not.toContain('No trip plan yet');
    // The targets come from the scenario module the panel imported itself: real
    // numbers, not the four dashes of the "no targets" state.
    expect(state.targets.length).toBe(4);
    expect(state.targets.every((v) => v !== '—'),
      `targets derived from the self-loaded scenario (got ${JSON.stringify(state.targets)})`).toBe(true);
    expect(state.text, 'the plan card is what the engine produced').toContain('Meal plan');
    expect(state.globalsStillUnset,
      'the panel loaded its copy into module locals — it is not a second writer on the bridge globals').toBe(true);
  });
});
