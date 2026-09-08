import { chromium } from 'playwright';
import { execSync } from 'child_process';

const PORT = 4874;
const ROOT = process.cwd();
// Boot the harness on a dedicated port (background)
const child = execSync(`cd "${ROOT}" && E2E_PORT=${PORT} node e2e/harness.mjs > /tmp/wam-dup-harness.log 2>&1 & echo $!`).toString().trim();
await new Promise(r => setTimeout(r, 3500));

const browser = await chromium.launch({ headless: true });
const page = await browser.newPage();
page.on('pageerror', (e) => console.log('[pageerror]', e.message.slice(0, 120)));

await page.goto(`http://127.0.0.1:${PORT}/`, { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(1500);

// Force pro tier + plugin visibility like the earlier probes
await page.evaluate(() => {
  try {
    localStorage.setItem('user_tier', 'pro');
    localStorage.setItem('td_plugins', JSON.stringify({ celestial: true, discovery: true, weather: true, insights: true, journal: true, achievements: true, pitch: true, gearManager: true }));
    localStorage.setItem('td_widget_visibility', JSON.stringify({ 'slot-celestial': true, 'slot-near-events': true, 'slot-inspiration': true }));
    localStorage.setItem('td_widget_state', JSON.stringify({ 'slot-near-events': 'expanded', 'slot-inspiration': 'expanded', 'slot-celestial': 'expanded' }));
  } catch (_) {}
});
await page.reload({ waitUntil: 'domcontentloaded' });
await page.waitForTimeout(2500);

const report = await page.evaluate(() => {
  const slots = Array.from(document.querySelectorAll('#dw-focus-grid [data-widget], #dw-secondary-grid [data-widget]'));
  const out = [];
  for (const s of slots) {
    const name = s.getAttribute('data-widget');
    if (!/near|event|inspir/i.test(name || '')) continue;
    const triggers = s.querySelectorAll('.wam-trigger').length;
    const menus = s.querySelectorAll('.wam-menu').length;
    const wh = s.querySelectorAll('.w-h').length;
    const firstHTML = s.innerHTML.slice(0, 400);
    out.push({ slot: s.id, name, triggers, menus, wh, htmlHead: firstHTML.replace(/\n/g, ' ') });
  }
  return out;
});
console.log(JSON.stringify(report, null, 2));
await browser.close();
process.exit(0);