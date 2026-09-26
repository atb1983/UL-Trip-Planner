'use strict';
/**
 * .freebuff/cc-cta-mounts.cjs — where does the PitchFullWidget drawer footer
 * "Camp Checklist" CTA (data-pg-camp-checklist) survive, and where does its
 * listener die?
 *
 * The CTA is emitted + bound by _renderFullGuideCta/_bindFullGuideCta, and
 * _bindFullGuideCta is called from the two tail statements of _renderInto. So
 * any path that rewrites body.innerHTML WITHOUT re-entering _renderInto hands
 * back the markup with DEAD buttons. This walks every real mount context:
 *
 *   A. mountPitchSubPanel (inspector sub-panel / modal overlay)
 *   B. mountPitchFull into a bare slot carrying PitchFullTemplate
 *   C. through WidgetRegistry into a real .widget slot (dashboard card)
 *   D. C again after a registry refresh (the re-render hazard)
 *
 * Each step: read the button's box, click it for real, and report whether
 * #cc-modal-container appeared.
 *
 * Run: node .freebuff/cc-cta-mounts.cjs    (exit 0 = every context works)
 */
const { spawn } = require('child_process');
const path = require('path');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..');
const PORT = 4998;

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

// (inlined into MOUNT — page.evaluate serializes the function body, so it
// cannot close over anything in this file.)
const HOST_CSS = 'position:fixed;left:0;top:0;width:520px;height:900px;overflow:auto;z-index:1;background:#0b1220;';
const HOST_CSS_INLINE = 'position:fixed;left:0;top:0;width:520px;height:900px;overflow:auto;z-index:1;background:#0b1220;';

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
  const out = {};
  const mkHost = (id) => {
    const el = document.createElement('div');
    el.id = id;
    el.style.cssText = 'position:fixed;left:0;top:0;width:520px;height:900px;overflow:auto;z-index:1;background:#0b1220;';
    document.body.appendChild(el);
    return el;
  };

  // A. sub-panel / modal overlay
  const a = mkHost('pg-A');
  window.mountPitchSubPanel(a, {});
  out.A = a.innerHTML.length;

  // B. bare slot carrying PitchFullTemplate (the inspector template body)
  const b = mkHost('pg-B');
  b.innerHTML = window.PitchFullTemplate;
  window.mountPitchFull(b);
  out.B = b.innerHTML.length;

  // C. through the WidgetRegistry, in a real .widget card
  const wrap = document.createElement('div');
  wrap.className = 'widget';
  wrap.id = 'pg-C-card';
  wrap.style.cssText = 'position:fixed;left:0;top:0;width:520px;height:900px;overflow:auto;z-index:1;background:#0b1220;';
  document.body.appendChild(wrap);
  const slot = document.createElement('div');
  slot.className = 'widget-content';
  slot.id = 'slot-pg-probe';
  wrap.appendChild(slot);
  const reg = window.WidgetRegistry;
  out.hasRegistry = !!reg;
  try {
    if (reg && typeof reg.mount === 'function') reg.mount('PitchFull', slot);
    else window.mountPitchFull(slot);
  } catch (e) { out.Cerr = String(e && e.message || e); }
  out.C = slot.innerHTML.length;
  return out;
};

/** Click the CTA inside `root` for real; report whether the dialog opened. */
const CLICK = (rootSel) => {
  const root = document.querySelector(rootSel);
  if (!root) return { found: false, why: 'no root' };
  const btn = root.querySelector('[data-pg-camp-checklist]');
  if (!btn) return { found: false, why: 'no button', rootLen: root.innerHTML.length };
  btn.scrollIntoView({ block: 'center' });
  const r = btn.getBoundingClientRect();
  const x = Math.round(r.left + r.width / 2);
  const y = Math.round(r.top + r.height / 2);
  const top = document.elementFromPoint(x, y);
  const box = { w: Math.round(r.width), h: Math.round(r.height) };
  const cover = top && top !== btn && !btn.contains(top) ? (top.className || top.tagName) : null;
  btn.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
  const c = document.getElementById('cc-modal-container');
  if (c) c.remove();
  return { found: true, box: box, cover: cover, opened: !!c, rows: c ? c.querySelectorAll('.cc-row').length : 0 };
};

const REFRESH = () => {
  const slot = document.getElementById('slot-pg-probe');
  const reg = window.WidgetRegistry;
  const out = { via: null };
  try {
    if (reg && typeof reg.refresh === 'function') { out.via = 'refresh'; reg.refresh('PitchFull', slot); }
    else { out.via = 'manual-remount'; window.mountPitchFull(slot); }
  } catch (e) { out.err = String(e && e.message || e); }
  out.slotLen = slot ? slot.innerHTML.length : -1;
  return out;
};

(async () => {
  const server = await startHarness();
  const browser = await launchAny();
  const results = {};
  try {
    const page = await browser.newPage({ viewport: { width: 1100, height: 1600 } });
    const errors = [];
    page.on('pageerror', (e) => errors.push(String((e && e.message) || e)));
    page.on('console', (m) => { if (m.type() === 'error') results.consoleError = (results.consoleError || []).concat(m.text()); });
    await page.addInitScript(SEED);
    await page.goto('http://127.0.0.1:' + PORT + '/', { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => typeof window.mountPitchSubPanel === 'function' && window.WidgetRegistry, null, { timeout: 20000 });
    await page.evaluate(() => { window.globalGetUserTier = function () { return 'pro'; }; });
    results.mount = await page.evaluate(MOUNT);
    await page.waitForTimeout(600);
    await page.evaluate(() => {
      try { window.globalCloseSharedModal('smc-server-error'); } catch (_) {}
      document.querySelectorAll('.shared-modal-overlay').forEach((el) => el.remove());
    });
    await page.waitForTimeout(200);

    results.A = await page.evaluate(CLICK, '#pg-A');
    results.B = await page.evaluate(CLICK, '#pg-B');
    results.C = await page.evaluate(CLICK, '#pg-C-card');
    results.refresh = await page.evaluate(REFRESH);
    await page.waitForTimeout(200);
    results.D = await page.evaluate(CLICK, '#pg-C-card');
    results.pageerrors = errors.slice(0, 8);
  } finally {
    await browser.close().catch(() => {});
    server.kill('SIGKILL');
  }

  ok('A. sub-panel mount: CTA opens the dialog', results.A && results.A.opened, JSON.stringify(results.A));
  ok('B. mountPitchFull on a template slot: CTA opens', results.B && results.B.opened, JSON.stringify(results.B));
  ok('C. WidgetRegistry mount: CTA opens', results.C && results.C.opened, JSON.stringify(results.C));
  ok('D. after a registry refresh the CTA still opens', results.D && results.D.opened,
    JSON.stringify(results.D) + ' refresh=' + JSON.stringify(results.refresh));

  console.log('\n== results ==');
  console.log(JSON.stringify(results, null, 2));
  let fail = 0;
  for (const c of checks) {
    if (!c.p) fail++;
    console.log((c.p ? 'PASS ' : 'FAIL ') + c.n + (c.d ? '  — ' + c.d : ''));
  }
  console.log('\n' + (checks.length - fail) + '/' + checks.length + ' checks passed');
  process.exit(fail ? 1 : 0);
})();
