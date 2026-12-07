/**
 * e2e/hydration-autofill.spec.mjs — one press of "Auto-fill the day" stays
 * inside the day, and AUTO's checklist follows it
 * =====================================================================
 *
 * WHY THIS LIVES IN THE BROWSER SUITE
 * -----------------------------------
 * The fill wrote the TRIP's total, one serving per meal time, and never looked
 * at the day the plan was for: on a 475 kcal day it produced three ~380 kcal
 * meals — 240% of the day (user: "auto fill is not working as expected. it is
 * adding too many kcals"). No unit suite could see that, because the plan's
 * numbers and the store's write were each correct on their own; only the real
 * plan + the real library disagree.
 *
 * It also pins the pack half of the same press (user: "if the user clicks on
 * autofill when in auto mode, we need to make sure we unpack and pack the
 * elements correctly. so it is not out of sync"): under AUTO the meals it just
 * picked are on the checklist too.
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

test.describe('auto-fill', () => {
  test('keeps each day inside its target, and AUTO packs what it picks', async ({ page }) => {
    await page.goto('/', { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => !!(window.globalShellMode && window.gearPackChecklistProgress), null, { timeout: 20_000 });
    await page.evaluate(() => {
      const pad = (n) => String(n).padStart(2, '0');
      const d = new Date();
      const iso = d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate())
        + 'T' + pad(d.getHours()) + ':' + pad(d.getMinutes());
      localStorage.setItem('td_shell_designer_draft', JSON.stringify({
        created: true,
        createdAt: new Date().toISOString(),
        tripId: 'e2e-autofill-trip',
        startDate: iso,
        durationDays: 1,
        origin: 'Boulder, CO',
        destination: 'Nederland, CO',
        activity: 'hike',
        intensity: 'moderate',
        tripName: 'Auto-fill trip',
      }));
      window.globalShellMode.set('deployed');
      // AUTO is the mode that promises a checklist in step with the plan.
      if (window.gearPackChecklistProgress.setPlanMode) {
        window.gearPackChecklistProgress.setPlanMode('AUTO', []);
      }
      ['td_gear_checklist', 'td_gear_plan_rows', 'td_gear_packed_missing']
        .forEach((k) => localStorage.removeItem(k));
    });
    await page.waitForTimeout(300);
    await dismissOverlays(page);
    await page.evaluate(() => window.globalShowPanel('hydration-and-nutrition'));
    await page.waitForSelector('[data-hnp]', { timeout: 15_000 });
    await page.waitForTimeout(1000);

    const before = await page.evaluate(() => !!document.querySelector('[data-hnp-autofill]'));
    expect(before, 'the card offers the fill').toBe(true);

    await page.evaluate(() => document.querySelector('[data-hnp-autofill]').click());
    await page.waitForTimeout(1500);

    const result = await page.evaluate(() => {
      // The day's coverage lives in the SHEET STRIP now (it was moved out of
      // the card), so reading `.hnp-progress-pct` inside the card returned null
      // and this spec could never see the figure it was asserting.
      const card = document.querySelector('.hnp-card--chosen');
      const pctEl = document.querySelector('.rail-sheet-foot .hnp-coverage-pct')
        || document.querySelector('[data-hnp] .hnp-coverage-pct')
        || (card ? card.querySelector('.hnp-progress-pct') : null);
      const pctText = pctEl ? pctEl.textContent.replace(/[^0-9]/g, '') : '';
      const picks = Array.from(document.querySelectorAll('.hnp-card--chosen [data-hnp-select]'))
        .map((b) => b.getAttribute('data-hnp-select'));
      return {
        pct: pctText ? Number(pctText) : null,
        picks: picks,
        ratios: JSON.parse(localStorage.getItem('td_gear_checklist') || '{}'),
        planRows: JSON.parse(localStorage.getItem('td_gear_plan_rows') || '[]'),
      };
    });

    expect(result.picks.length, 'the fill picked meals').toBeGreaterThan(0);
    // 130% allows a slot whose lightest pick cannot fit the day at all; the old
    // whole-trip fill measured 240% on the same card.
    expect(result.pct, 'the day is not stacked past its target').not.toBeNull();
    expect(result.pct).toBeLessThanOrEqual(130);

    // AUTO's half of the same press: the meals are on the checklist.
    const checklistKeys = Object.keys(result.ratios).length;
    expect(checklistKeys, 'AUTO packs the meals the fill just picked').toBeGreaterThan(0);
    expect(result.planRows.length, 'and records the plan as their author').toBeGreaterThan(0);
  });
});
