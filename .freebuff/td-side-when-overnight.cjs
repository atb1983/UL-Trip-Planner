'use strict';
/**
 * .freebuff/td-side-when-overnight.cjs — the 2026-09-18 designer batch,
 * measured in the REAL built app (public/, headless Chromium via e2e/harness.mjs).
 *
 * The request had ten parts; this harness proves the eight that only a browser
 * can settle:
 *   1. `#td-canvas-offline` is the LAST card of `#td-canvas-side`, after the
 *      map card;
 *   2. `#td-side-collapse-btn` is justified RIGHT (pinned to the column's
 *      outer edge, not floating mid-column);
 *   3. the WHEN duration chips carry 🌙 OVERNIGHT immediately before ⛺ 2-Day;
 *   4. pressing it stores a FRACTIONAL duration that ends at the NEXT day's
 *      SUNRISE (checked against the canonical sun calculator), and only that
 *      chip reads pressed;
 *   5. the recommended start/return pills NAME the day (“tomorrow HH:MM”, or
 *      the short date when it is further out) — never a countdown — and a
 *      quick same-day trip carries no day word at all;
 *   6. `#td-env-loc-row` states the place and no cache copy/tint;
 *   7. the Trip Map Preview card has no 💾 cache button;
 *   8. an applied route draws its CALCULATED geometry, not a straight line
 *      between its stops.
 *
 * Run: node .freebuff/td-side-when-overnight.cjs   (exit 0 = all checks pass)
 */
const { spawn } = require('child_process');
const path = require('path');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..');
const PORT = 4923;
const MADRID = { name: 'Madrid', lat: 38.9733, lon: -3.9198 };

