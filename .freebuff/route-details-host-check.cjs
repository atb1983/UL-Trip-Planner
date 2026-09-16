#!/usr/bin/env node
/**
 * .freebuff/route-details-host-check.cjs — can a SECOND surface (not the Map
 * panel) mount the shared Details strip in a real browser, with the shipping
 * CSS, and get the whole thing: formatted cells, a painted profile, the
 * disclosure, the cursor API, and no global?
 *
 * Also answers the coexistence question the unit suite cannot: two strips on ONE
 * page. The component's default ids are document-unique, so the harness checks
 * that `opts.ids` really does let a second host live beside the first.
 *
 * Informational (not pass/fail): the chart→consumer hover hook, and the layout
 * numbers at each width.
 */
'use strict';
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
};

function resolveFile(urlPath) {
  const clean = decodeURIComponent(urlPath.split('?')[0]);
  const candidates = [];
  if (clean.startsWith('/js/')) {
    // Source of truth first (`js/`), then `src/`, then the build artifact.
    candidates.push(path.join(ROOT, clean.slice(1)));
    candidates.push(path.join(ROOT, 'src', clean.slice(4)));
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

const PAGE = `<!doctype html>
<html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<style>${PANEL_CSS}</style>
<style>
  html, body { margin: 0; background: #0b0d13; color: #e6edf3; font-family: Inter, system-ui, sans-serif; }
  .host { padding: 8px; margin: 8px; border: 1px dashed #334; }
  .host-b { max-width: 320px; }
</style>
</head><body>
<div class="host host-a" id="host-a"></div>
<div class="host host-b" id="host-b"></div>
<script type="module">
  import * as RD from '/js/route-details.mjs';
  window.__RD = RD;
  // The consumer's own callback surface — the map supplies its dot/flyTo here.
  window.__hooked = { hover: 0, end: 0, click: 0, last: null };

  const coords = [];
  for (let i = 0; i <= 40; i++) {
    coords.push([-3 + i * 0.01, 40 + i * 0.005, Math.round(400 + 60 * Math.sin(i / 6) + i * 3)]);
  }
  const waypoints = [
    { lat: 40.0, lon: -3.0, name: 'Start', type: 'origin', elev: 400 },
    { lat: 40.2, lon: -3.4, name: 'Finish', type: 'dest', elev: 520 },
  ];
  const stats = { km: 46.1, durationSec: 33180, ascentM: 202, descentM: 180 };
  const titleField = { value: 'Green Valley Loop', placeholder: 'Route title…', label: 'Title' };
  const hooks = {
    onHoverPoint: (pt) => { window.__hooked.hover++; window.__hooked.last = pt; },
    onHoverEnd: () => { window.__hooked.end++; },
    onClickPoint: () => { window.__hooked.click++; },
  };

  // Mount A — the plain call, default ids.
  window.__handleA = RD.mountRouteDetails(document.getElementById('host-a'), {
    titleField, stats, coords, waypoints, ...hooks,
  });
  // Mount B — a SECOND surface on the same page, so it must override the ids.
  window.__handleB = RD.mountRouteDetails(document.getElementById('host-b'), {
    titleField: { value: 'Dawn Ridge', placeholder: 'Route title…', label: 'Title' },
    stats: { km: 12.4, durationSec: 5400, ascentM: 640, descentM: 610 },
    coords,
    waypoints,
    ids: { root: 'rd2', header: 'rd2-header', toggle: 'rd2-toggle', body: 'rd2-body',
      stats: 'rd2-stats', distance: 'rd2-dist', duration: 'rd2-dur', ascent: 'rd2-asc',
      descent: 'rd2-desc', chart: 'rd2-chart', empty: 'rd2-empty', title: 'rd2-title' },
  });
  window.__ready = true;
</script>
</body></html>`;

const server = http.createServer((req, res) => {
  if (req.url === '/' || req.url.startsWith('/index')) {
    res.writeHead(200, { 'Content-Type': MIME['.html'] });
    res.end(PAGE);
    return;
  }
  const file = resolveFile(req.url);
  if (!file) { res.writeHead(404); res.end('not found: ' + req.url); return; }
  res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream' });
  res.end(fs.readFileSync(file));
});

let failures = 0;
const ok = (cond, msg, extra) => {
  if (cond) { console.log('  ✓ ' + msg); }
  else { failures++; console.log('  ✗ ' + msg + (extra != null ? '  → ' + extra : '')); }
};

(async () => {
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const port = server.address().port;
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1100, height: 900 } });
  const problems = [];
  page.on('pageerror', (e) => problems.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') problems.push('console: ' + m.text()); });
  await page.goto('http://127.0.0.1:' + port + '/');
  await page.waitForFunction('window.__ready === true');

  console.log('\n1. A second surface can mount it (no global, no panel)');
  const contract = await page.evaluate(() => {
    const h = window.__handleA;
    const has = (n) => typeof h[n] === 'function';
    return {
      global: typeof window.RouteDetails,
      exports: Object.keys(window.__RD).sort(),
      handle: ['paintStats', 'paintElevation', 'showCursor', 'hideCursor', 'setCollapsed', 'isCollapsed', 'destroy']
        .map((n) => n + ':' + has(n)),
      hostAHasRoot: !!document.querySelector('#mp-details'),
      hostBHasRoot: !!document.querySelector('#rd2'),
      // The default ids must NOT have collided into the second host.
      hostBRootIsOwn: document.getElementById('rd2') !== null
        && document.getElementById('rd2').closest('.host') === document.getElementById('host-b'),
      hostARootNotInB: !document.getElementById('host-b').querySelector('#mp-details'),
    };
  });
  ok(contract.global === 'undefined', 'no window.RouteDetails global is created (ESM import only)', contract.global);
  ok(contract.exports.includes('mountRouteDetails') && contract.exports.includes('attachRouteDetails')
    && contract.exports.includes('buildRouteDetailsHtml') && contract.exports.includes('statValues')
    && contract.exports.includes('elevationSeries') && contract.exports.includes('paintElevationProfile'),
    'the seam is consumable through named imports', contract.exports.join(','));
  ok(contract.handle.every((s) => s.endsWith('true')), 'the handle exposes the documented members', contract.handle.join(' '));
  ok(contract.hostAHasRoot, 'a bare host renders the strip (no map, no panel)');
  ok(contract.hostBRootIsOwn && contract.hostARootNotInB,
    'two strips coexist on one page through opts.ids (the defaults are document-unique)');

  console.log('\n2. The cells are painted by the shared formatter');
  const cells = await page.evaluate(() => {
    const t = (id) => {
      const el = document.getElementById(id);
      return el ? el.textContent.trim() : '<missing>';
    };
    const chart = document.getElementById('mp-elevation-chart');
    const svg = chart && chart.querySelector('#mp-elev-svg');
    const poly = svg && svg.querySelector('path, polyline');
    return {
      a: { dist: t('mp-preview-dist'), dur: t('mp-preview-dur'), asc: t('mp-preview-elev'), desc: t('mp-preview-desc') },
      b: { dist: t('rd2-dist'), asc: t('rd2-asc') },
      svg: !!svg,
      pathD: poly ? String(poly.getAttribute('d') || '').length : 0,
      markerCount: chart ? chart.querySelectorAll('.mp-elev-wp-dot, circle').length : 0,
    };
  });
  ok(/^\d+([.,]\d+)?\s?km$/.test(cells.a.dist), 'distance cell reads as a distance', cells.a.dist);
  ok(/^~/.test(cells.a.dur) && /h|m/.test(cells.a.dur), 'duration cell carries the modelled-pace marker', cells.a.dur);
  ok(/^\+/.test(cells.a.asc), 'ascent cell carries the signed gain', cells.a.asc);
  ok(!/^\+/.test(cells.a.desc) && /\d/.test(cells.a.desc), 'descent cell is a magnitude (the label carries the direction)', cells.a.desc);
  ok(cells.b.dist !== cells.a.dist, 'the second host painted its OWN numbers', `${cells.b.dist} vs ${cells.a.dist}`);
  ok(cells.svg && cells.pathD > 50, 'the profile SVG is painted from the geometry', 'path d length=' + cells.pathD);

  console.log('\n3. The disclosure, the cursor API and the hooks');
  const interactive = await page.evaluate(async () => {
    const root = document.getElementById('mp-details');
    const header = document.getElementById('mp-details-header');
    const toggle = document.getElementById('mp-details-collapse-btn');
    const body = document.getElementById('mp-details-body');
    const before = { collapsed: root.classList.contains('collapsed'), display: getComputedStyle(body).display, aria: toggle.getAttribute('aria-expanded') };
    header.click();
    await new Promise((r) => requestAnimationFrame(r));
    const after = { collapsed: root.classList.contains('collapsed'), display: getComputedStyle(body).display, aria: toggle.getAttribute('aria-expanded') };
    // The cursor API the map drives from outside.
    const chart = document.getElementById('mp-elevation-chart');
    window.__RD.showElevationCursor(chart, 12);
    await new Promise((r) => requestAnimationFrame(r));
    const cursor = document.getElementById('mp-elev-cursor');
    const cursorShown = cursor ? getComputedStyle(cursor).display !== 'none' : false;
    window.__RD.hideElevationCursor(chart);
    const cursorHidden = cursor ? getComputedStyle(cursor).display === 'none' : false;
    // A real hover on the profile — the map's dot / a host's own callback. The
    // listener is the module's own wiring on the SVG (viewBox coordinates come
    // from the real CTM), so the event has to land on the SVG with real client
    // coordinates, exactly as a pointer would.
    const svg = chart.querySelector('#mp-elev-svg');
    const r = svg.getBoundingClientRect();
    const at = { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) };
    svg.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientX: at.x, clientY: at.y }));
    await new Promise((res) => setTimeout(res, 80));
    const tooltip = document.getElementById('mp-elev-tooltip-text');
    const tooltipShown = tooltip ? getComputedStyle(tooltip).display !== 'none' && !!(tooltip.textContent || '').trim() : false;
    const tipText = tooltip ? (tooltip.textContent || '').trim() : '';
    svg.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: at.x, clientY: at.y }));
    await new Promise((res) => setTimeout(res, 40));
    const hoverEndCalls = (() => {
      const n = window.__hooked.end;
      svg.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientX: Math.round(r.left - 40), clientY: at.y }));
      return window.__hooked.end > n;
    })();
    // destroy() must unhook: a further click cannot toggle anything.
    const handle = window.__handleA;
    const rootBefore = root.classList.contains('collapsed');
    handle.destroy();
    header.click();
    await new Promise((res) => requestAnimationFrame(res));
    const toggledAfterDestroy = root.classList.contains('collapsed') !== rootBefore;
    return {
      before, after, cursorShown, cursorHidden, toggledAfterDestroy,
      tooltipShown, tipText, hoverEndCalls,
      hooked: { ...window.__hooked },
      isCollapsed: typeof handle.isCollapsed === 'function' ? handle.isCollapsed() : null,
      title: (document.getElementById('mp-route-title-input') || {}).value || null,
    };
  });
  ok(interactive.before.collapsed && interactive.before.display === 'none',
    'the strip starts collapsed (body hidden) by default', JSON.stringify(interactive.before));
  ok(!interactive.after.collapsed && interactive.after.display !== 'none',
    'clicking the component header expands it', JSON.stringify(interactive.after));
  ok(interactive.after.aria === 'true', 'the component keeps aria-expanded in sync', interactive.after.aria);
  ok(interactive.cursorShown && interactive.cursorHidden,
    'showElevationCursor / hideElevationCursor drive the profile cursor', `shown=${interactive.cursorShown} hidden=${interactive.cursorHidden}`);
  ok(interactive.toggledAfterDestroy === false,
    'destroy() unhooks the strip (a later click cannot toggle it)');
  ok(interactive.title === 'Green Valley Loop', 'the title row renders the consumer-supplied value', interactive.title);
  ok(interactive.hooked.hover > 0 && interactive.hooked.last
    && typeof interactive.hooked.last.lat === 'number' && typeof interactive.hooked.last.lon === 'number'
    && typeof interactive.hooked.last.elev === 'number' && typeof interactive.hooked.last.km === 'number',
    'a real hover on the profile calls the consumer\'s onHoverPoint with a map point',
    JSON.stringify(interactive.hooked));
  ok(interactive.tooltipShown && /km/.test(interactive.tipText),
    'and the component shows its own tooltip', interactive.tipText);
  ok(interactive.hooked.click > 0, 'a click on the profile calls onClickPoint');
  ok(interactive.hoverEndCalls, 'leaving the profile calls onHoverEnd');

  console.log('\n4. Layout in a bare host (the strip is not scoped to .mp-map-col)');
  // Measured EXPANDED, or the body's `display: none` makes every cell zero and
  // the assertions vacuous. `setCollapsed(false)` is the handle API a host uses.
  await page.evaluate(() => { window.__handleB.setCollapsed(false); });
  for (const width of [320, 375, 900]) {
    await page.setViewportSize({ width, height: 900 });
    await new Promise((r) => setTimeout(r, 120));
    const layout = await page.evaluate(() => {
      const strip = document.getElementById('rd2');
      const host = document.getElementById('host-b');
      const cells = Array.from(strip.querySelectorAll('.mp-stat'));
      const row = document.getElementById('rd2-stats');
      const line = cells.map((c) => Math.round(c.getBoundingClientRect().width));
      return {
        docScroll: document.documentElement.scrollWidth,
        hostClient: host.clientWidth,
        stripW: Math.round(strip.getBoundingClientRect().width),
        hostW: Math.round(host.getBoundingClientRect().width),
        cells: line,
        cellH: cells.length ? Math.round(cells[0].getBoundingClientRect().height) : 0,
        chartH: Math.round(document.getElementById('rd2-chart').getBoundingClientRect().height),
        columns: row ? getComputedStyle(row).gridTemplateColumns.split(' ').length : 0,
        clipped: cells.filter((c) => c.scrollWidth > c.clientWidth + 1).length,
      };
    });
    ok(layout.docScroll <= width + 1 && layout.stripW <= layout.hostClient + 1,
      `${width}px: no horizontal overflow (doc ${layout.docScroll}, strip ${layout.stripW}/${layout.hostClient})`);
    ok(layout.clipped === 0, `${width}px: no stat cell is clipped`, JSON.stringify(layout.cells));
    ok(layout.cellH >= 30 && layout.chartH >= 60,
      `${width}px: the expanded strip has real geometry (cell h=${layout.cellH}, chart h=${layout.chartH})`);
    console.log(`  · informational — ${width}px: ${layout.columns} col · cells ${JSON.stringify(layout.cells)} · cell h=${layout.cellH} · chart h=${layout.chartH}`);
  }

  await page.screenshot({ path: path.join(__dirname, 'route-details-host.png'), fullPage: true });
  console.log('\n  screenshot → .freebuff/route-details-host.png');
  if (problems.length) { console.log('\n  page problems:'); problems.forEach((p) => console.log('   ! ' + p)); }
  await browser.close();
  server.close();
  console.log('\n' + (failures === 0 ? 'PASS — a second surface mounts the shared strip end-to-end.' : failures + ' FAILURE(S)'));
  process.exit(failures === 0 ? 0 : 1);
})().catch((e) => { console.error(e); server.close(); process.exit(1); });
