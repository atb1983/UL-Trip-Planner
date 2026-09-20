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

/**
 * Read every stop mark's PROFILE SAMPLE and the resolver's own `geoIndex` for it,
 * side by side — the chart and the map agreeing, measured on the drawn output.
 *
 * The marked x is inverted through the drawn line's own x coordinates (`xOf(j)`
 * per sample), and `pts[j].dist` is the ordinal that sample came from, so a chart
 * that placed a mark by its own private rule reads a different `dist` here.
 * Fixtures must place every stop (a dropped stop shifts the mark order, which
 * this index pairing assumes).
 */
async function readAgreement(page, route) {
  return page.evaluate((r) => {
    try { window.localStorage.setItem('td_saved_routes', JSON.stringify([r])); } catch (_) {}
    let host = document.getElementById('ep-agree');
    if (!host) {
      host = document.createElement('div');
      host.id = 'ep-agree';
      host.style.cssText = 'position:fixed;left:8px;bottom:8px;width:380px;z-index:99999;background:#0b1220;padding:8px';
      document.body.appendChild(host);
    }
    try { window.unmountElevationProfileWidget(host); } catch (_) {}
    window.mountElevationProfileWidget(host, {});

    const diag = {
      empty: host.innerHTML.indexOf('No saved routes') !== -1,
      name: (host.querySelector('.ep-route') || {}).textContent || null,
      scrub: !!host.querySelector('.ep-chart--scrub'),
      stored: (function () { try { return (JSON.parse(window.localStorage.getItem('td_saved_routes')) || []).length; } catch (_) { return -1; } })(),
      pts: window.ElevationProfile.extractPoints(r).length,
    };
    // Scope to the chart: the mini-preview's own icon is an inline <svg> too.
    const svg = host.querySelector('.ep-chart--scrub svg');
    const line = svg && svg.querySelector('path.ep-spark-line');
    if (!line) return { marks: [], diag: diag };
    const xs = String(line.getAttribute('d')).replace(/^M/, '').split(/[ML]/)
      .map((seg) => parseFloat(String(seg).split(',')[0]));
    const pts = window.ElevationProfile.extractPoints(r);
    const resolved = window.RouteUiHelpers.routeStopPositions(r, r.waypoints);
    const out = [];
    host.querySelectorAll('g.ep-stop-mark').forEach((g) => {
      const dot = g.querySelector('circle.ep-stop-dot');
      if (!dot) return;
      const cx = parseFloat(dot.getAttribute('cx'));
      let j = -1;
      for (let k = 0; k < xs.length; k++) {
        if (Math.abs(xs[k] - cx) < 0.06) { j = k; break; }
      }
      const si = Number(g.getAttribute('data-ep-stop'));
      out.push({
        stop: si,
        sample: j,
        dist: (j >= 0 && pts[j]) ? pts[j].dist : null,
        geoIndex: (resolved[si] && typeof resolved[si].geoIndex === 'number') ? resolved[si].geoIndex : null,
      });
    });
    diag.samples = xs.length;
    diag.marks = out.length;
    return { marks: out, diag: diag };
  }, route);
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

    // The harness page's failed fetches re-open the app's server-error modal
    // (it is `position:fixed` and swallows every pointer event), so it is
    // dropped again immediately before any real input is sent — otherwise the
    // drag lands on `smc-title` instead of the chart and the hover checks
    // measure the modal, not the scrubber.
    async function dropOverlays() {
      await page.evaluate(() => {
        try { window.globalCloseSharedModal('smc-server-error'); } catch (_) {}
        document.querySelectorAll('.shared-modal-overlay').forEach((el) => el.remove());
      });
    }
    await dropOverlays();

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
        await dropOverlays();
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

    // ── The chart marks the SAME vertex the map pins ───────────────────────
    // The point of reading the shared resolver: the chart's marks may not have a
    // private idea of where a stop sits. Measured here rather than asserted
    // from source — the marked x is turned back into a PROFILE SAMPLE (via the
    // drawn line's own x coordinates), that sample's `dist` ordinal is read, and
    // it must equal `RouteUiHelpers.routeStopPositions(...).geoIndex` for the
    // same stop. Two fixtures: a bbox way_points list that lines up (the
    // resolver's router-index path) and a PARTIAL one it refuses (its
    // projection path), because the agreement has to hold on both.
    const aligned = await readAgreement(page, ROUTE);
    ok('every chart mark sits on the vertex the resolver returns (router indices)',
      aligned.marks.length === 3
        && aligned.marks.every((a) => a.dist != null && a.dist === a.geoIndex),
      JSON.stringify(aligned));

    const partialRoute = Object.assign({}, ROUTE, {
      routeFeature: Object.assign({}, ROUTE.routeFeature, {
        // Three located stops, two indices: the resolver REFUSES this list and
        // projects instead, and the chart must follow that refusal.
        properties: { way_points: [0, 4] },
      }),
    });
    const partial = await readAgreement(page, partialRoute);
    ok('and on a refused way_points list, the chart follows the projection it is handed',
      partial.marks.length === 3
        && partial.marks.every((a) => a.dist != null && a.dist === a.geoIndex)
        && partial.marks.some((a) => a.geoIndex > 0),
      JSON.stringify(partial));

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
