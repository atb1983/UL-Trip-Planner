/**
 * e2e/active-trip-prep-steps.spec.mjs — the journey band belongs to the Trip
 * Designer, and the Active Trip states its stage ONCE.
 * ============================================================================
 *
 * WHY THIS LIVES IN THE BROWSER SUITE
 * -----------------------------------
 * The journey band (Plan → Brief → On Trail → Wrap) used to be rendered on both
 * canvas heads. On the Active Trip it was a second readout of the same fact: the
 * three-phase roadmap a few centimetres below it names those stages where they
 * are actionable. The band was removed from this surface at the user's request
 * (2026-10) and kept in the designer, and what is left is only checkable here:
 *
 *  1. The band's ABSENCE is a page-level fact. The markup came from this view's
 *     own template, so only a real build shows whether the surface still ships
 *     it — a unit test can read the source, not the served page.
 *  2. The vocabulary is the point. The roadmap's stage names come from the band
 *     component (`TripPrepSteps.stepFor`), not from English literals typed into
 *     the view, and the only way a drift between the two shows up is by reading
 *     both off one page.
 *
 * Scope note: the trip state is driven through the app's own confirm-state
 * writers (the same ones the deploy CTA uses) and the canvas is re-synced with
 * the app's own `globalUpdateTripUI`. This spec is about what the surface STATES,
 * not about the controls that change it.
 */

import { test, expect } from '@playwright/test';

/** Is the journey band on the page at all, and where? */
async function readBandPresence(page) {
  return page.evaluate(() => {
    const band = document.querySelector('[data-prep-steps]');
    const headBand = document.querySelector('.at-canvas-head [data-prep-steps]');
    return {
      anywhere: !!band,
      inHead: !!headBand,
      bands: document.querySelectorAll('.prep-steps').length,
      groups: document.querySelectorAll('.at-canvas-title-group').length,
      title: (document.querySelector('.at-canvas-title-group .at-canvas-title') || {}).textContent || null,
    };
  });
}

/**
 * The Active Trip's own stage readout: the roadmap's three phases. `hooks` are
 * the i18n keys the nodes carry, which is how this spec checks that the names
 * come from the band component's vocabulary rather than from literals here.
 */
