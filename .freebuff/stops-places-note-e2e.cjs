'use strict';
/**
 * .freebuff/stops-places-note-e2e.cjs — real-browser verification of the Stops
 * tab's hidden-markers explainer (TODO item: "Extend the hidden-markers
 * explainer so a route whose only tagged POIs are hidden gets the same way back
 * from the Route stops tab, not just the POIs tab").
 *
 * Serves the repo over loopback (source first) so the panel's real ESM imports
 * resolve, mounts the REAL MapPanel with a places-only route, and drives the
 * visibility switch + the note's button with real mouse clicks.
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
// The panel's own stylesheet does NOT carry the global reset: `[hidden]` is
// honoured through the app's preamble (`[hidden] { display: none !important }`),
// which lives in the composed stylesheet. Injecting the panel CSS alone made a
// `hidden` note PAINT — the harness has to include the real preamble + tokens or
// it measures a page the app never paints.
const PREAMBLE_CSS = fs.readFileSync(path.join(ROOT, 'src/styles/styles/_preamble.css'), 'utf8');
const TOKENS_CSS = fs.readFileSync(path.join(ROOT, 'src/styles/styles/_tokens.css'), 'utf8');

const PAGE = `<!doctype html>
<html><head><meta charset="utf-8">
<link rel="stylesheet" href="/vendor/leaflet/leaflet.css">
<style>${PREAMBLE_CSS}</style>
<style>${TOKENS_CSS}</style>
<style>${PANEL_CSS}</style>
<style>html,body{margin:0;height:100%}#host{position:absolute;inset:0}</style>
</head><body>
<div id="host"></div>
<script src="/vendor/leaflet/leaflet.js"></script>
<script src="/js/components/mapLeaflet.js"></script>
<script>
window.API = { rpc: function (method) {
  if (method === 'listPois') return Promise.resolve({ success: true, count: 0, pois: [] });
  return Promise.resolve({ success: true });
} };
window.__userIdentity = { id: 'u-e2e' };
window.ConnectionMonitor = { subscribe: function () { return function () {}; } };
window.globalShowToast = function () {};
window.mapLeaflet.bootInlineMap = function (opts) {
  const host = (opts && opts.container) || document.getElementById('map-inline-container');
  if (!host) return null;
  const map = L.map(host, { zoomControl: false, attributionControl: false }).setView([41, -4], 9);
  window.mapLeaflet.mapInstance = map;
  setTimeout(function () { if (opts && opts.onReady) opts.onReady(); }, 0);
  return map;
};
window.mapLeaflet.openMap = async function () { return window.mapLeaflet.mapInstance; };
window.mapLeaflet.clearRouteOverlays = function () { return 0; };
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

async function launchAny() {
  const attempts = [
    { channel: 'msedge' },
    { channel: 'chrome' },
    { executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe' },
    { executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe' },
  ];
  let last = null;
  for (const a of attempts) {
    try { return await chromium.launch(Object.assign({ headless: true }, a)); }
    catch (e) { last = e; }
  }
  throw last;
}

const results = [];
function check(ok, label, detail) {
  results.push({ ok: !!ok, label });
  console.log((ok ? '  ok   ' : '  FAIL ') + label + (ok || detail === undefined ? '' : '  → ' + detail));
}

const PLACES_ONLY = [
  { lat: 41.1, lon: -4.1, name: 'Spring', pointType: 'water' },
  { lat: 41.3, lon: -4.3, name: 'Ridge camp', pointType: 'camp' },
];
const WITH_STOPS = [
  { lat: 41.1, lon: -4.1, name: 'Start' },
  { lat: 41.2, lon: -4.2, name: 'Spring', pointType: 'water' },
  { lat: 41.5, lon: -4.5, name: 'End' },
];

/** Read the whole live picture from the page. */
function readState() {
  const note = document.querySelector('#mp-stops-places-note');
  const noteBox = note ? note.getBoundingClientRect() : null;
  const status = document.querySelector('#mp-stops-places-status');
  const list = document.querySelector('#mp-poi-list');
  return {
    noteExists: !!note,
    noteHidden: note ? note.hidden === true : null,
    noteVisible: !!(note && noteBox && noteBox.height > 0 && getComputedStyle(note).display !== 'none'),
    noteDisplay: note ? getComputedStyle(note).display : null,
    noteTitle: note ? (note.querySelector('.mp-poi-hidden-title') || {}).textContent : null,
    noteDesc: note ? (note.querySelector('.mp-poi-hidden-desc') || {}).textContent : null,
    noteBtn: note ? (note.querySelector('.mp-poi-hidden-show') || {}).textContent : null,
    noteStatus: status ? status.textContent : null,
    noteBox: noteBox ? { w: Math.round(noteBox.width), h: Math.round(noteBox.height), top: Math.round(noteBox.top) } : null,
    stopsList: (() => {
      const el = document.querySelector('#mp-route-stops');
      if (!el) return null;
      return { w: Math.round(el.getBoundingClientRect().width), scrollW: el.scrollWidth, clientW: el.clientWidth };
    })(),
    stopsRows: document.querySelectorAll('#mp-route-stops .mp-stop').length,
    poiRows: document.querySelectorAll('#mp-poi-list .mp-poi').length,
    poiListDisplay: list ? list.style.display : null,
    activeTab: (document.querySelector('#mp-tab-pois').getAttribute('aria-selected') === 'true') ? 'pois' : 'stops',
    poisPanelHidden: document.querySelector('#mp-tabpanel-pois').hidden === true,
    chipPressed: document.querySelector('#mp-toggle-pois').getAttribute('aria-pressed'),
    chipLabel: document.querySelector('#mp-toggle-pois').textContent.trim(),
    poisCount: (document.querySelector('#mp-pois-count') || {}).textContent,
    stopsCount: (document.querySelector('#mp-route-stops-count') || {}).textContent,
    activeElement: document.activeElement ? (document.activeElement.id || document.activeElement.tagName) : null,
    chipBox: (() => {
      const el = document.querySelector('#mp-toggle-pois');
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return { w: Math.round(r.width), h: Math.round(r.height), top: Math.round(r.top), left: Math.round(r.left) };
    })(),
    sidebarBox: (() => {
      const el = document.querySelector('#mp-sidebar');
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return { w: Math.round(r.width), h: Math.round(r.height), top: Math.round(r.top), left: Math.round(r.left), display: getComputedStyle(el).display };
    })(),
  };
}

