'use strict';
/**
 * .freebuff/plan-similar-trip.cjs — driven in the REAL built app (public/).
 *
 * User request: the Trip Details summary footer's 📋 Copy Summary button (a
 * second copy affordance — the drawer header already copies) becomes
 * "🔁 Plan similar trip": open the Trip Designer pre-seeded from the trip the
 * summary describes.
 *
 * This probe walks the real path — seed one archived trip → open the Trip
 * History panel from the rail → Inspect → the Trip Details summary → click the
 * CTA — and then reads what the designer was actually handed.
 *
 * Run: node .freebuff/plan-similar-trip.cjs   (exit 0 = every check passes)
 */
const { spawn } = require('child_process');
const path = require('path');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..');
const PORT = 4981;

const SEED_TRIP = {
  id: 'log-similar-1',
  title: 'Old Ridge Traverse',
  name: 'Old Ridge Traverse',
  origin: 'Malagon',
  destination: 'Madrid',
  activity: 'Hiking',
  durationDays: 3,
  distanceKm: 42.5,
  startTs: 1780000000000,
  endTs: 1780100000000,
  days: { D1: { distance: 14, notes: 'day one' }, D2: { distance: 14 }, D3: { distance: 14 } },
  missionParams: {
    origin: 'Malagon', originName: 'Malagon', originLat: 39.0498, originLon: -3.8543,
    destination: 'Madrid', destinationName: 'Madrid', destinationLat: 40.4168, destinationLon: -3.7038,
    cityInput: 'Malagon', activity: 'Hiking', durationDays: 3, distanceKm: 42.5,
  },
};

let passed = 0;
const failures = [];
function ok(label, cond, detail) {
  if (cond) { passed++; console.log('  ok   ' + label); }
  else { failures.push(label + (detail ? ' — ' + detail : '')); console.log('  FAIL ' + label + (detail ? ' — ' + detail : '')); }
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
    const t = setTimeout(() => reject(new Error('harness did not start')), 25000);
    child.stdout.on('data', (d) => {
      if (String(d).indexOf('serving public/') !== -1) { clearTimeout(t); resolve(child); }
    });
  });
}

/** Read everything the CTA did, from inside the page. */
const READ_AFTER_CLICK = () => {
  const canvas = document.getElementById('shell-canvas');
  const st = (typeof window.tdGetState === 'function') ? window.tdGetState() : null;
  let draft = null;
  try { draft = JSON.parse(window.localStorage.getItem('td_shell_designer_draft') || 'null'); } catch (_) {}
  const overlay = document.querySelector('.insp-subpanel-overlay');
  const overlayVisible = !!(overlay && getComputedStyle(overlay).display !== 'none' && overlay.offsetParent !== null);
  return {
    designerMounted: !!(canvas && canvas.querySelector('.td-canvas-forms')),
    mode: (window.globalShellMode && (window.globalShellMode.currentMode || (window.globalShellMode.get && window.globalShellMode.get()))) || null,
    state: st ? {
      origin: st.origin, originLat: st.originLat, originLon: st.originLon,
      destination: st.destination, destinationLat: st.destinationLat, destinationLon: st.destinationLon,
      activity: st.activity, durationDays: st.durationDays, distance: st.distance,
    } : null,
    tripNameInput: (canvas && canvas.querySelector('#td-trip-name')) ? canvas.querySelector('#td-trip-name').value : null,
    draftOrientation: draft ? { origin: draft.origin, destination: draft.destination, activity: draft.activity, durationDays: draft.durationDays, estimatedDistance: draft.estimatedDistance, hasRoute: !!draft.routeId || !!draft.route } : null,
    flagConsumed: window.__tdInspirationDraft === false,
    overlayVisible: overlayVisible,
    oldCopyFooter: !!document.querySelector('[data-jfs-action="copy-summary"]'),
    // Diagnostics for the WHAT check.
    mapper: (typeof window.tdMapInspirationActivity === 'function') ? window.tdMapInspirationActivity('Hiking') : 'no-fn',
    mapperSrc: (typeof window.tdMapInspirationActivity === 'function') ? String(window.tdMapInspirationActivity).slice(0, 200) : 'no-fn',
    whatSectionDisplay: (function () {
      const sec = canvas && canvas.querySelector('#td-sec-what, [data-td-sec="what"]');
      return sec ? getComputedStyle(sec).display : 'no-section';
    })(),
    radioChecked: (function () {
      const el = canvas && canvas.querySelector('#td-activity-grid .td-activity-opt[aria-checked="true"]');
      return el ? el.getAttribute('data-activity') : null;
    })(),
  };
};

