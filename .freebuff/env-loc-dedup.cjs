'use strict';
/**
 * .freebuff/env-loc-dedup.cjs — the Conditions card's merged location bar says
 * each thing ONCE, proven in the SERVED app.
 *
 * User request: "can we remove duplications here?" — the card showed the
 * selected place three times over: the status line named it, the pressed chip
 * named it again one row below, and the origin chip read "🏠 Home — My
 * Location" (the role word beside a label that IS the role word). It also
 * stored every chip's label a second time as an aria-label.
 *
 * Run: node .freebuff/env-loc-dedup.cjs
 */
const { spawn } = require('child_process');
const path = require('path');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..');
const PORT = 4946;
const SHOT = '/tmp/env-loc-dedup.png';

let passed = 0;
const failures = [];
function ok(label, cond, detail) {
  if (cond) { passed++; console.log('  ok   ' + label); }
  else { failures.push(label + (detail ? ' — ' + detail : '')); console.log('  FAIL ' + label + (detail ? ' — ' + detail : '')); }
}

async function launchAny() {
  const tries = [{}, { channel: 'msedge' }, { channel: 'chrome' }];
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

const READ = () => {
  const canvas = document.getElementById('shell-canvas');
  if (typeof window.globalMountTripDesignerView === 'function') {
    window.globalMountTripDesignerView(canvas, { locale: 'en' });
  }
  const st = window.__tripDesignerState;
  const card = canvas.querySelector('#td-canvas-env') || canvas;
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const d = new Date(today.getTime());
  const iso = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0')
    + '-' + String(d.getDate()).padStart(2, '0') + 'T06:00';
  const locKey = (() => {
    const p = window.tdResolveForecastLocation(st);
    return (typeof p === 'string') ? String(p).trim().toLowerCase()
      : (p ? (String(p.lat) + ',' + String(p.lon)).toLowerCase() : '');
  })();

  const snap = (name) => {
    window.tdRefreshEnvironmentPreview(canvas, st);
    const row = card.querySelector('#td-env-loc-row');
    const line = card.querySelector('[data-bind="env-fresh-text"]');
    const wrap = card.querySelector('#td-env-loc-chips');
    const inner = card.querySelector('.td-env-loc-row-inner');
    const refresh = card.querySelector('#td-env-refresh-btn');
    const chips = wrap ? Array.prototype.slice.call(wrap.querySelectorAll('button')) : [];
    const texts = chips.map((c) => String(c.textContent).replace(/\s+/g, ' ').trim());
    return {
      name: name,
      rowHidden: row ? row.hidden : null,
      line: line ? String(line.textContent).replace(/\s+/g, ' ').trim() : null,
      chipsHidden: wrap ? wrap.hidden : null,
      innerHidden: inner ? inner.hidden : null,
      chips: chips.map((c) => ({
        text: String(c.textContent).replace(/\s+/g, ' ').trim(),
        key: c.getAttribute('data-loc-key'),
        pressed: c.getAttribute('aria-pressed'),
        aria: c.getAttribute('aria-label'),
      })),
      texts: texts,
      // Every visible string in the bar, for the "said once" check.
      visible: (line ? [String(line.textContent).replace(/\s+/g, ' ').trim()] : []).concat(
        chips.filter((c) => c.getBoundingClientRect().height > 0).map(
          (c) => String(c.textContent).replace(/\s+/g, ' ').trim())),
      chipsVisible: chips.filter((c) => c.getBoundingClientRect().height > 0).length,
      chipsRow: new Set(chips.filter((c) => c.getBoundingClientRect().height > 0)
        .map((c) => Math.round(c.getBoundingClientRect().top))).size,
      refreshVisible: !!(refresh && refresh.getBoundingClientRect().height > 0),
    };
  };

  st.origin = 'My Location';
  st.originName = 'My Location';
  st.originLat = 38.9838; st.originLon = -3.9305;
  st.destination = ''; st.destinationName = '';
  st.destinations = [];
  st.startDate = iso;
  st.envForecastLoc = 'origin';
  // LIVE mode (a key is what makes the ↻ refresh control real).
  try { window.localStorage.setItem('td_api_keys', JSON.stringify({ openweather: 'test-key' })); } catch (_) {}
  window.__tdLastWeatherData = { temp: 20, wind: 9, _fetchedAt: Date.now() - 60000 };
  window.__tdForecastOrigin = locKey;
  window.__tdForecastFetchTime = Date.now();

  const out = {};
  out.single = snap('single');
  st.destination = 'madrid';
  st.destinationName = 'madrid';
  out.choice = snap('choice');
  st.envForecastLoc = 'destination';
  out.choiceDest = snap('choiceDest');
  // A live payload booked for ANOTHER place → the honest "no forecast" state.
  window.__tdForecastOrigin = 'some-other-place';
  out.noForecast = snap('noForecast');
  st.envForecastLoc = 'origin';
  st.destination = ''; st.destinationName = '';
  out.backToSingle = snap('backToSingle');
  return out;
};

const dupes = (list) => {
  const seen = {};
  const out = [];
  list.forEach((v) => { if (seen[v]) out.push(v); seen[v] = true; });
  return out;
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

  const out = await page.evaluate(READ);
  console.log('\n' + JSON.stringify(out, null, 2));

  // ── (a) ONE location: the line names it, because nothing else can ────────
  ok('single location: no chip row (a choice row of one is chrome)',
    out.single.chipsHidden === true && out.single.innerHidden === true && out.single.chipsVisible === 0,
    JSON.stringify([out.single.chipsHidden, out.single.innerHidden, out.single.chipsVisible]));
  ok('single location: the status line names the place',
    /My Location/.test(out.single.line) && out.single.line !== 'Forecast location', out.single.line);
  ok('single location: the bar (and its refresh) stays visible',
    out.single.rowHidden === false && out.single.refreshVisible === true,
    JSON.stringify([out.single.rowHidden, out.single.refreshVisible]));

  // ── (b) A choice: the pressed chip owns the place, the line is the caption ─
  ok('a choice exists: two chips, one row',
    out.choice.chipsVisible === 2 && out.choice.chipsRow === 1,
    JSON.stringify([out.choice.chipsVisible, out.choice.chipsRow]));
  ok('a choice exists: the line carries the row caption, not a second place',
    out.choice.line === 'Forecast location', out.choice.line);
  ok('a choice exists: the place is stated once — by the pressed chip',
    out.choice.chips.filter((c) => c.pressed === 'true').length === 1
      && /My Location/.test(out.choice.chips.filter((c) => c.pressed === 'true')[0].text),
    JSON.stringify(out.choice.chips));
  ok('no visible string in the bar is said twice',
    dupes(out.choice.visible).length === 0, JSON.stringify(out.choice.visible));

  // ── (c) ONE name per chip ────────────────────────────────────────────────
  const originChip = out.choice.chips.filter((c) => c.key === 'origin')[0];
  ok('generic origin: one name, not "Home — My Location"',
    !!originChip && originChip.text === '🏠 My Location', originChip && originChip.text);
  ok('no chip duplicates its label into an aria-label',
    out.choice.chips.every((c) => !c.aria), JSON.stringify(out.choice.chips.map((c) => c.aria)));
  ok('the destination chip still names role + place (both add something)',
    out.choice.chips.some((c) => /Destination/.test(c.text) && /madrid/.test(c.text)),
    JSON.stringify(out.choice.texts));

  // ── (d) Moving the selection moves the ONE place statement ───────────────
  // (A payload booked for the ORIGIN cannot cover the destination, so the line
  // is the honest "No forecast yet" here instead of the caption — either way it
  // never names a place, and the pressed chip carries it.)
  ok('destination selected: the line states no place, the pressed chip moves',
    !/road|madrid/i.test(out.choiceDest.line) && out.choiceDest.line !== 'My Location'
      && out.choiceDest.chips.filter((c) => c.pressed === 'true').length === 1
      && out.choiceDest.chips.filter((c) => c.pressed === 'true')[0].key === 'destination',
    JSON.stringify([out.choiceDest.line, out.choiceDest.chips]));

  // ── (e) The status still speaks, and never re-states the place ───────────
  ok('no forecast + a choice: the line is the status/caption, never a place',
    !/madrid/i.test(out.noForecast.line)
      && (out.noForecast.line === 'No forecast yet' || out.noForecast.line === 'Forecast location'),
    out.noForecast.line);

  // ── (f) Back to one location: the line names the place again ─────────────
  ok('destination cleared: the chip row goes and the line names the place',
    out.backToSingle.chipsVisible === 0 && /My Location/.test(out.backToSingle.line),
    JSON.stringify([out.backToSingle.chipsVisible, out.backToSingle.line]));

  await page.screenshot({ path: SHOT });
  console.log('\nscreenshot: ' + SHOT);
  console.log(passed + ' passed, ' + failures.length + ' failed');
  failures.forEach((f) => console.log('  - ' + f));
  if (errors.length) console.log('PAGE ERRORS: ' + JSON.stringify(errors.slice(0, 4)));
  await browser.close();
  harness.kill();
  process.exit(failures.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
