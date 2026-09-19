'use strict';
/**
 * .freebuff/td-overnight-diag.cjs — why does the 🌙 Overnight chip show a
 * SAME-DAY trip range (start Sep 19 07:46 → end Sep 19 19:47) in the served
 * app? Prints state + pill + Conditions range for several sequences so the
 * failing path is named rather than guessed.
 *
 * Run: node .freebuff/td-overnight-diag.cjs
 */
const { spawn } = require('child_process');
const path = require('path');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..');
const PORT = 4937;
const MADRID = { name: 'Madrid', lat: 38.9733, lon: -3.9198 };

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

/** One sequence: set a start, optionally click a chip, wait, read. */
const RUN = (arg) => {
  const canvas = document.getElementById('shell-canvas');
  document.querySelectorAll('.shared-modal-overlay').forEach((el) => el.remove());
  if (typeof window.globalMountTripDesignerView === 'function') {
    window.globalMountTripDesignerView(canvas, { locale: 'en' });
  }
  const st = window.__tripDesignerState;
  const start = new Date();
  start.setDate(start.getDate() + arg.offsetDays);
  start.setHours(arg.hour, arg.minute, 0, 0);
  window.tdSetStartSegment(canvas, '');
  st.startDate = window.tdFormatDateToISO(start);
  st.startSource = '';
  if (arg.daysBefore) {
    window.tdSetDuration(canvas, arg.daysBefore, '');
  }
  window.tdRefreshWhenSummary(canvas);

  const click = (sel) => {
    const el = canvas.querySelector(sel);
    if (el) el.click();
    return !!el;
  };
  const clickedOvernight = arg.clickOvernight ? click('.td-when-chip[data-duration-days="overnight"]') : false;
  return {
    label: arg.label,
    clickedOvernight: clickedOvernight,
    andThen: arg.andThen || null,
  };
};

const READ = () => {
  const canvas = document.getElementById('shell-canvas');
  const st = window.__tripDesignerState;
  const txt = (sel) => {
    const el = canvas.querySelector(sel);
    return el ? String(el.textContent).replace(/\s+/g, ' ').trim() : null;
  };
  const pressedDur = [];
  canvas.querySelectorAll('.td-when-chip[data-duration-days]').forEach((c) => {
    if (c.getAttribute('aria-pressed') === 'true') pressedDur.push(c.getAttribute('data-duration-days'));
  });
  const pressedStart = [];
  canvas.querySelectorAll('.td-when-chip[data-start-segment]').forEach((c) => {
    if (c.getAttribute('aria-pressed') === 'true') pressedStart.push(c.getAttribute('data-start-segment'));
  });
  const end = (typeof window.tdTripEndDate === 'function') ? window.tdTripEndDate(st) : null;
  return {
    startDate: st.startDate,
    durationDays: st.durationDays,
    durationSource: st.durationSource,
    pressedDur: pressedDur,
    pressedStart: pressedStart,
    endFromRule: end ? String(end) : null,
    rangeStart: txt('[data-bind="env-range-start-day"]') + ' ' + txt('[data-bind="env-range-start-time"]'),
    rangeEnd: txt('[data-bind="env-range-end-day"]') + ' ' + txt('[data-bind="env-range-end-time"]'),
    rangeHidden: (() => { const el = canvas.querySelector('.td-env-range'); return el ? !!el.hidden : null; })(),
    pill: txt('#td-range-val'),
  };
};

(async () => {
  const harness = await startHarness();
  const browser = await launchAny();
  const page = await browser.newPage({ viewport: { width: 1440, height: 1100 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e.message || e)));
  page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text().slice(0, 160)); });

  await page.goto('http://127.0.0.1:' + PORT + '/', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => !!window.TRIPDESIGNER_TEMPLATE, null, { timeout: 40000 });
  await page.evaluate((madrid) => {
    try {
      if (window.globalLocationStore && typeof window.globalLocationStore === 'object') {
        window.globalLocationStore.getHomeLocationFlat = function () { return madrid; };
      } else {
        window.globalLocationStore = { getHomeLocationFlat: function () { return madrid; } };
      }
    } catch (e) { /* readings fail loudly instead */ }
  }, MADRID);
  await page.waitForFunction(() => !!document.getElementById('shell-canvas'), null, { timeout: 30000 });

  const scenarios = [
    { label: 'A. morning start, click 🌙', offsetDays: 0, hour: 7, minute: 46, clickOvernight: true },
    { label: 'B. evening start, click 🌙', offsetDays: 0, hour: 18, minute: 30, clickOvernight: true },
    { label: 'C. morning start, no click (day shape)', offsetDays: 0, hour: 7, minute: 46, clickOvernight: false },
    { label: 'D. 1-day first, then click 🌙', offsetDays: 0, hour: 7, minute: 46, daysBefore: 1, clickOvernight: true },
    { label: 'E. click 🌙 then TOMORROW start', offsetDays: 0, hour: 7, minute: 46, clickOvernight: true, andThen: 'tomorrow' },
  ];
  for (const s of scenarios) {
    await page.evaluate(RUN, s);
    await page.waitForTimeout(1500);
    if (s.andThen === 'tomorrow') {
      await page.evaluate(() => {
        const canvas = document.getElementById('shell-canvas');
        const chip = canvas.querySelector('.td-when-chip[data-start-segment="tomorrow"]');
        if (chip) chip.click();
      });
      await page.waitForTimeout(1500);
    }
    const out = await page.evaluate(READ);
    console.log('\n' + s.label + '\n' + JSON.stringify(out, null, 2));
  }

  if (errors.length) console.log('\nPAGE ERRORS ' + JSON.stringify(errors.slice(0, 6), null, 2));
  await browser.close();
  harness.kill();
})().catch((e) => { console.error(e); process.exit(1); });
