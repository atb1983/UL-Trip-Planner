/**
 * e2e/hydration-pack-single-row.spec.mjs — a row's 🎒 packs THAT row
 * =====================================================================
 *
 * WHY THIS LIVES IN THE BROWSER SUITE
 * -----------------------------------
 * Two defects the report named, both about which rows one press may write:
 *
 *   "I clicked on the first row´s add to pack but it adds all the rest instead"
 *   "meal planner tapping on ´In pack´ button closes the panel (dashboard mode)"
 *
 * The first was a real code path, not a coincidence: the derived row's control
 * called the plan's WHOLE reconcile (`syncPlanRows`), so one tap landed every
 * row beside it on the checklist. The second is a claim about the panel staying
 * mounted, which only the real shell can answer.
 *
 * It also pins the surface rule for the new MANUAL controls on the dashboard:
 * they write the SIMULATOR's checklist (`td_gear_sim_*`) and never the trip's.
 */

import { test, expect } from '@playwright/test';

async function dismissOverlays(page) {
  await page.evaluate(() => {
    document.querySelectorAll('.shared-modal-overlay, .modal-overlay, .cta-spotlight')
      .forEach((el) => el.remove());
    const loader = document.getElementById('loader');
    if (loader) loader.classList.add('hidden');
  });
}

/** Boot with a trip (deployed) or without one (dashboard), MANUAL, packs empty. */
async function boot(page, mode) {
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => !!(window.globalShellMode && window.gearPackChecklistProgress), null, { timeout: 20_000 });
  await page.evaluate((m) => {
    if (m === 'deployed') {
      const pad = (n) => String(n).padStart(2, '0');
      const d = new Date();
      const iso = d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate())
        + 'T' + pad(d.getHours()) + ':' + pad(d.getMinutes());
      localStorage.setItem('td_shell_designer_draft', JSON.stringify({
        created: true,
        createdAt: new Date().toISOString(),
        tripId: 'e2e-pack-row-trip',
        startDate: iso,
        durationDays: 2,
        origin: 'Boulder, CO',
        destination: 'Nederland, CO',
        activity: 'hike',
        intensity: 'moderate',
        tripName: 'Pack row trip',
      }));
    }
    window.globalShellMode.set(m);
  }, mode);
  await page.waitForTimeout(300);
  await page.evaluate(() => {
    if (window.gearPackChecklistProgress.setPlanMode) {
      // MANUAL is the user's own list: it is the only mode that offers the
      // row's own pack control.
      window.gearPackChecklistProgress.setPlanMode('MANUAL', []);
    }
    // AUTO may have reconciled rows into this surface's pack during boot; the
    // measurement starts from an empty one.
    ['td_gear_checklist', 'td_gear_plan_rows', 'td_gear_packed_missing',
      'td_gear_sim_checklist', 'td_gear_sim_plan_rows', 'td_gear_sim_packed_missing']
      .forEach((k) => localStorage.removeItem(k));
  });
  await page.waitForTimeout(200);
  await dismissOverlays(page);
  await page.evaluate(() => window.globalShowPanel('hydration-and-nutrition'));
  await page.waitForSelector('[data-hnp]', { timeout: 15_000 });
  await page.waitForTimeout(900);
}

/** The pack lists, read the way the app stores them. */
function packLists(page) {
  return page.evaluate(() => ({
    sim: Object.keys(JSON.parse(localStorage.getItem('td_gear_sim_checklist') || '{}')),
    trip: Object.keys(JSON.parse(localStorage.getItem('td_gear_checklist') || '{}')),
  }));
}

test.describe('the planner packs one row at a time', () => {
  for (const mode of ['dashboard', 'deployed']) {
    test(`a row's 🎒 writes that row only — ${mode}`, async ({ page }) => {
      await boot(page, mode);

      const rows = await page.evaluate(() => Array.from(document.querySelectorAll('[data-hnp-pack-row]'))
        .map((b) => b.getAttribute('data-hnp-pack-row')));
      expect(rows.length, 'the carried section offers its rows').toBeGreaterThan(1);
      expect(await page.evaluate(() => document.querySelectorAll('[data-hnp-adj][data-hnp-adj-dir]').length),
        'MANUAL also offers the amount steppers').toBeGreaterThan(0);

      const pressed = await page.evaluate(() => {
        const btn = document.querySelector('[data-hnp-pack-row]');
        const name = btn.getAttribute('data-hnp-pack-row');
        btn.click();
        return name;
      });
      await page.waitForTimeout(800);

      expect(await page.evaluate(() => !!document.querySelector('[data-hnp]')),
        'the panel stays open after a pack press').toBe(true);

      const lists = await packLists(page);
      if (mode === 'dashboard') {
        expect(lists.sim, 'the sandbox holds exactly the pressed row').toEqual([pressed]);
        expect(lists.trip, 'and the trip’s pack is untouched').toEqual([]);
      } else {
        expect(lists.trip, 'the trip holds exactly the pressed row').toEqual([pressed]);
        expect(lists.sim, 'and the sandbox is untouched').toEqual([]);
      }
    });
  }
});
