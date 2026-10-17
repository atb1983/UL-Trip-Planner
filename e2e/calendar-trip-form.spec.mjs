/**
 * e2e/calendar-trip-form.spec.mjs — the Calendar's future-trip form, in a REAL
 * browser against the BUILT frontend.
 * ============================================================================
 * WHY THIS LIVES IN THE BROWSER SUITE
 * ----------------------------------
 * Days, Distance and Elevation are ONE value with TWO controls: a range track
 * and a text field. Four of the claims that makes are about the browser itself:
 *
 *   1. A `range` SANITISES what you assign it. Typing 41.5 km into the field
 *      leaves the thumb at 40, because the track's grid is 10 km — a jsdom or a
 *      hand-written stub stores 41.5 and reports success for a snap the browser
 *      never performs. (This file's own unit fixture had to be taught the rule.)
 *   2. The two controls MOVE EACH OTHER, live, without a repaint: the repaint is
 *      what would drop a caret mid-number, so the sync is a property write.
 *   3. A keyboard drags the track (arrows, Home/End) — a slider is a control for
 *      the keyboard too, not only for a thumb.
 *   4. A thumb gets 44px on a coarse pointer (AGENTS.md §5.2).
 *
 * WHAT IT ALSO PROVES
 * -------------------
 * That the pair does not COST precision: the value the text field holds — 41.5,
 * or 3,200 past the track's end — is what lands in the store, and an untouched
 * optional field stays absent from the record rather than saving the thumb's
 * resting position.
 *
 * The form lives in the SHARED MODAL, so this file hides only the harness's own
 * boot overlays (by id) and leaves the form's dialog alone — unlike the nav
 * spec, which can hide every overlay because it opens none.
 */

import { test, expect } from '@playwright/test';

const TRIPS = [
  { id: 'p1', name: 'Dolomites Ride', activity: 'Cycling', startDate: '2027-03-20', durationDays: 3 },
];

async function openForm(page) {
  await page.addInitScript(() => {
    try {
      localStorage.setItem('user_tier', 'pro');
      localStorage.setItem('td_locale', 'en');
    } catch (_) { /* a locked-down storage is the harness's problem, not the panel's */ }
    const style = document.createElement('style');
    // The harness has no API: its boot overlays sit over the page and would eat
    // the clicks. Named by id, so the FORM's own dialog stays interactive.
    style.textContent = '#smc-server-error, #smc-onboarding-welcome { display: none !important; }';
    const attach = () => (document.head || document.documentElement).appendChild(style);
    if (document.head) attach(); else document.addEventListener('DOMContentLoaded', attach);
  });

  await page.addInitScript((trips) => {
    try {
      localStorage.setItem('tripdialed.storage.v1.td_planned_trips', JSON.stringify(trips));
    } catch (_) { /* the harness's storage is its own problem */ }
  }, TRIPS);

  await page.goto('/', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => typeof window.CalendarPanel === 'object', null, { timeout: 20_000 });

  await page.evaluate(() => {
    // The boot overlays are hidden by the style above, NOT removed from the DOM:
    // the shared-modal stack owns them, and a form opened into a detached node
    // would never be visible.
    const shell = document.getElementById('shell');
    if (shell) shell.style.display = 'none';
    const wrapper = document.createElement('div');
    wrapper.className = 'rail-sheet-wrapper fullscreen';
    wrapper.id = 'calendar-form-probe';
    // BETWEEN the shell and the shared-modal stack (100040+): above the
    // dashboard, which would otherwise intercept every click, and below the
    // dialog this file exists to drive.
    wrapper.style.cssText = 'position:fixed;inset:0;z-index:50000;overflow:auto;background:#0b1018;';
    const slot = document.createElement('div');
    wrapper.appendChild(slot);
    document.body.insertBefore(wrapper, document.body.firstChild);
    window.CalendarPanel.mount(slot, {});
  });

  await page.locator('#calendar-form-probe [data-cp-future]').click();
  const form = page.locator('form[data-cp-form]');
  await expect(form).toBeVisible();
  // The numbers live behind the disclosure.
  await form.locator('[data-cp-form-more]').click();
  await expect(form.locator('[data-cp-range="durationDays"]')).toBeVisible();
  return form;
}

