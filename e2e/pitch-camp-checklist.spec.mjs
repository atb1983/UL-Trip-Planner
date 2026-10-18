/**
 * e2e/pitch-camp-checklist.spec.mjs — the Camp Checklist button on the Active
 * Trip pitch card opens a dialog the user can see and click (PR-A12 suite).
 * ============================================================================
 *
 * WHY THIS NEEDS A BROWSER
 * ------------------------
 * This button has been reported dead three separate times, and every previous
 * fix was pinned by a SOURCE-STRING assertion in PitchWidget.tests.js (the
 * z-band value, "one dialog at a time", the delegated listener). None of those
 * can answer the only question the report is actually about: after a real
 * click, is there a dialog ON SCREEN that the pointer can reach? A widget whose
 * dialog mounts off-screen, unstyled, or under another layer passes every
 * string assertion and still shows the user nothing.
 *
 * The three properties below are exactly that question, and only a layout can
 * answer them:
 *   • the header/row the user aims at is the element a pointer actually hits
 *     (`elementFromPoint` at the button's own centre returns the button),
 *   • clicking it puts a dialog in the document that covers the viewport,
 *   • the TOP-MOST element at the dialog's own centre is inside the dialog —
 *     i.e. nothing (loader, overlay, neighbouring card) is painted over it.
 *
 * The card is driven through the paths a user has: the Everything Else section
 * head, the card header (the widget's canonical collapse/expand affordance),
 * and a measured raw pointer click. `locator.click()` is avoided on purpose —
 * it re-checks actionability, and the registry re-renders these cards, so a
 * loaded machine can starve the click while the page is perfectly healthy
 * (see active-trip-default-disclosure.spec.mjs).
 */

import { test, expect } from '@playwright/test';

function isoFromNow(days) {
  const d = new Date(Date.now() + days * 86400000);
  const p = (n) => String(n).padStart(2, '0');
  return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + 'T06:00';
}

/** The harness's own modals (onboarding, RPC diagnostics) block pointer input. */
async function dismissOverlays(page) {
  await page.evaluate(() => {
    document.querySelectorAll('.shared-modal-overlay, .modal-overlay, .cta-spotlight')
      .forEach((el) => el.remove());
    const loader = document.getElementById('loader');
    if (loader) loader.classList.add('hidden');
  });
}

/**
 * Boot as the harness's logged-in demo user on a LIVE overnight trip, then open
 * the pitch card the way a user does: expand the section it was demoted into,
 * then expand the card itself.
 */
async function openPitchCard(page) {
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('.rail-tab', { timeout: 20_000 });
  await page.evaluate((start) => {
    localStorage.setItem('td_shell_designer_draft', JSON.stringify({
      origin: 'Boulder', originName: 'Boulder', activity: 'hike',
      tripName: 'E2E Camp Checklist', startDate: start, durationDays: 3,
      intensity: 'mod', crew: 'solo', forecastSource: 'live',
      distance: 24, ascent: 900,
    }));
    // A live trip → atResolveActiveStep() returns the on-trail step, which
    // demotes the pitch card into Everything Else as a mini summary card.
    localStorage.setItem('td_active_trip_confirm_state', JSON.stringify({
      tripState: 'active', isLive: true, weatherConfirmed: true, packedComplete: true,
    }));
    localStorage.setItem('plugin_pitch', 'true');   // pitch is a Pro plugin
    if (window.globalShellMode && typeof window.globalShellMode.set === 'function') {
      window.globalShellMode.set('deployed');
    }
  }, isoFromNow(-1));

  // ATTACHED, not visible: the card mounts inside the collapsed Everything
  // Else section, so its box is zero until the section is opened.
  await page.waitForSelector('#slot-pitch-at .widget', { timeout: 25_000, state: 'attached' });
  await dismissOverlays(page);

  // 1. Everything Else is collapsed by default on a fresh device.
  const sectionHead = page.locator('#ov-secondary-head');
  await sectionHead.waitFor({ state: 'visible', timeout: 20_000 });
  if ((await sectionHead.getAttribute('aria-expanded')) === 'false') {
    await sectionHead.click();
  }

  // 2. The section opens with its cards still collapsed (the mini state is per
  //    widget) — the card header is the affordance that expands one.
  const cardHeader = page.locator('#slot-pitch-at .w-h');
  await cardHeader.waitFor({ state: 'visible', timeout: 20_000 });
  const expanded = await page.evaluate(() => {
    const slot = document.getElementById('slot-pitch-at');
    return slot ? slot.getAttribute('data-widget-state') : null;
  });
  if (expanded === 'mini') await cardHeader.click();

  // Readiness is the button having a real box — not a fixed sleep.
  await page.waitForFunction(() => {
    const btn = document.getElementById('pwBtnCampChecklist');
    return !!(btn && btn.getBoundingClientRect().width > 0);
  }, null, { timeout: 20_000 });
}

