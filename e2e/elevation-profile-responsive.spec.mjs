/**
 * e2e/elevation-profile-responsive.spec.mjs — the elevation card and its
 * full-profile dialog, measured in a real browser at both widths.
 * ============================================================================
 *
 * WHY THIS NEEDS A BROWSER
 * ------------------------
 * "Look right" is a layout fact, not a data fact: a chart that is 0px tall, a
 * stats row that spills its card, a dialog wider than a 390px phone, or a
 * gradient strip whose 20 cells collapse to 1px are all invisible to the unit
 * suites — those read markup, not the rendered box. This spec mounts the REAL
 * Active Trip (seeded trip + saved route with z-values), reads the boxes the
 * browser produced, and writes screenshots for visual review.
 *
 * The screenshots land in test-results/ (gitignored): elevation/card-desktop,
 * card-phone, dialog-desktop, dialog-phone.
 */

import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';

const SHOTS = path.join('test-results', 'elevation');
fs.mkdirSync(SHOTS, { recursive: true });

/** Seed a live trip whose route carries real per-vertex elevation, then land on
 *  the Active Trip canvas. Returns whether the elevation card mounted. */
async function openTrip(page) {
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  // ATTACHED, not visible: a first cold boot can still be behind the loader /
  // onboarding overlay when the rail is already in the DOM, and waiting for
  // visibility turned that into a 25s timeout instead of a boot that continues.
  await page.waitForSelector('#shell-rail', { state: 'attached', timeout: 25_000 });
  await page.waitForFunction(() => document.querySelectorAll('.rail-tab').length > 0, null, { timeout: 25_000 });
  await page.evaluate(() => {
    const km = 12.4, n = 41;
    const coords = [];
    for (let i = 0; i < n; i++) {
      const f = i / (n - 1);
      const lat = 54.45 + f * 0.07;
      const lon = -3.05 - Math.sin(f * Math.PI) * 0.05;
      // 120 m → 440 m by mid-route, then back down to 220 m: a climb and a
      // descent, so both the curve and the per-km strip have something to say.
      const z = 120 + 320 * Math.min(1, f * 2) - 220 * Math.max(0, (f - 0.5) * 2);
      coords.push([Number(lon.toFixed(5)), Number(lat.toFixed(5)), Math.round(z)]);
    }
    const route = {
      id: 'sr-e2e-elev', name: 'Fells Loop', activity: 'hiking', transportMode: 'walk',
      distance: km, ascent: 320, descent: 220,
      waypoints: [
        { lat: 54.45, lon: -3.05, name: 'Trailhead', elev: 120 },
        { lat: 54.485, lon: -3.10, name: 'Summit', elev: 440 },
        { lat: 54.52, lon: -3.05, name: 'Finish', elev: 220 }
      ],
      routeFeature: { type: 'Feature', geometry: { type: 'LineString', coordinates: coords } }
    };
    localStorage.setItem('td_saved_routes', JSON.stringify([route]));
    localStorage.setItem('td_shell_designer_draft', JSON.stringify({
      tripName: 'E2E Elevation', origin: 'Keswick', originName: 'Keswick',
      originLat: 54.45, originLon: -3.05, destinationLat: 54.52, destinationLon: -3.05,
      destinationName: 'Finish', activity: 'hike', crew: 'solo', durationDays: 1,
      startDate: new Date(Date.now() - 3600e3).toISOString().slice(0, 16),
      routeId: 'sr-e2e-elev', distance: km, ascent: 320, descent: 220,
      intensity: 'mod', forecastSource: 'mock'
    }));
    localStorage.setItem('td_active_trip_confirm_state', JSON.stringify({
      tripState: 'active', isLive: true, weatherConfirmed: true, packedComplete: true
    }));
    if (window.globalShellMode && typeof window.globalShellMode.set === 'function') {
      window.globalShellMode.set('deployed');
    }
  });
  await page.waitForSelector('.at-canvas-title-group, #at-rm-stepper', { timeout: 25_000 });
  await page.waitForTimeout(1000);
  await page.evaluate(() => {
    document.querySelectorAll('.shared-modal-overlay, .modal-overlay, .cta-spotlight')
      .forEach((el) => el.remove());
    const loader = document.getElementById('loader');
    if (loader) loader.classList.add('hidden');
  });
  // Reveal + expand the card's slot: the step layout demotes it to Everything
  // Else as a mini summary, and this spec is about the expanded card.
  return page.evaluate(() => {
    const slot = document.getElementById('slot-elevation-at')
      || document.querySelector('[data-widget="ElevationProfile"]');
    if (!slot) return { slot: false, mounted: false };
    slot.style.display = '';
    slot.removeAttribute('hidden');
    if (window.WidgetRegistry && typeof window.WidgetRegistry.setWidgetState === 'function') {
      try { window.WidgetRegistry.setWidgetState(slot, 'expanded', { persist: false }); } catch (_) {}
    }
    if (!slot.querySelector('.elevation-profile-widget')
        && typeof window.mountElevationProfileWidget === 'function') {
      try { window.mountElevationProfileWidget(slot, { activeTripSummary: true }); } catch (_) {}
    }
    slot.scrollIntoView({ block: 'center', behavior: 'instant' });
    return { slot: true, mounted: !!slot.querySelector('.elevation-profile-widget') };
  });
}

