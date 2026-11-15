/**
 * e2e/trip-designer-start-past.spec.mjs — a start that passes is noticed live.
 * ============================================================================
 *
 * User request 2026-11: "if trip designer selected start date and time is now in
 * the past, we should say so … and we need to detect that dynamically if the
 * trip designer page was open by the user and we ran out of time, then the trip
 * is now in the past."
 *
 * The countdown is the only timer on the page, so this drives it for real: a
 * start a couple of seconds out, wait, then read the pill. No page evaluation
 * is allowed to repaint it in between — that is the point of the test.
 */

import { test, expect } from '@playwright/test';

test.describe('Trip Designer notices a start that has gone past', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/', { waitUntil: 'domcontentloaded' });
    await page.evaluate(() => {
      if (window.globalShellMode && typeof window.globalShellMode.set === 'function') {
        window.globalShellMode.set('designing');
      }
    });
    await page.waitForSelector('#tripdesigner-view', { timeout: 20_000 });
    await page.waitForSelector('#td-sticky-deploy', { timeout: 20_000 });
  });

  test('the hero start pill states the past on its own', async ({ page }) => {
    const armed = await page.evaluate(() => {
      const st = window.__tripDesignerState;
      const canvas = document.getElementById('shell-canvas');
      st.origin = 'Keswick';
      st.originName = 'Keswick';
      st.activity = 'hike';
      st.durationDays = 1;
      st.crew = 'solo';
      // Two seconds out: short enough for a test, long enough to arm the pill.
      st.startDate = new Date(Date.now() + 2000).toISOString();
      if (typeof window.tdRefreshWhenSummary === 'function') window.tdRefreshWhenSummary(canvas);
      if (typeof window.tdRefreshHeroStart === 'function') window.tdRefreshHeroStart(canvas, st);
      if (typeof window.tdRefreshCompletion === 'function') window.tdRefreshCompletion(canvas, st);
      const badge = canvas.querySelector('#td-hero-start');
      const count = canvas.querySelector('#td-hero-start-count');
      return {
        hidden: badge ? badge.hidden : null,
        count: count ? count.textContent : null,
        past: badge ? badge.classList.contains('td-hero-start-past') : null,
      };
    });
    // Before the crossing: a live countdown, no past statement.
    expect(armed.hidden).toBe(false);
    expect(armed.count || '').toMatch(/s$/);
    expect(armed.past).toBe(false);

    // Nothing touches the page from here: the countdown alone must notice.
    await page.waitForFunction(() => {
      const badge = document.getElementById('td-hero-start');
      return badge && badge.classList.contains('td-hero-start-past');
    }, null, { timeout: 15_000 });

    const after = await page.evaluate(() => {
      const canvas = document.getElementById('shell-canvas');
      const badge = canvas.querySelector('#td-hero-start');
      const time = canvas.querySelector('#td-hero-start-time');
      const fix = canvas.querySelector('#td-hero-fix-past');
      const count = canvas.querySelector('#td-hero-start-count');
      return {
        past: badge.classList.contains('td-hero-start-past'),
        time: time ? time.textContent : '',
        fixShown: fix ? fix.style.display !== 'none' : null,
        countHidden: count ? count.hidden : null,
      };
    });
    expect(after.past).toBe(true);
    expect(after.time, 'the pill says it in words, not only in colour').toMatch(/Past|pasado/i);
    expect(after.fixShown, 'the Fix affordance appears with the statement').toBe(true);
    expect(after.countHidden, 'the countdown stands down').toBe(true);
  });
});
