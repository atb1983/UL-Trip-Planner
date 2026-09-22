'use strict';
/**
 * .freebuff/forecast-trip-context.cjs — trip context is a PROPERTY OF THE
 * SURFACE, read out of the built app (headless Chromium against public/).
 *
 * User report: "forecast widget when mounted on the dashboard, it should only
 * show the forecast without taking into account the active trip."
 *
 * The widget used to infer a trip context by reading the active-trip draft from
 * ANY mount. Three surfaces are driven here against the SAME overlapping draft:
 *
 *   1. a plain mount (no declaration) — the DASHBOARD shape: no trip tint, no
 *      trip chip, no trip-window stale note (even with the trip overdue), and a
 *      one-place location control with nothing to choose;
 *   2. a declared trip mount (props.activeTripSummary / surface:'active') — the
 *      ACTIVE TRIP shape: the tint and chips are BACK, and the trip's places
 *      are offered;
 *   3. the Forecast Detail panel both ways (dashboard vs active).
 *
 * Plus the real dashboard slot if the boot mounted one, so the shipped card is
 * read as the user sees it and not only as a harness mount.
 *
 * Run: node .freebuff/forecast-trip-context.cjs    (exit 1 on any failure)
 */
const { spawn } = require('child_process');
const path = require('path');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..');
const PORT = 4993;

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

// A home location + a 2-day trip starting TODAY (so forecast days 0–1 are
// in-window) + the trip's own places. Nothing here is dashboard-specific: the
// same seed drives all three surfaces, which is the point of the probe.
function SEED() {
  try {
    window.localStorage.clear();
    window.localStorage.setItem('user_location_coords', JSON.stringify({ lat: 38.98, lon: -3.93 }));
    window.localStorage.setItem('user_location_name', 'Ciudad Real');
    window.localStorage.setItem('td_shell_designer_draft', JSON.stringify({
      name: 'Overlapping Ridge', activity: 'hike', distance: 42,
      startDate: new Date().toISOString().slice(0, 16), durationDays: 2,
      origin: 'Ciudad Real', originLat: 38.98, originLon: -3.93,
      destination: 'malagon', destinationLat: 39.16, destinationLon: -3.98,
      envForecastLoc: 'destination',
    }));
    window.localStorage.setItem('plugin_weather', 'true');
  } catch (e) { return 'seed failed: ' + e.message; }
  // The reader lives in the page once, so every surface is read the same way.
  window.__fcProbeRead = function (id) {
    const host = document.getElementById(id);
    if (!host) return null;
    const text = (el) => (el ? String(el.textContent || '').replace(/\s+/g, ' ').trim() : null);
    const sel = host.querySelector('#fc-loc-select');
    const chip = host.querySelector('[data-bind="fc-trip-0"]');
    const note = host.querySelector('[data-bind="fc-stale-note"]');
    const opts = sel ? Array.from(sel.options).map((o) => ({ v: o.value, t: String(o.textContent || '').trim() })) : [];
    return {
      mounted: host.innerHTML.length,
      tinted: host.querySelectorAll('.fc-day-trip').length,
      chipVisible: !!(chip && !chip.hidden),
      chipText: chip ? text(chip) : null,
      staleVisible: !!(note && !note.hidden),
      staleText: note ? text(note) : null,
      selectOptions: opts,
      selectDisabled: !!(sel && sel.disabled),
      selectAria: sel ? sel.getAttribute('aria-label') : null,
      saysMalagon: /malagon/i.test(String(text(host))),
      tripLegend: /Green = Trip Days/.test(host.innerHTML),
      anyTripTab: /class="fcf-day-tab trip"/.test(host.innerHTML),
      locPills: host.querySelectorAll('.fcf-loc-pill').length,
    };
  };
  // Built in the page: the day timestamps must be the browser's own "today".
  window.__fcProbeWeather = function () {
    const base = new Date(); base.setHours(12, 0, 0, 0);
    const dt = (i) => Math.floor(new Date(base.getTime() + i * 86400000).getTime() / 1000);
    return {
      current: { temp: 19, condition: 'Clear' },
      days: [0, 1, 2, 3].map((i) => ({
        dt: dt(i), actualHigh: 28 + i, actualLow: 12 + i, weekday: 'Day ' + i,
        start: { condition: 'Clear' },
        hourly: [{ time: '09:00', dt: dt(i), slot: { temp: 15, rain: 0, wind: 5, condition: 'Clear' } }],
      })),
    };
  };
  return 'seeded';
}

