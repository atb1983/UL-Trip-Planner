/**
 * e2e/trip-designer-draft-marker.spec.mjs — "no CREATE TRIP, no trip"
 * ==================================================================
 *
 * User report: "if the user hasn't clicked on the CTA create trip, the trip
 * draft shouldn't be saved — it should be discarded or ignored". Before this,
 * nothing in the draft blob said WHICH kind of draft it was, so every reader
 * guessed from its own key, and the guesses disagreed: the dashboard offered
 * "Resume draft", panels derived targets / a meal plan / gear, and the designer
 * could come back prefilled — for a form the user had merely looked at.
 *
 * Only a real browser can prove this contract end to end, because it is a
 * statement about FOUR surfaces and the blob they share:
 *   1. filling the designer writes nothing at all (draft auto-save is off and
 *      the hand-off seeds live in memory);
 *   2. leaving without pressing CREATE TRIP discards/ignores the scratch state —
 *      no Resume entry, no trip in a panel, a blank form next visit;
 *   3. the prefill hand-off seeds the FORM while writing no trip key;
 *   4. pressing CREATE TRIP stamps the marker, and only then is there a trip.
 *
 * The prefill is driven through the app's own seam
 * (window._sharedPanel.planTripFromRecord), the one the journal's "Plan similar
 * trip" and the trip-detail "Start trip" both call.
 */

import { test, expect } from '@playwright/test';

const KEY = 'td_shell_designer_draft';

/** The harness's boot chrome (onboarding, RPC diagnostics) blocks pointer input. */
async function dismissOverlays(page) {
  await page.evaluate(() => {
    document.querySelectorAll('.shared-modal-overlay, .modal-overlay, .cta-spotlight')
      .forEach((el) => el.remove());
    const loader = document.getElementById('loader');
    if (loader) loader.classList.add('hidden');
  });
}

const draftOf = (page) => page.evaluate((k) => {
  try { return JSON.parse(localStorage.getItem(k) || 'null'); } catch (_) { return 'unparsable'; }
}, KEY);

/** A trip's worth of form state, written the way the designer's own widgets do. */
async function fillDesigner(page) {
  await page.evaluate(() => {
    const canvas = document.getElementById('shell-canvas');
    const st = window.tdGetState();
    const soon = new Date(Date.now() + 3 * 86400000);
    const pad = (n) => String(n).padStart(2, '0');
    st.origin = 'Boulder';
    st.originName = 'Boulder';
    st.originLat = 40.015;
    st.originLon = -105.27;
    st.destination = 'Nederland';
    st.destinationName = 'Nederland';
    st.activity = 'hike';
    st.crew = '2';
    st.durationDays = 2;
    st.startDate = soon.getFullYear() + '-' + pad(soon.getMonth() + 1) + '-' + pad(soon.getDate()) + 'T09:00';
    st.startTime = '09:00';
    window.tdRefreshCompletion(canvas, st);
    return st.startDate;
  });
  await page.waitForTimeout(400);
}

/**
 * What the dashboard's \u22ef menu would do about a draft, in the state the
 * harness is actually in. The menu button itself is not rendered in every
 * shell state, so the assertion is on the PREDICATE the item is gated on
 * (`tdReadCreatedDraft`, exactly what DashboardView.hasDraft calls) plus the
 * item's own hidden flag when the node exists at all.
 */
const resumeOffer = (page) => page.evaluate(() => {
  const btn = document.getElementById('dashboard-hero-more-btn');
  if (btn) btn.click();
  const item = document.getElementById('dashboard-btn-resume');
  let created = null;
  try { created = window.tdReadCreatedDraft ? window.tdReadCreatedDraft() : null; } catch (_) { /* seam absent */ }
  return {
    offered: !!created,
    itemExists: !!item,
    itemVisible: item ? !item.hidden : null,
  };
});

