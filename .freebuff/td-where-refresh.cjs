'use strict';
/**
 * .freebuff/td-where-refresh.cjs — what the WHERE section's edits actually
 * refresh, in the served app.
 *
 * User report: removing the destination / changing the start point / adding
 * stops leaves the Calculate-Save pair, the Trip Map Preview card and the
 * Offline & freshness card behind. Reads all three surfaces after each real
 * edit so the gap is named instead of inferred.
 *
 * Run: node .freebuff/td-where-refresh.cjs
 */
const { spawn } = require('child_process');
const path = require('path');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..');
const PORT = 4951;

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

/** Everything the three surfaces say right now. */
const READ = () => {
  const c = document.getElementById('shell-canvas');
  if (typeof window.globalMountTripDesignerView === 'function' && !c.querySelector('#td-route-actions')) {
    window.globalMountTripDesignerView(c, { locale: 'en' });
  }
  const q = (s) => c.querySelector(s);
  const t = (s) => { const el = q(s); return el ? (el.textContent || '').trim() : null; };
  const hid = (s) => { const el = q(s); return el ? !!el.hidden : null; };
  const card = c.querySelector('#td-canvas-map-card');
  const st = (typeof tdGetState === 'function') ? tdGetState() : null;
  return {
    // WHERE route actions
    actionsHidden: hid('#td-route-actions'),
    calcHidden: hid('#td-route-calc'),
    saveHidden: hid('#td-route-save'),
    // Trip Map Preview card
    cardStats: t('[data-bind="canvas-map-stats"]'),
    cardEmptyHidden: hid('#td-canvas-map-empty'),
    cardMapActionsHidden: hid('#td-canvas-map-actions'),
    // a drawn route or pin? (the card's own layers)
    cardHasRouteLine: !!(card && (card._tdRoute)),
    cardLeafletHost: !!(card && card.querySelector('#td-canvas-leaflet-host, .td-canvas-leaflet-host')),
    // Offline & freshness card
    offVerdict: t('#td-off-verdict'),
    offLead: t('#td-off-lead'),
    offMapSub: t('[data-bind="td-off-map-sub"]'),
    offMapState: (function () { const el = q('[data-bind="td-off-map-state"]'); return el ? el.getAttribute('data-state') : null; })(),
    offDataSub: t('[data-bind="td-off-data-sub"]'),
    cacheNoticeHidden: hid('#td-cache-readiness'),
    cacheNoticeText: t('.td-cache-readiness-msg'),
    // the chain the surfaces decide from
    chain: st ? (function () {
      const pts = window.RouteUiHelpers ? window.RouteUiHelpers.orderedTripPoints(st) : [];
      return pts.map((p) => p.name || (p.lat + ',' + p.lon));
    })() : null,
    hasRoute: !!(st && st.route),
  };
};

const READ_PILLS = () => {
  const c = document.getElementById('shell-canvas');
  const origin = c.querySelector('#td-origin');
  const dest = c.querySelector('#td-dest');
  return {
    originInput: origin ? origin.value : null,
    destInput: dest ? dest.value : null,
    originClearExists: !!c.querySelector('#td-origin-clear, #td-pill-origin-clear'),
    stopClears: c.querySelectorAll('#td-extra-dests .td-pill-clear').length,
  };
};

