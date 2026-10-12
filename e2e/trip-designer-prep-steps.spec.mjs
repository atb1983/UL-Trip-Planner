/**
 * e2e/trip-designer-prep-steps.spec.mjs — the journey band must state the stage
 * the trip is really at, not the stage the surface wishes it were
 * ============================================================================
 *
 * WHY THIS LIVES IN THE BROWSER SUITE
 * -----------------------------------
 * The band (Plan → Brief → Depart) is a readout of the trip's readiness, and
 * the readiness rule lives in the app's own state: the fresh designer is at
 * PLAN (nothing answered, CREATE TRIP disabled), and it moves to BRIEF only
 * once every required field is answered. It used to render at the designer's
 * fixed stage, so a fresh trip showed the green ✓ on Plan and Brief as the
 * stage the user was on while the CTA beside it sat disabled — user report.
 *
 * Two things are only observable here:
 *
 *  1. The refresh swaps the band ELEMENT (`outerHTML`) rather than editing the
 *     three steps, because the shared component owns the band's markup. A unit
 *     sandbox models that operation; only a real DOM proves it, and proves the
 *     band stays where it was placed (the canvas head's lead group).
 *  2. Readiness is computed from the LIVE state store, after the mount has
 *     hydrated it — the same pass that enables the deploy CTA. The unit suite
 *     asserts the derivation; this asserts the page.
 *
 * Scope note: the required fields are written through the app's own state
 * object and announced with its own completion pass (`tdRefreshCompletion`),
 * which is the same entry point every field edit uses. This spec is about what
 * the BAND does with readiness, not about the form controls that set it.
 */

import { test, expect } from '@playwright/test';

test.describe('Trip Designer journey band', () => {
  test('states Plan while the trip is incomplete, then Brief once the deploy CTA is live', async ({ page }) => {
    await page.goto('/', { waitUntil: 'domcontentloaded' });
    await page.evaluate(() => {
      if (window.globalShellMode && typeof window.globalShellMode.set === 'function') {
        window.globalShellMode.set('designing');
      }
    });
    await page.waitForSelector('#tripdesigner-view', { timeout: 20_000 });
    await page.waitForSelector('#td-prep-steps', { timeout: 20_000 });

    const readBand = () =>
      page.evaluate(() => {
        const canvas = document.getElementById('shell-canvas');
        const band = canvas.querySelector('#td-prep-steps');
        const steps = Array.from(band.querySelectorAll('.prep-step'));
        const current = band.querySelector('.prep-step[aria-current="step"]');
        const cta = canvas.querySelector('#td-btn-deploy-sticky');
        const label = (el) => {
          const l = el && el.querySelector('.prep-lbl');
          return l ? String(l.textContent || '').trim() : null;
        };
        return {
          stage: band.getAttribute('data-prep-stage'),
          current: label(current),
          doneCount: steps.filter((s) => s.className.indexOf('done') !== -1).length,
          marks: band.querySelectorAll('.prep-mark').length,
          srOnly: band.querySelectorAll('.sr-only').length,
          labels: steps.map(label),
          // The band has to survive the swap where the head put it.
          inLeadGroup: !!document.querySelector('.canvas-head-lead > #td-prep-steps'),
          // …and be reachable by the SHARED hook, which is what the refresh
          // uses. A real DOM is the only place the two selectors can disagree:
          // an id lookup succeeds against a stale element while the hook lookup
          // follows the swap. Exactly one band answers the hook here.
          hookCount: canvas.querySelectorAll('.canvas-head-lead [data-prep-steps]').length,
          hasHook: !!band.hasAttribute('data-prep-steps'),
          ctaDisabled: cta ? (cta.disabled === true || cta.getAttribute('aria-disabled') === 'true') : null,
        };
      });

    // (a) A fresh plan is NOT complete: Plan is the stage, nothing is green.
    const fresh = await readBand();
    expect(fresh.labels).toEqual(['Plan', 'Brief', 'On Trail', 'Wrap']);
    expect(fresh.ctaDisabled).toBe(true);
    expect(fresh.stage).toBe('plan');
    expect(fresh.current).toBe('Plan');
    expect(fresh.doneCount).toBe(0);
    expect(fresh.marks).toBe(0);
    expect(fresh.srOnly).toBe(0);
    expect(fresh.hasHook).toBe(true);
    expect(fresh.hookCount).toBe(1);

    // (b) Answer every required field, then run the app's own completion pass.
    await page.evaluate(() => {
      const canvas = document.getElementById('shell-canvas');
      const st = window.__tripDesignerState;
      st.origin = 'Keswick';
      st.originLat = 54.6;
      st.originLon = -3.1;
      st.activity = 'hike';
      st.crew = 'solo';
      st.durationDays = 1;
      st.startDate = new Date(Date.now() + 3 * 86400000).toISOString();
      window.tdRefreshCompletion(canvas, st);
    });

    const ready = await readBand();
    // The CTA is the other half of this contract: if the readiness the band
    // reads were wrong, the button would still be disabled here.
    expect(ready.ctaDisabled).toBe(false);
    expect(ready.stage).toBe('brief');
    expect(ready.current).toBe('Brief');
    expect(ready.doneCount).toBe(1);
    expect(ready.marks).toBe(1);
    expect(ready.srOnly).toBe(1);
    // The swap replaced the element in place — same parent, same order.
    expect(ready.inLeadGroup).toBe(true);
    // The replacement still answers the shared hook, and still answers it ONCE:
    // a swap that left the old element behind would double the band.
    expect(ready.hookCount).toBe(1);
    expect(ready.hasHook).toBe(true);

    // (c2) FOUR stages fit a phone. The band is 324px at desktop against a
    //      303px head group at 375px, so the phone treatment drops the ordinal
    //      numbers (222px) — the labels and separators stay, so the stage names
    //      still read. Only a real layout can catch this; a unit test measures
    //      no pixels.
    for (const width of [1280, 768, 375, 320]) {
      await page.setViewportSize({ width, height: 800 });
      await page.waitForTimeout(250);
      const fit = await page.evaluate(() => {
        const head = document.querySelector('.canvas-head');
        const lead = document.querySelector('.canvas-head-lead');
        const band = document.querySelector('.canvas-head-lead [data-prep-steps]');
        return {
          band: Math.round(band.getBoundingClientRect().width),
          overflowsLead: band.getBoundingClientRect().right > lead.getBoundingClientRect().right + 1,
          horizOverflow: head.scrollWidth > head.clientWidth + 1,
        };
      });
      expect(fit.horizOverflow, `head does not scroll sideways at ${width}px`).toBe(false);
      expect(fit.overflowsLead, `band fits its head group at ${width}px (got ${fit.band}px)`).toBe(false);
    }
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.waitForTimeout(250);

    // (c) …and it is not one-way: an unanswered required field puts the trip
    //     back at Plan, with no green step to claim otherwise.
    await page.evaluate(() => {
      const canvas = document.getElementById('shell-canvas');
      const st = window.__tripDesignerState;
      st.durationDays = 0;
      window.tdRefreshCompletion(canvas, st);
    });
    const back = await readBand();
    expect(back.stage).toBe('plan');
    expect(back.current).toBe('Plan');
    expect(back.doneCount).toBe(0);
    expect(back.marks).toBe(0);
    expect(back.hookCount).toBe(1);
  });
});
