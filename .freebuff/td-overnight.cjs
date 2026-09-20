'use strict';
/**
 * .freebuff/td-overnight.cjs — what an OVERNIGHT plan states, read from the
 * SERVED app: the trip's state, the Conditions card's range, the day strip and
 * the When pill — right after the 🌙 chip click and again after a restore.
 *
 * User report: «I created an overnight trip but here it says
 * [Sep 21 08:00 → Sep 21 19:45] in the day strip [Mon Sep 21, Tue Sep 22] it is
 * correct» — i.e. the range states a same-day end while the strip knows the plan
 * runs into the next day. The overnight SHAPE (durationSource === 'overnight')
 * is what makes the end the next day's sunrise, so this reads that flag at each
 * step instead of guessing where it is lost.
 *
 * Run: node .freebuff/td-overnight.cjs
 */
const { startHarness, launchAny, PORT } = require('./td-area-settle.cjs');

/** Seed a start point/destination/date, then click the 🌙 chip. */
const OVERNIGHT = () => {
  const canvas = document.getElementById('shell-canvas');
  const st = window.__tripDesignerState;
  st.origin = 'Madrid'; st.originName = 'Madrid';
  st.originLat = 40.4168; st.originLon = -3.7038;
  st.destination = 'Yosemite'; st.destinationName = 'Yosemite';
  st.destinationLat = 37.8651; st.destinationLon = -119.5383;
  st.forecastSource = 'live';
  const d = new Date();
  d.setDate(d.getDate() + 2);
  d.setHours(8, 0, 0, 0);
  st.startDate = d.toISOString().slice(0, 16);
  st.durationDays = 0.1;
  st.durationSource = '';
  window.tdRefreshEnvironmentPreview(canvas, st);

  const read = (label) => {
    const range = canvas.querySelector('#td-env-range');
    const bind = (b) => {
      const el = range && range.querySelector('[data-bind="' + b + '"]');
      return el ? String(el.textContent).trim() : null;
    };
    const strip = canvas.querySelector('#td-env-day-strip');
    const dayChips = strip ? [...strip.querySelectorAll('.td-env-day-chip')].map((c) => ({
      scope: c.getAttribute('data-scope'), date: c.getAttribute('data-date'),
      txt: String(c.textContent).replace(/\s+/g, ' ').trim(),
    })) : null;
    const end = (typeof window.tdTripEndDate === 'function') ? window.tdTripEndDate(st) : null;
    const fmt = (dt) => (dt instanceof Date && !isNaN(dt.getTime()))
      ? dt.getFullYear() + '-' + String(dt.getMonth() + 1).padStart(2, '0') + '-' + String(dt.getDate()).padStart(2, '0')
        + ' ' + String(dt.getHours()).padStart(2, '0') + ':' + String(dt.getMinutes()).padStart(2, '0')
      : null;
    const pill = canvas.querySelector('#td-range-val') || canvas.querySelector('.td-when-range');
    return {
      at: label,
      durationSource: st.durationSource,
      durationDays: st.durationDays,
      startDate: st.startDate,
      endFromRule: fmt(end),
      rangeHidden: range ? !!range.hidden : null,
      rangeStart: bind('env-range-start-day') + ' ' + bind('env-range-start-time'),
      rangeEnd: bind('env-range-end-day') + ' ' + bind('env-range-end-time'),
      rangeAria: range && range.getAttribute ? range.getAttribute('aria-label') : null,
      dayChips: dayChips,
      pillText: pill ? String(pill.textContent).replace(/\s+/g, ' ').trim() : null,
    };
  };

  const out = { before: read('before the chip click') };
  const chip = canvas.querySelector('.td-when-chip[data-duration-days="overnight"]');
  out.chipFound = !!chip;
  if (chip) {
    chip.click();
    out.afterChip = read('right after the 🌙 chip click');
  }
  return out;
};