// The forecast the widget renders, built IN THE PAGE (the init script defines
// it) so the day timestamps are the browser's own "today".

const MOUNT_PLAIN = () => {
  const host = document.createElement('div');
  host.id = 'fc-plain';
  host.style.cssText = 'position:fixed;left:0;top:0;width:760px;z-index:99999;background:#0b1220;';
  document.body.appendChild(host);
  window.atActiveTripOverdue = function () { return true; };
  window.mountForecastWidget(host, { weather: window.__fcProbeWeather(), homeLocation: { lat: 38.98, lon: -3.93, name: 'Ciudad Real' } });
  return host.innerHTML.length;
};

const MOUNT_TRIP = () => {
  const host = document.createElement('div');
  host.id = 'fc-trip';
  host.style.cssText = 'position:fixed;left:0;top:800px;width:760px;z-index:99999;background:#0b1220;';
  document.body.appendChild(host);
  window.atActiveTripOverdue = function () { return true; };
  window.mountForecastWidget(host, {
    weather: window.__fcProbeWeather(),
    homeLocation: { lat: 38.98, lon: -3.93, name: 'Ciudad Real' },
    activeTripSummary: true,
  });
  return host.innerHTML.length;
};

const MOUNT_FULL = () => {
  const host = document.createElement('div');
  host.id = 'fcf-dash';
  host.style.cssText = 'position:fixed;left:800px;top:0;width:700px;z-index:99999;background:#0b1220;';
  document.body.appendChild(host);
  window.mountForecastFull(host, {
    weather: window.__fcProbeWeather(), homeLocation: { lat: 38.98, lon: -3.93, name: 'Ciudad Real' }, surface: 'dashboard',
  });
  const host2 = document.createElement('div');
  host2.id = 'fcf-at';
  host2.style.cssText = 'position:fixed;left:800px;top:800px;width:700px;z-index:99999;background:#0b1220;';
  document.body.appendChild(host2);
  window.mountForecastFull(host2, {
    weather: window.__fcProbeWeather(), homeLocation: { lat: 38.98, lon: -3.93, name: 'Ciudad Real' }, surface: 'active',
  });
  return document.getElementById('fcf-at').innerHTML.length;
};

const READ = (id) => window.__fcProbeRead(id);

// The SHIPPED dashboard card, if the boot mounted one.
const READ_DASHBOARD = () => {
  const slot = document.getElementById('slot-forecast');
  if (!slot || !slot.innerHTML || !slot.querySelector('.fc-hero')) return null;
  return window.__fcProbeRead('slot-forecast');
};

