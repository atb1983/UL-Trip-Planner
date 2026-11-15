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
  // `elev` is the canonical per-waypoint elevation key (MapPanel stores it
  // there); it backs the trip's start/end elevation labels.
  waypoints: [
    { lat: 54.45, lon: -3.05, name: 'Trailhead', elev: 120 },
    { lat: 54.47, lon: -3.08, name: 'Beck Head', pointType: 'water', elev: 210 },
    { lat: 54.49, lon: -3.11, name: 'Summit Cairn', pointType: 'summit', elev: 780 },
        { lat: 54.52, lon: -3.07, name: 'Base Camp', pointType: 'shelter', elev: 340 },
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
          originLat: st.originLat,
          originLon: st.originLon,
          destinationLat: st.destinationLat,
          destinationLon: st.destinationLon,
          ascent: st.ascent,
          startElev: st.startElev,
          endElev: st.endElev,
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
    // Ascent is a GAIN, so the chip shows it signed and unit-aware ('+ 640 m'),
    // the same shape the Trip Map Preview card renders and
    // `TripDesignerView.tests.js` pins for the chip (/^\+ 1,?240 m$/). An
    // unsigned expectation here was asserting a convention the app does not use.
    expect(applied.chip.ascent).toBe('+ 640 m');
    // Location COORDINATES come from the route's own waypoints, not the
    // home-location prefill — the labels and the coords must name the same
    // place, or every downstream surface that reads lat/lon points elsewhere.
    expect(applied.state.originLat).toBe(54.45);
    expect(applied.state.originLon).toBe(-3.05);
    expect(applied.state.destinationLat).toBe(54.52);
    expect(applied.state.destinationLon).toBe(-3.07);
    // Elevation travels with the route: total ascent + end-point elevations.
    expect(applied.state.ascent).toBe(640);
    expect(applied.state.startElev).toBe(120);
    expect(applied.state.endElev).toBe(340);
    // Waypoint badge counts the waypoints by their type.
    //
    // The GLYPHS are read from `POINT_TYPES`, the one canonical table the badge
    // renders from, rather than typed in here. They used to be literals, and a
    // deliberate vocabulary change (`shelter` ⛺ → 🛖, with the `camp` type gone)
    // then read here as a product regression. The badge and the test were
    // answering different questions; now both read the same source.
    const glyphs = await page.evaluate(() =>
      import('/js/route-ui-helpers.mjs').then((m) => {
        const by = Object.fromEntries((m.POINT_TYPES || []).map((p) => [p.key, p.icon]));
        return { water: by.water, summit: by.summit, shelter: by.shelter };
      }));
    expect(applied.chip.waypoints).toContain('4 waypoints');
    expect(applied.chip.waypoints).toContain(`${glyphs.water}1`);
    expect(applied.chip.waypoints).toContain(`${glyphs.summit}1`);
    expect(applied.chip.waypoints).toContain(`${glyphs.shelter}1`);
    // …and the one the old literal named is genuinely gone from the vocabulary,
    // so this cannot pass against a retired glyph.
    expect(await page.evaluate(() =>
      import('/js/route-ui-helpers.mjs').then((m) =>
        !(m.POINT_TYPES || []).some((p) => p.key === 'camp'))),
      'the camp point type is retired — shelter is the one that remains');
    // Conditions card: travel order, with the route's point types.
    // Same owner as the badge: the strip's per-point glyphs come from
    // POINT_TYPES too, so this reads the canonical vocabulary rather than a
    // remembered emoji. The strip LEADS with the start point (user report
    // 2026-11: it began at the first stop, so the picked origin vanished from a
    // card that is supposed to describe the route the Where section holds).
    expect(applied.strip.length, JSON.stringify(applied.strip)).toBe(4);
    expect(applied.strip[0]).toContain('Trailhead');
    expect(applied.strip.slice(1).join('→'))
      .toBe(`${glyphs.water} Beck Head→${glyphs.summit} Summit Cairn→${glyphs.shelter} Base Camp`);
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
    // The route's coords + elevation go with it.
    expect(cleared.state.originLat).toBe(null);
    expect(cleared.state.destinationLat).toBe(null);
    expect(cleared.state.ascent).toBe(before.state.ascent);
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

  test('carries the route coordinates and elevation into the deployed-trip handoff', async ({ page }) => {
    await page.evaluate((route) => {
      window.tdApplyRoute(document.getElementById('shell-canvas'), route);
    }, ROUTE);
    await page.waitForTimeout(300);

    // Fill only what the route does not own (the Create CTA stays disabled
    // otherwise), then deploy for real through the sticky bar button.
    await page.evaluate(() => {
      const st = window.tdGetState();
      st.crew = '2';
      st.durationDays = 2;
      st.startDate = '2026-09-21T08:00:00.000Z';
      if (typeof window.tdRefreshCompletion === 'function') {
        window.tdRefreshCompletion(document.getElementById('shell-canvas'), st);
      }
    });
    await page.waitForTimeout(200);
    await page.evaluate(() => {
      const btn = document.getElementById('td-btn-deploy-sticky') || document.getElementById('td-btn-create');
      if (btn) btn.click();
    });
    await page.waitForTimeout(1500);

    // The stored handoff is what ActiveTripView builds the trip from: the
    // route's coords and elevation must be in it, not just in live state.
    const draft = await page.evaluate(() => {
      try { return JSON.parse(localStorage.getItem('td_shell_designer_draft') || 'null'); } catch (_) { return null; }
    });
    expect(draft).toBeTruthy();
    expect(draft.routeId).toBe('sr-apply-1');
    expect(draft.distance).toBe(12.4);
    expect(draft.originLat).toBe(54.45);
    expect(draft.originLon).toBe(-3.05);
    expect(draft.destinationLat).toBe(54.52);
    expect(draft.destinationLon).toBe(-3.07);
    expect(draft.ascent).toBe(640);
    expect(draft.startElev).toBe(120);
    expect(draft.endElev).toBe(340);
  });
});
