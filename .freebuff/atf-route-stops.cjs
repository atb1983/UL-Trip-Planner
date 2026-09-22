'use strict';
/**
 * .freebuff/atf-route-stops.cjs — the Active Trip panel's Route pane in the REAL
 * built app (headless Chromium against the served public/ bundle).
 *
 * User report: "if we have a start and destination but we don't have a
 * calculated route. this section still should work as we do have the waypoints.
 * also rename waypoints to Stops".
 *
 * Scenario 1 — a HAND-BUILT trip (start → stop → destination, no saved route in
 * the library, no calculated route, no routeId): the pane must list the trip's
 * own chain, count its stops, offer a check-in on the first stop, and actually
 * ADVANCE when that check-in is clicked (progress line + card bar together).
 * Scenario 2 — nothing placed at all: the honest empty state, not "0/0".
 *
 * Run: node .freebuff/atf-route-stops.cjs    (exit 0 = all checks pass)
 */
const { spawn } = require('child_process');
const path = require('path');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..');
const PORT = 4997;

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

const checks = [];
const ok = (n, p, d) => checks.push({ n, p: !!p, d: d === undefined ? '' : String(d) });

function SEED(withStops) {
  try {
    window.localStorage.clear();
    const draft = {
      name: 'Manual Ridge', activity: 'hike', durationDays: 1, distance: 60,
      startDate: new Date(Date.now() - 30 * 60000).toISOString(),
    };
    if (withStops) {
      draft.origin = 'Malagon'; draft.originLat = 39.16; draft.originLon = -3.98;
      draft.destinations = ['Camp'];
      draft['destination-1Lat'] = 39.8; draft['destination-1Lon'] = -3.85; draft['destination-1Name'] = 'Camp';
      draft.destination = 'Madrid'; draft.destinationLat = 40.41; draft.destinationLon = -3.7;
    }
    window.localStorage.setItem('td_shell_designer_draft', JSON.stringify(draft));
    window.localStorage.setItem('td_active_trip_confirm_state',
      JSON.stringify({ weatherConfirmed: true, packedComplete: true, hazardsAcknowledged: true, tripState: 'active' }));
    window.localStorage.setItem('mission_deployed_at', String(Date.now() - 30 * 60000));
    window.localStorage.setItem('plugin_map', 'true');
    window.localStorage.setItem('plugin_weather', 'true');
    window.localStorage.setItem('plugin_journal', 'true');
    // NO td_saved_routes and no routeId: the trip's own chain is the only
    // possible source for the pane.
  } catch (e) { return 'seed failed: ' + e.message; }
  return 'seeded';
}

const MOUNT = () => {
  const host = document.createElement('div');
  host.id = 'atf-harness';
  host.style.cssText = 'position:fixed;left:0;top:0;width:900px;z-index:99999;background:#0b1220;';
  document.body.appendChild(host);
  window.mountActiveTripFull(host, {});
  return document.getElementById('atf-harness').innerHTML.length;
};

const READ = () => {
  const host = document.getElementById('atf-harness');
  if (!host) return null;
  const text = (el) => (el ? String(el.textContent || '').replace(/\s+/g, ' ').trim() : null);
  const panel = host.querySelector('.atf-widget') || host;
  const tab = host.querySelector('[data-atf-tab="route"]');
  const pane = host.querySelector('#atf-pane-route');
  const checkin = host.querySelector('#atf-route-checkin');
  const progressLbl = host.querySelector('#atf-route-progress-lbl');
  const statusChip = Array.from(host.querySelectorAll('.atf-status-chip'))
    .map((c) => text(c)).filter((t) => t && /stop/.test(t));
  const paneText = text(pane);
  return {
    tabLabel: text(tab),
    hasPane: !!pane,
    paneText: paneText,
    progress: progressLbl ? text(progressLbl) : null,
    checkin: checkin ? text(checkin) : null,
    statusChips: statusChip,
    saysWaypoint: /waypoint/i.test(String(text(panel))),
    chainOrder: (function () {
      const i1 = String(paneText).indexOf('Malagon');
      const i2 = String(paneText).indexOf('Camp');
      const i3 = String(paneText).indexOf('Madrid');
      return i1 !== -1 && i2 !== -1 && i3 !== -1 && i1 < i2 && i2 < i3;
    })(),
    markers: String(paneText).indexOf('\u{1F170}') !== -1 || String(paneText).indexOf('\uD83C\uDD70') !== -1,
    finish: String(paneText).indexOf('\uD83C\uDFC1') !== -1,
    emptyState: /No stops yet/.test(String(text(panel))),
  };
};

// WaypointCheckins.STORAGE_KEY (js/waypoint-checkins.mjs) — the ONE bucket
// every check-in surface reads and writes.
const CHECKINS = () => window.localStorage.getItem('td_wp_checkins') || '';

