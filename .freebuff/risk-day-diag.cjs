'use strict';
/** .freebuff/risk-day-diag.cjs — why a multi-day trip's risk chips carry no day. */
const { spawn } = require('child_process');
const path = require('path');
const { chromium } = require('playwright');
const ROOT = path.resolve(__dirname, '..');
const PORT = 4919;

async function launchAny() {
  const tries = [{}, { channel: 'msedge' }, { channel: 'chrome' },
    { executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe' },
    { executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe' }];
  let last = null;
  for (const a of tries) { try { return await chromium.launch(Object.assign({ headless: true }, a)); } catch (e) { last = e; } }
  throw last;
}
function startHarness() {
  const child = spawn(process.execPath, [path.join(ROOT, 'e2e/harness.mjs')], {
    cwd: ROOT, env: Object.assign({}, process.env, { E2E_PORT: String(PORT) }), stdio: ['ignore', 'pipe', 'pipe'],
  });
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('harness did not start')), 20000);
    child.stdout.on('data', (d) => { if (String(d).indexOf('serving public/') !== -1) { clearTimeout(t); resolve(child); } });
  });
}

(async () => {
  const harness = await startHarness();
  const browser = await launchAny();
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  await page.goto('http://127.0.0.1:' + PORT + '/', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => !!window.TRIPDESIGNER_TEMPLATE, null, { timeout: 40000 });

  await page.evaluate(() => {
    const start = new Date();
    start.setDate(start.getDate() + 1);
    const iso = start.toISOString().slice(0, 10);
    const draft = {
      origin: 'My Location', originName: 'My Location', originLat: 38.984, originLon: -3.9298,
      destination: 'madrid', destinationName: 'madrid', activity: 'hike', crew: 'solo',
      startDate: iso, durationDays: 3, distance: 46.1, packWeight: 8, tripName: 'Risk Day Diag',
      routeId: 'td-risk-diag',
    };
    localStorage.setItem('td_shell_designer_draft', JSON.stringify(draft));
    localStorage.setItem('user_location_coords', JSON.stringify({ lat: 38.984, lon: -3.9298 }));
    localStorage.setItem('user_location_name', 'My Location (38.9840, -3.9298)');
    if (window.globalShellMode && typeof window.globalShellMode.set === 'function') window.globalShellMode.set('designing');
  });
  await page.waitForTimeout(4000);
  await page.evaluate(() => { document.querySelectorAll('.shared-modal-overlay').forEach((el) => el.remove()); });

  // Drive the DESIGNER's own state to a genuine multi-day trip (the store,
  // not localStorage: the designer keeps its live state in
  // window.__tripDesignerState and seeds durationDays 0.1 = Quick Trip).
  const drove = await page.evaluate(async () => {
    const start = new Date();
    start.setDate(start.getDate() + 1);
    start.setHours(8, 0, 0, 0);
    const iso = start.toISOString().slice(0, 16);
    try {
      const s = window.tdStateStore.get();
      s.origin = 'My Location';
      s.destination = 'madrid';
      s.activity = 'hike';
      s.crew = 'solo';
      s.intensity = 'mod';
      s.startDate = iso;
      s.startSource = 'manual';
      s.durationDays = 3;
      s.tripName = 'Risk Day Diag';
      await new Promise((r) => setTimeout(r, 1500));
      const now = window.tdStateStore.get();
      return { startDate: now.startDate, durationDays: now.durationDays, previewDay: window._tdEnvPreviewDay };
    } catch (e) { return 'err: ' + e.message; }
  });
  console.log('DROVE ' + JSON.stringify(drove));
  await page.waitForTimeout(2500);
  await page.evaluate(() => { document.querySelectorAll('.shared-modal-overlay').forEach((el) => el.remove()); });

  const diag = await page.evaluate(() => {
    const txt = (el) => (el ? String(el.textContent || '').replace(/\s+/g, ' ').trim() : null);
    let state = null;
    try {
      const st = window.tdStateStore;
      state = st && typeof st.get === 'function' ? st.get() : (st ? st.state || null : null);
    } catch (e) { state = 'err: ' + e.message; }
    const risks = Array.from(document.querySelectorAll('#td-env-risks-list .td-risk-chip'));
    return {
      previewDay: window._tdEnvPreviewDay,
      state: state ? {
        origin: state.origin, startDate: state.startDate, durationDays: state.durationDays,
        activity: state.activity, keys: Object.keys(state).slice(0, 24),
      } : state,
      riskCount: risks.length,
      risks: risks.map((c) => ({ text: txt(c), day: c.getAttribute('data-day'), hasDayNode: !!c.querySelector('.td-risk-day') })),
      dayStrip: Array.from(document.querySelectorAll('#td-env-day-strip [data-day], #td-env-daystrip [data-day], .td-env-day[data-day]'))
        .map((el) => ({ d: el.getAttribute('data-day'), cls: el.className, selected: el.getAttribute('aria-selected') || el.getAttribute('aria-pressed') })),
      directCall: (() => {
        try {
          if (!state || typeof state !== 'object') return 'no state';
          const wx = window.__tdEnvWx || window.tdEnvLastWx || null;
          const rows = window.tdEnvWeatherRisks ? window.tdEnvWeatherRisks(state, wx) : 'no fn';
          return Array.isArray(rows) ? rows.map((r) => ({ label: r.label && String(r.label).slice(0, 40), day: r.day, sev: r.severity })) : String(rows);
        } catch (e) { return 'err: ' + e.message; }
      })(),
      wxGlobals: Object.keys(window).filter((k) => /wx|weather/i.test(k)).slice(0, 20),
    };
  });
  console.log(JSON.stringify(diag, null, 1));
  await page.screenshot({ path: path.join(ROOT, '.freebuff/risk-day-diag.png') });
  await browser.close();
  harness.kill();
})().catch((e) => { console.error(e); process.exit(1); });
