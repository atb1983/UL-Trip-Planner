/**
 * e2e/celestial-detail-single-close.spec.mjs — closing a TAP-THROUGH Celestial
 * event detail must take the whole inspector with it. ONE close, not two.
 * ============================================================================
 *
 * WHY THIS LIVES IN THE BROWSER SUITE
 * ----------------------------------
 * The defect was invisible to a unit test because the bug was not in the detail
 * at all — it was in who owns the close. Three separate attempts to express
 * "closing this detail also closes the sheet" from the panel side all missed:
 *
 *   1. A flag on the mount slot, read back from
 *      `sheet.querySelector('[data-panel-id="celestial"]')`. That attribute
 *      exists NOWHERE in the inspector DOM — the sheet is named by id
 *      (`#sheet-celestial`) — so the lookup returned null every time and the
 *      single-close path was dead code on arrival.
 *   2. Moving the flag onto the sub-panel overlay fixed the *lookup* but still
 *      changed nothing observable, because the ✕ the user actually clicks is
 *      wired to the INSPECTOR's own `close()` (src/shell/InspectorSlot.mjs
 *      `openSubPanel`), which never consulted the panel's code. The flag was set
 *      and read correctly and was still never read by anything that mattered.
 *
 * The fix therefore had to move: the inspector builds the overlay and wires its
 * own close, so the inspector is where "closeParent" is honoured. The panel now
 * passes `closeParent: true` for a TAPPED detail and omits it for a row opened
 * from inside the panel — which must still go BACK to the condensed view. Only
 * a real click through the real overlay can tell those two apart, so both
 * directions are asserted here.
 *
 * Regression shape: before the fix, AFTER-CLOSE-1 left the inspector with
 * `inspector-open` and `#sheet-celestial` still visible, and only a second close
 * cleared it.
 */

import { test, expect } from '@playwright/test';

const TAPPED_EVENT = {
  name: 'Meteor Shower: Geminids',
  type: 'meteor',
  when: '13 Dec · 12:00'
};

async function openCleanShell(page) {
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('.rail-tab', { timeout: 20_000 });
  await page.waitForTimeout(2500);
  await page.evaluate(() => {
    document.querySelectorAll('.shared-modal-overlay, .modal-overlay, .cta-spotlight')
      .forEach((el) => el.remove());
    const loader = document.getElementById('loader');
    if (loader) loader.classList.add('hidden');
  });
}

const inspectorState = (page) => page.evaluate(() => {
  const insp = document.querySelector('#shell-inspector');
  return {
    open: !!insp && insp.classList.contains('inspector-open'),
    sheetVisible: !!document.querySelector('#sheet-celestial'),
    subPanels: Array.from(document.querySelectorAll('[data-subpanel]'))
      .map((el) => el.getAttribute('data-subpanel'))
  };
});

const clickSubPanelClose = (page) => page.evaluate(() => {
  const overlay = document.querySelector('[data-subpanel="celestial-detail"]');
  const btn = overlay && overlay.querySelector('.insp-subpanel-close');
  if (!btn) throw new Error('no celestial-detail sub-panel close button');
  btn.click();
});

test.describe('Celestial tapped detail closes in one gesture', () => {
  test.beforeEach(async ({ page }) => { await openCleanShell(page); });

  test('a detail handed over by a card closes the whole inspector on ONE close', async ({ page }) => {
    const opened = await page.evaluate((event) => {
      const insp = window.globalRightInspector;
      if (!insp || typeof insp.mountPanel !== 'function') return 'no inspector';
      insp.mountPanel('celestial', { event });
      return 'mounted';
    }, TAPPED_EVENT);
    expect(opened, 'the celestial panel must be mountable').toBe('mounted');

    await page.waitForSelector('[data-subpanel="celestial-detail"]', { timeout: 20_000 });

    const before = await inspectorState(page);
    expect(before.open, 'the inspector is open behind the detail').toBe(true);
    expect(before.subPanels).toContain('celestial-detail');

    // The user's gesture: the ✕ on the detail. Not closeSubPanel() — that call
    // bypasses the wiring under test, which is how this defect hid for so long.
    await clickSubPanelClose(page);
    await page.waitForTimeout(700);

    const after = await inspectorState(page);
    expect(after.subPanels, 'the detail sub-panel is gone').not.toContain('celestial-detail');
    expect(after.open, 'ONE close ends it — no condensed panel left behind').toBe(false);

    // And it must STAY closed: a second close was the bug's symptom.
    await page.evaluate(() => {
      const insp = document.querySelector('#shell-inspector');
      if (insp && insp.classList.contains('inspector-open')) {
        throw new Error('inspector reopened itself after the detail closed');
      }
    });
  });

  test('a row opened from INSIDE the panel still returns to the condensed view', async ({ page }) => {
    // Opening a detail from within the panel is a different user intent: there
    // the condensed view is exactly where the user wants to go back to. This
    // test is the tolerance guard on the fix above — without it, "always close
    // the sheet" would pass and would be wrong.
    await page.evaluate(() => { window.globalRightInspector.mountPanel('celestial'); });
    await page.waitForSelector('#sheet-celestial', { timeout: 20_000 });

    const opened = await page.evaluate(() => {
      const row = document.querySelector('#sheet-celestial [data-event-idx], #sheet-celestial .cel-row, #sheet-celestial [data-cel-open]');
      if (!row) return { found: false };
      row.click();
      return { found: true };
    });
    expect(opened.found, 'the condensed panel exposes an openable event row').toBe(true);

    await page.waitForSelector('[data-subpanel="celestial-detail"]', { timeout: 20_000 });
    await clickSubPanelClose(page);
    await page.waitForTimeout(700);

    const after = await inspectorState(page);
    expect(after.subPanels).not.toContain('celestial-detail');
    expect(after.open, 'browsing the panel goes BACK to the condensed view, not out of it').toBe(true);
    expect(after.sheetVisible, 'the condensed sheet is still there to go back to').toBe(true);
  });
});