(async () => {
  const server = await startHarness();
  const browser = await launchAny();
  try {
    const page = await browser.newPage({ viewport: { width: 1100, height: 1600 } });
    const errors = [];
    page.on('pageerror', (e) => errors.push(String((e && e.message) || e)));
    await page.addInitScript(SEED, true);
    await page.goto('http://127.0.0.1:' + PORT + '/', { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => typeof window.mountActiveTripFull === 'function', null, { timeout: 20000 });
    await page.evaluate(() => { window.globalGetUserTier = function () { return 'pro'; }; });
    const mounted = await page.evaluate(MOUNT);
    const dismiss = () => page.evaluate(() => {
      try { window.globalCloseSharedModal('smc-server-error'); } catch (_) {}
      document.querySelectorAll('.shared-modal-overlay').forEach((el) => el.remove());
    });
    await dismiss();
    await page.waitForTimeout(500);
    ok('the panel mounts', mounted > 0, 'html length ' + mounted);

    const r = await page.evaluate(READ);
    ok('the Route tab is labelled in stops, not waypoints',
      /Route & Stops/.test(String(r.tabLabel)) && r.saysWaypoint === false,
      'tab="' + r.tabLabel + '" anyWaypointText=' + r.saysWaypoint);
    ok('the pane lists the trip\u2019s OWN chain in order (no saved route exists)',
      !!(r.hasPane && r.chainOrder), String(r.paneText).slice(0, 160));
    ok('the chain carries real start / destination markers',
      r.markers && r.finish, 'start=' + r.markers + ' finish=' + r.finish);
    ok('the progress line counts the chain\u2019s stops', r.progress === '0/3 stops', String(r.progress));
    ok('the first stop can be checked in', /Check In: Malagon/.test(String(r.checkin)), String(r.checkin));
    ok('the status card counts the same chain', (r.statusChips || []).join('|') === '\uD83D\uDCCD 3 stops',
      JSON.stringify(r.statusChips));
    ok('the empty state is NOT shown for a trip that has stops', r.emptyState === false);

    // The section must WORK, not just list: a check-in advances it in place.
    await dismiss();
    await page.click('#atf-harness [data-atf-tab="route"]');
    await page.waitForTimeout(250);
    await page.click('#atf-harness #atf-route-checkin');
    await page.waitForTimeout(400);
    const after = await page.evaluate(READ);
    ok('checking in advances the pane\u2019s counter in place', after.progress === '1/3 stops', String(after.progress));
    ok('and the check-in names the NEXT stop', /Check In: Camp/.test(String(after.checkin)), String(after.checkin));
    ok('the check-in is stored under the canonical route bucket',
      /"wpId":"wp-0"/.test(await page.evaluate(CHECKINS)), String(await page.evaluate(CHECKINS)).slice(0, 120));
    const cardLbl = await page.evaluate(() => {
      const el = document.getElementById('atf-harness').querySelector('#atf-status-bar-lbl');
      return el ? String(el.textContent || '').trim() : null;
    });
    ok('the card\u2019s progress bar agrees with the pane', cardLbl === '33% elapsed', String(cardLbl));
    await page.screenshot({ path: path.join(__dirname, 'atf-route-stops.png'), clip: await page.evaluate(() => {
      const c = document.getElementById('atf-harness');
      const rr = c.getBoundingClientRect();
      return { x: Math.max(0, Math.floor(rr.x)), y: Math.max(0, Math.floor(rr.y)),
        width: Math.min(900, Math.ceil(rr.width)), height: Math.min(900, Math.ceil(rr.height)) };
    }) });

    // ── Scenario 2: nothing placed at all ────────────────────────────────
    const page2 = await browser.newPage({ viewport: { width: 1100, height: 1200 } });
    await page2.addInitScript(SEED, false);
    await page2.goto('http://127.0.0.1:' + PORT + '/', { waitUntil: 'domcontentloaded' });
    await page2.waitForFunction(() => typeof window.mountActiveTripFull === 'function', null, { timeout: 20000 });
    await page2.evaluate(() => {
      try { window.globalCloseSharedModal('smc-server-error'); } catch (_) {}
      document.querySelectorAll('.shared-modal-overlay').forEach((el) => el.remove());
    });
    await page2.evaluate(MOUNT);
    await page2.waitForTimeout(500);
    const empty = await page2.evaluate(READ);
    ok('a trip with nothing placed states the honest empty step',
      empty.emptyState === true && !/0\/0/.test(String(empty.paneText)),
      'emptyState=' + empty.emptyState + ' paneText=' + String(empty.paneText).slice(0, 120));

    const real = errors.filter((e) => !/favicon|Failed to load resource|tile/i.test(e));
    ok('no page errors', real.length === 0, real.slice(0, 3).join(' // '));
  } finally {
    await browser.close();
    server.kill();
  }

  let failed = 0;
  for (const c of checks) {
    if (!c.p) failed++;
    console.log((c.p ? '  \u2713 ' : '  \u2717 ') + c.n + (c.d ? '  \u2014 ' + c.d : ''));
  }
  console.log('\n' + (checks.length - failed) + '/' + checks.length + ' checks passed');
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error('harness crashed:', e); process.exit(2); });
