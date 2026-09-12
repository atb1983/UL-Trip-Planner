/**
 * e2e/trip-designer-route-apply.spec.mjs — loading a saved route must fill the
 * trip's own fields, and removing it must give them back
 * =========================================================================
 *
 * WHY THIS LIVES IN THE BROWSER SUITE
 * -----------------------------------
 * Three of these contracts are only observable against the real DOM + the real
 * state store:
 *
 *  1. Every state write emits SYNCHRONOUSLY to the store's listeners, and one
 *     of those listeners runs the trip-name autofill (tdRefreshCompletion →
 *     tdAutoGenerateTripName). Writing state.tripName before the input made the
 *     autofiller re-derive the name and clobber the route name on the next
 *     refresh — visible only with the listeners wired up, which the unit
 *     sandbox does not do.
 *  2. The route activity arrives in the route vocabulary ('hiking') and has to
 *     land on the designer's ('hike') for the What radio group + the gear
 *     logic to see it.
 *  3. The conditions card's waypoint strip is pure DOM, rendered from the
 *     loaded route's own waypoint types.
 *
 * The round trip matters as much as the fill: a trip that keeps a removed
 * route's distance, activity or name is worse than one that never filled them.
 */

import { test, expect } from '@playwright/test';

/** A saved route shaped exactly like the ones the Saved Routes panel stores. */
const ROUTE = {
  id: 'sr-apply-1',
  name: 'Fells Loop',
  activity: 'hiking',
  transportMode: 'walk',
  distance: 12.4,
  duration: 12600, // seconds → "3h 30m"
  ascent: 640,
  waypoints: [
    { lat: 54.45, lon: -3.05, name: 'Trailhead' },
    { lat: 54.47, lon: -3.08, name: 'Beck Head', pointType: 'water' },
    { lat: 54.49, lon: -3.11, name: 'Summit Cairn', pointType: 'summit' },
    { lat: 54.52, lon: -3.07, name: 'Base Camp', pointType: 'camp' },
  ],
  routeFeature: {
    type: 'Feature',
    geometry: {
      type: 'LineString',
      coordinates: [[-3.05, 54.45], [-3.08, 54.47], [-3.11, 54.49], [-3.07, 54.52]],
    },
  },
};

