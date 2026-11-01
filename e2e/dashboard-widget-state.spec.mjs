/**
 * e2e/dashboard-widget-state.spec.mjs — a widget's collapsed/expanded choice
 * survives a page reload, in the built app.
 * ============================================================================
 *
 * The unit suites pin the two halves separately (WidgetRegistry writes
 * `td_widget_state`; DashboardView's deferred pass re-applies it), and the
 * feature was still reported dead: the DOM collapsed, nothing came back on the
 * next load. Only a reload answers that, because the failure lives in the seam
 * between "the slot looks mini now" and "the next mount knows it should be".
 *
 * Two properties:
 *   1. Collapsing writes the choice (localStorage) and the reload honours it.
 *   2. Expanding writes the choice TOO, and the deferred re-apply passes (they
 *      run at 500ms and 1500ms after arrange) do not put it back to the
 *      "Everything else" default. Expanding an Everything-else card used to be
 *      re-collapsed a second later, which reads exactly like "not persisting".
 */

import { test, expect } from '@playwright/test';

/** The harness's own modals (onboarding, RPC diagnostics) block pointer input. */
async function dismissOverlays(page) {
  await page.evaluate(() => {
    document.querySelectorAll('.shared-modal-overlay, .modal-overlay, .cta-spotlight')
      .forEach((el) => el.remove());
    const loader = document.getElementById('loader');
    if (loader) loader.classList.add('hidden');
  });
}

async function boot(page) {
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('.rail-tab', { timeout: 20_000 });
  await page.waitForSelector('#dw-focus-grid [data-widget] .w-h, #dw-secondary-grid [data-widget] .w-h',
    { timeout: 25_000, state: 'attached' });
  await dismissOverlays(page);
}

/** The state the DOM and the store agree on for one slot. */
async function readSlot(page, name) {
  return page.evaluate((widgetName) => {
    const slot = document.querySelector('[data-widget="' + widgetName + '"]');
    if (!slot) return null;
    const wrapper = slot.querySelector(':scope > .widget');
    let stored = {};
    try { stored = JSON.parse(localStorage.getItem('td_widget_state') || '{}'); } catch (_) { stored = {}; }
    return {
      slotState: slot.getAttribute('data-widget-state'),
      wrapperState: wrapper ? wrapper.getAttribute('data-widget-state') : null,
      stored: stored[widgetName] || null,
    };
  }, name);
}

/**
 * A widget card the user can actually tap: the FIRST visible slot whose header
 * has a real box. Header taps are the canonical toggle (BaseWidget's capture
 * handler), so this drives the same path a user's finger does.
 */
async function pickCard(page) {
  return page.evaluate(() => {
    const slots = document.querySelectorAll('#dw-focus-grid [data-widget], #dw-secondary-grid [data-widget]');
    for (const slot of slots) {
      if (slot.style.display === 'none') continue;
      const head = slot.querySelector('.widget .w-h');
      if (!head) continue;
      head.scrollIntoView({ block: 'center', behavior: 'instant' });
      const r = head.getBoundingClientRect();
      if (!r.width || !r.height) continue;
      const x = Math.round(r.left + Math.min(r.width / 2, 60));
      const y = Math.round(r.top + r.height / 2);
      const hit = document.elementFromPoint(x, y);
      // A control inside the header (⋯ / ⛶) keeps its own click; aim at the
      // title area instead, which the capture handler owns.
      if (hit && hit.closest && hit.closest('button')) continue;
      return { name: slot.getAttribute('data-widget'), x, y };
    }
    return null;
  });
}

async function toggle(page) {
  const card = await pickCard(page);
  expect(card, 'the dashboard renders at least one widget card').not.toBeNull();
  await page.mouse.click(card.x, card.y);
  return card.name;
}

test.describe('dashboard widget collapse state — survives a reload', () => {
  test.beforeEach(async ({ page }) => { await boot(page); });

  test('a collapsed card comes back collapsed', async ({ page }) => {
    const name = await toggle(page);
    await page.waitForFunction((n) => {
      const slot = document.querySelector('[data-widget="' + n + '"]');
      return !!slot && slot.getAttribute('data-widget-state') === 'mini';
    }, name, { timeout: 5_000 });

    const after = await readSlot(page, name);
    expect(after.stored, 'the collapse is written to td_widget_state').toBe('mini');
    expect(after.wrapperState, 'the .widget wrapper carries the state (the CSS keys off it)').toBe('mini');

    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForSelector('[data-widget="' + name + '"] .w-h', { timeout: 25_000, state: 'attached' });
    // The deferred re-apply passes land at 500ms and 1500ms.
    await page.waitForTimeout(2_000);
    const reloaded = await readSlot(page, name);
    expect(reloaded.slotState, 'the reload restores the collapsed card').toBe('mini');
    expect(reloaded.wrapperState, 'and its wrapper, so the mini row is what paints').toBe('mini');
  });

  test('an expanded card stays expanded through the deferred passes', async ({ page }) => {
    const name = await toggle(page);
    await page.waitForFunction((n) => {
      const slot = document.querySelector('[data-widget="' + n + '"]');
      return !!slot && slot.getAttribute('data-widget-state') === 'mini';
    }, name, { timeout: 5_000 });

    // Expand it again — the choice is 'expanded', not "delete the entry".
    await toggle(page);
    await page.waitForFunction((n) => {
      const slot = document.querySelector('[data-widget="' + n + '"]');
      return !!slot && slot.getAttribute('data-widget-state') === 'expanded';
    }, name, { timeout: 5_000 });

    const after = await readSlot(page, name);
    expect(after.stored, 'expanding is stored as the user choice too').toBe('expanded');

    // Past both deferred passes: a "default mini" fallback would undo it here.
    await page.waitForTimeout(2_000);
    const settled = await readSlot(page, name);
    expect(settled.slotState, 'nothing re-collapses it a second after the tap').toBe('expanded');

    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForSelector('[data-widget="' + name + '"] .w-h', { timeout: 25_000, state: 'attached' });
    await page.waitForTimeout(2_000);
    const reloaded = await readSlot(page, name);
    // "Expanded" is the ABSENCE of the attribute (the registry removes it from
    // the wrapper on expand), so the claim to check is "not mini" — and the
    // stored choice itself, which is what a later re-apply reads.
    expect(reloaded.stored, 'the expanded choice is still in td_widget_state').toBe('expanded');
    expect(reloaded.slotState, 'the reload does not put the card back to mini').not.toBe('mini');
  });
});
