/**
 * e2e/hydration-dashboard-sandbox.spec.mjs — a scenario is not a trip
 * ===========================================================================
 *
 * WHY THIS LIVES IN THE BROWSER SUITE
 * -----------------------------------
 * The dashboard is the simulator: its numbers come from the scenario controls,
 * not from the trip under way. Its meals had no bucket of their own, though —
 * the panel wrote the trip-less `draft:current` bucket, and the first created
 * trip ADOPTS that bucket (`mealLibraryStore.adoptTrip`), so a meal picked in
 * the sandbox turned up in the user's real trip the moment they created one
 * (user report: "if adding meals in the dashboard mode, I see them in the
 * active trip mode as well").
 *
 * The separation is a claim about two surfaces and one store key, so it is
 * measured here rather than in a unit sandbox: a pick made through the REAL
 * panel on the dashboard, then a REAL created trip, then the trip's own plan.
 *
 * The reverse direction is pinned too: the dashboard must not read the trip's
 * picks (the same mixing, the other way round).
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

/** Open the planner and press the first meal's "add" control. */
async function openPlannerAndPick(page) {
  await page.evaluate(() => {
    if (typeof window.globalShowPanel === 'function') window.globalShowPanel('hydration-and-nutrition');
  });
  await page.waitForSelector('[data-hnp]', { timeout: 15_000 });
  await page.waitForTimeout(600);
  return page.evaluate(() => {
    const root = document.querySelector('[data-hnp]');
    const add = root ? root.querySelector('[data-hnp-add]') : null;
    if (!add) return null;
    add.click();
    return add.getAttribute('data-hnp-add');
  });
}