test.describe('Trip Designer fills the trip from a loaded route', () => {
  test.beforeEach(async ({ page }) => {
    await page.clock.install({ time: new Date('2026-09-20T08:00:00Z') });
    await page.goto('/', { waitUntil: 'domcontentloaded' });
    await page.evaluate(() => {
      if (window.globalShellMode && typeof window.globalShellMode.set === 'function') {
        window.globalShellMode.set('designing');
      }
    });
    await page.waitForSelector('#tripdesigner-view', { timeout: 20_000 });
    await page.waitForSelector('#td-canvas-env', { timeout: 20_000 });
  });

  const read = (page) =>
    page.evaluate(() => {
      const canvas = document.getElementById('shell-canvas');
      const card = canvas.querySelector('#td-canvas-env');
      const st = window.__tripDesignerState;
      const txt = (sel) => {
        const el = canvas.querySelector(sel);
        return el ? String(el.textContent || '').trim() : null;
      };
      const checked = canvas.querySelector('#td-activity-grid .td-activity-opt[aria-checked="true"]');
      return {
        state: {
          distance: st.distance,
          activity: st.activity,
          tripName: st.tripName,
          tripNameAuto: st.tripNameAuto,
          routeId: st.routeId,
          destinations: (st.destinations || []).slice(),
        },
        tripNameInput: (() => {
          const el = canvas.querySelector('#td-trip-name');
          return el ? el.value : null;
        })(),
        distancePill: txt('#td-distance-pill-val'),
        activityChecked: checked ? checked.getAttribute('data-activity') : null,
        chip: {
          hidden: (() => {
            const el = canvas.querySelector('#td-route-applied');
            return el ? el.hidden : null;
          })(),
          meta: txt('#td-route-meta'),
          ascent: txt('#td-route-detail-ascent'),
          waypoints: txt('#td-route-detail-waypoints'),
        },
        strip: (() => {
          const el = card.querySelector('#td-env-waypoints-list');
          return el ? Array.from(el.querySelectorAll('.td-env-wp')).map((w) => w.textContent.trim()) : [];
        })(),
        // Trip Summary rows (Where → What → Who → When → Details). Each row's
        // status span is bound as `insp-sum-<data-field>`, which is exactly how
        // tdRefreshTripSummary looks it up — a drifted id leaves the row on its
        // template "Optional"/incomplete state forever.
        summary: (() => {
          const row = (field) => {
            const all = Array.from(document.querySelectorAll('.td-insp-summary-row'));
            const el = all.find((r) => r.getAttribute('data-field') === field);
            if (!el) return null;
            const status = el.querySelector('.sr-status');
            return {
              complete: el.className.indexOf('complete') !== -1 && el.className.indexOf('incomplete') === -1,
              text: status ? String(status.textContent || '').trim() : null,
            };
          };
          return { origin: row('origin'), destination: row('destination'), distance: row('distance'), activity: row('activity') };
        })(),
        leafletHostHidden: (() => {
          const el = canvas.querySelector('#td-canvas-leaflet-host');
          return el ? el.hidden : null;
        })(),
      };
    });

  test('applies distance, activity, name and the waypoint badge — then restores them on clear', async ({ page }) => {
    const before = await read(page);

    await page.evaluate((route) => {
      window.tdApplyRoute(document.getElementById('shell-canvas'), route);
    }, ROUTE);
    await page.waitForTimeout(300);

    const applied = await read(page);
    // Route → trip fields.
    expect(applied.state.distance).toBe(12.4);
    expect(applied.distancePill).toBe('12.4 km');
    expect(applied.state.activity).toBe('hike'); // designer vocabulary, not 'hiking'
    expect(applied.activityChecked).toBe('hike');
    expect(applied.state.tripName).toBe('Fells Loop');
    expect(applied.state.tripNameAuto).toBe(false); // a real name, not a placeholder
    expect(applied.tripNameInput).toBe('Fells Loop');
    // The route's own stats ride on the applied chip, in the right units.
    expect(applied.chip.hidden).toBe(false);
    expect(applied.chip.meta).toContain('12.4 km');
    expect(applied.chip.meta).toContain('3h 30m');
    expect(applied.chip.meta).not.toContain('12600d');
    expect(applied.chip.ascent).toBe('640 m');
    // Waypoint badge counts the waypoints by their type.
    expect(applied.chip.waypoints).toContain('4 waypoints');
    expect(applied.chip.waypoints).toContain('💧1');
    expect(applied.chip.waypoints).toContain('⛰️1');
    expect(applied.chip.waypoints).toContain('⛺1');
    // Conditions card: travel order, with the route's point types.
    expect(applied.strip.join('→')).toBe('💧 Beck Head→⛰️ Summit Cairn→⛺ Base Camp');
    // The real map preview renders the route.
    expect(applied.leafletHostHidden).toBe(false);
    // Trip Summary mirrors it — the end point row is the one a loaded route
    // fills, and it used to stay "Optional"/incomplete even with one set.
    expect(applied.summary.origin.text).toBe('Trailhead');
    expect(applied.summary.destination).toEqual({ complete: true, text: 'Base Camp' });
    expect(applied.summary.distance).toEqual({ complete: true, text: '12.4 km' });
    expect(applied.summary.activity.text).toBe('Hike');

    // Removing the route is a round trip — no route data left on the trip.
    await page.evaluate(() => window.tdClearRoute(document.getElementById('shell-canvas')));
    await page.waitForTimeout(700);

    const cleared = await read(page);
    expect(cleared.state.distance).toBe(before.state.distance);
    expect(cleared.state.activity).toBe(before.state.activity);
    expect(cleared.state.tripName).toBe(before.state.tripName);
    expect(cleared.state.tripNameAuto).toBe(before.state.tripNameAuto);
    expect(cleared.state.routeId).toBe('');
    expect(cleared.state.destinations).toEqual([]);
    expect(cleared.distancePill).toBe('No distance set');
    expect(cleared.activityChecked).toBe(before.activityChecked);
    expect(cleared.chip.hidden).toBe(true);
    expect(cleared.strip).toEqual([]);
    expect(cleared.leafletHostHidden).toBe(true);
    // The summary rows drop back to their empty state — the destination row
    // shows its optional placeholder again, never the removed route's end point.
    expect(cleared.summary.destination).toEqual({ complete: false, text: 'Optional' });
    expect(cleared.summary.origin.text).toBe('Pending');
  });
});