(async () => {
  const harness = await startHarness();
  const browser = await launchAny();
  const page = await browser.newPage({ viewport: { width: 1440, height: 1100 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e.message || e)));
  await page.goto('http://127.0.0.1:' + PORT + '/', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => !!window.TRIPDESIGNER_TEMPLATE, null, { timeout: 40000 });
  await page.waitForFunction(() => !!document.getElementById('shell-canvas'), null, { timeout: 30000 });
  await page.evaluate(() => {
    window.globalMountTripDesignerView(document.getElementById('shell-canvas'), { locale: 'en' });
  });
  await page.waitForTimeout(1200);

  const step = async (label, fn) => {
    if (fn) await fn();
    await page.waitForTimeout(900); // past the debounced inspector refresh
    const out = await page.evaluate(READ);
    console.log('\n── ' + label);
    console.log('   actions hidden=' + out.actionsHidden + ' calc=' + out.calcHidden + ' save=' + out.saveHidden);
    console.log('   card stats=' + JSON.stringify(out.cardStats) + ' emptyHidden=' + out.cardEmptyHidden
      + ' mapActionsHidden=' + out.cardMapActionsHidden + ' drawsRoute=' + out.cardHasRouteLine);
    console.log('   offline verdict=' + JSON.stringify(out.offVerdict) + ' mapSub=' + JSON.stringify(out.offMapSub)
      + '/' + out.offMapState + ' dataSub=' + JSON.stringify(out.offDataSub));
    console.log('   cache notice hidden=' + out.cacheNoticeHidden + ' text=' + JSON.stringify(out.cacheNoticeText));
    console.log('   chain=' + JSON.stringify(out.chain) + ' hasRoute=' + out.hasRoute);
    return out;
  };

  await step('boot (auto origin?)', null);

  await step('set start point', () => page.evaluate(() => {
    tdSetField(document.getElementById('shell-canvas'), 'origin', '38.9838, -3.9305');
  }));

  await step('set end point', () => page.evaluate(() => {
    tdSetField(document.getElementById('shell-canvas'), 'destination', '39.5000, -4.0000');
  }));

  await step('calculate (fabricate the inline route the router would hand back)', () => page.evaluate(() => {
    const c = document.getElementById('shell-canvas');
    const route = {
      id: null, inline: true, name: 'Start → End', activity: 'hike', distance: 42.1,
      duration: 36000, ascent: 640, descent: 610, transportMode: 'hiking',
      waypoints: [{ name: 'Start', lat: 38.9838, lon: -3.9305 }, { name: 'End', lat: 39.5, lon: -4 }],
      routeFeature: { type: 'Feature', geometry: { type: 'LineString', coordinates: [[-3.9305, 38.9838], [-3.97, 39.24], [-4, 39.5]] }, properties: { summary: { distance: 42100, duration: 36000 } } }
    };
    tdApplyCalculatedRoute(c, route);
  }));

  await step('change the END point', () => page.evaluate(() => {
    tdSetField(document.getElementById('shell-canvas'), 'destination', '39.4000, -3.8000');
  }));

  await step('change the START point', () => page.evaluate(() => {
    tdSetField(document.getElementById('shell-canvas'), 'origin', '38.5000, -3.6000');
  }));

  await step('add a stop', () => page.evaluate(() => {
    tdSetField(document.getElementById('shell-canvas'), 'destination-1', '38.8000, -3.7000');
  }));

  await step('re-apply a route, then click the ✕ on the end point', async () => {
    await page.evaluate(() => {
      const c = document.getElementById('shell-canvas');
      tdApplyCalculatedRoute(c, {
        id: null, inline: true, name: 'Start → End', activity: 'hike', distance: 42.1,
        duration: 36000, ascent: 640, descent: 610, transportMode: 'hiking',
        waypoints: [{ name: 'Start', lat: 38.5, lon: -3.6 }, { name: 'Stop', lat: 38.8, lon: -3.7 }, { name: 'End', lat: 39.4, lon: -3.8 }],
        routeFeature: { type: 'Feature', geometry: { type: 'LineString', coordinates: [[-3.6, 38.5], [-3.7, 38.8], [-3.8, 39.4]] }, properties: { summary: { distance: 42100, duration: 36000 } } }
      });
    });
    await page.waitForTimeout(400);
    // A real click event on the ✕ (playwright's hit-tested click is blocked by
    // the harness's server-error modal, which is unrelated to this path).
    await page.evaluate(() => {
      const close = document.querySelector('#smc-server-error [data-smc-close], #smc-server-error .smc-close');
      if (close) close.click();
    });
    await page.evaluate(() => document.getElementById('td-pill-dest-clear').click());
  });

  await step('re-apply a route, then remove a STOP pill', async () => {
    await page.evaluate(() => {
      const c = document.getElementById('shell-canvas');
      tdSetField(c, 'destination', '39.4000, -3.8000');
      tdSetField(c, 'destination-1', '38.8000, -3.7000');
    });
    await page.waitForTimeout(300);
    await page.evaluate(() => {
      const c = document.getElementById('shell-canvas');
      tdApplyCalculatedRoute(c, {
        id: null, inline: true, name: 'Start → End', activity: 'hike', distance: 42.1,
        duration: 36000, ascent: 640, descent: 610, transportMode: 'hiking',
        waypoints: [{ name: 'Start', lat: 38.5, lon: -3.6 }, { name: 'Stop', lat: 38.8, lon: -3.7 }, { name: 'End', lat: 39.4, lon: -3.8 }],
        routeFeature: { type: 'Feature', geometry: { type: 'LineString', coordinates: [[-3.6, 38.5], [-3.7, 38.8], [-3.8, 39.4]] }, properties: { summary: { distance: 42100, duration: 36000 } } }
      });
    });
    await page.waitForTimeout(400);
    await page.evaluate(() => {
      const c = document.getElementById('shell-canvas');
      const extra = c.querySelector('#td-extra-dests');
      const pill = extra && extra.children[extra.children.length - 1];
      const btn = pill && pill.querySelector('.td-pill-remove');
      if (btn) btn.click();
    });
  });

  await step('control: Reset (a blank slate — the route must go too)', () => page.evaluate(() => {
    window.resetDraft(document.getElementById('shell-canvas'));
  }));

  await step('clear the START point (origin ✕, if the pill has one)', () => page.evaluate(() => {
    const c = document.getElementById('shell-canvas');
    const clear = c.querySelector('#td-origin-clear, #td-pill-origin-clear');
    if (clear) clear.click();
  }));

  console.log('\ninputs: ' + JSON.stringify(await page.evaluate(READ_PILLS)));
  if (errors.length) console.log('\nPAGE ERRORS: ' + JSON.stringify(errors.slice(0, 4)));
  await browser.close();
  harness.kill();
})().catch((e) => { console.error(e); process.exit(1); });