test.describe('future-trip form: the numeric fields', () => {
  test('a track and an exact field per number, and nothing for the words', async ({ page }) => {
    const form = await openForm(page);

    for (const [key, min, max, step, label] of [
      ['durationDays', '1', '60', '1', 'Days'],
      ['distanceKm', '0', '2000', '10', 'Distance (km)'],
      ['elevationGain', '0', '10000', '50', 'Elevation gain (m)'],
    ]) {
      const range = form.locator(`[data-cp-range="${key}"]`);
      await expect(range).toHaveAttribute('type', 'range');
      await expect(range).toHaveAttribute('min', min);
      await expect(range).toHaveAttribute('max', max);
      await expect(range).toHaveAttribute('step', step);
      await expect(range, `${key} is named`).toHaveAttribute('aria-label', label);
    }
    await expect(form.locator('[data-cp-range="location"]')).toHaveCount(0);
    await expect(form.locator('[data-cp-range="notes"]')).toHaveCount(0);

    // An unset optional field must not acquire a value just by rendering, and
    // its thumb rests at the start of the track.
    await expect(form.locator('#cp-f-distanceKm')).toHaveValue('');
    await expect(form.locator('[data-cp-range="distanceKm"]')).toHaveValue('0');
  });

  test('the two controls move each other, without a repaint', async ({ page }) => {
    const form = await openForm(page);
    const range = form.locator('[data-cp-range="distanceKm"]');
    const field = form.locator('#cp-f-distanceKm');

    // Keyboard on the track: one press is one step (10 km), and the field follows.
    await range.focus();
    await page.keyboard.press('ArrowRight');
    await expect(field, 'a keyboard drags the track and the field follows').toHaveValue('10');
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowRight');
    await expect(field).toHaveValue('30');
    await page.keyboard.press('Home');
    await expect(field).toHaveValue('0');

    // Typing moves the thumb — onto the nearest position the track has. 41.5 km
    // is BETWEEN two 10 km marks, so the thumb lands at 40 while the field keeps
    // the 41.5 that is actually going to be saved.
    await field.fill('41.5');
    await expect(range, 'the thumb snaps to the track, it does not hold 41.5').toHaveValue('40');
    await expect(field).toHaveValue('41.5');

    // Past the end of the track: the thumb parks at the end and the typed value
    // survives — the store and the server allow a longer trip than the track spans.
    await field.fill('3200');
    await expect(range).toHaveValue('2000');
    await expect(field).toHaveValue('3200');

    // Clearing is still the field's job (a lone track cannot express "not set").
    await field.fill('');
    await expect(range).toHaveValue('0');
    await expect(field).toHaveValue('');
  });

  test('the typed precision is what gets saved', async ({ page }) => {
    const form = await openForm(page);

    await form.locator('#cp-f-name').fill('Picos traverse');
    await form.locator('[data-cp-range="distanceKm"]').focus();
    await page.keyboard.press('ArrowRight');       // 10 km, through the track
    await form.locator('#cp-f-distanceKm').fill('41.5');   // …then typed exactly
    await form.locator('[data-cp-range="durationDays"]').focus();
    await page.keyboard.press('ArrowRight');       // 2 days
    await form.locator('[data-cp-form-save]').click();

    await expect(form, 'a valid save closes the dialog').toHaveCount(0);
    const stored = await page.evaluate(() => JSON.parse(
      localStorage.getItem('tripdialed.storage.v1.td_planned_trips') || '[]'
    ));
    const mine = stored.find((t) => t.name === 'Picos traverse');
    expect(mine, 'the trip was written').toBeTruthy();
    expect(mine.distanceKm, 'the typed 41.5 is saved, not the thumb\'s 40').toBe(41.5);
    expect(mine.durationDays, 'the track set the span').toBe(2);
    expect('elevationGain' in mine, 'an untouched track saves nothing at all').toBe(false);
  });
});

test.describe('future-trip form on a thumb', () => {
  test.use({ hasTouch: true });

  test('the track is 44px tall on a coarse pointer', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 780 });
    const form = await openForm(page);

    const heights = await form.locator('.cp-range').evaluateAll(
      (els) => els.map((el) => el.getBoundingClientRect().height)
    );
    expect(heights).toHaveLength(3);
    for (const h of heights) {
      expect(h, 'a thumb gets the whole band, not the 20px groove').toBeGreaterThanOrEqual(43.5);
    }
  });
});
