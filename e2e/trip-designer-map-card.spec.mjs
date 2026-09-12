/**
 * e2e/trip-designer-map-card.spec.mjs — the designer's canvas-side Trip Map
 * Preview card must actually mount (PR-A12 browser suite).
 * ============================================================================
 *
 * WHY THIS LIVES IN THE BROWSER SUITE
 * -----------------------------------
 * The bug was pure script-evaluation ORDER and no DOM/unit test could see it:
 * `js/views/trip-designer/state.mjs` read `window.TripMapPreviewCard.TEMPLATE`
 * while building TRIPDESIGNER_TEMPLATE, but that global is defined by an
 * inlined `<?!= include('src/components/TripMapPreviewCard.mjs'); ?>` — and
 * ESM import hoisting evaluates the designer's whole import graph (triggered by
 * `import '/js/views/trip-designer/mount.mjs'`) BEFORE any inlined include in
 * the same module block runs, whatever the include order. So the read returned
 * undefined, the placeholder collapsed to '', and the card was silently missing
 * from the canvas side — user report: "trip designer, we are missing the trip
 * map". The unit suite preloads the card module before the designer (an order
 * the browser can never have), so it stayed green throughout.
 *
 * The card now resolves at MOUNT time (tdResolveCanvasMapCard), which is the
 * only ordering that holds in every host. This spec asserts the real page
 * ordering, so a regression here fails in the browser, not in a sandbox that
 * lies about load order.
 */

import { test, expect } from '@playwright/test';

test.describe('Trip Designer canvas-side Trip Map Preview card', () => {
  test('mounts the shared map card even though its component loads after the designer modules', async ({ page }) => {
    await page.goto('/', { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => !!window.TRIPDESIGNER_TEMPLATE, null, { timeout: 20_000 });

    // The real page ordering: at module-eval time the designer did NOT have the
    // component, so the template carries only the inert host placeholder.
    const template = await page.evaluate(() => ({
      hasCard: String(window.TRIPDESIGNER_TEMPLATE).includes('id="td-canvas-map-card"'),
      hasHost: String(window.TRIPDESIGNER_TEMPLATE).includes('id="td-canvas-map-host"'),
      // The component global exists by now — it was merely late, not absent.
      componentLoaded: !!(window.TripMapPreviewCard && window.TripMapPreviewCard.TEMPLATE),
    }));
    expect(template.componentLoaded).toBe(true);
    expect(template.hasHost).toBe(true);
    expect(template.hasCard).toBe(false);

    // Open the designer and check the mounted DOM.
    await page.evaluate(() => {
      if (window.globalShellMode && typeof window.globalShellMode.set === 'function') {
        window.globalShellMode.set('designing');
      }
    });
    await page.waitForSelector('#tripdesigner-view', { timeout: 20_000 });
    await page.waitForSelector('.td-canvas-side #td-canvas-map-card', { timeout: 20_000 });

    const mounted = await page.evaluate(() => {
      const canvas = document.getElementById('shell-canvas');
      const side = canvas.querySelector('.td-canvas-side');
      const card = canvas.querySelector('#td-canvas-map-card');
      return {
        mapCardInSideColumn: !!side.querySelector('#td-canvas-map-card'),
        hostReplaced: !canvas.querySelector('#td-canvas-map-host'),
        // The conditions card keeps working alongside it.
        conditionsCard: !!canvas.querySelector('#td-canvas-env'),
        cardHeight: card ? card.getBoundingClientRect().height : 0,
      };
    });
    expect(mounted.mapCardInSideColumn).toBe(true);
    expect(mounted.hostReplaced).toBe(true);
    expect(mounted.conditionsCard).toBe(true);
    // Laid out, not a zero-height stub.
    expect(mounted.cardHeight).toBeGreaterThan(0);
  });
});
