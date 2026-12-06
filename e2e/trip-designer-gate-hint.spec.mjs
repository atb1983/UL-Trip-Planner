/**
 * The '👇 Start here' gate badge — painted or not, frame by frame.
 *
 * User report: the badge appeared for a fraction of a second. Cause: the
 * badge was VISIBLE by default (CSS gated only on the starting-point state)
 * and the decision to hide it arrived a moment later, so a user who had
 * already spent the badge's shows got ~0.35s of the entry animation before
 * the dismissed state could take effect — the animation outranked it.
 *
 * The badge is now opt-in: it is invisible unless tdArmGateHintDismiss adds
 * .td-gate-hint-on, and a retired badge never gets that class. These tests
 * sample computed opacity every animation frame, so "never painted" means
 * exactly that — not "the class list looks right".
 */
import { test, expect } from '@playwright/test';

/** Start sampling #td-gate-hint's computed opacity, every frame. */
const START_SAMPLING = () => {
  window.__hintSamples = [];
  const t0 = performance.now();
  const sample = () => {
    if (window.__hintSamples.length > 6000) return;
    const h = document.querySelector('#td-gate-hint');
    const cs = h ? getComputedStyle(h) : null;
    // OPACITY ALONE IS NOT A PAINT. Under `display: none` the computed opacity
    // is still the specified value (1 when nothing overrides it), so a
    // display:none badge used to read as "painted, opacity 1, never armed".
    // `shown` is whether the element has a rendered box at all, so the samples
    // measure what the eye gets, not what the cascade says.
    const shown = !!h && cs && cs.display !== 'none' && (h.offsetWidth > 0 || h.offsetHeight > 0);
    window.__hintSamples.push({
      t: Math.round(performance.now() - t0),
      present: !!h,
      display: cs ? cs.display : null,
      shown,
      op: cs ? Number(cs.opacity) : null,
      armed: h ? h.classList.contains('td-gate-hint-on') : null,
    });
  };
  // Frame-accurate (a one-frame flash would show up here)…
  const tick = () => { sample(); requestAnimationFrame(tick); };
  requestAnimationFrame(tick);
  // …plus a timer, so a starved/skipped render loop can't leave the window
  // unsampled: an empty timeline is not evidence that nothing was painted.
  setInterval(sample, 8);
};

const SAMPLES = () => window.__hintSamples;

/** Open a fresh Trip Designer in the given onboarding state. */
async function openDesigner(page, shownCount) {
  await page.addInitScript((n) => {
    try { localStorage.setItem('td_designer_gate_hint_shown', String(n)); } catch (_) {}
  }, shownCount);
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  await page.evaluate(START_SAMPLING);
  await page.evaluate(() => {
    if (window.globalShellMode && typeof window.globalShellMode.set === 'function') {
      window.globalShellMode.set('designing');
    }
  });
  await page.waitForSelector('#tripdesigner-view', { timeout: 20_000 });
}

test('a new user: the badge paints, stays readable, then dismisses itself', async ({ page }) => {
  await openDesigner(page, 0);
  await page.waitForTimeout(6000); // past the dismiss window + its fade

  const samples = await page.evaluate(SAMPLES);
  expect(samples.length, 'the sampling window was covered').toBeGreaterThan(60);

  // It was genuinely painted (not merely classed as armed)…
  const painted = samples.filter((s) => s.shown && s.op !== null && s.op > 0.9);
  expect(painted.length, 'the badge must be fully painted for a new user').toBeGreaterThan(0);

  // …from early on, and for a window long enough to read.
  expect(painted[0].t, 'painted well inside the first second').toBeLessThan(1500);
  const lastPainted = painted[painted.length - 1].t;
  expect(lastPainted, 'still on screen after 4s — not a flash').toBeGreaterThan(4000);

  // And it got out of the way by the end (dismiss timer + fade).
  const last = samples[samples.length - 1];
  expect(last.op, 'dismissed by the end of the window').toBeLessThan(0.1);
});

test('a user past the show cap: the badge is never painted, not even one frame', async ({ page }) => {
  await openDesigner(page, 2); // cap is 2 → retired
  await page.waitForTimeout(2000);

  const samples = await page.evaluate(SAMPLES);
  expect(samples.length, 'the sampling window was covered').toBeGreaterThan(60);

  // The markup is there — this is a hide, not a missing element.
  expect(samples.some((s) => s.present), 'the badge element exists in the gate markup').toBe(true);

  const painted = samples.filter((s) => s.shown && s.op !== null && s.op > 0.05);
  expect(
    painted.map((s) => ({ t: s.t, op: s.op, armed: s.armed, display: s.display })),
    'a retired badge must never be painted — the old code flashed ~0.35s of entry animation here'
  ).toEqual([]);
  expect(samples.some((s) => s.armed), 'and it is never armed').toBe(false);
});

test('picking a starting point still removes the badge immediately (gate CSS intact)', async ({ page }) => {
  await openDesigner(page, 0);
  await page.waitForTimeout(800);
  const before = await page.evaluate(() => {
    const h = document.querySelector('#td-gate-hint');
    return { op: Number(getComputedStyle(h).opacity), armed: h.classList.contains('td-gate-hint-on') };
  });
  expect(before.armed).toBe(true);
  expect(before.op).toBeGreaterThan(0.9);

  // #shell-canvas is the designer's mount root (same element the panels pass
  // to globalMountTripDesignerView), and tdSetStartingPoint() resolves the
  // forms host inside it.
  await page.evaluate(() => window.tdSetStartingPoint(document.getElementById('shell-canvas'), true, { expand: [] }));
  await page.waitForTimeout(600);

  // The gate drops = the :has() rule stops matching, so the badge loses the
  // layout the gate rule gave it (display: none back to the base rule).
  // Computed opacity stays 1 under display: none, so display + offsetParent
  // are the honest signals here.
  const after = await page.evaluate(() => {
    const h = document.querySelector('#td-gate-hint');
    return { display: getComputedStyle(h).display, offsetParent: h.offsetParent === null };
  });
  expect(after.display, 'the gate treatment drops when the start is chosen').toBe('none');
  expect(after.offsetParent, 'and the badge is out of the layout entirely').toBe(true);
});
