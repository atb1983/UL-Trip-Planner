'use strict';
/**
 * .freebuff/map-activity-gate.cjs — the Map panel's header ACTIVITY pill, as the
 * real panel renders it, with the activities-customization plugin on and off.
 *
 * User request: "do not show this if activity customization is disabled (the
 * plugin)". The pill is the one place a route's activity is CHANGED, and with
 * the plugin off the designer hides the whole What section (and the canonical
 * availability checker keeps only the hiking-family built-ins), so the map must
 * not offer a choice the app no longer models.
 *
 * Serves the working tree over loopback so the panel's real ESM imports resolve
 * and drives the REAL panel three ways: no seam (enabled default), the
 * dependency-aware `globalIsPluginEnabled` answering false, and the persisted
 * `plugin_activities` preference answering 'false' (what a user's browser
 * actually holds after toggling the plugin off). Each mount is read out of the
 * real DOM.
 *
 * Run: node .freebuff/map-activity-gate.cjs    (exit 0 = all checks pass)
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

const PAGE = `<!doctype html>
<html><head><meta charset="utf-8">
<link rel="stylesheet" href="/vendor/leaflet/leaflet.css">
<style>${PANEL_CSS}</style>
<style>html,body{margin:0;height:100%}.host{position:absolute;top:0;width:420px}</style>
</head><body>
<div class="host" id="host-a"></div>
<div class="host" id="host-b" style="left:430px"></div>
<script src="/vendor/leaflet/leaflet.js"></script>
<script src="/js/components/mapLeaflet.js"></script>
<script>
window.__userIdentity = { id: 'u-map-gate' };
window.globalShowToast = function () {};
window.ConnectionMonitor = { subscribe: function () { return function () {}; } };
window.mapLeaflet.bootInlineMap = function (opts) {
  const host = opts.container || document.getElementById('map-inline-container');
  if (!host) return null;
  const map = L.map(host, { zoomControl: false, attributionControl: false }).setView([40, -3], 10);
  window.mapLeaflet.mapInstance = map;
  setTimeout(function () { if (opts.onReady) opts.onReady(); }, 0);
  return map;
};
window.mapLeaflet.openMap = async function () { return window.mapLeaflet.mapInstance; };
window.mapLeaflet.readHomeLocation = function () { return { lat: 40, lon: -3, name: 'Home' }; };
// The basemap picker is built from the CONFIGURED tile list, so the stub has to
// carry one — an empty list renders no pill and the comparison below would be
// measuring the stub, not the gate.
window.mapLeaflet.tileOptions = function () {
  return [{ id: 'osm', label: 'Street', icon: '\uD83C\uDF0D', name: 'OpenStreetMap' }];
};
window.mapLeaflet.clearRouteOverlays = function () {};
window.mapLeaflet.clearConsumerOverlays = function () {};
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
      if (req.url === '/__mapgate.html' || req.url === '/') {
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

/** The house launch ladder: a cached Chrome-for-Testing build, else Playwright's
 *  own download, else an installed Chrome/Edge channel. */