/** Everything the card's box can get wrong, read in one round trip. */
async function probeCard(page) {
  return page.evaluate(() => {
    const slot = document.getElementById('slot-elevation-at');
    const card = slot && slot.querySelector('.elevation-profile-widget');
    const chart = slot && slot.querySelector('.ep-chart--scrub');
    const svg = chart && chart.querySelector('svg');
    const rect = (el) => (el && el.getBoundingClientRect ? el.getBoundingClientRect() : null);
    const cb = rect(card), chb = rect(chart), sb = rect(svg);
    const overflow = [];
    if (card) {
      const right = cb.right + 1;
      card.querySelectorAll('*').forEach((el) => {
        const b = el.getBoundingClientRect();
        if (b.width > 0 && b.right > right) {
          overflow.push(String(el.className || el.tagName).slice(0, 50));
        }
      });
    }
    const stats = slot && slot.querySelector('.ep-scrub-stats');
    const stb = rect(stats);
    return {
      hasSlot: !!slot,
      hasCard: !!card,
      hasChart: !!chart,
      card: cb ? { w: Math.round(cb.width), h: Math.round(cb.height) } : null,
      chart: chb ? { w: Math.round(chb.width), h: Math.round(chb.height) } : null,
      svg: sb ? { w: Math.round(sb.width), h: Math.round(sb.height) } : null,
      stats: stb ? { w: Math.round(stb.width), h: Math.round(stb.height) } : null,
      statsTop: stb ? Math.round(stb.top) : null,
      chartBottom: chb ? Math.round(chb.bottom) : null,
      chartOverflow: chart ? getComputedStyle(chart).overflow : null,
      chartHeightCss: chart ? getComputedStyle(chart).height : null,
      // What is drawn where the "‹ Briefing" chip was seen in the screenshot —
      // and whether it is the card's own or a neighbour painted over its box.
      hitStack: (() => {
        if (!cb) return [];
        const x = Math.round(cb.right - 6);
        const y = Math.round(cb.top + cb.height * 0.42);
        return document.elementsFromPoint(x, y).slice(0, 6).map((el) => ({
          cls: String(el.className || el.tagName).slice(0, 70),
          inCard: !!(card && card.contains(el))
        }));
      })(),
      statsScroll: stats ? stats.scrollWidth - stats.clientWidth : null,
      // The readout must be PAINTED, not merely present: its bottom has to sit
      // inside the card's box, or the fixed-height chart clipped it.
      statsVisible: !!(stats && stb && cb && stb.height > 0 && stb.bottom <= cb.bottom + 1),
      // What the auto-height chart box now contains — the stops legend and the
      // stats row are both children, and the card's old fixed height hid both.
      chartChildren: chart ? Array.from(chart.children).map((el) => ({
        cls: String(el.className && el.className.baseVal !== undefined ? el.className.baseVal : el.className || el.tagName).slice(0, 40),
        h: Math.round(el.getBoundingClientRect().height)
      })) : [],
      km: (slot && slot.querySelector('[data-ep-km]') || {}).textContent || null,
      // The profile LINE itself: a chart can have its axis, its cursor and its
      // stats and still draw no curve, so read the path the browser got.
      spark: (() => {
        const line = chart && chart.querySelector('.ep-spark-line');
        if (!line) return null;
        const d = String(line.getAttribute('d') || '');
        return {
          points: (d.match(/[LC]/g) || []).length + (d ? 1 : 0),
          dLen: d.length,
          stroke: getComputedStyle(line).stroke,
          strokeWidth: getComputedStyle(line).strokeWidth,
          dash: getComputedStyle(line).strokeDashoffset,
          box: (() => { const b = line.getBoundingClientRect(); return { w: Math.round(b.width), h: Math.round(b.height) }; })()
        };
      })(),
      overflow: overflow.slice(0, 8),
      docOverflow: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1
    };
  });
}

