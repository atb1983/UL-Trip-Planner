/**
 * e2e/calendar-nav.spec.mjs — the Calendar sheet's month nav, in a REAL browser
 * against the BUILT frontend.
 * ============================================================================
 * WHY THIS LIVES IN THE BROWSER SUITE
 * ----------------------------------
 * Three of this row's contracts cannot be seen by the unit suite:
 *
 *   1. FOCUS SURVIVES A STEP. Every nav action repaints `[data-cp-body]`, which
 *      REPLACES the buttons the user just pressed. Before the `_refocusNav`
 *      seam, pressing `›` moved the grid to November and dropped focus on
 *      `<body>` — a keyboard user lost their place on every single step, and
 *      the new month was never announced. That is a claim about
 *      `document.activeElement` after a real key press, so it needs a browser.
 *      (Measured, not assumed: this file failed against the old build.)
 *   2. THE ROW IS THREE TARGETS. `‹`, the label button and `›`, plus Today —
 *      the year steps live inside the picker, which is why the row has width
 *      for the thumb floor at 320px.
 *   3. THE THUMB FLOOR IS MET. `@media (pointer: coarse)` grows the controls to
 *      44×44 (AGENTS.md §5.2). The unit suite can assert the CSS text; only the
 *      browser can say what a thumb actually meets.
 *
 * WHY IT MOUNTS THE PANEL DIRECTLY
 * --------------------------------
 * The harness does not register the Pro rail surfaces, so `globalShowPanel`
 * has nothing to open. This file therefore mounts `window.CalendarPanel` into a
 * `.rail-sheet-wrapper.fullscreen` exactly as the inspector would — the wrapper
 * is what makes the full pane (`display:none` until `.fullscreen`) render, and
 * it is the only thing the shell contributes to what is measured here.
 *
 * The boot overlay (`#smc-onboarding-welcome`) is removed first: it is a focus
 * trap, and a trap would eat the key presses this file exists to send.
 */

import { test, expect } from '@playwright/test';

const SEED = {
  // One trip, so the panel paints the month grid (its empty state has no nav).
  trips: [
    { id: 'p1', name: 'Dolomites Ride', activity: 'Cycling', startDate: '2026-10-20', durationDays: 3 },
  ],
};

/** Seed a trip, boot, and mount the panel into a fullscreen sheet. */
async function mountPanel(page) {
  await page.addInitScript((seed) => {
    try {
      localStorage.setItem('user_tier', 'pro');
      localStorage.setItem('td_locale', 'en');
      localStorage.setItem('tripdialed.storage.v1.td_planned_trips', JSON.stringify(seed.trips));
    } catch (_) { /* a locked-down storage is the harness's problem, not the panel's */ }
    // The harness has no API, so the app's own "server error" modal mounts and
    // covers the viewport — it would swallow every click aimed at the panel this
    // file mounts outside the shell. Taken out of the pointer path, not
    // asserted away: what this file tests is the nav, and the overlay is not it.
    const style = document.createElement('style');
    style.textContent = '.shared-modal-overlay, .smc-overlay { display: none !important; }';
    const attach = () => (document.head || document.documentElement).appendChild(style);
    if (document.head) attach(); else document.addEventListener('DOMContentLoaded', attach);
  }, SEED);

  await page.goto('/', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => typeof window.CalendarPanel === 'object', null, { timeout: 20_000 });

  await page.evaluate(() => {
    document.querySelectorAll('.smc-overlay, .shared-modal-overlay').forEach((n) => n.remove());
    // The harness's dashboard shell is hidden: this file mounts its own sheet,
    // and two stacked surfaces would make the shell — not the panel — the thing
    // a click lands on. Nothing below measures the shell.
    const shell = document.getElementById('shell');
    if (shell) shell.style.display = 'none';
    const wrapper = document.createElement('div');
    wrapper.className = 'rail-sheet-wrapper fullscreen';
    wrapper.id = 'calendar-nav-probe';
    // Full-viewport, above the shell: the real sheet is an overlay, and this is
    // what keeps the harness's dashboard from being the element a click hits.
    wrapper.style.cssText = 'position:fixed;inset:0;z-index:2147483000;overflow:auto;background:#0b1018;';
    const slot = document.createElement('div');
    wrapper.appendChild(slot);
    document.body.insertBefore(wrapper, document.body.firstChild);
    window.CalendarPanel.mount(slot, {});
  });

  await expect(page.locator('#calendar-nav-probe .cp-nav')).toBeVisible({ timeout: 10_000 });
}

