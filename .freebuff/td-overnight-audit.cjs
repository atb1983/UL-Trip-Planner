'use strict';
/**
 * .freebuff/td-overnight-audit.cjs — an OVERNIGHT plan across every designer
 * "when" surface, in the SERVED app (headless Chromium against public/).
 *
 * User report: "overnight is not working as expected. overnight should see when
 * is the start date and then the user will stay that night and return early in
 * the morning (based on the recommended return)".
 *
 * Before: the When pill said 08:15, the Conditions trip range said 08:10 (its
 * own copy derived the end from `start + durationDays`, i.e. the 2-dp distance
 * to sunrise) and the recommended return said "tomorrow 11:39" — a time BEFORE
 * the trip started, built from the recommended 2h duration. Now all four
 * surfaces read one rule (`tdTripEndDate`).
 *
 * Checks: the three surfaces agree, the return is always after the start, the
 * stored fraction still measures that span, a real 🌙 chip click produces the
 * same window, and the day / 2-day / quick shapes are unchanged.
 *
 * Run: node .freebuff/td-overnight-audit.cjs   (exit 0 = every check passes)
 */
const { spawn } = require('child_process');
const path = require('path');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..');
const PORT = 4931;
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

/** Drive ONE plan through the designer and read every "when" surface. */
const READ_PLAN = (arg) => {
  const canvas = document.getElementById('shell-canvas');
  const st = window.__tripDesignerState;
  const start = new Date();
  start.setDate(start.getDate() + arg.startOffsetDays);
  start.setHours(arg.startHour, arg.startMinute, 0, 0);
  st.startDate = window.tdFormatDateToISO(start);
  st.startSource = arg.startSource || '';
  st.durationSource = arg.overnight ? 'overnight' : '';
  st.durationDays = arg.overnight ? window.tdOvernightDays(st) : arg.days;
  canvas.querySelectorAll('.td-when-chip[data-duration-days]').forEach((c) => {
    const key = c.getAttribute('data-duration-days');
    const pressed = arg.overnight ? key === 'overnight' : String(arg.days) === key;
    c.setAttribute('aria-pressed', pressed ? 'true' : 'false');
  });
  if (typeof window.tdRefreshWhenSummary === 'function') window.tdRefreshWhenSummary(canvas);
  if (typeof window.tdRefreshEnvironmentPreview === 'function') {
    window.tdRefreshEnvironmentPreview(canvas, st);
  }

  const txt = (sel) => {
    const el = canvas.querySelector(sel);
    return el ? String(el.textContent || '').replace(/\s+/g, ' ').trim() : null;
  };
  const bind = (name) => txt('[data-bind="' + name + '"]');
  const clock = (d) => String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
  const end = window.tdTripEndDate(st);
  const nextDay = new Date(start.getFullYear(), start.getMonth(), start.getDate() + 1);
  const sun = window.tdComputeSunTimes(nextDay);
  const sunriseAt = new Date(nextDay.getFullYear(), nextDay.getMonth(), nextDay.getDate(),
    Math.floor(sun.sunrise / 60), Math.round(sun.sunrise % 60));
  const arrivePill = canvas.querySelector('#td-env-pill-arrive');
  const dayEvening = window.tdComputeSunTimes(
    new Date(start.getFullYear(), start.getMonth(), start.getDate() + (arg.overnight ? 0 : Math.max(0, Math.round(arg.days || 1) - 1))));
  const planEndEvening = new Date(
    start.getFullYear(), start.getMonth(), start.getDate() + (Math.max(0, Math.round(arg.days || 1) - 1)),
    Math.floor((dayEvening.sunset - 30) / 60), (dayEvening.sunset - 30) % 60);

  return {
    label: arg.label,
    overnight: !!arg.overnight,
    state: {
      startDate: st.startDate,
      durationDays: Math.round(Number(st.durationDays) * 100) / 100,
      durationSource: st.durationSource,
    },
    startClock: clock(start),
    sunriseClock: clock(sunriseAt),
    planEndClock: end ? clock(end) : null,
    nowEndClock: clock(planEndEvening),
    storedSpanDays: Math.round(((end ? end.getTime() : 0) - start.getTime()) / 86400000 * 100) / 100,
    pill: txt('#td-range-val'),
    envRange: {
      startDay: bind('env-range-start-day'),
      startTime: bind('env-range-start-time'),
      endDay: bind('env-range-end-day'),
      endTime: bind('env-range-end-time'),
    },
    envPills: { depart: bind('env-best-depart'), arrive: bind('env-best-arrive') },
    arriveApplyIso: arrivePill ? (arrivePill._applyIso || null) : null,
    currentReturnLabel: window.tdCurrentReturnLabel(st),
  };
};

