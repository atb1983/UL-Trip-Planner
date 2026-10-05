/**
 * e2e/celestial-table-inspect.spec.mjs — the TABLE view's Inspect button
 * must open the event detail on a cold provider cache.
 * ============================================================================
 *
 * WHY THIS LIVES IN THE BROWSER SUITE
 * ----------------------------------
 * The defect is listener wiring, and only a real cold-cache mount produces it.
 *
 * The panel's cold-cache branch (entered whenever the provider has no cached
 * events — i.e. the FIRST open on any device, which is what the harness always
 * produces) replaces the whole `#cel-view-table-container` innerHTML with a
 * skeleton `<div>`. That detaches the `<table>`: by the time the mount reaches
 *
 *     var tableTbody = slotEl.querySelector('#cel-view-table tbody');
 *
 * there is no table left to find, so `tableTbody` is null and `sortHeaders` is
 * an empty NodeList. When the fetch settles empty, `restoreEmptyState()` writes
 * the captured `tableHtml` back — a REAL table with REAL rows and REAL
 * `.cel-inspect-btn` buttons, all of them brand-new nodes carrying none of the
 * listeners the mount attached. `_wireInteractiveRows()` cannot rescue this: it
 * deliberately skips table rows, which belong to `_wireTableRows()`.
 *
 * The result: the table looked perfect and was completely inert. Every row, and
 * therefore every Inspect button inside it, did nothing (user report). Sorting
 * was dead for the same reason. The grid cards had been fixed for exactly this
 * restore path; the table half was left out.
 *
 * The click is dispatched with `el.click()` rather than a Playwright pointer
 * click on purpose: the harness renders the celestial sheet at a geometry where
 * hit-testing is unreliable, and the defect under test is whether a LISTENER is
 * attached at all. `el.click()` is a genuine DOM event that bubbles through the
 * row's real handler.
 */

import { test, expect } from '@playwright/test';

async function openCelestialPanel(page) {
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('.rail-tab', { timeout: 20_000 });
  await page.waitForTimeout(2500);
  await page.evaluate(() => {
    document.querySelectorAll('.shared-modal-overlay, .modal-overlay, .cta-spotlight')
      .forEach((el) => el.remove());
    const loader = document.getElementById('loader');
    if (loader) loader.classList.add('hidden');
  });
  await page.locator('.rail-tab[data-tab="celestial"]').click({ timeout: 10_000 });
  // The skeleton → empty-state restore happens after the fetch settles. Wait on
  // ATTACHMENT, not visibility: the harness opens the panel on its default
  // "cards" view, and CSS hides the table container until the user switches to
  // it — a `visible` wait here would time out on a perfectly healthy panel.
  await page.waitForFunction(() => {
    const tc = document.querySelector('#cel-view-table-container');
    return !!tc && !tc.querySelector('.cel-skeleton-table') &&
      !!tc.querySelector('#cel-view-table tbody tr.cel-item-clickable');
  }, null, { timeout: 15_000 });
  await page.waitForTimeout(400);
}

test.describe('Celestial Outlook table rows are interactive after a cold-cache restore', () => {
  test.beforeEach(async ({ page }) => { await openCelestialPanel(page); });

  test('the restored table has rows and a tbody the wiring can reach', async ({ page }) => {
    const shape = await page.evaluate(() => {
      const container = document.querySelector('#cel-view-table-container');
      const tbody = container ? container.querySelector('#cel-view-table tbody') : null;
      return {
        hasTable: !!container && !!container.querySelector('#cel-view-table'),
        rowCount: tbody ? tbody.querySelectorAll('tr.cel-item-clickable').length : 0,
        buttonCount: container ? container.querySelectorAll('.cel-inspect-btn').length : 0,
        skeletonLeftOver: !!container.querySelector('.cel-skeleton-table'),
      };
    });
    // Precondition: the real table came back, not the skeleton.
    expect(shape.skeletonLeftOver).toBe(false);
    expect(shape.hasTable).toBe(true);
    expect(shape.rowCount).toBeGreaterThan(0);
    expect(shape.buttonCount).toBeGreaterThan(0);
  });

  test('clicking a table Inspect button opens that event detail', async ({ page }) => {
    const before = await page.evaluate(() => !!document.querySelector('[data-subpanel="celestial-detail"] .cel-detail-root'));

    const clicked = await page.evaluate(() => {
      const row = document.querySelector('#cel-view-table tbody tr.cel-item-clickable');
      if (!row) return null;
      const name = (row.querySelector('.cel-td-name') || {}).textContent || '';
      const btn = row.querySelector('.cel-inspect-btn');
      if (!btn) return null;
      btn.click();
      return name.trim();
    });
    expect(clicked, 'a restored table row with an Inspect button').toBeTruthy();

    await page.waitForSelector('[data-subpanel="celestial-detail"] .cel-detail-root', { timeout: 10_000 });
    const detail = await page.evaluate(() => {
      const root = document.querySelector('[data-subpanel="celestial-detail"] .cel-detail-root');
      const title = root ? (root.querySelector('.cel-detail-title') || {}).textContent : null;
      return title ? title.trim() : null;
    });
    expect(detail).toBe(clicked);
    expect(before).toBe(false);
  });

  test('a restored sort header re-sorts the table', async ({ page }) => {
    const result = await page.evaluate(() => {
      const th = document.querySelector('#cel-view-table-container .cel-sort-th[data-sort]');
      if (!th) return { clicked: false };
      const firstRowBefore = (document.querySelector('#cel-view-table tbody tr.cel-item-clickable .cel-td-name') || {}).textContent || '';
      th.click();
      const firstRowAfter = (document.querySelector('#cel-view-table tbody tr.cel-item-clickable .cel-td-name') || {}).textContent || '';
      return { clicked: true, changed: firstRowBefore !== firstRowAfter, active: th.classList.contains('active') };
    });
    expect(result.clicked, 'a restored sort header exists').toBe(true);
    expect(result.active, 'the sort header took the active state').toBe(true);
    expect(result.changed, 'the row order changed on sort').toBe(true);
  });
});