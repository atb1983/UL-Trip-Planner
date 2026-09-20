'use strict';
/**
 * .freebuff/trip-length.cjs — the ONE trip-length vocabulary, on the REAL
 * built app (user request: "do not say 1.06d … we need a better format").
 *
 * A draft stores a fraction of a day, so every surface that states the length
 * used to print the stored number: the designer's summary row read
 * "1.06d · 🌙 Overnight" for an overnight whose sunrise landed 25h out, the
 * trip-preview sentence read "for 1.06 days", the save toast read "0.1d", and
 * the chip row read "1.06d". This probe drives each plan SHAPE through the
 * When chips and reads the three surfaces that state the length:
 *
 *   (a) no surface prints a fractional day count any more;
 *   (b) below a day: whole hours;
 *   (c) a day and above: whole days, singular/plural right;
 *   (d) the type label that already COUNTS the length drops the tail
 *       ('Day Trip', '2-Day Trip') — the row never says the length twice;
 *   (e) the shapes that carry no length (Quick / overnight) keep the tail,
 *       so the row still has one number;
 *   (f) overnight is a SHAPE: its stored fraction must not be read as "Quick";
 *   (g) no page errors.
 *
 * Run: node .freebuff/trip-length.cjs
 */
const { spawn } = require('child_process');
const path = require('path');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..');
const PORT = 4996;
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
  if (!window.__tlMounted && typeof window.globalMountTripDesignerView === 'function') {
    window.globalMountTripDesignerView(canvas, { locale: 'en' });
    window.__tlMounted = true;
  }
  return canvas;
};

/** Every surface that states the trip's length, read from the built DOM. */
const READ = () => {
  const canvas = document.getElementById('shell-canvas');
  const txt = (sel) => {
    const el = canvas.querySelector(sel);
    return el ? (el.textContent || '').trim() : null;
  };
  return {
    days: window.__tripDesignerState ? window.__tripDesignerState.durationDays : null,
    source: window.__tripDesignerState ? window.__tripDesignerState.durationSource : null,
    // The summary row's own duration value (data-bind, not a class handle).
    summary: txt('[data-bind="insp-sum-duration"]'),
    // The trip-preview sentence's duration segment.
    preview: txt('#trip-preview [data-field="duration"]'),
    previewAll: txt('#trip-preview'),
    // The WHEN hot line lives under the duration slider, which this boot does
    // not render (the advanced row is collapsed) — the pill's type chip is the
    // WHEN readout that IS on screen, and it is asserted above.
    pill: txt('#td-range-val'),
  };
};