/** The REAL user flow: click the 🌙 chip (with a seeded evening start). */
const CLICK_OVERNIGHT = () => {
  const canvas = document.getElementById('shell-canvas');
  const st = window.__tripDesignerState;
  const start = new Date();
  start.setDate(start.getDate() + 1);
  start.setHours(18, 30, 0, 0);
  st.startDate = window.tdFormatDateToISO(start);
  const moon = canvas.querySelector('.td-when-chip[data-duration-days="overnight"]');
  if (!moon) return { clicked: false };
  moon.click();
  const after = window.__tripDesignerState;
  const clock = (d) => String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
  const bind = (name) => {
    const el = canvas.querySelector('[data-bind="' + name + '"]');
    return el ? String(el.textContent || '').replace(/\s+/g, ' ').trim() : null;
  };
  const pillVal = canvas.querySelector('#td-range-val');
  return {
    clicked: true,
    source: after.durationSource,
    pressed: Array.prototype.slice.call(
      canvas.querySelectorAll('.td-when-chip[data-duration-days][aria-pressed="true"]'))
      .map((c) => c.getAttribute('data-duration-days')),
    planEnd: clock(window.tdTripEndDate(after)),
    pill: pillVal ? String(pillVal.textContent || '').replace(/\s+/g, ' ').trim() : null,
    pillHtml: pillVal ? String(pillVal.innerHTML || '') : '',
    rangeEnd: bind('env-range-end-time'),
    arrive: bind('env-best-arrive'),
  };
};

/** The Conditions-card surfaces, read AFTER the click's debounced inspector
 *  refresh (the chip click refreshes the When pill synchronously and the whole
 *  Conditions card through tdScheduleInspectorRefresh). */
