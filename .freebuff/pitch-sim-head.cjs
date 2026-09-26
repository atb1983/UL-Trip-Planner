'use strict';
/**
 * .freebuff/pitch-sim-head.cjs — the blueprint disclosure head
 * (.pg-sim-head: .pg-sim-title-group + controls + #pgBtnSimToggle).
 *
 * User request: "we could save some height here — we place the icon to the left
 * and then the 2 texts to the right of the icon". The group was
 * `flex-direction: column`, so the 20px compass sat on its OWN line above the
 * title/subtitle stack and cost a whole line of height for nothing.
 *
 * Run: node .freebuff/pitch-sim-head.cjs    (exit 0 = all checks pass)
 */
const { spawn } = require('child_process');
const path = require('path');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..');
const PORT = 5005;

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

const MOUNT = (w) => {
  const now = Date.now();
  window.__tdWeatherService = {
    getWeatherData: function () {
      const day = {
        current: { temp: 12, wind: 8, windDeg: 200, gust: 12, rain: 0 },
        sunrise: '06:00', sunset: '20:00',
        hourly: [{ dt: Math.floor(now / 1000), temp: 11, wind: 8, gust: 12, windDeg: 200, rain: 0 }],
      };
      return { current: day.current, days: [day] };
    },
  };
  let host = document.getElementById('pg-head-probe');
  if (host) host.remove();
  host = document.createElement('div');
  host.id = 'pg-head-probe';
  host.style.cssText = 'position:fixed;left:0;top:0;width:' + w + 'px;height:1200px;overflow:auto;'
    + 'z-index:1;background:#0b1220;';
  document.body.appendChild(host);
  window.PitchGuidePanel.mount(host, { slotEl: host, container: host, open: true });
  return true;
};

const READ = () => {
  const head = document.querySelector('#pg-head-probe .pg-sim-head');
  if (!head) return { found: false };
  const r = head.getBoundingClientRect();
  const g = head.querySelector('.pg-sim-title-group');
  const ico = head.querySelector('.pg-sim-ico');
  const title = head.querySelector('.pg-sim-title');
  const sub = head.querySelector('.pg-sim-sub');
  if (!g || !ico || !title || !sub) return { found: false, partial: true };
  const B = (el) => { const b = el.getBoundingClientRect(); return { x: Math.round(b.left - r.left), y: Math.round(b.top - r.top), w: Math.round(b.width), h: Math.round(b.height), cy: Math.round(b.top - r.top + b.height / 2) }; };
  const gi = B(ico);
  const gt = B(title);
  const gs = B(sub);
  return {
    found: true,
    head: { w: Math.round(r.width), h: Math.round(r.height) },
    group: B(g),
    ico: gi,
    title: gt,
    sub: gs,
    // The icon's left edge vs the texts' left edge: a LEFT icon means the
    // texts start to its RIGHT (icon.right <= title.x).
    iconLeftOfText: gi.x + gi.w <= gt.x + 2,
    // Vertical overlap: icon and texts on ONE line share a band.
    sameBand: Math.abs(gi.cy - gt.cy) < 16 && Math.abs(gi.cy - gs.cy) < 16,
    // The texts still stack (title above sub) — only the icon moved.
    textsStacked: gt.y + gt.h <= gs.y + 2,
    textH: Math.max(gt.y + gt.h, gs.y + gs.h) - Math.min(gt.y, gs.y),
  };
};

(async () => {
  const child = await startHarness();
  const browser = await launchAny();
  const page = await browser.newPage({ viewport: { width: 1400, height: 1000 } });
  const errs = [];
  page.on('pageerror', (e) => errs.push(String(e)));
  try {
    await page.goto('http://127.0.0.1:' + PORT + '/index.html', { waitUntil: 'domcontentloaded' });
    await page.waitForFunction('typeof window.PitchGuidePanel !== "undefined"', { timeout: 20000 });
    await page.evaluate(SEED);
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForFunction('typeof window.PitchGuidePanel !== "undefined"', { timeout: 20000 });
    await page.evaluate(MOUNT, 900);
    ok('the blueprint head mounts in the real app', true);

    const w = await page.evaluate(READ);
    console.log('WIDE ' + JSON.stringify(w, null, 2));
    ok('the icon sits to the LEFT of both texts', w.iconLeftOfText,
      'icon ' + w.ico.x + '..' + (w.ico.x + w.ico.w) + ' vs title.x ' + w.title.x);
    ok('icon and texts share one horizontal band', w.sameBand,
      [w.ico.cy, w.title.cy, w.sub.cy].join('/'));
    ok('the title and subtitle still stack', w.textsStacked,
      'title.y ' + w.title.y + ' sub.y ' + w.sub.y);
    // The saving belongs to the TITLE GROUP: the head also holds the picker row
    // (its own flex line), so the group is the box that can shrink. It was the
    // text stack PLUS a whole line for the 20px icon; now it is the stack alone.
    ok('the title group is as tall as the texts alone (the icon costs no line)',
      w.group.h <= w.textH + 6, 'group ' + w.group.h + 'px vs texts ' + w.textH + 'px');
    ok('the texts are not squeezed to nothing', w.title.w > 200, w.title.w + 'px');
    ok('the head still fits its container (no overflow)', w.head.w <= 900, w.head.w + 'px');

    await page.evaluate(MOUNT, 520);
    const n = await page.evaluate(READ);
    console.log('NARROW ' + JSON.stringify(n, null, 2));
    ok('narrow: the icon still leads the texts', n.iconLeftOfText);
    ok('narrow: still one band', n.sameBand);
    ok('narrow: the title wraps but stays readable', n.title.w > 120, n.title.w + 'px');
    ok('narrow: the head does not overflow its host', n.head.w <= 520, n.head.w + 'px');

    ok('no page errors', errs.length === 0, errs.join(' | '));

    await page.evaluate(MOUNT, 900);
    await page.screenshot({ path: '/tmp/pitch-sim-head.png', clip: await page.evaluate(() => {
      const s = document.querySelector('#pg-head-probe .pg-sim-head');
      const b = s.getBoundingClientRect();
      return { x: b.left - 6, y: b.top - 6, width: b.width + 12, height: b.height + 12 };
    }) });

    for (const c of checks) console.log((c.p ? 'PASS ' : 'FAIL ') + c.n + (c.d ? '  — ' + c.d : ''));
    const bad = checks.filter((c) => !c.p).length;
    console.log('\n' + (checks.length - bad) + '/' + checks.length + ' checks passed');
    process.exitCode = bad ? 1 : 0;
  } catch (e) {
    console.error('PROBE ERROR', e);
    process.exitCode = 1;
  } finally {
    await browser.close();
    child.kill();
  }
})();
