'use strict';
/**
 * .freebuff/route-details-overflow.cjs — measure the calculated-route details
 * page at phone widths in a REAL browser.
 *
 * The page's step list is its own scroll region (`.mp-route-page-body`), so the
 * question is concrete: at 320/360/375px, does that region have scrollWidth >
 * clientWidth (i.e. can it scroll sideways), and which descendant is wider than
 * the region (the offender that has to fit, not be clipped)?
 */
const fs = require('fs');
const path = require('path');
const http = require('http');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.png': 'image/png',
};

function resolveFile(urlPath) {
  const clean = decodeURIComponent(urlPath.split('?')[0]);
  const candidates = [];
  if (clean.startsWith('/js/')) {
    // Source of truth first, then the REAL js/ module, and public/ LAST — it is
    // a build artifact and can be a commit behind (a stale public mirror here
    // reported "no export named assignRouteRoles").
    candidates.push(path.join(ROOT, 'src', clean.slice(4)));
    candidates.push(path.join(ROOT, clean.slice(1)));
    candidates.push(path.join(ROOT, 'public', clean.slice(1)));
  } else if (clean.startsWith('/vendor/')) {
    candidates.push(path.join(ROOT, 'src', clean.slice(1)));
    candidates.push(path.join(ROOT, 'public', clean.slice(1)));
  } else {
    candidates.push(path.join(ROOT, clean.slice(1)));
  }
  for (const c of candidates) {
    if (c.startsWith(ROOT) && fs.existsSync(c) && fs.statSync(c).isFile()) return c;
  }
  return null;
}

const PANEL_CSS = fs.readFileSync(path.join(ROOT, 'src/panels/MapPanel.css'), 'utf8');

/** A route whose ORS payload has segments → steps, like a calculated route. */
const ROUTE_FEATURE = {
  type: 'Feature',
  geometry: {
    type: 'LineString',
    // 3D: a real ORS profile response, so the strip paints an actual chart
    // (a 2D feature is the "elevation is a gap" case, checked separately below).
    coordinates: [
      [3.0, 40.0, 520], [3.02, 40.02, 545], [3.04, 40.04, 570], [3.06, 40.05, 610], [3.08, 40.07, 660],
      [3.10, 40.09, 700], [3.12, 40.10, 672], [3.14, 40.12, 640], [3.16, 40.14, 600], [3.18, 40.16, 560],
    ],
  },
  properties: {
    summary: { distance: 25000, duration: 18000 },
    segments: [{
      distance: 25000,
      duration: 18000,
      steps: [
        { instruction: 'Head north on Calle de la Estación toward Plaza Mayor', distance: 1200, duration: 900, type: 1, way_points: [0, 1] },
        { instruction: 'Turn right onto the narrow service road behind the old railway depot', distance: 5400, duration: 3600, type: 2, way_points: [1, 3] },
        { instruction: 'Continue straight past the reservoir and over the stone bridge', distance: 8100, duration: 5400, type: 1, way_points: [3, 5] },
        { instruction: 'Slight left onto Camino de los Molinos', distance: 4300, duration: 2900, type: 4, way_points: [5, 7] },
        { instruction: 'Arrive at your destination, on the right', distance: 6000, duration: 5200, type: 10, way_points: [7, 9] },
      ],
    }],
  },
};