/** Centre of the Camp Checklist button, with the element a pointer would hit. */
async function buttonTarget(page) {
  return page.evaluate(() => {
    const btn = document.getElementById('pwBtnCampChecklist');
    if (!btn) return null;
    btn.scrollIntoView({ block: 'center', behavior: 'instant' });
    const r = btn.getBoundingClientRect();
    const x = Math.round(r.left + r.width / 2);
    const y = Math.round(r.top + r.height / 2);
    const hit = document.elementFromPoint(x, y);
    const slot = document.getElementById('slot-pitch-at');
    return {
      x, y,
      box: [Math.round(r.width), Math.round(r.height)],
      hitsButton: !!hit && (hit === btn || btn.contains(hit)),
      hitId: hit ? (hit.id || String(hit.className).slice(0, 40)) : null,
      slotBound: !!(slot && slot._pwClickBound),
    };
  });
}

test.describe('Active Trip pitch card — Camp Checklist button', () => {
  test.beforeEach(async ({ page }) => { await openPitchCard(page); });

  test('a pointer hits the button, and the click opens a dialog on top of the page', async ({ page }) => {
    const target = await buttonTarget(page);
    expect(target, 'the pitch card renders its Camp Checklist button').not.toBeNull();
    // The whole point of the report: a real pointer must reach THIS button.
    expect(target.hitsButton, 'a pointer hits #pwBtnCampChecklist (hit ' + target.hitId + ')').toBe(true);
    expect(target.slotBound, 'the delegated click owner is bound on the slot').toBe(true);

    await page.mouse.click(target.x, target.y);
    await page.waitForSelector('#cc-modal-container', { state: 'attached', timeout: 10_000 });
    await page.waitForTimeout(250);

    const dialog = await page.evaluate(() => {
      const container = document.getElementById('cc-modal-container');
      const backdrop = document.getElementById('cc-modal-backdrop');
      if (!container || !backdrop) return { mounted: false };
      const cs = getComputedStyle(backdrop);
      const r = backdrop.getBoundingClientRect();
      const cx = Math.round(r.left + r.width / 2);
      const cy = Math.round(r.top + r.height / 2);
      const top = document.elementFromPoint(cx, cy);
      return {
        mounted: true,
        rows: container.querySelectorAll('.cc-row').length,
        position: cs.position,
        zIndex: cs.zIndex,
        covers: r.width >= innerWidth - 1 && r.height >= innerHeight - 1,
        topIsInsideDialog: !!(top && backdrop.contains(top)),
        topId: top ? (top.id || String(top.className).slice(0, 40)) : null,
        // The shell's own surfaces must be below the widget dialog band.
        shellBelow: (() => {
          const shell = document.getElementById('shell');
          if (!shell) return null;
          const shellZ = getComputedStyle(shell).zIndex;
          return shellZ === 'auto' || Number(shellZ) < Number(cs.zIndex);
        })(),
      };
    });

    expect(dialog.mounted, 'the dialog mounted on <body>').toBe(true);
    expect(dialog.rows, 'the checklist renders its 8 camp-setup rows').toBe(8);
    // Not just present in the DOM: a real, viewport-sized, fixed layer.
    expect(dialog.position).toBe('fixed');
    expect(dialog.covers, 'the backdrop covers the viewport').toBe(true);
    expect(Number(dialog.zIndex)).toBeGreaterThanOrEqual(100039);
    expect(dialog.shellBelow, 'the dialog band sits above the shell chrome').toBe(true);
    // And nothing is painted over it — the failure the user reported.
    expect(dialog.topIsInsideDialog, 'the top-most element at its centre is inside the dialog (got ' + dialog.topId + ')').toBe(true);
  });

  test('Escape closes it and leaves nothing behind', async ({ page }) => {
    const target = await buttonTarget(page);
    await page.mouse.click(target.x, target.y);
    await page.waitForSelector('#cc-modal-container', { state: 'attached', timeout: 10_000 });

    await page.keyboard.press('Escape');
    await page.waitForTimeout(250);
    expect(await page.locator('#cc-modal-container').count()).toBe(0);

    // And it can be opened again — one dialog per open, not a one-shot.
    await page.mouse.click(target.x, target.y);
    await page.waitForSelector('#cc-modal-container', { state: 'attached', timeout: 10_000 });
    expect(await page.locator('#cc-modal-container').count()).toBe(1);
  });
});
