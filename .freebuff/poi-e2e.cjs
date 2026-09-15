'use strict';
/**
 * tmp-poi-e2e.cjs — real-browser verification of the GLOBAL POI library.
 *
 * Serves the repo over loopback so the panel's real ESM import
 * (`/js/services/PoiStore.mjs`) resolves, then drives the REAL panel module +
 * REAL PoiStore + REAL Leaflet against a fake server whose list is persisted in
 * localStorage (so a page reload is a genuine "the DB still has them").
 *
 * Verifies the user's scenario: POIs created on one route survive discarding it
 * and starting a new one, survive a full panel remount, and survive a reload.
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

/** /js/<x> → src/<x> (the SOURCE OF TRUTH) first, then the public mirror, then
 *  js/ itself. Source first on purpose: this harness verifies the working tree,
 *  and public/ can be a build behind. */
function resolveFile(urlPath) {
  const clean = decodeURIComponent(urlPath.split('?')[0]);
  const candidates = [];
  if (clean.startsWith('/js/')) {
    candidates.push(path.join(ROOT, 'src', clean.slice(4)));
    candidates.push(path.join(ROOT, 'public', clean.slice(1)));
    candidates.push(path.join(ROOT, clean.slice(1)));   // js/ itself (e.g. js/route-helpers)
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

const PAGE = `<!doctype html>
<html><head><meta charset="utf-8">
<link rel="stylesheet" href="/vendor/leaflet/leaflet.css">
<style>${PANEL_CSS}</style>
<style>html,body{margin:0;height:100%}#host{position:absolute;inset:0}</style>
</head><body>
<div id="host"></div>
<!-- The shared map context popover, verbatim from src/components/MapView.html. -->
<div class="map-ctx-popover hidden" id="map-ctx-popover" role="menu" aria-label="Map actions">
  <div class="map-ctx-coords" id="map-ctx-coords">40.0000, -3.0000</div>
  <button type="button" class="map-ctx-item" data-ctx-action="edit-waypoint-type" role="menuitem" style="display:none;">Edit type</button>
  <button type="button" class="map-ctx-item" data-ctx-action="copy-coords" role="menuitem">Copy Coordinates</button>
  <button type="button" class="map-ctx-item" data-ctx-action="add-waypoint" role="menuitem">Add as Waypoint</button>
  <button type="button" class="map-ctx-item" data-ctx-action="delete-waypoint" role="menuitem" style="display:none;">Delete Waypoint</button>
  <button type="button" class="map-ctx-item" data-ctx-action="clear-waypoint-type" role="menuitem" style="display:none;">Clear waypoint type</button>
</div>
<script src="/vendor/leaflet/leaflet.js"></script>
<script src="/js/components/mapLeaflet.js"></script>
<script>
/* ── Fake server: a POI collection that outlives a reload (localStorage). ── */
window.__server = {
  offline: false,
  calls: [],
  load: function () {
    try { return JSON.parse(localStorage.getItem('__fake_poi_db') || '[]'); } catch (e) { return []; }
  },
  save: function (list) { localStorage.setItem('__fake_poi_db', JSON.stringify(list)); },
};
window.__server.reset = function () { window.__server.save([]); };

window.API = { rpc: function (method) {
  const args = Array.prototype.slice.call(arguments, 1);
  window.__server.calls.push([method].concat(args));
  if (window.__server.offline) { const e = new Error('offline'); e.code = 'NETWORK'; return Promise.reject(e); }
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

/* Versioned storage adapter the store expects (get/set over localStorage). */
/* The REAL versioned storage helper is imported by the module block below
   (window.TripDialedStorage) — stubbing it here would hide the key namespacing
   the panel/store actually get in the app. */
window.__userIdentity = { id: 'u-e2e' };
window.__connSubs = [];
window.ConnectionMonitor = { subscribe: function (fn) { window.__connSubs.push(fn); return function () {}; } };
window.globalShowToast = function () {};

/* Real Leaflet map, booted through the same seam the panel uses. */
window.__bootCount = 0;
window.mapLeaflet.bootInlineMap = function (opts) {
  window.__bootCount++;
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
      if (req.url === '/__e2e.html' || req.url === '/') {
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

/** Launch whatever real browser this machine has (Edge/Chrome), in that order. */
async function launchAny() {
  const attempts = [
    { channel: 'msedge' },
    { channel: 'chrome' },
    { executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe' },
    { executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe' },
  ];
  let last = null;
  for (const a of attempts) {
    try {
      const b = await chromium.launch(Object.assign({ headless: true }, a));
      console.log('  browser: ' + JSON.stringify(a));
      return b;
    } catch (e) { last = e; }
  }
  throw last;
}

const results = [];
function check(ok, label, detail) {
  results.push({ ok: !!ok, label, detail });
  console.log((ok ? '  ok   ' : '  FAIL ') + label + (ok || detail === undefined ? '' : '  → ' + detail));
}

/** Mount the panel into #host with the given props. */
async function mountPanel(page, props) {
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

/** Runs IN THE PAGE (Playwright serializes this function). */
function poiState() {
  const rows = Array.from(document.querySelectorAll('#mp-poi-list .mp-poi'));
  const mi = window.mapLeaflet && window.mapLeaflet.mapInstance;
  const group = mi && mi._mpPoiGroup;
  return {
    rowIds: rows.map((r) => r.getAttribute('data-poi-id')),
    rowNames: rows.map((r) => (r.querySelector('.mp-poi-name') || {}).textContent || ''),
    globalRows: rows.filter((r) => r.classList.contains('is-global')).length,
    count: (document.querySelector('#mp-pois-count') || {}).textContent,
    markerIds: group ? group.getLayers().map((l) => l._mpPoiId) : null,
    markerCount: group ? group.getLayers().length : null,
    waypoints: window.MapPanel.getWaypoints().map((w) => w.name),
  };
}

/** Switch the sidebar to the POIs tab, as a user would before pressing Add POI. */
async function showPoisTab(page) {
  await page.click('#mp-tab-pois');
  await page.waitForFunction(`!document.querySelector('#mp-tabpanel-pois').hidden`);
}

(async () => {
  const { server, port } = await startServer();
  // No downloaded headless shell on this machine — use an installed browser.
  const browser = await launchAny();
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  const errors = [];
  const notFound = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
  page.on('response', (r) => { if (r.status() === 404) notFound.push(r.url()); });

  const base = `http://127.0.0.1:${port}/__e2e.html`;
  await page.goto(base, { waitUntil: 'load' });
  await page.waitForFunction('window.__panelReady === true && !!window.MapPanel', null, { timeout: 20000 });
  await page.evaluate(() => window.__server.reset());

  console.log('\n[A] hydrate + draw the saved library');
  await page.evaluate(() => window.__server.save([
    { id: 'p-1', name: 'Water cache', lat: 40.3, lon: -3.3, pointType: 'water' },
    { id: 'p-2', name: 'Camp', lat: 40.4, lon: -3.4 },
  ]));
  await mountPanel(page, { newRoute: true, waypoints: [
    { lat: 40.0, lon: -3.0, name: 'Start', type: 'origin' },
    { lat: 40.05, lon: -3.05, name: 'End', type: 'dest' },
  ] });
  await page.waitForFunction('window.mapLeaflet.mapInstance && window.mapLeaflet.mapInstance._mpPoiGroup');
  let st = await page.evaluate(poiState);
  check(st.globalRows === 2 && st.count === '2', 'both saved POIs are listed (count badge 2)', JSON.stringify(st.rowIds));
  check(String(st.rowIds) === 'p-1,p-2', 'rows are keyed by store id', String(st.rowIds));
  check(st.markerCount === 2 && String(st.markerIds) === 'p-1,p-2',
    'both are drawn on the map in their own marker group', JSON.stringify(st.markerIds));
  const listCalls = await page.evaluate(() => window.__server.calls.filter(c => c[0] === 'listPois').length);
  check(listCalls === 1, 'the mount synced the library once with the server', String(listCalls));

  console.log('\n[B] a real tooltip card on a POI marker');
  const tip = await page.evaluate(() => {
    const layer = window.mapLeaflet.mapInstance._mpPoiGroup.getLayers()[0];
    layer.openTooltip();
    const html = layer.getTooltip().getContent();
    const el = layer.getTooltip().getElement();
    const btn = el && el.querySelector('[data-mp-wp-tip-action="menu"]');
    return { html, hasBtn: !!btn, btnW: btn ? btn.getBoundingClientRect().width : 0 };
  });
  check(/Water cache/.test(tip.html) && /water|Water/i.test(tip.html),
    'the card carries the name and its point type', tip.html.slice(0, 120));
  check(tip.hasBtn && tip.btnW > 0, 'the card ships the "more options" button', String(tip.btnW));

  console.log('\n[C] Add POI from a map tap');
  await showPoisTab(page);
  await page.evaluate(() => window.MapPanel.setPendingWaypoint(40.75, -3.75));
  const armed = await page.evaluate(() => {
    const b = document.querySelector('#mp-add-poi-btn');
    return { cls: b.className, html: b.innerHTML };
  });
  check(/active/.test(armed.cls) && /40\.750/.test(armed.html), 'the Add POI button arms with the tapped coords', armed.html);
  await page.click('#mp-add-poi-btn');
  await page.waitForFunction(`document.querySelectorAll('#mp-poi-list .mp-poi').length === 3`);
  st = await page.evaluate(poiState);
  check(st.globalRows === 3 && st.count === '3', 'the new POI is listed', JSON.stringify(st.rowNames));
  check(JSON.stringify(st.waypoints) === '["Start","End"]', '...and the ROUTE is untouched', JSON.stringify(st.waypoints));
  const adds = await page.evaluate(() => window.__server.calls.filter(c => c[0] === 'addPoi').map(c => c[1]));
  check(adds.length === 1 && adds[0].lat === 40.75 && adds[0].lon === -3.75,
    '...and it reached the server at the tapped coordinates', JSON.stringify(adds));
  check(st.markerCount === 3, '...and it is drawn on the map', String(st.markerCount));

  console.log('\n[D] THE scenario: discard the route, start a new one');
  await mountPanel(page, { newRoute: true, waypoints: [] });
  await page.waitForFunction(`document.querySelectorAll('#mp-poi-list .mp-poi').length === 3`);
  st = await page.evaluate(poiState);
  check(st.waypoints.length === 0, 'New Route really did clear the route', JSON.stringify(st.waypoints));
  check(st.globalRows === 3 && st.count === '3', '...and all three POIs are STILL listed', JSON.stringify(st.rowNames));
  check(st.markerCount === 3, '...and still drawn', String(st.markerCount));
  const deletes0 = await page.evaluate(() => window.__server.calls.filter(c => c[0] === 'deletePoi').length);
  check(deletes0 === 0, '...nothing was deleted', String(deletes0));

  console.log('\n[E] unmount + remount (a fresh drill-in)');
  await page.evaluate(() => window.MapPanel.unmount());
  await mountPanel(page, { newRoute: true, waypoints: [] });
  await page.waitForFunction(`document.querySelectorAll('#mp-poi-list .mp-poi').length === 3`);
  st = await page.evaluate(poiState);
  check(st.globalRows === 3, 'the library survives a full panel remount', JSON.stringify(st.rowNames));

  console.log('\n[F] a real page reload (the server is the source of truth)');
  await page.reload({ waitUntil: 'load' });
  await page.waitForFunction('window.__panelReady === true && !!window.MapPanel', null, { timeout: 20000 });
  await mountPanel(page, { newRoute: true, waypoints: [] });
  await page.waitForFunction(`document.querySelectorAll('#mp-poi-list .mp-poi').length === 3`);
  await page.waitForFunction('window.mapLeaflet.mapInstance && window.mapLeaflet.mapInstance._mpPoiGroup');
  st = await page.evaluate(poiState);
  check(st.globalRows === 3, 'the library comes back after a reload', JSON.stringify(st.rowNames));
  check(st.markerCount === 3, '...with its pins', String(st.markerCount));

  console.log('\n[F2] the sidebar tab is remembered across the reload');
  // The last thing done before the reload was a POI action, which lands on the
  // POIs tab — so the freshly loaded panel must open there WITHOUT a click.
  const restored = await page.evaluate(() => ({
    poisActive: /\bactive\b/.test(document.querySelector('#mp-tab-pois').className),
    stopsActive: /\bactive\b/.test(document.querySelector('#mp-tab-stops').className),
    poisShown: document.querySelector('#mp-tabpanel-pois').hidden === false,
    stopsHidden: document.querySelector('#mp-tabpanel-stops').hidden === true,
    stored: localStorage.getItem('tripdialed.storage.v1.td_map_sidebar_tab'),
    legacy: localStorage.getItem('td_map_sidebar_tab'),
  }));
  check(restored.poisActive && !restored.stopsActive && restored.poisShown && restored.stopsHidden,
    'a fresh page load lands on the tab the user last used', JSON.stringify(restored));
  check(restored.stored === '"pois"', '...because it was written under the versioned key', String(restored.stored));
  check(restored.legacy === null, '...and not as a bare localStorage key', String(restored.legacy));

  console.log('\n[G] rename a saved POI (real mouse, persists through the store)');
  await showPoisTab(page);
  const before = await page.evaluate(() => window.__server.calls.filter(c => c[0] === 'updatePoi').length);
  await page.dblclick('#mp-poi-list .mp-poi.is-global .mp-poi-name');
  const inputCount = await page.evaluate(() => document.querySelectorAll('#mp-poi-list .mp-wp-name-input').length);
  check(inputCount === 1, 'double-clicking the name opens an inline input', String(inputCount));
  await page.fill('#mp-poi-list .mp-wp-name-input', 'Spring — dry in August');
  await page.keyboard.press('Enter');
  await page.waitForFunction(`[...document.querySelectorAll('#mp-poi-list .mp-poi-name')].some(n => n.textContent === 'Spring — dry in August')`);
  const updates = await page.evaluate(() => window.__server.calls.filter(c => c[0] === 'updatePoi'));
  check(updates.length === before + 1 && updates[updates.length - 1][1] === 'p-1'
    && updates[updates.length - 1][2].name === 'Spring — dry in August',
    'the rename was written through the store to the server', JSON.stringify(updates[updates.length - 1]));
  const persistedName = await page.evaluate(() => JSON.parse(localStorage.getItem('__fake_poi_db')).filter(p => p.id === 'p-1')[0].name);
  check(persistedName === 'Spring — dry in August', '...and the server has it', persistedName);

  console.log('\n[H] delete a saved POI (real mouse)');
  await showPoisTab(page);
  const rowsBefore = await page.evaluate(() => document.querySelectorAll('#mp-poi-list .mp-poi').length);
  await page.click('#mp-poi-list .mp-poi.is-global[data-poi-id="p-2"] .mp-poi-delete-btn');
  await page.waitForFunction(`document.querySelectorAll('#mp-poi-list .mp-poi').length === ${rowsBefore - 1}`);
  st = await page.evaluate(poiState);
  check(st.rowIds.indexOf('p-2') === -1 && st.count === '2', 'the row is gone', JSON.stringify(st.rowIds));
  check(st.markerCount === 2, '...and so is its pin', String(st.markerCount));
  const dels = await page.evaluate(() => window.__server.calls.filter(c => c[0] === 'deletePoi').map(c => c[1]));
  check(dels.length === 1 && dels[0] === 'p-2', '...and the server was told (by id)', JSON.stringify(dels));

  console.log('\n[I] offline: the POI still lands locally, then syncs when back online');
  await showPoisTab(page);
  await page.evaluate(() => { window.__server.offline = true; });
  await page.evaluate(() => window.MapPanel.setPendingWaypoint(41.9, -4.9));
  await page.click('#mp-add-poi-btn');
  await page.waitForFunction(`document.querySelectorAll('#mp-poi-list .mp-poi').length === 3`);
  let offlinePois = await page.evaluate(() => JSON.parse(localStorage.getItem('__fake_poi_db')).length);
  check(offlinePois === 2, 'the server did NOT get it while offline', String(offlinePois));
  await page.evaluate(() => {
    window.__server.offline = false;
    window.__connSubs.forEach(fn => fn({ online: true }));
  });
  await page.waitForFunction(() => JSON.parse(localStorage.getItem('__fake_poi_db')).length === 3, null, { timeout: 5000 });
  const synced = await page.evaluate(() => JSON.parse(localStorage.getItem('__fake_poi_db')).filter(p => p.lat === 41.9).length);
  check(synced === 1, 'coming back online replays the queued POI exactly once');

  console.log('\n[J] the map context menu on a POI reaches the library');
  // Fires the marker's own contextmenu, then drives the EXACT public call
  // MapView's menu dispatches (window.MapPanel.<action>(window._mpCtxWpIdx)).
  const openMenuOnPoi = (id) => `(${(function (poiId) {
    var layer = window.mapLeaflet.mapInstance._mpPoiGroup.getLayers().filter(function (l) { return l._mpPoiId === poiId; })[0];
    layer.fire('contextmenu', { latlng: L.latLng(layer.getLatLng()) });
  }).toString()})(${JSON.stringify(id)})`;

  await page.evaluate(openMenuOnPoi('p-1'));
  const menu = await page.evaluate(() => {
    const pop = document.getElementById('map-ctx-popover');
    return {
      hidden: pop.classList.contains('hidden'),
      header: document.getElementById('map-ctx-coords').textContent,
      addHidden: pop.querySelector('[data-ctx-action="add-waypoint"]').style.display === 'none',
      delVisible: pop.querySelector('[data-ctx-action="delete-waypoint"]').style.display !== 'none',
      idx: window._mpCtxWpIdx,
    };
  });
  check(menu.hidden === false && menu.addHidden === true && menu.delVisible,
    'right-clicking a POI opens the shared menu', JSON.stringify(menu));
  check(menu.header === 'Spring — dry in August', '...headed by the POI name', menu.header);
  check(menu.idx === -1, '...addressed with the POI sentinel', String(menu.idx));

  // "Edit type" — the icon grid, then a real choice, persisted via the store.
  const picker = await page.evaluate(() => {
    const ok = window.MapPanel.editWaypointType(window._mpCtxWpIdx);
    const sub = document.querySelector('#map-ctx-popover .mp-wp-type-submenu');
    return { ok: ok, hasSub: !!sub, opts: sub ? sub.querySelectorAll('.mp-wp-type-opt').length : 0 };
  });
  check(picker.ok === true && picker.hasSub, 'Edit type opens the point-type picker on the POI', JSON.stringify(picker));
  check(picker.opts > 2, '...with the real icon grid (the catalog resolved)', String(picker.opts));
  await page.evaluate(() => {
    document.querySelector('#map-ctx-popover .mp-wp-type-opt[data-point-type-key="water"]').click();
  });
  await page.waitForFunction("JSON.parse(localStorage.getItem('__fake_poi_db')).filter(function (p) { return p.id === 'p-1'; })[0].pointType === 'water'");
  const typedPoi = await page.evaluate("JSON.parse(localStorage.getItem('__fake_poi_db')).filter(function (p) { return p.id === 'p-1'; })[0]");
  check(typedPoi.pointType === 'water', '...and choosing Water persists the type on the saved POI', String(typedPoi.pointType));

  // "Delete Waypoint" — the same dispatch, so the library row + pin go too.
  await page.evaluate(openMenuOnPoi('p-1'));
  await page.evaluate('window.MapPanel.removeWaypoint(window._mpCtxWpIdx)');
  await page.waitForFunction("JSON.parse(localStorage.getItem('__fake_poi_db')).filter(function (p) { return p.id === 'p-1'; }).length === 0");
  const afterMenu = await page.evaluate(() => ({
    server: JSON.parse(localStorage.getItem('__fake_poi_db')).map((p) => p.id),
    rows: Array.from(document.querySelectorAll('#mp-poi-list .mp-poi')).map((r) => r.getAttribute('data-poi-id')),
    pins: window.mapLeaflet.mapInstance._mpPoiGroup
      ? window.mapLeaflet.mapInstance._mpPoiGroup.getLayers().map((l) => l._mpPoiId) : [],
  }));
  check(afterMenu.server.indexOf('p-1') === -1 && afterMenu.rows.indexOf('p-1') === -1 && afterMenu.pins.indexOf('p-1') === -1,
    'the menu\u2019s Delete removes that POI from the library (server + row + pin)', JSON.stringify(afterMenu));

  const jsErrors = errors.filter((e) => !/Failed to load resource/.test(e));
  check(jsErrors.length === 0, 'no JS errors during the whole run', jsErrors.slice(0, 4).join(' | '));
  if (notFound.length) console.log('  (404 assets, not app code: ' + notFound.slice(0, 3).join(' · ') + ')');

  const failed = results.filter(r => !r.ok);
  console.log('\n' + (results.length - failed.length) + '/' + results.length + ' checks passed');
  if (failed.length) console.log('FAILED: ' + failed.map(f => f.label).join(' · '));

  await browser.close();
  server.close();
  process.exit(failed.length ? 1 : 0);
})().catch((err) => { console.error('harness crashed:', err && err.stack || err); process.exit(1); });