/** Open the full-profile dialog by TAPPING the card's chart (a click with no
 *  drag — that is the gesture the scrubber treats as "show me this bigger"). */
async function openDialog(page) {
  const box = await page.evaluate(() => {
    const el = document.querySelector('#slot-elevation-at .ep-chart--scrub');
    if (!el) return null;
    el.scrollIntoView({ block: 'center', behavior: 'instant' });
    const b = el.getBoundingClientRect();
    return { x: Math.round(b.left + b.width / 2), y: Math.round(b.top + b.height / 2) };
  });
  if (!box) throw new Error('the elevation chart is not on screen');
  await page.mouse.click(box.x, box.y);
  await page.waitForSelector('#ep-profile-detail .ep-dt-chart', { timeout: 10_000 });
  await page.waitForTimeout(250);
}

/** The dialog's rendered contract, plus a drag across it so the readout and
 *  cursor are exercised rather than merely present. */
async function probeDialog(page) {
  const drag = await page.evaluate(() => {
    const chart = document.querySelector('#ep-profile-detail .ep-dt-chart');
    const b = chart.getBoundingClientRect();
    chart.scrollIntoView({ block: 'center', behavior: 'instant' });
    const r = chart.getBoundingClientRect();
    return { left: r.left, top: r.top, w: r.width, h: r.height, docTop: b.top };
  });
  await page.mouse.move(drag.left + drag.w * 0.25, drag.top + drag.h * 0.5);
  await page.mouse.down();
  await page.mouse.move(drag.left + drag.w * 0.62, drag.top + drag.h * 0.5, { steps: 8 });
  await page.mouse.up();
  await page.waitForTimeout(150);
  return page.evaluate(() => {
    const overlay = document.getElementById('ep-profile-detail');
    const card = overlay && overlay.querySelector('.shared-modal-card');
    const body = overlay && overlay.querySelector('.ep-dt');
    const chart = overlay && overlay.querySelector('.ep-dt-chart');
    const tip = overlay && overlay.querySelector('.ep-dt-tip');
    const cells = overlay ? Array.from(overlay.querySelectorAll('.ep-dt-grad-cell')) : [];
    const bar = overlay && overlay.querySelector('.ep-dt-grad-bar');
    const rect = (el) => (el && el.getBoundingClientRect ? el.getBoundingClientRect() : null);
    const cb = rect(card), bodyBox = rect(body), chartBox = rect(chart);
    const bars = cells.map((c) => rect(c.querySelector('.ep-dt-grad-bar'))).filter(Boolean);
    const heights = bars.map((b) => Math.round(b.height));
    return {
      open: !!overlay,
      card: cb ? { w: Math.round(cb.width), h: Math.round(cb.height), top: Math.round(cb.top) } : null,
      body: bodyBox ? { w: Math.round(bodyBox.width), h: Math.round(bodyBox.height) } : null,
      chart: chartBox ? { w: Math.round(chartBox.width), h: Math.round(chartBox.height) } : null,
      bodyScroll: body ? body.scrollWidth - body.clientWidth : null,
      tipText: tip ? String(tip.textContent || '').replace(/\s+/g, ' ').trim() : null,
      tipLeft: tip ? tip.style.left : null,
      valueText: chart ? chart.getAttribute('aria-valuetext') : null,
      valueNow: chart ? chart.getAttribute('aria-valuenow') : null,
      cells: cells.length,
      minCellW: cells.length ? Math.round(Math.min(...cells.map((c) => c.getBoundingClientRect().width))) : 0,
      barHeights: heights,
      stripFits: (() => {
        const strip = overlay && overlay.querySelector('.ep-dt-grad-strip');
        return strip ? strip.scrollWidth - strip.clientWidth : null;
      })(),
      docOverflow: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
      viewport: { w: window.innerWidth, h: window.innerHeight }
    };
  });
}

/** Close whatever dialog is open so the next width starts clean. */
async function closeDialog(page) {
  await page.evaluate(() => {
    const overlay = document.getElementById('ep-profile-detail');
    if (overlay) overlay.remove();
  });
}

