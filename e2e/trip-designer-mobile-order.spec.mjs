/**
 * e2e/trip-designer-mobile-order.spec.mjs — the designer's narrow-viewport
 * stack, the derived intensity marker and the notes counter, in a REAL browser.
 * ============================================================================
 *
 * WHY THIS LIVES IN THE BROWSER SUITE
 * -----------------------------------
 * Three of the UX-audit follow-ups are things no sandbox can see:
 *
 *   - The ≤1180px order (audit §1) is a CSS-only reorder: `.td-canvas-side` and
 *     its `.td-inspector` wrapper stop being boxes (`display: contents`) so the
 *     Summary card can be ordered AGAINST the form. `getComputedStyle`, grid
 *     placement and the resulting vertical order only exist in an engine that
 *     lays out CSS.
 *   - The intensity sub-label (audit §2) is derived-looking because of the
 *     cascade: a muted colour on the text plus a coloured `::before` dot. The
 *     unit suite can assert the rules are written; only the browser can say
 *     which one won.
 *   - The notes counter (audit §4) is refreshed by the debounced inspector pass
 *     after a real `input` event.
 *
 * The harness (e2e/harness.mjs) serves the BUILT frontend, so this runs against
 * `public/` — run `npm run build` first (the other designer specs have the same
 * requirement).
 */

import { test, expect } from '@playwright/test';

/** Open the designer on a fresh plan and wait for the canvas to be laid out. */
async function openDesigner(page, viewport) {
  await page.setViewportSize(viewport);
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => !!window.TRIPDESIGNER_TEMPLATE, null, { timeout: 20_000 });
  await page.evaluate(() => {
    if (window.globalShellMode && typeof window.globalShellMode.set === 'function') {
      window.globalShellMode.set('designing');
    }
  });
  await page.waitForSelector('#tripdesigner-view', { timeout: 20_000 });
  await page.waitForSelector('.td-canvas-side #td-canvas-map-card', { timeout: 20_000 });
}

test.describe('Trip Designer narrow viewport', () => {
  test('the phone stack leads with the summary, then the form, then the heavy cards', async ({ page }) => {
    await openDesigner(page, { width: 390, height: 844 });

    const layout = await page.evaluate(() => {
      const top = (sel) => {
        const el = document.querySelector(sel);
        return el ? Math.round(el.getBoundingClientRect().top) : null;
      };
      return {
        sideDisplay: getComputedStyle(document.querySelector('.td-canvas-side')).display,
        banner: top('.presets-banner'),
        summary: top('.td-summary-card'),
        form: top('.td-canvas-forms'),
        env: top('#td-canvas-env'),
        offline: top('.td-canvas-off-card'),
      };
    });

    // The rail wrappers dissolve so the summary can be ordered against the form.
    expect(layout.sideDisplay).toBe('contents');
    // Presets gate → summary → form → the rest of the preview column.
    expect(layout.banner).toBeLessThan(layout.summary);
    expect(layout.summary).toBeLessThan(layout.form);
    expect(layout.env).toBeGreaterThan(layout.form);
    expect(layout.offline).toBeGreaterThan(layout.env);
    // The heavy Conditions card the audit named is no longer between the form
    // and the sticky CTA.
    const stickyTop = await page.evaluate(() =>
      Math.round(document.querySelector('#td-sticky-deploy').getBoundingClientRect().top));
    expect(layout.env).toBeGreaterThan(layout.form);
    expect(stickyTop).toBeGreaterThan(layout.form);
  });

  test('desktop keeps the rail beside the form (the reorder is narrow-only)', async ({ page }) => {
    await openDesigner(page, { width: 1440, height: 900 });
    const layout = await page.evaluate(() => {
      const box = (sel) => {
        const el = document.querySelector(sel);
        if (!el) return null;
        const r = el.getBoundingClientRect();
        return { top: Math.round(r.top), left: Math.round(r.left) };
      };
      return {
        sideDisplay: getComputedStyle(document.querySelector('.td-canvas-side')).display,
        summary: box('.td-summary-card'),
        form: box('.td-canvas-forms'),
      };
    });
    expect(layout.sideDisplay).not.toBe('contents');
    // Column 2, not stacked: the summary sits to the RIGHT of the form.
    expect(layout.summary.left).toBeGreaterThan(layout.form.left);
  });

  test('the intensity sub-label is derived text with a grade dot, and the notes counter follows typing', async ({ page }) => {
    await openDesigner(page, { width: 390, height: 844 });

    // Auditing §2: the label text is muted; the grade lives on the dot.
    const grade = await page.evaluate(() => {
      const el = document.querySelector('.td-activity-opt .al.low');
      if (!el) return null;
      const textColor = getComputedStyle(el).color;
      const dot = getComputedStyle(el, '::before');
      return { textColor, dotColor: dot.backgroundColor, dotSize: dot.width, dotRadius: dot.borderRadius };
    });
    expect(grade).not.toBeNull();
    expect(grade.textColor).not.toBe('rgb(52, 211, 153)');
    expect(grade.dotColor).toBe('rgb(52, 211, 153)');
    expect(grade.dotRadius).toBe('50%');
    expect(grade.dotSize).not.toBe('0px');

    // The harness serves the frontend with no backend, so a failed fetch raises
    // ITS OWN server-error overlay. That is a fixture artifact, not the designer,
    // and it owns the pointer — drop it before driving the form.
    await page.evaluate(() => {
      const overlay = document.getElementById('smc-server-error');
      if (overlay) overlay.remove();
    });

    // Audit §4: the counter is derived from the field's own value + maxlength.
    // Details ships collapsed; expand it through the header's own handler (the
    // same click the user's tap runs).
    await page.evaluate(() => {
      const header = document.querySelector('#td-sec-details .sec-h');
      if (header) header.click();
    });
    await page.locator('#td-notes').waitFor({ state: 'visible', timeout: 10_000 });
    const counter = page.locator('#td-notes-count');
    await expect(counter).toHaveText('0/500');
    await page.fill('#td-notes', 'Resupply at White Pass');
    await expect(counter).toHaveText('22/500');
    await page.fill('#td-notes', '');
    await expect(counter).toHaveText('0/500');
  });
});
