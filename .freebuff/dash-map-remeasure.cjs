'use strict';
/**
 * .freebuff/dash-map-remeasure.cjs — the reported map cut-off, measured in the
 * REAL built app (public/, headless Chromium via e2e/harness.mjs).
 *
 * User report: the dashboard map preview appears CUT OFF when the widget was
 * collapsed and then expanded — and resizing the window fixes it. That is
 * Leaflet's cached container size: the instance measures its host ONCE at
 * creation, its only automatic re-measure is the browser's own `resize` event,
 * and a widget's own show/hide never fires one.
 *
 * The faithful sequence matters. DashboardView collapses widget slots BEFORE
 * their widgets mount (WidgetRegistry.setWidgetState at mount time), so on the
 * dashboard the map instance is created while `[data-widget-state="mini"]
 * .dash-map-preview{display:none}` holds — i.e. at a 0×0 box. Expanding it is
 * what the user did, and with Leaflet's cached size that left the map drawing
 * into a zero-sized box until a window resize.
 *
 * Checks (no window resize anywhere in this harness):
 *   1. the widget mounts a live Leaflet instance on a collapsed slot;
 *   2. while collapsed the instance really is measured at ~0×0 (the bug's
 *      precondition, not an assumption);
 *   3. expanding it leaves the instance IN STEP with the host's content box
 *      (the seam's per-host re-measure);
 *   4. tiles render at full size and the pane is not left offset;
 *   5. a collapse → expand round trip stays in step (idempotent wiring).
 *
 * Run: node .freebuff/dash-map-remeasure.cjs   (exit 0 = all checks pass)
 */
const { spawn } = require('child_process');
const path = require('path');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..');
const PORT = 4927;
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

/**
 * What the preview element and its Leaflet instance are actually doing.
 *
 * `client` is the CONTENT box Leaflet measures (clientWidth/Height); `rect` is
 * the border box. Comparing getSize() against `rect` is off by the 1px border,
 * which is exactly the kind of false positive that hides a real regression.
 */
const READ_PREVIEW = () => {
  const el = document.getElementById('dash-map-preview');
  if (!el) return { found: false };
  const rect = el.getBoundingClientRect();
  const map = el._tdLeafletMap || null;
  let size = null;
  try { size = map && map.getSize ? { x: map.getSize().x, y: map.getSize().y } : null; } catch (e) { size = null; }
  return {
    found: true,
    rect: { w: Math.round(rect.width), h: Math.round(rect.height) },
    client: { w: el.clientWidth, h: el.clientHeight },
    display: getComputedStyle(el).display,
    size,
    hasMap: !!map,
    observer: !!el._tdPreviewResizeObserver,
    tiles: el.querySelectorAll('img.leaflet-tile').length,
    tileBoxes: Array.prototype.slice.call(el.querySelectorAll('img.leaflet-tile'))
      .map((t) => { const r = t.getBoundingClientRect(); return { w: Math.round(r.width), h: Math.round(r.height) }; })
      .slice(0, 3),
    paneTransform: (function () {
      const p = el.querySelector('.leaflet-map-pane');
      return p ? String(p.style.transform || '') : null;
    })(),
  };
};

const inStep = (r) => !!(r && r.hasMap && r.size && r.client && r.client.w > 0
  && Math.abs(r.size.x - r.client.w) <= 1 && Math.abs(r.size.y - r.client.h) <= 1);
const zeroSized = (r) => !!(r && r.size && r.size.x <= 1 && r.size.y <= 1);

