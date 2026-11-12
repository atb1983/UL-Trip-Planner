/**
 * e2e/trip-detail-replan.spec.mjs — the trip-detail "Start trip" button (whose
 * class/hook are still `trip-detail-replan`) opens the designer ON that trip,
 * not blank
 * =========================================================================
 *
 * WHY THIS LIVES IN THE BROWSER SUITE
 * -----------------------------------
 * The bug this pins was invisible to the unit suites: both halves existed and
 * both passed. The trip-detail view seeded `last_mission_params` (the retired
 * planner wizard's input store) while the designer's mount hydrates the
 * designer draft behind `window.__tdInspirationDraft`. Two writers, one seam,
 * no reader of the key the button actually wrote — so the button said it was
 * replanning, flipped to the designer, and the form came up empty for the trip
 * the user was looking at.
 *
 * Both fixtures are dated in the PAST, so the button's forecast gate (a trip
 * more than 5 days out cannot be started) does not refuse them — that rule is
 * unit-tested in src/panels/_shared-panel.tests.js, which drives the exported
 * `tripStartTooSoonBy` across today/+5/+6/past/undated.
 *
 * Only the real page can prove the three links together:
 *   1. the draft is WRITTEN by the button (localStorage),
 *   2. the mount CONSUMES the prefill flag and HYDRATES (designer state), and
 *   3. the hydrated values are the ones on screen (`#td-origin`, the distance
 *      pill, the checked activity tile) — a state object nobody painted would
 *      pass a state-only assertion.
 *
 * The fixture is a trip shaped like an archived History entry: the fields the
 * detail view renders (title/locationName/activity/durationDays/km/startTs)
 * plus the planner's original inputs under `missionParams`.
 */

import { test, expect } from '@playwright/test';

/** An archived trip that carries its planner inputs (the primary seed shape). */
const ARCHIVED = {
  title: 'Chamonix Traverse',
  locationName: 'Chamonix',
  activity: 'hiking',
  durationDays: 3,
  km: 21.4,
  startTs: Date.UTC(2026, 3, 12),
  missionParams: {
    cityInput: 'Chamonix',
    originLat: 45.9237,
    originLon: 6.8694,
    activity: 'hiking',
    durationDays: 3,
    distanceKm: 21.4,
  },
};

/** A pre-missionParams entry: the same facts at the top level only. */
const LEGACY = {
  title: 'Old Ridge Loop',
  locationName: 'Peaks',
  activity: 'Run',
  durationHrs: 5.5,
  startTs: Date.UTC(2026, 3, 12),
};

/**
 * The harness has no API, so boot-time diagnostics (the RPC error overlay) and
 * the first-run onboarding sit over the page and would eat the click. Same
 * fixture handling every click-driven spec here uses.
 */
async function dismissOverlays(page) {
  await page.evaluate(() => {
    document.querySelectorAll('.shared-modal-overlay, .modal-overlay, .cta-spotlight')
      .forEach((el) => el.remove());
    const loader = document.getElementById('loader');
    if (loader) loader.classList.add('hidden');
  });
}

/** Boot the shell with no active trip, so a handoff that writes nothing is visible. */
async function freshShell(page) {
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(
    () => !!(window._sharedPanel && window.globalShellMode && window.globalRightInspector),
    null,
    { timeout: 20_000 },
  );
  await dismissOverlays(page);
  await page.evaluate(() => {
    try { localStorage.removeItem('td_shell_designer_draft'); } catch (_) { /* private mode */ }
  });
}

/** Open the shared trip-detail view for `record` and press Start trip. */
async function replan(page, record) {
  await page.evaluate((trip) => { window._sharedPanel.openTripDetail(trip); }, record);
  // A late diagnostic (the harness answers most RPCs with an error) can land on
  // top of the drawer; the drawer's own panel is not a boot overlay, so removing
  // the overlays cannot delete what this test clicks.
  await dismissOverlays(page);
  const btn = page.locator('.trip-detail-replan');
  await expect(btn).toBeVisible();
  await btn.click();
  await page.waitForSelector('#tripdesigner-view', { timeout: 20_000 });
  await page.waitForSelector('#td-canvas-env', { timeout: 20_000 });
}

