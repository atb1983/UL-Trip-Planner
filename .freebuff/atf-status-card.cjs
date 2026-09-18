'use strict';
/**
 * .freebuff/atf-status-card.cjs — the Active Trip "Trip Status" card in the REAL
 * built app (headless Chromium against the served public/ bundle).
 *
 * User request: "remove duplicated info and put the Open full map at the bottom,
 * and fix the elevation, it is not showing."
 *
 * Checks, against a routed active trip mounted from the served bundle:
 *   - "Open full map" is the card's FOOT action, below the Next Waypoint row;
 *   - the elevation gauge reads the ROUTE's own profile (a calculated route
 *     carries heights on its geometry, not per waypoint) and the delta is the
 *     stop's height minus the trailhead's;
 *   - the stop count is stated once (the chip), not twice;
 *   - no empty "—" gauge and no "Next trail target" filler.
 *
 * Run: node .freebuff/atf-status-card.cjs    (exit 0 = all checks pass)
 */
const { spawn } = require('child_process');
const path = require('path');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..');
const PORT = 4981;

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

/** A routed active trip: geometry WITH z-values, waypoints WITHOUT elevations.
 *  Seeded BEFORE boot (addInitScript) because the AT module caches the confirm
 *  state at load — writing it afterwards is ignored. */
const SEED = () => {
  const route = {
    id: 'atf-harness-route', name: 'Ridge Loop', distance: 24,
    routeFeature: { geometry: { type: 'LineString', coordinates: [
      [-3.0, 40.0, 1200], [-3.0, 40.05, 1500], [-3.0, 40.1, 1180],
    ] } },
    waypoints: [
      { name: 'Trailhead', distance: 0, lat: 40.0, lon: -3.0 },
      { name: 'Camp', distance: 6, lat: 40.05, lon: -3.0 },
      { name: 'Summit', distance: 12, lat: 40.1, lon: -3.0 },
    ],
  };
  window.localStorage.setItem('td_saved_routes', JSON.stringify([route]));
  window.localStorage.setItem('td_shell_designer_draft', JSON.stringify({
    name: 'Ridge Loop', origin: 'Yosemite', activity: 'hike',
    durationDays: 1, distance: 24, routeId: route.id, startDate: '2026-09-18T07:00',
  }));
  window.localStorage.setItem('td_active_trip_confirm_state',
    JSON.stringify({ weatherConfirmed: true, packedComplete: true, hazardsAcknowledged: true, tripState: 'active' }));
  window.localStorage.setItem('mission_deployed_at', String(Date.now() - 3 * 3600 * 1000));
  window.localStorage.setItem('plugin_map', 'true');
};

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
  const card = host.querySelector('[data-atf-card="status"]');
  if (!card) return null;
  const q = (sel) => card.querySelector(sel);
  const text = (sel) => { const n = q(sel); return n ? (n.textContent || '').replace(/\s+/g, ' ').trim() : null; };
  const all = card.querySelectorAll('[data-atf-open-map]');
  const mapBtn = all && all[0] ? all[0] : null;
  const rows = Array.from(card.querySelectorAll('.atf-status-next-row'));
  const chips = Array.from(card.querySelectorAll('.atf-status-chip')).map((c) => (c.textContent || '').trim());
  const nextLink = card.querySelector('.atf-status-next-link');
  return {
    text: (card.textContent || '').replace(/\s+/g, ' ').trim(),
    mapBtn: !!mapBtn,
    mapBtnInFoot: !!(mapBtn && mapBtn.parentElement
      && (mapBtn.parentElement.className || '').indexOf('atf-card-foot') !== -1),
    // The button must come AFTER the next-waypoint row in document order.
    mapBtnAfterRow: !!(mapBtn && card.querySelector('#atf-status-next')
      && (card.querySelector('#atf-status-next').compareDocumentPosition(mapBtn) & Node.DOCUMENT_POSITION_FOLLOWING)),
    mapBtnAfterToggle: !!(mapBtn && card.querySelector('.br-card-toggle')
      && (card.querySelector('.br-card-toggle').compareDocumentPosition(mapBtn) & Node.DOCUMENT_POSITION_FOLLOWING)),
    elev: text('.atf-status-next-elev-val'),
    elevLbl: text('.atf-status-next-elev-lbl'),
    chips,
    nextLink: nextLink ? (nextLink.textContent || '').replace(/\s+/g, ' ').trim() : null,
    nextRows: rows.length,
    mapPlugin: (typeof window.globalIsPluginEnabled === 'function')
      ? !!window.globalIsPluginEnabled('map') : ('no-gate:' + window.localStorage.getItem('plugin_map')),
    hasMapBtnAnywhere: !!(host.querySelector('[data-atf-open-map]')),
    tabs: Array.from(host.querySelectorAll('[data-jump-tab]')).map((b) => b.getAttribute('data-jump-tab')),
  };
};