(async () => {
  const harness = await startHarness();
  const browser = await launchAny();
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e.message || e)));

  await page.goto('http://127.0.0.1:' + PORT + '/', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => !!(window.WidgetRegistry && window.mountMapWidget), null, { timeout: 40000 });

  await page.evaluate((home) => {
    try { localStorage.setItem('td_home_location', JSON.stringify(home)); } catch (e) {}
    if (window.globalLocationStore && typeof window.globalLocationStore === 'object') {
      window.globalLocationStore.getHomeLocationFlat = function () { return home; };
    } else {
      window.globalLocationStore = { getHomeLocationFlat: function () { return home; } };
    }
  }, HOME);

  // The dashboard's own order: collapse the slot, THEN mount the widget.
  const mounted = await page.evaluate(() => {
    const host = document.querySelector('.dashboard-view') || document.querySelector('#shell-canvas') || document.body;
    const slot = document.createElement('div');
    slot.setAttribute('data-widget', 'map');
    slot.id = 'harness-map-slot';
    slot.style.width = '360px';
    host.appendChild(slot);
    window.WidgetRegistry.setWidgetState(slot, 'mini');
    let error = null;
    try { window.mountMapWidget(slot, {}); } catch (e) { error = String((e && e.message) || e); }
    return {
      mounted: !!slot.querySelector('#dash-map-preview'),
      state: window.WidgetRegistry.getWidgetState(slot),
      error,
    };
  });
  console.log('MOUNT    ' + JSON.stringify(mounted));
  await page.waitForTimeout(1600);

  const whileMini = await page.evaluate(READ_PREVIEW);

  await page.evaluate(() => {
    window.WidgetRegistry.setWidgetState(document.getElementById('harness-map-slot'), 'expanded');
  });
  await page.waitForTimeout(1200);
  const afterExpand = await page.evaluate(READ_PREVIEW);

  // Round trip: the user may collapse it again and come back later.
  await page.evaluate(() => {
    window.WidgetRegistry.setWidgetState(document.getElementById('harness-map-slot'), 'mini');
  });
  await page.waitForTimeout(400);
  await page.evaluate(() => {
    window.WidgetRegistry.setWidgetState(document.getElementById('harness-map-slot'), 'expanded');
  });
  await page.waitForTimeout(1200);
  const afterRoundTrip = await page.evaluate(READ_PREVIEW);

  const checks = [];
  const ok = (name, pass, detail) => { checks.push({ name, pass: !!pass, detail: detail === undefined ? '' : String(detail) }); };

  ok('mount: a collapsed slot still mounts the widget', mounted.mounted && mounted.state === 'mini',
    JSON.stringify(mounted));
  ok('mount: the widget created a LIVE Leaflet instance', whileMini.found && whileMini.hasMap);
  ok('mount: the host carries the re-measure observer', whileMini.observer === true);
  // The bug's precondition, measured rather than assumed: the instance was
  // created while its host was display:none, so Leaflet cached a 0×0 box.
  ok('collapsed: the instance is measured at ~0×0 (the cut-off precondition)',
    whileMini.display === 'none' && zeroSized(whileMini),
    'display=' + whileMini.display + ' map=' + JSON.stringify(whileMini.size));

  ok('expand: the host is visible with a real box',
    afterExpand.display !== 'none' && afterExpand.client && afterExpand.client.h > 100,
    'display=' + afterExpand.display + ' client=' + JSON.stringify(afterExpand.client));
  // THE assertion the reported bug fails: with Leaflet's cached size the
  // instance stays 0×0 here, and the user sees a cut-off preview until the
  // window is resized. No resize happens anywhere in this harness.
  ok('expand: the instance is back IN STEP with its host (no window resize)',
    inStep(afterExpand),
    'map=' + JSON.stringify(afterExpand.size) + ' client=' + JSON.stringify(afterExpand.client));
  ok('expand: tiles render at their full size',
    (afterExpand.tiles || 0) > 0 && (afterExpand.tileBoxes || []).every((b) => b.w === 256 && b.h === 256),
    'tiles=' + afterExpand.tiles + ' ' + JSON.stringify(afterExpand.tileBoxes));
  // Leaflet centres the map pane at half the container; a stale 0×0 instance
  // leaves it at 0,0 (exactly what the collapsed reading shows) — so this is
  // the discriminator between "re-measured" and "still drawing into nothing".
  const paneOffset = (function () {
    const m = /translate3d\((-?\d+(?:\.\d+)?)px,\s*(-?\d+(?:\.\d+)?)px/.exec(String(afterExpand.paneTransform || ''));
    return m ? { x: Number(m[1]), y: Number(m[2]) } : null;
  })();
  ok('expand: the pane is centred for the REAL box (not the 0×0 one)',
    !!paneOffset && Math.abs(paneOffset.x - afterExpand.client.w / 2) <= 1
      && Math.abs(paneOffset.y - afterExpand.client.h / 2) <= 1,
    String(afterExpand.paneTransform) + ' vs client ' + JSON.stringify(afterExpand.client));
  ok('round trip: collapse → expand stays in step',
    inStep(afterRoundTrip)
      && afterRoundTrip.observer === true
      && afterRoundTrip.size.x === afterExpand.size.x,
    'map=' + JSON.stringify(afterRoundTrip.size) + ' client=' + JSON.stringify(afterRoundTrip.client));
  ok('round trip: no page errors', errors.length === 0, errors.slice(0, 3).join(' | '));

  const failed = checks.filter((c) => !c.pass);
  console.log('WHILE-MINI ' + JSON.stringify(whileMini));
  console.log('EXPANDED   ' + JSON.stringify(afterExpand));
  console.log('ROUNDTRIP  ' + JSON.stringify(afterRoundTrip));
  checks.forEach((c) => console.log((c.pass ? '  ✓ ' : '  ✗ ') + c.name + (c.detail ? '  [' + c.detail + ']' : '')));
  console.log('\n' + (checks.length - failed.length) + '/' + checks.length + ' checks passed'
    + (failed.length ? ' — FAILED: ' + failed.map((f) => f.name).join('; ') : ''));
  if (errors.length) console.log('PAGE ERRORS ' + JSON.stringify(errors.slice(0, 4)));
  await page.screenshot({ path: path.join(ROOT, '.freebuff/dash-map-remeasure.png'), fullPage: false });
  await browser.close();
  harness.kill();
  process.exit(failed.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
