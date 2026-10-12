/**
 * e2e/trip-designer-conditions-window.spec.mjs — applying a start time must
 * move the Conditions card on the SAME click.
 * ============================================================================
 *
 * WHY THIS LIVES IN THE BROWSER SUITE
 * -----------------------------------
 * The Conditions card STATES the trip's window: its range line, its recommended
 * start/return pills, its day strip, its hazards and its score all derive from
 * `startDate`. Applying a recommended start is what changes that value, and it
 * used to reach the card only through `tdScheduleInspectorRefresh` — a 250ms
 * debounce that every other caller re-arms. So the user confirmed the dialog,
 * saw a success toast, and was left looking at a card that still described the
 * PREVIOUS window: the compare dialog named the applied departure and the range
 * line right beside it still read the old evening (user report).
 *
 * Two things are only observable in a real DOM:
 *
 *  1. The refresh must be SYNCHRONOUS with the click. A unit sandbox can assert
 *     that the renderer was called before the tick returns, but only the page
 *     proves the pixels moved — and this is precisely a timing claim.
 *  2. A debounce that is "usually fast enough" looks fine in a unit test that
 *     awaits a timer. The assertion here reads the card IMMEDIATELY after the
 *     click, with no wait at all.
 *
 * Scope note: the start is written through the app's own state object and the
 * card is re-rendered through the app's own refresh, both the entry points real
 * interactions use. This spec is about the card keeping up with the value it
 * displays, not about the controls that set it.
 */

import { test, expect } from '@playwright/test';

/**
 * The window as the Conditions card's range line states it, read in whatever
 * tick the caller is in.
 */
function readCardWindowInPage() {
  const card = document.querySelector('#td-canvas-env');
  const range = card && card.querySelector('#td-env-range');
  const read = (bind) => {
    const el = range && range.querySelector('[data-bind="' + bind + '"]');
    return el ? String(el.textContent || '').trim() : '';
  };
  return {
    startDay: read('env-range-start-day'),
    startTime: read('env-range-start-time'),
    endDay: read('env-range-end-day'),
    endTime: read('env-range-end-time'),
    hidden: range ? !!range.hidden : null,
  };
}

test.describe('Trip Designer Conditions card follows the applied start', () => {
  test('the card states the new window in the SAME tick as the apply', async ({ page }) => {
    await page.goto('/', { waitUntil: 'domcontentloaded' });
    await page.evaluate(() => {
      if (window.globalShellMode && typeof window.globalShellMode.set === 'function') {
        window.globalShellMode.set('designing');
      }
    });
    await page.waitForSelector('#tripdesigner-view', { timeout: 20_000 });

    // A trip whose start is comfortably in the future, so the card renders a
    // range line at all (the card owns the no-start-date empty state).
    await page.evaluate(() => {
      const st = window.__tripDesignerState;
      st.origin = 'Keswick';
      st.originLat = 54.6;
      st.originLon = -3.1;
      st.activity = 'hike';
      st.crew = 'solo';
      st.durationDays = 1;
      st.startDate = new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 16);
      window.tdRefreshCompletion(document.getElementById('shell-canvas'), st);
    });

    const before = await page.evaluate(readCardWindowInPage);
    expect(before.hidden).toBe(false);
    expect(before.startTime).not.toBe('');

    // Move the start the way the app's own chips do — through tdApplyStartISO,
    // the choke point the recommended pills, the WHEN chips and the range pill
    // all funnel into — and READ THE CARD IN THE SAME TICK.
    //
    // Same tick is the whole point. A separate evaluate() round trip costs more
    // than the 250ms the inspector debounce waits, so a read afterwards passes
    // even with the fix reverted (verified: the two-call version of this spec
    // went green on the broken code). `setTimeout` cannot fire inside a
    // synchronous block, so anything the apply did NOT do synchronously is still
    // visibly undone here.
    //
    // The new window is a different DAY and a different clock from the start
    // above, so a card still describing the old window cannot pass by
    // coincidence.
    const after = await page.evaluate(() => {
      const canvas = document.getElementById('shell-canvas');
      const st = window.__tripDesignerState;
      const target = new Date(new Date(st.startDate).getTime() + 3 * 86400000);
      const iso = target.getFullYear() + '-' + String(target.getMonth() + 1).padStart(2, '0')
        + '-' + String(target.getDate()).padStart(2, '0') + 'T09:43';
      window.tdApplyStartISO(canvas, iso);
      const read = (() => {
        const card = document.querySelector('#td-canvas-env');
        const range = card && card.querySelector('#td-env-range');
        const g = (bind) => {
          const el = range && range.querySelector('[data-bind="' + bind + '"]');
          return el ? String(el.textContent || '').trim() : '';
        };
        return {
          startDay: g('env-range-start-day'),
          startTime: g('env-range-start-time'),
          endDay: g('env-range-end-day'),
          endTime: g('env-range-end-time'),
        };
      })();
      return { iso: iso, read: read };
    });

    expect(after.iso).toContain('T09:43');
    expect(after.read.startTime).toBe('09:43');
    expect(after.read.startTime).not.toBe(before.startTime);
    expect(after.read.startDay).not.toBe(before.startDay);
    // The planned end moved with it: the range is start → end for THIS window,
    // not a stale pair.
    expect(after.read.endDay).toBe(after.read.startDay);
    expect(after.read.endTime).not.toBe('');

    // And it STAYS — the debounced pass that follows must not undo it.
    await page.waitForTimeout(600);
    const settled = await page.evaluate(readCardWindowInPage);
    expect(settled.startTime).toBe('09:43');
  });
});