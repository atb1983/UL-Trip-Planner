'use strict';
/**
 * .freebuff/ep-stops.cjs — the Elevation Profile widgets in the REAL built app
 * (headless Chromium against the served public/ bundle).
 *
 * User request: "Elevation profile widget, if we have a loaded route, it would
 * be nice to show the stops (waypoints) as well there so the user can identify
 * the stop with the elevation point."
 *
 * So: the chart marks each stop at its own place on the profile (the router's
 * way_points indices), the legend under it names them with km + elevation, and
 * hovering the cursor over a stop names it in the scrubber tooltip. Verified on
 * BOTH surfaces that render the shared chart — the dashboard widget and the
 * inspector full panel.
 *
 * Run: node .freebuff/ep-stops.cjs    (exit 0 = all checks pass)
 */
const { spawn } = require('child_process');
const path = require('path');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..');
const PORT = 4963;

// 5 vertices, 4 km → 1 km per segment; three stops at geometry 0 / 2 / 4.
const ROUTE = {
  id: 'ep-harness-route',
  name: 'Cascade Ridge',
  distance: 4,
  ascent: 380, descent: 430,
  routeFeature: {
    geometry: { type: 'LineString', coordinates: [
      [-122.5, 47.60, 100],
      [-122.5, 47.61, 250],
      [-122.5, 47.62, 480],
      [-122.5, 47.63, 200],
      [-122.5, 47.64, 50],
    ] },
    properties: { way_points: [0, 2, 4] },
  },
  waypoints: [
    { lat: 47.60, lon: -122.5, name: 'Trailhead' },
    { lat: 47.62, lon: -122.5, name: 'Ridge camp' },
    { lat: 47.64, lon: -122.5, name: 'Summit' },
  ],
};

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

/** Mount both elevation surfaces against a seeded saved route. */
async function mountBoth(page, route) {
  return page.evaluate((r) => {
    try { window.localStorage.setItem('td_saved_routes', JSON.stringify([r])); } catch (_) {}
    try { window.localStorage.removeItem('td_shell_designer_draft'); } catch (_) {}

    const dash = document.createElement('div');
    dash.id = 'ep-harness';
    dash.style.cssText = 'position:fixed;left:8px;top:8px;width:380px;z-index:99999;background:#0b1220;padding:8px';
    document.body.appendChild(dash);
    window.mountElevationProfileWidget(dash, {});

    const full = document.createElement('div');
    full.id = 'epf-harness';
    full.style.cssText = 'position:fixed;left:404px;top:8px;width:380px;z-index:99999;background:#0b1220;padding:8px';
    document.body.appendChild(full);
    window.mountElevationProfileFull(full, {});
    return { mounted: true };
  }, route);
}

