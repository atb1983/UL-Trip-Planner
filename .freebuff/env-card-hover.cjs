'use strict';
/**
 * .freebuff/env-card-hover.cjs — MEASUREMENT probe (read-only).
 *
 * The request: "trip condition's card got some hidden and showing elements
 * depending on where we hover over. can we unify them, I mean. when we hover
 * over the whole card we show all the hidden elements at once. instead of
 * individually".
 *
 * The card used to own THREE separate reveal triggers — the band's secondary
 * line, the wind/rain metrics and the nowcast's second line — each fired by
 * hovering the exact strip that owned it, so the card showed part of its detail
 * depending on where the pointer happened to sit.
 *
 * What is measured, in the real browser against public/:
 *   A  every hover-gated element in the card is HIDDEN at rest;
 *   B  ONE hover anywhere in the card reveals ALL of them (three different
 *      pointer positions — the header, the middle of the body, the bottom edge —
 *      must produce the same verdict, which is what "unified" means);
 *   C  a spot just OUTSIDE the card hides them again (the reveal is the card,
 *      not "once revealed, always");
 *   D  a touch page (`hover: none`) states all of them with no hover at all;
 *   E  nothing REFLOWS on reveal — the elements are opacity/max-height reveals,
 *      so the card's height must not change (the reason the rule is written
 *      this way rather than with `display`).
 *
 * Run: node .freebuff/env-card-hover.cjs
 */
const { spawn } = require('child_process');
const path = require('path');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..');
const PORT = 4966;

let passed = 0;
const failures = [];
function ok(label, cond, detail) {
  if (cond) { passed++; console.log('  ok   ' + label); }
  else { failures.push(label + (detail ? ' — ' + detail : '')); console.log('  FAIL ' + label + (detail ? ' — ' + detail : '')); }
}

