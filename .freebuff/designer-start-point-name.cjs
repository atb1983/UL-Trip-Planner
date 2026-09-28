'use strict';
/**
 * .freebuff/designer-start-point-name.cjs — does the Trip Designer's START POINT
 * field hold a place name in the REAL app?
 *
 * Measured through the app's own entry point, not by poking state: the harness
 * ships its own home base (London) and the mount's prefill runs on every mount,
 * so a probe that writes the state directly is racing the thing it is measuring.
 * This seeds a home base that HAS a name, lets the real prefill run, and then
 * reads what the field holds, what it shows, and what the draft SAVES.
 *
 * The source rule under test: js/views/trip-designer/flash.mjs `tdSetField`
 * (a location field STORES the name it finds; the position stays in
 * originLat/originLon) + js/views/trip-designer/draft.mjs `tdRestorePlaceLabel`
 * (all three restore paths place the name before the write and re-assert it
 * after, and never adopt a stale prefill name).
 *
 * Run: node .freebuff/designer-start-point-name.cjs
 */
const { spawn } = require('child_process');
const path = require('path');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..');
const PORT = 4994;
let passed = 0;
const failures = [];
function ok(label, cond, detail) {
  if (cond) { passed++; console.log('  ok   ' + label); }
  else { failures.push(label + (detail ? ' — ' + detail : '')); console.log('  FAIL ' + label + (detail ? ' — ' + detail : '')); }
}

async function launchAny() {
  const home = process.env.HOME || '';
  const tries = [{}, { channel: 'chrome' },
    { executablePath: path.join(home, 'Library/Caches/ms-playwright/chromium-1234/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing') }];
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
    const t = setTimeout(() => reject(new Error('harness did not start')), 25000);
    child.stdout.on('data', (d) => {
      if (String(d).indexOf('serving public/') !== -1) { clearTimeout(t); resolve(child); }
    });
  });
}

/** Mount the real designer over a seeded home base and read the field. */
const MOUNT_AND_READ = (loc) => {
  const prev = document.getElementById('td-probe-host');
  if (prev) prev.remove();
  const host = document.createElement('div');
  host.id = 'td-probe-host';
  host.style.cssText = 'position:fixed;left:0;top:0;width:1200px;z-index:99999;background:#0b1220';
  document.body.appendChild(host);
  const canvas = document.createElement('div');
  canvas.id = 'shell-canvas';
  host.appendChild(canvas);
  // The canvas THIS mount rendered into, kept for the later restore case.
  // getElementById('shell-canvas') would hand back the APP's own canvas —
  // it is earlier in document order — and tdSetField's `if (input)` would
  // then find no #td-origin and skip the whole write branch, which looks
  // exactly like "the name was not stored" and is not.
  window.__tdProbeCanvas = canvas;
  // Seed BEFORE the mount: this is the shape a real home base has.
  try {
    if (loc) {
      localStorage.setItem('userlocation', JSON.stringify(loc));
      localStorage.setItem('user_location_coords', JSON.stringify({ lat: loc.lat, lon: loc.lon }));
      localStorage.setItem('user_location_name', loc.name);
    } else {
      ['userlocation', 'user_location_coords', 'user_location_name'].forEach(function (k) { localStorage.removeItem(k); });
    }
    window.userlocation = loc || undefined;
  } catch (_) {}
  let err = null;
  try { window.globalMountTripDesignerView(canvas); } catch (e) { err = String(e && e.message); }
  const st = window.tdGetState ? window.tdGetState() : null;
  const input = document.querySelector('#td-origin');
  return {
    mountError: err,
    inputFound: !!input,
    inputInMountedCanvas: !!input && !!canvas.querySelector('#td-origin'),
    inputValue: input ? input.value : null,
    origin: st ? st.origin : null,
    originName: st ? st.originName : null,
    originLat: st ? st.originLat : null,
    originLon: st ? st.originLon : null,
  };
};

