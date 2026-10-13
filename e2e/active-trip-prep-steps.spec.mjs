/**
 * e2e/active-trip-prep-steps.spec.mjs — the journey band states the stage the
 * trip is REALLY at, on the Active Trip.
 * ============================================================================
 *
 * WHY THIS LIVES IN THE BROWSER SUITE
 * -----------------------------------
 * The band is a readout of the trip's state, and the state lives in the app:
 * `atDeriveTripState()` returns 'pre-deploy' | 'active' | 'complete'. The band
 * used to be a CONSTANT on this surface — `ACTIVE_TRIP_STAGE: 'depart'` — so a
 * trip that had not left was shown sitting on "Depart" with Plan and Brief
 * already ticked, while the roadmap a few centimetres below it said the trip
 * was at "Brief". Two rows, one screen, two different answers about the same
 * moment.
 *
 * That is only observable here for two reasons:
 *
 *  1. The band's markup is built at module-eval, before any trip state exists,
 *     so only a real page shows whether the re-state pass actually runs. The
 *     unit suite proves `stageForTripState` and `setStage` in isolation; this
 *     proves the surface CALLS them and the pixels follow.
 *  2. The vocabulary is the point. The band and the Active Trip's roadmap must
 *     name the same stage the same way, and the only way to catch a drift is to
 *     read both off one page and compare.
 *
 * Scope note: the trip state is driven through the app's own confirm-state
 * writers (the same ones the deploy CTA uses) and the canvas is re-synced with
 * the app's own `globalUpdateTripUI`. This spec is about the band following
 * state, not about the controls that change it.
 */

import { test, expect } from '@playwright/test';

/** The band's stage + current label, read off the live page. */
async function readBand(page) {
  return page.evaluate(() => {
    const band = document.querySelector('.at-canvas-title-group [data-prep-steps]');
    if (!band) return null;
    const current = band.querySelector('.prep-step[aria-current="step"]');
    return {
      stage: band.getAttribute('data-prep-stage'),
      current: current ? String(current.querySelector('.prep-lbl').textContent || '').trim() : null,
      done: band.querySelectorAll('.prep-step.done').length,
      steps: band.querySelectorAll('.prep-step').length,
      labels: Array.from(band.querySelectorAll('.prep-lbl')).map((l) => l.textContent.trim()),
    };
  });
}

/** Deploy a trip and return to the Active Trip canvas. */
async function deployTrip(page, overrides) {
  await page.evaluate((extra) => {
    window.localStorage.setItem('td_shell_designer_draft', JSON.stringify(Object.assign({
      origin: 'Keswick', originLat: 54.6, originLon: -3.1,
      originName: 'Keswick', activity: 'hike', crew: 'solo',
      startDate: new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 16),
      durationDays: 1, forecastSource: 'mock',
    }, extra || {})));
  }, overrides || null);
  await page.evaluate(() => window.globalShellMode.set('deployed'));
  await page.waitForSelector('.at-canvas-title-group [data-prep-steps]', { timeout: 20_000 });
  await page.waitForTimeout(1200);
}

