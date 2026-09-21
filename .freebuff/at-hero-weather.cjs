'use strict';
/**
 * .freebuff/at-hero-weather.cjs — the Active Trip hero capsule's hi/lo, driven
 * in the REAL built app (headless Chromium against the built public/ bundle).
 *
 * User report: the hero shows `--°` for the high and `9°` for the low — "here it
 * should show the today's max and min temperatures".
 *
 * Two things are proven here, both on the shipped bundle:
 *   1. The live bridge resolves a trip whose LABEL differs from the PLACE name
 *      ("Waypoint 1" vs "Madrid") — keyed by the trip's own coordinates — and
 *      the payload it fetches is accepted for that trip. Before the fix the
 *      lookup compared only `originName || origin` against the asked label,
 *      found nothing and returned null.
 *   2. The hero states today's real max/min from that payload (peak/cold), and
 *      with NO payload it states `--°` for both — never a made-up temp+4/temp−6.
 *
 * Run: node .freebuff/at-hero-weather.cjs    (exit 0 = all checks pass)
 */
const { spawn } = require('child_process');
const path = require('path');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..');
const PORT = 4964;

const TRIP = {
  origin: 'Waypoint 1',            // the label the user sees
  originName: 'Madrid',            // the place the trip resolved to
  originLat: 40.4, originLon: -3.7,
  tripName: 'Ridge Overnight', activity: 'hike',
  startDate: '2026-09-21T08:00', durationDays: 1,
  mission_deployed_at: '2026-09-21T08:05:00',
};
// A real normalized forecast payload whose day carries NO observed extremes:
// the remaining blocks are then the only real source, and they answer both
// sides (the mock / manual shape).
const PAYLOAD = {
  location: 'Madrid',
  current: { temp: 21, condition: 'Clear', wind: 5, rain: 0, uvi: 4, tempMin: 15, tempMax: 17 },
  days: [
    { weekday: 'Mon', dt: 1, peak: { temp: 24, slot: { temp: 24 } }, cold: { temp: 9, slot: { temp: 9 } } },
  ],
};
// A live-shaped payload mid-afternoon: the day's REAL extremes (29/11, observed
// earlier today) differ from the blocks still ahead (24/15). The capsule must
// state the day's max/min, not the remaining blocks' range.
const TRIP2 = {
  origin: 'Waypoint 9', originName: 'Toledo', originLat: 39.86, originLon: -4.02,
  tripName: 'Toledo Loop', activity: 'hike',
  startDate: '2026-09-21T08:00', durationDays: 1,
};
const PAYLOAD_TODAY_REAL = {
  location: 'Toledo',
  current: { temp: 27, condition: 'Clear', wind: 4, rain: 0, uvi: 6, tempMin: 11, tempMax: 29 },
  days: [
    { weekday: 'Mon', dt: 1, peak: { temp: 24 }, cold: { temp: 15 },
      actualHigh: 29, actualLow: 11 },
  ],
};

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

/** Hydrate the REAL hero capsule markup with the seeded draft. */
async function hydrateHero(page, draft) {
  return page.evaluate((d) => {
    const host = document.getElementById('athw-harness');
    if (!host) return { error: 'no host' };
    if (!window.AT_HERO_TEMPLATE) return { error: 'no hero template' };
    host.innerHTML = window.AT_HERO_TEMPLATE;
    const canvas = host.querySelector('.ha-telemetry-capsule') || host;
    window.atHydrateHeroWeather(canvas, d);
    const txt = (sel) => {
      const el = host.querySelector(sel);
      return el ? String(el.textContent || '').trim() : null;
    };
    return {
      hi: txt('.wx-hi'),
      lo: txt('.wx-lo'),
      now: txt('.wx-temp-now .wx-temp-val') || txt('[data-bind="at-header-wx-temp"]'),
      icon: txt('[data-bind="at-header-wx-icon"]'),
    };
  }, draft);
}