/** Any fractional day count anywhere in the surfaces that state the length. */
function fractionalDays(s) {
  return !!s && /(^|[^0-9.])\d+\.\d+\s*d\b/i.test(s);
}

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

  // The When card mounts COLLAPSED on this boot, so expand it through its own
  // header first — the chips are only real controls once the section is open.
  await page.evaluate(() => {
    const sec = document.getElementById('shell-canvas').querySelector('#td-sec-when');
    if (sec && sec.classList.contains('collapsed')) {
      const hdr = sec.querySelector('.sec-h');
      if (hdr) hdr.click();
    }
  });
  await page.waitForTimeout(700);

  const pick = async (key) => {
    const clicked = await page.evaluate((k) => {
      const chip = document.getElementById('shell-canvas')
        .querySelector('.td-when-chip[data-duration-days="' + k + '"]');
      if (!chip) return false;
      chip.click();
      return true;
    }, key);
    await page.waitForTimeout(700);
    return clicked;
  };

  // ── (1) OVERNIGHT: the reported case — 14h, never "1.06d" ────────────────
  ok('the 🌙 overnight When chip is present', await pick('overnight'));
  const ov = await page.evaluate(READ);
  console.log('  note overnight: ' + JSON.stringify(ov));
  ok('overnight: no fractional day count in the summary row',
    !fractionalDays(ov.summary), String(ov.summary));
  ok('overnight: the summary row states whole hours (' + ov.summary + ')',
    /^\d+h · 🌙 Overnight$/.test(String(ov.summary)), String(ov.summary));
  ok('overnight: the trip-preview sentence prints no fraction',
    !fractionalDays(ov.previewAll), String(ov.previewAll));
  ok('overnight: the pill states the 🌙 shape, not "Quick Trip"',
    String(ov.pill).indexOf('Overnight') !== -1 && String(ov.pill).indexOf('Quick') === -1,
    String(ov.pill));
  ok('overnight: the range pill states hours, not a fraction',
    !fractionalDays(ov.pill), String(ov.pill));

  // ── (2) QUICK (0.1d = 2.4h) → whole hours ───────────────────────────────
  ok('the ⚡ Quick chip is present', await pick('0.1'));
  const q = await page.evaluate(READ);
  console.log('  note quick: ' + JSON.stringify(q));
  ok('quick: the summary row reads whole hours (' + q.summary + ')',
    /^\d+h · Quick Trip$/.test(String(q.summary)), String(q.summary));
  ok('quick: …and the hour is the rounded one (2h for 0.1d)',
    /^2h /.test(String(q.summary)), String(q.summary));

  // ── (3) DAY TRIP (1d) → 'Day Trip' ALONE (label already counts) ─────────
  ok('the 🥾 Day chip is present', await pick('1'));
  const d1 = await page.evaluate(READ);
  console.log('  note day: ' + JSON.stringify(d1));
  ok('day: the row says the label only — no repeated length (' + d1.summary + ')',
    d1.summary === 'Day Trip', String(d1.summary));
  ok('day: no "1 days" / "1 day" repetition', String(d1.summary).indexOf('1 day') === -1,
    String(d1.summary));
  ok('day: the trip-preview sentence states one whole day',
    String(d1.preview) === '1 day', String(d1.preview));

  // ── (4) 2-DAY → '2-Day Trip' alone, plural kept where it is stated ──────
  ok('the ⛺ 2-Day chip is present', await pick('2'));
  const d2 = await page.evaluate(READ);
  console.log('  note 2day: ' + JSON.stringify(d2));
  ok('2-day: the row says the label only (' + d2.summary + ')',
    d2.summary === '2-Day Trip', String(d2.summary));
  ok('2-day: the trip-preview sentence states whole days, plural',
    String(d2.preview) === '2 days', String(d2.preview));
  ok('2-day: the range pill states whole days, not a fraction',
    !fractionalDays(d2.pill), String(d2.pill));
  ok('no surface prints a fractional day count in ANY state above',
    !fractionalDays([ov.summary, ov.previewAll, q.summary, d1.summary, d2.summary, d2.pill].join(' | ')),
    [ov.summary, q.summary, d1.summary, d2.summary].join(' | '));

  await page.screenshot({ path: path.join(ROOT, '.freebuff', 'trip-length.png') });

  // ── (5) The ONE formatter is the source of those strings ────────────────
  const direct = await page.evaluate(() => {
    const f = (window.TripSummaryChips && window.TripSummaryChips.formatDuration) || null;
    if (!f) return null;
    return [f(0.1), f(0.5), f(1), f(1.06), f(2), f(2.24), f(4), f(0), f(null)];
  });
  ok('TripSummaryChips.formatDuration is the shell-visible formatter', !!direct, JSON.stringify(direct));
  if (direct) {
    ok('  · 0.1d → 2h', direct[0] === '2h', String(direct[0]));
    ok('  · 0.5d → 12h', direct[1] === '12h', String(direct[1]));
    ok('  · 1d → 1 day', direct[2] === '1 day', String(direct[2]));
    ok('  · 1.06d → 1 day (the reported bug)', direct[3] === '1 day', String(direct[3]));
    ok('  · 2d → 2 days', direct[4] === '2 days', String(direct[4]));
    ok('  · 2.24d → 2 days', direct[5] === '2 days', String(direct[5]));
    ok('  · 4d → 4 days', direct[6] === '4 days', String(direct[6]));
    ok('  · 0 / null state nothing (never "0h")', direct[7] === '' && direct[8] === '',
      JSON.stringify([direct[7], direct[8]]));
  }

  ok('no page errors during the flow', errors.length === 0, errors.join(' | '));

  await browser.close();
  harness.kill();
  console.log('\n' + passed + '/' + (passed + failures.length) + ' checks passed');
  if (failures.length) { failures.forEach((f) => console.log('  FAILED: ' + f)); process.exit(1); }
})().catch((e) => { console.error(e); process.exit(1); });
