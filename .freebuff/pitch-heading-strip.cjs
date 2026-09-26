'use strict';
/**
 * .freebuff/pitch-heading-strip.cjs — the Manual Heading strip
 * (.pg-slider-strip: label + #pgAngleSlider + Auto-Align + Presets) in the
 * REAL built app.
 *
 * User request: "use the available width" for the heading slider — the row
 * measured ~150-220px of slider next to a wide dead gap, because the range
 * carried `max-width: 220px` while `#pgBtnAutoAlign` took `margin-left: auto`
 * and swallowed every spare pixel.
 *
 * Run: node .freebuff/pitch-heading-strip.cjs    (exit 0 = all checks pass)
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
  let host = document.getElementById('pg-heading-probe');
  if (host) host.remove();
  host = document.createElement('div');
  host.id = 'pg-heading-probe';
  host.style.cssText = 'position:fixed;left:0;top:0;width:' + w + 'px;height:1200px;overflow:auto;'
    + 'z-index:1;background:#0b1220;';
  document.body.appendChild(host);
  window.PitchGuidePanel.mount(host, { slotEl: host, container: host, open: true });
  return true;
};

// Every box in the strip, plus the free space each member leaves unused.
const READ = () => {
  const strip = document.querySelector('#pg-heading-probe .pg-slider-strip');
  if (!strip) return { found: false };
  const r = strip.getBoundingClientRect();
  const box = (el) => {
    if (!el) return null;
    const b = el.getBoundingClientRect();
    return { w: Math.round(b.width), left: Math.round(b.left - r.left), right: Math.round(r.right - b.right) };
  };
  const slider = strip.querySelector('#pgAngleSlider');
  const label = strip.querySelector('.pg-slider-label');
  const align = strip.querySelector('#pgBtnAutoAlign');
  const presets = strip.querySelector('#pgBtnPresetOverflow');
  const cs = slider ? getComputedStyle(slider) : null;
  return {
    found: true,
    strip: { w: Math.round(r.width) },
    label: box(label),
    slider: box(slider),
    align: box(align),
    presets: box(presets),
    maxWidth: cs ? cs.maxWidth : '',
    flexGrow: cs ? cs.flexGrow : '',
    // The gap between the slider's right edge and the Auto-Align button's
    // left edge — the dead space a `margin-left:auto` was parking in.
    gapAfterSlider: (box(slider) && box(align))
      ? Math.round(align.getBoundingClientRect().left - slider.getBoundingClientRect().right) : null,
    // Row count over the IN-FLOW members only (the overflow wrapper carries an
    // absolutely-positioned dropdown, so its box is not the row's line).
    members: Array.prototype.slice.call(strip.children).map((c) => {
      const b = c.getBoundingClientRect();
      return { cls: (c.className || c.id || '').toString().slice(0, 28), top: Math.round(b.top), h: Math.round(b.height) };
    }),
    rows: (function () {
      // Group by vertical CENTRE with a tolerance: flex items on one line are
      // centred, not top-aligned (the 6px track vs a 28px button differ by
      // 11px at the top), so a raw top-equality count reports phantom rows.
      const cs = Array.prototype.slice.call(strip.children)
        .filter((c) => getComputedStyle(c).position !== 'absolute')
        .map((c) => { const b = c.getBoundingClientRect(); return b.top + b.height / 2; });
      const bands = [];
      cs.sort((a, b) => a - b).forEach((cy) => {
        if (!bands.length || cy - bands[bands.length - 1] > 10) bands.push(cy);
      });
      return bands.length;
    })(),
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

    // Wide (desktop inspector) + narrow (tablet slide-over) hosts.
    const wide = await page.evaluate(MOUNT, 900);
    ok('the heading strip mounts in the real app', wide === true);
    const w = await page.evaluate(READ);
    console.log('WIDE ' + JSON.stringify(w, null, 2));
    ok('the strip is ONE row (nothing wrapped off the line)', w.rows === 1, w.rows);
    ok('the slider takes the free width (grows past the old 220px cap)',
      w.slider.w >= 300, w.slider.w + 'px in a ' + w.strip.w + 'px strip');
    ok('no dead gap is parked before Auto-Align (the slider owns it)',
      w.gapAfterSlider !== null && w.gapAfterSlider <= 12, w.gapAfterSlider + 'px');
    ok('the slider is never collapsed below a usable target',
      w.slider.w >= 120, w.slider.w + 'px');
    // Presets is the LAST member, so it is what hugs the edge; Auto-Align sits
    // immediately left of it (the strip's own gap, not a hole).
    ok('Presets hugs the right edge and Auto-Align sits beside it',
      w.presets.right <= 14 && Math.abs(w.align.right - (w.presets.w + 18)) <= 8,
      'presets.right=' + w.presets.right + ' align.right=' + w.align.right + ' presets.w=' + w.presets.w);

    await page.evaluate(MOUNT, 520);
    const n = await page.evaluate(READ);
    console.log('NARROW ' + JSON.stringify(n, null, 2));
    // At this width the FIXED members (label 111 + Auto-Align 179 + Presets 87 +
    // gaps) exceed the strip, so the tools wrap to a second line. That is the
    // intended fallback: a full-width slider plus a second button row, rather
    // than the 61px slider that nowrap produced.
    ok('narrow: the tools wrap to a second line instead of crushing the slider',
      n.rows === 2, n.rows + ' rows');
    ok('narrow: the slider keeps a usable full-width row', n.slider.w >= 300, n.slider.w + 'px');
    ok('narrow: the buttons keep their full width (nothing is squeezed to nothing)',
      n.align.w > 60 && n.presets.w > 40, [n.align.w, n.presets.w].join('/'));
    ok('narrow: every member stays inside the strip (no overflow, no clipping)',
      n.align.left >= 0 && n.presets.left >= 0 && n.presets.right >= 0 && n.align.right >= 0,
      [n.align.left, n.presets.left, n.align.right, n.presets.right].join('/'));
    ok('narrow: the wrapped tools are not stranded off the right edge',
      n.presets.right <= 14, n.presets.right);

    ok('no page errors', errs.length === 0, errs.join(' | '));

    await page.evaluate(MOUNT, 900);
    await page.screenshot({ path: '/tmp/pitch-heading-strip.png', clip: await page.evaluate(() => {
      const s = document.querySelector('#pg-heading-probe .pg-slider-strip');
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
