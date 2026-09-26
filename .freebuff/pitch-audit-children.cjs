'use strict';
const { spawn } = require('child_process');
const path = require('path');
const fs = require('fs');
const { chromium } = require('playwright');
const ROOT = path.resolve(__dirname, '..');
const PORT = 5008;
async function launchAny() {
  const CACHED = '/Users/alex/Library/Caches/ms-playwright/chromium-1234/chrome-mac-arm64/'
    + 'Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing';
  const tries = [];
  if (fs.existsSync(CACHED)) tries.push({ executablePath: CACHED });
  tries.push({}, { channel: 'msedge' }, { channel: 'chrome' });
  let last = null;
  for (const a of tries) { try { return await chromium.launch(Object.assign({ headless: true }, a)); } catch (e) { last = e; } }
  throw last;
}
function startHarness() {
  const child = spawn(process.execPath, [path.join(ROOT, 'e2e/harness.mjs')], {
    cwd: ROOT, env: Object.assign({}, process.env, { E2E_PORT: String(PORT) }), stdio: ['ignore', 'pipe', 'pipe'],
  });
  return new Promise((res, rej) => {
    const t = setTimeout(() => rej(new Error('no harness')), 20000);
    child.stdout.on('data', (d) => { if (String(d).indexOf('serving public/') !== -1) { clearTimeout(t); res(child); } });
  });
}
const SEED = () => {
  try {
    window.localStorage.setItem('user_tier', 'pro');
    window.localStorage.setItem('td_gear_closet', JSON.stringify([{ name: 'Zpacks Duplex', category: 'Shelter', weight: 560 }]));
    window.localStorage.setItem('td_gear_checklist', JSON.stringify({ 'Zpacks Duplex': true }));
    window.localStorage.setItem('td_shell_designer_draft', JSON.stringify({
      name: 'Overnight Camp', origin: '38.9840,-3.9298', originName: 'Villanueva de los Infantes',
      activity: 'hike', tripType: 'overnight', isOvernight: true, durationDays: 2, distance: 8,
      startDate: new Date(Date.now() - 30 * 60000).toISOString() }));
    window.localStorage.setItem('td_active_trip_confirm_state', JSON.stringify({ weatherConfirmed: true, packedComplete: true, hazardsAcknowledged: true, tripState: 'active' }));
    window.localStorage.setItem('mission_deployed_at', String(Date.now() - 30 * 60000));
    ['plugin_weather', 'plugin_pitch', 'plugin_celestial'].forEach((k) => window.localStorage.setItem(k, 'true'));
  } catch (e) { /* */ }
};
const MOUNT = () => {
  const now = Date.now();
  const hourly = [];
  for (let h = 0; h < 24; h++) hourly.push({ dt: Math.floor(now / 1000) + h * 3600, temp: 8 + h, wind: 10 + h * 2, windDeg: 200 + h * 10, gust: 18 + h * 3, rain: 0, pop: 0 });
  const day = (d) => ({ current: { temp: 15 + d * 3, wind: 22 + d * 10, windDeg: 240, gust: 36 + d * 15, rain: 0, pop: 0, clouds: 40 }, hourly, sunrise: '06:10', sunset: '20:24' });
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
const READ = () => {
  const host = document.getElementById('pg-tree');
  const sim = host.querySelector('.pg-sim-container');
  const rows = Array.prototype.slice.call(sim.children).map((c) => ({
    cls: (c.className || '').toString().split(' ').filter(Boolean).join('.'),
    id: c.id || '',
    h: Math.round(c.getBoundingClientRect().height),
  }));
  // Everything after the second pg-accordion
  const tail = Array.prototype.slice.call(host.children).map((c) => ({
    cls: (c.className || '').toString().split(' ').filter(Boolean).slice(0, 2).join('.'),
    h: Math.round(c.getBoundingClientRect().height),
  }));
  const dupIds = {};
  Array.prototype.slice.call(host.querySelectorAll('[id]')).forEach((e) => { dupIds[e.id] = (dupIds[e.id] || 0) + 1; });
  const dups = Object.keys(dupIds).filter((k) => dupIds[k] > 1).map((k) => k + '×' + dupIds[k]);
  return { simTotal: Math.round(sim.getBoundingClientRect().height), simChildren: rows, hostChildren: tail, duplicateIds: dups, hostScroll: host.scrollHeight };
};
(async () => {
  const child = await startHarness();
  const browser = await launchAny();
  const page = await browser.newPage({ viewport: { width: 1500, height: 1100 } });
  try {
    await page.goto('http://127.0.0.1:' + PORT + '/index.html', { waitUntil: 'domcontentloaded' });
    await page.waitForFunction('typeof window.PitchGuidePanel !== "undefined"', { timeout: 20000 });
    await page.evaluate(SEED);
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForFunction('typeof window.PitchGuidePanel !== "undefined"', { timeout: 20000 });
    await page.waitForTimeout(700);
    await page.evaluate(MOUNT);
    console.log(JSON.stringify(await page.evaluate(READ), null, 2));
  } catch (e) { console.error('ERR', e); process.exitCode = 1; }
  finally { await browser.close(); child.kill(); }
})();
