'use strict';
/**
 * .freebuff/at-hero-chip-jump.cjs — does the Active Trip hero BANNER hold still
 * when the chip row replaces the collapsed hint?
 *
 * User report: "we show #at-chips-hint until we hover over the active trip's
 * hero banner and we show #at-hero-chips. but because of this, the banner
 * 'jumps' a bit during the transition."
 *
 * The hero is painted for real (the shipped AT_HERO_TEMPLATE + the shipped chip
 * row, hydrated through the same TripSummaryChips.syncChips call the view
 * makes), then a REAL pointer is moved onto the hero and the banner's height is
 * sampled across the whole transition.
 *
 * Scenarios, because WHERE the height comes from decides whether a swapped row
 * moves anything:
 *   A. desktop hero with the weather capsule present — the capsule spans both
 *      grid rows, so the chip track is absorbed inside it;
 *   B. desktop hero with the capsule hidden — the chip track IS the row height;
 *   C. a ≤1080px viewport, where the hero's grid becomes a wrapping flex column
 *      and each row takes its own line;
 *   D. the same narrow viewport with the capsule hidden.
 *
 * Run: node .freebuff/at-hero-chip-jump.cjs    (exit 0 = all checks pass)
 */
const { spawn } = require('child_process');
const path = require('path');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..');
const PORT = 4982;

async function launchAny() {
  const CACHED = '/Users/alex/Library/Caches/ms-playwright/chromium-1234/chrome-mac-arm64/'
    + 'Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing';
  const tries = [];
  if (require('fs').existsSync(CACHED)) tries.push({ executablePath: CACHED });
  tries.push({}, { channel: 'msedge' }, { channel: 'chrome' });
  let last = null;
  for (const a of tries) {
    try { return await chromium.launch(Object.assign({ headless: true }, a)); }
    catch (e) { last = e; }
  }
  throw last;
}

function startHarness() {
  const child = spawn(process.execPath, [path.join(ROOT, 'e2e/harness.mjs')], {
    cwd: ROOT,
    env: Object.assign({}, process.env, { E2E_PORT: String(PORT) }),
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('harness did not start')), 20000);
    child.stdout.on('data', (d) => {
      if (String(d).indexOf('serving public/') !== -1) { clearTimeout(t); resolve(child); }
    });
  });
}

const results = [];
function check(ok, label, detail) {
  results.push({ ok: !!ok, label });
  console.log((ok ? '  ok   ' : '  FAIL ') + label + (ok || detail === undefined ? '' : '  → ' + detail));
}

/** Paint the REAL hero and hydrate its chip row through the shipped component. */
const PAINT = (hideCapsule) => `(function () {
  var host = document.getElementById('athc-host');
  host.innerHTML = window.AT_HERO_TEMPLATE;
  var row = host.querySelector('#at-hero-chips');
  if (window.TripSummaryChips && typeof window.TripSummaryChips.syncChips === 'function') {
    window.TripSummaryChips.syncChips(row, {
      location: 'Madrid', activity: 'hike', crew: 'solo',
      startDate: '2026-09-21T08:00', durationDays: 1,
      activityIcon: '\\uD83C\\uDF32', durationType: true
    });
  }
  if (window.atSyncChipPairs) window.atSyncChipPairs(row);
  var hint = host.querySelector('#at-chips-hint-text');
  if (hint) { hint.textContent = 'Hike \\u00b7 Solo \\u00b7 12.4 km'; hint.removeAttribute('data-i18n'); }
  ${hideCapsule ? `
  // The weather plugin off (or its cell hidden) leaves the chip track as the
  // row's only height owner — the case where a swapped row really resizes.
  var wx = host.querySelector('#at-hero-weather');
  if (wx) wx.style.display = 'none';
  var sep = host.querySelector('.ha-telemetry-sep');
  if (sep) sep.style.display = 'none';` : ''}
  return {
    chips: row.querySelectorAll('.trip-chip:not([hidden])').length,
    capsule: (function () { var el = host.querySelector('#at-hero-weather'); return el ? el.getBoundingClientRect().height : null; })()
  };
})()`;

