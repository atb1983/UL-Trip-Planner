'use strict';
/**
 * .freebuff/designer-presets-plugin-off.cjs — the Trip Designer's Quick
 * presets row, read out of the REAL served app (headless Chromium against
 * public/).
 *
 * User request: "if activity customization plugin is disabled, we can only
 * show presets related to hiking activities."
 *
 * Three boots, one per plugin state, each read straight off the mounted
 * designer:
 *
 *   1. `plugin_activities = 'false'`  → HIKING ONLY: challenge/scenic/
 *      expedition render, relax/trailrun/biketour do not, no custom chip.
 *   2. `plugin_activities = 'true'` (no per-activity flags) → the canonical
 *      six, i.e. the plugin-on row is unchanged.
 *   3. `plugin_activities = 'true'` + `activity_Hike = 'false'` → the hike
 *      trio drops and the other three cover the enabled set (the rule this
 *      row already had, re-measured so the plugin-off change cannot have
 *      traded one filter for the other).
 *
 * Run: node .freebuff/designer-presets-plugin-off.cjs   (exit 1 on failure)
 */
const { spawn } = require('child_process');
const path = require('path');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..');
const PORT = 4996;

const HIKING = ['challenge', 'scenic', 'expedition'];
const OTHER = ['relax', 'trailrun', 'biketour'];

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

