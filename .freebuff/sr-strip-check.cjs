#!/usr/bin/env node
/**
 * .freebuff/sr-strip-check.cjs — does the SAVED ROUTES route preview really
 * mount the shared Details strip (js/route-details.mjs), with the shipping CSS
 * from both panels, in a real browser?
 *
 * Boots the REAL SavedRoutesPanel + the REAL strip module, mounts a calculated
 * route, and drives the preview the way a user does:
 *   · the strip sits between the map and the detail body (the map's bottom bar)
 *   · collapsed by default, and its disclosure is persisted (td_sr_details_collapsed)
 *   · expanding paints the four cells — which must AGREE with the panel's own
 *     stats row — plus a real profile from the route's 3D geometry
 *   · a route with no elevation keeps the component's honest empty state
 *   · switching routes repaints the SAME strip (one strip in the DOM)
 *   · layout: no horizontal overflow at 320/375/900, nothing overlapping the map
 *   · unmount releases the handle (a later click persists nothing)
 */
'use strict';
const fs = require('fs');
const path = require('path');
const http = require('http');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..');
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
};

function resolveFile(urlPath) {
  const clean = decodeURIComponent(urlPath.split('?')[0]);
  const candidates = [];
  if (clean.startsWith('/js/')) {
    candidates.push(path.join(ROOT, 'js', clean.slice(4)));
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

const PANEL_CSS = fs.readFileSync(path.join(ROOT, 'src/panels/SavedRoutesPanel.css'), 'utf8');
const STRIP_CSS = fs.readFileSync(path.join(ROOT, 'src/panels/MapPanel.css'), 'utf8');

/** Route A: a routed route — 3D geometry (profile) + summary + steps. */
const ROUTE_A = {
  id: 'sr-a', name: 'Green Valley Loop', activity: 'hiking', difficulty: 2,
  distance: 25, duration: 18000, ascent: 180, descent: 140,
  transportMode: 'walk', createdAt: Date.now() - 86400000, statsSource: 'calculated',
  waypoints: [
    { lat: 40.0, lon: 3.0, name: 'Start', type: 'origin', elev: 520 },
    { lat: 40.08, lon: 3.09, name: 'Saddle', type: 'via', elev: 700 },
    { lat: 40.16, lon: 3.18, name: 'Finish', type: 'dest', elev: 560 },
  ],
  routeFeature: {
    type: 'Feature',
    geometry: {
      type: 'LineString',
      coordinates: [
        [3.0, 40.0, 520], [3.02, 40.02, 545], [3.04, 40.04, 570], [3.06, 40.05, 610],
        [3.08, 40.07, 660], [3.10, 40.09, 700], [3.12, 40.10, 672], [3.14, 40.12, 640],
        [3.16, 40.14, 600], [3.18, 40.16, 560],
      ],
    },
    properties: {
      summary: { distance: 25000, duration: 18000, ascent: 180 },
      segments: [{ distance: 25000, duration: 18000, steps: [
        { instruction: 'Head north on the track', distance: 1200, duration: 900, type: 1, way_points: [0, 1] },
        { instruction: 'Climb to the saddle', distance: 8000, duration: 5400, type: 2, way_points: [1, 5] },
        { instruction: 'Descend to the valley', distance: 15800, duration: 11700, type: 6, way_points: [5, 9] },
      ] }],
    },
  },
};

/** Route B: a manual chain — per-waypoint elevation only, no line geometry. */
const ROUTE_B = {
  id: 'sr-b', name: 'Dawn Ridge', activity: 'walking', difficulty: 1,
  distance: 12.4, duration: 5400, ascent: 640, descent: 610,
  transportMode: 'walk', createdAt: Date.now() - 3600000,
  waypoints: [
    { lat: 41.0, lon: 4.0, name: 'Foot', type: 'origin', elev: 400 },
    { lat: 41.05, lon: 4.06, name: 'Top', type: 'dest', elev: 1040 },
  ],
  routeFeature: null,
};

/** Route C: no elevation anywhere — the honest empty state. */
const ROUTE_C = {
  id: 'sr-c', name: 'Flat Unknown', activity: 'walking', difficulty: 1,
  distance: 8, duration: 3600, ascent: 0, descent: 0,
  transportMode: 'walk', createdAt: Date.now() - 7200000,
  waypoints: [
    { lat: 42.0, lon: 5.0, name: 'A', type: 'origin' },
    { lat: 42.05, lon: 5.06, name: 'B', type: 'dest' },
  ],
  routeFeature: null,
};

const PAGE = `<!doctype html>
<html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<style>:root{--bg:#0b0f19;--text-primary:#f8fafc;--text-secondary:#94a3b8;--text-tertiary:#64748b;
 --accent:#06b6d4;--accent-blue:#3b82f6;--success:#10b981;--warning:#f59e0b;--critical:#ef4444;
 --rose:#f472b6;--border-mockup:rgba(255,255,255,0.08);--radius-sm:8px}
 html,body{margin:0;background:#020617;color:#f8fafc;font-family:Inter,system-ui,sans-serif;height:100%}
 .rail-sheet-wrapper{position:absolute;inset:0;display:flex}
 .rail-sheet-panel{flex:1;display:flex;flex-direction:column;min-height:0;min-width:0}
 .rail-sheet-head{display:flex;align-items:center;gap:8px;height:44px;padding:0 10px;flex:0 0 auto}
 .rail-sheet-body{flex:1;min-height:0;display:flex}
 #slot{flex:1;min-width:0}</style>
<style>${STRIP_CSS}</style>
<style>${PANEL_CSS}</style>
</head><body>
<div class="rail-sheet-wrapper fullscreen"><div class="rail-sheet-panel">
  <div class="rail-sheet-head"><h2 class="sheet-title-text"></h2><span class="sheet-title-sub"></span><div class="actions"></div></div>
  <div class="rail-sheet-body"><div id="slot"></div></div>
</div></div>
<script>
  // The panel's bridges. mapLeaflet is deliberately a STUB without bootInlineMap:
  // this harness measures the strip's place in the preview column, not Leaflet.
  window.mapLeaflet = {
    readHomeLocation: function () { return { lat: 40, lon: 3, name: 'Home' }; },
    rescueMapModal: function () {},
    mapPreviewHtml: function (o) {
      o = o || {};
      return '<div class="' + (o.variant === 'readonly' ? 'map-readonly' : 'mp-cond-map map-readonly')
        + (o.extraClass ? ' ' + o.extraClass : '') + '" id="' + (o.id === null ? '' : (o.id || 'map-inline-container'))
        + '" aria-label="' + (o.ariaLabel || 'preview') + '"></div>';
    },
  };
  window.PluginEventBus = { on: function () { return function () {}; }, off: function () {}, emit: function () {} };
  window.globalUpdateSidebarBadge = function () {};
  window.globalReapplyI18n = function () {};
  window.globalShowToast = function () {};
  window.__routes = ${JSON.stringify([ROUTE_A, ROUTE_B, ROUTE_C])};
  try { localStorage.setItem('td_saved_routes', JSON.stringify(window.__routes)); } catch (e) {}
</script>
<script type="module" src="/js/route-details.mjs"></script>
<script type="module" src="/js/panels/SavedRoutesPanel.mjs"></script>
</body></html>`;

const server = http.createServer((req, res) => {
  if (req.url === '/' || req.url.startsWith('/__page')) {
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
  if (cond) console.log('  ✓ ' + msg);
  else { failures++; console.log('  ✗ ' + msg + (extra != null ? '  → ' + extra : '')); }
};

const mountRoute = (routeId) => `(function () {
  var slot = document.getElementById('slot');
  slot.innerHTML = '';
  window.SavedRoutesPanel.mount(slot, { routeId: '${routeId}' });
})()`;

const readStrip = () => `(function () {
  var q = function (s, root) { return (root || document).querySelector(s); };
  var txt = function (s, root) { var el = q(s, root); return el ? el.textContent.trim() : '<missing>'; };
  var host = q('#sr-map-details');
  var strip = q('#mp-details');
  var chart = q('#mp-elevation-chart');
  var map = q('.sr-map');
  var detail = q('.sr-detail');
  var rootEl = q('.sr-root');
  var mainEl = q('.sr-main');
  var r = function (el) { return el ? el.getBoundingClientRect() : null; };
  var sr = r(strip), mr = r(map), dr = r(detail);
  return {
    hosts: document.querySelectorAll('#sr-map-details').length,
    strips: document.querySelectorAll('#mp-details').length,
    hostExists: !!host,
    stripExists: !!strip,
    collapsed: strip ? strip.classList.contains('collapsed') : null,
    aria: q('#mp-details-collapse-btn') ? q('#mp-details-collapse-btn').getAttribute('aria-expanded') : null,
    bodyDisplay: q('#mp-details-body') ? getComputedStyle(q('#mp-details-body')).display : null,
    cells: {
      dist: txt('#mp-preview-dist'), dur: txt('#mp-preview-dur'),
      asc: txt('#mp-preview-elev'), desc: txt('#mp-preview-desc'),
    },
    // The panel's OWN stats row, for the agreement check.
    panelCells: Array.prototype.map.call(document.querySelectorAll('.sr-stats .sr-stat-val'), function (el) { return el.textContent.trim(); }),
    svg: !!(chart && chart.querySelector('#mp-elev-svg')),
    paths: chart ? chart.querySelectorAll('#mp-elev-svg path').length : 0,
    empty: !!(chart && chart.querySelector('#mp-elevation-empty')),
    titleRow: !!q('#mp-route-title-input'),
    geometry: {
      mapTop: mr ? Math.round(mr.top) : null, mapBottom: mr ? Math.round(mr.bottom) : null, mapW: mr ? Math.round(mr.width) : null, mapH: mr ? Math.round(mr.height) : null,
      stripTop: sr ? Math.round(sr.top) : null, stripBottom: sr ? Math.round(sr.bottom) : null, stripW: sr ? Math.round(sr.width) : null,
      detailTop: dr ? Math.round(dr.top) : null,
      scroll: rootEl ? rootEl.scrollHeight - rootEl.clientHeight : null,
      mainScroll: mainEl ? mainEl.scrollHeight - mainEl.clientHeight : null,
    },
    docOverflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    stored: (function () { try { return localStorage.getItem('td_sr_details_collapsed'); } catch (e) { return null; } })(),
    selectedRow: q('.sr-course-item.active, .sr-course-item.selected') ? true : null,
  };
})()`;

(async () => {
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const port = server.address().port;
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1100, height: 800 } });
  const problems = [];
  page.on('pageerror', (e) => problems.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') problems.push('console: ' + m.text()); });
  await page.goto('http://127.0.0.1:' + port + '/');
  await page.waitForFunction('!!(window.SavedRoutesPanel && window.SavedRoutesPanel.mount)');

  console.log('\n1. The preview mounts the SHARED strip (and nothing of its own)');
  await page.evaluate('try { localStorage.removeItem("td_sr_details_collapsed"); } catch (e) {}');
  await page.evaluate(mountRoute('sr-a'));
  await page.waitForTimeout(250);
  let s = await page.evaluate(readStrip());
  ok(s.hostExists && s.stripExists, 'the route preview renders the shared #mp-details strip');
  ok(s.hosts === 1 && s.strips === 1, 'exactly one strip / host in the DOM', `hosts=${s.hosts} strips=${s.strips}`);
  ok(s.titleRow === false, 'no editable title row on a preview (titleField: false)');
  ok(s.collapsed === true && s.bodyDisplay === 'none' && s.aria === 'false',
    'it starts collapsed (Map-panel parity)', `collapsed=${s.collapsed} display=${s.bodyDisplay} aria=${s.aria}`);
  ok(s.geometry.mapBottom <= s.geometry.stripTop + 1 && s.geometry.stripBottom <= s.geometry.detailTop + 1,
    'it sits between the map and the detail body (the map column’s bottom bar)',
    JSON.stringify(s.geometry));
  ok(s.geometry.stripW === s.geometry.mapW, 'full width of the map column', `${s.geometry.stripW}/${s.geometry.mapW}`);
  ok(s.geometry.mapH >= 220, 'the collapsed bar does not squeeze the map below its min-height', 'map h=' + s.geometry.mapH);
  ok(s.stored == null, 'nothing is persisted until the user toggles', String(s.stored));
  ok(s.geometry.scroll <= 1 && s.geometry.mainScroll <= 1,
    'collapsed, the column still fits without scrolling', JSON.stringify(s.geometry));

  console.log('\n2. Expanding paints the cells + the profile — and AGREES with the panel’s own row');
  await page.evaluate("document.querySelector('#mp-details-header').click()");
  await page.waitForTimeout(200);
  s = await page.evaluate(readStrip());
  ok(s.collapsed === false && s.bodyDisplay !== 'none', 'the header expands the strip');
  ok(/^\d+([.,]\d+)?\s?km$/.test(s.cells.dist), 'distance cell reads as a distance', s.cells.dist);
  ok(/^~/.test(s.cells.dur), 'duration cell keeps the modelled-pace marker', s.cells.dur);
  ok(/^\+/.test(s.cells.asc) && !/^\+/.test(s.cells.desc), 'ascent signed, descent a magnitude', `${s.cells.asc} / ${s.cells.desc}`);
  ok(s.svg && s.paths >= 2, 'a real profile is painted (area + line)', 'paths=' + s.paths);
  // The shared strip and the panel's own detail row must not disagree.
  ok(s.panelCells.length === 4 && s.panelCells[0].trim() === s.cells.dist.trim()
    && s.panelCells[2].trim() === s.cells.asc.trim() && s.panelCells[3].trim() === s.cells.desc.trim(),
    'the strip’s cells equal the panel’s own stats row (one stat model)', JSON.stringify(s.panelCells) + ' vs ' + JSON.stringify(s.cells));
  ok(s.stored === 'false', 'the expanded state is persisted (td_sr_details_collapsed=false)', String(s.stored));
  // Expanded, the column SCROLLS rather than clipping (map floor 220 + strip
  // 257 + detail body > a short panel) — .sr-root must still not clip anything.
  ok(s.geometry.scroll <= 1,
    'an expanded strip never clips the panel (nothing hidden by .sr-root)', JSON.stringify(s.geometry));
  ok(s.geometry.mapH >= 220, 'the map keeps its floor while the strip is open', 'map h=' + s.geometry.mapH);

  console.log('\n3. Switching routes repaints the SAME strip, and the state survives');
  await page.evaluate(mountRoute('sr-b'));
  await page.waitForTimeout(250);
  const b = await page.evaluate(readStrip());
  ok(b.strips === 1, 'still exactly one strip after the switch', 'strips=' + b.strips);
  ok(b.collapsed === false && b.stored === 'false', 'the persisted disclosure survives the re-render');
  ok(b.cells.dist !== s.cells.dist && /^\d/.test(b.cells.dist),
    'the cells were repainted with the NEW route’s numbers', `${s.cells.dist} → ${b.cells.dist}`);
  ok(b.svg === true, 'route B’s profile comes from its per-waypoint elevations (fallback)', 'svg=' + b.svg);
  ok(b.geometry.scroll <= 1, 'nothing clipped on the manual route either');

  console.log('\n4. Collapsing persists, and a route with no elevation stays honest');
  await page.evaluate("document.querySelector('#mp-details-header').click()");
  await page.waitForTimeout(150);
  let c = await page.evaluate(readStrip());
  ok(c.collapsed === true && c.stored === 'true', 'collapsing persists (td_sr_details_collapsed=true)', String(c.stored));
  await page.evaluate(mountRoute('sr-c'));
  await page.waitForTimeout(250);
  c = await page.evaluate(readStrip());
  ok(c.collapsed === true, 'the collapsed preference is restored on the next route');
  await page.evaluate("document.querySelector('#mp-details-header').click()");
  await page.waitForTimeout(200);
  c = await page.evaluate(readStrip());
  ok(c.svg === false && c.empty === true,
    'a route with no elevation shows the component’s honest empty state — never a fabricated line',
    `svg=${c.svg} empty=${c.empty}`);
  // No elevation ANYWHERE in the record → the cells keep the component's
  // placeholders instead of a modelled `0 m` (the panel's row says '--').
  ok(c.cells.asc === '+-- m' && c.cells.desc === '-- m',
    'an unknown-elevation record reports no elevation, not a modelled 0 m',
    `${c.cells.asc} / ${c.cells.desc}`);
  ok(c.cells.dist === c.panelCells[0].trim(),
    '…while the measured distance still agrees with the panel’s own row',
    c.cells.dist + ' vs ' + c.panelCells[0]);

  console.log('\n5. Layout at phone / tablet / desktop widths');
  for (const width of [320, 375, 900]) {
    await page.setViewportSize({ width, height: 800 });
    await page.evaluate(mountRoute('sr-a'));
    await page.waitForTimeout(200);
    // Force EXPANDED deterministically: the persisted preference carries over
    // from the previous step, so a bare click could collapse it instead.
    await page.evaluate(`(function () {
      var strip = document.querySelector('#mp-details');
      if (strip && strip.classList.contains('collapsed')) document.querySelector('#mp-details-header').click();
    })()`);
    await page.waitForTimeout(200);
    const m = await page.evaluate(readStrip());
    ok(m.collapsed === false, `${width}px: precondition — the strip is expanded`, String(m.collapsed));
    ok(m.docOverflow <= 0 && m.geometry.stripW <= m.geometry.mapW + 1,
      `${width}px: no horizontal overflow (doc ${m.docOverflow}, strip ${m.geometry.stripW}/${m.geometry.mapW})`);
    ok(m.geometry.mapBottom <= m.geometry.stripTop + 1,
      `${width}px: the expanded strip still sits below the map (never over it)`, JSON.stringify(m.geometry));
    // Overflow is allowed now — the column scrolls — but the strip must be a
    // sane share of it, and every part must stay reachable (no clipping).
    ok(m.geometry.stripBottom - m.geometry.stripTop <= Math.max(360, Math.round(800 * 0.6)) + 1,
      `${width}px: the expanded strip stays within its cap`, String(m.geometry.stripBottom - m.geometry.stripTop));
    ok(m.geometry.scroll <= 1, `${width}px: nothing is clipped out of reach`, String(m.geometry.scroll));
    console.log(`  · informational — ${width}px: map h=${m.geometry.mapH}, strip h=${m.geometry.stripBottom - m.geometry.stripTop}, column overshoot ${m.geometry.scroll}px`);
  }

  console.log('\n6. Unmount releases the strip');
  await page.setViewportSize({ width: 1100, height: 800 });
  await page.evaluate('window.SavedRoutesPanel.unmount()');
  await page.waitForTimeout(120);
  const after = await page.evaluate(`(function () {
    try { localStorage.removeItem('td_sr_details_collapsed'); } catch (e) {}
    var header = document.querySelector('#mp-details-header');
    if (header) header.click();
    return { strip: !!document.querySelector('#mp-details'), stored: (function () { try { return localStorage.getItem('td_sr_details_collapsed'); } catch (e) { return null; } })() };
  })()`);
  ok(after.stored == null,
    'after unmount a click no longer writes the preference (the handle was destroyed)', String(after.stored));

  await page.screenshot({ path: path.join(__dirname, 'sr-strip-check.png'), fullPage: true });
  console.log('\n  screenshot → .freebuff/sr-strip-check.png');
  if (problems.length) { console.log('\n  page problems:'); problems.forEach((p) => console.log('   ! ' + p)); }
  await browser.close();
  server.close();
  console.log('\n' + (failures === 0 ? 'PASS — the saved-route preview mounts the shared Details strip.' : failures + ' FAILURE(S)'));
  process.exit(failures === 0 ? 0 : 1);
})().catch((e) => { console.error(e); server.close(); process.exit(1); });