(async () => {
  const { server, port } = await startServer();
  const browser = await launchAny();
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  const notFound = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
  page.on('response', (r) => { if (r.status() === 404) notFound.push(r.url()); });

  await page.goto(`http://127.0.0.1:${port}/__e2e.html`, { waitUntil: 'load' });
  await page.waitForFunction('window.__panelReady === true && !!window.MapPanel', null, { timeout: 20000 });

  async function mount(waypoints) {
    await page.evaluate((wps) => {
      const host = document.getElementById('host');
      host.innerHTML = '';
      const slot = document.createElement('div');
      slot.id = 'mp-slot';
      slot.style.cssText = 'position:absolute;inset:0;display:flex;flex-direction:column';
      host.appendChild(slot);
      window.__slot = slot;
      window.MapPanel.mount(slot, { newRoute: true, waypoints: wps });
    }, waypoints);
    await page.waitForTimeout(900);
    // The panel boots the inline map on its own timer; wait for it once.
    await page.waitForFunction('!!(window.mapLeaflet && window.mapLeaflet.mapInstance)', null, { timeout: 10000 }).catch(() => {});
  }

  console.log('\n[1] a places-only route, markers ON: no note, and the Stops list is empty');
  await mount(PLACES_ONLY);
  await page.screenshot({ path: path.join(ROOT, '.freebuff/todo-stops-note-mount.png') });
  let s = await page.evaluate(readState);
  console.log('  geometry ' + JSON.stringify({ sidebar: s.sidebarBox, chip: s.chipBox }));
  const chain = await page.evaluate(() => {
    const out = [];
    let n = document.querySelector('#mp-toggle-pois');
    while (n && n !== document.body) {
      const cs = getComputedStyle(n);
      const r = n.getBoundingClientRect();
      out.push({ sel: n.id || n.className || n.tagName, disp: cs.display, vis: cs.visibility, op: cs.opacity, h: Math.round(r.height) });
      n = n.parentElement;
    }
    return out;
  });
  console.log('  chip chain ' + JSON.stringify(chain));
  check(s.noteExists && s.noteHidden === true && s.noteVisible === false,
    'the note is in the markup and stays hidden while nothing is hidden', JSON.stringify({ hidden: s.noteHidden, visible: s.noteVisible }));
  check(s.stopsRows === 0 && s.poiRows === 2,
    'every point is a PLACE: 0 route stops, 2 POI rows', JSON.stringify({ stops: s.stopsRows, pois: s.poiRows }));
  check(s.activeTab === 'stops' && s.poisPanelHidden === true,
    'the Stops tab is the one on screen (the default)', JSON.stringify({ tab: s.activeTab }));

  // The markers switch lives in the POIs tab, so hiding them is two clicks away
  // from the Stops tab — which is exactly how a user ends up on an empty Stops
  // list with the reason nowhere on screen.
  async function setMarkers(visible) {
    await page.click('#mp-tab-pois');
    await page.waitForTimeout(200);
    const pressed = await page.evaluate(() => document.querySelector('#mp-toggle-pois').getAttribute('aria-pressed'));
    if ((pressed === 'true') !== visible) { await page.click('#mp-toggle-pois'); await page.waitForTimeout(300); }
    await page.click('#mp-tab-stops');
    await page.waitForTimeout(300);
  }

  console.log('\n[2] hide the markers, come back to the Stops tab — the explainer has to be right there');
  await setMarkers(false);
  await page.waitForTimeout(300);
  s = await page.evaluate(readState);
  check(s.noteVisible === true && s.noteHidden === false,
    'the Stops tab now shows the explainer (no dead end)', JSON.stringify({ visible: s.noteVisible, display: s.noteDisplay }));
  check(String(s.noteTitle).indexOf('Map markers are off') === 0 && /saved place/i.test(String(s.noteDesc)),
    '...naming the switch and this route\u2019s own reason', JSON.stringify({ title: s.noteTitle, desc: String(s.noteDesc).slice(0, 60) }));
  check(String(s.noteBtn).indexOf('Show my places') === 0,
    '...with the same way back the POIs tab offers', JSON.stringify(s.noteBtn));
  check(s.noteStatus === 'Map markers are off',
    '...announced in the Stops tab\u2019s own live region', JSON.stringify(s.noteStatus));
  check(s.poiListDisplay === 'none' && s.chipPressed === 'false',
    'and the POIs list really is hidden with it (the note explains a real empty)', JSON.stringify({ list: s.poiListDisplay, chip: s.chipPressed }));
  check(!!s.noteBox && s.noteBox.h > 60 && s.noteBox.w > 0 && s.noteBox.w <= s.sidebarBox.w,
    'the note is a real, readable card inside the sidebar (no overflow)', JSON.stringify(s.noteBox));
  check(!!s.stopsList && s.stopsList.scrollW <= s.stopsList.clientW + 1,
    'the Stops list does not scroll sideways around it', JSON.stringify(s.stopsList));
  await page.screenshot({ path: path.join(ROOT, '.freebuff/todo-stops-note-hidden.png') });

  console.log('\n[3] press it: markers back, on the tab that holds the rows');
  await page.click('#mp-stops-places-show');
  await page.waitForTimeout(600);
  s = await page.evaluate(readState);
  check(s.noteVisible === false && s.noteHidden === true, 'the note stands down', JSON.stringify({ hidden: s.noteHidden }));
  check(s.chipPressed === 'true' && s.poiListDisplay === '',
    'the markers and the list are back (through the shared applier)', JSON.stringify({ chip: s.chipPressed, list: s.poiListDisplay }));
  check(s.activeTab === 'pois' && s.poisPanelHidden === false,
    'the user lands on the tab that holds the rows', JSON.stringify({ tab: s.activeTab, hidden: s.poisPanelHidden }));
  check(s.poiRows === 2 && s.poisCount === '2',
    '...which lists both places', JSON.stringify({ rows: s.poiRows, count: s.poisCount }));
  await page.screenshot({ path: path.join(ROOT, '.freebuff/todo-stops-note-restored.png') });

  console.log('\n[4] a route that HAS routing stops: the list speaks, the note stays out of the way');
  await mount(WITH_STOPS);
  await setMarkers(false);
  s = await page.evaluate(readState);
  check(s.stopsRows === 2 && s.noteVisible === false,
    '2 stops listed, no note', JSON.stringify({ stops: s.stopsRows, visible: s.noteVisible }));
  check(s.noteStatus === '' && s.poisCount === '1',
    '...and the live region stays silent (the tagged place is still one tab away)', JSON.stringify({ status: s.noteStatus, pois: s.poisCount }));

  const appErrors = errors.filter((e) => !/404 \(Not Found\)/.test(e));
  check(appErrors.length === 0, 'no page or console errors', appErrors.slice(0, 3).join(' | '));
  if (notFound.length) console.log('  (404s, harness assets not app code: ' + notFound.slice(0, 3).join(' · ') + ')');

  console.log('\n' + (results.length - results.filter((r) => !r.ok).length) + '/' + results.length + ' checks passed');
  if (results.some((r) => !r.ok)) {
    console.log('FAILED: ' + results.filter((r) => !r.ok).map((r) => r.label).join(' · '));
  }
  await browser.close();
  server.close();
  process.exit(results.some((r) => !r.ok) ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