const PAGE = `<!doctype html>
<html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<link rel="stylesheet" href="/vendor/leaflet/leaflet.css">
<style>${PANEL_CSS}</style>
<style>html,body{margin:0;height:100%}#host{position:absolute;inset:0}</style>
</head><body>
<div id="host"></div>
<script src="/vendor/leaflet/leaflet.js"></script>
<script src="/js/components/mapLeaflet.js"></script>
<script>
window.API = { apiRequest: function () { return Promise.resolve({}); }, rpc: function () { return Promise.resolve({}); } };
window.__userIdentity = { id: 'u-overflow' };
window.ConnectionMonitor = { subscribe: function () { return function () {}; } };
window.globalShowToast = function () {};
window.mapLeaflet.bootInlineMap = function (opts) {
  const host = opts.container || document.getElementById('map-inline-container');
  if (!host) return null;
  const map = L.map(host, { zoomControl: false, attributionControl: false }).setView([40, -3], 10);
  window.mapLeaflet.mapInstance = map;
  setTimeout(function () { if (opts.onReady) opts.onReady(); }, 0);
  return map;
};
window.mapLeaflet.openMap = async function () { return window.mapLeaflet.mapInstance; };
window.mapLeaflet.clearRouteOverlays = function () {};
</script>
<script type="module">
  await import('/js/route-ui-helpers.mjs');
  await import('/js/trip-dialed-storage.mjs');
  // The map's ESM seams EXTEND the classic core, exactly like the shell's
  // module block does (routeCoordsToLatLngs lives in routes.mjs — without this
  // an inline route draw throws and only the polyline is missing).
  await import('/js/components/map-leaflet/index.mjs');
  await import('/js/panels/MapPanel.mjs');
  window.__panelReady = true;
</script>
</body></html>`;

function startServer() {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      if (req.url === '/__page.html' || req.url === '/') {
        res.writeHead(200, { 'Content-Type': MIME['.html'] });
        res.end(PAGE);
        return;
      }
      const file = resolveFile(req.url);
      if (!file) { res.writeHead(404); res.end('not found: ' + req.url); return; }
      res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream' });
      res.end(fs.readFileSync(file));
    });
    server.listen(0, '127.0.0.1', () => resolve({ server, port: server.address().port }));
  });
}