test.describe('Hydration & Nutrition: the dashboard sandbox', () => {
  test('a meal picked in the simulator never joins a created trip', async ({ page }) => {
    await page.goto('/', { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => !!(window.globalShellMode && window.MealLibrary), null, { timeout: 20_000 });
    await page.evaluate(() => { window.globalShellMode.set('dashboard'); });
    await page.waitForTimeout(400);
    await dismissOverlays(page);

    const pickedId = await openPlannerAndPick(page);
    expect(pickedId, 'the planner offers an add control to press').toBeTruthy();
    await page.waitForTimeout(400);

    const sandbox = await page.evaluate(() => ({
      key: window.MealLibrary.DASHBOARD_TRIP_KEY,
      picks: Object.keys(window.MealLibrary.getSelection(window.MealLibrary.DASHBOARD_TRIP_KEY) || {}),
      preTrip: Object.keys(window.MealLibrary.getSelection('draft:current') || {}),
    }));
    expect(sandbox.key, 'the store declares the simulator bucket').toBe('sim:current');
    expect(sandbox.picks, 'the pick landed in the simulator bucket').toEqual([pickedId]);
    expect(sandbox.preTrip, 'and not in the bucket a created trip adopts').toEqual([]);

    // The user creates the trip the sandbox was NOT about.
    const trip = await page.evaluate(() => {
      const pad = (n) => String(n).padStart(2, '0');
      const d = new Date();
      const iso = d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate())
        + 'T' + pad(d.getHours()) + ':' + pad(d.getMinutes());
      const draft = {
        created: true,
        createdAt: new Date().toISOString(),
        tripId: 'e2e-sandbox-trip',
        startDate: iso,
        durationDays: 2,
        origin: 'Boulder, CO',
        activity: 'hike',
        intensity: 'moderate',
        tripName: 'Sandbox trip',
      };
      localStorage.setItem('td_shell_designer_draft', JSON.stringify(draft));
      if (typeof window.tdAnnounceDraftSaved === 'function') window.tdAnnounceDraftSaved({ source: 'e2e' });
      // The Active Trip surface: this is where the leak used to happen (the
      // panel's refresh adopts the pre-trip bucket for the new trip).
      window.globalShellMode.set('deployed');
      window.globalShowPanel('hydration-and-nutrition');
      return { key: window.MealLibrary.mealTripKey(draft) };
    });
    await page.waitForSelector('[data-hnp]', { timeout: 15_000 });
    await page.waitForTimeout(1500);

    const afterTrip = await page.evaluate((t) => ({
      tripPicks: Object.keys(window.MealLibrary.getSelection(t.key) || {}),
      sandboxPicks: Object.keys(window.MealLibrary.getSelection('sim:current') || {}),
      chosenRows: Array.from(document.querySelectorAll('[data-hnp-sel-key]'))
        .map((el) => el.getAttribute('data-hnp-sel-key'))
        .filter((v) => v && v.indexOf('chosen:') === 0),
    }), trip);

    expect(afterTrip.tripPicks, 'the new trip owns no sandbox meal').toEqual([]);
    expect(afterTrip.chosenRows, 'and the Active Trip planner lists no picks').toEqual([]);
    expect(afterTrip.sandboxPicks, 'the sandbox still holds its own pick').toEqual([pickedId]);

    // …and the trip's picks never appear in the sandbox either.
    const reverse = await page.evaluate(async () => {
      const M = window.MealLibrary;
      const draft = window.tdReadCreatedDraft ? window.tdReadCreatedDraft() : null;
      const key = M.mealTripKey(draft || {});
      M.setSelectionCount(key, 'b_oat_porridge', 1);
      window.globalShellMode.set('dashboard');
      if (typeof window.globalShowPanel === 'function') window.globalShowPanel('hydration-and-nutrition');
      await new Promise((r) => setTimeout(r, 900));
      const rows = Array.from(document.querySelectorAll('[data-hnp-sel-key]'))
        .map((el) => el.getAttribute('data-hnp-sel-key'))
        .filter((v) => v && v.indexOf('chosen:') === 0);
      return { rows, sandbox: Object.keys(M.getSelection('sim:current') || {}) };
    });

    expect(reverse.sandbox, 'the sandbox keeps its own pick, untouched by the trip').toEqual([pickedId]);
    expect(reverse.rows, 'and the dashboard lists none of the trip’s picks')
      .not.toContain('chosen:b_oat_porridge');
  });

  /**
   * The GEAR half of the same claim.
   *
   * Packing had no surface of its own: one `td_gear_checklist` held the trip's
   * pack and the simulator's, so "Add all to pack" on the dashboard put rows in
   * the REAL trip's gear pack and the trip then carried gear its user never
   * packed for it. The gear store now keeps the simulator's documents
   * (`td_gear_sim_*`) apart from the trip's — measured here with one real press
   * in the planner and one real pack read on each surface.
   */
  test('gear packed in the simulator never joins the trip’s pack', async ({ page }) => {
    await page.goto('/', { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => !!(window.globalShellMode && window.gearPackChecklistProgress), null, { timeout: 20_000 });
    await page.evaluate(() => {
      localStorage.removeItem('td_gear_checklist');
      localStorage.removeItem('td_gear_sim_checklist');
      window.globalShellMode.set('dashboard');
    });
    await page.waitForTimeout(400);
    await dismissOverlays(page);

    const pickedId = await openPlannerAndPick(page);
    expect(pickedId, 'the planner offers an add control to press').toBeTruthy();
    await page.waitForTimeout(600);

    // The row's own 🎒 is the write now: the footer's bulk "Add to gear list"
    // was removed (user request — the tick pair is the pack-wide gesture), so a
    // meal reaches the checklist from its own details pane. Opening the picked
    // row and pressing its pack toggle is the same write the report named, on
    // the surface it named.
    const pressed = await page.evaluate(async () => {
      const row = document.querySelector('[data-hnp-sel-key]');
      if (!row) return false;
      row.click();
      await new Promise((r) => setTimeout(r, 400));
      const btn = document.querySelector('[data-hnp-pack]');
      if (!btn) return false;
      btn.click();
      return true;
    });
    expect(pressed, 'the planner offers the row\u2019s pack write on the dashboard').toBe(true);
    await page.waitForTimeout(700);

    const sandbox = await page.evaluate(() => ({
      sim: Object.keys(JSON.parse(localStorage.getItem('td_gear_sim_checklist') || '{}')),
      trip: localStorage.getItem('td_gear_checklist'),
    }));
    expect(sandbox.sim.length, 'the sandbox pack received the row').toBeGreaterThan(0);
    expect(sandbox.trip, 'the trip’s gear pack was not written').toBeNull();

    // Each surface answers `hasRow` from its OWN document — both directions.
    const reverse = await page.evaluate((rows) => {
      localStorage.setItem('td_gear_checklist', JSON.stringify({ 'Trip only row': true }));
      window.globalShellMode.set('deployed');
      const bridge = window.gearPackChecklistProgress;
      return {
        simRowsSeenByTrip: rows.map((n) => bridge.hasRow(n)),
        tripRowSeenByTrip: bridge.hasRow('Trip only row'),
      };
    }, sandbox.sim);
    expect(reverse.simRowsSeenByTrip, 'the trip counts none of the sandbox’s rows').toEqual(
      sandbox.sim.map(() => false));
    expect(reverse.tripRowSeenByTrip, 'but it counts its own').toBe(true);

    const back = await page.evaluate(() => {
      window.globalShellMode.set('dashboard');
      return { tripRowSeenByDashboard: window.gearPackChecklistProgress.hasRow('Trip only row') };
    });
    expect(back.tripRowSeenByDashboard, 'and the dashboard counts none of the trip’s rows').toBe(false);
  });
});
