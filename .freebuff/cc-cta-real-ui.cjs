'use strict';
/**
 * .freebuff/cc-cta-real-ui.cjs — the Camp Checklist CTA (data-pg-camp-checklist)
 * wherever the REAL app shell actually renders it, clicked with a real mouse.
 *
 * The synthetic-host probes mount the widget by hand; this one never mounts
 * anything. It boots the logged-in shell on a seeded ACTIVE overnight pro trip,
 * asks the app itself to show the Pitch panel (globalShowPanel('pitch'), the
 * deployed rail route), finds the CTA in the document, and clicks it for real.
 *
 * Run: node .freebuff/cc-cta-real-ui.cjs    (exit 0 = the real UI opens it)
 */
const { spawn } = require('child_process');
const path = require('path');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..');
const PORT = 4999;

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
    window.localStorage.setItem('plugin_journal', 'true');
    window.localStorage.setItem('plugin_gearManager', 'true');
  } catch (e) { return 'seed failed: ' + e.message; }
  return 'seeded';
};

/** Where does the CTA live in the real document, and what is on top of it? */
const LOCATE = () => {
  const btns = Array.prototype.slice.call(document.querySelectorAll('[data-pg-camp-checklist]'));
  const out = btns.map((b) => {
    const r = b.getBoundingClientRect();
    let chain = [];
    for (let n = b; n && n !== document.body && chain.length < 6; n = n.parentElement) {
      chain.push((n.id ? '#' + n.id : '') + (n.className && typeof n.className === 'string' ? '.' + n.className.trim().split(/\s+/).join('.') : ''));
    }
    return {
      chain: chain.join(' < '),
      box: { w: Math.round(r.width), h: Math.round(r.height), x: Math.round(r.left), y: Math.round(r.top) },
      visible: !!(r.width && r.height),
      inViewport: r.top >= 0 && r.bottom <= innerHeight,
      overflowAncestor: (() => {
        for (let n = b.parentElement; n && n !== document.body; n = n.parentElement) {
          const cs = getComputedStyle(n);
          if (/auto|scroll|hidden/.test(cs.overflowY + ' ' + cs.overflow)) {
            return (n.id ? '#' + n.id : '.' + String(n.className).trim().split(/\s+/).join('.')) + ' (' + cs.overflowY + ', ' + n.getBoundingClientRect().height + 'px, scrollH ' + n.scrollHeight + ')';
          }
        }
        return null;
      })(),
    };
  });
  // Anything painted OVER the first CTA's centre?
  const overlays = [];
  if (btns[0]) {
    btns[0].scrollIntoView({ block: 'center' });
    const r = btns[0].getBoundingClientRect();
    const x = Math.round(r.left + r.width / 2);
    const y = Math.round(r.top + r.height / 2);
    const stack = document.elementsFromPoint(x, y).slice(0, 6).map((el) => {
      const cs = getComputedStyle(el);
      return (el.id ? '#' + el.id : el.tagName + (typeof el.className === 'string' && el.className ? '.' + el.className.trim().split(/\s+/)[0] : ''))
        + ' z=' + cs.zIndex + ' pe=' + cs.pointerEvents + ' pos=' + cs.position;
    });
    overlays.push({ at: [x, y], stack: stack });
  }
  const loaders = Array.prototype.slice.call(document.querySelectorAll('#loader, .loader, .app-loader, [class*="loading-overlay"]'))
    .map((el) => {
      const cs = getComputedStyle(el);
      return { id: el.id || null, cls: String(el.className), display: cs.display, z: cs.zIndex, pe: cs.pointerEvents, vis: cs.visibility };
    })
    .filter((l) => l.display !== 'none' && l.vis !== 'hidden');
  return { count: btns.length, btns: out, overlays: overlays, visibleLoaders: loaders };
};

const SHOW_PITCH = () => {
  const out = {};
  try { if (typeof window.globalShowPanel === 'function') { out.shown = window.globalShowPanel('pitch'); } }
  catch (e) { out.err = String(e && e.message || e); }
  try { if (window.globalRightInspector && window.globalRightInspector.mountPanel) { out.mounted = window.globalRightInspector.mountPanel('pitch', null, { push: true }); } }
  catch (e) { out.err2 = String(e && e.message || e); }
  return out;
};

(async () => {
  const server = await startHarness();
  const browser = await launchAny();
  const out = {};
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
    const errors = [];
    page.on('pageerror', (e) => errors.push(String((e && e.message) || e)));
    await page.addInitScript(SEED);
    await page.goto('http://127.0.0.1:' + PORT + '/', { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => !!window.mountPitchFull && !!window.WidgetRegistry, null, { timeout: 20000 });
    await page.evaluate(() => { window.globalGetUserTier = function () { return 'pro'; }; });
    await page.waitForTimeout(1200);
    await page.evaluate(() => {
      try { window.globalCloseSharedModal('smc-server-error'); } catch (_) {}
      document.querySelectorAll('.shared-modal-overlay').forEach((el) => el.remove());
    });
    out.landingCtas = await page.evaluate(LOCATE);
    out.show = await page.evaluate(SHOW_PITCH);
    await page.waitForTimeout(900);
    out.afterShow = await page.evaluate(LOCATE);

    // Real mouse click on the first CTA found.
    const loc = out.afterShow;
    if (loc.count) {
      const target = await page.evaluate(() => {
        const b = document.querySelector('[data-pg-camp-checklist]');
        b.scrollIntoView({ block: 'center' });
        const r = b.getBoundingClientRect();
        return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) };
      });
      await page.mouse.click(target.x, target.y);
      await page.waitForTimeout(600);
      out.after = await page.evaluate(() => {
        const c = document.getElementById('cc-modal-container');
        if (!c) return { found: false };
        const bd = c.querySelector('.cc-modal-backdrop');
        const t = document.elementFromPoint(innerWidth / 2, innerHeight / 2);
        return {
          found: true,
          rows: c.querySelectorAll('.cc-row').length,
          days: c.querySelectorAll('[data-cc-day]').length,
          z: bd ? getComputedStyle(bd).zIndex : null,
          topInside: !!(t && c.contains(t)),
          top: t ? (t.className || t.tagName) : null,
        };
      });
    }
    out.errors = errors.slice(0, 8);
  } finally {
    await browser.close().catch(() => {});
    server.kill('SIGKILL');
  }

  ok('the real app renders the Camp Checklist CTA', out.afterShow && out.afterShow.count > 0,
    'count=' + (out.afterShow && out.afterShow.count));
  ok('the CTA has a real on-screen box', !!(out.afterShow && out.afterShow.btns[0] && out.afterShow.btns[0].visible),
    JSON.stringify(out.afterShow && out.afterShow.btns[0]));
  ok('a real click opens the camp-checklist dialog', !!(out.after && out.after.found), JSON.stringify(out.after));
  ok('the dialog is topmost, not buried under a loader', !!(out.after && out.after.topInside),
    'top=' + (out.after && out.after.top) + ' loaders=' + JSON.stringify(out.afterShow && out.afterShow.visibleLoaders));

  console.log('\n== real-UI probe ==');
  console.log(JSON.stringify(out, null, 2).slice(0, 6000));
  let fail = 0;
  for (const c of checks) {
    if (!c.p) fail++;
    console.log((c.p ? 'PASS ' : 'FAIL ') + c.n + (c.d ? '  — ' + c.d : ''));
  }
  console.log('\n' + (checks.length - fail) + '/' + checks.length + ' checks passed');
  process.exit(fail ? 1 : 0);
})();
