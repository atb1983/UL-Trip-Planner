'use strict';
/**
 * .freebuff/pitch-place-label.cjs — the Pitch drawer header
 * (.pg-drawer-status-sub) in the REAL built app: a place as a NAME, never a
 * bare coordinate pair.
 *
 * User report: the header read `38.9840,-3.9298` on a trip that carried a
 * name. The designer stores the name beside the raw origin (originName /
 * cityInput); the drawer read `origin` alone.
 *
 * Three drafts, three expected headers:
 *   1. origin coords + originName  → the NAME
 *   2. coords only, at the stored home coords → "My location"
 *   3. coords only, not home → the 2-decimal label, never the raw 4-decimal pair
 *
 * Run: node .freebuff/pitch-place-label.cjs    (exit 0 = all checks pass)
 */
const { spawn } = require('child_process');
const path = require('path');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..');
const PORT = 5001;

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
    // The stored home base, so case 2 has something to match.
    window.localStorage.setItem('user_location_coords', JSON.stringify({ lat: 38.9840, lon: -3.9298 }));
    window.localStorage.setItem('td_active_trip_confirm_state',
      JSON.stringify({ weatherConfirmed: true, packedComplete: true, hazardsAcknowledged: true, tripState: 'active' }));
    window.localStorage.setItem('mission_deployed_at', String(Date.now() - 30 * 60000));
    ['plugin_weather', 'plugin_pitch', 'plugin_celestial'].forEach((k) => window.localStorage.setItem(k, 'true'));
  } catch (e) { /* best-effort */ }
};

/** Mount the drawer with `draft` and read the header sub. */
const HEADER = (draft) => {
  window.localStorage.setItem('td_shell_designer_draft', JSON.stringify(Object.assign({
    activity: 'hike', tripType: 'overnight', isOvernight: true, durationDays: 2, distance: 8,
    startDate: new Date(Date.now() - 30 * 60000).toISOString(),
  }, draft)));
  const now = Date.now();
  window.__tdWeatherService = {
    getWeatherData: function () {
      return {
        current: { temp: 9, wind: 14, windDeg: 210, gust: 22, rain: 0, humidity: 60 },
        days: [{
          dt: Math.floor(now / 1000), actualHigh: 14, actualLow: 4,
          start: { temp: 9, wind: 14, windDeg: 210 },
          peak: { temp: 14, wind: 18, windDeg: 220 },
          cold: { temp: 4, wind: 8, windDeg: 200 },
        }],
      };
    },
  };
  let host = document.getElementById('pg-place-probe');
  if (host) host.remove();
  host = document.createElement('div');
  host.id = 'pg-place-probe';
  host.style.cssText = 'position:fixed;left:0;top:0;width:520px;height:900px;overflow:auto;z-index:1;background:#0b1220;';
  document.body.appendChild(host);
  window.mountPitchSubPanel(host, {});
  const sub = host.querySelector('.pg-drawer-status-sub');
  return sub ? String(sub.textContent || '').replace(/\s+/g, ' ').trim() : '(no header)';
};

(async () => {
  const server = await startHarness();
  const browser = await launchAny();
  const out = {};
  try {
    const page = await browser.newPage({ viewport: { width: 1100, height: 1000 } });
    await page.addInitScript(SEED);
    await page.goto('http://127.0.0.1:' + PORT + '/', { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => typeof window.mountPitchSubPanel === 'function', null, { timeout: 20000 });
    await page.evaluate(() => { window.globalGetUserTier = function () { return 'pro'; }; });
    await page.waitForTimeout(800);
    await page.evaluate(() => {
      try { window.globalCloseSharedModal('smc-server-error'); } catch (_) {}
      document.querySelectorAll('.shared-modal-overlay').forEach((el) => el.remove());
    });
    out.named = await page.evaluate(HEADER, { origin: '38.9840,-3.9298', originName: 'Villanueva de los Infantes' });
    out.homeCoords = await page.evaluate(HEADER, { origin: '38.9840,-3.9298' });
    out.foreignCoords = await page.evaluate(HEADER, { origin: '41.3874,2.1686' });
    out.plainName = await page.evaluate(HEADER, { origin: 'Malagon', originName: 'Malagon' });
  } finally {
    await browser.close().catch(() => {});
    server.kill('SIGKILL');
  }

  ok('a named trip shows its NAME, not the coordinate pair',
    out.named.indexOf('Villanueva de los Infantes') === 0 && out.named.indexOf('38.9840') === -1, out.named);
  ok('coordinates that ARE the stored home read "My location"',
    out.homeCoords.indexOf('My location') === 0, out.homeCoords);
  ok('any other coordinate pair is shortened, never printed raw',
    out.foreignCoords.indexOf('38.9840') === -1 && /\d\d\.\d\d, -?\d+\.\d\d/.test(out.foreignCoords), out.foreignCoords);
  ok('a plain named origin still reads its name', out.plainName.indexOf('Malagon') === 0, out.plainName);

  console.log('\n== drawer header (.pg-drawer-status-sub) ==');
  console.log(JSON.stringify(out, null, 2));
  let fail = 0;
  for (const c of checks) {
    if (!c.p) fail++;
    console.log((c.p ? 'PASS ' : 'FAIL ') + c.n + (c.d ? '  — ' + c.d : ''));
  }
  console.log('\n' + (checks.length - fail) + '/' + checks.length + ' checks passed');
  process.exit(fail ? 1 : 0);
})();
