'use strict';
/**
 * .freebuff/forecast-day-range.cjs — a forecast DAY's hi/lo, driven through the
 * REAL built app (headless Chromium against public/), from a RAW provider
 * payload all the way to the pixels the user reads.
 *
 * User report: "it is not showing the correct high and low for the day" — the
 * Forecast Detail card read `19° / 19°` for today (a 0°-wide range wearing a
 * hi/lo label) on a day whose own blocks run to 34°.
 *
 * The raw payload below is exactly that shape: the reading is 19°, OWM's
 * /weather momentary band says 19/19, and today's own /forecast blocks run
 * 26 → 34 → 18. The probe runs the SHIPPED model on it and then reads the
 * shipped surfaces:
 *
 *   1. the model  — WeatherInteractor._normalize(raw, provider).days[0]
 *   2. Forecast Detail (ForecastFullWidget) — the selected hero's
 *      `.fcf-selected-range` (hi/lo) and the today day-tab's temps
 *   3. the compact Forecast widget card — its today tile (.fc-day-high/low)
 *
 * Run: node .freebuff/forecast-day-range.cjs     (exit 1 on any failure)
 */
const { spawn } = require('child_process');
const path = require('path');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..');
const PORT = 4994;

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

const checks = [];
const ok = (n, p, d) => checks.push({ n, p: !!p, d: d === undefined ? '' : String(d) });

/**
 * Everything happens inside the page: build the RAW payload, run the shipped
 * model, then mount the shipped surfaces on the result.
 */
async function measure(page) {
  return page.evaluate(() => {
    const out = { errors: [] };
    const W = window.WeatherInteractor;
    const P = window.OpenWeatherMapProvider ? new window.OpenWeatherMapProvider() : null;
    out.hasModel = !!W;
    out.hasProvider = !!P;
    if (!W || !P) return out;

    // ── raw payload: midday, reading 19°, momentary 19/19, day blocks 26/34/18
    const DAY = Math.floor(Date.now() / 1000);
    const dayStart = DAY - (DAY % 86400) + 3600;   // 01:00 local-ish, tz 0
    const raw = {
      timezone_offset: 0,
      current: {
        dt: dayStart, name: 'Malagon', id: 1,
        main: { temp: 19, feels_like: 19, temp_min: 19, temp_max: 19, humidity: 45 },
        weather: [{ main: 'Clear' }], wind: { speed: 1.1, deg: 200 }, clouds: { all: 0 },
        sys: { sunrise: dayStart, sunset: dayStart + 60000 },
      },
      forecast: {
        city: { timezone: 0, sunrise: dayStart, sunset: dayStart + 60000 },
        list: [26, 34, 18].map((temp, i) => ({
          dt: dayStart + (i + 1) * 3 * 3600,
          main: { temp, feels_like: temp, temp_min: temp, temp_max: temp, humidity: 40 },
          weather: [{ main: 'Clear' }], wind: { speed: 2, deg: 180 }, clouds: { all: 0 }, pop: 0,
        })),
      },
    };

    let wx = null;
    try { wx = W._normalize(raw, P); } catch (e) { out.errors.push('normalize: ' + e.message); }
    if (!wx || !wx.days || !wx.days[0]) { out.errors.push('no day 0 from the model'); return out; }

    out.model = { hi: wx.days[0].actualHigh, lo: wx.days[0].actualLow };

    // ── Forecast Detail panel (the reported surface)
    try {
      const host = document.createElement('div');
      host.id = 'probe-fcf';
      host.style.cssText = 'position:fixed;left:-9999px;top:0;width:900px;';
      document.body.appendChild(host);
      window.mountForecastFull(host, { weather: wx });
      const txt = (sel) => {
        const el = host.querySelector(sel);
        return el ? String(el.textContent || '').replace(/\s+/g, ' ').trim() : null;
      };
      const range = host.querySelector('.fcf-selected-range');
      out.fcfHero = txt('.fcf-selected-range');
      out.fcfHeroAria = range ? range.getAttribute('aria-label') : null;
      out.fcfHeroHi = txt('.fcf-selected-range .hi');
      out.fcfHeroLo = txt('.fcf-selected-range .lo');
      out.fcfTodayTab = txt('.fcf-day-tab-temps');
      out.fcfNowTemp = txt('.fcf-hero-now-temp');
    } catch (e) { out.errors.push('mountForecastFull: ' + e.message); }

    // ── compact Forecast widget card on the dashboard
    try {
      const host = document.createElement('div');
      host.id = 'probe-fcw';
      host.style.cssText = 'position:fixed;left:-9999px;top:0;width:420px;';
      document.body.appendChild(host);
      window.mountForecastWidget(host, { weather: wx });
      const txt = (sel) => {
        const el = host.querySelector(sel);
        return el ? String(el.textContent || '').replace(/\s+/g, ' ').trim() : null;
      };
      out.cardTodayHigh = txt('[data-bind="fc-high-0"]');
      out.cardTodayLow = txt('[data-bind="fc-low-0"]');
      out.cardHeroRange = txt('.fc-hero-range');
    } catch (e) { out.errors.push('mountForecastWidget: ' + e.message); }

    return out;
  });
}

