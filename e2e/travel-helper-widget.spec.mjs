/**
 * e2e/travel-helper-widget.spec.mjs — where the Travel Helper's two actions live
 * NOW, in a REAL browser against the BUILT frontend.
 * ============================================================================
 * WHY THIS LIVES IN THE BROWSER SUITE
 * ----------------------------------
 * The Travel Helper card (dashboard digest + Active Trip alias) was retired on
 * 2026-10-17 (user request: "remove the travelhelperwidget it is not in used"),
 * and two claims about the served build can only be checked in a real document:
 *
 *   1. The card is GONE from BOTH canvases — no slot, no mounted card, and no
 *      leftover widget chrome. A unit assertion can see the source lists; only
 *      the page proves the registry, the fixture-driven catalogue and the step
 *      layout all agree that it is not mounted.
 *   2. The surface it stood in for is still reachable: the Active Trip panel's
 *      footer carries Emergency SOS and "I have a problem", both as real 44px
 *      targets in one row, and the triage button lands the reader on the panel's
 *      questionnaire. Losing the card must not lose the two actions — that is
 *      the whole reason the footer exists.
 *
 * WHAT IT DOES NOT COVER
 * ----------------------
 * The panel's own filter bar, digest and advice cards are pinned by
 * e2e/travel-helper-filters.spec.mjs; the catalogue and the triage tree are
 * pinned by src/services/TravelHelperCatalog.tests.js and
 * src/panels/TravelHelperPanel.tests.js. This file is the retirement + footer
 * contract only.
 */

import { test, expect } from '@playwright/test';

function isoFromNow(days) {
  const d = new Date(Date.now() + days * 86400000);
  const p = (n) => String(n).padStart(2, '0');
  return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + 'T06:00';
}

/** The shell's modals (onboarding, harness-RPC diagnostics) block pointer input. */
async function dismissOverlays(page) {
  await page.evaluate(() => {
    document.querySelectorAll('.shared-modal-overlay, .modal-overlay, .cta-spotlight')
      .forEach((el) => el.remove());
    const loader = document.getElementById('loader');
    if (loader) loader.classList.add('hidden');
  });
}

/** Boot a LIVE trip so the canvas resolves to the on-trail step. */
async function openLiveTrip(page) {
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('.rail-tab', { timeout: 25_000 });
  await page.evaluate((start) => {
    localStorage.setItem('td_shell_designer_draft', JSON.stringify({
      origin: 'Boulder', originName: 'Boulder', activity: 'hike',
      tripName: 'E2E Travel Helper', startDate: start, durationDays: 3,
      intensity: 'mod', crew: 'solo', forecastSource: 'live',
      distance: 24, ascent: 900,
    }));
    localStorage.setItem('td_active_trip_confirm_state', JSON.stringify({
      tripState: 'active', isLive: true, weatherConfirmed: true, packedComplete: true,
    }));
    if (window.globalShellMode && typeof window.globalShellMode.set === 'function') {
      window.globalShellMode.set('deployed');
    }
  }, isoFromNow(-1));
  await page.waitForSelector('#ov-focus-grid [data-widget]', { timeout: 25_000 });
  await dismissOverlays(page);
}

/** Boot the shell on the dashboard and open "Everything else", the section the
 *  retired card used to live in. */
async function openDashboard(page) {
  await page.addInitScript(() => {
    try { window.localStorage.setItem('td_locale', 'en'); } catch (_) { /* ignore */ }
  });
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('.rail-tab', { timeout: 25_000 });
  await dismissOverlays(page);
  await page.click('#dw-secondary-head');
  await page.waitForFunction(() => {
    const wrap = document.getElementById('dw-secondary-wrap');
    return !!wrap && !wrap.classList.contains('collapsed');
  }, null, { timeout: 10_000 });
}

