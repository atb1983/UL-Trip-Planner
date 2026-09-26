'use strict';
/**
 * .freebuff/cc-cta-click.cjs — the PitchFullWidget compact-drawer footer
 * "Camp Checklist" CTA (data-pg-camp-checklist) in the REAL built app
 * (headless Chromium against the served public/ bundle).
 *
 * User report: the button is in the DOM but "is not working".
 *
 * What this measures, with a REAL trusted click (page.mouse, not el.click()):
 *   - the button has a non-zero on-screen box and is the topmost element at
 *     its own centre (so nothing covers it);
 *   - the click opens #cc-modal-container with #cc-list, .cc-row and the
 *     day buttons, at the --z-camp-modal band, topmost at viewport centre;
 *   - the sibling [data-pg-open-full] CTA, for contrast.
 *
 * Run: node .freebuff/cc-cta-click.cjs    (exit 0 = all checks pass)
 */
const { spawn } = require('child_process');
const path = require('path');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..');
const PORT = 4997;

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

/** An overnight, pro-tier, ACTIVE trip started today. */
const SEED = () => {
  try {
    window.localStorage.setItem('user_tier', 'pro');
    window.localStorage.setItem('td_shell_designer_draft', JSON.stringify({
      name: 'Overnight Camp', origin: 'Ciudad Real', activity: 'hike',
      tripType: 'overnight', isOvernight: true, durationDays: 2,
      distance: 8, intensity: 'mod',
      startDate: new Date(Date.now() - 30 * 60000).toISOString(),
    }));
    window.localStorage.setItem('td_active_trip_confirm_state',
      JSON.stringify({ weatherConfirmed: true, packedComplete: true, hazardsAcknowledged: true, tripState: 'active' }));
    window.localStorage.setItem('mission_deployed_at', String(Date.now() - 30 * 60000));
    window.localStorage.setItem('plugin_weather', 'true');
    window.localStorage.setItem('plugin_pitch', 'true');
    window.localStorage.setItem('plugin_celestial', 'true');
  } catch (e) { return 'seed failed: ' + e.message; }
  return 'seeded';
};

const MOUNT = () => {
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
          hourly: [{ dt: Math.floor(now / 1000) + 19 * 3600, slot: { temp: 7, wind: 12, windDeg: 200, rain: 0 } }],
        }],
      };
    },
  };
  const host = document.createElement('div');
  host.id = 'pg-harness';
  host.style.cssText = 'position:fixed;left:0;top:0;width:520px;height:900px;overflow:auto;z-index:1;background:#0b1220;';
  document.body.appendChild(host);
  window.mountPitchSubPanel(host, {});
  return { len: document.getElementById('pg-harness').innerHTML.length };
};

const READ = () => {
  const host = document.getElementById('pg-harness');
  const btn = host && host.querySelector('[data-pg-camp-checklist]');
  if (!btn) return { found: false, hostLen: host ? host.innerHTML.length : -1 };
  btn.scrollIntoView({ block: 'center' });
  const r = btn.getBoundingClientRect();
  const cx = r.left + r.width / 2;
  const cy = r.top + r.height / 2;
  const top = document.elementFromPoint(cx, cy);
  return {
    found: true,
    rect: { w: Math.round(r.width), h: Math.round(r.height), x: Math.round(r.left), y: Math.round(r.top) },
    display: getComputedStyle(btn).display,
    visibility: getComputedStyle(btn).visibility,
    pointerEvents: getComputedStyle(btn).pointerEvents,
    topAtCentre: top ? (top.className || top.tagName) : null,
    topIsButton: top === btn || !!(top && btn.contains(top)),
    cx: Math.round(cx), cy: Math.round(cy),
  };
};

const MODAL = () => {
  const c = document.getElementById('cc-modal-container');
  if (!c) return { found: false };
  const bd = c.querySelector('.cc-modal-backdrop');
  const cs = bd ? getComputedStyle(bd) : null;
  const t = document.elementFromPoint(innerWidth / 2, innerHeight / 2);
  return {
    found: true,
    rows: c.querySelectorAll('.cc-row').length,
    days: c.querySelectorAll('[data-cc-day]').length,
    hasList: !!c.querySelector('#cc-list'),
    title: (c.querySelector('.cc-modal-title') || {}).textContent || null,
    position: cs && cs.position, zIndex: cs && cs.zIndex, display: cs && cs.display,
    rect: bd ? bd.getBoundingClientRect().toJSON() : null,
    topAtCentre: t ? (t.className || t.tagName) : null,
    topInsideModal: !!(t && c.contains(t)),
  };
};

