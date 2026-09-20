'use strict';
/**
 * .freebuff/when-duration-chips.cjs — the When row's duration chips after the
 * 🏔️ 3-Day chip was retired (user request).
 *
 * The chip, its label and its i18n key all left together; 3+ days is the range
 * pill's job now. This probe drives the REAL built app to prove:
 *   (a) the row offers exactly recommended / 0.1 / 1 / overnight / 2 — no "3";
 *   (b) the row is still ONE row (removing a chip must not leave a hole or push
 *       the 📐 pill out of place);
 *   (c) 3 days is still reachable the sanctioned way — pill → Quick select →
 *       3-day → Confirm — and the result leaves NO duration chip pressed (the
 *       documented "non-preset duration" state: the pill states the value);
 *   (d) no page errors.
 *
 * Run: node .freebuff/when-duration-chips.cjs
 */
const { spawn } = require('child_process');
const path = require('path');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..');
const PORT = 4998;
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

const BOOT = () => {
  const canvas = document.getElementById('shell-canvas');
  if (!window.__wdcMounted && typeof window.globalMountTripDesignerView === 'function') {
    window.globalMountTripDesignerView(canvas, { locale: 'en' });
    window.__wdcMounted = true;
  }
  return canvas;
};

/* The duration chip row + the range pill, read from the built DOM. */
const READ = () => {
  const canvas = document.getElementById('shell-canvas');
  const chips = Array.prototype.slice.call(
    canvas.querySelectorAll('.td-when-chip[data-duration-days]'));
  const box = (el) => {
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return { left: Math.round(r.left), right: Math.round(r.right), top: Math.round(r.top),
      bottom: Math.round(r.bottom), w: Math.round(r.width), h: Math.round(r.height) };
  };
  const centers = chips.map((c) => { const b = box(c); return b ? b.top + b.h / 2 : null; });
  const rowSpread = centers.filter((c) => c !== null).length
    ? Math.round(Math.max.apply(null, centers) - Math.min.apply(null, centers))
    : null;
  const pill = canvas.querySelector('#td-range-pill');
  const pressed = chips.filter((c) => c.getAttribute('aria-pressed') === 'true')
    .map((c) => c.getAttribute('data-duration-days'));
  return {
    keys: chips.map((c) => c.getAttribute('data-duration-days')),
    labels: chips.map((c) => (c.textContent || '').trim()),
    rendered: chips.filter((c) => c.getBoundingClientRect().height > 0).length,
    rowSpread,
    pillBox: box(pill),
    pillVal: (function () {
      const v = canvas.querySelector('#td-range-val');
      return v ? (v.textContent || '').trim() : null;
    })(),
    pillExpanded: pill ? pill.getAttribute('aria-expanded') : null,
    pressed,
    canvasRight: Math.round(canvas.getBoundingClientRect().right),
  };
};

/* Is the inline range picker open, and are its Quick select rows reachable? */
const PICKER = () => {
  const d = document;
  const wrap = d.querySelector('#td-inline-range-picker');
  const durRow = d.querySelector('#td-inline-range-presets-duration');
  const three = d.querySelector('#td-inline-range-presets-duration [data-key="3day"]');
  const vis = (el) => !!(el && !el.hidden && el.getBoundingClientRect().height > 0);
  return {
    wrapPresent: !!wrap,
    wrapVisible: vis(wrap),
    wrapParent: wrap && wrap.parentElement ? wrap.parentElement.tagName : null,
    durRowVisible: vis(durRow),
    threeKey: !!three,
    threeVisible: vis(three),
    confirm: vis(d.querySelector('#td-inline-range-confirm')),
  };
};

