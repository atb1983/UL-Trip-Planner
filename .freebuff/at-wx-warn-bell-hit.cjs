'use strict';
/**
 * .freebuff/at-wx-warn-bell-hit.cjs — the hero's advisory bell, measured as a
 * TARGET rather than as a box.
 *
 * Why this file exists: the bell is 28×28 painted inside the dense telemetry
 * capsule, and the CSS has always given it 44×44 on coarse pointers. 28px is
 * still not a target anyone hits on purpose with a mouse, and this is the only
 * hazard affordance in the capsule (its own comment says so). Growing the box
 * to 44 would resize the cell and everything measured around it, so the TARGET
 * grows instead: `.at-wx-warn-bell::after`, a transparent 44×44 pseudo-element
 * centred on the bell.
 *
 * THE POINT OF THE PROBE: a bounding rect cannot see a pseudo-element's
 * overflow, so `getBoundingClientRect()` reports 28×28 no matter what the hit
 * area is, and a probe that trusted it would "prove" either outcome. The only
 * honest test is `document.elementFromPoint` at the corners of the intended
 * 44×44 box — the same technique the Pack Load Map probe uses for its chips,
 * and for the same reason: a synthetic `.click()` fires on a handler whether or
 * not anything is there to click.
 *
 * It also pins the two things the change must not break: the 44px coarse-pointer
 * box (unchanged), and the fact that the expanded area does NOT swallow the
 * temperature reading beside it.
 *
 * Run: node .freebuff/at-wx-warn-bell-hit.cjs    (exit 0 = all checks pass)
 */
const { spawn } = require('child_process');
const path = require('path');
const fs = require('fs');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..');
const PORT = 4983;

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

async function launchAny() {
  const CACHED = '/Users/alex/Library/Caches/ms-playwright/chromium-1234/chrome-mac-arm64/'
    + 'Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing';
  const tries = [];
  if (fs.existsSync(CACHED)) tries.push({ executablePath: CACHED });
  tries.push({}, { channel: 'msedge' }, { channel: 'chrome' });
  let last = null;
  for (const a of tries) {
    try { return await chromium.launch(Object.assign({ headless: true }, a)); }
    catch (e) { last = e; }
  }
  throw last;
}

/** Runs IN THE PAGE. Paint the hero + the advisory bell (a faithful mirror of
 *  the shipped markup, id included — see at-hero-clarity-audit's PAINT). */
const PAINT = `(function () {
  // App overlays sit ABOVE the harness host and silently answer every hit test:
  // measured #smc-server-error on desktop and #smc-onboarding-welcome on touch,
  // each of which made the bell look un-hittable at every point. They are the
  // harness's own chrome, not the widget's, so they come out before measuring
  // (the same trap the hero chip-jump probe records).
  document.querySelectorAll('.shared-modal-overlay, [id^="smc-"]').forEach(function (el) { el.remove(); });
  var host = document.createElement('div');
  host.id = 'bell-host';
  host.style.cssText = 'position:fixed;left:0;top:0;width:100%;z-index:9999';
  document.body.appendChild(host);
  host.innerHTML = window.AT_HERO_TEMPLATE;
  var warn = host.querySelector('#at-hero-wx-warn');
  if (warn) warn.innerHTML = '<button type="button" id="at-wx-warn-bell" class="at-wx-warn-bell med"'
    + ' title="Strong wind" aria-label="1 severe and 1 caution weather advisories."'
    + ' data-wx-warn-bell>x</button>';
  return true;
})()`;