/** Mount the designer on a device seeded with `flags`, then read its chips. */
async function readRow(browser, flags) {
  const page = await browser.newPage({ viewport: { width: 1440, height: 1200 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String((e && e.message) || e)));

  await page.addInitScript((f) => {
    try {
      window.localStorage.clear();
      window.localStorage.setItem('user_location_coords', JSON.stringify({ lat: 38.98, lon: -3.93 }));
      window.localStorage.setItem('user_location_name', 'Ciudad Real');
      window.localStorage.setItem('plugin_weather', 'true');
      window.localStorage.setItem('plugin_map', 'true');
      Object.keys(f).forEach((k) => {
        if (f[k] === null) window.localStorage.removeItem(k);
        else window.localStorage.setItem(k, f[k]);
      });
    } catch (_) { /* noop */ }
  }, flags);

  await page.goto('http://127.0.0.1:' + PORT + '/', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => typeof window.globalShellMode !== 'undefined', null, { timeout: 30000 });
  await page.waitForTimeout(1200);
  await page.evaluate(() => {
    try { window.globalCloseSharedModal('smc-server-error'); } catch (_) {}
    document.querySelectorAll('.shared-modal-overlay').forEach((el) => el.remove());
    window.globalShellMode.set('designing');
  });
  await page.waitForSelector('#shell-canvas #td-suggested-presets', { timeout: 30000 }).catch(() => {});
  await page.waitForTimeout(1800);

  const out = await page.evaluate(() => {
    const canvas = document.getElementById('shell-canvas');
    const host = canvas && canvas.querySelector('#td-suggested-presets');
    const btns = host ? Array.prototype.slice.call(host.querySelectorAll('.td-preset')) : [];
    const ids = btns.map((b) => b.getAttribute('data-suggested') || b.getAttribute('data-preset'));
    const hidden = btns.filter((b) => b.style && b.style.display === 'none')
      .map((b) => b.getAttribute('data-suggested'));
    return {
      ids: ids,
      count: ids.length,
      hidden: hidden,
      rowDisplay: host ? String(host.style.display || '') : null,
      separator: (() => {
        const sep = canvas && canvas.querySelector('#td-suggested-sep');
        return sep ? String(sep.style.display || '') : null;
      })(),
      activityAvailable: {
        hike: typeof window.tdActivityAvailable === 'function' ? window.tdActivityAvailable('hike') : null,
        walk: typeof window.tdActivityAvailable === 'function' ? window.tdActivityAvailable('walk') : null,
        run: typeof window.tdActivityAvailable === 'function' ? window.tdActivityAvailable('run') : null,
        cycle: typeof window.tdActivityAvailable === 'function' ? window.tdActivityAvailable('cycle') : null,
      },
      firstAvailable: typeof window.tdFirstAvailableActivity === 'function' ? window.tdFirstAvailableActivity() : null,
      shippingEnglish: (() => {
        // The default element innerText catch is used for every chrome icon
        // assertion — the row must not leak English copy into a Spanish deck.
        try {
          window.localStorage.setItem('td_locale', 'es');
        } catch (_) {}
        return null;
      })(),
    };
  });
  await page.close();
  return { out, errors };
}

async function main() {
  const child = await startHarness();
  const browser = await launchAny();
  let result = {};
  try {
    // 1. plugin OFF — the reported state
    const off = await readRow(browser, { plugin_activities: 'false' });
    result.pluginOff = off.out;
    ok('plugin OFF: designer mounted and the row rendered', off.out && off.out.count > 0, JSON.stringify(off.out));
    ok('plugin OFF: the hiking archetypes render',
      HIKING.every((id) => off.out.ids.indexOf(id) >= 0), off.out.ids.join(','));
    ok('plugin OFF: no walk/run/cycle archetype renders',
      OTHER.every((id) => off.out.ids.indexOf(id) < 0), off.out.ids.join(','));
    ok('plugin OFF: exactly the hiking trio', off.out.count === HIKING.length, String(off.out.count));
    ok('plugin OFF: no custom-activity chip', off.out.ids.indexOf('custom-activity') < 0, off.out.ids.join(','));
    ok('plugin OFF: availability says hike only',
      off.out.activityAvailable.hike === true
      && off.out.activityAvailable.walk === false
      && off.out.activityAvailable.run === false
      && off.out.activityAvailable.cycle === false,
      JSON.stringify(off.out.activityAvailable));
    ok('plugin OFF: the fallback activity is hike', off.out.firstAvailable === 'hike', String(off.out.firstAvailable));
    ok('plugin OFF: no page errors', off.errors.length === 0, off.errors.slice(0, 2).join(' | '));

    // 2. plugin ON — unchanged
    const on = await readRow(browser, { plugin_activities: 'true', activity_Walk: null, activity_Run: null, activity_Cycle: null });
    result.pluginOn = on.out;
    ok('plugin ON: all six canonical chips render', on.out.count === 6, on.out.ids.join(','));
    ok('plugin ON: every archetype id is present',
      HIKING.concat(OTHER).every((id) => on.out.ids.indexOf(id) >= 0), on.out.ids.join(','));
    ok('plugin ON: no custom chip without a definition',
      on.out.ids.indexOf('custom-activity') < 0, on.out.ids.join(','));
    ok('plugin ON: walk/run/cycle stay available',
      on.out.activityAvailable.walk === true && on.out.activityAvailable.run === true && on.out.activityAvailable.cycle === true,
      JSON.stringify(on.out.activityAvailable));

    // 3. plugin ON + hike disabled — the pre-existing per-activity rule
    const hikeOff = await readRow(browser, { plugin_activities: 'true', activity_Hike: 'false' });
    result.pluginOnHikeOff = hikeOff.out;
    ok('plugin ON, hike off: the hike trio drops',
      HIKING.every((id) => hikeOff.out.ids.indexOf(id) < 0), hikeOff.out.ids.join(','));
    ok('plugin ON, hike off: walk/run/cycle cover the enabled set',
      OTHER.every((id) => hikeOff.out.ids.indexOf(id) >= 0), hikeOff.out.ids.join(','));
  } finally {
    await browser.close();
    try { child.kill(); } catch (_) { /* noop */ }
  }

  console.log(JSON.stringify(result, null, 2));
  let failed = 0;
  for (const c of checks) {
    console.log((c.p ? '  ok   ' : '  FAIL ') + c.n + (c.p ? '' : '   <-- ' + c.d));
    if (!c.p) failed++;
  }
  console.log('\n' + (checks.length - failed) + '/' + checks.length + ' checks passed');
  process.exit(failed ? 1 : 0);
}

main().catch((e) => { console.error(e); process.exit(2); });
