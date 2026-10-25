/**
 * e2e/dashboard-hero-chips.spec.mjs — the hero's hover reveal is a crossfade,
 * not a layout change.
 *
 * User request: "improve the animation when we show the hint or the real pills
 * when hovering over or not". The retired shape swapped the teaser hint with
 * `display` and collapsed the chip rows with `max-height: 0`, so the strip
 * emptied for the length of the transition and the banner's bottom edge moved
 * under the cursor. The teaser and the chip row now share ONE grid cell and
 * exchange with opacity, which this measures: the banner keeps its height
 * across the reveal, and the two readings trade opacity.
 *
 * The hero is driven with an in-progress draft, because that is the scenario the
 * chips belong to (the active-trip branch) — the draft key is the canonical one
 * the designer publishes (`td_shell_designer_draft`).
 */
import { test, expect } from '@playwright/test';

const SEED_DRAFT = () => {
  const pad = (n) => String(n).padStart(2, '0');
  const start = new Date();
  start.setHours(9, 0, 0, 0);
  const iso = start.getFullYear() + '-' + pad(start.getMonth() + 1) + '-' + pad(start.getDate())
    + 'T' + pad(start.getHours()) + ':' + pad(start.getMinutes());
  window.localStorage.setItem('td_shell_designer_draft', JSON.stringify({
    origin: 'Sierra Nevada',
    originName: 'Sierra Nevada',
    destination: 'Veleta',
    activity: 'hike',
    durationDays: 1,
    duration: '1 day',
    startDate: iso,
    crew: 'solo',
  }));
};

const MEASURE = () => {
  const card = document.querySelector('.dashboard-hero-card');
  const meta = document.querySelector('.dashboard-hero-meta');
  const hint = document.querySelector('#dw-chips-hint');
  const chips = document.querySelector('#dashboard-trip-chips');
  if (!card || !meta) return null;
  const cs = (el) => (el ? window.getComputedStyle(el) : null);
  const height = (el) => (el ? Math.round(el.getBoundingClientRect().height * 100) / 100 : null);
  return {
    cardHeight: height(card),
    metaHeight: height(meta),
    hint: hint && !hint.hidden ? {
      opacity: Number(cs(hint).opacity),
      height: height(hint),
    } : null,
    chips: chips && !chips.hidden ? {
      opacity: Number(cs(chips).opacity),
      height: height(chips),
      pointerEvents: cs(chips).pointerEvents,
    } : null,
  };
};

test('hovering the hero swaps the hint for the chips without moving the banner', async ({ page }) => {
  await page.addInitScript(SEED_DRAFT);
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('.dashboard-hero-card');
  // Let the hero's hydration passes settle (profile swap, chip sync).
  await page.waitForTimeout(800);
  // The first-run onboarding modal covers the whole canvas in the harness, so
  // the hero cannot be hovered behind it. Removing the overlay node is the
  // harness's own obstacle being taken away — nothing under test is stubbed.
  await page.evaluate(() => {
    document.querySelectorAll('.shared-modal-overlay').forEach((el) => el.remove());
  });

  const rest = await page.evaluate(MEASURE);
  expect(rest, 'the hero and its meta strip exist').toBeTruthy();
  expect(rest.hint, 'at rest the teaser is on screen').toBeTruthy();
  expect(rest.hint.opacity, 'the teaser is fully opaque at rest').toBeGreaterThan(0.9);
  if (rest.chips) {
    expect(rest.chips.opacity, 'the chip row starts transparent').toBeLessThan(0.1);
    expect(rest.chips.pointerEvents, 'an invisible chip cannot answer a hover').toBe('none');
  }

  await page.locator('.dashboard-hero-card').hover();
  await page.waitForTimeout(500); // longer than the 0.22s transition

  const hovered = await page.evaluate(MEASURE);
  expect(hovered.cardHeight, 'the banner keeps its height across the reveal').toBe(rest.cardHeight);
  expect(hovered.metaHeight, 'the reserved line does not grow or shrink').toBe(rest.metaHeight);
  expect(hovered.hint && hovered.hint.opacity, 'the teaser has faded out').toBeLessThan(0.1);
  expect(hovered.chips, 'the chip row is on screen').toBeTruthy();
  expect(hovered.chips.opacity, 'the chips are fully opaque under the pointer').toBeGreaterThan(0.9);
  expect(hovered.chips.pointerEvents, 'the revealed chips accept the pointer').toBe('auto');
  if (rest.chips && hovered.chips) {
    expect(hovered.chips.height, 'the chip row keeps its own line').toBe(rest.chips.height);
  }
});
