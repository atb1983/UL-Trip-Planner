/**
 * The Conditions card's TRIP scope on a NON-OVERNIGHT trip.
 *
 * User report: "if we click on TRIP we should show the min and max temperature
 * for the trip window. We do this when we have multiple days, but we don't show
 * it when the trip is a non-overnight trip. I change the start day and the temp
 * remains the same (it shows the now)."
 *
 * Two defects, both measured here: the window range was gated on a stored
 * duration under a day, which excluded a DAY trip entirely (it fell through to
 * the live current reading), and the summary read the payload's days[0] — which
 * is TODAY, not the trip's first day — so a trip starting later than today was
 * summarised from the wrong dates.
 *
 * The weather payload is injected through the app's own seam
 * (window.__tdLastWeatherData), dated the way the WeatherService dates it:
 * dt = now + i days.
 */
import { test, expect } from '@playwright/test';

const LIVE_READING = 21; // the "now" value the bug printed instead of a range

/** Drives the card from the browser context; every value it needs is inline. */
const SET_TRIP = ({ durationDays, startOffsetDays, nowScope }) => {
  const dayMs = 86400000;
  const pad = (n) => String(n).padStart(2, '0');
  const st = window.__tripDesignerState;
  const canvas = document.getElementById('shell-canvas');
  // Payload day 0 = today AT THE CURRENT HOUR, exactly as the WeatherService
  // stamps it (dt = current.dt + i * 86400) — not a synthetic midnight.
  const nowDt = Math.floor(Date.now() / 1000);
  const midnight = new Date();
  midnight.setHours(0, 0, 0, 0);
  const m0 = midnight.getTime();
  const HOURS = [9, 10, 11, 15];
  const TEMPS = [[12, 15, 19, 30], [2, 5, 9, 25], [21, 24, 30, 34]];
  const LOW = [8, 1, 20];
  const HIGH = [28, 12, 34];
  const dayOf = (i) => {
    const dayMid = m0 + i * dayMs;
    return {
      dt: nowDt + i * 86400,
      actualLow: LOW[i],
      actualHigh: HIGH[i],
      hourly: HOURS.map((h, k) => ({
        time: pad(h) + ':00',
        dt: Math.floor((dayMid + h * 3600000) / 1000),
        slot: { temp: TEMPS[i][k], rain: 0, wind: 5, condition: 'Clear' },
      })),
    };
  };
  window.__tdLastWeatherData = { temp: 21, days: [dayOf(0), dayOf(1), dayOf(2)] };

  const start = new Date();
  start.setHours(9, 0, 0, 0);
  const startMs = start.getTime() + startOffsetDays * dayMs;
  const isoAt = (ms) => {
    const d = new Date(ms);
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate())
      + 'T' + pad(d.getHours()) + ':' + pad(d.getMinutes());
  };
  st.origin = 'Mock City';
  st.durationSource = '';
  st.startDate = isoAt(startMs);
  st.durationDays = durationDays;
  window.__tdForecastOrigin = undefined;
  window._tdEnvPreviewNow = !!nowScope;
  window._tdEnvPreviewDay = null;
  window.tdRefreshEnvironmentPreview(canvas, st);

  const card = canvas.querySelector('[data-bind="env-temp-now"]');
  const end = window.tdTripEndDate(st);
  return {
    startDate: st.startDate,
    calendarDays: window.tdEnvCalendarDayCount(st),
    tripEnd: end ? isoAt(end.getTime()) : null,
    temp: card ? String(card.textContent) : null,
    scopeDay: window.tdEnvPreviewDayIndex(st),
    isNow: window.tdEnvPreviewIsNow(st),
  };
};

async function openDesigner(page) {
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  await page.evaluate(() => {
    if (window.globalShellMode && typeof window.globalShellMode.set === 'function') {
      window.globalShellMode.set('designing');
    }
  });
  await page.waitForSelector('#tripdesigner-view', { timeout: 20_000 });
  await page.waitForTimeout(600);
}

test('a DAY trip (durationDays 1, non-overnight) states its own window range', async ({ page }) => {
  await openDesigner(page);
  const r = await page.evaluate(SET_TRIP, { durationDays: 1, startOffsetDays: 0 });

  // Precondition, stated so the test cannot drift into another shape: one
  // calendar day, ending its own evening — a non-overnight trip.
  expect(r.calendarDays, 'precondition: one calendar day').toBe(1);
  expect(r.tripEnd.slice(0, 10), 'precondition: the window ends the same day').toBe(r.startDate.slice(0, 10));

  // In-window hours are 12/15/19/30 °C; the day's own 8/28 extremes and the
  // live reading are NOT the window's range.
  expect(r.temp, 'the window range, not the live current reading').toBe('12–30°C');
  expect(r.temp).not.toBe(LIVE_READING + '°C');
});

