'use strict';
/**
 * .freebuff/where-route-row.cjs — the WHERE section's route row + the stops hint.
 *
 * Two user requests:
 *   1. "id=\"td-route-bar\" integrate it with <div class=\"td-route-actions\">" —
 *      the route LIFECYCLE actions live in the route bar now, so the section has
 *      ONE row of route controls above the chain.
 *   2. the "Stops go between start and end point." label "needs to be hidden
 *      unless there is a destination set".
 *
 * Runs against the built app (real layout):
 *   • the actions are INSIDE #td-route-bar and share its row with the trigger,
 *   • Calculate is what shows with two located points and no route,
 *   • the hint is display:none with no destination, shown with one, and gone
 *     again when the destination is cleared,
 *   • a loaded route hides the hint by hiding its CHAIN (not by a second writer).
 *
 * Run: node .freebuff/where-route-row.cjs
 */
const { spawn } = require('child_process');
const path = require('path');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..');
const PORT = 4997;
let passed = 0;
const failures = [];
function ok(label, cond, detail) {
  if (cond) { passed++; console.log('  ok   ' + label); }
  else { failures.push(label + (detail ? ' — ' + detail : '')); console.log('  FAIL ' + label + (detail ? ' — ' + detail : '')); }
}

async function launchAny() {
  const tries = [{}, { channel: 'msedge' }, { channel: 'chrome' },
    { executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe' },
    { executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe' }];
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

/* Mount once, then let the caller drive the real seams. */
const BOOT = () => {
  const canvas = document.getElementById('shell-canvas');
  if (!window.__wrMounted && typeof window.globalMountTripDesignerView === 'function') {
    window.globalMountTripDesignerView(canvas, { locale: 'en' });
    window.__wrMounted = true;
  }
  return canvas;
};

/* Everything this probe reads, from the built DOM. */
const READ = () => {
  const canvas = document.getElementById('shell-canvas');
  const q = (s) => canvas.querySelector(s);
  const box = (s) => {
    const el = q(s);
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return { left: Math.round(r.left), right: Math.round(r.right), top: Math.round(r.top),
      bottom: Math.round(r.bottom), w: Math.round(r.width), h: Math.round(r.height) };
  };
  const hint = q('#td-stops-hint');
  const chain = q('#td-route-chain');
  const actions = q('#td-route-actions');
  return {
    bar: box('#td-route-bar'),
    trigger: box('#td-route-open'),
    actions: box('#td-route-actions'),
    calc: box('#td-route-calc'),
    save: box('#td-route-save'),
    actionsInsideBar: !!(actions && actions.parentElement
      && (actions.parentElement.id === 'td-route-bar' || !!actions.closest('#td-route-bar'))),
    // Same row: the two halves' tops line up (a row, not two stacked blocks).
    sameRow: (function () {
      const a = box('#td-route-open'); const c = box('#td-route-calc');
      const t = (a && a.h > 0) ? a : null;
      const u = (c && c.h > 0) ? c : null;
      if (!t || !u) return 'n/a';
      return Math.abs((t.top + t.h / 2) - (u.top + u.h / 2)) < 6;
    })(),
    calcHidden: !!(q('#td-route-calc') && q('#td-route-calc').hidden),
    saveHidden: !!(q('#td-route-save') && q('#td-route-save').hidden),
    actionsHidden: !!(actions && actions.hidden),
    hintHiddenAttr: hint ? hint.hasAttribute('hidden') : 'no-hint',
    hintDisplay: hint ? getComputedStyle(hint).display : 'no-hint',
    hintInsideChain: !!(hint && chain && chain.contains(hint)),
    hintRendered: !!(hint && hint.getBoundingClientRect().height > 0),
    chainHidden: chain ? chain.hidden : 'no-chain',
    addStopHidden: (function () { const b = q('#td-add-stop'); return b ? b.hidden : 'no-btn'; })(),
  };
};

(async () => {
  const harness = await startHarness();
  const browser = await launchAny();
  const page = await browser.newPage({ viewport: { width: 1440, height: 1100 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e.message || e)));
  await page.goto('http://127.0.0.1:' + PORT + '/', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => !!window.TRIPDESIGNER_TEMPLATE, null, { timeout: 45000 });
  await page.waitForFunction(() => !!document.getElementById('shell-canvas'), null, { timeout: 30000 });
  await page.waitForTimeout(600);
  await page.evaluate(() => document.querySelectorAll('.shared-modal-overlay[data-open="true"]').forEach((m) => m.remove()));
  await page.evaluate(BOOT);

  // ── (a) The actions live in the bar (structure) ──────────────────────────
  const boot = await page.evaluate(READ);
  ok('the lifecycle actions are INSIDE #td-route-bar', boot.actionsInsideBar === true);
  ok('the stops hint is INSIDE the chain it belongs to', boot.hintInsideChain === true);

  // ── (b) No destination: the hint is gone, the Add-stop trigger too ───────
  ok('no destination: the stops hint is not rendered',
    boot.hintDisplay === 'none' && boot.hintHiddenAttr === true && boot.hintRendered === false,
    JSON.stringify([boot.hintDisplay, boot.hintHiddenAttr, boot.hintRendered]));
  ok('no destination: the Add stop trigger is hidden with it', boot.addStopHidden === true);

  // ── (c) Two located points, no route: the bar is ONE row with Calculate ──
  const two = await page.evaluate(() => {
    const canvas = document.getElementById('shell-canvas');
    const st = window.__tripDesignerState;
    st.origin = 'Yosemite Valley'; st.originLat = 37.7456; st.originLon = -119.5337;
    st.destination = 'Glacier Point'; st.destinationLat = 37.72; st.destinationLon = -119.46;
    window.tdRefreshRouteBarMode(canvas, st);
    window.tdRefreshRouteActions(canvas, st);
    window.tdRefreshAddStopCap(canvas);
    return true;
  });
  ok('the refresh path ran', two === true);
  const row = await page.evaluate(READ);
  ok('two located points: Calculate shows (the bar\u2019s second half)', row.calcHidden === false, JSON.stringify(row.calc));
  ok('...and the bar + the actions share ONE row', row.sameRow === true,
    'trigger=' + JSON.stringify(row.trigger) + ' calc=' + JSON.stringify(row.calc));
  ok('...the trigger sits LEFT of the action, both inside the bar',
    !!(row.trigger && row.calc && row.trigger.left < row.calc.left && row.calc.right <= row.bar.right + 1),
    'bar=' + JSON.stringify(row.bar));
  ok('a destination now reveals the stops hint',
    row.hintDisplay !== 'none' && row.hintHiddenAttr === false && row.hintRendered === true,
    JSON.stringify([row.hintDisplay, row.hintHiddenAttr, row.hintRendered]));
  await page.screenshot({ path: path.join(ROOT, '.freebuff', 'where-route-row.png') });

  // ── (d) A loaded route hides the hint by hiding its CHAIN ────────────────
  const applied = await page.evaluate(() => {
    const canvas = document.getElementById('shell-canvas');
    window.tdApplyRoute(canvas, {
      id: 'sr-probe', name: 'Probe Loop', distance: 12.5, duration: 5400, activity: 'hiking',
      waypoints: [
        { lat: 37.7456, lon: -119.5337, name: 'Yosemite Valley' },
        { lat: 37.73, lon: -119.5, name: 'Probe Stop' },
        { lat: 37.72, lon: -119.46, name: 'Glacier Point' },
      ],
    });
    return true;
  });
  ok('the library route applied', applied === true);
  const routed = await page.evaluate(READ);
  ok('a loaded route hides the CHAIN (and the hint rides it)',
    routed.chainHidden === true && routed.hintRendered === false,
    JSON.stringify([routed.chainHidden, routed.hintRendered]));
  ok('...and the bar no longer offers either action', routed.actionsHidden === true,
    JSON.stringify([routed.calcHidden, routed.saveHidden, routed.actionsHidden]));

  // ── (e) Clearing drops the destination too: the hint must NOT come back ──
  await page.evaluate(() => window.tdClearRoute(document.getElementById('shell-canvas')));
  const cleared = await page.evaluate(READ);
  ok('clearing returns the chain', cleared.chainHidden === false);
  ok('clearing leaves the stops hint HIDDEN (the destination went with the route)',
    cleared.hintHiddenAttr === true && cleared.hintRendered === false,
    JSON.stringify([cleared.hintHiddenAttr, cleared.hintDisplay]));
  ok('...and the Add stop trigger is hidden with it', cleared.addStopHidden === true);

  // ── (f) A destination set by hand brings both back ──────────────────────
  await page.evaluate(() => {
    const canvas = document.getElementById('shell-canvas');
    window.tdSetField(canvas, 'destination', 'Ciudad Real');
    window.tdRefreshAddStopCap(canvas);
  });
  const reset = await page.evaluate(READ);
  ok('a new end point reveals the hint + the trigger again',
    reset.hintHiddenAttr === false && reset.hintRendered === true && reset.addStopHidden === false,
    JSON.stringify([reset.hintHiddenAttr, reset.addStopHidden]));

  ok('no page errors during the flow', errors.length === 0, errors.join(' | '));

  await browser.close();
  harness.kill();
  console.log('\n' + passed + '/' + (passed + failures.length) + ' checks passed');
  if (failures.length) { failures.forEach((f) => console.log('  FAILED: ' + f)); process.exit(1); }
})().catch((e) => { console.error(e); process.exit(1); });
