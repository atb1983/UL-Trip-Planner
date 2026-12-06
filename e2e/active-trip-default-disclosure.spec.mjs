/**
 * e2e/active-trip-default-disclosure.spec.mjs — the Active Trip canvas opens
 * with only the CURRENT step's Focus widgets expanded; every card demoted to
 * "Everything Else" is a one-line (mini) summary (PR-14).
 * ============================================================================
 *
 * WHY THIS NEEDS A BROWSER
 * ------------------------
 * The requirement is a RENDERED state, not a data fact:
 *   • the Everything-Else section mounts EXPANDED on a fresh device (it is the
 *     user's overview of what else is on the trip; only an explicit collapse is
 *     remembered), and
 *   • each card inside it is itself collapsed to a one-line summary — the mini
 *     state is per-WIDGET, so the section's own open/closed state must NOT
 *     expand the cards,
 *   • while the step's own Focus cards render expanded.
 *
 * The state is applied by the step layout BEFORE the widgets mount and then
 * re-applied by the WidgetRegistry's own re-render watcher (a widget's mount()
 * replaces the wrapper inside its slot), so the assertion has to be made
 * against the mounted DOM the user actually sees. The unit-level rule is
 * pinned in ActiveTripView.tests.js Group 33-D/33-E; this spec proves the
 * composed result on the served build, through the real shell.
 *
 * TWO THINGS KEEP IT STABLE UNDER A FULL-SUITE RUN (it timed out otherwise):
 *   1. Readiness is a MOUNTED card in the secondary grid, not a fixed sleep.
 *   2. Clicks use measured raw pointer input (see clickCentre). `locator.click()`
 *      re-checks actionability, and these cards are re-rendered by the registry
 *      (mount + watcher), so on a loaded machine the click can starve for the
 *      whole test budget while the page is perfectly healthy.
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

/**
 * Boot the shell as the harness's logged-in demo user on a LIVE trip, so the
 * canvas resolves to the on-trail step (its Focus widgets are the ones the
 * step's own table keeps, and everything else is demoted).
 */
async function openLiveTrip(page) {
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('.rail-tab', { timeout: 20_000 });
  await page.evaluate((start) => {
    localStorage.setItem('td_shell_designer_draft', JSON.stringify({
      origin: 'Boulder', originName: 'Boulder', activity: 'hike',
      tripName: 'E2E Disclosure', startDate: start, durationDays: 3,
      intensity: 'mod', crew: 'solo', forecastSource: 'live',
      distance: 24, ascent: 900,
    }));
    // A live trip → atResolveActiveStep() returns the on-trail step.
    localStorage.setItem('td_active_trip_confirm_state', JSON.stringify({
      tripState: 'active', isLive: true, weatherConfirmed: true, packedComplete: true,
    }));
    if (window.globalShellMode && typeof window.globalShellMode.set === 'function') {
      window.globalShellMode.set('deployed');
    }
  }, isoFromNow(-1));
  await page.waitForSelector('#ov-focus-grid [data-widget]', { timeout: 25_000 });
  // The layout collapses each Everything-Else slot before its widget mounts
  // (and the registry re-asserts the state when mount() replaces the wrapper),
  // so "the section is on screen and settled" is a MOUNTED card in that grid —
  // a fixed sleep was slower AND still racy here.
  await page.waitForFunction(() => {
    const grid = document.getElementById('ov-secondary-grid');
    return !!(grid && grid.querySelector('[data-widget] .widget'));
  }, null, { timeout: 25_000 });
  await dismissOverlays(page);
}

/**
 * Click an element's centre with REAL pointer input, measured first.
 *
 * `locator.click()` gates on actionability, and every one of these targets is
 * re-rendered by the widget registry (a mount replaces the wrapper; the
 * registry's watcher re-asserts the collapsed state), so under a full-suite run
 * the click could starve for the entire 30s test budget on a healthy page. The
 * sibling browser spec (widget-expand-button) takes this same measured-pointer
 * route for the same reason. `behavior: 'instant'` is required: the shell sets
 * smooth scrolling, and a default `scrollIntoView` returns BEFORE the scroll
 * settles, so the rect would be measured at the old position.
 */
async function clickCentre(page, selector) {
  const box = await page.evaluate((sel) => {
    const el = document.querySelector(sel);
    if (!el) return null;
    el.scrollIntoView({ block: 'center', behavior: 'instant' });
    const r = el.getBoundingClientRect();
    return {
      x: Math.round(r.left + r.width / 2),
      y: Math.round(r.top + r.height / 2),
      w: Math.round(r.width),
      h: Math.round(r.height),
    };
  }, selector);
  if (!box || box.w <= 0 || box.h <= 0) throw new Error('no clickable box for ' + selector);
  await page.mouse.click(box.x, box.y);
  return box;
}