test('changing the start day moves the range (the reported "stays the same")', async ({ page }) => {
  await openDesigner(page);
  const today = await page.evaluate(SET_TRIP, { durationDays: 1, startOffsetDays: 0 });
  const tomorrow = await page.evaluate(SET_TRIP, { durationDays: 1, startOffsetDays: 1 });

  expect(today.temp).toBe('12–30°C');
  expect(tomorrow.temp, "tomorrow's own window, not day 0's hours").toBe('2–25°C');
  expect(tomorrow.temp).not.toBe(today.temp);

  // A 2h quick loop reads its own 09:00 → 11:24 window (the 15:00 slot is out).
  const quickToday = await page.evaluate(SET_TRIP, { durationDays: 0.1, startOffsetDays: 0 });
  const quickTomorrow = await page.evaluate(SET_TRIP, { durationDays: 0.1, startOffsetDays: 1 });
  expect(quickToday.temp).toBe('12–19°C');
  expect(quickTomorrow.temp).toBe('2–9°C');

  // A 2-day trip starting tomorrow spans tomorrow + the day after (1–34), not
  // today + tomorrow (1–28).
  const twoDay = await page.evaluate(SET_TRIP, { durationDays: 2, startOffsetDays: 1 });
  expect(twoDay.calendarDays).toBe(2);
  expect(twoDay.temp).toBe('1–34°C');
});

/**
 * A window the payload's hourly list does not reach.
 *
 * A day trip has no multi-day summary (tdEnvWindowAggregate refuses it), so its
 * TRIP range comes from the window's own hourly blocks. A payload whose hourly
 * list STARTS AT THE CURRENT HOUR — what a live forecast looks like for a
 * window that already opened — has no block inside a 09:00 → 18:24 window, so
 * BOTH aggregates came back empty and the card printed the live current
 * reading under the TRIP chip: the two chips read the same number, in the one
 * place whose job is to say which reading is on screen (user report: "the now
 * and trip window are currently showing the same data").
 *
 * The day the trip occupies is the reading left, and it is the rule a
 * multi-day trip already follows: the day band's cold→warm.
 */
const SET_TRIP_WITHOUT_WINDOW_HOURS = ({ nowScope }) => {
  const dayMs = 86400000;
  const pad = (n) => String(n).padStart(2, '0');
  const st = window.__tripDesignerState;
  const canvas = document.getElementById('shell-canvas');
  const midnight = new Date();
  midnight.setHours(0, 0, 0, 0);
  const m0 = midnight.getTime();
  // Hourly blocks AFTER the 09:00 → 18:24 day window: the payload describes the
  // day (band 8/28) but not one hour the trip occupies.
  const hourly = [20, 21, 22].map((h) => ({
    time: pad(h) + ':00',
    dt: Math.floor((m0 + h * 3600000) / 1000),
    slot: { temp: 25, rain: 0, wind: 5, condition: 'Clear' },
  }));
  window.__tdLastWeatherData = {
    temp: 21,
    days: [{ dt: Math.floor(m0 / 1000), actualLow: 8, actualHigh: 28, hourly }],
  };
  const isoAt = (ms) => {
    const d = new Date(ms);
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate())
      + 'T' + pad(d.getHours()) + ':' + pad(d.getMinutes());
  };
  st.origin = 'Mock City';
  st.durationSource = '';
  st.startDate = isoAt(m0 + 9 * 3600000);
  st.durationDays = 1;
  window.__tdForecastOrigin = undefined;
  window._tdEnvPreviewNow = !!nowScope;
  window._tdEnvPreviewDay = null;
  window.tdRefreshEnvironmentPreview(canvas, st);
  const el = canvas.querySelector('[data-bind="env-temp-now"]');
  return { temp: el ? String(el.textContent) : null, isNow: window.tdEnvPreviewIsNow(st) };
};

test('a day trip whose payload misses the window still states the day band, not the live reading', async ({ page }) => {
  await openDesigner(page);
  const trip = await page.evaluate(SET_TRIP_WITHOUT_WINDOW_HOURS, { nowScope: false });
  const now = await page.evaluate(SET_TRIP_WITHOUT_WINDOW_HOURS, { nowScope: true });

  expect(trip.isNow, 'precondition: the TRIP scope').toBe(false);
  expect(now.isNow, 'precondition: the NOW scope').toBe(true);
  expect(trip.temp, "the day the window occupies, cold→warm").toBe('8–28°C');
  expect(now.temp, 'NOW is the live current reading, one value').toBe('21°C');
  expect(trip.temp, 'the two chips must not print the same reading').not.toBe(now.temp);
});

test('the NOW scope keeps a single current reading (a current observation has no min/max)', async ({ page }) => {
  await openDesigner(page);
  const r = await page.evaluate(SET_TRIP, { durationDays: 1, startOffsetDays: 0, nowScope: true });
  expect(r.isNow, 'precondition: the card is on the NOW scope').toBe(true);
  // The exact figure comes from the payload's `current` block (a real payload
  // carries one; the designer unit group covers that source). What this card
  // must never do is dress a moment as a range, on a trip whose TRIP scope
  // states one.
  expect(r.temp, 'NOW is one reading, never a lo–hi range').toMatch(/^-?\d+°C$/);
  expect(r.temp).not.toContain('–');
  expect(r.temp, 'and it is not the window range').not.toBe('12–30°C');
});