async function launchAny() {
  // The bundled Playwright browser lives in the user cache on this machine; the
  // channels below are only fallbacks (no system Chrome is installed here).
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

/* ── The readings, taken from the live DOM ─────────────────────────── */
const READ_SIDE = () => {
  // The column is class-addressed (`.td-canvas-side`); it carries no id.
  const aside = document.querySelector('.td-canvas-side');
  if (!aside) return { aside: false };
  const kids = Array.prototype.slice.call(aside.children);
  const ids = kids.map((k) => k.id || ('.' + String(k.className).split(/\s+/)[0]));
  const btn = document.getElementById('td-side-collapse-btn');
  const aRect = aside.getBoundingClientRect();
  const bRect = btn ? btn.getBoundingClientRect() : null;
  return {
    aside: true,
    childIds: ids,
    lastId: kids.length ? (kids[kids.length - 1].id || null) : null,
    offlineAt: ids.indexOf('td-canvas-offline'),
    mapAt: ids.indexOf('td-canvas-map-card'),
    hasOffline: !!document.getElementById('td-canvas-offline'),
    btnFound: !!btn,
    btnRightGap: bRect ? Math.round(aRect.right - bRect.right) : null,
    btnCenterRight: bRect ? (bRect.left + bRect.width / 2) > (aRect.left + aRect.width / 2) : null,
    btnTopGap: bRect ? Math.round(bRect.top - aRect.top) : null,
    asideWidth: Math.round(aRect.width),
  };
};

const READ_WHEN = () => {
  const canvas = document.getElementById('shell-canvas');
  const chips = Array.prototype.slice.call(
    canvas.querySelectorAll('.td-when-chip[data-duration-days]'));
  const keys = chips.map((c) => c.getAttribute('data-duration-days'));
  const moon = canvas.querySelector('.td-when-chip[data-duration-days="overnight"]');
  const two = canvas.querySelector('.td-when-chip[data-duration-days="2"]');
  return {
    keys,
    moonBefore2: !!(moon && two && keys.indexOf('overnight') + 1 === keys.indexOf('2')),
    moonLabel: moon ? String(moon.textContent || '').replace(/\s+/g, ' ').trim() : null,
    moonI18n: moon ? moon.getAttribute('data-i18n') : null,
    // The dictionary entry behind it (window.i18nDict holds the {en,es} pair).
    dictLabel: (function () {
      var v = (window.i18nDict || {})['designer.when.duration.overnight'];
      if (!v) return null;
      return (typeof v === 'string') ? v : (v.en || null);
    })(),
  };
};

const CLICK_OVERNIGHT = () => {
  const canvas = document.getElementById('shell-canvas');
  const moon = canvas.querySelector('.td-when-chip[data-duration-days="overnight"]');
  if (!moon) return { clicked: false };
  // Seed a known start so the sunrise anchor is deterministic.
  const st = window.__tripDesignerState;
  const start = new Date();
  start.setDate(start.getDate() + 7);
  start.setHours(18, 30, 0, 0);
  st.startDate = window.tdFormatDateToISO(start);
  moon.click();
  const after = window.__tripDesignerState;
  const clock = (d) => String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
  // The trip's REAL end is the canonical overnight anchor (the stored length
  // is that span rounded to 2 dp, so it must agree with it — not replace it).
  const exactEnd = window.tdOvernightEndDate(start);
  const nextDay = new Date(start.getFullYear(), start.getMonth(), start.getDate() + 1);
  const sun = window.tdComputeSunTimes(nextDay);
  const sunClock = (sun && typeof sun.sunrise === 'number')
    ? String(Math.floor(sun.sunrise / 60)).padStart(2, '0') + ':'
      + String(Math.round(sun.sunrise % 60)).padStart(2, '0')
    : null;
  const pressed = Array.prototype.slice.call(
    canvas.querySelectorAll('.td-when-chip[data-duration-days][aria-pressed="true"]'))
    .map((c) => c.getAttribute('data-duration-days'));
  return {
    clicked: true,
    source: after.durationSource,
    days: after.durationDays,
    helperDays: window.tdOvernightDays(after),
    spanDays: Math.round(((exactEnd.getTime() - start.getTime()) / 86400000) * 100) / 100,
    endClock: clock(exactEnd),
    sunriseClock: sunClock,
    endOnNextCalendarDay: exactEnd.getDate() !== start.getDate(),
    pressed,
  };
};

const READ_PILLS = (arg) => {
  const canvas = document.getElementById('shell-canvas');
  const st = window.__tripDesignerState;
  const base = new Date();
  if (arg.startOffsetDays) base.setDate(base.getDate() + arg.startOffsetDays);
  base.setHours(arg.startHour, arg.startMinute, 0, 0);
  st.startDate = window.tdFormatDateToISO(base);
  const days = arg.days;
  st.durationDays = days;
  // The fixture states a plain duration, so the trip's SHAPE must be cleared:
  // leaving an earlier click's 'overnight' source on makes this a different
  // plan, and the overnight readers then (correctly) answer for THAT plan.
  st.durationSource = '';
  window.tdRefreshEnvironmentPreview(canvas, st);
  const txt = (bind) => {
    const el = canvas.querySelector('[data-bind="' + bind + '"]');
    return el ? String(el.textContent || '').trim() : null;
  };
  const actions = canvas.querySelector('#td-env-actions');
  return {
    hidden: actions ? actions.hidden : null,
    depart: txt('env-best-depart'),
    arrive: txt('env-best-arrive'),
  };
};

const READ_LOC_ROW = () => {
  const row = document.querySelector('#td-env-loc-row');
  const text = document.querySelector('[data-bind="env-fresh-text"]');
  return {
    found: !!row,
    className: row ? row.className : null,
    text: text ? String(text.textContent || '').trim() : null,
  };
};

(async () => {
  const harness = await startHarness();
  const browser = await launchAny();
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e.message || e)));

  await page.goto('http://127.0.0.1:' + PORT + '/', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => !!window.TRIPDESIGNER_TEMPLATE, null, { timeout: 40000 });

  // Pin home so the sun calculator + recommended windows have a place.
  await page.evaluate((madrid) => {
    try {
      if (window.globalLocationStore && typeof window.globalLocationStore === 'object') {
        window.globalLocationStore.getHomeLocationFlat = function () { return madrid; };
      } else {
        window.globalLocationStore = { getHomeLocationFlat: function () { return madrid; } };
      }
    } catch (e) { /* the checks below fail loudly instead */ }
  }, MADRID);

  // Mount the designer the way every panel does.
  const ROUTE = {
    id: 'td-geo-verify', name: 'Geometry Verify', activity: 'hiking',
    distance: 25, duration: 7200, transportMode: 'walk',
    waypoints: [{ name: 'A', lat: 40.0, lon: -3.0 }, { name: 'B', lat: 40.2, lon: -3.2 }],
    routeFeature: {
      type: 'Feature',
      geometry: {
        type: 'LineString',
        // A real routed line (5 vertices) — a straight-line preview would
        // draw exactly 2.
        coordinates: [[-3.0, 40.0], [-3.05, 40.04], [-3.1, 40.09], [-3.15, 40.15], [-3.2, 40.2]],
      },
    },
  };
  await page.waitForFunction(() => !!document.getElementById('shell-canvas'), null, { timeout: 30000 });
  const mountInfo = await page.evaluate((route) => {
    const canvas = document.getElementById('shell-canvas');
    document.querySelectorAll('.shared-modal-overlay').forEach((el) => el.remove());
    const info = {
      canvas: !!canvas,
      mountFn: typeof window.globalMountTripDesignerView,
      routeCard: typeof (window.TripMapPreviewCard || {}).TEMPLATE !== 'undefined',
      error: null,
    };
    try {
      if (canvas && typeof window.globalMountTripDesignerView === 'function') {
        window.globalMountTripDesignerView(canvas, { route });
      }
    } catch (e) { info.error = String((e && e.message) || e); }
    info.viewMounted = document.querySelectorAll('.tripdesigner-view').length;
    info.offlineCard = !!document.getElementById('td-canvas-offline');
    info.aside = !!document.getElementById('td-canvas-side');
    return info;
  }, ROUTE);
  console.log('MOUNT    ' + JSON.stringify(mountInfo));
  await page.waitForSelector('#td-canvas-offline', { timeout: 20000 }).catch(() => {});
  await page.waitForTimeout(1500);

  const side = await page.evaluate(READ_SIDE);
  const when = await page.evaluate(READ_WHEN);
  const click = await page.evaluate(CLICK_OVERNIGHT);
  await page.waitForTimeout(400);
  const pillsMulti = await page.evaluate(READ_PILLS, { days: 2, startOffsetDays: 1, startHour: 8, startMinute: 0 });
  const pillsQuick = await page.evaluate(READ_PILLS, { days: 0.1, startOffsetDays: 0, startHour: 7, startMinute: 10 });
  const locRow = await page.evaluate(READ_LOC_ROW);
  const mapCard = await page.evaluate(() => {
    const card = document.getElementById('td-canvas-map-card');
    if (!card) return { card: false };
    const svgLine = card.querySelector('#td-canvas-map-route-line');
    const pts = svgLine ? String(svgLine.getAttribute('points') || '').trim() : '';
    const leafletPaths = Array.prototype.slice.call(
      card.querySelectorAll('.leaflet-overlay-pane path, .leaflet-overlay-pane svg path'));
    const segs = leafletPaths.map((p) => (String(p.getAttribute('d') || '').match(/[ML]/g) || []).length);
    return {
      card: true,
      hasCacheBtn: !!card.querySelector('[data-bind="canvas-map-cache"]'),
      cacheWordsInHtml: card.innerHTML.indexOf('canvas-map-cache') !== -1,
      svgPointCount: pts ? pts.split(/\s+/).filter(Boolean).length : 0,
      svgVisible: !!(svgLine && !svgLine.closest('[hidden]')),
      leafletPaths: leafletPaths.length,
      leafletMaxSegments: segs.length ? Math.max.apply(null, segs) : 0,
    };
  });

  const checks = [];
  const ok = (name, pass, detail) => { checks.push({ name, pass: !!pass, detail: detail === undefined ? '' : String(detail) }); };
  const DAY_RE = /^(tomorrow|[A-Z][a-z]{2} \d{1,2}) \d{2}:\d{2}$/;
  const TIME_RE = /^\d{2}:\d{2}$/;
  const dayPrefix = (s) => String(s || '').replace(/\s*\d{1,2}:\d{2}.*$/, '');

  // ── 1. Offline card closes the column ─────────────────────────────
  ok('side: #td-canvas-side mounted', side.aside);
  ok('side: #td-canvas-offline is the LAST card', side.hasOffline && side.lastId === 'td-canvas-offline',
    'last=' + side.lastId + ' order=' + JSON.stringify(side.childIds));
  ok('side: it comes after the map card', side.mapAt > -1 && side.offlineAt > side.mapAt,
    'map@' + side.mapAt + ' offline@' + side.offlineAt);

  // ── 2. Collapse button justified right ────────────────────────────
  ok('collapse btn: exists', side.btnFound);
  ok('collapse btn: pinned to the column\'s right edge',
    side.btnRightGap !== null && Math.abs(side.btnRightGap) <= 24, 'gap=' + side.btnRightGap + 'px');
  ok('collapse btn: sits in the right half of the column', side.btnCenterRight === true);
  ok('collapse btn: pinned to the column top', side.btnTopGap !== null && Math.abs(side.btnTopGap) <= 4,
    'topGap=' + side.btnTopGap + 'px');

  // ── 3. Overnight chip, before 2-Day ───────────────────────────────
  ok('WHEN: duration chips present', when.keys.length >= 5, when.keys.join(','));
  ok('WHEN: 🌙 overnight sits immediately before ⛺ 2-Day', when.moonBefore2, when.keys.join(','));
  // The rendered label must BE the dictionary's value (the ES half is pinned
  // by js/i18n-dict.tests.js + TripDesignerView.tests.js, which read both
  // dictionaries in source).
  ok('WHEN: its label is the dictionary value, not hardcoded markup',
    when.moonLabel !== null && when.dictLabel === when.moonLabel && /Overnight/.test(when.moonLabel),
    'rendered="' + when.moonLabel + '" dict="' + when.dictLabel + '"');

  // ── 4. Overnight behaviour: back at tomorrow's sunrise ────────────
  ok('overnight click: state.durationSource = "overnight"', click.source === 'overnight', click.source);
  ok('overnight click: only the 🌙 chip reads pressed',
    click.pressed && click.pressed.length === 1 && click.pressed[0] === 'overnight',
    (click.pressed || []).join(','));
  ok('overnight click: length matches the shared helper',
    click.days === click.helperDays, click.days + ' vs helper ' + click.helperDays);
  ok('overnight click: a fractional day (a night out, not a 24h block)',
    click.days > 0.1 && click.days < 1.2, String(click.days));
  ok('overnight click: the trip ENDS at the next day\'s sunrise',
    click.endOnNextCalendarDay && click.endClock === click.sunriseClock,
    'end ' + click.endClock + ' vs sunrise ' + click.sunriseClock);
  ok('overnight click: the stored length is that same span (2 dp)',
    Math.abs(click.spanDays - click.days) <= 0.01,
    'stored ' + click.days + ' vs span ' + click.spanDays);

  // ── 5. Recommended pills name the day ────────────────────────────
  ok('pills: visible for a planned trip', pillsMulti.hidden === false, 'hidden=' + pillsMulti.hidden);
  ok('pills: a 2-day trip\'s return NAMES its day', DAY_RE.test(pillsMulti.arrive || ''), pillsMulti.arrive);
  ok('pills: ...and never a countdown', !/in \d+ days?/.test(pillsMulti.arrive || ''), pillsMulti.arrive);
  ok('pills: the depart value is a bare clock time or a named day',
    TIME_RE.test(pillsMulti.depart || '') || DAY_RE.test(pillsMulti.depart || ''),
    String(pillsMulti.depart));
  ok('pills: a quick trip returns on the SAME day it departs',
    DAY_RE.test(pillsQuick.arrive || '') === false && TIME_RE.test(pillsQuick.arrive || '')
      && dayPrefix(pillsQuick.arrive) === dayPrefix(pillsQuick.depart),
    pillsQuick.depart + ' -> ' + pillsQuick.arrive);

  // ── 6. Location bar: place only, no cache copy ────────────────────
  ok('loc row: present', locRow.found);
  ok('loc row: carries no cache-state tint',
    !!locRow.className && !/\b(cached|stale)\b/.test(locRow.className), locRow.className);
  ok('loc row: says the place, not a cache age',
    !!locRow.text && !/Cached|Updated/i.test(locRow.text), locRow.text);

  // ── 7/8. Map preview: no cache button, real geometry ──────────────
  ok('map card: no 💾 cache button', mapCard.card && !mapCard.hasCacheBtn && !mapCard.cacheWordsInHtml);
  ok('map card: drew the CALCULATED line, not a straight one',
    mapCard.svgPointCount > 2 || mapCard.leafletMaxSegments > 2,
    'svgPoints=' + mapCard.svgPointCount + ' leafletPaths=' + mapCard.leafletPaths
      + ' maxSegs=' + mapCard.leafletMaxSegments);

  const failed = checks.filter((c) => !c.pass);
  console.log('SIDE     ' + JSON.stringify(side));
  console.log('WHEN     ' + JSON.stringify(when));
  console.log('CLICK    ' + JSON.stringify(click));
  console.log('PILLS-M  ' + JSON.stringify(pillsMulti));
  console.log('PILLS-Q  ' + JSON.stringify(pillsQuick));
  console.log('LOCROW   ' + JSON.stringify(locRow));
  console.log('MAPCARD  ' + JSON.stringify(mapCard));
  checks.forEach((c) => console.log((c.pass ? '  ✓ ' : '  ✗ ') + c.name + (c.detail ? '  [' + c.detail + ']' : '')));
  console.log('\n' + (checks.length - failed.length) + '/' + checks.length + ' checks passed'
    + (failed.length ? ' — FAILED: ' + failed.map((f) => f.name).join('; ') : ''));
  if (errors.length) console.log('PAGE ERRORS ' + JSON.stringify(errors.slice(0, 4)));
  await page.screenshot({ path: path.join(ROOT, '.freebuff/td-side-when-overnight.png'), fullPage: false });
  await browser.close();
  harness.kill();
  process.exit(failed.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