(async () => {
  const child = await startHarness();
  const browser = await launchAny();
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e && e.message)));
  try {
    await page.goto('http://127.0.0.1:' + PORT + '/', { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => typeof window.globalMountTripDesignerView === 'function'
      && typeof window.tdSetField === 'function', { timeout: 30000 });
    await page.evaluate(() => document.querySelectorAll('.shared-modal-overlay').forEach((m) => m.remove()));

    // (a) A home base WITH a name — the prefill path the user is looking at.
    const named = await page.evaluate(MOUNT_AND_READ, { lat: 38.984, lon: -3.9298, name: 'Toledo' });
    console.log('\n  home base WITH a name: ' + JSON.stringify(named));
    ok('the designer mounted and found its start point field', !named.mountError && named.inputFound && named.inputInMountedCanvas,
      named.mountError || 'no #td-origin' + (named.inputInMountedCanvas ? '' : ' (not inside the mounted canvas)'));
    ok('the field STORES the name, not the coordinate pair', named.origin === 'Toledo',
      'origin = ' + JSON.stringify(named.origin));
    ok('the field SHOWS the name', named.inputValue === 'Toledo', 'input = ' + JSON.stringify(named.inputValue));
    ok('the position is still stored numerically', named.originLat === 38.984 && named.originLon === -3.9298,
      'lat/lon = ' + named.originLat + ',' + named.originLon);
    ok('no coordinate pair is left anywhere in the label', String(named.origin).indexOf('38.98') === -1,
      'origin = ' + JSON.stringify(named.origin));

    // (b) A home base with coordinates and NO name: the pair is the honest
    //     answer and must survive — nothing is invented.
    const anon = await page.evaluate(MOUNT_AND_READ, { lat: 38.984, lon: -3.9298, name: '' });
    console.log('\n  home base with NO name: ' + JSON.stringify(anon));
    ok('a nameless home base keeps its coordinates', String(anon.origin).indexOf('38.98') !== -1,
      'origin = ' + JSON.stringify(anon.origin));
    ok('and its position is stored numerically', anon.originLat === 38.984 && anon.originLon === -3.9298,
      'lat/lon = ' + anon.originLat + ',' + anon.originLon);

    // (c) RESTORE through the real seam, over a stale prefill name — the
    //     contamination case: editing a second trip must not be labelled with
    //     the first trip's home base.
    const restored = await page.evaluate(() => {
      const canvas = window.__tdProbeCanvas;
      const st = window.tdGetState();
      st.origin = '38.9838,-3.9305';
      st.originName = 'Previous Home Base';
      window.tdRestorePlaceLabel(canvas, st, { origin: '38.9840,-3.9298', originName: 'Toledo' }, 'origin');
      const input = document.querySelector('#td-origin');
      const a = { sawInput: !!canvas.querySelector('#td-origin'), origin: st.origin, originName: st.originName, inputValue: input ? input.value : null };
      // and the nameless-draft case: no name in the draft, no adoption
      st.originName = 'Previous Home Base';
      window.tdRestorePlaceLabel(canvas, st, { origin: '38.9840,-3.9298' }, 'origin');
      const b = { origin: st.origin, originName: st.originName };
      return { withName: a, nameless: b };
    });
    console.log('\n  restore over a stale prefill: ' + JSON.stringify(restored));
    ok('the restore wrote through the canvas it mounted into',
      restored.sawInput !== false, 'the canvas had no #td-origin');
    ok('a restored coordinate draft is stored as its NAME',
      restored.withName.origin === 'Toledo', 'origin = ' + JSON.stringify(restored.withName.origin));
    ok('and shown as its NAME', restored.withName.inputValue === 'Toledo',
      'input = ' + JSON.stringify(restored.withName.inputValue));
    ok('a nameless draft does NOT adopt the stale prefill name',
      restored.nameless.originName === '', 'originName = ' + JSON.stringify(restored.nameless.originName));

    if (errors.length) console.log('\n  page errors: ' + errors.slice(0, 3).join(' | '));
  } catch (e) {
    console.log('  ERROR: ' + String(e && e.message));
  } finally {
    await browser.close();
    child.kill();
  }
  console.log('\n  ' + passed + ' passed, ' + failures.length + ' failed');
  failures.forEach((f) => console.log('   - ' + f));
  process.exit(failures.length ? 1 : 0);
})();
