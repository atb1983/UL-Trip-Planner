'use strict';
/**
 * .freebuff/gear-checklist-scope.cjs — does the Gear Checklist widget actually
 * exist on the Dashboard, or is the gallery's Dashboard switch lying?
 *
 * The gallery card claims `aria-checked="true"` for Dashboard while the
 * Active Trip scope reads n/a. Static evidence says the widget has no
 * implementation at all:
 *   - no `GearChecklist` widget module exists (only the string in
 *     DashboardView's slot->name map);
 *   - the dashboard template has NO <div id="slot-gear-checklist"> (the
 *     sibling slot-gear-closet HAS one);
 *   - WidgetsPanel.html documents it: "slot-gear-checklist has NO registered
 *     widget ... not mounted on the dashboard".
 *
 * This measures the SERVED app: the dashboard is mounted with the plugin on
 * and td_widget_visibility[slot-gear-checklist] = true, then we look for the
 * card. slot-gear-closet is the CONTROL: it has a real widget, so it must
 * appear where the checklist does not.
 *
 * Run: node .freebuff/gear-checklist-scope.cjs
 */
const { spawn } = require('child_process');
const path = require('path');
const fs = require('fs');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..');
const PORT = 5010;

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
    window.localStorage.setItem('plugin_gearManager', 'true');
    // The exact state the gallery switch claims: the checklist is ON.
    window.localStorage.setItem('td_widget_visibility', JSON.stringify({
      'slot-gear-checklist': true, 'slot-gear-closet': true,
    }));
  } catch (e) { /* best-effort */ }
};

const MOUNT = () => {
  let host = document.getElementById('gc-probe');
  if (host) host.remove();
  host = document.createElement('div');
  host.id = 'gc-probe';
  host.style.cssText = 'position:fixed;left:0;top:0;width:1000px;height:1000px;overflow:auto;z-index:1;background:#0b1220;';
  document.body.appendChild(host);
  window.globalMountDashboardView(host);
  return true;
};

const READ = () => {
  const host = document.getElementById('gc-probe');
  const slotInfo = (id) => {
    const el = host.querySelector('#' + id);
    return el
      ? { present: true, children: el.children.length, text: (el.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 70) }
      : { present: false };
  };
  // Any card anywhere in the dashboard whose name mentions the checklist?
  const namedCards = Array.prototype.slice.call(host.querySelectorAll('[data-widget-id],.wg-card,.dash-card'))
    .map((e) => e.getAttribute('data-widget-id') || e.getAttribute('data-widget') || '')
    .filter(Boolean);
  return {
    checklistSlot: slotInfo('slot-gear-checklist'),
    closetSlot: slotInfo('slot-gear-closet'),
    widgetIdsOnDashboard: namedCards,
    // The gallery's own claim, straight from the persistence module.
    catalogueSaysAvailable: (function () {
      try {
        const wg = window.__wg;
        if (!wg) return 'no __wg';
        const all = (typeof wg.all === 'function') ? wg.all() : [];
        const w = all.filter((x) => x && x.id === 'slot-gear-checklist')[0];
        if (!w) return 'widget not in catalogue';
        return { dashKeys: wg.surfaceKeys(w, 'dash'), tripKeys: wg.surfaceKeys(w, 'trip'), visibleDash: wg.isVisibleOnSurface(w, 'dash', {}) };
      } catch (e) { return 'error: ' + e.message; }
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
    await page.waitForFunction('typeof window.globalMountDashboardView === "function"', { timeout: 25000 });
    await page.evaluate(SEED);
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForFunction('typeof window.globalMountDashboardView === "function"', { timeout: 25000 });
    await page.waitForTimeout(600);
    await page.evaluate(MOUNT);
    await page.waitForTimeout(900);

    const m = await page.evaluate(READ);
    console.log(JSON.stringify(m, null, 2));

    console.log('\n--- VERDICT ---');
    console.log('checklist slot element in the dashboard: ' + (m.checklistSlot.present ? 'PRESENT' : 'ABSENT'));
    console.log('closet   slot element in the dashboard: ' + (m.closetSlot.present ? 'PRESENT (children ' + m.closetSlot.children + ')' : 'ABSENT'));
    console.log('the gallery claims dashboard keys: ' + JSON.stringify(m.catalogueSaysAvailable));
    console.log('page errors: ' + (errs.length ? errs.join(' | ') : 'none'));
    await page.screenshot({ path: '/tmp/gear-checklist-scope.png', fullPage: true });
  } catch (e) {
    console.error('PROBE ERROR', e);
    process.exitCode = 1;
  } finally {
    await browser.close();
    child.kill();
  }
})();