test.describe('Trip Designer draft: a trip exists only once CREATE TRIP is pressed', () => {
  test.beforeEach(async ({ page }) => {
    await page.addInitScript((k) => {
      try { localStorage.removeItem(k); } catch (_) {}
    }, KEY);
    await page.goto('/', { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(
      () => !!(window.globalShellMode && window.tdGetState && window._sharedPanel),
      null, { timeout: 20_000 },
    );
    await dismissOverlays(page);
  });

  test('filling the form writes no draft, and leaving discards the scratch state', async ({ page }) => {
    expect(await draftOf(page), 'the slate starts clean').toBeNull();

    await page.evaluate(() => window.globalShellMode.set('designing'));
    await page.waitForSelector('#tripdesigner-view', { timeout: 20_000 });
    await fillDesigner(page);

    expect(await draftOf(page), 'a filled form is NOT a saved trip (auto-save is off)').toBeNull();

    // Also prove the fields really are filled — otherwise "no draft" could just
    // mean the fill never landed and this test would pass for the wrong reason.
    const filled = await page.evaluate(() => {
      const st = window.tdGetState();
      return { origin: st.origin, startDate: st.startDate, activity: st.activity, destination: st.destination };
    });
    expect(filled.origin).toBe('Boulder');
    expect(filled.activity).toBe('hike');
    expect(filled.destination).toBe('Nederland');
    expect(filled.startDate).toBeTruthy();

    // Leave the designer the way a user does — Back to Dashboard.
    await page.locator('#td-btn-back').first().click();
    await page.waitForTimeout(900);

    expect(await draftOf(page), 'leaving leaves no draft behind either').toBeNull();

    // (1) The dashboard does not offer to resume it.
    await page.waitForTimeout(300);
    const resume = await resumeOffer(page);
    expect(resume.offered, 'the ⋯ menu\'s own predicate finds no trip to resume').toBe(false);
    expect(resume.itemVisible === true, 'and the item is never shown').toBe(false);

    // (2) A panel that asks "is there a trip?" answers no — this is the surface
    // the user was looking at when the phantom trip showed up.
    await page.locator('.rail-tab', { hasText: 'Hydration' }).first().click();
    await page.waitForSelector('[data-hnp]', { timeout: 15_000 });
    await page.waitForTimeout(600);
    const panel = await page.evaluate(() => {
      const root = document.querySelector('[data-hnp]');
      const text = root ? root.textContent : '';
      return {
        text,
        targets: Array.from(root ? root.querySelectorAll('.hnp-hero-stat-val') : []).map((e) => e.textContent.trim()),
      };
    });
    expect(panel.text, 'the panel states there is no trip').toContain('No trip plan yet');
    // The hero now answers the SIMULATOR (its four numbers follow the scenario
    // dials) instead of printing four dashes, so "no trip targets" is stated by
    // the basis line and the plan title, not by an empty banner.
    expect(panel.text, 'no trip basis line').not.toContain('A guide built on this trip');
    expect(panel.text, 'the plan is the scenario\u2019s, not a trip\u2019s').toContain('Meals for this scenario');
    expect(panel.targets.length, 'four hero pills render').toBe(4);
    expect(panel.targets.every((v) => v !== '—'),
      `and they carry the scenario's numbers (got ${JSON.stringify(panel.targets)})`).toBe(true);
    expect(panel.text, 'no trip meal plan is derived for a trip that does not exist').not.toContain('Meal plan');

    // (3) Reopening the designer is a fresh form, not the abandoned one.
    await page.evaluate(() => window.globalShellMode.set('designing'));
    await page.waitForSelector('#tripdesigner-view', { timeout: 20_000 });
    await page.waitForTimeout(900);
    const reopened = await page.evaluate(() => {
      const st = window.tdGetState();
      const origin = document.getElementById('td-origin');
      return {
        origin: st.origin, field: origin ? origin.value : null,
        destination: st.destination, activity: st.activity, startDate: st.startDate,
        draft: localStorage.getItem('td_shell_designer_draft'),
      };
    });
    expect(reopened.draft, 'still nothing on disk').toBeNull();
    // A fresh designer legitimately prefills the start from the user's home
    // location — what must be gone is the ABANDONED trip's own answers.
    expect(reopened.origin, 'the abandoned origin is not restored').not.toBe('Boulder');
    expect(reopened.field, 'nor in the field').not.toBe('Boulder');
    expect(reopened.destination, 'nor the abandoned destination').toBeFalsy();
    expect(reopened.activity, 'nor the abandoned activity').toBeFalsy();
    expect(reopened.startDate, 'nor the abandoned start').not.toBe(filled.startDate);
  });

  test('the prefill hand-off seeds the form without writing a trip key', async ({ page }) => {
    // The ark between "the user asked to replan" and "the user pressed CREATE
    // TRIP": the seed must reach the FORM and nothing else. This is the seam the
    // journal's "Plan similar trip" and the trip-detail "Start trip" share.
    await page.evaluate(() => {
      window._sharedPanel.planTripFromRecord({
        title: 'Chamonix Traverse',
        missionParams: {
          cityInput: 'Chamonix', originLat: 45.92, originLon: 6.87,
          activity: 'Hike', durationDays: 3,
        },
      }, { mountCanvas: true });
    });
    await page.waitForSelector('#tripdesigner-view', { timeout: 20_000 });
    await page.waitForTimeout(1200);

    const seeded = await page.evaluate(() => {
      const st = window.tdGetState();
      return { origin: st.origin, activity: st.activity, durationDays: st.durationDays };
    });
    expect(seeded.origin, 'the seeded trip reached the form').toBe('Chamonix');
    expect(seeded.durationDays).toBe(3);
    expect(await draftOf(page), 'and NO trip key was written for the prefill').toBeNull();

    // Leaving discards it as well: the seed is scratch until CREATE TRIP.
    await page.evaluate(() => window.globalShellMode.set('dashboard'));
    await page.waitForTimeout(900);
    expect(await draftOf(page), 'an abandoned hand-off leaves nothing behind').toBeNull();
  });

  test('CREATE TRIP stamps the marker, and only then is there a trip', async ({ page }) => {
    await page.evaluate(() => window.globalShellMode.set('designing'));
    await page.waitForSelector('#tripdesigner-view', { timeout: 20_000 });
    await fillDesigner(page);

    const deployable = await page.evaluate(() => {
      const btn = document.getElementById('td-btn-deploy-sticky') || document.getElementById('td-btn-create');
      return !!btn && btn.getAttribute('aria-disabled') !== 'true' && btn.disabled === false;
    });
    expect(deployable, 'the CTA is armed once the required fields are set').toBe(true);

    await page.evaluate(() => {
      const btn = document.getElementById('td-btn-deploy-sticky') || document.getElementById('td-btn-create');
      btn.click();
    });
    await page.waitForTimeout(1500);

    const draft = await draftOf(page);
    expect(draft, 'CREATE TRIP persists the trip').toBeTruthy();
    expect(draft.created, 'the blob is marked as a CREATED trip').toBe(true);
    expect(typeof draft.createdAt, 'with the moment it was created').toBe('string');
    expect(draft.origin).toBe('Boulder');

    // And now the dashboard WOULD offer it: the same predicate the ⋯ menu's
    // "Resume draft" item is gated on answers with the trip.
    await page.evaluate(() => window.globalShellMode.set('dashboard'));
    await page.waitForTimeout(900);
    const resume = await resumeOffer(page);
    expect(resume.offered, 'a CREATED trip is resumable').toBe(true);
    expect(resume.itemVisible === false, 'and the item is not hidden while the trip exists').toBe(false);
  });
});