test.describe('Travel Helper: the card is retired, its actions are not', () => {
  test('the dashboard mounts no Travel Helper card', async ({ page }) => {
    test.setTimeout(90_000);
    const pageErrors = [];
    page.on('pageerror', (e) => pageErrors.push(String(e)));

    await openDashboard(page);
    const probe = await page.evaluate(() => ({
      slot: !!document.getElementById('slot-travel-helper'),
      card: document.querySelectorAll('.widget-travel-helper').length,
      registered: !!(window.WidgetRegistry && typeof window.WidgetRegistry.getWidget === 'function'
        && window.WidgetRegistry.getWidget('TravelHelper'))
    }));
    console.log('[travel-helper-widget] dashboard:', JSON.stringify(probe));
    expect(probe.slot, 'the dashboard template no longer ships the slot').toBe(false);
    expect(probe.card, 'and nothing named TravelHelper is mounted anywhere on it').toBe(0);
    // Non-vacuous: the probe can see a card when one IS there.
    expect(await page.evaluate(() => document.querySelectorAll('#dw-secondary-grid [data-widget]').length),
      'Everything else still has its other cards').toBeGreaterThan(0);
    expect(pageErrors, 'no page errors').toEqual([]);
  });

  test('the Active Trip canvas mounts no Travel Helper card either', async ({ page }) => {
    test.setTimeout(120_000);
    const pageErrors = [];
    page.on('pageerror', (e) => pageErrors.push(String(e)));

    await openLiveTrip(page);
    const probe = await page.evaluate(() => ({
      slot: !!document.getElementById('slot-travel-helper-at'),
      card: document.querySelectorAll('.widget-travel-helper').length,
      focusCards: document.querySelectorAll('#ov-focus-grid [data-widget]').length,
      // The retirement must not have left a hole in the Focus grid: the other
      // safety/live cards are still arranged there.
      dialer: !!document.querySelector('#ov-focus-grid #slot-trip-dialer-at')
    }));
    console.log('[travel-helper-widget] AT canvas:', JSON.stringify(probe));
    expect(probe.slot, 'the AT template no longer ships the slot').toBe(false);
    expect(probe.card, 'and no card is mounted under that name').toBe(0);
    expect(probe.focusCards, 'the Focus grid still has its own cards').toBeGreaterThan(1);
    expect(probe.dialer, 'including the trip-prep card that led the grid').toBe(true);
    expect(pageErrors, 'no page errors').toEqual([]);
  });

  test('the Active Trip panel footer carries both actions, and triage opens the questionnaire', async ({ page }) => {
    test.setTimeout(120_000);
    const pageErrors = [];
    page.on('pageerror', (e) => pageErrors.push(String(e)));
    await openLiveTrip(page);

    // The panel is the surface that replaced the card, so it has to carry the
    // pair — in ONE row, above the trip CTA.
    await page.evaluate(() => {
      if (typeof window.globalShowPanel === 'function') window.globalShowPanel('activetrip');
    });
    await page.waitForSelector('#atf-problem-btn', { timeout: 20_000 });
    await dismissOverlays(page);

    const footer = await page.evaluate(() => {
      const problem = document.getElementById('atf-problem-btn');
      const sos = document.getElementById('atf-sos-btn');
      const box = (el) => {
        if (!el) return null;
        const r = el.getBoundingClientRect();
        return { w: Math.round(r.width), h: Math.round(r.height) };
      };
      return {
        label: problem ? String(problem.textContent || '').trim() : null,
        aria: problem ? problem.getAttribute('aria-label') : null,
        sosLabel: sos ? String(sos.textContent || '').trim() : null,
        problemBox: box(problem),
        sosBox: box(sos),
        sameRow: !!(problem && sos && problem.parentElement === sos.parentElement)
      };
    });
    console.log('[travel-helper-widget] AT footer:', JSON.stringify(footer));
    expect(footer.label, 'the footer carries "I have a problem"').toContain('I have a problem');
    expect(footer.sosLabel, 'beside the Emergency SOS it already had').toContain('Emergency SOS');
    expect(footer.sameRow, 'the two safety actions share one row').toBe(true);
    expect(footer.aria, 'the accessible name explains what the action does').toContain('question');
    for (const [name, b] of [['problem', footer.problemBox], ['sos', footer.sosBox]]) {
      expect(b && b.h, `${name} keeps the 44px touch target`).toBeGreaterThanOrEqual(44);
      expect(b && b.w, `${name} is a real target`).toBeGreaterThan(80);
    }

    // The action runs the PANEL's flow — the questionnaire is the panel's own
    // view, and the button has to land the reader on it.
    await page.evaluate(() => {
      const btn = document.getElementById('atf-problem-btn');
      if (btn) btn.click();
    });
    await page.waitForFunction(() => !!document.querySelector('.tvh-wrap .tvh-triage'), null, { timeout: 20_000 });
    const triage = await page.evaluate(() => {
      const view = document.querySelector('.tvh-wrap .tvh-triage');
      return {
        visible: !!(view && (view.offsetWidth || view.offsetHeight)),
        hasQuestions: !!document.querySelector('.tvh-triage .tvh-triage-opt')
      };
    });
    expect(triage.visible, 'the footer button opened the panel ON the questionnaire').toBe(true);
    expect(triage.hasQuestions, 'with real answers to choose').toBe(true);
    expect(pageErrors, 'no page errors').toEqual([]);
  });
});