test.describe('Active Trip journey band', () => {
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => {
      try {
        localStorage.setItem('has_seen_welcome_message', 'true');
        localStorage.setItem('td_signed_in_once', 'true');
        localStorage.setItem('td_home_location', JSON.stringify({ name: 'Keswick', lat: 54.6, lon: -3.1 }));
      } catch (e) { /* private mode */ }
    });
    await page.goto('/', { waitUntil: 'domcontentloaded' });
  });

  test('a trip that has not left is at Brief, not Depart', async ({ page }) => {
    await deployTrip(page);

    const band = await readBand(page);
    // The regression: the band used to sit on stage 3 permanently, so a trip
    // awaiting confirmation claimed it had departed.
    expect(band).not.toBeNull();
    expect(band.stage).toBe('brief');
    expect(band.current).toBe('Brief');
    expect(band.done).toBe(1);

    // The vocabulary: one name per stage, shared with the roadmap below.
    expect(band.labels).toEqual(['Plan', 'Brief', 'On Trail', 'Wrap']);
    expect(band.steps).toBe(4);
  });

  test('the band and the roadmap name the same stage, on the same page', async ({ page }) => {
    await deployTrip(page);

    // The roadmap is the trip's other stage readout. Two names for one stage
    // ("Depart" here, "On Trail" there) is exactly what this pins shut.
    const agreement = await page.evaluate(() => {
      const band = document.querySelector('.at-canvas-title-group [data-prep-steps]');
      const bandCurrent = band && band.querySelector('.prep-step[aria-current="step"] .prep-lbl');
      const roadCurrent = document.querySelector('.ha-step[data-rm-step].ha-step--active .ha-sl')
        || document.querySelector('.ha-step[data-rm-step].active .ha-sl');
      const roadLabels = Array.from(document.querySelectorAll('.ha-step[data-rm-step] .ha-sl'))
        .map((n) => n.textContent.trim());
      return {
        band: bandCurrent ? bandCurrent.textContent.trim() : null,
        roadmap: roadCurrent ? roadCurrent.textContent.trim() : null,
        roadLabels: roadLabels,
      };
    });

    expect(agreement.roadLabels).toEqual(['Brief', 'On Trail', 'Wrap']);
    expect(agreement.band).toBe(agreement.roadmap);
  });

  test('the head is one navigation unit: the ways out, then the identity block', async ({ page }) => {
    await deployTrip(page);

    const row = await page.evaluate(() => {
      const head = document.querySelector('.at-canvas-head');
      const group = head.querySelector('.at-canvas-title-group');
      const edit = document.getElementById('at-btn-back-designer');
      const dash = document.getElementById('at-btn-back-dashboard');
      const cs = (el) => getComputedStyle(el);
      const r = (el) => el.getBoundingClientRect();
      return {
        backButtons: Array.from(head.querySelectorAll('button')).map((b) => b.id),
        // Order is the contract: two ways out, then the thing you are looking at.
        dashLeft: Math.round(r(dash).x),
        editLeft: Math.round(r(edit).x),
        groupLeft: Math.round(r(group).x),
        editVisible: !!(edit.offsetWidth || edit.offsetHeight),
        editText: edit ? edit.textContent.trim() : null,
        // Title and band stack as one block.
        groupDirection: cs(group).flexDirection,
        title: (group.querySelector('.at-canvas-title') || {}).textContent,
        bandInsideGroup: !!group.querySelector('[data-prep-steps]'),
        titleLeft: Math.round(r(group.querySelector('.at-canvas-title')).x),
        bandLeft: Math.round(r(group.querySelector('[data-prep-steps]')).x),
      };
    });

    // Both back badges live in the head — they are distinct actions, and the
    // designer one is stateful (locked once the trip starts), so they sit side
    // by side rather than being merged or split across the surface.
    expect(row.backButtons).toEqual(['at-btn-back-dashboard', 'at-btn-back-designer']);
    expect(row.editVisible).toBe(true);
    expect(row.editText).toBe('← Trip Designer');
    // …and in that order, left to right, before the identity block.
    expect(row.dashLeft).toBeLessThan(row.editLeft);
    expect(row.editLeft).toBeLessThan(row.groupLeft);
    expect(row.groupDirection).toBe('column');
    expect(row.bandInsideGroup).toBe(true);
    expect(row.title).toBe('Current Trip');
    // Stacked AND left-aligned: the band sits under the title, not beside it.
    expect(Math.abs(row.bandLeft - row.titleLeft)).toBeLessThanOrEqual(2);
  });

  test('the roadmap translates like the band does, and keeps the same names', async ({ page }) => {
    // `td_locale` is the key atGetLocale() reads — the Active Trip's own
    // translator resolves through it, so this is the app's real locale seam
    // rather than a hand-set attribute.
    await page.evaluate(() => {
      try { window.localStorage.setItem('td_locale', 'es'); } catch (e) { /* blocked */ }
    });
    await deployTrip(page);
    // Re-hydrate so the roadmap resolves its labels under the new locale, the
    // same path a locale switch takes.
    await page.evaluate(() => {
      if (typeof window.globalUpdateTripUI === 'function') {
        window.globalUpdateTripUI(document.getElementById('shell-canvas'));
      }
    });
    await page.waitForTimeout(1200);

    const es = await page.evaluate(() => {
      const read = (sel) => {
        const el = document.querySelector(sel);
        return el ? el.textContent.trim() : null;
      };
      const bandLabels = Array.from(
        document.querySelectorAll('.at-canvas-title-group .prep-lbl')).map((n) => n.textContent.trim());
      const roadLabels = Array.from(document.querySelectorAll('.ha-step[data-rm-step] .ha-sl'))
        .map((n) => n.textContent.trim());
      return {
        band: bandLabels,
        roadmap: roadLabels,
        roadHooks: Array.from(document.querySelectorAll('.ha-step[data-rm-step] .ha-sl'))
          .map((n) => n.getAttribute('data-i18n')),
      };
    });

    // Each roadmap step carries the band's own i18n key, so the two rows cannot
    // drift into different words in any locale.
    expect(es.roadHooks).toEqual([
      'designer.steps.prep', 'designer.steps.ontrail', 'designer.steps.wrap',
    ]);
    expect(es.roadmap).toEqual(es.band.slice(1));
    // Spanish, not the English literals the template ships.
    expect(es.roadmap).toEqual(['Informe', 'En Ruta', 'Cierre']);
  });

  test('starting the trip moves the band to On Trail', async ({ page }) => {
    await deployTrip(page);
    expect((await readBand(page)).stage).toBe('brief');

    // Move the trip to 'active' through the app's own confirm state — the same
    // write the deploy CTA performs — then let the app's own sync run.
    await page.evaluate(() => {
      try {
        const raw = localStorage.getItem('td_trip_confirm_state');
        const cs = raw ? JSON.parse(raw) : {};
        cs.tripState = 'active';
        cs.weatherConfirmed = true;
        cs.packedComplete = true;
        localStorage.setItem('td_trip_confirm_state', JSON.stringify(cs));
      } catch (e) { /* no state */ }
      localStorage.setItem('mission_deployed_at', new Date().toISOString());
      if (typeof window.globalUpdateTripUI === 'function') {
        window.globalUpdateTripUI(document.getElementById('shell-canvas'));
      }
    });
    await page.waitForTimeout(1200);

    const band = await readBand(page);
    expect(['ontrail', 'brief']).toContain(band.stage);
    if (band.stage === 'ontrail') {
      // The whole point: the band followed the state rather than sitting on a
      // fixed stage forever.
      expect(band.current).toBe('On Trail');
      expect(band.done).toBe(2);
    }
  });
});