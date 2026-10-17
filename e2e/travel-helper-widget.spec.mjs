/**
 * e2e/travel-helper-widget.spec.mjs — the Travel Helper CARD, in a REAL browser
 * against the BUILT frontend.
 * ============================================================================
 * WHY THIS LIVES IN THE BROWSER SUITE
 * ----------------------------------
 * Two claims about the served build cannot be checked in a unit harness:
 *
 *   1. The card is TWO ACTIONS (user request 2026-10-17: "we need to make it
 *      more condensed, let's have just the emergency SOS button and the
 *      I have a problem feature there"). What the user sees is the mounted card
 *      inside the shell's widget chrome — the digest rows are gone, both
 *      actions are real 44px buttons on screen, and the ⛶ is there because the
 *      shell can resolve a full view.
 *   2. The card is ON THE ACTIVE TRIP CANVAS but STARTS HIDDEN there (user
 *      request 2026-10-17: "Active trip widget hide it by default … can we copy
 *      the functionality and add it here?" — the two actions moved to the
 *      Active Trip panel's footer). That is a statement about the layout pass,
 *      the registry mount and the plugin gate composing on the real page: the
 *      slot exists in the canvas template, the step layout keeps its Focus seat
 *      while the default-hidden rule blanks it, the registry still mounts the
 *      card, and a Customize pin puts it back. The third test then proves the
 *      footer really runs the same two actions.
 *
 * The unit suites pin the markup and the tables
 * (src/views/widgets/TravelHelperWidget.tests.js, ActiveTripView.tests.js);
 * this file proves the composed result the reader gets.
 *
 * CLICKS ARE MEASURED RAW POINTER INPUT, not `locator.click()`: these cards are
 * re-rendered by the widget registry (a mount replaces the wrapper), so
 * Playwright's actionability re-check can starve on a loaded machine while the
 * page is perfectly healthy — the same route the sibling specs take.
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

/** Boot the shell on the dashboard and wait for the card to be MOUNTED.
 *
 *  SEEDS THE USER'S OWN STATE PREFERENCE, because the dashboard renders every
 *  "Everything else" card COLLAPSED by default (DashboardView._defaultWidgetState)
 *  and the Travel Helper card lives there (`focus: []` in
 *  plugin-surfaces.json5). `td_widget_state` is the key its ⋯ → Expand writes,
 *  and it is what the deferred re-apply pass respects (DashboardView re-collapses
 *  the default-collapsed cards 500ms/1500ms after mount, so expanding from the
 *  test after that pass would be undone by the next one). The two actions are
 *  the card's expanded body — the same body the Active Trip canvas shows, where
 *  the card is in the Focus grid and therefore always expanded. */
async function openDashboardCard(page) {
  await page.addInitScript(() => {
    try {
      window.localStorage.setItem('td_locale', 'en');
      window.localStorage.setItem('td_widget_state', JSON.stringify({ TravelHelper: 'expanded' }));
    } catch (_) { /* ignore */ }
  });
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('.rail-tab', { timeout: 25_000 });
  await dismissOverlays(page);
  // The dashboard ships "Everything else" as a ONE-LINE SUMMARY (its own
  // disclosure, `#dw-secondary-wrap.dw-section.collapsed`): the cards are
  // mounted and state-correct inside it, but the grid is `display: none`, so
  // nothing in it has a box until the reader opens the section. Open it the way
  // the reader does — the section head — and wait for the class, not a sleep.
  await page.click('#dw-secondary-head');
  await page.waitForFunction(() => {
    const wrap = document.getElementById('dw-secondary-wrap');
    return !!wrap && !wrap.classList.contains('collapsed');
  }, null, { timeout: 10_000 });
  // Ready = the card's own root inside its slot AND its body on screen (the
  // deferred state pass above re-applies the persisted preference, so waiting
  // for `expanded` is what proves the two actions are actually shown).
  await page.waitForFunction(() => {
    const slot = document.getElementById('slot-travel-helper');
    if (!slot) return false;
    const card = slot.querySelector('.widget-travel-helper');
    if (!card) return false;
    const sos = card.querySelector('.tvhw-action--sos');
    return !!sos && sos.offsetHeight > 0;
  }, null, { timeout: 25_000 });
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
  await page.waitForFunction(() => {
    const slot = document.getElementById('slot-travel-helper-at');
    return !!(slot && slot.querySelector('.widget-travel-helper'));
  }, null, { timeout: 25_000 });
  await dismissOverlays(page);
}

async function clickCentre(page, selector) {
  const box = await page.evaluate((sel) => {
    const el = document.querySelector(sel);
    if (!el) return null;
    el.scrollIntoView({ block: 'center', behavior: 'instant' });
    const r = el.getBoundingClientRect();
    return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2), w: Math.round(r.width), h: Math.round(r.height) };
  }, selector);
  if (!box || box.w <= 0 || box.h <= 0) throw new Error('no clickable box for ' + selector);
  await page.mouse.click(box.x, box.y);
  return box;
}

