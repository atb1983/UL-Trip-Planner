'use strict';
/**
 * .freebuff/soon-chip.cjs — the ⚡ SOON start chip in the REAL built app.
 *
 * User request: "Trip designer -> soon option currently it set time now + 5mins
 * lets change it to +10mins".
 *
 * This drives the served app: expands the When card through its own header,
 * clicks the real ⚡ SOON chip and reads the plan's stored startDate, so the
 * number the user ends up with is the number measured — not the helper's
 * return value read in isolation.
 *
 * Run: node .freebuff/soon-chip.cjs   (exit 0 = every check passes)
 */
const { spawn } = require('child_process');
const path = require('path');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..');
const PORT = 4991;
let passed = 0;
const failures = [];
function ok(label, cond, detail) {
  if (cond) { passed++; console.log('  ok   ' + label); }
  else { failures.push(label + (detail ? ' — ' + detail : '')); console.log('  FAIL ' + label + (detail ? ' — ' + detail : '')); }
}

async function launchAny() {
  const tries = [{}, { channel: 'msedge' }, { channel: 'chrome' },
    { executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe' },
    { executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe' }];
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
    const t = setTimeout(() => reject(new Error('harness did not start')), 25000);
    child.stdout.on('data', (d) => {
      if (String(d).indexOf('serving public/') !== -1) { clearTimeout(t); resolve(child); }
    });
  });
}

/** The When card mounts collapsed on this boot — open it through its header. */
const OPEN_WHEN = () => {
  const canvas = document.getElementById('shell-canvas');
  if (!window.__scMounted && typeof window.globalMountTripDesignerView === 'function') {
    window.globalMountTripDesignerView(canvas, { locale: 'en' });
    window.__scMounted = true;
  }
  const sec = canvas.querySelector('#td-sec-when');
  if (sec && sec.classList.contains('collapsed')) {
    const hdr = sec.querySelector('.sec-h');
    if (hdr) hdr.click();
  }
  return {
    collapsed: sec ? sec.classList.contains('collapsed') : 'no-section',
    soonText: (canvas.querySelector('[data-start-segment="now"]') || {}).textContent || null,
  };
};

/** Click the real ⚡ SOON chip and read what the plan now holds. */
const TAP_SOON = () => {
  const canvas = document.getElementById('shell-canvas');
  const chip = canvas.querySelector('[data-start-segment="now"]');
  const before = Date.now();
  chip.click();
  const st = window.__tripDesignerState || {};
  // Count the start chips so a tapped chip that lights two of them is caught.
  const startChips = Array.prototype.slice.call(canvas.querySelectorAll('.td-when-chip[data-start-segment]'));
  return {
    tappedAt: before,
    startDate: st.startDate,
    startSource: st.startSource,
    pressed: startChips.filter((c) => c.getAttribute('aria-pressed') === 'true')
      .map((c) => c.getAttribute('data-start-segment')),
    soonPressed: String(chip.getAttribute('aria-pressed')),
    // The surfaces the When card states the start through: the 📐 range pill's
    // value and the hero's day/time pair (tdRefreshWhenSummary paints them).
    pill: (canvas.querySelector('#td-range-val') || {}).textContent || null,
    heroDay: (canvas.querySelector('#td-hero-start-day') || {}).textContent || null,
    heroTime: (canvas.querySelector('#td-hero-start-time') || {}).textContent || null,
    insp: (canvas.querySelector('[data-bind="insp-sum-start"]') || {}).textContent || null,
  };
};

(async () => {
  let harness = null; let browser = null;
  try {
    harness = await startHarness();
    browser = await launchAny();
    const page = await browser.newPage({ viewport: { width: 1440, height: 1100 } });
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e.message || e)));
    await page.goto('http://127.0.0.1:' + PORT + '/', { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => !!window.TRIPDESIGNER_TEMPLATE, null, { timeout: 45000 });
    await page.waitForFunction(() => !!document.getElementById('shell-canvas'), null, { timeout: 30000 });
    await page.waitForTimeout(600);
    await page.evaluate(() => document.querySelectorAll('.shared-modal-overlay[data-open="true"]').forEach((m) => m.remove()));

    const boot = await page.evaluate(OPEN_WHEN);
    await page.waitForTimeout(700);
    const opened = await page.evaluate(() => {
      const sec = document.getElementById('shell-canvas').querySelector('#td-sec-when');
      return sec ? sec.classList.contains('collapsed') : 'no-section';
    });
    ok('the When card is expanded (its chips are real UI)', opened === false, JSON.stringify([boot, opened]));
    ok('the chip is labelled ⚡ SOON', /SOON/.test(String(boot.soonText)), String(boot.soonText));

    // ── The measured value ──────────────────────────────────────────────
    const tap = await page.evaluate(TAP_SOON);
    const deltaMin = (Date.parse(tap.startDate.replace(' ', 'T')) - tap.tappedAt) / 60000;
    console.log('  tapped: ' + JSON.stringify({ startDate: tap.startDate, deltaMin: Math.round(deltaMin * 10) / 10 }));
    ok('the SOON tap stores a start ~10 minutes out (got ' + deltaMin.toFixed(1) + ' min)',
      deltaMin > 8.5 && deltaMin <= 10.5, String(tap.startDate));
    ok('the stored start is no longer the old 5-minute value', deltaMin > 5.5, String(deltaMin));
    // SOON is deliberately VALUE-derived, not intent-flagged: the ±45min window
    // in tdSyncWhenChips keeps the chip lit from the stored value, so
    // startSource stays '' (only 🛡️ Recommended and ☀️ TODAY record intent —
    // their values collide with / drift past a plain match).
    ok('the SOON chip stays value-derived (no intent flag)', tap.startSource === '',
      JSON.stringify(tap.startSource));
    ok('the SOON chip is the only start chip pressed',
      JSON.stringify(tap.pressed) === JSON.stringify(['now']), JSON.stringify(tap.pressed));
    ok('the chip reports aria-pressed="true"', tap.soonPressed === 'true', String(tap.soonPressed));

    // ── It is a RELATIVE value: a second tap a beat later moves with the clock
    await page.waitForTimeout(1200);
    const tap2 = await page.evaluate(TAP_SOON);
    const delta2 = (Date.parse(tap2.startDate.replace(' ', 'T')) - tap2.tappedAt) / 60000;
    ok('a second tap re-derives ~10 minutes from the NEW clock (got ' + delta2.toFixed(1) + ' min)',
      delta2 > 8.5 && delta2 <= 10.5, String(tap2.startDate));
    ok('…and the two taps are not the same frozen instant',
      tap2.startDate !== tap.startDate || delta2 !== deltaMin,
      JSON.stringify([tap.startDate, tap2.startDate]));

    // ── The When surfaces agree with the stored start ────────────────────
    // The store is the source; the pill/hero must not still read "Start & End".
    console.log('  painted: ' + JSON.stringify({ pill: tap2.pill, heroDay: tap2.heroDay, heroTime: tap2.heroTime }));
    const storedHM = String(tap2.startDate || '').slice(-5);
    ok('the 📐 range pill states the start (no longer the "Start & End" placeholder)',
      !!tap2.pill && !/Start & End/.test(tap2.pill), String(tap2.pill));
    ok('the hero states the SAME clock the plan stores (' + storedHM + ')',
      tap2.heroTime === storedHM, JSON.stringify([tap2.heroTime, storedHM]));
    // The day itself is stated by the pill (📅Sep 21 17:45); the hero's day
    // slot is the static "Departing" label plus the clock.
    ok('the 📐 pill names the start DAY as well as the clock',
      /[A-Z][a-z]{2} ?\d+/.test(String(tap2.pill || '')), String(tap2.pill));
    ok('the inspector start row follows too',
      !!tap2.insp && /\d:\d\d/.test(String(tap2.insp)), String(tap2.insp));

    ok('no page errors during the flow', errors.length === 0, errors.join(' | '));
    await page.screenshot({ path: path.join(ROOT, '.freebuff', 'soon-chip.png') });
  } catch (e) {
    failures.push('probe crashed — ' + (e && e.stack || e));
    console.log('  FAIL probe crashed — ' + (e && e.stack || e));
  } finally {
    try { if (browser) await browser.close(); } catch (_) {}
    try { if (harness) harness.kill(); } catch (_) {}
  }
  console.log('\n  ' + passed + ' passed, ' + failures.length + ' failed');
  if (failures.length) { failures.forEach((f) => console.log('   - ' + f)); process.exit(1); }
})();