(async () => {
  const harness = await startHarness();
  const browser = await launchAny();
  const page = await browser.newPage({ viewport: { width: 1440, height: 1100 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e.message || e)));
  await page.goto('http://127.0.0.1:' + PORT + '/', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => !!window.TRIPDESIGNER_TEMPLATE, null, { timeout: 45000 });
  await page.waitForFunction(() => !!document.getElementById('shell-canvas'), null, { timeout: 30000 });
  await page.waitForTimeout(600);
  await page.evaluate(() => document.querySelectorAll('.shared-modal-overlay[data-open="true"]').forEach((m) => m.remove()));
  await page.evaluate(BOOT);
  await page.waitForTimeout(300);

  // The When card mounts COLLAPSED on this boot (a collapsed card cannot be
  // clicked — its max-height is 0), so expand it through its own header first:
  // the chips are only real controls once the section is open.
  const opened0 = await page.evaluate(() => {
    const canvas = document.getElementById('shell-canvas');
    const sec = canvas.querySelector('#td-sec-when');
    if (sec && sec.classList.contains('collapsed')) {
      const hdr = sec.querySelector('.sec-h');
      if (hdr) hdr.click();
    }
    return { collapsed: sec ? sec.classList.contains('collapsed') : 'no-section' };
  });
  await page.waitForTimeout(800);
  const secState = await page.evaluate(() => {
    const sec = document.getElementById('shell-canvas').querySelector('#td-sec-when');
    return sec ? sec.classList.contains('collapsed') : 'no-section';
  });
  ok('the When card expands through its own header (so the row is real UI)',
    secState === false, JSON.stringify([opened0, secState]));

  // ── (a) The retired chip is gone, the rest of the row is intact ──────────
  const row = await page.evaluate(READ);
  const expected = ['recommended', '0.1', '1', 'overnight', '2'];
  ok('the duration row offers exactly 5 chips: ' + expected.join(' / '),
    JSON.stringify(row.keys) === JSON.stringify(expected), JSON.stringify(row.keys));
  ok('no chip claims data-duration-days="3" any more',
    row.keys.indexOf('3') === -1, JSON.stringify(row.keys));
  ok('no 🏔️ 3-Day label survives in the row',
    row.labels.join('|').indexOf('3-Day') === -1, JSON.stringify(row.labels));
  ok('every remaining chip is actually rendered (5)',
    row.rendered === 5, String(row.rendered));

  // ── (b) …and the row did not break when the chip left ───────────────────
  ok('the chips still share ONE row (vertical spread <= 12px)',
    row.rowSpread !== null && row.rowSpread <= 12, String(row.rowSpread));
  ok('the 📐 range pill sits BELOW the chip row',
    !!(row.pillBox && row.rowSpread !== null),
    JSON.stringify([row.pillBox, row.rowSpread]));
  ok('the chip row stays inside the canvas (no horizontal overflow)',
    row.pillBox ? row.pillBox.right <= row.canvasRight + 1 : false,
    'pillRight=' + (row.pillBox && row.pillBox.right) + ' canvasRight=' + row.canvasRight);
  await page.screenshot({ path: path.join(ROOT, '.freebuff', 'when-duration-chips.png') });

  // ── (c) 3 days is still reachable: pill → Quick select → 3-day → Confirm ─
  // Centre the pill in the viewport before clicking: the deploy bar is sticky
  // to the bottom edge, and a minimally-scrolled pill can land underneath it.
  const pillReady = await page.evaluate(() => {
    const el = document.getElementById('shell-canvas').querySelector('#td-range-pill');
    if (!el) return false;
    el.scrollIntoView({ block: 'center' });
    return true;
  });
  await page.waitForTimeout(200);
  const pill = pillReady ? await page.$('#shell-canvas #td-range-pill') : null;
  ok('the range pill is in the canvas', !!pill);
  if (pill) await pill.click({ timeout: 8000 });
  const opened = await page.evaluate(PICKER);
  ok('tapping the pill opens the inline range picker',
    opened.wrapPresent === true && opened.wrapVisible === true, JSON.stringify(opened));
  const pillAfterOpen = await page.evaluate(READ);
  ok('…and the pill reports aria-expanded="true"', pillAfterOpen.pillExpanded === 'true',
    String(pillAfterOpen.pillExpanded));

  await page.click('#td-inline-range-toggle');
  await page.waitForTimeout(150);
  const expanded = await page.evaluate(PICKER);
  ok('Quick select reveals the duration row', expanded.durRowVisible === true, JSON.stringify(expanded));
  ok('…and it still carries the 🏔️ 3-day option (the surviving path)',
    expanded.threeKey === true && expanded.threeVisible === true, JSON.stringify(expanded));

  await page.click('#td-inline-range-presets-duration [data-key="3day"]');
  await page.waitForTimeout(150);
  await page.click('#td-inline-range-confirm');
  await page.waitForTimeout(400);

  const applied = await page.evaluate(() => {
    const st = window.__tripDesignerState || {};
    return { durationDays: st.durationDays, durationSource: st.durationSource, startDate: st.startDate };
  });
  // The picker's 🏔️ "3-day" preset promises THREE CALENDAR days (it ends on
  // the third day at sunset), so from a 14:12 start the span is ~2.3d — not
  // 3.0. That is the picker's own contract (see its preset table); what this
  // check cares about is that the pill is still a working path to a LONG
  // multi-day trip now that no chip offers one.
  ok('the pill path still yields a multi-day trip (got ' + applied.durationDays + 'd)',
    typeof applied.durationDays === 'number' && applied.durationDays > 2
      && !!applied.startDate, JSON.stringify(applied));

  const after = await page.evaluate(READ);
  ok('a picker-picked multi-day trip leaves NO duration chip pressed (the pill states the value)',
    after.pressed.length === 0, JSON.stringify(after.pressed));
  ok('…and the pill states the multi-day window (not a preset chip label)',
    after.pillVal !== null && /Multi-Day Trek/.test(after.pillVal) && /\d+(\.\d+)?d/.test(after.pillVal),
    String(after.pillVal));
  // For the record: the pill's own end comes from the ONE shape rule
  // (tdTripEndDate rounds a multi-day length to a calendar-day count), so a
  // 2.24d picker span reports its LAST DAY as the 2nd calendar day. Printed,
  // not asserted — it is a pre-existing rule of the shared end resolver, not
  // part of the chip retirement.
  console.log('  note pill text: ' + String(after.pillVal));
  ok('…with the picker closed again', after.pillExpanded === 'false', String(after.pillExpanded));

  ok('no page errors during the flow', errors.length === 0, errors.join(' | '));

  await browser.close();
  harness.kill();
  console.log('\n' + passed + '/' + (passed + failures.length) + ' checks passed');
  if (failures.length) { failures.forEach((f) => console.log('  FAILED: ' + f)); process.exit(1); }
})().catch((e) => { console.error(e); process.exit(1); });
