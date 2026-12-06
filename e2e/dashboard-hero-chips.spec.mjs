/**
 * e2e/dashboard-hero-chips.spec.mjs — the hero's stat-chip row stays put.
 *
 * History: this spec was written for the hover crossfade — a teaser hint at
 * rest swapping with the chip row under the pointer. That teaser has since
 * been retired (user request 2026-11: the stat chips are ALWAYS on the welcome
 * hero, so `#dw-chips-hint` had nothing left to stand in for and stays hidden),
 * which left the spec asserting a node that no longer renders.
 *
 * What still matters, and is what this guards: the chip row is on screen at
 * rest with no hover required, and hovering the banner does not resize it —
 * the original complaint ("the banner's bottom edge moves under the cursor")
 * would come back the moment the reveal was reintroduced as a layout change.
 */
import { test, expect } from '@playwright/test';

const MEASURE = () => {
  const card = document.querySelector('.dashboard-hero-card');
  const meta = document.querySelector('.dashboard-hero-meta');
  const chips = document.querySelector('#dashboard-stat-chips');
  if (!card || !meta) return null;
  const height = (el) => (el ? Math.round(el.getBoundingClientRect().height * 100) / 100 : null);
  const cs = chips ? window.getComputedStyle(chips) : null;
  return {
    cardHeight: height(card),
    metaHeight: height(meta),
    chips: chips ? {
      hidden: !!chips.hidden,
      opacity: Number(cs.opacity),
      height: height(chips),
    } : null,
    // The retired teaser must not come back as a second copy of the pills.
    hintPresent: !!document.querySelector('#dw-chips-hint'),
  };
};

test('the hero chip row is visible at rest and hovering does not move the banner', async ({ page }) => {
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('.dashboard-hero-card');
  // Let the hero's hydration passes settle (profile swap, chip sync).
  await page.waitForTimeout(1200);
  // The first-run onboarding modal covers the whole canvas in the harness, so
  // the hero cannot be hovered behind it. Removing the overlay node is the
  // harness's own obstacle being taken away — nothing under test is stubbed.
  await page.evaluate(() => {
    document.querySelectorAll('.shared-modal-overlay').forEach((el) => el.remove());
  });

  const rest = await page.evaluate(MEASURE);
  expect(rest, 'the hero and its meta strip exist').toBeTruthy();
  expect(rest.chips, 'the stat-chip row exists on the welcome hero').toBeTruthy();
  expect(rest.chips.hidden, 'the chip row is shown without hovering').toBe(false);
  expect(rest.chips.opacity, 'the chips are opaque at rest').toBeGreaterThan(0.9);
  expect(rest.chips.height, 'the chip row occupies its own line').toBeGreaterThan(0);
  expect(rest.hintPresent, 'the retired teaser is not rendered as a second copy').toBe(false);

  await page.locator('.dashboard-hero-card').hover();
  await page.waitForTimeout(500);

  const hovered = await page.evaluate(MEASURE);
  expect(hovered.cardHeight, 'the banner keeps its height under the pointer').toBe(rest.cardHeight);
  expect(hovered.metaHeight, 'the reserved line does not grow or shrink').toBe(rest.metaHeight);
  expect(hovered.chips.opacity, 'the chips stay readable while hovered').toBeGreaterThan(0.9);
});