/**
 * One card, described by what the user gets rather than by the implementation:
 * is the header there, is the one-line preview row shown, is the full body
 * hidden, and is the ⋯ (the way back out of the collapsed state) present.
 * Installed in the page so a whole grid can be read in ONE round trip.
 */
async function installCardProbe(page) {
  await page.evaluate(() => {
    window.__pr14Card = function (el) {
      const wrapper = el.querySelector('.widget, [class*="widget"]');
      const header = el.querySelector('.w-h');
      const preview = el.querySelector('.widget-mini-preview');
      // Everything that is neither the header nor the preview row is the card's
      // real body — the part a one-line summary must not be showing.
      const body = wrapper
        ? Array.from(wrapper.children).filter(
            (c) => !c.classList.contains('w-h') && !c.classList.contains('widget-mini-preview'))
        : [];
      return {
        slot: el.id,
        mounted: !!wrapper,
        state: el.getAttribute('data-widget-state'),
        hasTrigger: !!el.querySelector('.wam-trigger'),
        headerText: header ? String(header.textContent || '').trim() : null,
        headerShown: !!header && getComputedStyle(header).display !== 'none',
        previewShown: !!preview && getComputedStyle(preview).display !== 'none',
        // A card with no body trivially passes "body hidden" — only a card that
        // HAS a body can prove it was hidden.
        bodyCount: body.length,
        bodyShown: body.some((c) => getComputedStyle(c).display !== 'none' && !c.hasAttribute('data-widget-state-hidden')),
      };
    };
  });
}

/** Every card in a grid with the state the user actually gets. */
async function readGrid(page, gridId) {
  return page.evaluate((id) => {
    const grid = document.getElementById(id);
    if (!grid) return null;
    return Array.from(grid.querySelectorAll('[data-widget]')).map((el) => {
      const wrapper = el.querySelector('.widget, [class*="widget"]');
      return {
        slot: el.id,
        widget: el.getAttribute('data-widget'),
        slotState: el.getAttribute('data-widget-state'),
        wrapperState: wrapper ? wrapper.getAttribute('data-widget-state') : null,
        visible: !!(el.offsetWidth || el.offsetHeight),
      };
    });
  }, gridId);
}

/** Every VISIBLE card of a grid, read in one round trip. */
async function readVisibleCards(page, gridId) {
  return page.evaluate((id) => {
    const grid = document.getElementById(id);
    if (!grid) return [];
    return Array.from(grid.querySelectorAll('[data-widget]'))
      .filter((el) => el.offsetWidth || el.offsetHeight)
      .map((el) => window.__pr14Card(el));
  }, gridId);
}

async function readCard(page, slotId) {
  return page.evaluate((id) => {
    const el = document.getElementById(id);
    return el ? window.__pr14Card(el) : null;
  }, slotId);
}

async function readSection(page) {
  return page.evaluate(() => {
    const sec = document.getElementById('ov-secondary-section');
    const head = document.getElementById('ov-secondary-head');
    return {
      collapsed: !!(sec && sec.classList.contains('collapsed')),
      aria: head ? head.getAttribute('aria-expanded') : null,
    };
  });
}

/**
 * Make sure the Everything-Else section is EXPANDED, waiting for the state
 * rather than a sleep. It ships expanded (new users), so this only clicks when
 * the build has it collapsed — an unconditional click would collapse it and
 * every "reveal the grid" step would then be measuring a hidden grid.
 */
async function ensureEverythingElseExpanded(page) {
  await page.waitForSelector('#ov-secondary-head');
  if (!(await readSection(page)).collapsed) return;
  await page.locator('#ov-secondary-head').click();
  await page.waitForFunction(() => {
    const sec = document.getElementById('ov-secondary-section');
    return !!sec && !sec.classList.contains('collapsed');
  }, null, { timeout: 10_000 });
}

