/**
 * e2e/trip-designer-route-clear.spec.mjs — removing a loaded route must leave
 * no trace of it in the Trip conditions card (PR-A12 browser suite).
 * ============================================================================
 *
 * WHY THIS LIVES IN THE BROWSER SUITE
 * -----------------------------------
 * tdClearRoute() wipes the route's origin/stops/end from state and re-runs the
 * inspector refresh (debounced), so the card's TEXT updated correctly — but
 * the forecast-location chips are pure DOM that tdEnvRenderLocationSelector
 * only ever added to. Its early "nothing to choose yet" return left the
 * previously rendered chips in place, so the conditions card kept listing the
 * removed route's locations (user report). Nothing in the unit sandbox mounted
 * a card, rendered chips, cleared the route and then re-read the DOM, so this
 * needed a real page.
 */

import { test, expect } from '@playwright/test';

/** Route-shaped state as tdApplyRoute leaves it (origin + stop + end). */
const ROUTE_STATE = {
  origin: '51.5074,-0.1278',
  originName: 'London',
  originLat: 51.5074,
  originLon: -0.1278,
  destination: '51.6,-0.2',
  destinationName: 'Beta Camp',
  destinations: ['Alpha Stop'],
  startDate: '2026-10-01T09:00',
  durationDays: 2,
  routeId: 'r-test',
  routeName: 'Fells Loop',
};

test.describe('Trip Designer conditions card follows route removal', () => {
  test.beforeEach(async ({ page }) => {
    // Deterministic dates: the trip range/day strip must not depend on "now".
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

  test('clears the route locations from the card when the route is removed', async ({ page }) => {
    const read = () =>
      page.evaluate(() => {
        const canvas = document.getElementById('shell-canvas');
        const card = canvas.querySelector('#td-canvas-env');
        return {
          chips: Array.from(card.querySelectorAll('#td-env-loc-chips .td-env-loc-chip')).map((c) => c.textContent),
          chipsInner: card.querySelector('#td-env-loc-chips').innerHTML,
          chipsHidden: card.querySelector('#td-env-loc-chips').hidden,
          locInnerHidden: card.querySelector('.td-env-loc-row-inner').hidden,
          waypointsHidden: card.querySelector('#td-env-waypoints').hidden,
          waypointsList: card.querySelector('#td-env-waypoints-list').innerHTML,
          freshText: (card.querySelector('[data-bind="env-fresh-text"]') || {}).textContent,
        };
      });

    // (1) A loaded route: the card lists its locations.
    await page.evaluate((routed) => {
      const st = window.__tripDesignerState;
      Object.assign(st, routed);
      window.tdRefreshEnvironmentPreview(document.getElementById('shell-canvas'), st);
    }, ROUTE_STATE);

    const applied = await read();
    expect(applied.chips.join('|')).toContain('Beta Camp');
    expect(applied.chips.join('|')).toContain('Alpha Stop');
    expect(applied.waypointsHidden).toBe(false);

    // (2) Remove the loaded route.
    await page.evaluate(() => window.tdClearRoute(document.getElementById('shell-canvas')));
    // tdScheduleInspectorRefresh is debounced.
    await page.waitForTimeout(700);

    const cleared = await page.evaluate(() => {
      const st = window.__tripDesignerState;
      return { origin: st.origin, destination: st.destination, destinations: st.destinations.slice() };
    });
    expect(cleared.origin).toBe('');
    expect(cleared.destination).toBe('');
    expect(cleared.destinations).toEqual([]);

    const after = await read();
    // The removed route must not survive anywhere in the card.
    expect(after.chips).toEqual([]);
    expect(after.chipsInner).toBe('');
    expect(after.chipsHidden).toBe(true);
    expect(after.locInnerHidden).toBe(true);
    expect(after.waypointsHidden).toBe(true);
    expect(after.waypointsList).toBe('');
    expect(after.freshText).toBe('—');

    // (3) Re-applying a route must bring the chips back — clearing hides the
    // row, so the selector has to re-show it when a choice exists again.
    await page.evaluate((routed) => {
      const st = window.__tripDesignerState;
      Object.assign(st, routed);
      window.tdRefreshEnvironmentPreview(document.getElementById('shell-canvas'), st);
    }, ROUTE_STATE);
    await page.waitForTimeout(300);

    const reapplied = await read();
    expect(reapplied.chips.join('|')).toContain('Beta Camp');
    expect(reapplied.chipsHidden).toBe(false);
    expect(reapplied.locInnerHidden).toBe(false);
  });
});