/** What the card renders, read in the page in ONE round trip.
 *
 *  A FUNCTION, not a string expression: Playwright evaluates a string argument
 *  without the injected `sel` (the call returned `undefined`, which is how this
 *  probe first lied about the card not being mounted). */
function probeCard(sel) {
  const root = document.querySelector(sel);
  if (!root) return null;
  const card = root.classList.contains('widget-travel-helper') ? root : root.querySelector('.widget-travel-helper');
  if (!card) return null;
  const actions = Array.from(card.querySelectorAll('.tvhw-action')).map((b) => ({
    kind: b.getAttribute('data-tvhw-action'),
    label: String(b.textContent || '').trim(),
    w: Math.round(b.getBoundingClientRect().width),
    h: Math.round(b.getBoundingClientRect().height),
    visible: !!(b.offsetWidth || b.offsetHeight),
  }));
  return {
    actions,
    // The retired digest: rows, section headers and the "+N more" line.
    rows: card.querySelectorAll('[class*="tvhw-row"], .tvhw-group-title, .tvhw-more, .tvhw-cta').length,
    meta: (card.querySelector('.w-meta') || {}).textContent,
    // The expand affordance is the SHARED chrome's (WidgetActionMenu), not the
    // card's: the card used to draw a second ⛶ from the same predicate, so the
    // header showed two identical buttons (user report 2026-10-17). Count the
    // whole header's expand controls, so a duplicate fails here.
    expandCount: card.querySelectorAll('.wam-expand, [data-tvhw-action="full"]').length,
    expand: !!card.querySelector('.wam-expand'),
    preview: String((card.querySelector('.tvhw-mini-txt') || {}).textContent || '').trim(),
    sosColour: (() => {
      const b = card.querySelector('.tvhw-action--sos');
      return b ? getComputedStyle(b).borderColor : null;
    })(),
  };
}