/** One frame's worth of geometry, for everything that can move. */
const SAMPLE = `(function () {
  var host = document.getElementById('athc-host');
  var hero = host.querySelector('.at-hero');
  var grid = host.querySelector('.ha-top-grid');
  var row = host.querySelector('#at-hero-chips');
  var hint = host.querySelector('#at-chips-hint');
  var r = hero.getBoundingClientRect();
  var rr = row.getBoundingClientRect();
  var gr = grid ? grid.getBoundingClientRect() : null;
  return {
    hero: Math.round(r.height * 100) / 100,
    grid: gr ? Math.round(gr.height * 100) / 100 : null,
    gridRows: grid ? getComputedStyle(grid).gridTemplateRows : null,
    rowH: Math.round(rr.height * 100) / 100,
    rowTop: Math.round(rr.top * 100) / 100,
    rowMargin: getComputedStyle(row).marginTop,
    rowOpacity: Number(getComputedStyle(row).opacity).toFixed(2),
    hintDisplay: getComputedStyle(hint).display,
    // The hint keeps its BOX in both states and is swapped by visibility — a
    // display swap is a layout change in the flex hero (that was the jump).
    hintVisibility: getComputedStyle(hint).visibility,
    hintH: Math.round(hint.getBoundingClientRect().height * 100) / 100,
    // Where the hint and the chip row each land, and where the title row ends:
    // in the ≤1080px flex hero a hint that wraps to its OWN line is a line the
    // hover removes.
    hintTop: Math.round(hint.getBoundingClientRect().top * 100) / 100,
    row1Bottom: Math.round((host.querySelector('.ha-row1') || row).getBoundingClientRect().bottom * 100) / 100,
    gridDisplay: grid ? getComputedStyle(grid).display : null,
    chips: row.querySelectorAll('.trip-chip:not([hidden])').length,
    hovered: hero.matches(':hover')
  };
})()`;

const SCENARIOS = [
  { id: 'A', label: 'desktop, weather capsule present', viewport: 1280, width: 1100, hideCapsule: false },
  { id: 'B', label: 'desktop, weather capsule hidden', viewport: 1280, width: 1100, hideCapsule: true },
  { id: 'C', label: 'narrow (flex) hero, capsule present', viewport: 1024, width: 900, hideCapsule: false },
  { id: 'D', label: 'narrow (flex) hero, capsule hidden', viewport: 1024, width: 900, hideCapsule: true },
  { id: 'E', label: 'narrow (flex) hero at 700px, capsule present', viewport: 1024, width: 700, hideCapsule: false },
  { id: 'F', label: 'narrow (flex) hero at 520px, capsule present', viewport: 1024, width: 520, hideCapsule: false },
];

