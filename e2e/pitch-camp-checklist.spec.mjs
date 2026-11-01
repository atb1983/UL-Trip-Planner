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

  test('a pointer hits the button, and the click opens the shared dialog', async ({ page }) => {
    const target = await buttonTarget(page);
    expect(target, 'the pitch card renders its Camp Checklist button').not.toBeNull();
    expect(target.hitsButton, 'a pointer hits #pwBtnCampChecklist (hit ' + target.hitId + ')').toBe(true);
    expect(target.slotBound, 'the delegated click owner is bound on the slot').toBe(true);

    await page.mouse.click(target.x, target.y);
    await page.waitForSelector('dialog.cc-modal[open]', { state: 'attached', timeout: 10_000 });

    const dialog = await page.evaluate(() => {
      const dlg = document.querySelector('dialog.cc-modal');
      if (!dlg || !dlg.open) return { mounted: false };
      const card = dlg.querySelector('.cc-card');
      if (!card) return { mounted: false };
      const r = dlg.getBoundingClientRect();
      const cr = card.getBoundingClientRect();
      const cx = Math.round(cr.left + cr.width / 2);
      const cy = Math.round(cr.top + cr.height / 2);
      const top = document.elementFromPoint(cx, cy);
      const title = dlg.querySelector('.cc-title');
      return {
        mounted: true,
        rows: dlg.querySelectorAll('.cc-row').length,
        covers: r.width >= innerWidth - 1 && r.height >= innerHeight - 1,
        topIsInsideCard: !!(top && card.contains(top)),
        topId: top ? (top.id || String(top.className).slice(0, 40)) : null,
        title: title ? title.textContent.trim() : '',
      };
    });

    expect(dialog.mounted, 'the checklist opens as a modal <dialog> (top layer, no z-index to lose)').toBe(true);
    expect(dialog.rows, 'it lists the eight camp-setup steps').toBe(8);
    expect(dialog.covers, 'the dialog covers the viewport (it carries its own dim)').toBe(true);
    expect(dialog.topIsInsideCard, 'and nothing is painted over its card (got ' + dialog.topId + ')').toBe(true);
    expect(dialog.title).toContain('Camp Setup Checklist');

    // A tick is a real state change: the row flips and the count above it follows.
    await page.locator('dialog.cc-modal .cc-row').first().click();
    await page.waitForFunction(() => {
      const dlg = document.querySelector('dialog.cc-modal');
      return !!(dlg && dlg.querySelector('.cc-row[aria-pressed="true"]'));
    }, null, { timeout: 5_000 });
    expect(await page.locator('dialog.cc-modal #cc-progress-txt').textContent()).toContain('1 of 8');

    // Put it back, so this test leaves no tick behind for the next one.
    await page.locator('dialog.cc-modal .cc-row').first().click();
  });

  test('Escape closes it and leaves nothing behind', async ({ page }) => {
    const target = await buttonTarget(page);
    await page.mouse.click(target.x, target.y);
    await page.waitForSelector('dialog.cc-modal[open]', { state: 'attached', timeout: 10_000 });

    await page.keyboard.press('Escape');
    await expect(page.locator('dialog.cc-modal')).toHaveCount(0);

    // And it can be opened again — one dialog per open, not a one-shot. The
    // button is re-measured first: closing restores focus (and may scroll the
    // card back into view), so the coordinates taken before the close are no
    // longer the button's, and a stale click reads as a dead button.
    const again = await buttonTarget(page);
    expect(again.hitsButton, 'the button is still under the pointer').toBe(true);
    await page.mouse.click(again.x, again.y);
    await page.waitForSelector('dialog.cc-modal[open]', { state: 'attached', timeout: 10_000 });
    expect(await page.locator('dialog.cc-modal').count()).toBe(1);
  });

  test('a tick survives closing and reopening the checklist', async ({ page }) => {
    // The ticks are one document (js/camp-checklist.mjs), not dialog state: this
    // is the half a screenshot cannot show, and the half that used to differ
    // between the three copies.
    await page.evaluate(() => window.CampChecklist.open({}));
    await page.waitForSelector('dialog.cc-modal[open]', { state: 'attached', timeout: 10_000 });
    await page.locator('dialog.cc-modal .cc-row').nth(2).click();
    await page.keyboard.press('Escape');
    await expect(page.locator('dialog.cc-modal')).toHaveCount(0);

    await page.evaluate(() => window.CampChecklist.open({}));
    await page.waitForSelector('dialog.cc-modal[open]', { state: 'attached', timeout: 10_000 });
    const pressed = await page.evaluate(() => {
      const dlg = document.querySelector('dialog.cc-modal');
      return dlg ? dlg.querySelectorAll('.cc-row[aria-pressed="true"]').length : -1;
    });
    expect(pressed, 'the step is still ticked after a close/reopen').toBe(1);
    await page.locator('dialog.cc-modal .cc-row').nth(2).click();
    await page.keyboard.press('Escape');
  });

  test('the Pitch Guide panel carries the same CTA and opens the same dialog', async ({ page }) => {
    await page.evaluate(() => {
      if (typeof window.pitchGuideOpenFullPanel === 'function') window.pitchGuideOpenFullPanel();
    });
    const cta = page.locator('[data-pg-camp-checklist]:visible').first();
    if ((await cta.count()) === 0) {
      test.skip(true, 'this fixture has no forecast, so the guide renders its no-data state (no CTA)');
      return;
    }
    // Dispatched, not pointer-clicked: the guide re-renders its blueprint on a
    // timer, so the CTA node is replaced between locator resolution and the
    // actionability check and `click()` starves out (30s) while the handler is
    // perfectly wired. Pointer geometry for this CTA is covered on the WIDGET
    // card above; what this test owes is that the guide's own button reaches
    // the SAME dialog.
    await cta.dispatchEvent('click');
    const dlg = page.locator('dialog.cc-modal');
    await expect(dlg).toBeVisible();
    await expect(dlg.locator('.cc-row')).toHaveCount(8);

    await page.keyboard.press('Escape');
    await expect(page.locator('dialog.cc-modal')).toHaveCount(0);
    const back = await page.evaluate(() => {
      const el = document.activeElement;
      return !!(el && el.getAttribute && el.getAttribute('data-pg-camp-checklist') !== null);
    });
    expect(back, 'closing hands focus back to the guide CTA').toBe(true);
  });
});
