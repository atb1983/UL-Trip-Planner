#!/usr/bin/env node
'use strict';
/**
 * .freebuff/poi-demo.cjs — local scratch server for the global POI library demo.
 *
 * Serves the REAL panel module (src/panels/MapPanel.mjs), the REAL store
 * (src/services/PoiStore.mjs) and REAL Leaflet against a fake server whose POI
 * collection lives in localStorage — so the browser demo behaves like the app
 * (add a POI, discard the route, start a new one, reload) without a database.
 *
 *   node .freebuff/poi-demo.cjs [port]
 *
 * Local scratch artifact (gitignored). The assertions live in poi-e2e.cjs.
 */
const fs = require('fs');
const path = require('path');
const http = require('http');

const ROOT = path.resolve(__dirname, '..');
const PORT = Number(process.argv[2] || 41781);

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
};

function resolveFile(urlPath) {
  const clean = decodeURIComponent(urlPath.split('?')[0]);
  const candidates = [];
  if (clean.startsWith('/js/')) {
    // SOURCE first: the demo drives the working tree, and public/ can be stale.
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

const PAGE = `<!doctype html>
<html><head><meta charset="utf-8"><title>Global POI library — demo</title>
<link rel="stylesheet" href="/vendor/leaflet/leaflet.css">
<style>${PANEL_CSS}</style>
<style>
  html,body{margin:0;height:100%;font:13px/1.4 Inter,system-ui,sans-serif}
  body{display:flex;flex-direction:column}
  #demo-bar{display:flex;gap:10px;align-items:center;padding:8px 12px;background:#111827;color:#e5e7eb;flex:0 0 auto;flex-wrap:wrap}
  #demo-bar b{color:#a78bfa}
  #demo-bar button{font:inherit;padding:6px 12px;min-height:32px;border-radius:8px;border:1px solid #4b5563;background:#1f2937;color:#e5e7eb;cursor:pointer}
  #demo-bar button:hover{background:#374151}
  #host{flex:1 1 auto;min-height:0;position:relative}
  #mp-slot{position:absolute;inset:0}
</style>
</head><body>
<div id="demo-bar">
  <b>Global POI library</b>
  <span>POIs tab → tap the map, press Add POI · then press “Discard route &amp; start a new one”</span>
  <button id="demo-new-route">Discard route &amp; start a new one</button>
  <button id="demo-reset">Reset saved POIs</button>
</div>
<div id="host"><div id="mp-slot"></div></div>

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
window.__seed = function () {
  if (window.__server.load().length) return;
  window.__server.save([
    { id: 'seed-1', name: 'Water cache', lat: 40.30, lon: -3.30, pointType: 'water' },
    { id: 'seed-2', name: 'Camp', lat: 40.45, lon: -3.45 },
  ]);
};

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
    return Promise.resolve({ success: at !== -1 });
  }
  if (method === 'deletePoi') {
    window.__server.save(list.filter(function (x) { return x.id !== args[0]; }));
    return Promise.resolve({ success: true });
  }
  return Promise.resolve({});
} };

/* The REAL versioned storage helper is imported by the module block below
   (window.TripDialedStorage) — the panel and the POI store both go through it. */
window.__userIdentity = { id: 'demo-user' };
window.ConnectionMonitor = { subscribe: function () { return function () {}; } };
window.globalShowToast = function (msg) {
  const el = document.createElement('div');
  el.textContent = msg;
  el.style.cssText = 'position:fixed;left:16px;bottom:16px;background:#111827;color:#fff;padding:8px 12px;border-radius:8px;z-index:9999;font:12px Inter,sans-serif';
  document.body.appendChild(el);
  setTimeout(function () { el.remove(); }, 2200);
};

/* Real Leaflet map, booted through the same seam the panel uses. */
window.mapLeaflet.bootInlineMap = function (opts) {
  const host = opts.container || document.getElementById('map-inline-container');
  if (!host) return null;
  const map = L.map(host, { zoomControl: true, attributionControl: false }).setView([40.4, -3.4], 12);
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

/* Demo controls: drive the SAME mount() the app's drill-ins use. */
window.__demoMount = function (props) {
  const slot = document.getElementById('mp-slot');
  window.MapPanel.unmount();
  window.MapPanel.mount(slot, props);
};
window.__demoNewRoute = function () { window.__demoMount({ newRoute: true, waypoints: [] }); };
</script>
<script type="module">
  await import('/js/route-ui-helpers.mjs');
  await import('/js/trip-dialed-storage.mjs');
  await import('/js/panels/MapPanel.mjs');
  window.__seed();
  window.__demoMount({ newRoute: true, waypoints: [
    { lat: 40.10, lon: -3.20, name: 'Start', type: 'origin' },
    { lat: 40.60, lon: -3.60, name: 'Destination', type: 'dest' },
  ] });
  document.getElementById('demo-new-route').addEventListener('click', function () { window.__demoNewRoute(); });
  document.getElementById('demo-reset').addEventListener('click', function () {
    localStorage.removeItem('__fake_poi_db');
    localStorage.removeItem('tripdialed.storage.v1.td_poi_places');
    localStorage.removeItem('td_poi_places');
    location.reload();
  });
  window.__demoReady = true;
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

server.listen(PORT, '127.0.0.1', () => {
  console.log('POI demo → http://127.0.0.1:' + PORT + '/');
});
