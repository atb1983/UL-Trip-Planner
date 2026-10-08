/**
 * e2e/gear-filter-strip.spec.mjs — the Gear Pack category strip scrolls
 * horizontally ONLY.
 * ============================================================================
 *
 * User report: the `.gp-filter-bar` / `.gp-category-tabs` category strip
 * scrolled VERTICALLY as well as horizontal
 * The strip's own scroll port is grown on purpose
 * (padding + negative margin — the 44px tap-expander contract pinned in
 * GearPackWidget.tests.js), and that negative margin is exactly what
 * overflowed the OUTER `.gp-filter-bar` (its `overflow-x:auto` makes the
 * visible y-axis compute to `auto` → a vertical scrollbar on a row that
 * should only ever scroll sideways).
 *
 * Measured in the real browser against the BUILT frontend: neither element
 * may report vertical scrollability (scrollHeight > clientHeight + 1),
 * while the strip keeps horizontal scrolling (scrollWidth > clientWidth)
 * and `overflow-x: auto`.
 */

import { test, expect } from '@playwright/test';

/** Mount the pack widget into a scratch slot, forced to its full state. */
async function mountFullPack(page) {
  await page.waitForFunction(() => typeof window.mountGearPackWidget === 'function', null, { timeout: 20000 });
  await page.evaluate(() => {
    let slot = document.getElementById('gp-e2e-slot');
    if (!slot) {
      slot = document.createElement('div');
      slot.id = 'gp-e2e-slot';
      document.body.appendChild(slot);
      window.mountGearPackWidget(slot, {});
    }
    // The strip is display:none in the mini state — measure the full view.
    slot.querySelectorAll('[data-widget-state]').forEach((el) => el.setAttribute('data-widget-state', 'full'));
    slot.style.width = '560px';
  });
  await expect(page.locator('.gp-filter-bar .gp-category-tabs')).toBeVisible({ timeout: 15000 });
}

test('the category strip never scrolls vertically (horizontal only)', async ({ page }) => {
  test.setTimeout(90_000);
  const pageErrors = [];
  page.on('pageerror', (e) => pageErrors.push(String(e)));

  await page.goto('/', { waitUntil: 'domcontentloaded' });
  await mountFullPack(page);

  const measured = await page.evaluate(() => {
    const probe = (el) => {
      if (!el) return null;
      const cs = getComputedStyle(el);
      return {
        scrollHeight: el.scrollHeight,
        clientHeight: el.clientHeight,
        scrollWidth: el.scrollWidth,
        clientWidth: el.clientWidth,
        overflowX: cs.overflowX,
        overflowY: cs.overflowY,
      };
    };
    return {
      bar: probe(document.querySelector('.gp-filter-bar')),
      tabs: probe(document.querySelector('.gp-category-tabs')),
    };
  });
  console.log('[gear-filter-strip] measured:', JSON.stringify(measured));

  expect(measured.bar, '.gp-filter-bar renders').not.toBeNull();
  expect(measured.tabs, '.gp-category-tabs renders').not.toBeNull();

  // The bar must not be a vertical SCROLLER at all — this was the bug
  // (overflow-x:auto made its visible y-axis compute to auto, and the
  // tabs' -22px port-growth became 22px of vertical scroll: 68 > 46).
  expect(['auto', 'scroll'],
    '.gp-filter-bar overflow-y must not be scrollable (bar: ' + JSON.stringify(measured.bar) + ')')
    .not.toContain(measured.bar.overflowY);
  const barScrollTop = await page.evaluate(() => {
    const el = document.querySelector('.gp-filter-bar');
    el.scrollTop = 50;
    return el.scrollTop;
  });
  expect(barScrollTop, '.gp-filter-bar cannot be scrolled vertically').toBe(0);

  // The strip: no vertical overflow, horizontal scrolling stays.
  expect(measured.tabs.scrollHeight,
    '.gp-category-tabs must not scroll vertically (tabs: ' + JSON.stringify(measured.tabs) + ')')
    .toBeLessThanOrEqual(measured.tabs.clientHeight + 1);
  expect(measured.tabs.overflowX, 'the strip keeps horizontal scrolling').toBe('auto');
  expect(measured.tabs.scrollWidth,
    'the strip really overflows horizontally (scroll port is live)')
    .toBeGreaterThan(measured.tabs.clientWidth);

  expect(pageErrors, 'no uncaught page errors while mounting').toEqual([]);
});
