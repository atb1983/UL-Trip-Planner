'use strict';
/**
 * .freebuff/hero-distance-chip.cjs — the hero distance chip as the SERVED app
 * prints it, on BOTH heroes that hydrate it.
 *
 * User report: `<span class="trip-chip ha-stat" data-stat="distance">…
 * data-bind="at-hero-distance">209.32070000000002 km</span>` — the stored float
 * reaches the chip. Expected: `210 km` (round UP to whole km, user decision).
 *
 * Seeded with exactly that value, this reads both rows: the Active Trip hero
 * and the dashboard hero's mirror of the same badge.
 *
 * Run: node .freebuff/hero-distance-chip.cjs   (exit 0 = every check passes)
 */
const { spawn } = require('child_process');
const path = require('path');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..');
const PORT = 4994;
const REPORTED = 209.32070000000002;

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

const SEED = (km) => {
  window.localStorage.setItem('td_shell_designer_draft', JSON.stringify({
    name: 'Long Haul', origin: 'Madrid', activity: 'hike', intensity: 'Moderate',
    durationDays: 2, distance: km, startDate: '2026-09-18T07:00',
  }));
  window.localStorage.setItem('td_active_trip_confirm_state',
    JSON.stringify({ weatherConfirmed: true, packedComplete: true, hazardsAcknowledged: true, tripState: 'active' }));
  window.localStorage.setItem('mission_deployed_at', String(Date.now() - 3 * 3600 * 1000));
  window.localStorage.setItem('plugin_map', 'true');
};

/** Mount both heroes and read the distance chip of each. */
const READ = (km) => {
  const host = document.createElement('div');
  host.id = 'hero-distance-host';
  host.style.cssText = 'position:fixed;left:0;top:0;width:1280px;z-index:99999;background:#0b1220;';
  document.body.appendChild(host);
  running: {
    if (typeof window.globalMountDashboardView === 'function') {
      window.globalMountDashboardView(host, {});
    }
  }
  const readChip = (scope) => {
    const el = scope.querySelector('[data-bind="at-hero-distance"]');
    if (!el) return null;
    const chip = el.closest ? el.closest('.ha-stat[data-stat="distance"]') : null;
    return {
      text: (el.textContent || '').trim(),
      chipHidden: chip ? chip.hasAttribute('hidden') : null,
      display: chip ? getComputedStyle(chip).display : null,
    };
  };
  const dash = readChip(document.getElementById('hero-distance-host') || host);
  // The Active Trip hero needs its own host: its chips are a second template.
  const atHost = document.createElement('div');
  atHost.id = 'hero-distance-at-host';
  atHost.style.cssText = 'position:fixed;left:0;top:0;width:1280px;z-index:99998;background:#0b1220;';
  document.body.appendChild(atHost);
  if (typeof window.globalMountActiveTripView === 'function') {
    window.globalMountActiveTripView(atHost, {});
  }
  if (typeof window.atSyncChipPairs === 'function') window.atSyncChipPairs(atHost);
  // The Active Trip hero hydrates its own template; read EVERY distance chip in
  // the document and name the host it belongs to, so a mount that lands the
  // hero somewhere else still gets measured.
  const atAll = Array.from(document.querySelectorAll('[data-bind="at-hero-distance"]')).map((el) => {
    const chip = el.closest('.ha-stat[data-stat="distance"]');
    let host = el;
    while (host && host.id !== 'hero-distance-at-host' && host.id !== 'hero-distance-host' && host.parentElement) {
      host = host.parentElement;
    }
    return {
      host: (host && host.id) || '(unknown)',
      row: el.closest('#at-hero-chips') ? 'at-hero-chips' : (el.closest('#dashboard-trip-chips') ? 'dashboard-trip-chips' : '?'),
      text: (el.textContent || '').trim(),
      chipHidden: chip ? chip.hasAttribute('hidden') : null,
    };
  });
  const at = readChip(atHost) || atAll.filter((e) => e.host === 'hero-distance-at-host' || e.row === 'at-hero-chips')[0] || null;
  // The pure label seam, for the value matrix (no mount needed).
  const labelFn = window.atHeroDistanceLabel;
  return {
    dashboard: dash,
    activeTrip: at,
    allDistanceChips: atAll,
    labels: labelFn ? {
      reported: labelFn(km),
      whole: labelFn(209),
      smallFraction: labelFn(12.1),
      subKm: labelFn(0.4),
      zero: labelFn(0),
      absent: labelFn(null),
    } : null,
  };
};

(async () => {
  const harness = await startHarness();
  const browser = await launchAny();
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e.message || e)));
  await page.addInitScript(SEED, REPORTED);
  await page.goto('http://127.0.0.1:' + PORT + '/', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => !!(window.globalMountDashboardView && window.globalMountActiveTripView),
    null, { timeout: 40000 });
  await page.waitForTimeout(700);
  const out = await page.evaluate(READ, REPORTED);
  console.log(JSON.stringify(out, null, 2));

  ok('the dashboard hero distance chip prints whole km',
    out.dashboard && out.dashboard.text === '210 km', out.dashboard && out.dashboard.text);
  ok('the Active Trip hero distance chip prints the SAME whole km',
    out.activeTrip && out.activeTrip.text === '210 km', out.activeTrip && out.activeTrip.text);
  ok('the raw stored float appears on neither hero',
    !!(out.dashboard && out.activeTrip
      && out.dashboard.text.indexOf('209.32') === -1 && out.activeTrip.text.indexOf('209.32') === -1));
  ok('the label seam rounds up, keeps sub-km precision and hides an absent value',
    !!out.labels && out.labels.reported === '210 km' && out.labels.whole === '209 km'
      && out.labels.smallFraction === '13 km' && out.labels.subKm === '0.4 km'
      && out.labels.zero === '' && out.labels.absent === '',
    JSON.stringify(out.labels));
  ok('no page errors', errors.length === 0, errors.join(' | '));

  const failed = checks.filter((c) => !c.p);
  checks.forEach((c) => console.log((c.p ? '  ✓ ' : '  ✗ ') + c.n + (c.d ? '  [' + c.d + ']' : '')));
  console.log('\n' + (checks.length - failed.length) + '/' + checks.length + ' checks passed'
    + (failed.length ? ' — FAILED: ' + failed.map((f) => f.n).join('; ') : ''));
  await browser.close();
  harness.kill();
  process.exit(failed.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