/** The focused element, described without serialising a live node. */
function active(page) {
  return page.evaluate(() => {
    const a = document.activeElement;
    return {
      tag: a ? a.tagName : null,
      mark: (a && a.dataset && Object.keys(a.dataset)[0]) || null,
      insideBody: !!(a && a.closest && a.closest('[data-cp-body]')),
    };
  });
}

async function monthLabel(page) {
  return (await page.locator('#calendar-nav-probe .cp-nav-lbl').innerText()).trim();
}

test.describe('calendar nav', () => {
  test('is three step targets and Today — the year path lives in the picker', async ({ page }) => {
    await mountPanel(page);

    const controls = await page.locator('#calendar-nav-probe .cp-nav').evaluate((nav) => ({
      step: Array.from(nav.querySelectorAll('.cp-nav-step button')).map((b) => ({
        prev: b.hasAttribute('data-cp-prev'),
        next: b.hasAttribute('data-cp-next'),
        picker: b.hasAttribute('data-cp-picker'),
        group: nav.querySelector('.cp-nav-step').getAttribute('role'),
        groupLabel: nav.querySelector('.cp-nav-step').getAttribute('aria-label'),
        title: b.getAttribute('title'),
      })),
      yearSteps: nav.querySelectorAll('[data-cp-prev-year], [data-cp-next-year]').length,
      today: !!nav.querySelector('[data-cp-today]'),
    }));

    expect(controls.step.length, 'the stepper has three controls').toBe(3);
    expect(controls.step.map((s) => s.prev || s.next || s.picker)).toEqual([true, true, true]);
    expect(controls.yearSteps, 'no year step sits in the nav row').toBe(0);
    expect(controls.today, 'Today is still one tap from the nav').toBe(true);
    expect(controls.step[0].group).toBe('group');
    expect(controls.step[0].groupLabel).toBeTruthy();
    for (const s of controls.step) {
      expect(s.title, 'each control explains itself on hover').toBeTruthy();
    }
    // The year is still reachable — through the label's picker.
    await page.locator('#calendar-nav-probe [data-cp-picker]').click();
    await expect(page.locator('#calendar-nav-probe [data-cp-pick-year]').first()).toBeAttached();
  });

  test('the picker that owns the year path is a thumb target too', async ({ page }) => {
    await mountPanel(page);
    await page.locator('#calendar-nav-probe [data-cp-picker]').click();

    const picker = page.locator('#calendar-nav-probe [data-cp-picker-box]');
    await expect(picker).toBeVisible();
    const boxes = await picker.evaluate((box) => Array.from(box.querySelectorAll('button')).map((b) => {
      const r = b.getBoundingClientRect();
      return {
        mark: b.hasAttribute('data-cp-pick-year') ? 'year'
          : b.hasAttribute('data-cp-pick-today') ? 'today' : 'month',
        h: Math.round(r.height),
        title: b.getAttribute('title'),
        label: b.getAttribute('aria-label'),
      };
    }));

    // The month cells are 44px tall by contract (this is a target grid); the
    // coarse-pointer floor for the year arrows is measured in the thumb block.
    for (const b of boxes.filter((x) => x.mark === 'month')) {
      expect(b.h, `month cell ${b.label} is 44px tall`).toBeGreaterThanOrEqual(43.5);
    }
    for (const b of boxes.filter((x) => x.mark === 'year')) {
      expect(b.title, 'the year arrows name the unit they step').toBeTruthy();
    }
    // A year step is what the nav gave up, so it must be here and it must move
    // the year the grid will jump to.
    const yearBefore = await picker.locator('.cp-picker-year-lbl').innerText();
    await picker.locator('[data-cp-pick-year="1"]').click();
    await expect(picker.locator('.cp-picker-year-lbl')).not.toHaveText(yearBefore);
  });

  test('keeps focus on the arrow it stepped, and the new month is announced', async ({ page }) => {
    await mountPanel(page);
    const start = await monthLabel(page);

    await page.locator('#calendar-nav-probe [data-cp-next]').focus();
    await page.keyboard.press('Enter');
    await expect.poll(() => monthLabel(page)).not.toBe(start);

    const afterNext = await active(page);
    expect(afterNext.mark, 'focus lands on the repainted › button, not <body>').toBe('cpNext');
    expect(afterNext.insideBody, 'and stays inside the panel body').toBe(true);

    await page.keyboard.press('Enter');
    const afterTwice = await active(page);
    expect(afterTwice.mark, 'stepping twice keeps focus (the second press works)').toBe('cpNext');

    await page.locator('#calendar-nav-probe [data-cp-prev]').focus();
    await page.keyboard.press('Enter');
    const afterPrev = await active(page);
    expect(afterPrev.mark).toBe('cpPrev');

    await page.locator('#calendar-nav-probe [data-cp-today]').focus();
    await page.keyboard.press('Enter');
    const afterToday = await active(page);
    expect(afterToday.mark, 'Today hands focus back to Today').toBe('cpToday');
  });

  test('returns focus to the label button after a month is picked', async ({ page }) => {
    await mountPanel(page);
    await page.locator('#calendar-nav-probe [data-cp-picker]').click();
    await page.locator('#calendar-nav-probe [data-cp-pick-month="0"]').click();

    const after = await active(page);
    expect(after.mark, 'the picker cell is gone; focus returns to the control that opened it').toBe('cpPicker');
    await expect(page.locator('#calendar-nav-probe [data-cp-picker-box]')).toHaveCount(0);
    await expect(page.locator('#calendar-nav-probe [data-cp-picker]')).toHaveAttribute('aria-expanded', 'false');
  });
});

