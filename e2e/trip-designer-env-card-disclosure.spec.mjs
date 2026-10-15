/**
 * e2e/trip-designer-env-card-disclosure.spec.mjs — the Conditions card's
 * action pills show while the card is engaged, and stand down otherwise.
 * ============================================================================
 *
 * WHY THIS LIVES IN THE BROWSER SUITE
 * -----------------------------------
 * User request: the recommended start/return pills should be hidden "unless the
 * user hovers over the card". That is a disclosure claim made entirely of
 * computed style, and a unit sandbox has no CSS engine — the stylesheet can be
 * asserted to contain the rule while the rule matches nothing (a wrong media
 * query, a selector that names a class the DOM does not carry, an `opacity`
 * that a later rule overrides).
 *
 * Two things are only observable here:
 *
 *  1. That the pills are hidden AT REST and take NO space — the row collapses
 *     rather than fading in place, so the card must not reserve an empty gap.
 *  2. That BOTH halves of the trigger work: the pointer (hover anywhere on the
 *     card) and the keyboard (`:focus-within`, reached while the row is hidden
 *     and therefore focusable, which is what keeps the pills reachable without a
 *     hover a keyboard reader cannot perform).
 *
 * Scope note: the card is driven through the app's own state object and refresh,
 * the entry points real interactions use. The harness raises an error overlay
 * for RPCs it does not implement, and a modal over the app eats the pointer, so
 * the spec dismisses it before measuring.
 */

import { test, expect } from '@playwright/test';

/** The action row's computed disclosure state. */
function readRow(page) {
  return page.evaluate(() => {
    const row = document.getElementById('td-env-actions');
    if (!row) return null;
    const cs = getComputedStyle(row);
    return {
      hidden: row.hasAttribute('hidden'),
      opacity: cs.opacity,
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

test.describe('Trip Designer Conditions card: the action pills are disclosed by the card', () => {
  test('hidden at rest, revealed by hover and by keyboard focus', async ({ page }) => {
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
    expect(rest.hidden).toBe(false);
    expect(rest.pills).toBe(2);
    // Hidden AND taking no space: the row collapses, so the card carries no
    // empty gap where the pills were.
    expect(rest.opacity).toBe('0');
    expect(rest.height).toBe(0);
    // Not an invisible click target while it is down…
    expect(rest.pointerEvents).toBe('none');

    // …and the CARD's hover reveals it, from anywhere on the card.
    const spot = await page.evaluate(() => {
      const card = document.getElementById('td-canvas-env').getBoundingClientRect();
      return { x: Math.round(card.x + card.width / 2), y: Math.round(card.y + 10) };
    });
    await page.mouse.move(spot.x, spot.y);
    await page.waitForTimeout(400);
    const hovered = await readRow(page);
    expect(hovered.opacity).toBe('1');
    expect(hovered.height).toBeGreaterThan(20);
    expect(hovered.pointerEvents).toBe('auto');

    // The pointer leaves → the pills stand down again.
    await page.mouse.move(2, 2);
    await page.waitForTimeout(400);
    const away = await readRow(page);
    expect(away.opacity).toBe('0');
    expect(away.height).toBe(0);

    // The keyboard half: focusing a pill (no hover anywhere) reveals the row,
    // which is what makes a recommendation reachable without a mouse.
    await page.evaluate(() => {
      const pill = document.getElementById('td-env-pill-depart');
      if (pill) pill.focus();
    });
    await page.waitForTimeout(400);
    const focused = await readRow(page);
    expect(focused.opacity).toBe('1');
    expect(focused.height).toBeGreaterThan(20);
  });
});
