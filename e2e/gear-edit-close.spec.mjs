/**
 * e2e/gear-edit-close.spec.mjs — the Edit Pack dialog's ✕ releases the page.
 * ============================================================================
 *
 * WHY THIS LIVES IN THE BROWSER SUITE
 * -----------------------------------
 * User report: "when I click on X the webapp freezes." The dialog is a
 * body-mounted overlay that inerts the rest of the page (`inertBackground`) and
 * locks document scrolling (`lockScroll`). If any of that teardown is skipped,
 * the dialog disappears but the app underneath stays inert and unscrollable —
 * which reads as a freeze. Only a real browser can prove the page is actually
 * interactive again: a DOM test can see that the host was removed and still
 * miss that `#shell` kept `inert` / `aria-hidden`, or that `body` kept
 * `overflow:hidden`.
 *
 * The harness has no RPC backend, so the modal is opened against a scratch slot
 * and everything else is the shipped build served from public/.
 */

import { test, expect } from '@playwright/test';

/** Strip first-run chrome (onboarding/spotlight) that harness fixture. */
async function stripFirstRunOverlays(page) {
  await page.evaluate(() => {
    for (const sel of ['.shared-modal-overlay', '.modal-overlay', '.cta-spotlight']) {
      document.querySelectorAll(sel).forEach((el) => el.remove());
    }
  });
}

async function openEditPack(page, props) {
  await page.waitForFunction(() => typeof window.mountGearPackWidget === 'function'
    && typeof window.gearPackOpenEditModal === 'function', null, { timeout: 20000 });
  await page.evaluate((modalProps) => {
    let slot = document.getElementById('gp-close-e2e-slot');
    if (!slot) {
      slot = document.createElement('div');
      slot.id = 'gp-close-e2e-slot';
      document.body.appendChild(slot);
      window.mountGearPackWidget(slot, {});
    }
    window.gearPackOpenEditModal(slot, modalProps);
  }, props || {});
  await expect(page.locator('.gp-em [data-gp-em-close]')).toBeVisible({ timeout: 15000 });
}

/** aria-hidden state of the page's top-level nodes, sorted for comparison. */
async function hiddenBodyChildren(page) {
  return page.evaluate(() => Array.from(document.body.children)
    .filter((n) => n.getAttribute && n.getAttribute('aria-hidden') === 'true')
    .map((n) => n.id || n.className || n.tagName)
    .sort());
}

for (const [label, props] of [
  ['card props', {}],
  ['AT props (confirm gate + compact)', { showConfirm: true, compact: true }],
]) {
  test('✕ closes the Edit Pack dialog and releases the page — ' + label, async ({ page }) => {
    test.setTimeout(120_000);
    const pageErrors = [];
    page.on('pageerror', (e) => pageErrors.push(String(e)));

    await page.goto('/', { waitUntil: 'domcontentloaded' });
    await stripFirstRunOverlays(page);

    // What the page already hides for decoration (the time-of-day backdrop) is
    // not this dialog's business; the check below is that the dialog restores
    // EXACTLY this set, no more and no less.
    const hiddenBefore = await hiddenBodyChildren(page);

    await openEditPack(page, props);

    // While open, the rest of the page IS inerted and scroll-locked — if it
    // were not, the release check below would be vacuous.
    const locked = await page.evaluate(() => {
      const shell = document.getElementById('shell');
      return {
        shellInert: !!(shell && (shell.inert || shell.getAttribute('aria-hidden') === 'true')),
        bodyOverflow: document.body.style.overflow || '',
      };
    });
    expect(locked.shellInert, 'opening the dialog inerts the app root').toBe(true);
    expect(locked.bodyOverflow, 'opening the dialog locks page scroll').toBe('hidden');

    // A real pointer press on the ✕, hit-tested by the browser.
    await page.locator('.gp-em [data-gp-em-close]').click();
    await expect(page.locator('.gp-em'), 'the dialog must close').toHaveCount(0, { timeout: 10000 });

    // RESPONSIVE AGAIN. Each of these is a round trip through the page: if the
    // main thread were stuck, this evaluate would never settle.
    const state = await page.evaluate(() => {
      const shell = document.getElementById('shell');
      return {
        shellInert: !!(shell && shell.inert),
        shellAria: shell ? shell.getAttribute('aria-hidden') : null,
        bodyOverflow: document.body.style.overflow || '',
        rootOverflow: document.documentElement.style.overflow || '',
      };
    });
    expect(state.shellInert, 'the app root must not stay inert after closing').toBe(false);
    expect(state.shellAria, 'the app root must not stay aria-hidden after closing').not.toBe('true');
    expect(await hiddenBodyChildren(page), 'the dialog restores the aria-hidden state it found')
      .toEqual(hiddenBefore);
    expect(['', 'visible'], 'body scroll lock must be released').toContain(state.bodyOverflow);
    expect(['', 'visible'], 'root scroll lock must be released').toContain(state.rootOverflow);

    // And the shell still answers an interaction: the rail tab is a real click
    // target again, not just present.
    const railTab = page.locator('.rail-tab').first();
    await expect(railTab).toBeVisible();
    await railTab.click({ timeout: 10000 });

    expect(pageErrors, 'no page errors while closing the dialog').toEqual([]);
  });
}