(async () => {
  const child = await startHarness();
  const browser = await launchAny();
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e && e.message)));

  try {
    await page.goto(`http://127.0.0.1:${PORT}/`, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => typeof window.AT_HERO_TEMPLATE === 'string'
      && !!window.TripSummaryChips && !!window.atSyncChipPairs, { timeout: 30000 });
    await page.evaluate(() => {
      try { window.globalCloseSharedModal('smc-server-error'); } catch (_) {}
      document.querySelectorAll('.shared-modal-overlay').forEach((el) => el.remove());
      const host = document.createElement('div');
      host.id = 'athc-host';
      // The host must out-rank EVERY app overlay: the served app can raise its
      // own full-screen modal (measured: #smc-server-error) after this setup,
      // and a modal above the host answers the pointer instead of the hero —
      // the harness then measures a hover that never happened.
      host.style.cssText = 'position:fixed;left:0;top:0;z-index:2147483000;background:#0b1220';
      document.body.appendChild(host);
    });
    /** Drop any app overlay the page raised after the setup above. */
    const clearOverlays = () => page.evaluate(() => {
      try { window.globalCloseSharedModal('smc-server-error'); } catch (_) {}
      document.querySelectorAll('.shared-modal-overlay, .gconfirm-overlay').forEach((el) => el.remove());
    });

    for (const sc of SCENARIOS) {
      await page.setViewportSize({ width: sc.viewport, height: 1000 });
      await page.mouse.move(4, 980);
      await page.waitForTimeout(650);
      await clearOverlays();
      await page.evaluate((w) => { document.getElementById('athc-host').style.width = w + 'px'; }, sc.width);
      const painted = await page.evaluate(PAINT(sc.hideCapsule));
      await page.waitForTimeout(120);
      await clearOverlays();
      const rest = await page.evaluate(SAMPLE);
      const box = await page.evaluate(`(function () {
        var r = document.getElementById('athc-host').querySelector('.at-hero').getBoundingClientRect();
        var x = Math.round(r.left + r.width / 2);
        var y = Math.round(r.top + r.height / 2);
        var top = document.elementFromPoint(x, y);
        return {
          x: x, y: y,
          // What the pointer will actually land on: a shell overlay above the
          // harness host answers the hover instead of the hero.
          top: top ? (top.id ? '#' + top.id : top.className || top.tagName) : 'none',
          inHero: !!(top && top.closest && top.closest('.at-hero'))
        };
      })()`);
      await page.mouse.move(box.x, box.y);
      check(box.inHero, '[' + sc.id + '] the pointer reaches the hero (no app overlay intercepts it)', box.top);
      if (!box.inHero) console.log('    !! pointer lands on ' + box.top + ' — not the hero');
      const series = [];
      for (const wait of [0, 40, 80, 120, 180, 260, 360, 520]) {
        if (wait) await page.waitForTimeout(wait - series[series.length - 1].t);
        const s = await page.evaluate(SAMPLE);
        s.t = wait;
        series.push(s);
      }
      const hovered = series[series.length - 1];
      console.log('\n  [' + sc.id + '] ' + sc.label + ' (viewport ' + sc.viewport
        + 'px, hero ' + sc.width + 'px):');
      console.log('    t ms ->  hero   grid(' + (series[0].gridDisplay || '?') + ')   rowTop  op     hint            row1.bottom');
      series.forEach((s) => {
        console.log('    ' + String(s.t).padStart(4) + 'ms   ' + String(s.hero).padEnd(7)
          + String(s.rowTop).padEnd(8) + s.rowOpacity.padEnd(6)
          + String(s.hintVisibility + '@' + s.hintTop).padEnd(24) + s.row1Bottom);
      });
      // Diagnostic only (the check that matters is rest-vs-hovered height):
      // in the ≤1080px flex hero a hint below the title row is a flex line the
      // hover would have deleted.
      console.log('    hint sits below the title row: ' + (rest.hintTop >= rest.row1Bottom - 1)
        + '  (hint top ' + rest.hintTop + ', title row bottom ' + rest.row1Bottom + ')');
      check(painted.chips >= 3, '[' + sc.id + '] the hero paints the shipped chip row', JSON.stringify(painted));
      check(rest.hintVisibility === 'visible' && rest.hintDisplay === 'flex' && rest.rowOpacity === '0.00',
        '[' + sc.id + '] at rest the hint is shown and the chip row is transparent', JSON.stringify(rest));
      const heroHeights = series.map((s) => s.hero);
      const spread = Math.max.apply(null, heroHeights) - Math.min.apply(null, heroHeights);
      check(spread <= 1, '[' + sc.id + '] the banner height never moves during the hover transition',
        'spread=' + Math.round(spread * 100) / 100 + 'px  series=' + heroHeights.join(','));
      check(hovered.rowOpacity === '1.00' && hovered.hintVisibility === 'hidden'
        && hovered.hintDisplay === 'flex',
        '[' + sc.id + '] by the end the chips are opaque and the hint is invisible (still in flow)',
        JSON.stringify(hovered));
      check(rest.hero === hovered.hero, '[' + sc.id + '] resting and hovered are the SAME height',
        rest.hero + ' vs ' + hovered.hero);
      // The reveal must not move anything BELOW the chip slot either: a hint
      // that owns a line of its own makes the whole hero a different height.
      check(!(rest.hintDisplay === 'flex' && rest.hintTop >= rest.row1Bottom - 1
              && rest.hero !== hovered.hero),
        '[' + sc.id + '] a hint on its own line does not resize the banner',
        'hintTop=' + rest.hintTop + ' row1Bottom=' + rest.row1Bottom
          + ' rest=' + rest.hero + ' hovered=' + hovered.hero);
      check(hovered.chips === rest.chips, '[' + sc.id + '] the same chips are painted in both states',
        rest.chips + ' vs ' + hovered.chips);
      // The chips must land EXACTLY where the hint was: the swap is one line
      // changing reading, not one element replacing another.
      check(Math.abs(hovered.rowTop - rest.hintTop) <= 1.5,
        '[' + sc.id + '] the chips appear exactly where the hint was (sub-2px)',
        'hint top ' + rest.hintTop + ' → row top ' + hovered.rowTop);
      // The chip CONTENT must land where it will stay, not slide into place:
      // a box that grows from 0 under `align-items: center` moves its own top
      // by half of every pixel it gains — which is what reads as a "jump".
      const tops = series.map((s) => s.rowTop);
      const topSpread = Math.max.apply(null, tops) - Math.min.apply(null, tops);
      check(topSpread <= 1, '[' + sc.id + '] the chip row does not slide inside its cell',
        'top moved ' + Math.round(topSpread * 100) / 100 + 'px  series=' + tops.join(','));
    }

    // The way back out, on the scenario that moves the most.
    await page.setViewportSize({ width: 1280, height: 1000 });
    await page.evaluate(() => { document.getElementById('athc-host').style.width = '1100px'; });
    await page.evaluate(PAINT(false));
    await page.waitForTimeout(450);
    await page.mouse.move(4, 980);
    const back = [];
    for (const wait of [0, 60, 140, 240, 360, 520]) {
      if (wait) await page.waitForTimeout(wait - back[back.length - 1].t);
      const s = await page.evaluate(SAMPLE);
      s.t = wait;
      back.push(s);
    }
    const backHero = back.map((s) => s.hero);
    const backSpread = Math.max.apply(null, backHero) - Math.min.apply(null, backHero);
    check(backSpread <= 1, 'and leaving the hover does not move it either',
      'spread=' + Math.round(backSpread * 100) / 100 + 'px  series=' + backHero.join(','));
    check(back[back.length - 1].hintVisibility === 'visible'
      && back[back.length - 1].rowOpacity === '0.00',
      'the hint is back and the chips are transparent again', JSON.stringify(back[back.length - 1]));

    check(errors.length === 0, 'no page errors during the run', errors.join(' | '));
  } finally {
    await browser.close();
    child.kill('SIGTERM');
  }

  const failed = results.filter((r) => !r.ok).length;
  console.log('\n' + (results.length - failed) + '/' + results.length + ' checks passed');
  process.exit(failed === 0 ? 0 : 1);
})();