test.describe('calendar nav on a thumb', () => {
  test.use({ hasTouch: true });

  // 375px is the width the slimmer row was for: three targets + Today fit on
  // ONE line now (six controls did not). At 320px the stepper (237px) plus the
  // Today pill (85px) genuinely exceeds the 296px a 320px sheet leaves, so Today
  // wraps to a second line — the sheet does not scroll sideways for it.
  for (const { width, rows } of [{ width: 375, rows: 1 }, { width: 320, rows: 2 }]) {
    test(`${width}px: every nav control meets the 44px floor and nothing overflows`, async ({ page }) => {
      await page.setViewportSize({ width, height: 720 });
      await mountPanel(page);

      const geo = await page.evaluate(() => {
        const wrapper = document.querySelector('#calendar-nav-probe');
        const nav = wrapper.querySelector('.cp-nav');
        const buttons = Array.from(nav.querySelectorAll('button')).map((b) => {
          const r = b.getBoundingClientRect();
          const tag = b.hasAttribute('data-cp-next') ? 'next'
            : b.hasAttribute('data-cp-prev') ? 'prev'
              : b.hasAttribute('data-cp-picker') ? 'picker' : 'today';
          return { tag, w: r.width, h: r.height, top: Math.round(r.top) };
        });
        return {
          coarse: window.matchMedia('(pointer: coarse)').matches,
          buttons,
          // Scoped to the sheet the panel owns: the harness page around it is not
          // this panel's layout to answer for.
          sheetOverflow: wrapper.scrollWidth - wrapper.clientWidth,
          navRight: Math.round(nav.getBoundingClientRect().right),
          wrapperRight: Math.round(wrapper.getBoundingClientRect().right),
          rows: Array.from(new Set(buttons.map((b) => b.top))).length,
        };
      });

      expect(geo.coarse, 'the emulated phone reports a coarse pointer').toBe(true);
      expect(geo.buttons).toHaveLength(4);
      for (const b of geo.buttons) {
        expect(b.h, `${b.tag} is 44px tall`).toBeGreaterThanOrEqual(43.5);
      }
      for (const b of geo.buttons.filter((x) => x.tag === 'prev' || x.tag === 'next')) {
        expect(b.w, `${b.tag} is 44px wide (a thumb, not a mouse)`).toBeGreaterThanOrEqual(43.5);
      }
      expect(geo.rows, 'the nav takes the rows this width allows, no more').toBe(rows);
      expect(geo.sheetOverflow, 'the nav does not push the sheet sideways').toBeLessThanOrEqual(1);
      expect(geo.navRight, 'and it stays inside the sheet').toBeLessThanOrEqual(geo.wrapperRight + 1);

      // The year path moved into the picker, so the picker owes the same floor.
      await page.locator('#calendar-nav-probe [data-cp-picker]').click();
      const picker = await page.locator('#calendar-nav-probe [data-cp-picker-box]').evaluate((box) => Array.from(box.querySelectorAll('button')).map((b) => {
        const r = b.getBoundingClientRect();
        return {
          mark: b.hasAttribute('data-cp-pick-year') ? 'year'
            : b.hasAttribute('data-cp-pick-today') ? 'today' : 'month',
          w: r.width,
          h: r.height,
        };
      }));
      expect(picker.length).toBeGreaterThan(12);
      for (const b of picker) {
        expect(b.h, `the picker's ${b.mark} control is 44px tall`).toBeGreaterThanOrEqual(43.5);
      }
      for (const b of picker.filter((x) => x.mark === 'year')) {
        expect(b.w, "the picker's year arrows are 44px wide").toBeGreaterThanOrEqual(43.5);
      }
    });
  }
});
