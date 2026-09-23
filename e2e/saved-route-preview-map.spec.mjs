/**
 * e2e/saved-route-preview-map.spec.mjs — the Saved Routes detail preview map
 * boots on its own when it is the FIRST map surface opened (PR-A12 browser
 * suite).
 * ============================================================================
 *
 * WHY THIS LIVES IN THE BROWSER SUITE
 * -----------------------------------
 * MapView.html is stripped out of the built index.html and served as a lazy
 * 'map-view' fragment, so its `registerMapOpener` IIFE has not run at boot. A
 * panel that opens an inline map before any other map surface therefore hits
 * the cold-start path: `mapLeaflet.bootInlineMap` finds no registered opener,
 * kicks the fragment load, and re-boots when the opener lands. The unit tests
 * cover the kick contract in isolation; only a real browser can prove the
 * fragment fetch + script execution + Leaflet load + drawing all complete for
 * the Surface the user actually sees.
 *
 * FIXTURE NOTES
 * -------------
 * - This is the first map surface in the spec, asserted explicitly (window.L
 *   is absent before the panel mounts), so the cold-start path really is
 *   exercised rather than a warm one left over from another test.
 * - The Saved Routes panel is owned by the pro-tier Map plugin. The harness
 *   preferences now seed `user_tier=pro` (the key globalGetUserTier reads);
 *   this init script keeps seeding it so a cold first paint does not race the
 *   async preferences sync.
 */

import { test, expect } from '@playwright/test';

const ROUTE = {
  id: 'sr-e2e-preview-1',
  name: 'Fells Loop',
  activity: 'hiking',
  waypoints: [
    { lat: 54.4525, lon: -3.0499, name: 'Start', type: 'origin', elev: 120 },
    { lat: 54.4602, lon: -3.0211, name: 'Summit', type: 'waypt', elev: 480 },
    { lat: 54.4701, lon: -3.0004, name: 'End', type: 'dest', elev: 210 },
  ],
};

/** The shared expand/fit glyph the preview stamps on the first waypoint. */
const EXPAND_GLYPH_PATH = 'M16 3h5v5M21 3l-6 6M8 21H3v-5M3 21l6-6';

test.describe('Saved Routes preview map (cold start)', () => {
  test('boots Leaflet and draws the route when it is the first map surface', async ({ page }) => {
    await page.addInitScript((route) => {
      try {
        window.localStorage.setItem('user_tier', 'pro');
        window.localStorage.setItem('td_saved_routes', JSON.stringify([route]));
      } catch (_) { /* storage unavailable — the spec will fail loudly below */ }
    }, ROUTE);

    await page.goto('/', { waitUntil: 'domcontentloaded' });

    // The shell must be up before the panel can be mounted.
    await page.waitForFunction(
      () => !!(window.globalRightInspector && typeof window.globalRightInspector.mountPanel === 'function'),
      null,
      { timeout: 20_000 }
    );

    // Pre-condition: no map has booted yet, so this IS the cold start.
    const leafletBefore = await page.evaluate(() => !!(window.L || (window.mapLeaflet && window.mapLeaflet.mapInstance)));
    expect(leafletBefore, 'no map surface should have booted before this test').toBe(false);

    const mounted = await page.evaluate(() => {
      const insp = window.globalRightInspector;
      return insp.mountPanel('saved-routes', { routeId: 'sr-e2e-preview-1' }, { fullscreen: true });
    });
    expect(mounted, 'the Saved Routes panel mounts (pro tier + route seeded)').toBe(true);

    // The preview map must self-heal: fragment fetch → opener registration →
    // Leaflet load → openMap → _drawPreviewRoute.
    await page.waitForFunction(
      () => document.querySelectorAll('.mp-wp-map-marker').length >= 3,
      null,
      { timeout: 25_000 }
    );

    const diag = await page.evaluate((glyph) => {
      const markers = Array.from(document.querySelectorAll('.mp-wp-map-marker'));
      return {
        leafletLoaded: !!window.L,
        openerRegistered: !!(window.mapLeaflet && window.mapLeaflet.isOpenerRegistered),
        mapInstance: !!(window.mapLeaflet && window.mapLeaflet.mapInstance),
        containerSolid: (function () {
          const c = document.getElementById('map-inline-container');
          return !!(c && document.body.contains(c) && c.getBoundingClientRect().height > 0);
        })(),
        markerCount: markers.length,
        glyphCount: markers.filter((m) => m.innerHTML.indexOf(glyph) !== -1).length,
        firstHasGlyph: markers.length > 0 && markers[0].innerHTML.indexOf(glyph) !== -1,
        otherGlyphCount: markers.slice(1).filter((m) => m.innerHTML.indexOf(glyph) !== -1).length,
        // Pinned labels would be live `.mp-wp-map-label` chip elements.
        pinnedLabels: document.querySelectorAll('.mp-wp-map-label').length,
      };
    }, EXPAND_GLYPH_PATH);

    expect(diag.leafletLoaded, 'Leaflet is fetched (vendored, same-origin)').toBe(true);
    expect(diag.openerRegistered, 'the lazy map-view fragment registered its opener').toBe(true);
    expect(diag.mapInstance, 'the inline map instance exists').toBe(true);
    expect(diag.containerSolid, 'the preview container is laid out, not zero-height').toBe(true);
    expect(diag.markerCount, 'one marker per waypoint').toBe(3);
    expect(diag.firstHasGlyph, 'the first waypoint carries the shared expand glyph').toBe(true);
    expect(diag.otherGlyphCount, 'only the first waypoint carries the glyph').toBe(0);
    expect(diag.pinnedLabels, 'waypoint labels are tap/hover-only, none pinned').toBe(0);
  });
});