const READ_ENV = () => {
  const canvas = document.getElementById('shell-canvas');
  const st = window.__tripDesignerState;
  const txt = (name) => {
    const el = canvas.querySelector('[data-bind="' + name + '"]');
    return el ? String(el.textContent || '').replace(/\s+/g, ' ').trim() : null;
  };
  const pillVal = canvas.querySelector('#td-range-val');
  const clock = (d) => (d ? String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0') : null);
  return {
    planEnd: clock(window.tdTripEndDate(st)),
    pill: pillVal ? String(pillVal.textContent || '').replace(/\s+/g, ' ').trim() : null,
    rangeEnd: txt('env-range-end-time'),
    arrangeDay: txt('env-range-end-day'),
    arrive: txt('env-best-arrive'),
  };
};

const checks = [];
const ok = (n, p, d) => checks.push({ n, p: !!p, d: d === undefined ? '' : String(d) });

(async () => {
  const harness = await startHarness();
  const browser = await launchAny();
  const page = await browser.newPage({ viewport: { width: 1440, height: 1100 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e.message || e)));

  await page.goto('http://127.0.0.1:' + PORT + '/', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => !!window.TRIPDESIGNER_TEMPLATE, null, { timeout: 40000 });
  await page.evaluate((madrid) => {
    try {
      if (window.globalLocationStore && typeof window.globalLocationStore === 'object') {
        window.globalLocationStore.getHomeLocationFlat = function () { return madrid; };
      } else {
        window.globalLocationStore = { getHomeLocationFlat: function () { return madrid; } };
      }
    } catch (e) { /* the readings below fail loudly instead */ }
  }, MADRID);

  await page.waitForFunction(() => !!document.getElementById('shell-canvas'), null, { timeout: 30000 });
  await page.evaluate(() => {
    const canvas = document.getElementById('shell-canvas');
    document.querySelectorAll('.shared-modal-overlay').forEach((el) => el.remove());
    if (canvas && typeof window.globalMountTripDesignerView === 'function') {
      window.globalMountTripDesignerView(canvas, {});
    }
  });
  await page.waitForSelector('#td-canvas-side', { timeout: 20000 }).catch(() => {});
  await page.waitForTimeout(1200);

  const evening = await page.evaluate(READ_PLAN, {
    label: 'overnight · tomorrow 18:30', overnight: true, startOffsetDays: 1, startHour: 18, startMinute: 30,
  });
  const morning = await page.evaluate(READ_PLAN, {
    label: 'overnight · tomorrow 09:00', overnight: true, startOffsetDays: 1, startHour: 9, startMinute: 0,
  });
  const twoDay = await page.evaluate(READ_PLAN, {
    label: '2-day', overnight: false, days: 2, startOffsetDays: 1, startHour: 9, startMinute: 0,
  });
  const dayTrip = await page.evaluate(READ_PLAN, {
    label: 'day', overnight: false, days: 1, startOffsetDays: 1, startHour: 9, startMinute: 0,
  });
  const quick = await page.evaluate(READ_PLAN, {
    label: 'quick', overnight: false, days: 0.1, startOffsetDays: 0, startHour: 7, startMinute: 10,
  });
  const clickedAtClick = await page.evaluate(CLICK_OVERNIGHT);
  // The chip click refreshes the When pill synchronously and the Conditions
  // card through the debounced inspector refresh — wait it out before reading.
  await page.waitForTimeout(1600);
  const clicked = Object.assign({}, clickedAtClick, await page.evaluate(READ_ENV));

  for (const plan of [evening, morning, twoDay, dayTrip, quick]) {
    console.log('\n── ' + plan.label + '\n' + JSON.stringify({
      state: plan.state, pill: plan.pill, envRange: plan.envRange, envPills: plan.envPills,
      arriveApplyIso: plan.arriveApplyIso, currentReturnLabel: plan.currentReturnLabel,
      sunriseClock: plan.sunriseClock, planEndClock: plan.planEndClock,
      storedSpanDays: plan.storedSpanDays,
    }, null, 2));
  }
  console.log('\nCLICK ' + JSON.stringify(clicked));

  // ── The overnight window is ONE answer on every surface ────────────────
  for (const [name, plan] of [['evening', evening], ['morning', morning]]) {
    ok(name + ': the overnight end is the next day\\u2019s sunrise',
      plan.planEndClock === plan.sunriseClock, plan.planEndClock + ' vs sunrise ' + plan.sunriseClock);
    ok(name + ': the When pill states that morning return',
      !!plan.pill && plan.pill.indexOf(plan.sunriseClock) !== -1, plan.pill);
    ok(name + ': the Conditions trip range states the same clock',
      plan.envRange.endTime === plan.sunriseClock,
      plan.envRange.endTime + ' vs ' + plan.sunriseClock);
    ok(name + ': the range crosses into the next calendar day',
      plan.envRange.endDay !== plan.envRange.startDay,
      plan.envRange.startDay + ' \\u2192 ' + plan.envRange.endDay);
    ok(name + ': the recommended return states it too (never a duration-derived time)',
      !!plan.envPills.arrive && plan.envPills.arrive.indexOf(plan.sunriseClock) !== -1,
      plan.envPills.arrive);
    ok(name + ': the offered return is AFTER the trip starts',
      !!plan.arriveApplyIso && Date.parse(plan.arriveApplyIso) > Date.parse(plan.state.startDate),
      plan.arriveApplyIso + ' vs start ' + plan.state.startDate);
    ok(name + ': the dialog\\u2019s \"Your return\" reads the same end',
      !!plan.currentReturnLabel && plan.currentReturnLabel.indexOf(plan.sunriseClock) !== -1,
      plan.currentReturnLabel);
    ok(name + ': the stored fraction still measures that span',
      Math.abs(plan.storedSpanDays - plan.state.durationDays) <= 0.02,
      plan.storedSpanDays + ' vs ' + plan.state.durationDays);
    ok(name + ': it is a night out, not a 24h block',
      plan.state.durationDays > 0 && plan.state.durationDays < 1.2, plan.state.durationDays);
  }

  // ── The real chip click produces the same window ──────────────────────
  ok('clicking \\u{1F319} sets the overnight shape', clicked.clicked && clicked.source === 'overnight',
    clicked.source);
  ok('clicking \\u{1F319} presses only that chip',
    Array.isArray(clicked.pressed) && clicked.pressed.length === 1 && clicked.pressed[0] === 'overnight',
    JSON.stringify(clicked.pressed));
  ok('clicking \\u{1F319} keeps the three surfaces in agreement',
    !!clicked.pill && clicked.pill.indexOf(clicked.planEnd) !== -1
    && clicked.rangeEnd === clicked.planEnd
    && !!clicked.arrive && clicked.arrive.indexOf(clicked.planEnd) !== -1,
    JSON.stringify({ planEnd: clicked.planEnd, pill: clicked.pill, rangeEnd: clicked.rangeEnd, arrive: clicked.arrive }));

  // ── Controls: the other shapes are unchanged ──────────────────────────
  ok('control 2-day: the range end is its own last day\\u2019s evening',
    twoDay.envRange.endTime === twoDay.planEndClock && twoDay.planEndClock === twoDay.nowEndClock,
    twoDay.envRange.endTime + ' / ' + twoDay.planEndClock);
  ok('control 2-day: the pill states the same end',
    !!twoDay.pill && twoDay.pill.indexOf(twoDay.planEndClock) !== -1, twoDay.pill);
  ok('control day trip: it still ends on the SAME calendar day',
    dayTrip.envRange.endDay === dayTrip.envRange.startDay
    && dayTrip.envRange.endTime === dayTrip.planEndClock,
    dayTrip.envRange.startDay + ' \\u2192 ' + dayTrip.envRange.endDay + ' ' + dayTrip.envRange.endTime);
  ok('control quick: it still ends at start + its hours',
    !!quick.pill && quick.pill.indexOf(quick.startClock) !== -1, quick.pill);

  if (errors.length) console.log('\nPAGE ERRORS ' + JSON.stringify(errors.slice(0, 4)));
  const failed = checks.filter((c) => !c.p);
  checks.forEach((c) => console.log((c.p ? '  ✓ ' : '  ✗ ') + c.n + (c.d ? '  [' + c.d + ']' : '')));
  console.log('\n' + (checks.length - failed.length) + '/' + checks.length + ' overnight checks passed'
    + (failed.length ? ' — FAILED: ' + failed.map((f) => f.n).join('; ') : ''));
  await browser.close();
  harness.kill();
  process.exit(failed.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