async function main() {
  const server = await startHarness();
  const browser = await launchAny();
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();
  try {
    await page.goto('http://127.0.0.1:' + PORT + '/', { waitUntil: 'domcontentloaded' });
    await page.waitForFunction("typeof window.globalRightInspector === 'object'", null, { timeout: 30000 });
    // Seed one archived trip, then reload so the history stores are read fresh.
    await page.evaluate((trip) => {
      window.localStorage.clear();
      window.localStorage.setItem('trip_dialed_pastLogs_cache', JSON.stringify([trip]));
      window.localStorage.setItem('mission_history_logs', JSON.stringify([trip]));
      window.localStorage.setItem('td_shell_mode', 'dashboard');
    }, SEED_TRIP);
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForFunction("typeof window.mountJournalFull === 'function'", null, { timeout: 30000 });

    // ── The real path: rail → Trip History → Inspect → Trip Details ──
    // The rail tab is clicked through its own handler (the rail's presentation
    // is not this probe's subject, and the harness boots a canvas-first
    // layout where the tab is not always visible).
    await page.waitForSelector('.rail-tab[data-tab="trip-history"]', { state: 'attached', timeout: 20000 });
    await page.evaluate(() => document.querySelector('.rail-tab[data-tab="trip-history"]').click());
    await page.waitForSelector('[data-trip-idx]', { timeout: 20000 });
    // The harness has no backend, so an unrelated server-error modal can sit
    // over the panel. Stacking is not this probe's subject.
    const dismissModals = () => page.evaluate(() => {
      document.querySelectorAll('.shared-modal-overlay').forEach((el) => el.remove());
    });
    await dismissModals();
    await page.click('[data-trip-idx]');
    await page.waitForSelector('[data-jfs-action="plan-similar"]', { timeout: 20000 });
    await dismissModals();

    const footer = await page.evaluate(() => {
      const btn = document.querySelector('[data-jfs-action="plan-similar"]');
      return {
        text: btn ? btn.textContent.trim() : null,
        retiredCopy: !!document.querySelector('[data-jfs-action="copy-summary"]'),
        headerCopy: !!document.querySelector('[data-jfs-action="copy"]'),
        detailTitle: (document.querySelector('.drawer-hero-text h4') || {}).textContent || null,
      };
    });
    ok('Trip Details footer carries the Plan similar trip CTA',
      /Plan similar trip/.test(footer.text || ''), 'text=' + footer.text);
    ok('the duplicate footer Copy CTA is retired (header Copy kept)',
      footer.retiredCopy === false && footer.headerCopy === true,
      'copy-summary=' + footer.retiredCopy + ' headerCopy=' + footer.headerCopy);
    ok('the summary is the seeded trip', /Old Ridge Traverse|Hiking/.test(footer.detailTitle || ''),
      'title=' + footer.detailTitle);

    // ── Click it ──
    const before = await page.evaluate(() => ({
      mode: (window.globalShellMode.currentMode || null),
      draft: window.localStorage.getItem('td_shell_designer_draft'),
    }));
    await page.click('[data-jfs-action="plan-similar"]');
    await page.waitForFunction(() => {
      const c = document.getElementById('shell-canvas');
      return !!(c && c.querySelector('.td-canvas-forms'));
    }, null, { timeout: 25000 });
    await page.waitForTimeout(400);

    const after = await page.evaluate(READ_AFTER_CLICK);
    console.log('  ... before: mode=' + before.mode + ' draft=' + (before.draft ? 'present' : 'none'));
    console.log('  ... after:  ' + JSON.stringify(after, null, 0));

    ok('the Trip Designer is mounted on the canvas', after.designerMounted === true, JSON.stringify(after.state));
    ok('the shell is in designing mode', after.mode === 'designing', 'mode=' + after.mode);
    ok('the details drawer is closed', after.overlayVisible === false && after.oldCopyFooter === false,
      'overlay=' + after.overlayVisible);
    ok('WHERE end 1 seeded with its position',
      after.state && after.state.origin === 'Malagon' && after.state.originLat === 39.0498 && after.state.originLon === -3.8543,
      JSON.stringify(after.state));
    ok('WHERE end 2 seeded with its position',
      after.state && after.state.destination === 'Madrid' && after.state.destinationLat === 40.4168,
      JSON.stringify(after.state));
    ok('WHAT seeded (display name mapped to the canonical id)', after.state && after.state.activity === 'hike',
      'activity=' + (after.state && after.state.activity));
    ok('length + distance seeded',
      after.state && after.state.durationDays === 3 && Number(after.state.distance) === 42.5,
      JSON.stringify(after.state));
    ok('the new trip is not named after the old one',
      !after.tripNameInput || after.tripNameInput !== 'Old Ridge Traverse',
      'name=' + after.tripNameInput);
    ok('the draft the designer hydrated carries no route association',
      after.draftOrientation && after.draftOrientation.hasRoute === false,
      JSON.stringify(after.draftOrientation));
    ok('the prefill flag was consumed by the mount', after.flagConsumed === true, 'flagConsumed=' + after.flagConsumed);

    await page.screenshot({ path: path.join(__dirname, 'plan-similar-trip.png') });
    console.log('\n  screenshot: .freebuff/plan-similar-trip.png');
  } finally {
    try { await browser.close(); } catch (_) {}
    try { server.kill(); } catch (_) {}
  }

  console.log('\n' + passed + ' passed, ' + failures.length + ' failed');
  if (failures.length) { failures.forEach((f) => console.log('  - ' + f)); process.exit(1); }
}

main().catch((e) => { console.error(e); process.exit(1); });