test.describe('Active Trip default disclosure (PR-14)', () => {
  test('only the step’s Focus cards open expanded; Everything Else is a one-line summary', async ({ page }) => {
    await openLiveTrip(page);

    const focus = await readGrid(page, 'ov-focus-grid');
    const secondary = await readGrid(page, 'ov-secondary-grid');
    expect(focus && focus.length, 'the Focus grid has cards').toBeGreaterThan(0);
    expect(secondary && secondary.length, 'the Everything-Else grid has cards').toBeGreaterThan(0);

    // 1. The current step's own cards: never a mini summary.
    for (const card of focus) {
      expect(card.slotState, `Focus card ${card.slot} must open expanded`).not.toBe('mini');
    }

    // 2. Everything Else: every card is a mini (one-line) summary. A slot with
    //    no widget mounted (plugin off / step-hidden) has no wrapper at all —
    //    that is the only state other than 'mini' allowed here.
    for (const card of secondary) {
      expect(card.slotState, `Everything-Else card ${card.slot} must be collapsed`).toBe('mini');
      expect([null, 'mini'], `card ${card.slot} wrapper carries the mini state`).toContain(card.wrapperState);
    }
    expect(secondary.filter((c) => c.wrapperState === 'mini').length,
      'at least one Everything-Else widget really rendered its mini summary').toBeGreaterThan(0);

    // 3. Non-vacuous: the step kept some cards in Focus AND demoted others — a
    //    layout that dumped everything into one grid would pass 1–2.
    expect(focus.filter((c) => c.visible).length, 'at least one Focus card is on screen').toBeGreaterThan(0);

    // 4. The section itself mounts EXPANDED: the one-line summaries are the
    //    disclosure, and hiding the whole section as well would hide the step's
    //    "what else is on this trip" answer behind two clicks.
    const section = await readSection(page);
    expect(section.collapsed, 'Everything Else mounts expanded').toBe(false);
    expect(section.aria, 'and says so on its control').toBe('true');
  });

  test('collapsing and re-expanding the section does not expand its cards (the summary is per widget)', async ({ page }) => {
    await openLiveTrip(page);

    const before = await readSection(page);
    expect(before.collapsed, 'Everything Else mounts expanded').toBe(false);
    expect(before.aria).toBe('true');

    // Close it: the head is the section's own control, and its aria state must
    // follow the visual state — one click, one answer.
    await page.locator('#ov-secondary-head').click();
    await page.waitForFunction(() => {
      const sec = document.getElementById('ov-secondary-section');
      return !!sec && sec.classList.contains('collapsed');
    }, null, { timeout: 10_000 });
    const closed = await readSection(page);
    expect(closed.aria, 'the collapsed section reports itself collapsed').toBe('false');

    await ensureEverythingElseExpanded(page);

    const after = await readSection(page);
    expect(after.collapsed, 'the section expands on the click').toBe(false);
    expect(after.aria).toBe('true');

    const secondary = await readGrid(page, 'ov-secondary-grid');
    const visible = secondary.filter((c) => c.visible);
    expect(visible.length, 'the revealed Everything-Else cards are on screen').toBeGreaterThan(0);
    for (const card of visible) {
      expect(card.slotState, `revealed card ${card.slot} is still a one-line summary`).toBe('mini');
    }
  });

  test('a collapsed card is a usable one-line summary, and its ⋯ expands it again', async ({ page }) => {
    await openLiveTrip(page);
    await installCardProbe(page);
    // Reveal the grid: a collapsed SECTION gives its cards a zero box, so
    // nothing about their content can be measured until it is open.
    await ensureEverythingElseExpanded(page);

    const cards = await readVisibleCards(page, 'ov-secondary-grid');
    expect(cards.length, 'the Everything-Else grid has mounted cards').toBeGreaterThan(0);
    const mounted = cards.filter((c) => c.mounted && c.bodyCount > 0);
    expect(mounted.length, 'at least one collapsed card has a real body to hide').toBeGreaterThan(0);

    for (const card of mounted) {
      // "One-line summary" means the header still names the card and a preview
      // row is on screen, while the full body is hidden. A card that lost its
      // mini state renders blank (the wrapper is replaced on every re-render),
      // which is the failure these assertions exist to catch.
      expect(card.headerShown, `card ${card.slot} keeps its header`).toBe(true);
      expect(card.headerText, `card ${card.slot} still names itself when collapsed`).toBeTruthy();
      expect(card.previewShown, `card ${card.slot} shows its one-line preview`).toBe(true);
      expect(card.bodyShown, `card ${card.slot} hides its full body`).toBe(false);
      // "Expandable on demand": the ⋯ that carries the Expand action survives
      // the collapse (the registry hides everything BUT the header).
      expect(card.hasTrigger, `card ${card.slot} keeps the ⋯ affordance`).toBe(true);
    }

    // The way back out, through the control the user actually has: ⋯ → Expand.
    const target = mounted[0].slot;
    expect(mounted[0].state).toBe('mini');
    await clickCentre(page, `#${target} .wam-trigger`);
    await page.waitForSelector(`#${target} .wam-menu [data-wam-lbl="toggle"]`, { state: 'visible', timeout: 10_000 });
    await clickCentre(page, `#${target} .wam-menu [data-wam-lbl="toggle"]`);
    await page.waitForFunction((slot) => {
      const el = document.getElementById(slot);
      return !!el && el.getAttribute('data-widget-state') === 'expanded';
    }, target, { timeout: 10_000 });

    const expanded = await readCard(page, target);
    expect(expanded.state, 'the ⋯ Expand action leaves the collapsed state').toBe('expanded');
    expect(expanded.bodyShown, 'the full card comes back').toBe(true);
    expect(expanded.previewShown, 'the one-line preview steps aside for the full card').toBe(false);
  });
});