(async () => {
  const server = await startHarness();
  const browser = await launchAny();
  try {
    const page = await browser.newPage({ viewport: { width: 1500, height: 1700 } });
    const errors = [];
    page.on('pageerror', (e) => errors.push(String((e && e.message) || e)));
    await page.addInitScript(SEED);
    await page.goto('http://127.0.0.1:' + PORT + '/', { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => typeof window.mountForecastWidget === 'function', null, { timeout: 20000 });
    await page.evaluate(() => {
      try { window.globalCloseSharedModal('smc-server-error'); } catch (_) {}
      document.querySelectorAll('.shared-modal-overlay').forEach((el) => el.remove());
    });

    // ── 1. Plain mount (the DASHBOARD shape) ──────────────────────────────
    const plainLen = await page.evaluate(MOUNT_PLAIN);
    ok('the plain mount renders', plainLen > 0, 'html length ' + plainLen);
    const p = await page.evaluate(READ, 'fc-plain');
    ok('plain mount: no trip day tint', p.tinted === 0, 'tinted=' + p.tinted);
    ok('plain mount: no visible trip chip', p.chipVisible === false, 'chip=' + JSON.stringify(p.chipText));
    ok('plain mount: the trip-window note stays hidden even with the trip overdue',
      p.staleVisible === false, 'stale=' + JSON.stringify(p.staleText));
    ok('plain mount: the location control is one place, not the trip\u2019s places',
      p.selectOptions.length === 1, JSON.stringify(p.selectOptions));
    ok('plain mount: that place is the HOME location',
      p.selectOptions[0] && /Ciudad Real/.test(p.selectOptions[0].t), JSON.stringify(p.selectOptions[0]));
    ok('plain mount: nothing to choose \u21d2 the control is disabled',
      p.selectDisabled === true, 'disabled=' + p.selectDisabled);
    ok('plain mount: its label says what it is, not what it could choose',
      p.selectAria === 'Forecast location', String(p.selectAria));
    ok('plain mount: the trip\u2019s destination is nowhere in the card',
      p.saysMalagon === false, 'saysMalagon=' + p.saysMalagon);

    // ── 2. Declared trip mount (the ACTIVE TRIP shape) ────────────────────
    await page.evaluate(MOUNT_TRIP);
    const t = await page.evaluate(READ, 'fc-trip');
    ok('trip mount: in-window days ARE tinted', t.tinted === 2, 'tinted=' + t.tinted);
    ok('trip mount: the in-window day carries its chip', t.chipVisible === true && !!t.chipText,
      'chip=' + JSON.stringify(t.chipText));
    ok('trip mount: the trip is OVERDUE \u21d2 the trip-window note shows',
      t.staleVisible === true && /original trip window/.test(String(t.staleText)),
      JSON.stringify(t.staleText));
    ok('trip mount: the trip\u2019s places are offered',
      t.selectOptions.length > 1 && t.selectOptions.some((o) => /malagon/i.test(o.t)),
      JSON.stringify(t.selectOptions));
    ok('trip mount: a real choice \u21d2 the control is enabled',
      t.selectDisabled === false, 'disabled=' + t.selectDisabled);
    ok('trip mount: its label names the trip choice',
      t.selectAria === 'Select location or waypoint', String(t.selectAria));

    // ── 3. The Forecast Detail panel, both surfaces ───────────────────────
    await page.evaluate(MOUNT_FULL);
    const fDash = await page.evaluate(READ, 'fcf-dash');
    const fAt = await page.evaluate(READ, 'fcf-at');
    ok('detail panel (dashboard surface): no trip legend',
      fDash.tripLegend === false, 'legend=' + fDash.tripLegend);
    ok('detail panel (dashboard surface): no trip-tinted day tabs',
      fDash.anyTripTab === false, 'tintedTabs=' + fDash.anyTripTab);
    ok('detail panel (dashboard surface): one location pill (the place)',
      fDash.locPills === 1, 'pills=' + fDash.locPills);
    ok('detail panel (active surface): the trip legend IS back',
      fAt.tripLegend === true, 'legend=' + fAt.tripLegend);
    ok('detail panel (active surface): in-trip day tabs ARE tinted',
      fAt.anyTripTab === true, 'tintedTabs=' + fAt.anyTripTab);

    // ── 4. The shipped dashboard card, as booted ──────────────────────────
    const dash = await page.evaluate(READ_DASHBOARD);
    if (!dash) {
      ok('shipped dashboard card read (informational)', true,
        'not mounted in this boot — the harness mounts no weather plugin slot');
    } else {
      ok('shipped dashboard card: no trip tint', dash.tinted === 0, 'tinted=' + dash.tinted);
      ok('shipped dashboard card: no trip chip', dash.chipVisible === false, 'chip=' + dash.chipVisible);
    }

    ok('no page errors', errors.length === 0, errors.slice(0, 2).join(' | '));

    await page.screenshot({ path: path.join(__dirname, 'forecast-trip-context.png'), fullPage: false });
  } finally {
    await browser.close();
    try { server.kill(); } catch (_) {}
  }

  let pass = 0;
  for (const c of checks) {
    if (c.p) pass += 1;
    console.log((c.p ? '  \u2713 ' : '  \u2717 ') + c.n + (c.d ? '  \u2014 ' + c.d : ''));
  }
  console.log('\n' + pass + '/' + checks.length + ' checks passed');
  process.exit(pass === checks.length ? 0 : 1);
})();