/** Everything the hydrated designer shows, read from the real DOM + state. */
function readDesigner(page) {
  return page.evaluate(() => {
    const canvas = document.getElementById('shell-canvas');
    const st = window.__tripDesignerState || {};
    const value = (sel) => {
      const el = canvas.querySelector(sel);
      return el ? String(el.value == null ? '' : el.value) : null;
    };
    const text = (sel) => {
      const el = canvas.querySelector(sel);
      return el ? String(el.textContent || '').trim() : null;
    };
    const checked = canvas.querySelector('#td-activity-grid .td-activity-opt[aria-checked="true"]');
    return {
      state: {
        origin: st.origin,
        originLat: st.originLat,
        originLon: st.originLon,
        destination: st.destination,
        activity: st.activity,
        durationDays: st.durationDays,
        distance: st.distance,
        startDate: st.startDate,
        tripName: st.tripName,
        tripNameAuto: st.tripNameAuto,
        routeId: st.routeId,
      },
      originInput: value('#td-origin'),
      tripNameInput: value('#td-trip-name'),
      destInput: value('#td-dest'),
      distancePill: text('#td-distance-pill-val'),
      activityChecked: checked ? checked.getAttribute('data-activity') : null,
      draft: (() => {
        try { return JSON.parse(localStorage.getItem('td_shell_designer_draft') || 'null'); } catch (_) { return null; }
      })(),
    };
  });
}

test.describe('Start trip hands the trip to the designer', () => {
  test.beforeEach(async ({ page }) => { await freshShell(page); });

  test('the designer opens prefilled with the trip\'s WHERE / WHAT / WHEN / distance', async ({ page }) => {
    await replan(page, ARCHIVED);
    // Hydration runs on the mount, right after the mode flip.
    await page.waitForFunction(
      () => {
        const st = window.__tripDesignerState;
        return !!st && st.origin === 'Chamonix' && st.durationDays === 3;
      },
      null,
      { timeout: 10_000 },
    );
    const seen = await readDesigner(page);

    // WHERE — the trip's place, with the position that belongs to it.
    expect(seen.state.origin).toBe('Chamonix');
    expect(seen.state.originLat).toBe(45.9237);
    expect(seen.state.originLon).toBe(6.8694);
    expect(seen.originInput).toBe('Chamonix');
    // A one-ended trip stays one-ended; no destination is invented.
    expect(seen.destInput).toBe('');

    // WHAT + WHEN + how far — the designer's own vocabulary (id, not the
    // display name the archive stores).
    expect(seen.state.activity).toBe('hike');
    expect(seen.activityChecked).toBe('hike');
    expect(seen.state.durationDays).toBe(3);
    expect(seen.state.distance).toBe(21.4);
    expect(seen.distancePill).toBe('21.4 km');

    // The handoff carries the PLAN, not the record: a replanned trip is a new
    // trip, scheduled for the user's next window, with its own name and no
    // route association.
    expect(String(seen.state.startDate || '')).not.toBe('');
    expect(String(seen.state.startDate || '')).not.toContain('2026-04');
    // NAME — the event's own title travels as the trip's name (user request:
    // starting a calendar trip passes the event as the name of the trip) and
    // the designer must not autofill over it.
    expect(seen.state.tripName).toBe('Chamonix Traverse');
    expect(seen.state.tripNameAuto).toBe(false);
    expect(seen.tripNameInput).toBe('Chamonix Traverse');
    expect(seen.state.routeId || '').toBe('');
    expect(seen.draft).toBeTruthy();
    expect(seen.draft.origin).toBe('Chamonix');
    expect(seen.draft.estimatedDistance).toBe(21.4);
    expect(seen.draft.tripName).toBe('Chamonix Traverse');

    // The inspector it was pressed from is gone — the designer owns the canvas.
    await expect(page.locator('.trip-detail-replan')).toHaveCount(0);
  });

  test('the journal summary\'s "Plan similar trip" path hydrates too (no manual mount)', async ({ page }) => {
    // That widget calls the same handoff with `{}` and relies on the mode flip's
    // own mount. Both entry points must land on a prefilled designer.
    await page.evaluate((trip) => { window._sharedPanel.planTripFromRecord(trip, {}); }, ARCHIVED);
    await page.waitForSelector('#tripdesigner-view', { timeout: 20_000 });
    await page.waitForFunction(
      () => window.__tripDesignerState && window.__tripDesignerState.origin === 'Chamonix',
      null,
      { timeout: 10_000 },
    );
    const seen = await readDesigner(page);
    expect(seen.state.activity).toBe('hike');
    expect(seen.state.distance).toBe(21.4);
    expect(seen.originInput).toBe('Chamonix');
  });

  test('an entry with no planner inputs still seeds what it knows', async ({ page }) => {
    await replan(page, LEGACY);
    await page.waitForFunction(
      () => {
        const st = window.__tripDesignerState;
        return !!st && st.origin === 'Peaks';
      },
      null,
      { timeout: 10_000 },
    );
    const seen = await readDesigner(page);

    expect(seen.state.origin).toBe('Peaks');
    expect(seen.originInput).toBe('Peaks');
    expect(seen.state.activity).toBe('run');
    // 5.5 logged hours round onto the designer's whole-day grid — a plan is
    // never "0 days", and the hours are not silently dropped.
    expect(seen.state.durationDays).toBe(1);
    expect(seen.distancePill).toBe('No distance set');
  });
});
