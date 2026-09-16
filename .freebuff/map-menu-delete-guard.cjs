'use strict';
/**
 * map-menu-delete-guard.cjs — real-browser proof for the delete entry points.
 *
 * "No delete entry point is unguarded": the map's right-click menu (a route
 * stop AND a saved POI) and the sidebar rows must ask the SAME question, and a
 * removal must not happen at all when the dialog layer cannot be shown.
 *
 * Serves the repo over loopback so the panel's real ESM imports resolve, boots
 * the REAL MapPanel + REAL Leaflet + the REAL `#map-ctx-popover` markup
 * (verbatim from src/components/MapView.html), fires the real marker
 * `contextmenu` events, and drives the exact public call MapView's menu item
 * dispatches (`window.MapPanel.removeWaypoint(window._mpCtxWpIdx)`).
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
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
};

/** /js/<x> → src/<x> (SOURCE OF TRUTH) first, then the public mirror, then js/. */
function resolveFile(urlPath) {
  const clean = decodeURIComponent(urlPath.split('?')[0]);
  const candidates = [];
  if (clean.startsWith('/js/')) {
    candidates.push(path.join(ROOT, 'src', clean.slice(4)));
    candidates.push(path.join(ROOT, 'public', clean.slice(1)));
    candidates.push(path.join(ROOT, clean.slice(1)));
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
/** The SHIPPING context popover markup, verbatim from src/components/MapView.html
 *  (read it back out of the file so this harness cannot drift from it). */
const MAPVIEW_SRC = fs.readFileSync(path.join(ROOT, 'src/components/MapView.html'), 'utf8');
const CTX_MARKUP = MAPVIEW_SRC
  .slice(MAPVIEW_SRC.indexOf('<div class="map-ctx-popover hidden"'),
         MAPVIEW_SRC.indexOf('</div>', MAPVIEW_SRC.indexOf('data-ctx-action="clear-waypoint-type"')) + 6)
  .split('\n').map((l) => l.trim()).join('\n');

const PAGE = `<!doctype html>
<html><head><meta charset="utf-8">
<link rel="stylesheet" href="/vendor/leaflet/leaflet.css">
<style>${PANEL_CSS}</style>
<style>html,body{margin:0;height:100%}#host{position:absolute;inset:0}</style>
</head><body>
<div id="host"></div>
${CTX_MARKUP}
<script src="/vendor/leaflet/leaflet.js"></script>
<script src="/js/components/mapLeaflet.js"></script>
<script>
/* ── Fake server: a POI collection persisted in localStorage (a real DB). ── */
window.__server = {
  calls: [],
  load: function () {
    try { return JSON.parse(localStorage.getItem('__fake_poi_db') || '[]'); } catch (e) { return []; }
  },
  save: function (list) { localStorage.setItem('__fake_poi_db', JSON.stringify(list)); },
  reset: function () { window.__server.save([]); },
};
window.API = { rpc: function (method) {
  const args = Array.prototype.slice.call(arguments, 1);
  window.__server.calls.push([method].concat(args));
  const list = window.__server.load();
  if (method === 'listPois') return Promise.resolve({ success: true, count: list.length, pois: list });
  if (method === 'addPoi') {
    const p = args[0]; const at = list.findIndex(function (x) { return x.id === p.id; });
    if (at === -1) list.push(p); else list[at] = p;
    window.__server.save(list);
    return Promise.resolve({ success: true, poi: p });
  }
  if (method === 'updatePoi') {
    const at = list.findIndex(function (x) { return x.id === args[0]; });
    if (at !== -1) { Object.assign(list[at], args[1]); window.__server.save(list); }
    return Promise.resolve({ success: !!list[at] });
  }
  if (method === 'deletePoi') {
    window.__server.save(list.filter(function (x) { return x.id !== args[0]; }));
    return Promise.resolve({ success: true });
  }
  return Promise.resolve({});
} };

/* ── The confirmation layer: recorded, never auto-confirmed. ── */
window.__dialogs = [];
window.__toasts = [];
window.globalShowConfirmDialogV2 = function (o) { window.__dialogs.push(o); };
window.globalShowToast = function (m, kind) { window.__toasts.push([String(m), String(kind || '')]); };

window.__userIdentity = { id: 'u-guard' };
window.__connSubs = [];
window.ConnectionMonitor = { subscribe: function (fn) { window.__connSubs.push(fn); return function () {}; } };

/* Real Leaflet map, booted through the same seam the panel uses. */
window.mapLeaflet.bootInlineMap = function (opts) {
  const host = opts.container || document.getElementById('map-inline-container');
  if (!host) return null;
  const map = L.map(host, { zoomControl: false, attributionControl: false }).setView([40, -3], 10);
  window.mapLeaflet.mapInstance = map;
  setTimeout(function () { if (opts.onReady) opts.onReady(); }, 0);
  return map;
};
window.mapLeaflet.openMap = async function () { return window.mapLeaflet.mapInstance; };
window.mapLeaflet.clearRouteOverlays = function () {
  const mi = window.mapLeaflet.mapInstance;
  if (!mi) return;
  ['_mpRoute', '_mpStepMarkers', '_mpDistMarkers', '_mpStepTooltip'].forEach(function (k) {
    if (mi[k]) { try { mi.removeLayer(mi[k]); } catch (e) {} mi[k] = null; }
  });
};
</script>
<script type="module">
  await import('/js/route-ui-helpers.mjs');
  await import('/js/trip-dialed-storage.mjs');
  await import('/js/panels/MapPanel.mjs');
  window.__panelReady = true;
</script>
</body></html>`;

function startServer() {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      if (req.url === '/__guard.html' || req.url === '/') {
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
  // The bundled Playwright chromium (what the other harnesses here use).
  const browser = await chromium.launch({ headless: true });
  console.log('  browser: bundled chromium');
  return browser;
}

const results = [];
function check(ok, label, detail) {
  results.push({ ok: !!ok, label, detail });
  console.log((ok ? '  ok   ' : '  FAIL ') + label + (ok || detail === undefined ? '' : '  → ' + detail));
}

/** Mount the panel into #host with the given props. */
function mountPanel(page, props) {
  return page.evaluate((p) => {
    const host = document.getElementById('host');
    host.innerHTML = '';
    const slot = document.createElement('div');
    slot.id = 'mp-slot';
    host.appendChild(slot);
    window.__slot = slot;
    window.MapPanel.mount(slot, p);
    return true;
  }, props);
}

/** Right-click a REAL waypoint marker (the same event the user's mouse fires). */
function openMenuOnStop(idx) {
  return `(function (i) {
    var layers = window.mapLeaflet.mapInstance._mpWpGroup.getLayers();
    var layer = layers.filter(function (l) { return l._mpWpIdx === i; })[0];
    if (!layer) return 'no-marker';
    layer.fire('contextmenu', { latlng: L.latLng(layer.getLatLng()) });
    return 'ok';
  })(${idx})`;
}

/** Right-click a REAL POI pin. */
function openMenuOnPoi(id) {
  return `(function (poiId) {
    var layers = window.mapLeaflet.mapInstance._mpPoiGroup.getLayers();
    var layer = layers.filter(function (l) { return l._mpPoiId === poiId; })[0];
    if (!layer) return 'no-marker';
    layer.fire('contextmenu', { latlng: L.latLng(layer.getLatLng()) });
    return 'ok';
  })(${JSON.stringify(id)})`;
}

/** What the menu currently shows. `label` is the item's TEXT node (the bin is
 *  a sibling span, so textContent would glue the two together). */
function menuState() {
  const pop = document.getElementById('map-ctx-popover');
  const item = pop.querySelector('[data-ctx-action="delete-waypoint"]');
  const span = item.querySelector('span');
  let label = '';
  const nodes = item.childNodes || [];
  for (let i = nodes.length - 1; i >= 0; i--) {
    if (nodes[i].nodeType === 3 && String(nodes[i].nodeValue).trim()) { label = String(nodes[i].nodeValue).trim(); break; }
  }
  return {
    open: !pop.classList.contains('hidden'),
    visible: item.style.display !== 'none',
    label,
    icon: span ? span.textContent : '',
    iconHtml: span ? span.innerHTML : '',
    hasSvgIcon: !!(span && span.querySelector('svg')),
    header: document.getElementById('map-ctx-coords').textContent,
    idx: window._mpCtxWpIdx,
  };
}

/** Everything that a removal would show up in. */
function guardState() {
  const mi = window.mapLeaflet.mapInstance;
  return {
    waypoints: window.MapPanel.getWaypoints().map((w) => w.name),
    rows: Array.from(document.querySelectorAll('#mp-route-stops .mp-stop')).map((r) => r.getAttribute('data-wp-idx')),
    stopMarkers: mi && mi._mpWpGroup ? mi._mpWpGroup.getLayers().length : null,
    poiRows: Array.from(document.querySelectorAll('#mp-poi-list .mp-poi.is-global')).map((r) => r.getAttribute('data-poi-id')),
    poiPins: mi && mi._mpPoiGroup ? mi._mpPoiGroup.getLayers().map((l) => l._mpPoiId) : [],
    db: JSON.parse(localStorage.getItem('__fake_poi_db') || '[]').map((p) => p.id),
    deletes: window.__server.calls.filter((c) => c[0] === 'deletePoi').map((c) => c[1]),
    dialogs: window.__dialogs.length,
  };
}

(async () => {
  const { server, port } = await startServer();
  const browser = await launchAny();
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });

  await page.goto(`http://127.0.0.1:${port}/__guard.html`, { waitUntil: 'load' });
  await page.waitForFunction('window.__panelReady === true && !!window.MapPanel', null, { timeout: 20000 });
  await page.evaluate(() => window.__server.reset());
  await page.evaluate(() => window.__server.save([
    { id: 'p-1', name: 'Spring', lat: 40.3, lon: -3.3, pointType: 'water' },
    { id: 'p-2', name: 'Ridge camp', lat: 40.4, lon: -3.4 },
  ]));

  await mountPanel(page, {
    newRoute: true,
    transportMode: 'walk',
    waypoints: [
      { lat: 40.0, lon: -3.0, name: 'Start', type: 'origin' },
      { lat: 40.05, lon: -3.05, name: 'Creek', type: 'waypt' },
      { lat: 40.1, lon: -3.1, name: 'End', type: 'dest' },
    ],
  });
  await page.waitForFunction('window.mapLeaflet.mapInstance && window.mapLeaflet.mapInstance._mpWpGroup');
  await page.waitForFunction('window.mapLeaflet.mapInstance && window.mapLeaflet.mapInstance._mpPoiGroup');

  console.log('\n[A] The menu on a STOP names the stop and the gesture');
  check(await page.evaluate(openMenuOnStop(1)) === 'ok', 'the stop marker really is on the map');
  let menu = await page.evaluate(menuState);
  check(menu.open && menu.visible, 'right-clicking a stop opens the shared menu with its delete item', JSON.stringify(menu));
  check(menu.header === 'Creek', '...headed by the stop it was opened on', menu.header);
  check(menu.idx === 1, '...addressed by that stop\u2019s index', String(menu.idx));
  check(menu.label === 'Remove waypoint', '...and the item says what it removes (the panel labels it, not MapView\u2019s default)', menu.label);
  // The bin is inline SVG now (chrome, not a font glyph) — stronger than the
  // U+FE0F selector it used to carry, since no font stack participates at all.
  check(menu.hasSvgIcon && /ul-ico-svg/.test(menu.iconHtml),
    'the bin draws inline SVG (no font glyph, so no boxed hex code)', menu.iconHtml.slice(0, 120));
  check(menu.icon === '', '...so the item holds no glyph text at all', JSON.stringify(menu.icon));

  await page.screenshot({ path: path.join(ROOT, '.freebuff/map-menu-delete-guard.png') });

  console.log('\n[B] The menu\u2019s Delete asks before it removes');
  await page.evaluate(() => { window.__dialogs.length = 0; window.__toasts.length = 0; });
  // The EXACT dispatch of MapView's `delete-waypoint` menu item.
  const asked = await page.evaluate('window.MapPanel.removeWaypoint(window._mpCtxWpIdx)');
  let afterAsk = await page.evaluate(guardState);
  const menuDialog = await page.evaluate(() => window.__dialogs[0] || null);
  check(asked === true, 'the menu item reports that it asked (not that it deleted)', String(asked));
  check(afterAsk.dialogs === 1, '...and exactly one confirmation was requested', String(afterAsk.dialogs));
  check(!!menuDialog && /Delete this stop\?/.test(menuDialog.title), 'the dialog is the stop confirmation', JSON.stringify(menuDialog && menuDialog.title));
  check(!!menuDialog && /Creek will be removed from this route/.test(menuDialog.message), '...naming the stop the menu was opened on', String(menuDialog && menuDialog.message));
  check(afterAsk.waypoints.length === 3 && afterAsk.rows.length === 3 && afterAsk.stopMarkers === 3,
    'nothing was removed while the question is open (route + rows + markers intact)', JSON.stringify(afterAsk));

  console.log('\n[C] The sidebar row asks the SAME question (one path, two surfaces)');
  await page.evaluate(() => { window.__dialogs.length = 0; });
  await page.click('#mp-route-stops .mp-stop[data-wp-idx="1"] .mp-delete-btn');
  const rowDialog = await page.evaluate(() => window.__dialogs[0] || null);
  const sideAfter = await page.evaluate(guardState);
  check(!!rowDialog && sideAfter.dialogs === 1, 'the sidebar\u2019s \u{1F5D1} asks too', String(sideAfter.dialogs));
  check(!!rowDialog && JSON.stringify([rowDialog.title, rowDialog.message, rowDialog.confirmLabel])
      === JSON.stringify([menuDialog.title, menuDialog.message, menuDialog.confirmLabel]),
    'the menu and the row ask character for character the same question');

  console.log('\n[D] Confirming removes that stop — from both surfaces\u2019 bookkeeping');
  await page.evaluate(() => { window.__dialogs[0].onConfirm(); });
  const afterConfirm = await page.evaluate(guardState);
  const toasts = await page.evaluate(() => window.__toasts.map((t) => t[0]));
  check(JSON.stringify(afterConfirm.waypoints) === '["Start","End"]', 'the stop went', JSON.stringify(afterConfirm.waypoints));
  check(afterConfirm.rows.length === 2 && afterConfirm.stopMarkers === 2, '...with its row and its marker', JSON.stringify(afterConfirm));
  check(toasts.some((m) => /Creek removed/.test(m)), '...and the removal was announced once', JSON.stringify(toasts));

  console.log('\n[E] A POI pinged from the map: the library\u2019s confirmation'); 
  check(await page.evaluate(openMenuOnPoi('p-1')) === 'ok', 'the POI pin really is on the map');
  menu = await page.evaluate(menuState);
  check(menu.idx === -1 && menu.header === 'Spring', 'right-clicking a POI opens the same menu on that place', JSON.stringify(menu));
  check(menu.label === 'Remove POI', '...and the item names a POI (not a waypoint)', menu.label);
  await page.evaluate(() => { window.__dialogs.length = 0; });
  const poiAsked = await page.evaluate('window.MapPanel.removeWaypoint(window._mpCtxWpIdx)');
  const poiDialog = await page.evaluate(() => window.__dialogs[0] || null);
  let poiStateNow = await page.evaluate(guardState);
  check(poiAsked === true, 'the POI delete asks before removing', String(poiAsked));
  check(!!poiDialog && /Delete this point of interest\?/.test(poiDialog.title)
    && /Spring will be removed from your saved points of interest/.test(poiDialog.message),
    '...with the library copy the POI row uses', JSON.stringify(poiDialog && poiDialog.title));
  check(poiStateNow.db.indexOf('p-1') !== -1 && poiStateNow.poiRows.indexOf('p-1') !== -1,
    '...and the place is still there while it is being asked about', JSON.stringify(poiStateNow.db));
  await page.evaluate(() => { window.__dialogs[0].onConfirm(); });
  poiStateNow = await page.evaluate(guardState);
  check(poiStateNow.db.indexOf('p-1') === -1 && poiStateNow.poiRows.indexOf('p-1') === -1
    && poiStateNow.poiPins.indexOf('p-1') === -1,
    'confirming removes it from the library (DB + row + pin)', JSON.stringify(poiStateNow));

  console.log('\n[F] With the dialog layer gone, a removal does NOT happen');
  // The degraded environment the old fallback used to remove in: no host, so
  // nothing can be asked — and the deletion must fail CLOSED.
  await page.evaluate(() => { window.globalShowConfirmDialogV2 = undefined; window.__dialogs.length = 0; });
  check(await page.evaluate(openMenuOnStop(0)) === 'ok', 'the menu still opens on the remaining origin stop');
  const hostlessAsked = await page.evaluate('window.MapPanel.removeWaypoint(window._mpCtxWpIdx)');
  let hostless = await page.evaluate(guardState);
  check(hostlessAsked === false, 'the menu item reports that it could not ask', String(hostlessAsked));
  check(JSON.stringify(hostless.waypoints) === '["Start","End"]' && hostless.rows.length === 2 && hostless.stopMarkers === 2,
    '...and the stop is still on the route, in the list and on the map', JSON.stringify(hostless));
  check(hostless.dialogs === 0, '...with no dialog recorded (there was none to record)', String(hostless.dialogs));
  const rowHostless = await page.evaluate(() => {
    const before = window.MapPanel.getWaypoints().length;
    document.querySelector('#mp-route-stops .mp-stop[data-wp-idx="0"] .mp-delete-btn').click();
    return { before, after: window.MapPanel.getWaypoints().length };
  });
  check(rowHostless.before === rowHostless.after,
    'the sidebar row cannot remove one either (same fail-closed contract)', JSON.stringify(rowHostless));
  check(await page.evaluate(openMenuOnPoi('p-2')) === 'ok', 'the menu opens on the remaining POI pin too');
  // Still hostless: the POI path must refuse for the same reason.
  const deletesBefore = await page.evaluate(() => window.__server.calls.filter((c) => c[0] === 'deletePoi').length);
  const poiHostless = await page.evaluate('window.MapPanel.removeWaypoint(window._mpCtxWpIdx)');
  hostless = await page.evaluate(guardState);
  const deletesAfter = await page.evaluate(() => window.__server.calls.filter((c) => c[0] === 'deletePoi').length);
  check(poiHostless === false && hostless.db.indexOf('p-2') !== -1
    && hostless.poiRows.indexOf('p-2') !== -1 && deletesAfter === deletesBefore,
    'an unaskable POI delete leaves the place alone (no remove reached the server)',
    JSON.stringify({ poiHostless, db: hostless.db, deletesBefore, deletesAfter }));

  console.log('\n[G] The chain from the MENU ITEM is the pinned dispatch');
  const mapView = fs.readFileSync(path.join(ROOT, 'src/components/MapView.html'), 'utf8');
  check(/data-ctx-action="delete-waypoint"/.test(mapView) && /ctxItems\[ci\]\.addEventListener\('click'/.test(mapView),
    'the item is a real menu button (the markup this harness uses)');
  check(/action === 'delete-waypoint'[\s\S]{0,400}window\.MapPanel\.removeWaypoint\(wpIdx\)/.test(mapView),
    '...whose handler calls the ONE public removal — what this harness dispatched');
  check(/var wpIdx = window\._mpCtxWpIdx;/.test(mapView) && /_mpCtxWpIdx = POI_CTX_SENTINEL/.test(fs.readFileSync(path.join(ROOT, 'src/panels/MapPanel.mjs'), 'utf8')),
    '...addressed by the index the panel set (a stop) or a POI sentinel (a saved place)', '');

  const jsErrors = errors.filter((e) => !/Failed to load resource/.test(e));
  check(jsErrors.length === 0, 'no JS errors during the whole run', jsErrors.slice(0, 4).join(' | '));

  const failed = results.filter((r) => !r.ok);
  console.log('\n' + (results.length - failed.length) + '/' + results.length + ' checks passed');
  if (failed.length) console.log('FAILED: ' + failed.map((f) => f.label).join(' · '));

  await browser.close();
  server.close();
  process.exit(failed.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
