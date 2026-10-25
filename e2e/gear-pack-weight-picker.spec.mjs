/**
 * e2e/gear-pack-weight-picker.spec.mjs — the pack row's inline weight picker.
 * ============================================================================
 *
 * WHY THIS LIVES IN THE BROWSER SUITE
 * -----------------------------------
 * Two user-reported failures, both invisible to a VM sandbox:
 *
 *   1. "the popover shows way offscreen." The dialog opened as a
 *      `position:absolute; inset:0` child of the card, so it was laid out
 *      against the nearest POSITIONED ancestor — the scrolling AT canvas — and
 *      painted wherever that ancestor sat, far from the row whose weight was
 *      pressed. Only a real layout engine can decide where a box lands.
 *   2. "the item is not updated either with the new value." A packed
 *      NOT-IN-CLOSET placeholder is not in the pack list until the ghost merge
 *      runs, so an override applied before that merge matched no row. That half
 *      is also unit-covered (`GearPackWidget.tests.js`: "packed placeholders are
 *      merged BEFORE the overrides are applied"), but the two are one journey —
 *      click the row's grams, type a weight, confirm — and the row must read it
 *      back.
 *
 * The fixture boots a DEPLOYED trip in MANUAL mode (the user's own list) and
 * mounts the v2 card inside a 4000px-tall positioned wrapper scrolled 1200px
 * down: the geometry under which the absolute positioning bug was visible.
 */

import { test, expect } from '@playwright/test';

async function stripFirstRunOverlays(page) {
  await page.evaluate(() => {
    for (const sel of ['.shared-modal-overlay', '.modal-overlay', '.cta-spotlight']) {
      document.querySelectorAll(sel).forEach((el) => el.remove());
    }
  });
}

/** Boot a deployed MANUAL pack and mount the v2 card in a tall scrolled canvas. */
async function boot(page, seed) {
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  await stripFirstRunOverlays(page);
  await page.waitForFunction(
    () => !!(window.globalShellMode && window.gearPackChecklistProgress && typeof window.mountGearPackWidget === 'function'),
    null,
    { timeout: 20_000 },
  );

  await page.evaluate((seed) => {
    const pad = (n) => String(n).padStart(2, '0');
    const d = new Date();
    const iso = d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate())
      + 'T' + pad(d.getHours()) + ':' + pad(d.getMinutes());
    localStorage.setItem('td_shell_designer_draft', JSON.stringify({
      created: true,
      createdAt: new Date().toISOString(),
      tripId: 'e2e-weight-picker-trip',
      startDate: iso,
      durationDays: 2,
      origin: 'Boulder, CO',
      destination: 'Nederland, CO',
      activity: 'hike',
      intensity: 'moderate',
      tripName: 'Weight picker trip',
    }));
    window.globalShellMode.set('deployed');
    if (window.gearPackChecklistProgress.setPlanMode) {
      window.gearPackChecklistProgress.setPlanMode('MANUAL', []);
    }
    for (const [key, value] of Object.entries(seed)) localStorage.setItem(key, JSON.stringify(value));
    localStorage.removeItem('td_gear_pack_weight_overrides');
    const wrap = document.createElement('div');
    wrap.id = 'gp-e2e-wrap';
    wrap.style.cssText = 'position:relative;height:4000px;padding-top:1200px;';
    document.body.appendChild(wrap);
    const slot = document.createElement('div');
    slot.id = 'gp-e2e-slot';
    wrap.appendChild(slot);
    window.mountGearPackWidget(slot, { summaryV2: true });
    window.scrollTo(0, 1200);
  }, seed);
}

/** Drive the canonical picker's slider, then confirm. */
async function setWeightAndConfirm(page, grams) {
  await page.evaluate((g) => {
    const range = document.querySelector('#gpw-gp-e2e-slot-range');
    if (!range) throw new Error('the canonical weight picker did not mount');
    range.value = String(g);
    range.dispatchEvent(new Event('input', { bubbles: true }));
  }, grams);
  await page.waitForTimeout(120);
  await page.locator('#gpw-gp-e2e-slot-confirm').click();
  await page.waitForTimeout(1200);
}