async function readPanels(page) {
  return page.evaluate(() => {
    const dash = document.getElementById('ep-harness');
    const full = document.getElementById('epf-harness');
    const count = (root, cls) => (root ? (root.innerHTML.match(new RegExp('class="' + cls + '"', 'g')) || []).length : -1);
    return {
      dashHost: !!dash,
      dashMarks: count(dash, 'ep-stop-mark'),
      dashTicks: count(dash, 'ep-stop-tick'),
      dashLegend: !!(dash && dash.querySelector('.ep-stop-list')),
      dashLegendText: dash ? (() => {
        const l = dash.querySelector('.ep-stop-list');
        return l ? l.textContent.replace(/\s+/g, ' ').trim() : null;
      })() : null,
      dashTitles: dash ? (() => {
        const t = [];
        dash.querySelectorAll('title').forEach((n) => t.push(n.textContent));
        return t;
      })() : null,
      dashCss: dash ? /\.ep-stop-item\{/.test(dash.innerHTML) : false,
      fullMarks: count(full, 'ep-stop-mark'),
      fullLegend: !!(full && full.querySelector('.ep-stop-list')),
      fullLegendText: full ? (() => {
        const l = full.querySelector('.ep-stop-list');
        return l ? l.textContent.replace(/\s+/g, ' ').trim() : null;
      })() : null,
      fullCss: full ? /\.at-insp-elev-chart \.ep-stop-item\{/.test(full.innerHTML) : false,
    };
  });
}

async function main() {
  const child = await startHarness();
  const browser = await launchAny();
  const page = await browser.newPage({ viewport: { width: 900, height: 760 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e && e.message)));

  try {
    await page.goto(`http://127.0.0.1:${PORT}/`, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(
      () => typeof window.mountElevationProfileWidget === 'function'
        && typeof window.mountElevationProfileFull === 'function'
        && !!(window.ElevationProfile && window.ElevationProfile.stopsAlongRoute),
      { timeout: 30000 }
    );
    // The harness page has no session; drop the app's server-error modal.
    await page.evaluate(() => {
      try { window.globalCloseSharedModal('smc-server-error'); } catch (_) {}
      document.querySelectorAll('.shared-modal-overlay').forEach((el) => el.remove());
    });

    const m = await mountBoth(page, ROUTE);
    ok('both elevation surfaces mount against a seeded route', m && m.mounted);
    await page.waitForTimeout(700);

    const p = await readPanels(page);
    ok('dashboard chart marks all three stops', p.dashMarks === 3, 'marks=' + p.dashMarks);
    ok('each mark drops a tick to the baseline', p.dashTicks === 3, 'ticks=' + p.dashTicks);
    // Each legend pill is `num | name | km · elev` (inline spans, so textContent
    // runs them together — the pills' own CSS gap is what separates them).
    ok('the legend names every stop with km + elevation',
      p.dashLegend
        && p.dashLegendText === '1Trailhead0.0 km · 100 m2Ridge camp2.0 km · 480 m3Summit4.0 km · 50 m',
      String(p.dashLegendText));
    ok('each mark names itself on hover',
      Array.isArray(p.dashTitles) && p.dashTitles.indexOf('2 · Ridge camp · 2.0 km · 480 m') !== -1,
      JSON.stringify(p.dashTitles));
    ok('the dashboard styles its own marker/legend classes', p.dashCss);
    ok('the inspector panel renders the same marks + legend',
      p.fullMarks === 3 && p.fullLegend
        && String(p.fullLegendText).indexOf('Ridge camp') !== -1,
      'marks=' + p.fullMarks + ' legend=' + p.fullLegendText);
    ok('and scopes them under its own chart (no cross-surface bleed)', p.fullCss);

    // The point of the request: hovering the profile AT a stop must name it.
    const box = await page.evaluate(() => {
      const el = document.querySelector('#ep-harness .ep-chart--scrub');
      if (!el) return null;
      const r = el.getBoundingClientRect();
      // What actually receives the pointer at that spot (diagnostic + guard: an
      // overlay must not swallow the drag the user is meant to perform).
      const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      return {
        x: r.left + r.width / 2, y: r.top + r.height / 2, w: r.width, h: r.height,
        hit: hit ? (hit.className && hit.className.baseVal !== undefined ? hit.className.baseVal : String(hit.className)) : null,
        inChart: !!(hit && el.contains(hit)),
      };
    });
    ok('the dashboard chart has a scrubber surface to hover',
      !!box && box.inChart, box ? ('w=' + Math.round(box.w) + ' hit=' + box.hit) : 'no chart');
    /** Press the scrubber at (x, y) and read its tooltip; retried, because the
     *  drag is real input and a first press can land before the chart paints. */
    async function pressAt(x, y) {
      for (let attempt = 0; attempt < 3; attempt++) {
        await page.mouse.move(x, y);
        await page.mouse.down();
        await page.mouse.move(x + 1, y);
        await page.waitForTimeout(160);
        const tip = await page.evaluate(() => {
          const t = document.querySelector('#ep-harness .ep-scrub-tooltip');
          return t ? { text: String(t.textContent).replace(/\s+/g, ' ').trim(), shown: t.classList.contains('show') } : null;
        });
        await page.mouse.up();
        if (tip && tip.shown) return tip;
        await page.waitForTimeout(120);
      }
      return null;
    }

    if (box) {
      const tip = await pressAt(box.x, box.y);
      ok('hovering the middle stop names it in the tooltip',
        tip && tip.text.indexOf('📍 2 · Ridge camp') === 0,
        JSON.stringify(tip) + ' box=' + JSON.stringify(box));

      // …and away from any stop it does NOT invent one.
      const tip2 = await pressAt(box.x - box.w * 0.25, box.y);
      ok('between stops the tooltip claims no stop',
        tip2 != null && tip2.text.indexOf('📍') === -1, JSON.stringify(tip2));
    }

    await page.screenshot({ path: path.join(__dirname, 'ep-stops.png') });
    ok('no page errors during the run', errors.length === 0, errors.join(' | '));
  } finally {
    await browser.close();
    child.kill('SIGTERM');
  }

  let failed = 0;
  for (const c of checks) {
    if (!c.p) failed++;
    console.log((c.p ? '  \u2713 ' : '  \u2717 ') + c.n + (c.d ? '  \u2014 ' + c.d : ''));
  }
  console.log('\n' + (checks.length - failed) + '/' + checks.length + ' checks passed');
  process.exit(failed === 0 ? 0 : 1);
}

main().catch((e) => { console.error('harness crashed:', e); process.exit(2); });