/** The debounced inspector refresh (250ms) — what the card says once it lands. */
const SETTLE = () => new Promise((r) => setTimeout(r, 600)).then(() => {
  const canvas = document.getElementById('shell-canvas');
  const st = window.__tripDesignerState;
  const range = canvas.querySelector('#td-env-range');
  const bind = (b) => {
    const el = range && range.querySelector('[data-bind="' + b + '"]');
    return el ? String(el.textContent).trim() : null;
  };
  const end = (typeof window.tdTripEndDate === 'function') ? window.tdTripEndDate(st) : null;
  const fmt = (dt) => (dt instanceof Date && !isNaN(dt.getTime()))
    ? dt.getFullYear() + '-' + String(dt.getMonth() + 1).padStart(2, '0') + '-' + String(dt.getDate()).padStart(2, '0')
      + ' ' + String(dt.getHours()).padStart(2, '0') + ':' + String(dt.getMinutes()).padStart(2, '0')
    : null;
  return {
    at: 'after the debounced repaint',
    durationSource: st.durationSource,
    durationDays: st.durationDays,
    endFromRule: fmt(end),
    rangeStart: bind('env-range-start-day') + ' ' + bind('env-range-start-time'),
    rangeEnd: bind('env-range-end-day') + ' ' + bind('env-range-end-time'),
  };
}).then((settled) => {
  // A precise start pick (the likely next action after choosing overnight): the
  // stored fraction measures the distance to sunrise, so the shape must survive
  // a start move as well — a lost source renders the same length as a same-day
  // sunset.
  const canvas = document.getElementById('shell-canvas');
  const st = window.__tripDesignerState;
  const d = new Date(st.startDate);
  d.setHours(8, 0, 0, 0);
  if (typeof window.tdApplyStartISO === 'function') {
    window.tdApplyStartISO(canvas, d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0')
      + '-' + String(d.getDate()).padStart(2, '0') + 'T08:00');
  }
  return new Promise((r) => setTimeout(r, 600)).then(() => {
    const range = canvas.querySelector('#td-env-range');
    const bind = (b) => {
      const el = range && range.querySelector('[data-bind="' + b + '"]');
      return el ? String(el.textContent).trim() : null;
    };
    const end = (typeof window.tdTripEndDate === 'function') ? window.tdTripEndDate(st) : null;
    return {
      settled: settled,
      afterStartPick: {
        at: 'after a start pick to 08:00',
        durationSource: st.durationSource,
        durationDays: st.durationDays,
        startDate: st.startDate,
        endFromRule: end instanceof Date && !isNaN(end.getTime())
          ? end.getFullYear() + '-' + String(end.getMonth() + 1).padStart(2, '0') + '-' + String(end.getDate()).padStart(2, '0')
            + ' ' + String(end.getHours()).padStart(2, '0') + ':' + String(end.getMinutes()).padStart(2, '0')
          : null,
        rangeStart: bind('env-range-start-day') + ' ' + bind('env-range-start-time'),
        rangeEnd: bind('env-range-end-day') + ' ' + bind('env-range-end-time'),
      },
    };
  });
});

/**
 * The RESTORE path: the designer autosaves the draft, and a reload restores it
 * through tdRestoreDuration — which must re-apply the overnight SHAPE, or the
 * stored fraction (the distance to sunrise) renders as a same-day sunset.
 */
const RESTORE = () => new Promise((r) => setTimeout(r, 400)).then(() => {
  const canvas = document.getElementById('shell-canvas');
  let draft = null;
  try { draft = JSON.parse(window.localStorage.getItem('td_shell_designer_draft') || 'null'); } catch (_) {}
  const st = window.__tripDesignerState;
  const snap = () => ({
    durationSource: st.durationSource,
    durationDays: st.durationDays,
    startDate: st.startDate,
  });
  const before = snap();
  let error = null;
  try {
    if (typeof window.tdLoadMostRecentDraft === 'function') window.tdLoadMostRecentDraft(canvas);
  } catch (e) { error = String(e && e.message || e); }
  return new Promise((r2) => setTimeout(r2, 600)).then(() => {
    const range = canvas.querySelector('#td-env-range');
    const bind = (b) => {
      const el = range && range.querySelector('[data-bind="' + b + '"]');
      return el ? String(el.textContent).trim() : null;
    };
    return {
      draftDuration: draft ? { durationSource: draft.durationSource, tripType: draft.tripType, durationDays: draft.durationDays } : null,
      beforeRestore: before,
      afterRestore: snap(),
      rangeStart: bind('env-range-start-day') + ' ' + bind('env-range-start-time'),
      rangeEnd: bind('env-range-end-day') + ' ' + bind('env-range-end-time'),
      error: error,
    };
  });
});

if (require.main === module) {
  (async () => {
    const harness = await startHarness();
    const browser = await launchAny();
    const page = await browser.newPage({ viewport: { width: 1440, height: 1100 } });
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e.message || e)));
    await page.goto('http://127.0.0.1:' + PORT + '/', { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => !!window.TRIPDESIGNER_TEMPLATE, null, { timeout: 40000 });
    await page.waitForFunction(() => !!document.getElementById('shell-canvas'), null, { timeout: 30000 });
    await page.evaluate(() => {
      const canvas = document.getElementById('shell-canvas');
      if (typeof window.globalMountTripDesignerView === 'function') {
        window.globalMountTripDesignerView(canvas, { locale: 'en' });
      }
    });
    await page.waitForTimeout(900);
    const res = await page.evaluate(OVERNIGHT);
    console.log(JSON.stringify(res, null, 2));
    const settled = await page.evaluate(SETTLE);
    console.log('\n══ SETTLED (after the 250ms inspector debounce + a start pick)');
    console.log(JSON.stringify(settled, null, 2));
    const restored = await page.evaluate(RESTORE);
    console.log('\n══ RESTORE (reload the saved draft)');
    console.log(JSON.stringify(restored, null, 2));
    console.log('PAGE ERRORS: ' + (errors.length ? errors.join(' | ') : 'none'));
    await browser.close();
    if (harness && typeof harness.kill === 'function') harness.kill();
  })();
}

module.exports = { OVERNIGHT, SETTLE, RESTORE };
