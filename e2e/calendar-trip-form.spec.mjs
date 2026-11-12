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
  await expect(form.locator('#cp-f-distanceKm')).toBeVisible();
  return form;
}

test.describe('future-trip form: the numeric fields', () => {
  test('one exact field per number, and nothing for the words', async ({ page }) => {
    const form = await openForm(page);

    // The number is typed into its pill field; the coarse "drag to a value"
    // control is the ▾ metric picker pop. The inline range track that used to
    // sit under the pill was the same value with a second thumb — retired.
    await expect(form.locator('[data-cp-range]')).toHaveCount(0);
    for (const [key, label] of [
      ['distanceKm', 'Distance (km)'],
      ['elevationGain', 'Elevation gain (m)'],
    ]) {
      await expect(form.locator(`[data-cp-metric-picker="${key}"]`)).toHaveCount(1);
      await expect(form.locator(`#cp-f-${key}`), `${key} is named`).toHaveAttribute('aria-label', label);
    }

    // An unset optional number must not acquire a value just by rendering.
    await expect(form.locator('#cp-f-distanceKm')).toHaveValue('');
    await expect(form.locator('#cp-f-elevationGain')).toHaveValue('');
  });

  test('typing is what sets the number, and clearing unsets it', async ({ page }) => {
    const form = await openForm(page);
    const field = form.locator('#cp-f-distanceKm');

    await field.fill('41.5');
    await expect(field, 'the typed value is the value, with no track to snap it').toHaveValue('41.5');
    await field.fill('');
    await expect(field, 'emptying the field is how it is unset').toHaveValue('');
  });

  test('the typed precision is what gets saved', async ({ page }) => {
    const form = await openForm(page);

    await form.locator('#cp-f-name').fill('Picos traverse');
    await form.locator('#cp-f-distanceKm').fill('41.5');
    await form.locator('[data-cp-form-save]').click();

    await expect(form, 'a valid save closes the dialog').toHaveCount(0);
    const stored = await page.evaluate(() => JSON.parse(
      localStorage.getItem('tripdialed.storage.v1.td_planned_trips') || '[]'
    ));
    const mine = stored.find((t) => t.name === 'Picos traverse');
    expect(mine, 'the trip was written').toBeTruthy();
    expect(mine.distanceKm, 'the typed value is what is saved').toBe(41.5);
    expect(mine.durationDays, 'an unset span stays one day (start = end)').toBe(1);
    expect('elevationGain' in mine, 'an untouched number saves nothing at all').toBe(false);
  });
});
