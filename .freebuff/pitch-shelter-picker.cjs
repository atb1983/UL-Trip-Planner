'use strict';
/**
 * .freebuff/pitch-shelter-picker.cjs — the Pitch Guide shelter dropdown
 * (#pgShelterSelect) in the REAL built app.
 *
 * User request:
 *   - "only add the user's truly tent, bivy or tarps … titanium stakes are not
 *     really a shelter" — GearTaxonomy groups groundsheet / footprint / stakes
 *     WITH the tent, and the picker was taking that grouping at face value;
 *   - "add a horizontal separation between own and our shelters" — two
 *     OPTGROUPs, so the native control draws the line itself.
 *
 * Seeds a mixed closet (3 real shelters + 5 shelter-group accessories + 1
 * unrelated item) and reports what the control actually offers.
 *
 * Run: node .freebuff/pitch-shelter-picker.cjs    (exit 0 = all checks pass)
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

const CLOSET = [
  { name: 'Zpacks Duplex', category: 'Shelter', weight: 560, weightType: 'carry' },
  { name: 'Bivy Sack', category: 'Shelter', weight: 420 },
  { name: 'UL Trekking Pole Tent', category: 'Shelter', weight: 980 },
  { name: 'Flat Tarp', category: 'Sleep', subcategory: 'Sleep > Tarp', weight: 280 },
  { name: 'Hilleberg Nallo 2', category: 'Shelter', weight: 2200 },
  { name: 'Titanium Stakes', category: 'Shelter', subcategory: 'Shelter > Accessories', weight: 110 },
  { name: 'Groundsheet', category: 'Sleep', subcategory: 'Sleep > Groundsheet', weight: 190 },
  { name: 'Tent Footprint', category: 'Shelter', subcategory: 'Shelter > Footprint', weight: 210 },
  { name: 'Sleeping Bag', category: 'Sleep', subcategory: 'Sleep > Bag', weight: 750 },
  { name: 'Guyline Kit', category: 'Shelter', subcategory: 'Shelter > Accessories', weight: 60 },
  { name: 'Stove', category: 'Cook & Hydration', weight: 320 }
];

const SEED = (closet) => {
  try {
    window.localStorage.setItem('user_tier', 'pro');
    window.localStorage.setItem('td_gear_closet', JSON.stringify(closet));
    window.localStorage.setItem('td_gear_checklist', JSON.stringify({ 'UL Trekking Pole Tent': true }));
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

const MOUNT = () => {
  const now = Date.now();
  window.__tdWeatherService = {
    getWeatherData: function () {
      const day = {
        current: { temp: 12, wind: 8, windDeg: 200, gust: 12, rain: 0 },
        sunrise: '06:00', sunset: '20:00',
        hourly: [{ dt: Math.floor(now / 1000), temp: 11, wind: 8, gust: 12, windDeg: 200, rain: 0 }]
      };
      return { current: day.current, days: [day] };
    }
  };
  let host = document.getElementById('pg-shelter-probe');
  if (host) host.remove();
  host = document.createElement('div');
  host.id = 'pg-shelter-probe';
  host.style.cssText = 'position:fixed;left:0;top:0;width:900px;height:1200px;overflow:auto;z-index:1;background:#0b1220;';
  document.body.appendChild(host);
  window.PitchGuidePanel.mount(host, { slotEl: host, container: host, open: true });
  return true;
};

const READ = () => {
  const sel = document.getElementById('pgShelterSelect');
  if (!sel) return { found: false };
  const groups = Array.prototype.slice.call(sel.querySelectorAll('optgroup')).map((g) => ({
    label: g.label,
    options: Array.prototype.slice.call(g.querySelectorAll('option')).map((o) => o.value),
  }));
  return {
    found: true,
    groups: groups,
    flatOptions: Array.prototype.slice.call(sel.options).map((o) => o.value),
    selected: sel.value,
    selectedText: sel.selectedOptions[0] ? sel.selectedOptions[0].textContent.trim() : null,
    badge: (() => {
      const b = document.querySelector('.pg-shelter-badge');
      return b ? String(b.textContent).replace(/\s+/g, ' ').trim() : null;
    })(),
    selectBox: (() => { const r = sel.getBoundingClientRect(); return { w: Math.round(r.width), h: Math.round(r.height) }; })(),
  };
};

(async () => {
  const server = await startHarness();
  const browser = await launchAny();
  const out = {};
  try {
    const page = await browser.newPage({ viewport: { width: 1200, height: 1000 } });
    await page.addInitScript(SEED, CLOSET);
    await page.goto('http://127.0.0.1:' + PORT + '/', { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => window.PitchGuidePanel && typeof window.PitchGuidePanel.mount === 'function', null, { timeout: 20000 });
    await page.evaluate(() => { window.globalGetUserTier = function () { return 'pro'; }; });
    await page.waitForTimeout(900);
    await page.evaluate(() => {
      try { window.globalCloseSharedModal('smc-server-error'); } catch (_) {}
      document.querySelectorAll('.shared-modal-overlay').forEach((el) => el.remove());
    });
    await page.evaluate(MOUNT);
    await page.waitForTimeout(400);
    out.mixed = await page.evaluate(READ);
    out.shot = '/tmp/pitch-shelter.png';
    const box = await page.evaluate(() => {
      const el = document.querySelector('.pg-picker--shelter');
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return { x: Math.max(0, Math.round(r.left) - 8), y: Math.max(0, Math.round(r.top) - 8), width: Math.round(r.width) + 16, height: Math.round(r.height) + 16 };
    });
    if (box) await page.screenshot({ path: out.shot, clip: box });

    // A closet with only accessories → no stray empty group header. The panel
    // reads the closet on every render, so this is a re-seed + re-mount (a
    // reload would re-run addInitScript and restore the full closet).
    await page.evaluate((closet) => {
      window.localStorage.setItem('td_gear_closet', JSON.stringify(closet));
    }, [{ name: 'Titanium Stakes', category: 'Shelter' }, { name: 'Groundsheet', category: 'Shelter' }]);
    await page.evaluate(MOUNT);
    await page.waitForTimeout(300);
    out.accessoriesOnly = await page.evaluate(READ);
  } finally {
    await browser.close().catch(() => {});
    server.kill('SIGKILL');
  }

  const m = out.mixed || {};
  const flat = (m.flatOptions || []).join(' | ');
  ['Titanium Stakes', 'Groundsheet', 'Tent Footprint', 'Sleeping Bag', 'Guyline Kit', 'Stove']
    .forEach((name) => ok('"' + name + '" is not offered as a shelter', flat.indexOf(name) === -1, flat));
  ['Zpacks Duplex', 'Bivy Sack', 'UL Trekking Pole Tent', 'Flat Tarp', 'Hilleberg Nallo 2']
    .forEach((name) => ok('"' + name + '" is offered (it is a shelter)', flat.indexOf(name) !== -1, flat));
  ok('the picker has TWO groups: own shelters, then trip-ready models',
    (m.groups || []).length === 2 && /closet/i.test(m.groups[0].label) && /model/i.test(m.groups[1].label),
    JSON.stringify((m.groups || []).map((g) => g.label)));
  ok('each group holds only its own rows',
    (m.groups || [])[0] && (m.groups[0].options || []).every((v) => v.indexOf('own:') === 0)
    && (m.groups || [])[1] && (m.groups[1].options || []).every((v) => v.indexOf('own:') !== 0),
    JSON.stringify((m.groups || []).map((g) => g.options)));
  ok('the default is the shelter this trip has packed',
    m.selected === 'own:UL Trekking Pole Tent' && /In pack/.test(String(m.badge || '')),
    m.selected + ' / ' + m.badge);
  ok('the control keeps a usable touch target', m.selectBox && m.selectBox.h >= 32, JSON.stringify(m.selectBox));
  const a = out.accessoriesOnly || {};
  ok('a closet with only accessories shows no empty own group',
    (a.groups || []).length === 1 && !/closet/i.test(a.groups[0].label) && (a.flatOptions || []).length === 4,
    JSON.stringify((a.groups || []).map((g) => g.label)) + ' ' + (a.flatOptions || []).length + ' options');

  console.log('\n== mixed closet ==');
  console.log(JSON.stringify(out.mixed, null, 2));
  console.log('\n== accessories-only closet ==');
  console.log(JSON.stringify(out.accessoriesOnly, null, 2));
  console.log('\nscreenshot:', out.shot);
  let fail = 0;
  for (const c of checks) {
    if (!c.p) fail++;
    console.log((c.p ? 'PASS ' : 'FAIL ') + c.n + (c.d ? '  — ' + c.d : ''));
  }
  console.log('\n' + (checks.length - fail) + '/' + checks.length + ' checks passed');
  process.exit(fail ? 1 : 0);
})();