(async () => {
  const server = await startHarness();
  const browser = await launchAny();
  try {
    const page = await browser.newPage({ viewport: { width: 1100, height: 1400 } });
    const errors = [];
    page.on('pageerror', (e) => errors.push(String((e && e.message) || e)));
    await page.addInitScript(SEED);
    await page.goto('http://127.0.0.1:' + PORT + '/', { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => typeof window.mountActiveTripFull === 'function', null, { timeout: 20000 });
    // The In-App Map plugin is pro tier, so a plain harness session reads it as
    // disabled and the whole map surface (route tab + foot button) is withheld.
    // Grant the tier the real user's session has, then mount.
    await page.evaluate(() => { window.globalGetUserTier = function () { return 'pro'; }; });
    const mounted = await page.evaluate(MOUNT);
    await page.waitForTimeout(500);
    ok('the panel mounts', mounted > 0, 'html length ' + mounted);

    const card = await page.evaluate(READ);
    ok('the Trip Status card renders', !!card, card ? '' : 'no [data-atf-card="status"] in the DOM');
    if (card) {
      ok('"Open full map" is in the card FOOT', card.mapBtnInFoot,
        'foot parent: ' + card.mapBtnInFoot);
      ok('and it sits BELOW the next-waypoint row', card.mapBtnAfterRow);
      ok('and below the collapse toggle (the head keeps only the title)',
        card.mapBtnAfterToggle);
      ok('the elevation gauge shows real metres from the route profile',
        /^\+?\d/.test(String(card.elev)), 'gauge: ' + card.elev + ' (' + card.elevLbl + ')');
      ok('and it is the DELTA from the trailhead (+300 m)', card.elev === '+300 m',
        'gauge: ' + card.elev);
      ok('no empty dash is rendered anywhere in the card', card.text.indexOf('—') === -1,
        (card.text.match(/[^ ]{0,20}—[^ ]{0,20}/) || ['(none)'])[0]);
      ok('the stop count is stated once — by the chip', card.chips.some((c) => /stops/.test(c))
        && String(card.nextLink).indexOf('(') === -1,
        'chips ' + JSON.stringify(card.chips) + ' · door "' + card.nextLink + '"');
      ok('the itinerary door is still a real control', !!card.nextLink, String(card.nextLink));
      ok('diagnostics: map plugin on + the map control exists', card.mapPlugin && card.hasMapBtnAnywhere,
        'plugin=' + card.mapPlugin + ' btn=' + card.hasMapBtnAnywhere + ' tabs=' + JSON.stringify(card.tabs));
      ok('on trail, the card is the next-waypoint row + chips only', card.nextRows === 1,
        card.nextRows + ' next row(s)');
    }
    const real = errors.filter((e) => !/favicon|Failed to load resource|tile/i.test(e));
    ok('no page errors', real.length === 0, real.slice(0, 3).join(' // '));
  } finally {
    await browser.close();
    server.kill();
  }

  let failed = 0;
  for (const c of checks) {
    if (!c.p) failed++;
    console.log((c.p ? '  ✓ ' : '  ✗ ') + c.n + (c.d ? '  → ' + c.d : ''));
  }
  console.log('\n' + (checks.length - failed) + '/' + checks.length + ' checks passed');
  process.exit(failed ? 1 : 0);
})();
