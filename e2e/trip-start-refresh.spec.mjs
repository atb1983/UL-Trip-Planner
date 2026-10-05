/**
 * e2e/trip-start-refresh.spec.mjs — a trip-start change must refresh the Trip
 * Dialer widget (and, by the same signal, the companion cards).
 * ============================================================================
 *
 * WHY THIS LIVES IN THE BROWSER
 * -----------------------------
 * The defect is a missing EVENT, and the browser is the only place the real
 * event channel exists. Every in-place start editor (the designer's past-start
 * repair, the widget's Set-now / Shift-start actions, the FULL banner, the
 * Weather Timeline apply) writes `td_shell_designer_draft` straight into
 * `localStorage`. A same-tab `localStorage.setItem` fires NO `storage` event —
 * that event only reaches OTHER tabs — so the hosts that already subscribe to
 * `at:draft_saved` heard nothing, and the widget kept reading its OLD departure
 * (user report: "I updated the start trip time but the trip dialer and
 * companion is not updated after that").
 *
 * The spec therefore asserts BOTH halves:
 *   - the negative control — writing the new draft alone leaves the cell stale
 *     (this is the bug, stated as an assertion), and
 *   - the fix — announcing the write on the seam the writers now call flips it.
 *
 * The widget is mounted directly rather than hunted for in the user's saved
 * dashboard layout: the layout is per-account state, and a spec that depends on
 * it would pass or fail for reasons unrelated to the defect. It is mounted with
 * `surface: 'active'` because the Start Hour cell belongs to the trip-level
 * tracker — the dashboard surface renders the radar strip instead, which
 * carries no departure.
 */

import { test, expect } from '@playwright/test';

async function bootApp(page) {
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('.rail-tab', { timeout: 20_000 });
  await page.waitForTimeout(2500);
  await page.evaluate(() => {
    document.querySelectorAll('.shared-modal-overlay, .modal-overlay, .cta-spotlight')
      .forEach((el) => el.remove());
    const loader = document.getElementById('loader');
    if (loader) loader.classList.add('hidden');
  });
}

/** ISO local minute string, `mins` minutes from now. */
function isoFromNow(mins) {
  const d = new Date(Date.now() + mins * 60 * 1000);
  const p = (n) => String(n).padStart(2, '0');
  return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + 'T' + p(d.getHours()) + ':' + p(d.getMinutes());
}

test.describe('a trip-start change refreshes the Trip Dialer widget', () => {
  test.beforeEach(async ({ page }) => { await bootApp(page); });

  test('the start cell follows a draft announcement, and only the announcement', async ({ page }) => {
    const result = await page.evaluate(async (starts) => {
      // A draft whose start has already passed: the widget renders "Start
      // passed" and offers its Update Start action.
      localStorage.setItem('td_shell_designer_draft', JSON.stringify({
        origin: 'Boulder', tripName: 'E2E Start Sync', startDate: starts.past, durationDays: 1,
      }));

      if (typeof window.mountTripDialerWidget !== 'function') return { missingMount: true };
      if (typeof window.tdAnnounceDraftSaved !== 'function') return { missingSeam: true };

      const host = document.createElement('div');
      host.id = 'e2e-trip-dialer-host';
      document.body.appendChild(host);
      window.mountTripDialerWidget(host, { surface: 'active' });

      if (!host.querySelector('[data-bind="tp-departs"]')) return { noCell: true, html: host.innerHTML.slice(0, 400) };
      // Always re-query: the refresh re-renders the widget, so a captured node
      // reference would be detached after the announcement.
      const readDeparts = () => {
        const el = host.querySelector('[data-bind="tp-departs"]');
        return el ? String(el.textContent || '').trim() : null;
      };
      const before = readDeparts();

      // NEGATIVE CONTROL — exactly what a start writer did before the fix: write
      // the new draft and nothing else. `storage` never fires in this tab, so
      // the widget must still be showing the old value. If this ever changes,
      // the spec has stopped measuring the defect.
      localStorage.setItem('td_shell_designer_draft', JSON.stringify({
        origin: 'Boulder', tripName: 'E2E Start Sync', startDate: starts.soon, durationDays: 1,
      }));
      const afterWriteOnly = readDeparts();

      // THE FIX — the seam every start writer now calls.
      window.tdAnnounceDraftSaved({ source: 'e2e' });
      const afterAnnounce = readDeparts();

      return { before, afterWriteOnly, afterAnnounce };
    }, { past: isoFromNow(-180), soon: isoFromNow(90) });

    expect(result.missingMount, 'window.mountTripDialerWidget is on the served bundle').toBeFalsy();
    expect(result.missingSeam, 'window.tdAnnounceDraftSaved is on the served bundle').toBeFalsy();
    expect(result.noCell, 'the Start Hour cell exists').toBeFalsy();
    expect(result.before, 'precondition: a past start reads "Start passed"').toBe('Start passed');
    expect(result.afterWriteOnly, 'a same-tab draft write alone never refreshes the widget').toBe('Start passed');
    expect(result.afterAnnounce, 'the announcement refreshes the widget').not.toBe('Start passed');
  });

  test('the companion card drops its "start date passed" blocker on the same signal', async ({ page }) => {
    const result = await page.evaluate(async (starts) => {
      const mk = (mins) => JSON.stringify({
        origin: 'Boulder', tripName: 'E2E Companion', startDate: mins, durationDays: 1,
      });
      localStorage.setItem('td_shell_designer_draft', mk(starts.past));
      if (typeof window.globalShowPanel === 'function') window.globalShowPanel('briefing');
      await new Promise((r) => setTimeout(r, 1200));

      const card = () => {
        const el = document.querySelector('.br-card--tripprep');
        return el ? el.textContent.replace(/\s+/g, ' ') : null;
      };
      const before = card();
      if (!before) return { noCard: true };

      // The same negative control as the widget: a same-tab write alone leaves
      // the card reading its old departure, because `storage` never fires here.
      localStorage.setItem('td_shell_designer_draft', mk(starts.soon));
      const afterWriteOnly = card();

      window.tdAnnounceDraftSaved({ source: 'e2e' });
      await new Promise((r) => setTimeout(r, 600));
      const afterAnnounce = card();
      return { before, afterWriteOnly, afterAnnounce };
    }, { past: isoFromNow(-180), soon: isoFromNow(90) });

    expect(result.noCard, 'the Trip Prep companion card is mounted in the briefing').toBeFalsy();
    expect(result.before, 'precondition: a past start raises the blocker').toContain('Start date passed');
    expect(result.afterWriteOnly, 'a same-tab draft write alone never refreshes the card')
      .toBe(result.before);
    expect(result.afterAnnounce, 'the announcement drops the passed-start blocker')
      .not.toContain('Start date passed');
  });

  test('the dead refresh seam is not on the served bundle', async ({ page }) => {
    const dead = await page.evaluate(() => typeof window.globalRefreshActiveTripView);
    expect(dead, 'globalRefreshActiveTripView was never defined; nothing may call it again').toBe('undefined');
  });
});