async function launchAny() {
  const CACHED = '/Users/alex/Library/Caches/ms-playwright/chromium-1234/chrome-mac-arm64/'
    + 'Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing';
  const tries = [];
  if (fs.existsSync(CACHED)) tries.push({ executablePath: CACHED });
  tries.push({}, { channel: 'msedge' }, { channel: 'chrome' });
  let last = null;
  for (const a of tries) {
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

/** Mount the panel into a fresh slot and read the header controls out of the DOM. */
function mount(hostId, setup) {
  return `(function () {
    ${setup || ''}
    var host = document.getElementById('${hostId}');
    host.innerHTML = '';
    var slot = document.createElement('div');
    slot.id = 'slot-${hostId}';
    host.appendChild(slot);
    window.MapPanel.mount(slot, { newRoute: true, transportMode: 'walk', waypoints: [
      { lat: 40.0, lon: -3.0, name: 'Start', type: 'origin' },
      { lat: 40.2, lon: -3.2, name: 'End', type: 'dest' }
    ] });
    var q = function (sel) { return host.querySelector(sel); };
    var pill = q('#mp-activity-pill');
    var r = pill ? pill.getBoundingClientRect() : null;
    return {
      wrap: !!q('#mp-activity-wrap'),
      pill: !!pill,
      popover: !!q('#mp-activity-popover'),
      pillText: pill ? String(pill.textContent || '').trim().slice(0, 24) : null,
      painted: !!(r && r.width > 10 && r.height > 10 && getComputedStyle(pill).display !== 'none'),
      tilePill: !!q('#mp-tile-pill'),
      more: !!q('#mp-more-wrap'),
      search: !!q('#mp-search'),
      headerHtml: String((q('.mp-header-toolbar') || {}).innerHTML || '').slice(0, 200),
    };
  })()`;
}

(async () => {
  const { server, port } = await startServer();
  const browser = await launchAny();
  const page = await browser.newPage({ viewport: { width: 1100, height: 950 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  let failed = 0;

  try {
    await page.goto(`http://127.0.0.1:${port}/__mapgate.html`, { waitUntil: 'load' });
    await page.waitForFunction('window.__panelReady === true && !!window.MapPanel', null, { timeout: 20000 });

    console.log('\n[A] No seam at all — the pill is part of the map toolbar');
    const on = await page.evaluate(mount('host-a'));
    check(on.wrap && on.pill && on.popover, 'the activity wrap, pill and popover all render', JSON.stringify(on));
    check(on.painted, '...and the pill is actually painted', JSON.stringify(on.pillText));
    check(on.tilePill && on.more && on.search,
      'beside the basemap picker, the ⋮ menu and the search box',
      JSON.stringify({ tilePill: on.tilePill, more: on.more, search: on.search }));

    console.log('\n[B] The dependency-aware checker says the plugin is OFF');
    const offGlobal = await page.evaluate(mount('host-b',
      "window.globalIsPluginEnabled = function (id) { return id !== 'activities'; };"));
    check(!offGlobal.wrap && !offGlobal.pill && !offGlobal.popover,
      'no wrap, pill or popover is rendered at all', JSON.stringify(offGlobal.headerHtml));
    check(offGlobal.tilePill && offGlobal.more && offGlobal.search,
      '...while the basemap picker, ⋮ menu and search box stay (map options, not activity ones)',
      JSON.stringify({ tilePill: offGlobal.tilePill, more: offGlobal.more, search: offGlobal.search }));

    console.log('\n[C] Only the persisted preference is off (what a real browser holds)');
    const offStorage = await page.evaluate(mount('host-a',
      "delete window.globalIsPluginEnabled; try { localStorage.setItem('plugin_activities', 'false'); } catch (e) {}"));
    check(!offStorage.pill && !offStorage.wrap, 'the pill is withheld for the preference alone',
      JSON.stringify(offStorage.headerHtml));

    console.log('\n[D] The preference is back on — the control returns without a reload');
    const backOn = await page.evaluate(mount('host-a',
      "delete window.globalIsPluginEnabled; try { localStorage.setItem('plugin_activities', 'true'); } catch (e) {}"));
    check(backOn.pill && backOn.painted, 'the pill is offered again', JSON.stringify(backOn.pillText));

    console.log('\n[E] The route itself is untouched by the gate');
    const routeKept = await page.evaluate(`(function () {
      try { localStorage.setItem('plugin_activities', 'false'); } catch (e) {}
      var host = document.getElementById('host-b');
      host.innerHTML = '';
      var slot = document.createElement('div');
      host.appendChild(slot);
      window.MapPanel.mount(slot, { newRoute: true, transportMode: 'cycle', activity: 'cycling', waypoints: [
        { lat: 40.0, lon: -3.0, name: 'Start', type: 'origin' },
        { lat: 40.2, lon: -3.2, name: 'End', type: 'dest' }
      ] });
      return {
        pill: !!host.querySelector('#mp-activity-pill'),
        // The waypoints the panel was handed are still on the map (the gate
        // withholds a CHOICE, it never touches the route's data).
        wp: !!(window.mapLeaflet.mapInstance && window.mapLeaflet.mapInstance._mpWpGroup),
        more: !!host.querySelector('#mp-more-wrap'),
      };
    })()`);
    check(!routeKept.pill && routeKept.wp && routeKept.more,
      'a cycling route mounts with no pill and its waypoints intact', JSON.stringify(routeKept));

    check(errors.length === 0, 'no page errors during the run', errors.join(' | '));
  } finally {
    await browser.close();
    server.close();
  }

  failed = results.filter((r) => !r.ok).length;
  console.log('\n' + (results.length - failed) + '/' + results.length + ' checks passed');
  process.exit(failed === 0 ? 0 : 1);
})();
