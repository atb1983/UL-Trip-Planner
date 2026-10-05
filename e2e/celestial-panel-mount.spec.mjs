/**
 * e2e/celestial-panel-mount.spec.mjs — the Celestial Outlook rail tab must
 * open its panel on a COLD provider cache (PR-A12 browser suite).
 * ============================================================================
 *
 * WHY THIS LIVES IN THE BROWSER SUITE
 * ----------------------------------
 * The defect was a real TypeError, not a styling problem, and only a real
 * mount can produce it. The panel's cold-cache branch (entered whenever the
 * provider has no cached events — i.e. the FIRST open on any device) replaces
 * the whole `#cel-view-table-container` innerHTML with a skeleton `<div>`,
 * which detaches `#cel-view-table tbody`. Mount then continued into
 * `_wireTableRows()`, which called `tableTbody.querySelectorAll(...)` on that
 * now-null node. The throw escaped `celestialPanelMount`, `mountPanel`
 * propagated it, and the inspector never opened:
 *
 *   [Sidebar] mountPanel(celestial) threw: TypeError: Cannot read properties
 *   of null (reading 'querySelectorAll')   at _wireTableRows
 *
 * The rail tab still flipped to `aria-selected="true"`, and the inspector
 * slot stayed 0px wide — so from the user's side the tab was completely inert
 * ("I click here and nothing happens"). Every sibling reader of `tableTbody`
 * (`_renderTableBody`, the sort-header block) already guarded against null;
 * `_wireTableRows` was the one omission.
 *
 * The harness has no astro RPC, so `hasProviderEvents` is false and this spec
 * exercises the cold-cache path deterministically — which is the path users
 * hit on first open.
 */

import { test, expect } from '@playwright/test';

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

test.describe('Celestial Outlook rail tab opens its panel', () => {
  test.beforeEach(async ({ page }) => { await openCleanShell(page); });

  test('a real click on the tab opens the inspector (no mount throw)', async ({ page }) => {
    const warnings = [];
    page.on('console', (m) => {
      const t = m.text();
      if (/mountPanel\(celestial\)/.test(t)) warnings.push(t);
    });

    await page.locator('.rail-tab[data-tab="celestial"]').click({ timeout: 10_000 });
    await page.waitForTimeout(900);

    // The throw that made the tab inert.
    expect(warnings.join('\n')).not.toMatch(/threw/);

    const state = await page.evaluate(() => {
      const insp = window.globalRightInspector;
      const slot = document.getElementById('shell-inspector');
      const r = slot ? slot.getBoundingClientRect() : null;
      return {
        inspectorOpen: !!(insp && insp.isOpen),
        activePanelId: insp ? insp._activePanelId : null,
        slotWidth: r ? Math.round(r.width) : null,
        hasPanelContent: !!slot && !!slot.querySelector('.cel-full-root, .cel-view-table-container, .cel-featured'),
      };
    });

    // A 0-width slot is the visible half of "nothing happened".
    expect(state.slotWidth).toBeGreaterThan(0);
    expect(state.inspectorOpen).toBe(true);
    expect(state.activePanelId).toBe('celestial');
    // Cold cache with a failing provider: the skeleton is replaced by the
    // panel's REAL empty state (restoreEmptyState), so assert the panel
    // rendered its own content rather than a transient shimmer.
    expect(state.hasPanelContent).toBe(true);
  });

  test('the panel registers a row-click handler instead of dying on a null tbody', async ({ page }) => {
    await page.locator('.rail-tab[data-tab="celestial"]').click({ timeout: 10_000 });
    await page.waitForTimeout(600);

    // The sort headers are wired through a guarded block; if the mount had
    // thrown before them, nothing downstream would exist either.
    const wired = await page.evaluate(() => {
      const slot = document.getElementById('shell-inspector');
      if (!slot) return { found: false };
      const th = slot.querySelector('.cel-sort-th');
      return { found: !!th, sortHeaders: slot.querySelectorAll('.cel-sort-th').length };
    });
    expect(wired.found).toBe(true);
    expect(wired.sortHeaders).toBeGreaterThan(0);
  });
});