/** Runs IN THE PAGE. Hit-test the corners of the INTENDED 44px box. */
const HIT = `(function () {
  var bell = document.getElementById('at-wx-warn-bell');
  if (!bell) return { error: 'no-bell' };
  var r = bell.getBoundingClientRect();
  var cx = r.left + r.width / 2;
  var cy = r.top + r.height / 2;
  // The 44px box the target is supposed to guarantee: centred on the bell.
  var pts = [
    ['centre', cx, cy],
    ['left-edge', cx - 21, cy],
    ['right-edge', cx + 21, cy],
    ['top-edge', cx, cy - 21],
    ['bottom-edge', cx, cy + 21],
    ['corner-tl', cx - 21, cy - 21],
    ['corner-br', cx + 21, cy + 21],
    // Just OUTSIDE the guaranteed box: these must NOT be the bell, or the hit
    // area has swallowed the reading beside it.
    ['outside-left', cx - 26, cy],
    ['outside-right', cx + 26, cy],
    ['outside-top', cx, cy - 26],
  ];
  var hits = pts.map(function (p) {
    var el = document.elementFromPoint(p[1], p[2]);
    var owner = el && el.closest ? el.closest('#at-wx-warn-bell') : null;
    return { at: p[0], onBell: !!owner, tag: el ? (el.id ? '#' + el.id : el.tagName.toLowerCase() + (el.className ? '.' + String(el.className).split(' ')[0] : '')) : null };
  });
  // A real click 8px outside the painted box must still open the target.
  var fired = 0;
  bell.addEventListener('click', function () { fired += 1; });
  var before = fired;
  try {
    var ev = new MouseEvent('click', { bubbles: true, clientX: cx + 18, clientY: cy });
    var el = document.elementFromPoint(cx + 18, cy);
    if (el) el.dispatchEvent(ev);
  } catch (_) {}
  return {
    paintedW: Math.round(r.width * 100) / 100,
    paintedH: Math.round(r.height * 100) / 100,
    hits: hits,
    onBellInside: hits.filter(function (h) { return h.at.indexOf('outside') !== 0; }).every(function (h) { return h.onBell; }),
    outsideClean: hits.filter(function (h) { return h.at.indexOf('outside') === 0; }).every(function (h) { return !h.onBell; }),
    clickOutsideBoxFired: fired > before,
    ariaLabel: bell.getAttribute('aria-label'),
    title: bell.getAttribute('title'),
  };
}())`;

(async () => {
  let failures = 0;
  const check = (ok, label, detail) => {
    console.log((ok ? '  ok   ' : '  FAIL ') + label + (detail ? '  → ' + detail : ''));
    if (!ok) failures += 1;
  };

  const child = await startHarness();
  const browser = await launchAny();
  const errors = [];
  try {
    for (const [label, opts] of [
      ['fine pointer (desktop)', { viewport: { width: 1440, height: 900 } }],
      ['coarse pointer (touch)', { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true }],
    ]) {
      const ctx = await browser.newContext(Object.assign({ serviceWorkers: 'block' }, opts));
      const page = await ctx.newPage();
      page.on('pageerror', (e) => errors.push(String(e.message)));
      await page.goto(`http://127.0.0.1:${PORT}/`, { waitUntil: 'domcontentloaded' });
      await page.waitForFunction(() => typeof window.AT_HERO_TEMPLATE === 'string', null, { timeout: 60000 });
      // Paint the hero straight into a host, the way at-hero-clarity-audit does:
      // the question is the capsule's GEOMETRY, and seeding a whole live trip to
      // ask it would add two reloads and a dozen moving parts to a measurement.
      await page.evaluate(PAINT);
      await page.waitForTimeout(300);
      const m = await page.evaluate(HIT);
      console.log('\n── ' + label + ' ──');
      if (m.error) { check(false, 'the advisory bell is on screen', m.error); await ctx.close(); continue; }
      console.log('   painted ' + m.paintedW + '×' + m.paintedH + '  aria="' + m.ariaLabel + '"');
      check(m.onBellInside,
        'every corner of the intended 44×44 box hit-tests to the bell (not just its painted centre)',
        JSON.stringify(m.hits.filter((h) => !h.onBell)));
      check(m.outsideClean,
        'and the area just outside it is NOT the bell — the expansion does not swallow the reading beside it',
        JSON.stringify(m.hits.filter((h) => h.at.indexOf('outside') === 0 && h.onBell)));
      check(m.clickOutsideBoxFired,
        'a real click 18px from the centre — outside the 28px paint, inside the target — reaches the handler');
      if (label.indexOf('coarse') === 0) {
        check(m.paintedW >= 44 && m.paintedH >= 44,
          'the coarse-pointer box is still 44×44 (' + m.paintedW + '×' + m.paintedH + ') — unchanged by this change');
      } else {
        check(m.paintedW === 28 && m.paintedH === 28,
          'the fine-pointer PAINT is still 28×28 (' + m.paintedW + '×' + m.paintedH + ') — the capsule did not grow');
      }
      await ctx.close();
    }
    check(errors.length === 0, 'no page errors', JSON.stringify(errors.slice(0, 3)));
  } finally {
    await browser.close();
    child.kill();
  }
  console.log('\n' + (failures ? failures + ' FAILED' : 'all checks passed'));
  process.exit(failures ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
