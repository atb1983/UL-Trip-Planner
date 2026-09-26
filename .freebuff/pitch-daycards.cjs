'use strict';
/**
 * .freebuff/pitch-daycards.cjs — the timeline day cards (.pg-day-card) in the
 * REAL built app: score rail, score pill and the unified weather grading on
 * the camp-hour / overnight-low / dawn metrics.
 *
 * User request: reskin the day card, and colour-grade temperature, strong wind
 * and rain with the app's ONE grading (window.WeatherGrades).
 *
 * What this measures with a hot, windy, rainy payload:
 *   - each card states ONE score colour (--gs) and the pill is painted from it
 *     (the old pill hardcoded an emerald tint under graded text);
 *   - the rail exists and is 3px, painted from the same --gs;
 *   - every metric VALUE is painted from its own --gx, while its LABEL is not
 *     (the value span is the whole point);
 *   - the graded colour equals WeatherGrades' colour for that value;
 *   - a calm/cool day is NOT painted as a warning (grading that cries wolf is
 *     worse than none);
 *   - the ribbon's cards are wide enough that the camp row does not wrap.
 *
 * Run: node .freebuff/pitch-daycards.cjs    (exit 0 = all checks pass)
 */
const { spawn } = require('child_process');
const path = require('path');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..');
const PORT = 5002;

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

const SEED = () => {
  try {
    window.localStorage.setItem('user_tier', 'pro');
    window.localStorage.setItem('td_shell_designer_draft', JSON.stringify({
      name: 'Overnight Camp', origin: '38.9840,-3.9298', originName: 'Villanueva de los Infantes',
      activity: 'hike', tripType: 'overnight', isOvernight: true, durationDays: 2, distance: 8,
      startDate: new Date(Date.now() - 30 * 60000).toISOString(),
    }));
    window.localStorage.setItem('td_active_trip_confirm_state',
      JSON.stringify({ weatherConfirmed: true, packedComplete: true, hazardsAcknowledged: true, tripState: 'active' }));
    window.localStorage.setItem('mission_deployed_at', String(Date.now() - 30 * 60000));
    ['plugin_weather', 'plugin_pitch', 'plugin_celestial'].forEach((k) => window.localStorage.setItem(k, 'true'));
  } catch (e) { /* best-effort */ }
};

const MOUNT = (profile) => {
  const now = Date.now();
  const base = Math.floor(now / 1000) - 6 * 3600;
  const rows = profile === 'storm'
    ? [{ temp: 37, wind: 45, gust: 62, rain: 70 }, { temp: 36, wind: 44, gust: 60, rain: 70 }, { temp: -4, wind: 12, gust: 16, rain: 5 }]
    : [{ temp: 12, wind: 8, gust: 11, rain: 0 }, { temp: 10, wind: 7, gust: 9, rain: 0 }, { temp: 6, wind: 5, gust: 7, rain: 0 }];
  const day = (off) => ({
    current: { temp: rows[0].temp, wind: rows[0].wind, windDeg: 210, gust: rows[0].gust, rain: rows[0].rain },
    sunrise: '06:00', sunset: '20:00',
    hourly: [
      { dt: base + off * 86400, slot: rows[0] },
      { dt: base + off * 86400 + 3 * 3600, slot: rows[1] },
      { dt: base + off * 86400 + 11 * 3600, slot: rows[2] }
    ]
  });
  window.__tdWeatherService = { getWeatherData: function () { return { current: day(0).current, days: [day(0), day(1)] }; } };
  let host = document.getElementById('pg-card-probe');
  if (host) host.remove();
  host = document.createElement('div');
  host.id = 'pg-card-probe';
  host.style.cssText = 'position:fixed;left:0;top:0;width:900px;height:1200px;overflow:auto;z-index:1;background:#0b1220;';
  document.body.appendChild(host);
  window.PitchGuidePanel.mount(host, { slotEl: host, container: host, open: true });
  return { len: host.innerHTML.length };
};

const READ = () => {
  const host = document.getElementById('pg-card-probe');
  const cards = Array.prototype.slice.call(host.querySelectorAll('.pg-day-card'));
  const gx = (el, prop) => (el ? getComputedStyle(el).getPropertyValue(prop).trim() : null);
  return cards.map(function (card) {
    const cs = getComputedStyle(card);
    const score = card.querySelector('.pg-day-score');
    const rail = getComputedStyle(card, '::before');
    const chips = Array.prototype.slice.call(card.querySelectorAll('.pg-night-chip')).map(function (chip) {
      const val = chip.querySelector('.pg-night-val');
      const value = val ? String(val.textContent).trim() : String(chip.textContent).trim();
      const kind = /--wind/.test(chip.className) ? 'wind'
        : /--temp/.test(chip.className) ? 'temp'
        : /--rain/.test(chip.className) ? 'rain' : null;
      const n = parseFloat(value);
      // What the APP's own unified grader says about this very value — read in
      // the page, so the check cannot be satisfied by a private palette.
      let wg = null;
      try {
        const WG = window.WeatherGrades;
        if (WG && kind && isFinite(n)) wg = (kind === 'wind' ? WG.windColor(n) : kind === 'temp' ? WG.tempColor(n) : WG.rainColor(n));
      } catch (e) { wg = null; }
      return {
        cls: chip.className.replace('pg-night-chip ', ''),
        gx: chip.style.getPropertyValue('--gx') || null,
        wg: wg,
        value: value,
        valueColor: val ? getComputedStyle(val).color : null,
        labelColor: val ? getComputedStyle(chip).color : null
      };
    });
    return {
      gs: card.style.getPropertyValue('--gs') || null,
      scoreText: score ? String(score.textContent).trim() : null,
      scoreColor: score ? getComputedStyle(score).color : null,
      scoreBg: score ? getComputedStyle(score).backgroundColor : null,
      railWidth: rail.width,
      railBg: rail.backgroundColor,
      cardWidth: Math.round(card.getBoundingClientRect().width),
      cardHeight: Math.round(card.getBoundingClientRect().height),
      overflow: cs.overflow,
      chips: chips
    };
  });
};

