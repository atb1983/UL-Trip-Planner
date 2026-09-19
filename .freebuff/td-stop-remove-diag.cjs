'use strict';
/** .freebuff/td-stop-remove-diag.cjs — why the stop pill's ✕ does not drop the derived route. */
const { spawn } = require('child_process');
const path = require('path');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..');
const PORT = 4953;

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

(async () => {
  const harness = await startHarness();
  const browser = await launchAny();
  const page = await browser.newPage({ viewport: { width: 1440, height: 1100 } });
  page.on('pageerror', (e) => console.log('PAGEERROR: ' + e.message));
  await page.goto('http://127.0.0.1:' + PORT + '/', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => !!window.TRIPDESIGNER_TEMPLATE, null, { timeout: 40000 });
  await page.waitForFunction(() => !!document.getElementById('shell-canvas'), null, { timeout: 30000 });
  await page.evaluate(() => { window.globalMountTripDesignerView(document.getElementById('shell-canvas'), { locale: 'en' }); });
  await page.waitForTimeout(1200);

  const before = await page.evaluate(() => {
    const c = document.getElementById('shell-canvas');
    tdSetField(c, 'origin', '38.9838, -3.9305');
    tdSetField(c, 'destination', '39.5000, -4.0000');
    tdSetField(c, 'destination-1', '38.8000, -3.7000');
    tdApplyCalculatedRoute(c, {
      id: null, inline: true, name: 'Derived', activity: 'hike', distance: 42.1, duration: 36000,
      waypoints: [{ name: 'A', lat: 38.9, lon: -3.9 }, { name: 'B', lat: 39.5, lon: -4 }],
      routeFeature: { type: 'Feature', geometry: { type: 'LineString', coordinates: [[-3.9, 38.9], [-4, 39.5]] }, properties: { summary: { distance: 42100, duration: 36000 } } }
    });
    const extra = c.querySelector('#td-extra-dests');
    const pill = extra && extra.children[extra.children.length - 1];
    const btn = pill && pill.querySelector('.td-pill-remove');
    return {
      routeBefore: !!(c._tdRoute && c._tdRoute.inline),
      stateRouteBefore: !!tdGetState().route,
      pillCount: extra ? extra.children.length : -1,
      removeBtnClass: btn ? btn.className : null,
      removeBtnTag: btn ? btn.tagName : null,
      invalidateType: typeof tdInvalidateInlineRoute,
      saveHidden: !!c.querySelector('#td-route-save').hidden,
    };
  });
  console.log('\nBEFORE: ' + JSON.stringify(before, null, 2));

  const after = await page.evaluate(() => {
    const c = document.getElementById('shell-canvas');
    const extra = c.querySelector('#td-extra-dests');
    const pill = extra && extra.children[extra.children.length - 1];
    const btn = pill && pill.querySelector('.td-pill-remove');
    const hit = [];
    if (btn) {
      btn.addEventListener('click', function (ev) { hit.push('btn:' + (ev.target && ev.target.className)); }, true);
      btn.click();
    }
    return {
      clicked: !!btn,
      hit: hit,
      routeAfter: c._tdRoute ? { inline: c._tdRoute.inline, id: c._tdRoute.id } : null,
      stateRouteAfter: tdGetState().route ? true : false,
      pillCountAfter: extra ? extra.children.length : -1,
      saveHidden: !!c.querySelector('#td-route-save').hidden,
      // and does the seam itself work when called directly?
      manualInvalidate: (function () { try { tdInvalidateInlineRoute(c); return 'ok'; } catch (e) { return 'threw: ' + e.message; } })(),
      stateRouteAfterManual: tdGetState().route ? true : false,
    };
  });
  console.log('\nAFTER: ' + JSON.stringify(after, null, 2));

  await browser.close();
  harness.kill();
})().catch((e) => { console.error(e); process.exit(1); });