async function launchAny() {
  const fs = require('fs');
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

/** Runs IN THE PAGE. A live card with real content in every revealable slot. */
const SETUP = () => {
  const canvas = document.getElementById('shell-canvas');
  if (typeof window.globalMountTripDesignerView === 'function') {
    window.globalMountTripDesignerView(canvas, { locale: 'en' });
  }
  const st = window.__tripDesignerState;
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const iso = today.getFullYear() + '-' + String(today.getMonth() + 1).padStart(2, '0')
    + '-' + String(today.getDate()).padStart(2, '0') + 'T06:00';
  try { window.localStorage.setItem('td_api_keys', JSON.stringify({ openweather: 'test-key' })); } catch (_) {}
  st.origin = 'My Location'; st.originName = 'My Location';
  st.originLat = 38.9838; st.originLon = -3.9305;
  st.destination = 'malagon'; st.destinationName = 'malagon';
  st.startDate = iso;
  st.durationDays = 2;
  st.startTime = '06:30';
  st.endTime = '18:45';
  st.forecastSource = 'live';
  const dayPayload = {
    current: { temp: 18, feels_like: 17, wind: 6, humidity: 50, condition: 'Clear' },
    days: [0, 1].map(function (i) {
      const d = new Date(today.getTime() + i * 86400000);
      return {
        dt: Math.floor(d.setHours(12, 0, 0, 0) / 1000), condition: 'Clear', code: 800,
        actualLow: 12 + i, actualHigh: 24 + i,
        start: { temp: 18, wind: 6, rain: 0, humidity: 50 },
        peak: { temp: 24, wind: 9, rain: 0, humidity: 45 },
        cold: { temp: 12, wind: 4, rain: 0, humidity: 70 },
        hourly: [0, 1, 2].map(function (h) {
          return { dt: Math.floor(d.setHours(h * 6, 0, 0, 0) / 1000), temp: 16 + h, wind: 5, rain: 0, condition: 'Clear' };
        }),
      };
    }),
  };
  const origRpc = window.cachedRpc;
  window.cachedRpc = function (method) {
    if (method === 'getWeatherForecast') return Promise.resolve(dayPayload);
    if (method === 'getCurrentWeather') return Promise.resolve({ temp: 18, wind: 6, location: 'Malagon' });
    return origRpc.apply(this, arguments);
  };
  window.tdRefreshEnvironmentPreview(canvas, st);
  return 'seeded';
};

/**
 * Runs IN THE PAGE. Every hover-gated element the card owns, and whether it is
 * currently disclosed. Read as a whole so the verdict is "is ALL of it shown",
 * not "did one of them change" — one element reacting used to read as a pass.
 */
const REVEAL_STATE = () => {
  const card = document.querySelector('#td-canvas-env');
  if (!card) return { error: 'no card' };
  const read = (el) => {
    if (!el) return null;
    const cs = window.getComputedStyle(el);
    const r = el.getBoundingClientRect();
    return {
      opacity: Math.round(parseFloat(cs.opacity) * 100) / 100,
      maxHeight: cs.maxHeight === 'none' ? 'none' : cs.maxHeight,
      h: Math.round(r.height * 10) / 10,
      text: String(el.textContent).replace(/\s+/g, ' ').trim().slice(0, 40),
    };
  };
  const more = Array.prototype.slice.call(card.querySelectorAll('.td-env-band-more'));
  const metrics = card.querySelector('.td-env-wx-metrics');
  const nowcast = card.querySelector('.td-nowcast-detail');
  const items = {
    bandMore: more.filter(function (el) { return !el.hidden; }).map(read),
    metrics: read(metrics),
    nowcast: read(nowcast),
  };
  const flat = items.bandMore.concat([items.metrics, items.nowcast].filter(Boolean));
  const shown = flat.filter(function (x) {
    const revealed = (x.opacity >= 0.9) && (x.maxHeight === 'none' || parseFloat(x.maxHeight) > 0);
    return revealed;
  });
  const cardRect = card.getBoundingClientRect();
  return {
    cardH: Math.round(cardRect.height),
    count: flat.length,
    shown: shown.length,
    items: items,
    cardRect: {
      x: Math.round(cardRect.left), y: Math.round(cardRect.top),
      w: Math.round(cardRect.width), h: Math.round(cardRect.height),
    },
  };
};

/** Runs IN THE PAGE. Where a pointer can land inside the card, and what it is. */
const SPOTS = () => {
  const card = document.querySelector('#td-canvas-env');
  const r = card.getBoundingClientRect();
  return [
    { name: 'header', x: r.left + 40, y: r.top + 12 },
    { name: 'middle', x: r.left + r.width / 2, y: r.top + r.height / 2 },
    { name: 'bottom', x: r.left + r.width / 2, y: r.top + r.height - 12 },
    { name: 'outside', x: Math.max(4, r.left - 40), y: r.top + 20 },
  ].map((p) => ({ name: p.name, x: Math.round(p.x), y: Math.round(p.y) }));
};

(async () => {
  let harness = null;
  let browser = null;
  try {
    harness = await startHarness();
    browser = await launchAny();
    const ctx = await browser.newContext({ viewport: { width: 1600, height: 1000 } });
    const page = await ctx.newPage();
    const pageErrors = [];
    page.on('pageerror', (e) => pageErrors.push(String((e && e.message) || e)));
    await page.goto('http://127.0.0.1:' + PORT + '/', { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('#shell-canvas', { timeout: 20000 });
    await page.waitForTimeout(1500);
    await page.evaluate(SETUP);
    await page.waitForTimeout(1200);
    // The harness boots under a full-page overlay that swallows the pointer
    // (same trap as `.freebuff/at-hero-chip-jump.cjs`).
    await page.evaluate(() => {
      document.querySelectorAll('.shared-modal-overlay').forEach((el) => el.remove());
      const card = document.querySelector('#td-canvas-env');
      if (card) card.scrollIntoView({ block: 'center', inline: 'center' });
    });
    await page.waitForTimeout(400);

    // ── A. at rest ──────────────────────────────────────────────────────
    const rest = await page.evaluate(REVEAL_STATE);
    console.log('\n  ── A. at rest ──');
    console.log('  ' + JSON.stringify(rest));
    ok('A1 the card really does own hidden elements (a sweep that finds none cannot '
      + 'prove a unified reveal)', rest.count >= 2, 'count=' + rest.count);
    ok('A2 none of them is disclosed with no pointer on the card',
      rest.shown === 0, 'shown=' + rest.shown + ' of ' + rest.count);

    // ── B. ONE hover anywhere reveals ALL ────────────────────────────────
    console.log('\n  ── B. hovering the card, from three different points ──');
    const spots = await page.evaluate(SPOTS);
    const verdicts = [];
    for (const spot of spots.filter((s) => s.name !== 'outside')) {
      await page.evaluate(() => {
        document.querySelectorAll('.shared-modal-overlay').forEach((el) => el.remove());
      });
      await page.mouse.move(2, 2);
      await page.waitForTimeout(200);
      await page.mouse.move(spot.x, spot.y);
      await page.waitForTimeout(400);
      const s = await page.evaluate(REVEAL_STATE);
      verdicts.push({ spot: spot.name, shown: s.shown, count: s.count, cardH: s.cardH });
      console.log('  ' + spot.name.padEnd(7) + ' → ' + s.shown + '/' + s.count + ' shown'
        + '  items=' + JSON.stringify(s.items.bandMore.map((m) => m.opacity))
        + ' metrics=' + (s.items.metrics ? s.items.metrics.opacity : '-')
        + ' nowcast=' + (s.items.nowcast ? s.items.nowcast.opacity : '-'));
    }
    ok('B1 ONE hover over the card reveals EVERY hidden element, from every point in it',
      verdicts.every((v) => v.count > 0 && v.shown === v.count),
      JSON.stringify(verdicts));
    ok('B2 the three pointer positions agree (the reveal is the CARD, not the strip '
      + 'under the pointer)', new Set(verdicts.map((v) => v.shown + '/' + v.count)).size === 1,
      JSON.stringify(verdicts.map((v) => v.spot + ':' + v.shown + '/' + v.count)));

    // ── C. leaving the card hides them again ────────────────────────────
    const outside = spots.find((s) => s.name === 'outside');
    await page.mouse.move(outside.x, outside.y);
    await page.waitForTimeout(400);
    const off = await page.evaluate(REVEAL_STATE);
    ok('C1 a pointer just outside the card discloses nothing (it is a hover, not a latch)',
      off.shown === 0, 'shown=' + off.shown);

    // ── D. no pointer at all: state everything ──────────────────────────
    const touchCtx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
    const tp = await touchCtx.newPage();
    await tp.goto('http://127.0.0.1:' + PORT + '/', { waitUntil: 'domcontentloaded' });
    await tp.waitForSelector('#shell-canvas', { timeout: 20000 });
    await tp.waitForTimeout(1500);
    await tp.evaluate(SETUP);
    await tp.waitForTimeout(1200);
    await tp.evaluate(() => {
      document.querySelectorAll('.shared-modal-overlay').forEach((el) => el.remove());
    });
    const touch = await tp.evaluate(REVEAL_STATE);
    console.log('\n  ── D. a device with no hover ──\n  ' + JSON.stringify(touch.items));
    ok('D1 a touch device states every one of them instead (a gesture it cannot make '
      + 'is never the only way to read a fact)', touch.count > 0 && touch.shown === touch.count,
      'shown=' + touch.shown + ' of ' + touch.count);
    await touchCtx.close();

    // ── E. nothing reflows ──────────────────────────────────────────────
    const heights = verdicts.map((v) => v.cardH);
    ok('E1 revealing changes no height (opacity / max-height reveals, never display)',
      new Set(heights).size === 1, JSON.stringify(heights));

    if (pageErrors.length) {
      console.log('\n  page errors: ' + JSON.stringify(pageErrors.slice(0, 4)));
      failures.push('page errors: ' + JSON.stringify(pageErrors.slice(0, 2)));
    }
  } finally {
    if (browser) await browser.close();
    if (harness) harness.kill();
  }
  console.log('\n  ' + passed + ' passed, ' + failures.length + ' failed');
  failures.forEach((f) => console.log('  ✗ ' + f));
  process.exitCode = failures.length ? 1 : 0;
})();