async function main() {
  const child = await startHarness();
  const browser = await launchAny();
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e && e.message)));

  try {
    await page.goto(`http://127.0.0.1:${PORT}/`, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(
      () => typeof window.atHydrateHeroWeather === 'function'
        && typeof window.atWxService === 'function'
        && typeof window.atReadTripDraft === 'function',
      { timeout: 30000 }
    );
    await page.evaluate(() => {
      try { window.globalCloseSharedModal('smc-server-error'); } catch (_) {}
      document.querySelectorAll('.shared-modal-overlay').forEach((el) => el.remove());
      const host = document.createElement('div');
      host.id = 'athw-harness';
      host.style.cssText = 'position:fixed;left:0;top:0;z-index:99999;background:#0b1220;';
      document.body.appendChild(host);
    });

    // ── 1. The live bridge, keyed by the trip's own coordinates ────────────
    await page.evaluate((draft) => {
      window.localStorage.setItem('td_shell_designer_draft', JSON.stringify(draft));
      window.localStorage.removeItem('td_wp_checkins');
      // A valid key (so the bridge takes the real path, not demo) + a legacy
      // browser seam for it to reclaim, exactly like production boot.
      window.__apiKeyStatus = { weather: true };
      window.WeatherDemoState = { isWeatherDemo: function () { return false; } };
      window.__tdWeatherService = window.WeatherInteractor || null;
      window.__athwCalls = [];
      window.cachedRpc = function (method, args) {
        window.__athwCalls.push({ method: method, args: args });
        return Promise.resolve(window.__ATHW_PAYLOAD);
      };
    }, TRIP);
    await page.evaluate((payload) => { window.__ATHW_PAYLOAD = payload; }, PAYLOAD);

    const first = await page.evaluate(() => {
      const svc = window.atWxService();
      const data = svc.getWeatherData('Waypoint 1', false, 'live');
      return { isBridge: !!(svc && svc.__atLiveBridge), hasData: !!data };
    });
    ok('the AT bridge takes over the legacy browser seam', first.isBridge, JSON.stringify(first));
    ok('a cold origin answers nothing on the first sync read (a fill is kicked)',
      first.hasData === false, JSON.stringify(first));

    // Wait for the fill to land, then read the per-origin payload.
    await page.waitForFunction(() => {
      try {
        return !!window.atWxService().getWeatherData('Waypoint 1', false, 'live');
      } catch (_) { return false; }
    }, { timeout: 8000 }).catch(() => {});
    const fetched = await page.evaluate(() => {
      const calls = window.__athwCalls || [];
      const data = window.atWxService().getWeatherData('Waypoint 1', false, 'live');
      return {
        calls: calls,
        location: data && data.location,
        peak: data && data.days && data.days[0] && data.days[0].peak && data.days[0].peak.temp,
      };
    });
    ok('the fill asks for the TRIP\u2019s coordinates with the place name, not the label',
      fetched.calls.length >= 1 && fetched.calls[0].args
        && fetched.calls[0].args.lat === TRIP.originLat && fetched.calls[0].args.lon === TRIP.originLon
        && fetched.calls[0].args.name === 'Madrid',
      JSON.stringify(fetched.calls[0] || null));
    ok('and the payload fetched for the trip is served back to the surfaces',
      fetched.location === 'Madrid' && fetched.peak === 24, JSON.stringify(fetched));

    // ── 2. The hero states today's real max/min ───────────────────────────
    const live = await hydrateHero(page, TRIP);
    ok('the hero states today\u2019s max and min (24° / 9°), not the current band (17°/15°)',
      live.hi === '24°' && live.lo === '9°', JSON.stringify(live));
    ok('and the current temp + condition icon are painted with it',
      /21/.test(String(live.now)) && !!live.icon, JSON.stringify(live));

    // ── 2b. A live day whose REAL extremes differ from the blocks ahead ────
    await page.evaluate((p) => {
      window.__ATHW_PAYLOAD = p;
      window.__tdWeatherService = window.WeatherInteractor || null;
    }, PAYLOAD_TODAY_REAL);
    await page.evaluate((draft) => {
      window.localStorage.setItem('td_shell_designer_draft', JSON.stringify(draft));
    }, TRIP2);
    await page.waitForFunction(() => {
      try { return !!window.atWxService().getWeatherData('Waypoint 9', false, 'live'); }
      catch (_) { return false; }
    }, { timeout: 8000 }).catch(() => {});
    const real = await hydrateHero(page, TRIP2);
    ok('the capsule states the DAY\u2019s observed max/min (29° / 11°), not the blocks ahead (24°/15°)',
      real.hi === '29\u00b0' && real.lo === '11\u00b0', JSON.stringify(real));

    // ── 3. No payload at all ⇒ unknown, never invented ────────────────────
    const dry = await page.evaluate(async (draft) => {
      window.localStorage.setItem('td_shell_designer_draft', JSON.stringify(draft));
      // Fresh origins, no cache, no fill (cachedRpc never resolves).
      window.__ATHW_PAYLOAD = null;
      window.cachedRpc = function () { return new Promise(function () {}); };
      window.__tdWeatherService = window.WeatherInteractor || null;
      const host = document.getElementById('athw-harness');
      host.innerHTML = window.AT_HERO_TEMPLATE;
      const canvas = host.querySelector('.ha-telemetry-capsule') || host;
      window.atHydrateHeroWeather(canvas, draft);
      return {
        hi: String((host.querySelector('.wx-hi') || {}).textContent || '').trim(),
        lo: String((host.querySelector('.wx-lo') || {}).textContent || '').trim(),
        now: String(((host.querySelector('.wx-temp-now .wx-temp-val') || {})).textContent || '').trim(),
      };
    }, Object.assign({}, TRIP, { originLat: 41.1, originLon: -4.2, originName: 'Nowhere' }));
    ok('with no forecast the pair stays `--°` — no temp+4 / temp−6 invention',
      dry.hi === '--°' && dry.lo === '--°', JSON.stringify(dry));
    ok('while the capsules still paint a current reading (never an empty block)',
      !!dry.now, JSON.stringify(dry));

    ok('no page errors during the run', errors.length === 0, errors.join(' | '));
  } finally {
    await browser.close();
    child.kill('SIGTERM');
  }

  let failed = 0;
  for (const c of checks) {
    if (!c.p) failed++;
    console.log((c.p ? '  \u2713 ' : '  \u2717 ') + c.n + (c.d ? '  \u2014 ' + c.d : ''));
  }
  console.log('\n' + (checks.length - failed) + '/' + checks.length + ' checks passed');
  process.exit(failed === 0 ? 0 : 1);
}

main().catch((e) => { console.error('harness crashed:', e); process.exit(2); });