(async () => {
  const server = await startHarness();
  const browser = await launchAny();
  try {
    const page = await browser.newPage({ viewport: { width: 1100, height: 1600 } });
    const errors = [];
    const logs = [];
    page.on('pageerror', (e) => errors.push(String((e && e.message) || e)));
    page.on('console', (m) => { if (m.type() === 'error') logs.push(m.text()); });
    await page.addInitScript(SEED);
    await page.goto('http://127.0.0.1:' + PORT + '/', { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => typeof window.mountPitchSubPanel === 'function', null, { timeout: 20000 });
    await page.evaluate(() => { window.globalGetUserTier = function () { return 'pro'; }; });
    const mounted = await page.evaluate(MOUNT);
    await page.waitForTimeout(600);
    await page.evaluate(() => {
      try { window.globalCloseSharedModal('smc-server-error'); } catch (_) {}
      document.querySelectorAll('.shared-modal-overlay').forEach((el) => el.remove());
    });
    await page.waitForTimeout(200);

    const before = await page.evaluate(READ);
    ok('the CTA renders in the drawer footer', before.found, JSON.stringify(before.rect || {}));
    ok('the CTA has a real 44px+ box', before.found && before.rect && before.rect.h >= 44, before.rect && before.rect.h);
    ok('nothing covers the CTA', before.topIsButton, 'topmost=' + before.topAtCentre);

    // A REAL trusted click at the button's own centre.
    if (before.found) {
      await page.mouse.click(before.cx, before.cy);
      await page.waitForTimeout(500);
    }
    const modal = await page.evaluate(MODAL);
    ok('the click opens the camp-checklist dialog', modal.found, JSON.stringify(modal).slice(0, 300));
    ok('the dialog lists the 8 checklist rows', modal.found && modal.rows === 8, modal.rows);
    ok('the dialog shows the trip day tabs', modal.found && modal.days >= 1, modal.days);
    ok('the dialog paints at the camp-modal band', modal.found && modal.position === 'fixed' && String(modal.zIndex) !== '' && modal.zIndex !== 'auto', modal.position + '/' + modal.zIndex);
    ok('the dialog is the topmost thing on screen', modal.topInsideModal, 'topmost=' + modal.topAtCentre);

    // For contrast: the sibling CTA, after closing.
    await page.evaluate(() => { const c = document.getElementById('cc-modal-container'); if (c) c.remove(); });
    const full = await page.evaluate(() => {
      const b = document.querySelector('[data-pg-open-full]');
      if (!b) return null;
      b.scrollIntoView({ block: 'center' });
      const r = b.getBoundingClientRect();
      return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) };
    });
    let opened = null;
    if (full) {
      await page.evaluate(() => { window.__fullOpened = 0; window.pitchGuideOpenFullPanel = function () { window.__fullOpened++; }; });
      await page.mouse.click(full.x, full.y);
      await page.waitForTimeout(300);
      opened = await page.evaluate(() => window.__fullOpened);
    }
    ok('the sibling "open full guide" CTA fires (contrast)', opened === 1, 'calls=' + opened);

    console.log('\n== camp-checklist CTA (real click) ==');
    console.log('pre :', JSON.stringify(before));
    console.log('post:', JSON.stringify(modal));
    console.log('pageerrors:', JSON.stringify(errors.slice(0, 6), null, 0));
    console.log('console.error:', JSON.stringify(logs.filter((t) => /Pitch|CampChecklist|cc-/i.test(t)).slice(0, 6), null, 0));
  } finally {
    await browser.close().catch(() => {});
    server.kill('SIGKILL');
  }

  let fail = 0;
  for (const c of checks) {
    if (!c.p) fail++;
    console.log((c.p ? 'PASS ' : 'FAIL ') + c.n + (c.d ? '  — ' + c.d : ''));
  }
  console.log('\n' + (checks.length - fail) + '/' + checks.length + ' checks passed');
  process.exit(fail ? 1 : 0);
})();
