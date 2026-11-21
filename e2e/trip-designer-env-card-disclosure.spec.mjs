/**
 * e2e/trip-designer-env-card-disclosure.spec.mjs — the Conditions card's
 * recommended start/return row is retired and stays hidden.
 * ============================================================================
 *
 * WHY THIS LIVES IN THE BROWSER SUITE
 * -----------------------------------
 * The row was retired by user request (2026-11-21: "hide this"). Its markup and
 * its renderer are deliberately kept — values, lock state and apply wiring stay
 * current — so the one thing that decides whether a user sees it is computed
 * style. A unit sandbox has no CSS engine (a rule can be present and match
 * nothing, or be overridden by a later one), so only the browser can prove the
 * row takes no space and is never revealed.
 *
 * The spec therefore asserts the opposite of what it used to: not disclosure on
 * hover/focus, but that neither the pointer nor keyboard focus brings the row
 * back. Restoring the feature means deleting one `display` declaration in
 * TripDesignerView.html, and this spec fails the moment that happens — which is
 * the point: the decision is recorded, not implied.
 */

import { test, expect } from '@playwright/test';

/** The action row's computed visibility, plus the pills it still carries. */
function readRow(page) {
  return page.evaluate(() => {
    const row = document.getElementById('td-env-actions');
    if (!row) return null;
    const cs = getComputedStyle(row);
    return {
      hidden: row.hasAttribute('hidden'),
      display: cs.display,
      height: Math.round(row.getBoundingClientRect().height),
      pointerEvents: cs.pointerEvents,
      pills: row.querySelectorAll('.td-env-pill').length,
    };
  });
}

/** Dismiss the harness's error overlay — a modal would swallow the pointer. */
async function dismissOverlays(page) {
  for (let i = 0; i < 8; i++) {
    const up = await page.evaluate(() => !!document.querySelector('.shared-modal-overlay'));
    if (!up) return;
    await page.evaluate(() => {
      const overlay = document.querySelector('.shared-modal-overlay');
      if (!overlay) return;
      const buttons = Array.from(overlay.querySelectorAll('button'));
      const dismiss = buttons.find((b) => /dismiss|close/i.test(b.textContent || '')
        || /close|dismiss/i.test(b.getAttribute('aria-label') || ''));
      if (dismiss) dismiss.click();
    });
    await page.waitForTimeout(400);
  }
}

test.describe('Trip Designer Conditions card: the recommended start/return row is retired', () => {
  test('stays hidden at rest, under hover and under keyboard focus', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 1200 });
    await page.addInitScript(() => {
      try {
        localStorage.setItem('has_seen_welcome_message', 'true');
        localStorage.setItem('td_signed_in_once', 'true');
        localStorage.setItem('td_home_location', JSON.stringify({ name: 'Keswick', lat: 54.6, lon: -3.1 }));
      } catch (e) { /* private mode */ }
    });
    await page.goto('/', { waitUntil: 'domcontentloaded' });
    await page.evaluate(() => {
      if (window.globalShellMode && typeof window.globalShellMode.set === 'function') {
        window.globalShellMode.set('designing');
      }
    });
    await page.waitForSelector('#tripdesigner-view', { timeout: 20_000 });
    await page.evaluate(() => {
      const st = window.__tripDesignerState;
      st.origin = 'Keswick';
      st.originLat = 54.6;
      st.originLon = -3.1;
      st.originName = 'Keswick';
      st.activity = 'hike';
      st.crew = 'solo';
      st.durationDays = 1;
      st.forecastSource = 'mock';
      st.startDate = new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 16);
      window.tdRefreshCompletion(document.getElementById('shell-canvas'), st);
    });
    await page.waitForFunction(() => !!document.querySelector('.td-env-pill'), null, { timeout: 20_000 });
    await page.waitForTimeout(1200);
    await dismissOverlays(page);

    await page.evaluate(() => {
      const card = document.getElementById('td-canvas-env');
      if (card) card.scrollIntoView({ block: 'center' });
    });
    await page.waitForTimeout(500);

    const rest = await readRow(page);
    expect(rest).not.toBeNull();
    // The pills still exist (the renderer keeps them wired), but the row is out
    // of the layout entirely: no display, no height, no pointer target.
    expect(rest.pills).toBe(2);
    expect(rest.display).toBe('none');
    expect(rest.height).toBe(0);
    expect(rest.pointerEvents).toBe('none');

    // The pointer over the card does not bring it back.
    const spot = await page.evaluate(() => {
      const card = document.getElementById('td-canvas-env').getBoundingClientRect();
      return { x: Math.round(card.x + card.width / 2), y: Math.round(card.y + 10) };
    });
    await page.mouse.move(spot.x, spot.y);
    await page.waitForTimeout(400);
    const hovered = await readRow(page);
    expect(hovered.display).toBe('none');
    expect(hovered.height).toBe(0);

    // Nor does keyboard focus on a pill: the retired affordance is not a hidden
    // control a keyboard reader could land on and be told nothing about.
    await page.evaluate(() => {
      const pill = document.getElementById('td-env-pill-depart');
      if (pill) pill.focus();
    });
    await page.waitForTimeout(400);
    const focused = await readRow(page);
    expect(focused.display).toBe('none');
    expect(focused.height).toBe(0);
  });
});
