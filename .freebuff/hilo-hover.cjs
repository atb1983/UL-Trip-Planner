'use strict';
/**
 * .freebuff/hilo-hover.cjs — the conditions banner's hover-revealed lo/hi pair.
 *
 * User request: "to the left of clear, we need to show the min and max temp if
 * the user hovers over" the `.td-env-wx-banner`.
 *
 * This runs against the BUILT app (real DOM + real CSS, which the unit harness
 * has no engine for) and measures:
 *   • where the pair sits relative to the caption (its left edge must be LEFT
 *     of the caption's) and that it shares the caption's row,
 *   • its computed opacity before / after hovering the BANNER (not the pair),
 *   • that it is `display: none` when the renderer marks it hidden (no pair),
 *   • that a touch context (hover: none) states it without a hover,
 *   • a 1-day trip's pair (the banner states one reading, so the pair is the
 *     reading it is missing) and a 2-day window's pair.
 *
 * Run: node .freebuff/hilo-hover.cjs
 */
const { spawn } = require('child_process');
const path = require('path');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..');
const PORT = 4993;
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

/* Mount the designer and seed a payload. `days` = null means "no days[]". */
const SEED = (days, durationDays) => {
  const canvas = document.getElementById('shell-canvas');
  if (!window.__hiloMounted) {
    window.globalMountTripDesignerView(canvas, { locale: 'en' });
    window.__hiloMounted = true;
  }
  const st = window.__tripDesignerState;
  const todayStart = new Date(); todayStart.setHours(0, 0, 0, 0);
  const t0 = todayStart.getTime();
  const iso = (ms) => {
    const d = new Date(ms);
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0')
      + '-' + String(d.getDate()).padStart(2, '0') + 'T08:00';
  };
  st.origin = 'Mock City';
  st.startDate = iso(t0);
  st.durationDays = durationDays;
  window.__tdForecastOrigin = undefined;
  window.__tdLastWeatherData = days
    ? { temp: 20, wind: 9, _fetchedAt: Date.now() - 60000,
        days: days.map((d, i) => ({ dt: Math.floor((t0 + i * 86400000) / 1000),
          actualLow: d[0], actualHigh: d[1], condition: 'Clear',
          hourly: [{ time: '14:00', dt: Math.floor((t0 + i * 86400000) / 1000),
            slot: { temp: d[1], rain: 0, wind: 9, condition: 'Clear' } }] })) }
    : { temp: 18, wind: 5, _fetchedAt: Date.now() - 60000 };
  window.tdRefreshEnvironmentPreview(canvas, st);
  const chip = canvas.querySelector('[data-bind="env-temp-range"]');
  const cap = canvas.querySelector('[data-bind="env-cond"]');
  const banner = canvas.querySelector('#td-env-wx-banner');
  const cs = chip ? getComputedStyle(chip) : null;
  const chipBox = chip ? chip.getBoundingClientRect() : null;
  const capBox = cap ? cap.getBoundingClientRect() : null;
  return {
    text: chip ? String(chip.textContent) : null,
    hiddenAttr: chip ? chip.getAttribute('hidden') : 'no-chip',
    display: cs ? cs.display : null,
    opacity: cs ? cs.opacity : null,
    temp: String((canvas.querySelector('[data-bind="env-temp-now"]') || {}).textContent || ''),
    chipBox: chipBox ? [Math.round(chipBox.left), Math.round(chipBox.top), Math.round(chipBox.right)] : null,
    capBox: capBox ? [Math.round(capBox.left), Math.round(capBox.top), Math.round(capBox.right)] : null,
    pairLeftOfCaption: !!(chipBox && capBox && chipBox.width > 0 && chipBox.right <= capBox.left + 1),
    sameRow: !!(chipBox && capBox && Math.abs(chipBox.top - capBox.top) < 12),
    bannerVisible: !!(banner && banner.getBoundingClientRect().height > 8),
  };
};
const seedSrc = (days, dur) => '(' + SEED.toString() + ')(' + JSON.stringify(days) + ',' + dur + ')';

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
  // The harness has no backend, so its shared "server error" modal opens and
  // intercepts pointer events. It is not what this probe is about — drop it so
  // a real pointer can reach the banner (its :hover is what we measure).
  const dropModals = () => page.evaluate(() => {
    document.querySelectorAll('.shared-modal-overlay[data-open="true"]').forEach((m) => m.remove());
  });
  await dropModals();

  // ── A 1-day trip: the banner states one reading, the pair is the day's range.
  const one = await page.evaluate(seedSrc([[9, 27]], 1));
  ok('1-day: banner still states the single reading', one.temp === '20°C', 'got ' + one.temp);
  ok('1-day: the pair states the day min/max', one.text === 'Lo 9°C · Hi 27°C', 'got ' + one.text);
  ok('1-day: the pair is not marked hidden', one.hiddenAttr === null, 'hidden=' + one.hiddenAttr);
  ok('1-day: hidden by OPACITY, not display (width reserved)', one.display !== 'none' && one.opacity === '0',
    'display=' + one.display + ' opacity=' + one.opacity);
  ok('1-day: the pair sits LEFT of the caption on the same row',
    one.pairLeftOfCaption && one.sameRow, JSON.stringify([one.chipBox, one.capBox]));

  // ── Hover the BANNER (not the pair) → it reveals. The pointer is moved to the
  // banner's own box, so what we read is the real CSS :hover on the banner.
  await dropModals();
  await page.hover('#td-env-wx-banner');
  await page.waitForTimeout(400);
  const hovered = await page.evaluate(() => {
    const chip = document.querySelector('[data-bind="env-temp-range"]');
    const banner = document.querySelector('#td-env-wx-banner');
    return {
      opacity: getComputedStyle(chip).opacity,
      pointerEvents: getComputedStyle(banner).pointerEvents,
      hoveredBox: banner.matches(':hover'),
    };
  });
  ok('hovering the banner reveals the pair (opacity 0 → 1)',
    hovered.opacity === '1', 'opacity=' + hovered.opacity);
  ok('the banner is what the pointer is over', hovered.hoveredBox === true);
  await page.screenshot({ path: path.join(ROOT, '.freebuff', 'hilo-hover-on.png') });
  await page.mouse.move(5, 5);
  await page.waitForTimeout(400);
  const unhovered = await page.evaluate(
    () => getComputedStyle(document.querySelector('[data-bind="env-temp-range"]')).opacity);
  ok('leaving the banner hides it again', unhovered === '0', 'opacity=' + unhovered);
  await page.screenshot({ path: path.join(ROOT, '.freebuff', 'hilo-hover-off.png') });

  // ── A 2-day trip: the pair follows the window.
  const two = await page.evaluate(seedSrc([[4, 18], [11, 23]], 2));
  ok('2-day: the pair spans the window lo → hi', two.text === 'Lo 4°C · Hi 23°C', 'got ' + two.text);

  // ── A payload with no days[] has no pair: hidden, and [hidden] must win.
  const none = await page.evaluate(seedSrc(null, 1));
  ok('no days[]: the pair is cleared', none.text === '', 'got ' + none.text);
  ok('no days[]: marked hidden', none.hiddenAttr === '', 'hidden=' + none.hiddenAttr);
  ok('no days[]: the [hidden] rule wins (display: none)', none.display === 'none', 'display=' + none.display);
  await dropModals();
  await page.hover('#td-env-wx-banner');
  await page.waitForTimeout(300);
  const stillGone = await page.evaluate(() => {
    const chip = document.querySelector('[data-bind="env-temp-range"]');
    return getComputedStyle(chip).display;
  });
  ok('no days[]: hovering cannot resurrect it', stillGone === 'none', 'display=' + stillGone);

  // ── A flat day (low = high) states nothing — suppressed.
  const flat = await page.evaluate(seedSrc([[20, 20]], 1));
  ok('flat day (low = high): the pair stays hidden', flat.hiddenAttr === '', 'hidden=' + flat.hiddenAttr);

  // ── Touch context: (hover: none) states it instead of hiding it.
  const touchCtx = await browser.newContext({ viewport: { width: 420, height: 900 }, hasTouch: true });
  const touch = await touchCtx.newPage();
  await touch.goto('http://127.0.0.1:' + PORT + '/', { waitUntil: 'domcontentloaded' });
  await touch.waitForFunction(() => !!window.TRIPDESIGNER_TEMPLATE, null, { timeout: 45000 });
  await touch.waitForFunction(() => !!document.getElementById('shell-canvas'), null, { timeout: 30000 });
  await touch.waitForTimeout(600);
  const t1 = await touch.evaluate(seedSrc([[9, 27]], 1));
  const touchOpacity = await touch.evaluate(
    () => getComputedStyle(document.querySelector('[data-bind="env-temp-range"]')).opacity);
  ok('touch (hover: none): the pair is stated without a hover', touchOpacity === '1',
    'opacity=' + touchOpacity + ' text=' + t1.text);
  await touchCtx.close();

  ok('no page errors during the flow', errors.length === 0, errors.join(' | '));

  await browser.close();
  harness.kill();
  console.log('\n' + passed + '/' + (passed + failures.length) + ' checks passed');
  if (failures.length) { failures.forEach((f) => console.log('  FAILED: ' + f)); process.exit(1); }
})().catch((e) => { console.error(e); process.exit(1); });
