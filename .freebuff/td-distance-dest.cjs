'use strict';
/**
 * .freebuff/td-distance-dest.cjs — the Trip Summary's Distance row and the
 * Details distance pill, as the SERVED app paints them.
 *
 * User report: the summary row said "Optional" while the pill showed a
 * distance, and clearing the end point seemed to change the answer. Both
 * surfaces now read ONE resolver (`tdTripDistanceLabel`), so this probe drives
 * the REAL clear path (#td-pill-dest-clear) and checks that the two agree in
 * every state — a picked distance, a coordinate-derived one, a unit-preference
 * change, and a chain that no longer has an end point.
 *
 * Run: node .freebuff/td-distance-dest.cjs
 */
const { spawn } = require('child_process');
const path = require('path');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..');
const PORT = 4946;
const SHOT = '/tmp/td-distance-dest.png';

let passed = 0;
const failures = [];
function ok(label, cond, detail) {
  if (cond) { passed++; console.log('  ✓ ' + label); }
  else { failures.push(label + (detail ? ' — ' + detail : '')); console.log('  ✗ ' + label + (detail ? ' — ' + detail : '')); }
}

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

const PROBE = async () => {
  const canvas = document.getElementById('shell-canvas');
  if (typeof window.globalMountTripDesignerView === 'function') {
    window.globalMountTripDesignerView(canvas, { locale: 'en' });
  }
  const st = window.__tripDesignerState;
  const read = () => {
    const sum = canvas.querySelector('[data-bind="insp-sum-distance"]');
    const pill = canvas.querySelector('#td-distance-pill-val');
    return {
      summary: sum ? String(sum.textContent).trim() : null,
      pill: pill ? String(pill.textContent).trim() : null,
      shared: (typeof window.tdTripDistanceLabel === 'function')
        ? window.tdTripDistanceLabel(st) : 'NO-RESOLVER',
      stateDistance: st ? st.distance : 'NO-STATE',
    };
  };
  const settle = async () => {
    try { window.tdRefreshDetailPillLabels(canvas); } catch (_) {}
    try { window.tdRefreshCompletion(canvas, st); } catch (_) {}
    try { window.tdScheduleInspectorRefresh(canvas); } catch (_) {}
    await new Promise((r) => setTimeout(r, 200));
    try { window.tdRefreshDetailPillLabels(canvas); } catch (_) {}
    try { window.tdRefreshCompletion(canvas, st); } catch (_) {}
    await new Promise((r) => setTimeout(r, 200));
  };
  const setChain = async (withDest) => {
    st.origin = 'Madrid';
    st.originName = 'Madrid';
    st.originLat = 40.4168;
    st.originLon = -3.7038;
    st.destination = withDest ? 'Toledo' : '';
    st.destinationName = withDest ? 'Toledo' : '';
    st.destinationLat = withDest ? 39.8628 : null;
    st.destinationLon = withDest ? -4.0273 : null;
    st.destinationObj = null;
    st.originObj = null;
    st.destinations = [];
    st.startDate = '2026-09-25T08:00';
    st.durationDays = 1;
    if (typeof window.tdRenderLocationPills === 'function') window.tdRenderLocationPills(canvas, st);
    await settle();
  };

  const out = {};

  // ── 1) A picked / preset distance (state.distance) ─────────────────────
  await setChain(true);
  st.distance = 160.5;
  await settle();
  out.picked = read();

  // ── 2) A MANUAL chain (state.distance 0) — coordinate-derived ───────────
  st.distance = 0;
  await settle();
  out.manual = read();

  // ── 3) The unit preference must reach the manual path too ───────────────
  if (window.Units && typeof window.Units.isImperial === 'function') {
    const before = window.Units.isImperial();
    try {
      window.localStorage.setItem('td_units', 'imperial');
      if (typeof window.Units.setSystem === 'function') window.Units.setSystem('imperial');
    } catch (_) {}
    await settle();
    out.imperial = read();
    try {
      if (typeof window.Units.setSystem === 'function') window.Units.setSystem(before ? 'imperial' : 'metric');
      window.localStorage.setItem('td_units', before ? 'imperial' : 'metric');
    } catch (_) {}
  }

  // ── 4) Clearing the end point through the REAL ✕ ────────────────────────
  await setChain(true);
  const clear = canvas.querySelector('#td-pill-dest-clear');
  if (clear) clear.click();
  await settle();
  out.afterClear = read();
  out.clearFound = !!clear;

  return out;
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
  await page.waitForTimeout(600);

  const out = await page.evaluate(PROBE);
  console.log('\n' + JSON.stringify(out, null, 2));

  ok('one resolver exists', out.picked.shared !== 'NO-RESOLVER', String(out.picked.shared));
  ok('picked distance: the summary row and the pill state the SAME thing',
    out.picked.summary === out.picked.pill && out.picked.summary === out.picked.shared,
    JSON.stringify([out.picked.summary, out.picked.pill, out.picked.shared]));
  ok('picked distance: it reads the trip\u2019s own value (161 km)',
    out.picked.summary === '161 km', out.picked.summary);

  ok('manual chain: the summary row and the pill still agree',
    out.manual.summary === out.manual.pill && out.manual.summary === out.manual.shared,
    JSON.stringify([out.manual.summary, out.manual.pill, out.manual.shared]));
  ok('manual chain: it measures the declared points',
    /^\d+(\.\d+)? km$/.test(String(out.manual.summary)), out.manual.summary);

  if (out.imperial) {
    ok('the unit preference reaches the manual chain too (miles)',
      /mi$/.test(String(out.imperial.summary)),
      JSON.stringify([out.imperial.summary, out.imperial.pill]));
    ok('imperial: the two surfaces still agree',
      out.imperial.summary === out.imperial.pill,
      JSON.stringify([out.imperial.summary, out.imperial.pill]));
  }

  ok('the real \u2715 was found on the destination pill', out.clearFound === true);
  // The EMPTY state is the one place the two surfaces differ ON PURPOSE: an
  // optional summary field reads "Optional" and the pill names its own
  // placeholder. What must never happen is a HALF-empty answer — one surface
  // keeping a distance the resolver no longer returns.
  ok('after clearing: both surfaces read the resolver\u2019s own empty answer',
    out.afterClear.shared === '' && out.afterClear.summary === 'Optional'
      && out.afterClear.pill === 'No distance set',
    JSON.stringify([out.afterClear.shared, out.afterClear.summary, out.afterClear.pill]));
console.log('');
  await page.screenshot({ path: SHOT });
  console.log('screenshot: ' + SHOT);
  console.log(passed + ' passed, ' + failures.length + ' failed');
  failures.forEach((f) => console.log('  - ' + f));
  if (errors.length) console.log('PAGE ERRORS: ' + JSON.stringify(errors.slice(0, 4)));
  await browser.close();
  harness.kill();
  process.exit(failures.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
