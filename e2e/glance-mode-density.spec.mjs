/**
 * e2e/glance-mode-density.spec.mjs — PR-15. The glance-mode density dial,
 * driven the way the user drives it: the ⚙ Customize popover's switch.
 * ============================================================================
 *
 * WHY THIS NEEDS A BROWSER
 * ------------------------
 * Three of the four claims are only true of a rendered page:
 *   • every card on the canvas becomes a one-line (mini) summary — a DOM state
 *     the widget registry writes, not a stored flag;
 *   • the preference survives a RELOAD and re-collapses the canvas at boot;
 *   • switching the dial off puts the user's OWN layout back — the exact
 *     slot→state map that was on screen before the dial went on. That one is
 *     the whole point of remembering instead of "expand everything", and only
 *     the composed app can prove it.
 *
 * Interaction mechanics follow the sibling PR-14 spec: measured raw-pointer
 * clicks (the widget registry re-renders these cards, and `locator.click()`
 * actionability can starve on a moving target), readiness conditions instead
 * of fixed sleeps where a condition exists, and one batched evaluate per read.
 */

import { test, expect } from '@playwright/test';

/** Open the shell and settle every deferred pass (the arrange re-applies at 500/1500ms). */
async function bootShell(page) {
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#dashboard-btn-customize', { timeout: 20_000 });
  await page.waitForSelector('#dw-focus-grid [data-widget]', { timeout: 20_000 });
  await dismissOverlays(page);
  await page.waitForTimeout(2000);
  await dismissOverlays(page);
}

async function dismissOverlays(page) {
  await page.evaluate(() => {
    document.querySelectorAll('.shared-modal-overlay, .modal-overlay, .cta-spotlight')
      .forEach((el) => el.remove());
    const loader = document.getElementById('loader');
    if (loader) loader.classList.add('hidden');
  });
}

/**
 * Click an element's centre with REAL pointer input, measured first.
 * `behavior: 'instant'` matters: the shell sets smooth scrolling, and a
 * default scrollIntoView returns before the scroll settles.
 */
async function clickCentre(page, selector) {
  const box = await page.evaluate((sel) => {
    const el = document.querySelector(sel);
    if (!el) return null;
    el.scrollIntoView({ block: 'center', behavior: 'instant' });
    const r = el.getBoundingClientRect();
    return {
      x: Math.round(r.left + r.width / 2),
      y: Math.round(r.top + r.height / 2),
      w: Math.round(r.width),
      h: Math.round(r.height),
    };
  }, selector);
  if (!box || box.w <= 0 || box.h <= 0) throw new Error('no clickable box for ' + selector);
  await page.mouse.click(box.x, box.y);
  return box;
}

/** Every card of the dashboard's two grids, as { slotId: state }. */
async function readCards(page) {
  return page.evaluate(() => {
    const out = {};
    ['dw-focus-grid', 'dw-secondary-grid'].forEach((gridId) => {
      const grid = document.getElementById(gridId);
      if (!grid) return;
      grid.querySelectorAll('[data-widget]').forEach((el) => {
        if (!el.id) return;
        if (!(el.offsetWidth || el.offsetHeight)) return; // not rendered ⇒ not a card the user sees
        out[el.id] = el.getAttribute('data-widget-state') || 'expanded';
      });
    });
    return out;
  });
}

/** Open the shared Customize popover and wait for its glance-mode row. */
async function openCustomize(page) {
  await clickCentre(page, '#dashboard-btn-customize');
  await page.waitForSelector('#dw-customize-menu [data-dwc-action="glance"]', {
    state: 'visible',
    timeout: 10_000,
  });
}

test.describe('Glance-mode density dial (PR-15)', () => {
  test('the Customize switch collapses every card, persists, and puts the layout back', async ({ page }) => {
    await bootShell(page);

    const before = await readCards(page);
    expect(Object.keys(before).length, 'the dashboard renders widget cards').toBeGreaterThan(0);
    expect(Object.values(before).filter((s) => s === 'expanded').length,
      'the default canvas has some cards open, so a "collapse everything" claim is meaningful')
      .toBeGreaterThan(0);

    // ── Turn the dial on, through the control the user has ────────────────
    await openCustomize(page);
    const row = page.locator('#dw-customize-menu [data-dwc-action="glance"]');
    await expect(row, 'the dial reports its state to assistive tech').toHaveAttribute('aria-checked', 'false');
    await clickCentre(page, '#dw-customize-menu [data-dwc-action="glance"]');
    await expect(row, 'the row reflects the new state without reopening the popover')
      .toHaveAttribute('aria-checked', 'true');

    const off = await readCards(page);
    for (const slot of Object.keys(off)) {
      expect(off[slot], `card ${slot} is a one-line summary while the dial is on`).toBe('mini');
    }

    // The preference is the documented shape, and the DOM mirror is set.
    expect(await page.evaluate(() => localStorage.getItem('td_glance_mode')))
      .toBe('{"enabled":true}');
    expect(await page.evaluate(() => document.documentElement.getAttribute('data-glance')))
      .toBe('on');

    // ── Turn it off: the user's OWN layout comes back, slot for slot ──────
    // Same session, same widgets — so this compares against a baseline the
    // page never had to reconstruct (nothing here depends on a reload being
    // byte-identical to the first paint).
    await clickCentre(page, '#dw-customize-menu [data-dwc-action="glance"]');
    await expect(row, 'the row flips back').toHaveAttribute('aria-checked', 'false');
    await page.waitForTimeout(1800); // let the deferred re-apply passes settle
    expect(await page.evaluate(() => localStorage.getItem('td_glance_mode')))
      .toBe('{"enabled":false}');
    expect(await page.evaluate(() => document.documentElement.getAttribute('data-glance')))
      .toBe('off');

    const restored = await readCards(page);
    expect(Object.values(restored).filter((s) => s === 'expanded').length,
      'the open cards are open again').toBeGreaterThan(0);
    for (const slot of Object.keys(before)) {
      expect(restored[slot], `card ${slot} is back to the state it had before the dial`)
        .toBe(before[slot]);
    }

    // ── And the preference survives a reload, re-collapsing at boot ───────
    await clickCentre(page, '#dw-customize-menu [data-dwc-action="glance"]');
    expect(await page.evaluate(() => localStorage.getItem('td_glance_mode')))
      .toBe('{"enabled":true}');

    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForSelector('#dw-focus-grid [data-widget]', { timeout: 20_000 });
    await page.waitForTimeout(2000);
    expect(await page.evaluate(() => !!(window.GlanceMode && window.GlanceMode.isEnabled())),
      'the dial is read back as on after the reload').toBe(true);
    const afterReload = await readCards(page);
    expect(Object.keys(afterReload).length, 'the reloaded canvas has cards').toBeGreaterThan(0);
    for (const slot of Object.keys(afterReload)) {
      expect(afterReload[slot], `card ${slot} is collapsed after the reload too`).toBe('mini');
    }
  });
});
