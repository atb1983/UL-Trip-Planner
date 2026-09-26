'use strict';
/**
 * .freebuff/cc-widget-flow.cjs — the Pitch card's Camp Checklist button from
 * click to dismissal, in the served app: does the DIALOG work, not just open?
 *
 * User report: '<button class="pw-btn" id="pwBtnCampChecklist">🏕️ Camp
 * Checklist</button> this is not working'. The prior probes prove the click
 * opens the dialog. This one exercises what a user does next — toggle a row,
 * switch the trip day, reset the day, close with Escape — and reports every
 * step plus the persisted state, so "not working" can be located.
 *
 * Run: node .freebuff/cc-widget-flow.cjs    (exit 0 = every step works)
 */
const { spawn } = require('child_process');
const path = require('path');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..');
const PORT = 5003;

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
      tripType: 'overnight', isOvernight: true, durationDays: 3,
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
  host.id = 'ccf-host';
  host.style.cssText = 'position:relative;width:420px;background:#0b1220;z-index:1';
  const slot = document.createElement('div');
  slot.id = 'ccf-slot';
  host.appendChild(slot);
  document.body.appendChild(host);
  window.mountPitchWidget(slot, {});
  const btn = slot.querySelector('#pwBtnCampChecklist');
  const r = btn ? btn.getBoundingClientRect() : null;
  return { btn: !!btn, box: r ? [Math.round(r.width), Math.round(r.height)] : null };
};

const READ_MODAL = () => {
  const c = document.getElementById('cc-modal-container');
  if (!c) return { found: false, bodyLast: document.body.lastElementChild && (document.body.lastElementChild.id || document.body.lastElementChild.tagName) };
  const rows = Array.prototype.map.call(c.querySelectorAll('.cc-row'), (r) => ({
    key: r.getAttribute('data-cc-key'),
    checked: r.getAttribute('aria-checked'),
    done: r.classList.contains('is-done'),
    label: (r.querySelector('.cc-label') || {}).textContent,
  }));
  const tabs = Array.prototype.map.call(c.querySelectorAll('[data-cc-day]'), (b) => ({
    day: b.getAttribute('data-cc-day'),
    pct: (b.querySelector('.cc-day-pct') || {}).textContent,
    active: b.classList.contains('active'),
    pressed: b.getAttribute('aria-pressed'),
  }));
  return {
    found: true,
    rows: rows.length,
    checked: rows.filter((r) => r.checked === 'true').length,
    firstLabel: rows[0] && rows[0].label,
    tabs: tabs.length,
    tabPcts: tabs.map((t) => t.pct),
    activeTab: (tabs.filter((t) => t.active)[0] || {}).day,
    stored: (function () { try { return window.localStorage.getItem('td_pitch_camp_checklist'); } catch (e) { return null; } })(),
  };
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
      window.localStorage.removeItem('td_pitch_camp_checklist');
    });
    const mounted = await page.evaluate(MOUNT);
    ok('the card paints the Camp Checklist button', mounted.btn, JSON.stringify(mounted.box));

    await page.locator('#ccf-slot #pwBtnCampChecklist').click({ timeout: 8000 });
    await page.waitForTimeout(250);
    const opened = await page.evaluate(READ_MODAL);
    ok('the click opens the dialog', opened.found, JSON.stringify(opened).slice(0, 200));
    ok('the dialog lists 8 checklist rows', opened.rows === 8, opened.rows);
    ok('the dialog offers one tab per trip day (3)', opened.tabs === 3, opened.tabs);

    // Toggle the first row.
    await page.locator('#cc-modal-container .cc-row').first().click({ timeout: 5000 });
    await page.waitForTimeout(200);
    const toggled = await page.evaluate(READ_MODAL);
    ok('clicking a row ticks it', toggled.checked === 1, JSON.stringify({ checked: toggled.checked, stored: toggled.stored }));
    ok('the tick is persisted under td_pitch_camp_checklist',
      !!toggled.stored && /"pitch"\s*:\s*true/.test(toggled.stored), toggled.stored);

    // Switch to trip day 2 — day 1's tick must not leak in.
    await page.locator('#cc-modal-container [data-cc-day="1"]').click({ timeout: 5000 });
    await page.waitForTimeout(200);
    const day2 = await page.evaluate(READ_MODAL);
    ok('the day tab switches the list to that day', day2.activeTab === '1', day2.activeTab);
    ok('the new day starts unchecked', day2.checked === 0, day2.checked);

    // Tick one row on day 2, then reset that day.
    await page.locator('#cc-modal-container .cc-row').first().click({ timeout: 5000 });
    await page.waitForTimeout(150);
    await page.locator('#cc-modal-container #cc-reset').click({ timeout: 5000 });
    await page.waitForTimeout(200);
    const reset = await page.evaluate(READ_MODAL);
    ok('reset clears the current day only', reset.checked === 0 && /"pitch"\s*:\s*true/.test(String(reset.stored)),
      JSON.stringify({ checked: reset.checked, stored: reset.stored }));

    // Escape must dismiss the dialog.
    await page.keyboard.press('Escape');
    await page.waitForTimeout(250);
    const closed = await page.evaluate(() => ({
      stillThere: !!document.getElementById('cc-modal-container'),
      bodyLast: document.body.lastElementChild && (document.body.lastElementChild.id || document.body.lastElementChild.tagName),
    }));
    ok('Escape dismisses the dialog', closed.stillThere === false, JSON.stringify(closed));

    // Re-open: the stored tick must come back.
    await page.locator('#ccf-slot #pwBtnCampChecklist').click({ timeout: 8000 });
    await page.waitForTimeout(250);
    const reopened = await page.evaluate(READ_MODAL);
    ok('re-opening restores the stored tick', reopened.found && reopened.checked === 1,
      JSON.stringify({ found: reopened.found, checked: reopened.checked }));

    // The day tabs' percentages are painted once at open — do they track?
    const staleTab = await page.evaluate(() => {
      const c = document.getElementById('cc-modal-container');
      const day0 = c && c.querySelector('[data-cc-day="0"] .cc-day-pct');
      return day0 ? day0.textContent : null;
    });
    console.log('  day-0 tab pct while day-0 has 1/8 ticked:', staleTab, '(expected 13%, 0% = stale tab)');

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
