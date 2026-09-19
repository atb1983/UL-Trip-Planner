'use strict';
/**
 * .freebuff/dash-map-expand.cjs — the dashboard map preview, cut off after a
 * collapse → expand, measured in the REAL built app (public/, headless Chromium).
 *
 * User report: "if this widget was collapsed and then we expand it, the map
 * shows cutoff" — and the DOM they pasted is a Leaflet instance still measured
 * at ~0×0 (marker and map pane at translate3d(0,0,0), one tile, real 256 box).
 *
 * `.freebuff/dash-map-remeasure.cjs` covers "collapsed BEFORE mount". This probe
 * walks the orders it does NOT: expanded-first mounts, the real header tap
 * (BaseWidget.installHeaderCollapse → WidgetRegistry.setWidgetState), the
 * grid-span width change a mini slot takes, and a re-mount while collapsed.
 *
 * Run: node .freebuff/dash-map-expand.cjs
 */
const { spawn } = require('child_process');
const path = require('path');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..');
const PORT = 4939;
const HOME = { name: 'Madrid', lat: 38.9838, lon: -3.9305 };

async function launchAny() {
  const tries = [{}, { channel: 'msedge' }, { channel: 'chrome' }];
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

const READ = () => {
  const slot = document.getElementById('probe-slot');
  const el = slot ? slot.querySelector('#dash-map-preview') : null;
  if (!slot || !el) return { found: false };
  const map = el._tdLeafletMap || null;
  let size = null;
  try { size = map && map.getSize ? { x: map.getSize().x, y: map.getSize().y } : null; } catch (e) { size = null; }
  const pane = el.querySelector('.leaflet-map-pane');
  const marker = el.querySelector('.leaflet-marker-icon');
  return {
    found: true,
    slotState: slot.getAttribute('data-widget-state'),
    wrapperState: (function () {
      const w = slot.querySelector(':scope > .widget');
      return w ? w.getAttribute('data-widget-state') : null;
    })(),
    slotW: Math.round(slot.getBoundingClientRect().width),
    client: { w: el.clientWidth, h: el.clientHeight },
    display: getComputedStyle(el).display,
    wrapperDisplay: (function () {
      const w = slot.querySelector(':scope > .widget');
      return w ? getComputedStyle(w).display : null;
    })(),
    hasMap: !!map,
    observer: !!el._tdPreviewResizeObserver,
    size,
    tiles: el.querySelectorAll('img.leaflet-tile').length,
    pane: pane ? String(pane.style.transform || '') : null,
    marker: marker ? String(marker.style.transform || '') : null,
    inStep: !!(map && size && el.clientWidth > 0
      && Math.abs(size.x - el.clientWidth) <= 1 && Math.abs(size.y - el.clientHeight) <= 1),
    zeroSized: !!(size && size.x <= 1 && size.y <= 1),
  };
};

/** The widget's own header tap — what the user actually does. */
const TAP_HEADER = () => {
  const slot = document.getElementById('probe-slot');
  const header = slot ? slot.querySelector('.widget .w-h') : null;
  if (!header) return 'no-header';
  header.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
  return slot.getAttribute('data-widget-state');
};

(async () => {
  const harness = await startHarness();
  const browser = await launchAny();
  const page = await browser.newPage({ viewport: { width: 1440, height: 1100 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e.message || e)));

  await page.goto('http://127.0.0.1:' + PORT + '/', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => !!(window.WidgetRegistry && window.mountMapWidget),
    null, { timeout: 40000 });

  await page.evaluate((home) => {
    if (window.globalLocationStore && typeof window.globalLocationStore === 'object') {
      window.globalLocationStore.getHomeLocationFlat = function () { return home; };
    } else {
      window.globalLocationStore = { getHomeLocationFlat: function () { return home; } };
    }
  }, HOME);

  // A dashboard-shaped host: two 624px columns, a spanning slot (the mini rule
  // drops a spanning slot to ONE column, so its width really changes).
  await page.evaluate(() => {
    const host = document.createElement('div');
    host.id = 'probe-host';
    host.style.cssText = 'position:fixed;left:0;top:0;width:1280px;z-index:99999;background:#0b1220;'
      + 'display:grid;grid-template-columns:repeat(2,624px);gap:16px;align-content:start';
    const slot = document.createElement('div');
    slot.id = 'probe-slot';
    slot.setAttribute('data-widget', 'DashboardMap');
    slot.className = 'grid-span-2';
    host.appendChild(slot);
    document.body.appendChild(host);
  });

  const results = [];
  const step = async (label, action) => {
    if (action) await page.evaluate(action);
    await page.waitForTimeout(1500);
    const r = await page.evaluate(READ);
    results.push({ label, r });
    console.log(label.padEnd(42) + ' ' + JSON.stringify(r));
    return r;
  };

  const reset = () => page.evaluate(() => {
    const slot = document.getElementById('probe-slot');
    if (window.mapLeaflet && window.mapLeaflet.destroyLocationPreview) {
      const el = slot.querySelector('#dash-map-preview');
      if (el) window.mapLeaflet.destroyLocationPreview(el);
    }
    slot.innerHTML = '';
    slot.removeAttribute('data-widget-state');
    slot.className = 'grid-span-2';
  });

  // ── S1: expanded mount → header-tap collapse → header-tap expand ───────
  await reset();
  await step('S1a expanded mount', () => {
    window.WidgetRegistry.setWidgetState(document.getElementById('probe-slot'), 'expanded');
    window.mountMapWidget(document.getElementById('probe-slot'), {});
  });
  await step('S1b header tap → mini', TAP_HEADER);
  await step('S1c header tap → expanded', TAP_HEADER);

  // ── S2: collapsed, then a re-mount while collapsed, then expand ────────
  await reset();
  await step('S2a expanded mount', () => {
    window.WidgetRegistry.setWidgetState(document.getElementById('probe-slot'), 'expanded');
    window.mountMapWidget(document.getElementById('probe-slot'), {});
  });
  await step('S2b header tap → mini', TAP_HEADER);
  await step('S2c refreshMapWidget while mini', () => {
    window.refreshMapWidget(document.getElementById('probe-slot'), {});
  });
  await step('S2d header tap → expanded', TAP_HEADER);

  // ── S3: the widget re-renders (async wiki fetch) AFTER the expand ──────
  await reset();
  await step('S3a mini, then mount', () => {
    window.WidgetRegistry.setWidgetState(document.getElementById('probe-slot'), 'mini');
    window.mountMapWidget(document.getElementById('probe-slot'), {});
  });
  await step('S3b header tap → expanded', TAP_HEADER);
  await step('S3c re-mount while expanded', () => {
    window.mountMapWidget(document.getElementById('probe-slot'), {});
  });

  // ── S4: the control the existing harness proves (mini before mount) ────
  await reset();
  await step('S4a mini, then mount', () => {
    window.WidgetRegistry.setWidgetState(document.getElementById('probe-slot'), 'mini');
    window.mountMapWidget(document.getElementById('probe-slot'), {});
  });
  await step('S4b header tap → expanded', TAP_HEADER);

  // ── S5: the same cut-off WITH THE OBSERVER DISABLED. This is the case the
  //        probe above cannot reach in Chromium (it always delivers an entry),
  //        so it is the only way to prove the widget's own onStateChange hook
  //        is what repairs the preview rather than the observation.
  await reset();
  await step('S5a expanded mount', () => {
    window.WidgetRegistry.setWidgetState(document.getElementById('probe-slot'), 'expanded');
    window.mountMapWidget(document.getElementById('probe-slot'), {});
  });
  await step('S5b collapse', TAP_HEADER);
  await step('S5c neuter ResizeObserver + re-mount while mini', () => {
    // A stub that never calls back: no observation can arrive, so only the
    // widget's own onStateChange hook can repair the preview on expand.
    window.__RO_CALLS__ = 0;
    window.ResizeObserver = function () {
      this.observe = function () {};
      this.disconnect = function () {};
      this.unobserve = function () {};
    };
    window.refreshMapWidget(document.getElementById('probe-slot'), {});
  });
  const s5mini = results[results.length - 1].r;
  const s5 = await step('S5d expand (observer neutered)', TAP_HEADER);
  const roCalls = await page.evaluate(() => window.__RO_CALLS__);
  console.log('\nS5: observer neutered (calls=' + roCalls + '), instance at expand = '
    + JSON.stringify(s5.size) + ' client=' + JSON.stringify(s5.client));

  const bad = results.filter((x) => x.r.found && !x.r.inStep
    && x.r.client.w > 0 && x.r.client.h > 0);
  if (s5mini.size.x > 1) bad.push({ label: 'S5 precondition (instance not 0x0 while collapsed)' });
  if (!s5.inStep) bad.push({ label: 'S5 (expand with no observation) out of step' });
  console.log('\nOUT OF STEP after the sequence: '
    + (bad.length ? bad.map((b) => b.label).join('; ') : 'none'));
  console.log('ZERO-SIZED while visible: '
    + (results.filter((x) => x.r.found && x.r.display !== 'none' && x.r.zeroSized)
      .map((x) => x.label).join('; ') || 'none'));
  if (errors.length) console.log('PAGE ERRORS ' + JSON.stringify(errors.slice(0, 4)));
  await browser.close();
  harness.kill();
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