(async () => {
  const server = await startHarness();
  const browser = await launchAny();
  const out = {};
  try {
    const page = await browser.newPage({ viewport: { width: 1200, height: 1400 } });
    await page.addInitScript(SEED);
    await page.goto('http://127.0.0.1:' + PORT + '/', { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => window.PitchGuidePanel && typeof window.PitchGuidePanel.mount === 'function', null, { timeout: 20000 });
    await page.evaluate(() => { window.globalGetUserTier = function () { return 'pro'; }; });
    await page.waitForTimeout(900);
    await page.evaluate(() => {
      try { window.globalCloseSharedModal('smc-server-error'); } catch (_) {}
      document.querySelectorAll('.shared-modal-overlay').forEach((el) => el.remove());
    });
    await page.evaluate(MOUNT, 'storm');
    await page.waitForTimeout(400);
    out.storm = await page.evaluate(READ);
    out.shotStorm = '/tmp/pitch-daycards-storm.png';
    await page.screenshot({ path: out.shotStorm, clip: { x: 0, y: 0, width: 920, height: 220 } });
    await page.evaluate(MOUNT, 'mild');
    await page.waitForTimeout(400);
    out.mild = await page.evaluate(READ);
    out.screenshot = '/tmp/pitch-daycards.png';
    await page.screenshot({ path: out.screenshot, clip: { x: 0, y: 0, width: 920, height: 220 } });
  } finally {
    await browser.close().catch(() => {});
    server.kill('SIGKILL');
  }

  const storm = (out.storm || [])[0] || {};
  const mild = (out.mild || [])[0] || {};
  const chip = (card, re) => (card.chips || []).find((c) => re.test(c.value)) || {};
  // The camp-hour temp chip specifically: the overnight-low chip carries the
  // same grade class, so a value match alone can land on either.
  const tempChip = (card) => (card.chips || []).find((c) => /pg-night-chip--temp/.test(c.cls) && !/--low/.test(c.cls)) || {};
  // Computed colour is rgb()/color(srgb …) and the declared grade is hex —
  // compare as numbers, never as strings.
  const asRgb = (v) => {
    const m = /rgba?\(([^)]+)\)/.exec(String(v || ''));
    return m ? m[1].split(',').slice(0, 3).map((n) => Math.round(parseFloat(n))).join(',') : String(v || '');
  };
  const hexToRgb = (h) => {
    const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(String(h || ''));
    return m ? [m[1], m[2], m[3]].map((p2) => parseInt(p2, 16)).join(',') : String(h || '');
  };

  ok('the storm day has a score rail painted from --gs',
    !!storm.gs && storm.railWidth === '3px' && storm.railBg !== 'rgba(0, 0, 0, 0)', storm.railWidth + ' / ' + storm.railBg);
  ok('the score pill is painted from that same --gs (no hardcoded tint)',
    !!storm.gs && asRgb(storm.scoreColor) === hexToRgb(storm.gs) && /color\(srgb/.test(String(storm.scoreBg)),
    storm.scoreText + ' ' + storm.scoreColor + ' (--gs ' + storm.gs + ') on ' + storm.scoreBg);
  const hot = tempChip(storm);
  const gale = chip(storm, /45 km\/h/);
  const wet = chip(storm, /70%/);
  ok('the camp-hour temperature is graded (and only its VALUE takes the grade)',
    !!hot.gx && !!hot.valueColor && hot.valueColor !== hot.labelColor, JSON.stringify(hot));
  ok('a 45 km/h wind is graded', !!gale.gx, JSON.stringify(gale));
  ok('70% rain is graded', !!wet.gx, JSON.stringify(wet));
  ok('every grade equals the app\'s own WeatherGrades verdict for that value',
    hot.gx === hot.wg && gale.gx === gale.wg && wet.gx === wet.wg,
    [hot.gx + '=' + hot.wg, gale.gx + '=' + gale.wg, wet.gx + '=' + wet.wg].join(' '));
  ok('the wx-* grade classes ride along', /wx-extreme/.test(gale.cls) && /wx-heavy/.test(wet.cls),
    gale.cls + ' | ' + wet.cls);
  const cool = tempChip(mild);
  const calm = chip(mild, /8 km\/h/);
  ok('a mild day is NOT painted as a warning',
    !!cool.gx && !!calm.gx && !/ef4444|fb923c|f87171|dc2626|facc15/.test(cool.gx + calm.gx),
    JSON.stringify(cool) + ' ' + JSON.stringify(calm));
  ok('cards are wide enough to read (>=210px) and clip the rail', storm.cardWidth >= 210 && storm.overflow === 'hidden',
    storm.cardWidth + 'px / overflow ' + storm.overflow);

  console.log('\n== storm day ==');
  console.log(JSON.stringify(out.storm, null, 2).slice(0, 4000));
  console.log('\n== mild day (first card) ==');
  console.log(JSON.stringify(out.mild && out.mild[0], null, 2).slice(0, 2500));
  console.log('\nscreenshots:', out.shotStorm, out.screenshot);
  let fail = 0;
  for (const c of checks) {
    if (!c.p) fail++;
    console.log((c.p ? 'PASS ' : 'FAIL ') + c.n + (c.d ? '  — ' + c.d : ''));
  }
  console.log('\n' + (checks.length - fail) + '/' + checks.length + ' checks passed');
  process.exit(fail ? 1 : 0);
})();
