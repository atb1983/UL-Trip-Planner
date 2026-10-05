/**
 * e2e/widget-expand-button.spec.mjs — every widget header that has a Full
 * variant gets an expand button to the LEFT of the ⋯, and it opens that
 * widget's Full version in the right panel (PR-A12 browser suite).
 * ============================================================================
 *
 * WHY THIS NEEDS A BROWSER
 * -----------------------
 * Three of the requirements are layout/ordering facts that only a real layout
 * can answer:
 *   • the button renders to the LEFT of the ⋯, not after it or below it,
 *   • it is a real hit target — `elementFromPoint` on its centre returns it,
 *   • clicking it opens the right panel and does NOT also trip the card-level
 *     "open the full panel" handlers that many widgets attach to their own
 *     surface (the handler stops propagation precisely so one tap opens one
 *     panel).
 *
 * And the gating requirement — the button appears ONLY for widgets with a Full
 * variant — is a negative: a widget without one must show no button at all, so
 * it can never promise a view that does not exist.
 */

import { test, expect } from '@playwright/test';

async function openCleanShell(page) {
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('[data-widget] .wam-trigger', { timeout: 20_000 });
  await page.waitForTimeout(2500);
  await page.evaluate(() => {
    document.querySelectorAll('.shared-modal-overlay, .modal-overlay, .cta-spotlight')
      .forEach((el) => el.remove());
    const loader = document.getElementById('loader');
    if (loader) loader.classList.add('hidden');
  });
}

/** The expand button and the ⋯ inside every widget header, plus geometry. */
async function headerPair(page) {
  return page.evaluate(() => {
    const heads = Array.from(document.querySelectorAll('.widget .w-h'));
    const out = [];
    for (const h of heads) {
      const expand = h.querySelector('.wam-expand');
      const trigger = h.querySelector('.wam-trigger');
      const rec = { hasExpand: !!expand, hasTrigger: !!trigger };
      if (expand && trigger) {
        // `elementFromPoint` only answers for points inside the viewport, and
        // most widget headers start below the fold — so bring this one in
        // before measuring, or the hit test silently reads "not a target".
        // `behavior: 'instant'` is REQUIRED: the shell sets smooth scrolling,
        // and a default `scrollIntoView` then returns BEFORE the scroll
        // settles, so the rect is measured at the old position and the hit
        // test fails on a button that is in fact perfectly clickable.
        expand.scrollIntoView({ block: 'center', behavior: 'instant' });
        const re = expand.getBoundingClientRect();
        const rt = trigger.getBoundingClientRect();
        rec.expandLeftOfTrigger = re.right <= rt.left + 1;
        rec.overlaps = !(re.right <= rt.left || rt.right <= re.left);
        rec.boxW = Math.round(re.width);
        rec.boxH = Math.round(re.height);
        rec.inViewport = re.top >= 0 && re.bottom <= innerHeight && re.left >= 0;
        const cx = Math.round(re.left + re.width / 2);
        const cy = Math.round(re.top + re.height / 2);
        const hit = document.elementFromPoint(cx, cy);
        rec.expandIsHitTarget = !!hit && (hit === expand || expand.contains(hit));
        rec.label = expand.getAttribute('aria-label');
        rec.widget = expand.getAttribute('data-wam-expand');
      }
      out.push(rec);
    }
    return out;
  });
}

test.describe('widget header expand button', () => {
  test.beforeEach(async ({ page }) => { await openCleanShell(page); });

  test('it renders left of the ⋯, is hit-testable, and carries a name', async ({ page }) => {
    const pairs = (await headerPair(page)).filter((p) => p.hasExpand);
    expect(pairs.length).toBeGreaterThan(0);

    // Widgets on dashboard sections that are not the active tab are in the DOM
    // with a ZERO box — they are present, not clickable, and no pointer can
    // reach them. Asserting hit-testing on those would be asserting that a
    // hidden control is visible. Ordering is still asserted for all of them.
    const rendered = pairs.filter((p) => p.boxW > 0 && p.boxH > 0);
    expect(rendered.length, 'at least one widget header is on screen').toBeGreaterThan(0);

    for (const p of pairs) {
      expect(p.overlaps, 'the expand button must not sit on top of the ⋯').toBe(false);
      expect(p.expandLeftOfTrigger, 'the expand button must render LEFT of the ⋯').toBe(true);
      expect(p.label).toBeTruthy();
      expect(p.widget).toBeTruthy();
    }
    for (const p of rendered) {
      expect(p.inViewport, 'the header was scrolled into view before measuring').toBe(true);
      expect(p.expandIsHitTarget, 'a real pointer hits the expand button').toBe(true);
    }
  });

  test('clicking it opens that widget in the right panel, exactly once', async ({ page }) => {
    const target = await page.evaluate(() => {
      const expand = document.querySelector('.wam-expand');
      if (!expand) return null;
      expand.scrollIntoView({ block: 'center' });
      const r = expand.getBoundingClientRect();
      return {
        widget: expand.getAttribute('data-wam-expand'),
        x: r.left + r.width / 2,
        y: r.top + r.height / 2,
      };
    });
    expect(target, 'at least one widget renders an expand button').not.toBeNull();

    await page.mouse.click(target.x, target.y);
    await page.waitForTimeout(900);

    const state = await page.evaluate(() => {
      const insp = window.globalRightInspector;
      const slot = document.getElementById('shell-inspector');
      const r = slot ? slot.getBoundingClientRect() : null;
      return {
        inspectorOpen: !!(insp && insp.isOpen),
        activePanelId: insp ? insp._activePanelId : null,
        slotWidth: r ? Math.round(r.width) : null,
        // The ⋯ menu must NOT have opened: the expand button stops
        // propagation, and a click that also opened the menu would mean the
        // two controls share one hit area.
        anyMenuOpen: !!document.querySelector('.wam-menu[data-open="true"], .wam-menu:not([hidden])'),
      };
    });

    expect(state.slotWidth).toBeGreaterThan(0);
    expect(state.inspectorOpen).toBe(true);
    expect(state.activePanelId).toBeTruthy();
    // The panel belongs to THIS widget, not to some other Full view.
    expect(String(state.activePanelId)).toContain(String(target.widget).replace(/Full$/, ''));
    expect(state.anyMenuOpen).toBe(false);
  });

  test('a widget with no Full variant gets no button', async ({ page }) => {
    // Every rendered expand button must name a widget that actually has a
    // Full variant. If the predicate ever returned true for a widget without
    // one, this is where it shows.
    const stray = await page.evaluate(() => {
      const has = window.globalHasWidgetFullPanel;
      if (typeof has !== 'function') return { checked: 0, stray: ['predicate missing'] };
      const strays = [];
      let checked = 0;
      document.querySelectorAll('.wam-expand').forEach((el) => {
        const name = el.getAttribute('data-wam-expand');
        checked++;
        if (has(name) !== true) strays.push(name);
      });
      return { checked, stray: strays };
    });
    expect(stray.checked).toBeGreaterThan(0);
    expect(stray.stray).toEqual([]);
  });
});