test('the picker is a viewport dialog and writes an owned row', async ({ page }) => {
  test.setTimeout(90_000);
  const pageErrors = [];
  page.on('pageerror', (e) => pageErrors.push(String(e)));

  await boot(page, {
    td_gear_closet: [
      { name: 'Daypack 20–25 L', item: 'Daypack 20–25 L', category: 'Backpack', weight: 0 },
      { name: 'Trail Shoes', item: 'Trail Shoes', category: 'Clothing', weight: 400 },
    ],
    td_gear_checklist: { 'Daypack 20–25 L': true, 'Trail Shoes': true },
  });

  const weightEl = page.locator('[data-gp-wt-name="Daypack 20–25 L"]').first();
  await expect(weightEl, 'the row must be on the checklist').toBeVisible({ timeout: 10_000 });
  await weightEl.dispatchEvent('click');
  await page.waitForTimeout(600);

  const geom = await page.evaluate(() => {
    const overlay = document.querySelector('.gp-weight-overlay');
    const popover = document.querySelector('.gp-weight-popover');
    const rect = popover ? popover.getBoundingClientRect() : null;
    return {
      parent: overlay && overlay.parentElement ? overlay.parentElement.tagName : null,
      modal: !!(overlay && overlay.classList.contains('gp-weight-overlay--modal')),
      hidden: !!(overlay && overlay.hidden),
      rect: rect ? { top: rect.top, h: rect.height } : null,
      vh: window.innerHeight,
    };
  });

  expect(geom.hidden, 'the dialog must be open').toBe(false);
  expect(geom.parent, 'the dialog must be teleported to <body>').toBe('BODY');
  expect(geom.modal, 'and pinned to the viewport').toBe(true);
  expect(geom.rect, 'the popover must have a box').not.toBeNull();
  // The row was 1200px below the fold: an absolutely-positioned dialog lands
  // outside the viewport, a fixed one is centred in it.
  expect(geom.rect.top, 'popover top inside the viewport').toBeGreaterThanOrEqual(0);
  expect(geom.rect.top + geom.rect.h, 'popover bottom inside the viewport')
    .toBeLessThanOrEqual(geom.vh + 1);

  await setWeightAndConfirm(page, 900);

  const after = await page.evaluate(() => ({
    overrides: localStorage.getItem('td_gear_pack_weight_overrides'),
    text: (document.querySelector('[data-gp-wt-name="Daypack 20–25 L"]') || {}).textContent || '',
    open: !!document.querySelector('.gp-weight-overlay:not([hidden])'),
  }));

  expect(after.text.trim(), 'the row must show the new weight').toBe('900 g');
  expect(after.overrides, 'and the override must be stored').toContain('900');
  expect(after.open, 'confirm must close the dialog').toBe(false);
  expect(pageErrors, 'no uncaught page errors during the flow').toEqual([]);
});

test('a weight typed on a packed placeholder updates that row', async ({ page }) => {
  test.setTimeout(90_000);
  const pageErrors = [];
  page.on('pageerror', (e) => pageErrors.push(String(e)));

  await boot(page, {
    td_gear_closet: [],
    td_gear_checklist: { 'Daypack 20–25 L': true },
    td_gear_packed_missing: { 'Daypack 20–25 L': { cat: 'Backpack', wt: 0 } },
  });

  const weightEl = page.locator('[data-gp-wt-name="Daypack 20–25 L"]').first();
  await expect(weightEl, 'the packed placeholder row must be on the checklist').toBeVisible({ timeout: 10_000 });
  await weightEl.dispatchEvent('click');
  await page.waitForTimeout(600);
  await setWeightAndConfirm(page, 900);

  const after = await page.evaluate(() => ({
    overrides: localStorage.getItem('td_gear_pack_weight_overrides'),
    text: (document.querySelector('[data-gp-wt-name="Daypack 20–25 L"]') || {}).textContent || '',
  }));

  expect(after.text.trim(), 'the placeholder row must show the typed weight').toBe('900 g');
  expect(after.overrides).toContain('900');
  expect(pageErrors).toEqual([]);
});
