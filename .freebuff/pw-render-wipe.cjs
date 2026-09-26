'use strict';
/**
 * .freebuff/pw-render-wipe.cjs — does the Pitch card's Camp Checklist button
 * survive a markup rewrite? (The class the drawer already fixed.)
 *
 * The AT itself documents that "async renders wipe the ⋯ menu" and re-attaches
 * the WAM after mount — i.e. a widget card's children get rebuilt by something
 * other than the widget's own mount. PitchWidget binds #pwBtnCampChecklist to
 * the NODE (slotEl.querySelector(...).addEventListener), so any such rewrite
 * leaves the markup identical and the button inert: "visible, focusable and
 * completely inert" — the exact shape of the user's report
 * ('<button class="pw-btn" id="pwBtnCampChecklist">🏕️ Camp Checklist</button>
 * this is not working'). PitchFullWidget was fixed for this class by owning the
 * click on the drawer BODY (see _bindFullGuideCta).
 *
 * Run: node .freebuff/pw-render-wipe.cjs   (exit 0 = the button survives)
 */
const { spawn } = require('child_process');
const path = require('path');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..');
const PORT = 5004;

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
    window.localStorage.setItem('plugin_pitch', 'true');
    window.localStorage.setItem('plugin_weather', 'true');
    window.localStorage.setItem('td_shell_designer_draft', JSON.stringify({
      name: 'Overnight Camp', origin: 'Ciudad Real', activity: 'hike',
      tripType: 'overnight', isOvernight: true, durationDays: 2,
      distance: 8, startDate: new Date().toISOString(),
    }));
    var now = Math.floor(Date.now() / 1000);
    window.__tdWeatherService = {
      getWeatherData: function () {
        return {
          current: { temp: 9, wind: 14, windDeg: 210, gust: 22, rain: 0, humidity: 60 },
          days: [{
            dt: now, actualHigh: 14, actualLow: 4,
            start: { temp: 9, wind: 14, windDeg: 210 },
            peak: { temp: 14, wind: 18, windDeg: 220 },
            cold: { temp: 4, wind: 8, windDeg: 200 },
            hourly: [{ dt: now + 19 * 3600, slot: { temp: 7, wind: 12, windDeg: 200, rain: 0 } }],
          }],
        };
      },
    };
  } catch (e) { return 'seed failed: ' + e.message; }
  return 'seeded';
};

const MOUNT = () => {
  const host = document.createElement('div');
  host.id = 'rw-host';
  host.style.cssText = 'position:relative;width:420px;background:#0b1220;z-index:1';
  const slot = document.createElement('div');
  slot.id = 'rw-slot';
  host.appendChild(slot);
  document.body.appendChild(host);
  window.mountPitchWidget(slot, {});
  const btn = slot.querySelector('#pwBtnCampChecklist');
  const r = btn ? btn.getBoundingClientRect() : null;
  return { btn: !!btn, box: r ? [Math.round(r.width), Math.round(r.height)] : null };
};

const WIPE = () => {
  const slot = document.getElementById('rw-slot');
  const before = slot.innerHTML.length;
  // The wipe shape: the same markup is re-written by another render path, so
  // the slot looks identical while every listener attached to a node inside it
  // is gone.
  slot.innerHTML = slot.innerHTML;
  const btn = slot.querySelector('#pwBtnCampChecklist');
  return { before: before, after: slot.innerHTML.length, btn: !!btn, same: before === slot.innerHTML.length };
};

(async () => {
  const server = await startHarness();
  const browser = await launchAny();
  const errors = [];
  try {
    const page = await browser.newPage({ viewport: { width: 1100, height: 1000 } });
    page.on('pageerror', (e) => errors.push(String((e && e.message) || e)));
    await page.addInitScript(SEED);
    await page.goto('http://127.0.0.1:' + PORT + '/', { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => typeof window.mountPitchWidget === 'function', null, { timeout: 30000 });
    await page.evaluate(() => {
      document.querySelectorAll('.shared-modal-overlay').forEach((el) => el.remove());
      const l = document.getElementById('loader');
      if (l) { l.classList.add('hidden'); l.style.display = 'none'; }
    });

    const mounted = await page.evaluate(MOUNT);
    ok('the card paints the Camp Checklist button', mounted.btn, JSON.stringify(mounted.box));

    // 1) Baseline: the freshly mounted button works.
    await page.locator('#rw-slot #pwBtnCampChecklist').click({ timeout: 8000 });
    await page.waitForTimeout(250);
    const first = await page.evaluate(() => !!document.getElementById('cc-modal-container'));
    ok('a real click on the freshly mounted button opens the dialog', first);
    await page.evaluate(() => {
      const c = document.getElementById('cc-modal-container');
      if (c) c.remove();
    });

    // 2) Rewrite the markup the way a non-mount render path does, then click
    //    the SAME visible button.
    const wiped = await page.evaluate(WIPE);
    ok('the rewrite leaves the button in the markup', wiped.btn && wiped.same, JSON.stringify(wiped));

    let clickErr = null;
    try {
      await page.locator('#rw-slot #pwBtnCampChecklist').click({ timeout: 5000, force: true });
    } catch (e) { clickErr = String(e && e.message).split('\n')[0]; }
    await page.waitForTimeout(250);
    const after = await page.evaluate(() => ({
      opened: !!document.getElementById('cc-modal-container'),
      bodyTail: document.body.lastElementChild && (document.body.lastElementChild.id || document.body.lastElementChild.tagName),
    }));
    console.log('  click after wipe:', clickErr || 'ok', JSON.stringify(after));
    ok('the button still answers a click after the rewrite (no dead markup)', after.opened, JSON.stringify(after));
    ok('no page errors', errors.length === 0, JSON.stringify(errors.slice(0, 3)));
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