test.describe('Active Trip elevation card + full profile, desktop width', () => {
  test.use({ viewport: { width: 1280, height: 900 } });

  test('the card and its dialog lay out cleanly at 1280px', async ({ page }) => {
    const mounted = await openTrip(page);
    expect(mounted.slot, 'the Active Trip has an elevation slot').toBe(true);
    expect(mounted.mounted, 'the elevation card mounted on the trip').toBe(true);

    // The card draws its curve on for 0.9s (epSparkDraw). Screenshot the
    // SETTLED card, not the first frame of the animation.
    await page.waitForTimeout(1300);
    const card = await probeCard(page);
    console.log('[elevation card @1280]', JSON.stringify(card));
    expect(card.hasChart, 'the trip route produced a scrubber chart').toBe(true);
    expect(card.card.w).toBeGreaterThan(300);
    expect(card.chart.h).toBeGreaterThan(40);
    expect(card.chart.h).toBeLessThan(260);
    expect(card.overflow, 'nothing in the card spills its right edge').toEqual([]);
    expect(card.statsScroll).toBeLessThanOrEqual(1);
    expect(card.statsVisible, 'the km / +m -m / steep readout is painted under the chart').toBe(true);
    expect(card.spark && card.spark.dLen > 100, 'the profile line has a real path').toBe(true);
    expect(card.spark.dash, 'the draw-in animation has settled').toMatch(/^0(px)?$/);
    expect(card.docOverflow).toBe(false);

    await page.locator('#slot-elevation-at .elevation-profile-widget').screenshot({
      path: path.join(SHOTS, 'card-desktop.png')
    });

    await openDialog(page);
    const dlg = await probeDialog(page);
    console.log('[elevation dialog @1280]', JSON.stringify(dlg));
    expect(dlg.open).toBe(true);
    expect(dlg.card.w).toBeLessThanOrEqual(1280 - 16);
    expect(dlg.bodyScroll).toBeLessThanOrEqual(1);
    expect(dlg.cells).toBeGreaterThanOrEqual(10);
    expect(dlg.minCellW).toBeGreaterThanOrEqual(3);
    expect(dlg.stripFits).toBeLessThanOrEqual(1);
    expect(dlg.tipText).toMatch(/km/);
    expect(dlg.tipText).toMatch(/\d+\s?m/);
    expect(dlg.valueNow).not.toBe('0');
    expect(Math.max(...dlg.barHeights)).toBeGreaterThan(Math.min(...dlg.barHeights));
    expect(dlg.docOverflow).toBe(false);

    await page.screenshot({ path: path.join(SHOTS, 'dialog-desktop.png') });
    await closeDialog(page);
  });
});

test.describe('Active Trip elevation card + full profile, phone width', () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test('the card and its dialog lay out cleanly at 390px', async ({ page }) => {
    const mounted = await openTrip(page);
    expect(mounted.slot).toBe(true);
    expect(mounted.mounted).toBe(true);

    await page.waitForTimeout(1300);
    const card = await probeCard(page);
    console.log('[elevation card @390]', JSON.stringify(card));
    expect(card.hasChart).toBe(true);
    expect(card.card.w).toBeLessThanOrEqual(390);
    expect(card.chart.h).toBeGreaterThan(40);
    expect(card.overflow, 'nothing in the card spills its right edge at 390px').toEqual([]);
    expect(card.statsScroll).toBeLessThanOrEqual(1);
    expect(card.statsVisible, 'the readout is painted at 390px too').toBe(true);
    expect(card.spark && card.spark.dLen > 100, 'the profile line has a real path').toBe(true);
    expect(card.spark.dash, 'the draw-in animation has settled').toMatch(/^0(px)?$/);
    expect(card.docOverflow).toBe(false);

    await page.locator('#slot-elevation-at .elevation-profile-widget').screenshot({
      path: path.join(SHOTS, 'card-phone.png')
    });

    await openDialog(page);
    const dlg = await probeDialog(page);
    console.log('[elevation dialog @390]', JSON.stringify(dlg));
    expect(dlg.open).toBe(true);
    expect(dlg.card.w).toBeLessThanOrEqual(390);
    expect(dlg.bodyScroll).toBeLessThanOrEqual(1);
    expect(dlg.cells).toBeGreaterThanOrEqual(10);
    expect(dlg.minCellW).toBeGreaterThanOrEqual(3);
    expect(dlg.tipText).toMatch(/km/);
    expect(dlg.docOverflow).toBe(false);

    await page.screenshot({ path: path.join(SHOTS, 'dialog-phone.png') });
    await closeDialog(page);
  });
});
