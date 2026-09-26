'use strict';
/**
 * .freebuff/pitch-audit-tree.cjs — the Pitch Guide's DEPTH audit: what the
 * 1627px blueprint is actually made of, where the vertical budget goes, the
 * touch targets on the two range inputs, and the keyboard order.
 *
 * Run: node .freebuff/pitch-audit-tree.cjs
 */
const { spawn } = require('child_process');
const path = require('path');
const fs = require('fs');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..');
const PORT = 5007;

async function launchAny() {
  const CACHED = '/Users/alex/Library/Caches/ms-playwright/chromium-1234/chrome-mac-arm64/'
    + 'Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing';
  const tries = [];
  if (fs.existsSync(CACHED)) tries.push({ executablePath: CACHED });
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
    cwd: ROOT, env: Object.assign({}, process.env, { E2E_PORT: String(PORT) }),
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  return new Promise((res, rej) => {
    const t = setTimeout(() => rej(new Error('harness did not start')), 20000);
    child.stdout.on('data', (d) => { if (String(d).indexOf('serving public/') !== -1) { clearTimeout(t); res(child); } });
  });
}

const SEED = () => {
  try {
    window.localStorage.setItem('user_tier', 'pro');
    window.localStorage.setItem('td_gear_closet', JSON.stringify([
      { name: 'Zpacks Duplex', category: 'Shelter', weight: 560 },
      { name: 'Bivy Sack', category: 'Shelter', weight: 420 },
    ]));
    window.localStorage.setItem('td_gear_checklist', JSON.stringify({ 'Zpacks Duplex': true }));
    window.localStorage.setItem('td_shell_designer_draft', JSON.stringify({
      name: 'Overnight Camp', origin: '38.9840,-3.9298', originName: 'Villanueva de los Infantes',
      activity: 'hike', tripType: 'overnight', isOvernight: true, durationDays: 2, distance: 8,
      startDate: new Date(Date.now() - 30 * 60000).toISOString(),
    }));
    window.localStorage.setItem('td_active_trip_confirm_state',
      JSON.stringify({ weatherConfirmed: true, packedComplete: true, hazardsAcknowledged: true, tripState: 'active' }));
    window.localStorage.setItem('mission_deployed_at', String(Date.now() - 30 * 60000));
    ['plugin_weather', 'plugin_pitch', 'plugin_celestial'].forEach((k) => window.localStorage.setItem(k, 'true'));
  } catch (e) { /* */ }
};

const MOUNT = () => {
  const now = Date.now();
  const hourly = [];
  for (let h = 0; h < 24; h++) {
    hourly.push({ dt: Math.floor(now / 1000) + h * 3600, temp: 8 + h, wind: 10 + h * 2, windDeg: 200 + h * 10, gust: 18 + h * 3, rain: 0, pop: 0 });
  }
  const day = (d) => ({
    current: { temp: 15 + d * 3, wind: 22 + d * 10, windDeg: 240, gust: 36 + d * 15, rain: 0, pop: 0, clouds: 40 },
    hourly: hourly, sunrise: '06:10', sunset: '20:24',
    sunriseRaw: Math.floor(now / 1000) + 20000, sunsetRaw: Math.floor(now / 1000) + 40000,
  });
  window.__tdWeatherService = { getWeatherData: () => ({ current: day(0).current, days: [day(0), day(1)] }) };
  let host = document.getElementById('pg-tree');
  if (host) host.remove();
  host = document.createElement('div');
  host.id = 'pg-tree';
  host.style.cssText = 'position:fixed;left:0;top:0;width:860px;height:1000px;overflow:auto;z-index:1;background:#0b1220;';
  document.body.appendChild(host);
  window.PitchGuidePanel.mount(host, { slotEl: host, container: host, open: true });
  return true;
};

const TREE = () => {
  const host = document.getElementById('pg-tree');
  const top = host.getBoundingClientRect().top;
  const h = (el) => Math.round(el.getBoundingClientRect().height);
  const desc = (el, depth, max) => {
    if (depth > max) return [];
    const out = [];
    for (const c of el.children) {
      const cls = (c.className || '').toString().trim().split(/\s+/).filter(Boolean).slice(0, 2).join('.');
      const label = (c.getAttribute('aria-label') || (c.children.length ? '' : c.textContent) || '')
        .replace(/\s+/g, ' ').trim().slice(0, 44);
      out.push({ d: depth, cls, h: h(c), label });
      out.push.apply(out, desc(c, depth + 1, max));
    }
    return out;
  };
  // Touch targets on the range inputs: the TRACK is 6px, but the hit area is
  // what matters — measure the input box and the thumb box.
  const ranges = Array.prototype.slice.call(host.querySelectorAll('input[type=range]')).map((r) => {
    const b = r.getBoundingClientRect();
    const cs = getComputedStyle(r);
    return { id: r.id, w: Math.round(b.width), h: Math.round(b.height), minH: cs.minHeight, padding: cs.padding };
  });
  return {
    scrollH: host.scrollHeight,
    simH: h(host.querySelector('.pg-sim-container')),
    tree: desc(host.querySelector('.pg-sim-container'), 0, 4).filter((n) => n.h > 0),
    ranges: ranges,
  };
};

const TABS = () => {
  const host = document.getElementById('pg-tree');
  const out = [];
  const sel = 'button, select, input, a[href], [tabindex]:not([tabindex="-1"])';
  const items = Array.prototype.slice.call(host.querySelectorAll(sel)).filter((el) => {
    const b = el.getBoundingClientRect();
    return b.width > 0 && b.height > 0 && !el.disabled;
  });
  items.forEach((el) => {
    out.push(((el.id || (el.className || '').toString().split(' ')[0]) + '|' + el.tagName).toLowerCase());
  });
  return out;
};

(async () => {
  const child = await startHarness();
  const browser = await launchAny();
  const page = await browser.newPage({ viewport: { width: 1500, height: 1100 } });
  const errs = [];
  page.on('pageerror', (e) => errs.push(String(e)));
  try {
    await page.goto('http://127.0.0.1:' + PORT + '/index.html', { waitUntil: 'domcontentloaded' });
    await page.waitForFunction('typeof window.PitchGuidePanel !== "undefined"', { timeout: 20000 });
    await page.evaluate(SEED);
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForFunction('typeof window.PitchGuidePanel !== "undefined"', { timeout: 20000 });
    await page.waitForTimeout(700);
    await page.evaluate(MOUNT);
    const t = await page.evaluate(TREE);
    console.log('scrollH ' + t.scrollH + '  sim ' + t.simH);
    console.log('\n--- BLUEPRINT SUBTREE (height > 0) ---');
    t.tree.forEach((n) => console.log('  '.repeat(n.d) + n.h + 'px  ' + n.cls + (n.label ? '  "' + n.label + '"' : '')));
    console.log('\n--- RANGE INPUTS ---');
    console.log(JSON.stringify(t.ranges));
    const tab = await page.evaluate(TABS);
    console.log('\n--- FOCUS ORDER (' + tab.length + ' stops) ---');
    console.log(tab.join('\n'));
    console.log('\npage errors: ' + (errs.length ? errs.join(' | ') : 'none'));
  } catch (e) { console.error('PROBE ERROR', e); process.exitCode = 1; }
  finally { await browser.close(); child.kill(); }
})();
