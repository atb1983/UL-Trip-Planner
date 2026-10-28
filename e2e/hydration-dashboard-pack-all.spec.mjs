/**
 * e2e/hydration-dashboard-pack-all.spec.mjs — "Add all to pack" on the simulator
 * ==============================================================================
 *
 * WHY THIS LIVES IN THE BROWSER SUITE
 * -----------------------------------
 * User report: "this doesn't work if live simulator mode (dashboard mode)". The
 * bulk action runs in the meal planner PANEL, but it writes through the gear
 * pack's bridge (`window.gearPackChecklistProgress`), which the pack widget
 * publishes — and the dashboard is exactly the surface where the panel and the
 * pack are two different widgets. A unit sandbox supplies that bridge as a stub,
 * so it can only prove the panel calls something; it cannot prove the write
 * lands where the pack widget reads.
 *
 * The dashboard is the SIMULATOR surface: there is no created trip, so its picks
 * live in the store's simulated bucket and the panel must still hand them (and
 * the plan's derived rows) to the ONE checklist. This spec fills the day, empties
 * the checklist, presses the footer action, and requires the checklist to gain
 * the picked meals and the plan's rows — the state the report described as inert.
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

const MEALS = {
  version: 1,
  meals: [{
    id: 'u_probe', slot: 'dinner', kind: 'cold', kcal: 700, grams: 160, temps: [], tags: [],
    en: { name: 'Probe noodles', desc: '', ingredients: ['120 g noodles'], steps: [] },
  }],
  favorites: {},
  selection: {},
  pantry: {},
  extras: {},
};

test.describe('Hydration & Nutrition: the dashboard planner packs the day', () => {
  test('the footer action writes the picks and the plan\u2019s rows to the checklist', async ({ page }) => {
    await page.addInitScript((meals) => {
      try {
        localStorage.setItem('td_meal_library', JSON.stringify(meals));
        // No created trip: this is the dashboard/simulator mode the report names.
        localStorage.removeItem('td_shell_designer_draft');
      } catch (_) { /* storage unavailable */ }
    }, MEALS);
    await page.goto('/', { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(
      () => !!(window._sharedPanel && window.globalShellMode),
      null,
      { timeout: 20_000 },
    );
    expect(await page.evaluate(() => window.globalShellMode.currentMode),
      'this spec is about the dashboard, not the created-trip surface').toBe('dashboard');
    await dismissOverlays(page);

    // The dashboard rail opens the pack's full card; the card's one door opens
    // the planner panel, which is where the bulk action lives.
    await page.locator('.rail-tab', { hasText: 'Hydration' }).first().click();
    await page.waitForSelector('[data-htfp-meals-panel]', { timeout: 15_000 });
    await page.locator('[data-htfp-meals-panel]').click();
    await page.waitForSelector('[data-hnp]', { timeout: 15_000 });

    // Fill the day, then EMPTY the pack: the press then has something real to do
    // and cannot pass by reading rows that were already there.
    await page.locator('[data-hnp-autofill]').click();
    await page.waitForFunction(() => document.querySelectorAll('[data-hnp-sel-key]').length > 1,
      null, { timeout: 10_000 });
    // The NAMES the rows state, because the checklist keys are the row names
    // ("Probe noodles"), not the meal ids the selection map is keyed by.
    const picks = await page.evaluate(() => {
      const names = Array.from(document.querySelectorAll('[data-hnp-sel-key]'))
        .map((el) => {
          const cell = el.querySelector('.hnp-row-name');
          return cell ? String(cell.textContent || '').trim() : '';
        })
        .filter(Boolean);
      localStorage.removeItem('td_gear_checklist');
      localStorage.removeItem('td_gear_packed_missing');
      window.dispatchEvent(new CustomEvent('td:gear-closet-changed'));
      return names;
    });
    expect(picks.length, 'the day has picks to pack').toBeGreaterThan(0);
    await dismissOverlays(page);

    const packAll = page.locator('[data-hnp-pack-all]');
    await expect(packAll, 'the footer offers the bulk action once there are picks').toHaveCount(1);
    // "to gear list", never "to pack": this press writes ROWS, it does not
    // tick them (user report: the two bulk controls read as one action twice).
    await expect(packAll).toContainText(/Add .* to gear list/);
    await packAll.click();

    const written = await page.evaluate(() => {
      let map = {};
      try { map = JSON.parse(localStorage.getItem('td_gear_checklist') || '{}') || {}; } catch (_) { map = {}; }
      return Object.keys(map);
    });
    expect(written, 'every picked meal landed on the checklist').toEqual(
      expect.arrayContaining(picks),
    );
    expect(written, 'and so did the plan\u2019s carried rows').toEqual(
      expect.arrayContaining([expect.stringMatching(/^Water Carry /), expect.stringMatching(/^Electrolyte Tabs|^Food Rations /)]),
    );
    // The press cannot look inert: with every row on the list the control retires
    // (it used to stay behind and say "All in your pack" — a button whose only
    // possible action is to add nothing, which is what read as redundancy).
    await expect(page.locator('[data-hnp-pack-all]')).toHaveCount(0);
  });
});