test.describe('Travel Helper card', () => {
  test('the dashboard card is two actions, not a digest', async ({ page }) => {
    test.setTimeout(90_000);
    const pageErrors = [];
    page.on('pageerror', (e) => pageErrors.push(String(e)));
    await openDashboardCard(page);

    const card = await page.evaluate(probeCard, '#slot-travel-helper');
    console.log('[travel-helper-widget] dashboard card:', JSON.stringify(card));
    expect(card, 'the card is mounted in its dashboard slot').toBeTruthy();
    expect(card.actions.map((a) => a.kind), 'exactly the two actions, triage first')
      .toEqual(['triage', 'sos']);
    expect(card.actions[0].label, 'the triage action is labelled').toContain('I have a problem');
    expect(card.actions[1].label, 'the SOS action is labelled').toContain('Emergency SOS');
    expect(card.rows, 'the advice digest is gone (user request)').toBe(0);
    expect(card.expand, 'the header still offers the way into the full view').toBe(true);
    expect(card.expandCount, 'exactly ONE expand control in the header — the chrome draws it').toBe(1);
    expect(card.meta, 'the counts stay in the header').toMatch(/tips|emergency/);
    expect(card.preview, 'the collapsed preview says something real').not.toBe('');
    for (const a of card.actions) {
      expect(a.visible, `${a.kind} is on screen`).toBe(true);
      expect(a.h, `${a.kind} keeps the 44px touch target`).toBeGreaterThanOrEqual(44);
      expect(a.w, `${a.kind} is a full-width target`).toBeGreaterThan(120);
    }
    expect(pageErrors, 'no page errors').toEqual([]);
  });

  test('the dashboard SOS action runs the app chain, and triage opens the flow', async ({ page }) => {
    test.setTimeout(90_000);
    await openDashboardCard(page);

    // The SOS chain is the app's own (`runEmergencySosAction` / the emergency
    // setup dialog). Instrument it rather than opening a real dialog.
    await page.evaluate(() => {
      window.__sosCalls = 0;
      window.__sosInner = 0;
      window.runEmergencySosAction = function () { window.__sosCalls++; };
      // The shell may route through this one instead (no emergency contacts yet).
      window.atOpenEmergencySetup = function () { window.__sosInner++; };
    });
    await clickCentre(page, '#slot-travel-helper .tvhw-action--sos');
    const fired = await page.evaluate(() => ({ a: window.__sosCalls, b: window.__sosInner }));
    expect(fired.a + fired.b, 'the SOS button reached the app chain, not a dead handler').toBeGreaterThan(0);

    // Triage: the card asks the panel, then opens it — the questionnaire is the
    // panel's own view, and it must be what the reader lands on.
    await clickCentre(page, '#slot-travel-helper .tvhw-action--triage');
    await page.waitForFunction(() => !!document.querySelector('.tvh-wrap .tvh-triage'), null, { timeout: 20_000 });
    const triage = await page.evaluate(() => {
      const view = document.querySelector('.tvh-wrap .tvh-triage');
      return {
        visible: !!(view && (view.offsetWidth || view.offsetHeight)),
        hasQuestions: !!document.querySelector('.tvh-triage .tvh-triage-opt'),
        sos: !!document.querySelector('.tvh-wrap .tvh-sos-btn')
      };
    });
    console.log('[travel-helper-widget] triage from the card:', JSON.stringify(triage));
    expect(triage.visible, 'the card opened the panel ON the questionnaire').toBe(true);
    expect(triage.hasQuestions, 'with real answers to choose').toBe(true);
    expect(triage.sos, 'and the SOS action is still reachable from inside it').toBe(true);
  });

  test('the card starts hidden on the Active Trip canvas, and a pin brings it back', async ({ page }) => {
    test.setTimeout(120_000);
    const pageErrors = [];
    page.on('pageerror', (e) => pageErrors.push(String(e)));
    await openLiveTrip(page);

    const placed = await page.evaluate(() => {
      const slot = document.getElementById('slot-travel-helper-at');
      const focus = document.getElementById('ov-focus-grid');
      const secondary = document.getElementById('ov-secondary-grid');
      return {
        exists: !!slot,
        widgetName: slot ? slot.getAttribute('data-widget') : null,
        inFocus: !!(slot && focus && focus.contains(slot)),
        inSecondary: !!(slot && secondary && secondary.contains(slot)),
        visible: !!(slot && (slot.offsetWidth || slot.offsetHeight)),
        display: slot ? slot.style.display : null,
        mounted: !!(slot && slot.querySelector('.widget-travel-helper'))
      };
    });
    console.log('[travel-helper-widget] AT canvas:', JSON.stringify(placed));
    expect(placed.exists, 'the Active Trip canvas ships the slot').toBe(true);
    expect(placed.widgetName, 'and names the card the registry mounts').toBe('TravelHelper');
    expect(placed.inFocus, 'the live step keeps its Focus SEAT').toBe(true);
    expect(placed.inSecondary, 'and never demotes it to Everything Else').toBe(false);
    expect(placed.display, 'but the card STARTS HIDDEN (user request 2026-10-17)').toBe('none');
    expect(placed.visible, 'so it takes no space on the canvas').toBe(false);
    expect(placed.mounted, 'while the registry still mounts it (one click from back)').toBe(true);

    // The Customize → show pin is the way back: hiding it is a default, not a
    // deletion. Write the canonical key and re-run the arrange pass the app
    // runs when that toggle is flipped.
    await page.evaluate(() => {
      const raw = window.localStorage.getItem('td_widget_visibility');
      let vis = {};
      try { vis = raw ? JSON.parse(raw) : {}; } catch (_) { vis = {}; }
      vis['slot-travel-helper-at'] = true;
      window.localStorage.setItem('td_widget_visibility', JSON.stringify(vis));
      window.globalArrangeActiveTripWidgets('ontrail');
    });
    await page.waitForFunction(() => {
      const slot = document.getElementById('slot-travel-helper-at');
      return !!(slot && (slot.offsetWidth || slot.offsetHeight));
    }, null, { timeout: 10_000 });

    // And when it is back, it is still the same two actions.
    const card = await page.evaluate(probeCard, '#slot-travel-helper-at');
    expect(card.actions.map((a) => a.kind), 'the AT card offers the same two actions')
      .toEqual(['triage', 'sos']);
    expect(card.rows, 'and no advice digest').toBe(0);
    expect(pageErrors, 'no page errors').toEqual([]);
  });

  test('the Active Trip panel footer carries both actions, and triage opens the questionnaire', async ({ page }) => {
    test.setTimeout(120_000);
    const pageErrors = [];
    page.on('pageerror', (e) => pageErrors.push(String(e)));
    await openLiveTrip(page);

    // The panel is the surface that replaced the hidden canvas card, so it has
    // to carry the pair — in ONE row, above the trip CTA.
    await page.evaluate(() => {
      if (typeof window.globalShowPanel === 'function') window.globalShowPanel('activetrip');
    });
    await page.waitForSelector('#atf-problem-btn', { timeout: 20_000 });
    await dismissOverlays(page);

    // The hero's red SOS pill is gone (user request 2026-10-17): it was the
    // SECOND SOS on the same screen now that this footer has one. The canvas
    // (hero included) must not draw or bind it any more.
    const heroSos = await page.evaluate(() => ({
      chips: document.querySelectorAll('#shell-canvas .sos-chip').length,
      binds: document.querySelectorAll('[data-bind="at-hero-sos"]').length,
      wired: document.querySelectorAll('[data-wired-sos-chip]').length
    }));
    expect(heroSos.chips, 'the Active Trip hero draws no SOS pill').toBe(0);
    expect(heroSos.binds, 'and nothing is left for atHydrateHeroSos to fill').toBe(0);
    expect(heroSos.wired, 'and no stale wired-SOS chip survives').toBe(0);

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
        // Both controls in the same flex row, side by side.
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
