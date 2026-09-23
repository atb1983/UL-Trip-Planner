'use strict';
/**
 * .freebuff/at-hero-current-loc-fit.cjs — is the hero's current-location pill
 * fitted to its content?
 *
 * Todo item (TODO): `id="at-hero-current-loc" should be fixed to content`.
 *
 * Drives the REAL built app: seeds a live trip with route waypoints, flips the
 * shell to `deployed`, and reads the pill out of the live hero at several
 * viewport widths — its rendered box against its own content box, next to the
 * hint slot it shares with the morphing CTA.
 *
 * Run: node .freebuff/at-hero-current-loc-fit.cjs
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

const results = [];
function check(ok, label, detail) {
  results.push({ ok: !!ok, label });
  console.log((ok ? '  ok   ' : '  FAIL ') + label + (ok || detail === undefined ? '' : '  → ' + detail));
}

/** A live trip whose route has three waypoints (`atCurrentLocation` needs one). */
const SEED = () => {
  const draft = {
    origin: 'My Location', originName: 'My Location', originLat: 38.984, originLon: -3.9298,
    destination: 'madrid', destinationName: 'madrid', destinationLat: 40.4168, destinationLon: -3.7038,
    activity: 'hike', crew: 'solo', startDate: '2026-09-22T07:00', durationDays: 2, distance: 46.1,
    packWeight: 8, tripName: 'Pill Fit', routeId: 'td-pill-fit', tripState: 'active',
    // The inline route must describe the SAME chain the draft places (origin +
    // destination), or `RouteUiHelpers.staleInlineRoute` refuses it as a
    // snapshot of another trip and the hero has no waypoint to point at.
    route: {
      name: 'Pill Fit Route',
      waypoints: [
        { name: 'Camp Ridge', lat: 38.984, lon: -3.9298 },
        { name: 'madrid', lat: 40.4168, lon: -3.7038 },
      ],
    },
  };
  localStorage.setItem('td_shell_designer_draft', JSON.stringify(draft));
  localStorage.setItem('td_active_trip_confirm_state',
    JSON.stringify({ weatherConfirmed: true, packedComplete: true, hazardsAcknowledged: true, tripState: 'active' }));
  localStorage.setItem('mission_deployed_at', String(Date.now() - 3 * 3600 * 1000));
  localStorage.setItem('plugin_map', 'true');
  return 'seeded';
};

const MEASURE = `(function () {
  var pill = document.querySelector('#at-hero-current-loc');
  var hint = document.querySelector('#at-footer-hint');
  var footer = document.querySelector('#at-hero-footer');
  if (!pill) return { error: 'no-pill' };
  if (pill.hidden) return { hidden: true };
  var kids = 0, content = 0;
  for (var i = 0; i < pill.children.length; i++) {
    var c = pill.children[i];
    if (c.hidden) continue;
    kids++;
    var ccs = window.getComputedStyle(c);
    content += c.getBoundingClientRect().width
      + (parseFloat(ccs.marginLeft) || 0) + (parseFloat(ccs.marginRight) || 0);
  }
  var cs = window.getComputedStyle(pill);
  content += Math.max(0, kids - 1) * (parseFloat(cs.columnGap) || 0);
  content += (parseFloat(cs.paddingLeft) || 0) + (parseFloat(cs.paddingRight) || 0);
  content += (parseFloat(cs.borderLeftWidth) || 0) + (parseFloat(cs.borderRightWidth) || 0);
  var r = pill.getBoundingClientRect();
  var hr = hint ? hint.getBoundingClientRect() : null;
  var fr = footer ? footer.getBoundingClientRect() : null;
  return {
    vw: window.innerWidth,
    pillW: Math.round(r.width * 100) / 100,
    contentW: Math.round(content * 100) / 100,
    display: cs.display, flex: cs.flex, alignSelf: cs.alignSelf, justify: cs.justifyContent,
    hintW: hr ? Math.round(hr.width * 100) / 100 : null,
    hintCls: hint ? hint.className : null,
    hintFlex: hint ? window.getComputedStyle(hint).flex : null,
    hintDisplay: hint ? window.getComputedStyle(hint).display : null,
    footerW: fr ? Math.round(fr.width * 100) / 100 : null,
    text: (pill.textContent || '').replace(/\\s+/g, ' ').trim(),
    parts: [].map.call(pill.children, function (c) {
      return { cls: String(c.className), w: Math.round(c.getBoundingClientRect().width * 100) / 100,
               hidden: !!c.hidden, grow: window.getComputedStyle(c).flexGrow, text: (c.textContent || '').trim() };
    }),
  };
}())`;

(async () => {
  const child = await startHarness();
  const browser = await launchAny();
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e && e.message)));
  try {
    await page.goto(`http://127.0.0.1:${PORT}/`, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => !!(window.globalShellMode && window.globalMountActiveTripView), { timeout: 40000 });
    await page.evaluate(SEED);
    await page.evaluate(() => {
      document.querySelectorAll('.shared-modal-overlay').forEach((el) => el.remove());
      window.globalShellMode.set('deployed');
    });
    await page.waitForSelector('.at-hero', { timeout: 30000 }).catch(() => {});
    await page.waitForTimeout(2500);
    await page.evaluate(() => { document.querySelectorAll('.shared-modal-overlay').forEach((el) => el.remove()); });

    for (const w of [1440, 1100, 900, 700, 520, 375]) {
      await page.setViewportSize({ width: w, height: 900 });
      await page.waitForTimeout(400);
      const m = await page.evaluate(MEASURE);
      console.log('  ' + w + 'px: ' + JSON.stringify(m));
    }
    check(errors.length === 0, 'no page errors', JSON.stringify(errors.slice(0, 3)));
  } finally {
    await browser.close();
    try { child.kill(); } catch (_) {}
  }
  const failed = results.filter((r) => !r.ok);
  console.log('\n' + (results.length - failed.length) + '/' + results.length + ' checks passed');
  process.exit(failed.length ? 1 : 0);
})();
