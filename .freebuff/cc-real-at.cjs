'use strict';
/**
 * .freebuff/cc-real-at.cjs — reach the REAL Active Trip screen in the harness
 * and report what the app itself offers for getting into it (routes, nav
 * targets, the deployed-rail entry points), so the Pitch Guide panel can be
 * opened the way a user opens it.
 *
 * Read-only reconnaissance: it navigates, lists candidate entry points, and
 * dumps which pitch seams exist on window. It clicks nothing destructive.
 *
 * Run: node .freebuff/cc-real-at.cjs
 */
const { spawn } = require('child_process');
const path = require('path');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..');
const PORT = 5000;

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

const SEED = () => {
  try {
    window.localStorage.setItem('user_tier', 'pro');
    window.localStorage.setItem('td_shell_designer_draft', JSON.stringify({
      name: 'Overnight Camp', origin: 'Ciudad Real', activity: 'hike',
      tripType: 'overnight', isOvernight: true, durationDays: 2, distance: 8,
      startDate: new Date(Date.now() - 30 * 60000).toISOString(),
    }));
    window.localStorage.setItem('td_active_trip_confirm_state',
      JSON.stringify({ weatherConfirmed: true, packedComplete: true, hazardsAcknowledged: true, tripState: 'active' }));
    window.localStorage.setItem('mission_deployed_at', String(Date.now() - 30 * 60000));
    ['plugin_weather', 'plugin_pitch', 'plugin_celestial', 'plugin_journal', 'plugin_gearManager']
      .forEach((k) => window.localStorage.setItem(k, 'true'));
  } catch (e) { /* seed best-effort */ }
};

/** What does the booted shell expose for reaching the Active Trip view? */
const SURVEY = () => {
  const links = Array.prototype.slice.call(document.querySelectorAll('a[href]'))
    .map((a) => a.getAttribute('href'))
    .filter((h, i, arr) => h && arr.indexOf(h) === i)
    .slice(0, 40);
  const navs = Array.prototype.slice.call(document.querySelectorAll('[data-view],[data-route],[data-tab],[data-nav],[data-rail-tab]'))
    .map((el) => ({
      tag: el.tagName,
      view: el.getAttribute('data-view'),
      route: el.getAttribute('data-route'),
      tab: el.getAttribute('data-tab'),
      nav: el.getAttribute('data-nav'),
      rail: el.getAttribute('data-rail-tab'),
      text: String(el.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 30),
    })).slice(0, 40);
  const seams = {};
  ['globalShowPanel', 'globalNavigate', 'globalMountRail', 'mountActiveTripFull', 'mountPitchFull',
    'mountPitchSubPanel', 'globalRightInspector', 'WidgetRegistry', 'atReadTripDraft', 'atActiveTripOverdue',
    'globalIsPluginEnabled', 'globalGetUserTier', 'globalOpenActiveTripMap', 'atWxService',
    'pitchGuideOpenFullPanel', 'globalCloseSharedModal', 'UL_ICONS']
    .forEach((k) => { seams[k] = typeof window[k]; });
  return {
    url: location.href,
    views: Array.prototype.slice.call(document.querySelectorAll('[id^="view-"], .view, #view'))
      .map((el) => el.id || el.className).slice(0, 20),
    links: links,
    navs: navs,
    seams: seams,
    railTabs: Array.prototype.slice.call(document.querySelectorAll('.rail-tab, [class*="rail"] [role="tab"]'))
      .map((el) => String(el.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 20)).slice(0, 30),
  };
};

(async () => {
  const server = await startHarness();
  const browser = await launchAny();
  let out = {};
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
    const errors = [];
    page.on('pageerror', (e) => errors.push(String((e && e.message) || e)));
    await page.addInitScript(SEED);
    await page.goto('http://127.0.0.1:' + PORT + '/', { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => !!window.WidgetRegistry, null, { timeout: 20000 });
    await page.evaluate(() => { window.globalGetUserTier = function () { return 'pro'; }; });
    await page.waitForTimeout(1500);
    await page.evaluate(() => {
      try { window.globalCloseSharedModal('smc-server-error'); } catch (_) {}
      document.querySelectorAll('.shared-modal-overlay').forEach((el) => el.remove());
    });
    out.landing = await page.evaluate(SURVEY);

    // Try the documented entry points, in order, and see which one lands.
    const attempts = [
      ['globalNavigate("active-trip")', 'globalNavigate', ['active-trip', 'active']],
      ['globalNavigate("activetrip")', 'globalNavigate', ['activetrip']],
      ['location.hash', null, null],
    ];
    out.attempts = [];
    for (const [label, fn, args] of attempts) {
      let r;
      if (fn) {
        r = await page.evaluate(([f, a]) => {
          try { return String(window[f] && window[f].apply(null, a)); } catch (e) { return 'threw: ' + e.message; }
        }, [fn, args]);
      } else {
        await page.evaluate(() => { location.hash = '#/active-trip'; });
        r = 'hash set';
      }
      await page.waitForTimeout(1200);
      const has = await page.evaluate(() => ({
        pitchPanel: !!document.getElementById('at-insp-pitch'),
        ctaCount: document.querySelectorAll('[data-pg-camp-checklist]').length,
        atRoot: !!document.querySelector('.at-shell, #active-trip-view, [id*="active-trip"]'),
        hash: location.hash,
      }));
      out.attempts.push({ label: label, result: r, has: has });
      if (has.ctaCount > 0) break;
    }
    out.errors = errors.slice(0, 6);
  } finally {
    await browser.close().catch(() => {});
    server.kill('SIGKILL');
  }
  console.log(JSON.stringify(out, null, 2).slice(0, 8000));
})();