async function readRoadmap(page) {
  return page.evaluate(() => {
    const nodes = Array.from(document.querySelectorAll('.ha-step[data-rm-step]'));
    const label = (n) => {
      const sl = n.querySelector('.ha-sl');
      return sl ? sl.textContent.trim() : null;
    };
    const active = nodes.find((n) => n.classList.contains('active') || n.classList.contains('ha-step--active'));
    return {
      labels: nodes.map(label),
      hooks: nodes.map((n) => {
        const sl = n.querySelector('.ha-sl');
        return sl ? sl.getAttribute('data-i18n') : null;
      }),
      active: active ? label(active) : null,
      activeHook: active ? (() => {
        const sl = active.querySelector('.ha-sl');
        return sl ? sl.getAttribute('data-i18n') : null;
      })() : null,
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
  await page.waitForSelector('.at-canvas-title-group .at-canvas-title', { timeout: 20_000 });
  await page.waitForSelector('#at-rm-stepper', { timeout: 20_000 });
  await page.waitForTimeout(1200);
}

test.describe('Active Trip head — no journey band, and the roadmap names the stages', () => {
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

  test('the Active Trip head carries no journey band (the designer owns it)', async ({ page }) => {
    await deployTrip(page);

    const band = await readBandPresence(page);
    // The regression this pins shut: the surface shipped the band again.
    expect(band.inHead).toBe(false);
    expect(band.anywhere).toBe(false);
    expect(band.bands).toBe(0);
    // …and the identity block is still there, holding the surface name.
    expect(band.groups).toBe(1);
    expect(band.title).toBe('Current Trip');
  });

  test('the roadmap reads its stage names from the band component', async ({ page }) => {
    await deployTrip(page);

    const road = await readRoadmap(page);
    const vocab = await page.evaluate(() => {
      const tp = window.TripPrepSteps;
      if (!tp || typeof tp.stepFor !== 'function') return null;
      return ['brief', 'ontrail', 'wrap'].map((key) => {
        const step = tp.stepFor(key);
        return step ? { key: step.key, i18n: step.i18n, label: step.label } : null;
      });
    });

    expect(vocab).not.toBeNull();
    // The three phases ARE the band's last three stages — same keys, same words.
    expect(road.hooks).toEqual(vocab.map((s) => s.i18n));
    expect(road.hooks).toEqual([
      'designer.steps.prep', 'designer.steps.ontrail', 'designer.steps.wrap',
    ]);
    expect(road.labels).toEqual(vocab.map((s) => s.label));
    expect(road.labels).toEqual(['Brief', 'On Trail', 'Wrap']);
    // A trip that has not left is at Brief — not on On Trail, which is what the
    // old fixed-stage band claimed.
    expect(road.activeHook).toBe('designer.steps.prep');
  });

  test('the head is one navigation unit: the ways out, then the identity block', async ({ page }) => {
    await deployTrip(page);

    const row = await page.evaluate(() => {
      const head = document.querySelector('.at-canvas-head');
      const group = head.querySelector('.at-canvas-title-group');
      const edit = document.getElementById('at-btn-back-designer');
      const dash = document.getElementById('at-btn-back-dashboard');
      const r = (el) => el.getBoundingClientRect();
      return {
        backButtons: Array.from(head.querySelectorAll('button')).map((b) => b.id),
        // Order is the contract: two ways out, then the thing you are looking at.
        dashLeft: Math.round(r(dash).x),
        editLeft: Math.round(r(edit).x),
        groupLeft: Math.round(r(group).x),
        editVisible: !!(edit.offsetWidth || edit.offsetHeight),
        editText: edit ? edit.textContent.trim() : null,
        title: (group.querySelector('.at-canvas-title') || {}).textContent,
        titleLeft: Math.round(r(group.querySelector('.at-canvas-title')).x),
        groupHasBand: !!group.querySelector('[data-prep-steps]'),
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
    expect(row.title).toBe('Current Trip');
    expect(row.groupHasBand).toBe(false);
    expect(row.titleLeft).toBeGreaterThanOrEqual(row.editLeft);
  });

  test('the roadmap is translated, and keeps the band’s names', async ({ page }) => {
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

    const road = await readRoadmap(page);
    // Each roadmap step carries the band's own i18n key, so a node can never
    // fall back to the English literal the template ships.
    expect(road.hooks).toEqual([
      'designer.steps.prep', 'designer.steps.ontrail', 'designer.steps.wrap',
    ]);
    // Spanish, not the English literals.
    expect(road.labels).toEqual(['Informe', 'En Ruta', 'Cierre']);
  });

  test('a trip that has not left is at Brief, and the later phases stay locked', async ({ page }) => {
    await deployTrip(page);

    const road = await readRoadmap(page);
    const phases = await page.evaluate(() => Array.from(document.querySelectorAll('.ha-step[data-rm-step]')).map((n) => {
      const sl = n.querySelector('.ha-sl');
      return {
        hook: sl ? sl.getAttribute('data-i18n') : null,
        active: n.classList.contains('active') || n.classList.contains('ha-step--active'),
        locked: n.classList.contains('locked'),
      };
    }));

    // The regression a fixed stage caused: a trip awaiting confirmation claimed
    // it had departed. The readout must not name a stage the trip has not
    // reached — Brief is the active phase, the two later ones are locked.
    expect(phases.map((p) => p.active)).toEqual([true, false, false]);
    expect(phases.map((p) => p.locked)).toEqual([false, true, true]);
    expect(road.activeHook).toBe('designer.steps.prep');
    expect(road.active).toBe('Brief');
    // The stage the readout is DERIVED from is the deploy CTA's to change (the
    // AT's confirm-state cache is module-level and only that path writes it), so
    // this spec stops at the stage the trip is really at instead of faking a
    // transition the surface cannot observe.
  });

  test('and the band is still the designer’s — it renders there, beside its title', async ({ page }) => {
    // The other half of the request: removing it from the Active Trip must not
    // take it away from the designer, where it is that surface's own stage
    // readout (the designer has no roadmap to read it from).
    await deployTrip(page);
    // 'designing' is the designer's shell mode (ShellMode.VALID_MODES:
    // 'dashboard' | 'designing' | 'deployed').
    await page.evaluate(() => {
      if (window.globalShellMode) window.globalShellMode.set('designing');
    });
    await page.waitForSelector('.canvas-head-lead [data-prep-steps]', { timeout: 20_000 });
    await page.waitForTimeout(600);

    const band = await page.evaluate(() => {
      const el = document.querySelector('.canvas-head-lead [data-prep-steps]');
      const lead = el.closest('.canvas-head-lead');
      const r = (n) => n.getBoundingClientRect();
      return {
        inLead: !!document.querySelector('.canvas-head-lead [data-prep-steps]'),
        // ONE band on the page, and it is the designer's own instance.
        bands: document.querySelectorAll('[data-prep-steps]').length,
        bandId: el.getAttribute('id'),
        stage: el.getAttribute('data-prep-stage'),
        steps: el.querySelectorAll('.prep-step').length,
        labels: Array.from(el.querySelectorAll('.prep-lbl')).map((l) => l.textContent.trim()),
        current: (el.querySelector('.prep-step[aria-current="step"] .prep-lbl') || {}).textContent || null,
        titleLeft: Math.round(r(lead.querySelector('.canvas-title')).x),
        bandLeft: Math.round(r(el).x),
      };
    });

    expect(band.inLead).toBe(true);
    expect(band.bands).toBe(1);
    expect(band.bandId).toBe('td-prep-steps');
    expect(band.steps).toBe(4);
    expect(band.labels).toEqual(['Plan', 'Brief', 'On Trail', 'Wrap']);
    // The designer states a READINESS: an unfinished plan is at Plan, not Brief.
    expect(['plan', 'brief']).toContain(band.stage);
    expect(band.current).toBe(band.stage === 'plan' ? 'Plan' : 'Brief');
    // Stacked under the title, not beside it.
    expect(Math.abs(band.bandLeft - band.titleLeft)).toBeLessThanOrEqual(2);
  });
});