async function launchAny() {
  const attempts = [
    {},  // the Playwright-bundled Chromium (this checkout runs on macOS)
    { channel: 'msedge' }, { channel: 'chrome' },
    { executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe' },
    { executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe' },
  ];
  let last = null;
  for (const a of attempts) {
    try { return await chromium.launch(Object.assign({ headless: true }, a)); } catch (e) { last = e; }
  }
  throw last;
}

const WIDTHS = [1280, 960, 760, 700, 560, 414, 375, 360, 320];

// `node .freebuff/route-details-overflow.cjs --serve` just hosts the page (for
// the Preview tab / eyeballing the layout) instead of measuring.
if (process.argv.includes('--serve')) {
  startServer().then(({ port }) => {
    console.log('route-details page: http://127.0.0.1:' + port + '/__page.html');
  });
  return;
}

(async () => {
  const { server, port } = await startServer();
  const browser = await launchAny();
  const page = await browser.newPage();
  page.on('pageerror', (e) => console.log('  PAGE ERROR: ' + e.message));

  let failures = 0;
  for (const width of WIDTHS) {
    await page.setViewportSize({ width, height: 760 });
    await page.goto(`http://127.0.0.1:${port}/__page.html`, { waitUntil: 'load' });
    await page.waitForFunction(() => window.__panelReady === true, { timeout: 8000 });

    const mounted = await page.evaluate((feature) => {
      const host = document.getElementById('host');
      host.innerHTML = '';
      const slot = document.createElement('div');
      slot.id = 'mp-slot';
      host.appendChild(slot);
      window.__slot = slot;
      // Fullscreen sidebar is what the phone layout actually uses.
      window.MapPanel.mount(slot, {
        newRoute: false,
        routeId: 'sr-overflow',
        routeName: 'Overflow probe',
        transportMode: 'walk',
        waypoints: [
          { lat: 40.0, lon: 3.0, name: 'Start' },
          { lat: 40.05, lon: 3.06, name: 'Saddle' },
          { lat: 40.16, lon: 3.18, name: 'Finish' },
        ],
        routeFeature: feature,
      });
      return true;
    }, ROUTE_FEATURE);
    if (!mounted) { console.log('  mount failed'); failures++; continue; }

    // The Details strip is the SHARED component now (js/route-details.mjs): does
    // the panel still paint it — cells + profile — through the component's own
    // handle, in a real browser with the shipping CSS?
    // The strip paints on the panel's own (async) route path — let it settle
    // before reading, or a real chart reads as "NONE".
    await page.waitForTimeout(250);
    const strip = await page.evaluate(() => {
      const cell = (id) => { const el = document.getElementById(id); return el ? el.textContent.trim() : '<missing>'; };
      const chart = document.getElementById('mp-elevation-chart');
      const svg = chart && chart.querySelector('#mp-elev-svg');
      const root = document.getElementById('mp-details');
      const toggle = document.getElementById('mp-details-collapse-btn');
      return {
        dist: cell('mp-preview-dist'), dur: cell('mp-preview-dur'),
        asc: cell('mp-preview-elev'), desc: cell('mp-preview-desc'),
        svg: !!svg, pathLen: svg && svg.querySelector('path') ? String(svg.querySelector('path').getAttribute('d') || '').length : 0,
        empty: !!document.getElementById('mp-elevation-empty'),
        collapsed: root ? root.classList.contains('collapsed') : null,
        aria: toggle ? toggle.getAttribute('aria-expanded') : null,
      };
    });
    const painted = strip.dist !== '--' && /\d/.test(strip.dist)
      && strip.svg && strip.pathLen > 50 && strip.collapsed === true && strip.aria === 'false'
      && /^\+\d/.test(strip.asc) && /^\d/.test(strip.desc);
    console.log('  strip: dist=' + strip.dist + ' dur=' + strip.dur + ' asc=' + strip.asc + ' desc=' + strip.desc
      + ' | profile=' + (strip.svg ? 'svg(' + strip.pathLen + ')' : 'NONE')
      + ' | collapsed=' + strip.collapsed + ' aria-expanded=' + strip.aria
      + (painted ? '' : '   ← STRIP NOT PAINTED'));
    if (!painted) failures++;

    // Open the page the way the user does: the sidebar's "see details" link.
    const opened = await page.evaluate(() => {
      const link = document.querySelector('#mp-route-details-link');
      if (!link) return 'no link';
      if (link.hidden) return 'link hidden (no steps rendered)';
      link.click();
      return true;
    });
    if (opened !== true) { console.log('  ' + width + 'px: ' + opened); failures++; continue; }

    const report = await page.evaluate(() => {
      const body = document.querySelector('.mp-route-page-body');
      const parse = (el) => (el ? getComputedStyle(el) : null);
      const measure = (el) => ({
        tag: el.tagName.toLowerCase(),
        cls: String(el.className || ''),
        clientWidth: el.clientWidth,
        scrollWidth: el.scrollWidth,
        overflowsX: el.scrollWidth > el.clientWidth + 1,
      });
      const offenders = [];
      const rect = body ? body.getBoundingClientRect() : null;
      const all = document.querySelectorAll('.mp-route-page *');
      for (const el of all) {
        const r = el.getBoundingClientRect();
        const wider = el.scrollWidth > el.clientWidth + 1;
        const spills = rect && r.width > 0 && (r.right > rect.right + 1 || r.left < rect.left - 1);
        if (wider || spills) {
          const cs = parse(el);
          offenders.push(Object.assign(measure(el), {
            right: Math.round(r.right), bodyRight: rect ? Math.round(rect.right) : null,
            minWidth: cs ? cs.minWidth : null, flex: cs ? cs.flex : null,
            whiteSpace: cs ? cs.whiteSpace : null, overflowX: cs ? cs.overflowX : null,
          }));
        }
      }
      const steps = Array.from(document.querySelectorAll('.mp-route-step')).slice(0, 3).map((el) => {
        const cs = getComputedStyle(el);
        const kids = Array.from(el.children).map((k) => ({
          cls: String(k.className || ''), w: Math.round(k.getBoundingClientRect().width),
        }));
        return { w: Math.round(el.getBoundingClientRect().width), scrollWidth: el.scrollWidth, overflow: cs.overflow, children: kids };
      });
      const sidebar = document.querySelector('#mp-sidebar');
      const content = document.querySelector('.mp-sidebar-content');
      const pageHead = document.querySelector('.mp-route-page-head');
      const step = document.querySelector('.mp-route-step');
      const instr = step ? step.querySelector('.mp-route-step-instr') : null;
      // Is the rendered text itself fully visible? `scrollWidth` alone cannot
      // tell a wrapped element from a clipped one, so measure the text range.
      const textFits = (el) => {
        if (!el || !el.firstChild || el.firstChild.nodeType !== 3) return null;
        const range = document.createRange();
        range.selectNodeContents(el);
        const textW = range.getBoundingClientRect().width;
        const boxW = el.getBoundingClientRect().width;
        return { textW: Math.round(textW), boxW: Math.round(boxW), fits: textW <= boxW + 1 };
      };
      const headLabel = pageHead ? Array.from(pageHead.querySelectorAll('.mp-route-page-title > span'))
        .find((s) => !s.hasAttribute('aria-hidden') && s.className.indexOf('mp-route-details-mode') === -1) : null;
      const modeEl = pageHead ? pageHead.querySelector('.mp-route-details-mode') : null;
      return {
        widths: { viewport: window.innerWidth, sidebar: sidebar ? sidebar.clientWidth : null },
        body: body ? Object.assign(measure(body), { overflowX: getComputedStyle(body).overflowX, overflowY: getComputedStyle(body).overflowY }) : null,
        content: content ? measure(content) : null,
        head: pageHead ? measure(pageHead) : null,
        instrWidth: instr ? Math.round(instr.getBoundingClientRect().width) : null,
        instrHeight: instr ? Math.round(instr.getBoundingClientRect().height) : null,
        instrFits: textFits(instr),
        headLabel: textFits(headLabel),
        headMode: textFits(modeEl),
        stepDisplay: step ? getComputedStyle(step).display : null,
        stepHeight: step ? Math.round(step.getBoundingClientRect().height) : null,
        stepWrapped: step ? getComputedStyle(step).flexWrap === 'wrap' : null,
        stepCount: document.querySelectorAll('.mp-route-step').length,
        steps,
        offenders,
      };
    });

    console.log(`\n── ${width}px ─────────────────────────────`);
    console.log('  sidebar clientWidth: ' + report.widths.sidebar + ' | steps: ' + report.stepCount
      + ' | display=' + report.stepDisplay + ' | instr ' + report.instrWidth + '×' + report.instrHeight
      + (report.instrFits ? (report.instrFits.fits ? ' (text fits)' : ' (TEXT CLIPPED ' + report.instrFits.textW + '>' + report.instrFits.boxW + ')') : ''));
    console.log('  head label: ' + (report.headLabel ? (report.headLabel.fits ? 'full' : 'TRUNCATED ' + report.headLabel.textW + '>' + report.headLabel.boxW) : 'n/a')
      + ' | transport chip: ' + (report.headMode ? (report.headMode.fits ? 'full' : 'truncated') : 'n/a'));
    if (report.body) {
      console.log('  .mp-route-page-body: client=' + report.body.clientWidth + ' scroll=' + report.body.scrollWidth
        + ' | overflow-x: ' + report.body.overflowX + ' overflow-y: ' + report.body.overflowY
        + (report.body.overflowsX ? '   ← SCROLLS SIDEWAYS' : ''));
    }
    if (report.head) {
      console.log('  .mp-route-page-head: ' + report.head.clientWidth + '→' + report.head.scrollWidth
        + (report.head.overflowsX ? '   ← HEAD OVERFLOWS' : ''));
    }
    if (report.content) {
      console.log('  .mp-sidebar-content: ' + report.content.clientWidth + '→' + report.content.scrollWidth
        + (report.content.overflowsX ? '   ← SIDEBAR SCROLLS SIDEWAYS' : ''));
    }
    for (const s of report.steps) {
      console.log('    step w=' + s.w + ' scroll=' + s.scrollWidth + (s.scrollWidth > s.w + 1 ? '  ← ROW OVERFLOWS' : '')
        + '  [' + s.children.map((c) => c.cls.replace('mp-route-step-', '') + '=' + c.w).join(' ') + ']');
    }
    console.log('  offenders: ' + (report.offenders.length ? '' : 'none'));
    for (const o of report.offenders.slice(0, 6)) {
      console.log('    ' + o.tag + '.' + o.cls + '  ' + o.clientWidth + '→' + o.scrollWidth
        + '  right=' + o.right + ' bodyRight=' + o.bodyRight + '  min-width=' + o.minWidth + '  ws=' + o.whiteSpace);
    }
    if (report.body && report.body.overflowsX) failures++;
    if (report.head && report.head.overflowsX) failures++;
    if (report.content && report.content.overflowsX) failures++;
    if (report.steps.some((s) => s.scrollWidth > s.w + 1)) failures++;
  }

  // ── The elevation GAP case: a routed response with no profile (2D geometry,
  // no summary ascent) must keep the strip's resting placeholders. Found here:
  // the panel handed the shared component a 0, which the component (correctly)
  // printed as a measured `+0 m` over 25 km.
  {
    await page.setViewportSize({ width: 900, height: 800 });
    await page.goto(`http://127.0.0.1:${port}/__page.html`, { waitUntil: 'load' });
    await page.waitForFunction(() => window.__panelReady === true, { timeout: 8000 });
    const gap = await page.evaluate(() => {
      const host = document.getElementById('host');
      host.innerHTML = '';
      const slot = document.createElement('div');
      host.appendChild(slot);
      window.MapPanel.mount(slot, {
        newRoute: false, routeId: 'sr-gap', routeName: 'No profile', transportMode: 'walk',
        routeFeature: {
          type: 'Feature',
          geometry: { type: 'LineString', coordinates: [[3.0, 40.0], [3.1, 40.1], [3.2, 40.2]] },
          properties: { summary: { distance: 25000, duration: 18000 }, segments: [] },
        },
        waypoints: [
          { lat: 40.0, lon: 3.0, name: 'Start' },
          { lat: 40.1, lon: 3.1, name: 'Mid' },
          { lat: 40.2, lon: 3.2, name: 'Finish' },
        ],
      });
      const t = (id) => { const el = document.getElementById(id); return el ? el.textContent.trim() : '<missing>'; };
      const chart = document.getElementById('mp-elevation-chart');
      return {
        dist: t('mp-preview-dist'), dur: t('mp-preview-dur'), asc: t('mp-preview-elev'), desc: t('mp-preview-desc'),
        svg: !!(chart && chart.querySelector('#mp-elev-svg')),
        empty: !!document.getElementById('mp-elevation-empty'),
      };
    });
    const honest = /\d/.test(gap.dist) && gap.asc === '+-- m' && gap.desc === '-- m'
      && !/0 m$/.test(gap.asc) && gap.empty === true;
    console.log('\nGAP CASE (2D routed profile)' + '\n  dist=' + gap.dist + ' dur=' + gap.dur
      + ' asc=' + gap.asc + ' desc=' + gap.desc + ' | empty-state=' + gap.empty + ' svg=' + gap.svg
      + (honest ? '   ✓ placeholder kept, no fabricated +0 m' : '   ← FABRICATED ELEVATION'));
    if (!honest) failures++;
  }

  await browser.close();
  server.close();
  console.log('\n' + (failures === 0 ? 'Panel strip paints (cells + profile) and the elevation gap stays a placeholder.' : failures + ' finding(s).'));
  process.exit(failures === 0 ? 0 : 1);
})();