async function main() {
  const child = await startHarness();
  const browser = await launchAny();
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  const pageErrors = [];
  page.on('pageerror', (e) => pageErrors.push(String(e && e.message)));

  await page.addInitScript(() => {
    try { window.localStorage.setItem('td_weather_demo', 'false'); } catch (e) { /* noop */ }
  });
  await page.goto('http://127.0.0.1:' + PORT + '/index.html', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => !!(window.WeatherInteractor && window.mountForecastFull && window.mountForecastWidget), null, { timeout: 60000 });
  await page.waitForTimeout(1500);

  const m = await measure(page);

  ok('the shipped model is reachable', m.hasModel && m.hasProvider, JSON.stringify({ model: m.hasModel, provider: m.hasProvider }));
  ok('no page errors while measuring', m.errors.length === 0 && pageErrors.length === 0, m.errors.concat(pageErrors).join(' | '));

  // 1. the model — the ONE owner of a day's range
  ok('model day0 high = the blocks\' 34 (not the momentary 19)',
    m.model && m.model.hi === 34, m.model && ('hi=' + m.model.hi));
  ok('model day0 low = the blocks\' 18',
    m.model && m.model.lo === 18, m.model && ('lo=' + m.model.lo));

  // 2. the reported surface — Forecast Detail
  ok('Detail hero high reads 34°', m.fcfHeroHi === '34°', m.fcfHeroHi);
  ok('Detail hero low reads 18°', m.fcfHeroLo === '18°', m.fcfHeroLo);
  ok('Detail hero range is not the now reading twice',
    m.fcfHero !== '19° / 19°', m.fcfHero);
  ok('Detail hero aria names the same pair',
    /High 34 degrees, low 18 degrees/.test(String(m.fcfHeroAria)), m.fcfHeroAria);
  ok('Detail day tab states the same pair',
    /34°/.test(String(m.fcfTodayTab)) && /18°/.test(String(m.fcfTodayTab)), m.fcfTodayTab);
  ok('Detail "Now" cell still reads the live 19°',
    m.fcfNowTemp === '19°', m.fcfNowTemp);

  // 3. the compact card agrees with the surface it opens
  ok('card today tile high reads 34°', m.cardTodayHigh === '34°', m.cardTodayHigh);
  ok('card today tile low reads 18°', m.cardTodayLow === '18°', m.cardTodayLow);
  ok('card hero range agrees', /34°/.test(String(m.cardHeroRange)) && /18°/.test(String(m.cardHeroRange)), m.cardHeroRange);

  console.log(JSON.stringify(m, null, 2));
  let failed = 0;
  for (const c of checks) {
    console.log((c.p ? '  ok   ' : '  FAIL ') + c.n + (c.p ? '' : '   <-- ' + c.d));
    if (!c.p) failed++;
  }
  console.log('\n' + (checks.length - failed) + '/' + checks.length + ' checks passed');

  await browser.close();
  child.kill();
  process.exit(failed ? 1 : 0);
}

main().catch((e) => { console.error(e); process.exit(2); });
