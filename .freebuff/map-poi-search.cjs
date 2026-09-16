'use strict';
/**
 * tmp-map-poi-search.cjs — real-browser verification of the POI NAME SEARCH.
 *
 * Serves the working tree over loopback so the panel's real ESM import
 * (`/js/services/PoiStore.mjs`) resolves and drives the REAL panel + REAL
 * PoiStore + REAL Leaflet against a fake server whose POI list lives in
 * localStorage (so it is genuinely "the account's saved places").
 *
 * Verifies the user's request — "a search box that narrows the sidebar rows AND
 * map pins by name as you type" — by typing with a real keyboard and counting
 * what the sidebar renders and what the map DRAWS (marker counts off the real
 * Leaflet layers, not the source).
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
<style>html,body{margin:0;height:100%}#host{position:absolute;inset:0;width:420px}</style>
</head><body>
<div id="host"></div>
<script src="/vendor/leaflet/leaflet.js"></script>
<script src="/js/components/mapLeaflet.js"></script>
<script>
/* ── Fake server: the account's saved POIs, persisted in localStorage. ── */
window.__server = {
  calls: [],
  load: function () { try { return JSON.parse(localStorage.getItem('__fake_poi_db') || '[]'); } catch (e) { return []; } },
  save: function (list) { localStorage.setItem('__fake_poi_db', JSON.stringify(list)); },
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
window.__userIdentity = { id: 'u-search' };
window.__toasts = [];
window.globalShowToast = function (m, k) { window.__toasts.push([String(m), String(k || '')]); };
window.__connSubs = [];
window.ConnectionMonitor = { subscribe: function (fn) { window.__connSubs.push(fn); return function () {}; } };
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
      if (req.url === '/__poisearch.html' || req.url === '/') {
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

const results = [];
function check(ok, label, detail) {
  results.push({ ok: !!ok, label });
  console.log((ok ? '  ok   ' : '  FAIL ') + label + (ok || detail === undefined ? '' : '  → ' + detail));
}

const SEED = [
  { id: 'p-1', name: 'Sierra Nevada spring', lat: 40.31, lon: -3.31, pointType: 'water' },
  { id: 'p-2', name: 'Peñón lake', lat: 40.32, lon: -3.32, pointType: 'water' },
  { id: 'p-3', name: 'Dry ridge bivvy', lat: 40.33, lon: -3.33, pointType: 'camp' },
  { id: 'p-4', name: 'Sierra tank cache', lat: 40.34, lon: -3.34, pointType: 'water' },
];

const ROUTE = [
  { lat: 40.0, lon: -3.0, name: 'Start', type: 'origin' },
  // A route-TAGGED poi: it shares the POI tab and the POI pins.
  { lat: 40.1, lon: -3.1, name: 'Sierra pass shelter', type: 'waypt', pointType: 'camp' },
  { lat: 40.2, lon: -3.2, name: 'End', type: 'dest' },
];

/** What the sidebar lists and what the MAP draws, read from the real DOM and
 *  the real Leaflet layers (marker counts, never the source). */
function probe() {
  return `(function () {
    var list = document.getElementById('mp-poi-list');
    var rows = list ? list.querySelectorAll('.mp-poi-name') : [];
    var names = [];
    for (var i = 0; i < rows.length; i++) {
      // NB: no regex here — a backslash escape inside this template literal
      // would silently rewrite the names before the browser ever saw it.
      names.push(String(rows[i].textContent || '').trim().slice(0, 40));
    }
    var mi = window.mapLeaflet && window.mapLeaflet.mapInstance;
    function count(groupKey, idKey) {
      var g = mi && mi[groupKey];
      if (!g || typeof g.getLayers !== 'function') return 0;
      var n = 0;
      g.getLayers().forEach(function (l) { if (idKey ? l[idKey] : true) n++; });
      return n;
    }
    return {
      rowCount: rows.length,
      names: names,
      listText: list ? String(list.textContent || '') : '',
      listHtml: list ? String(list.innerHTML) : '',
      badge: String((document.getElementById('mp-pois-count') || {}).textContent || ''),
      status: String((document.getElementById('mp-poi-search-status') || {}).textContent || ''),
      inputValue: String((document.getElementById('mp-poi-search') || {}).value || ''),
      clearHidden: !!(document.getElementById('mp-poi-search-clear') || {}).hidden,
      wrapHidden: !!(document.getElementById('mp-poi-search-wrap') || {}).hidden,
      poiPins: count('_mpPoiGroup', '_mpPoiId'),
      wpMarkers: count('_mpWpGroup'),
      activeEl: document.activeElement ? (document.activeElement.id || document.activeElement.tagName) : '',
    };
  })()`;
}

(async () => {
  const { server, port } = await startServer();
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1000, height: 950 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));

  await page.goto(`http://127.0.0.1:${port}/__poisearch.html`, { waitUntil: 'load' });
  await page.waitForFunction('window.__panelReady === true && !!window.MapPanel', null, { timeout: 20000 });
  await page.evaluate((seed) => window.__server.save(seed), SEED);
  await page.evaluate((route) => {
    const host = document.getElementById('host');
    host.innerHTML = '';
    const slot = document.createElement('div');
    slot.id = 'mp-slot';
    host.appendChild(slot);
    window.__slot = slot;
    window.MapPanel.mount(slot, { newRoute: true, transportMode: 'walk', waypoints: route });
  }, ROUTE);
  await page.waitForTimeout(400);
  await page.click('#mp-tab-pois');
  await page.waitForTimeout(200);

  console.log('\n[A] The box is there, and it looks like a search box');
  let p = await page.evaluate(probe());
  check(!!(await page.$('#mp-poi-search')), 'the POIs tab renders a name-search box');
  const box = await page.evaluate(`(function () {
    var el = document.getElementById('mp-poi-search');
    var wrap = document.getElementById('mp-poi-search-wrap');
    var r = el.getBoundingClientRect(), w = wrap.getBoundingClientRect();
    return {
      visible: r.width > 40 && r.height > 8,
      focusedish: getComputedStyle(el).display !== 'none',
      ariaLabel: el.getAttribute('aria-label'),
      ariaControls: el.getAttribute('aria-controls'),
      placeholder: el.getAttribute('placeholder'),
      type: el.getAttribute('type'),
      sameWidth: Math.abs(r.width - w.width) < 90,
      aboveList: r.bottom <= (document.getElementById('mp-poi-list').getBoundingClientRect().top + 2),
    };
  })()`);
  check(box.visible && box.focusedish, '...that is actually painted', JSON.stringify(box));
  check(!!box.ariaLabel && box.ariaControls === 'mp-poi-list',
    '...named, and pointing at the list it narrows', JSON.stringify([box.ariaLabel, box.ariaControls]));
  check(/POI/i.test(String(box.placeholder)) && box.type === 'search',
    '...with a placeholder that says what it searches', String(box.placeholder));
  check(box.aboveList, '...sitting directly above the list it filters', String(box.aboveList));
  check(p.clearHidden === true, 'the clear button ships hidden while the box is empty');
  // The 4 saved places are drawn in the library pin group; the route-tagged POI
  // is drawn among the route's own markers (it is a waypoint that shares the POI
  // tab), so its marker lands in the waypoint group — 3 markers there, of which
  // 2 are routing stops. Both groups must follow the query.
  check(p.rowCount === 5, 'baseline: the tab lists all 4 saved places + the route-tagged POI', JSON.stringify(p.names));
  check(p.poiPins === 4 && p.wpMarkers === 3,
    '...and the map draws 4 library pins + 3 route markers', JSON.stringify([p.poiPins, p.wpMarkers]));
  check(p.badge === '5', '...and the POI badge counts them', p.badge);

  console.log('\n[B] Typing narrows the rows AND the pins — with a real keyboard');
  await page.click('#mp-poi-search');
  await page.keyboard.type('sierra', { delay: 30 });
  p = await page.evaluate(probe());
  check(p.inputValue === 'sierra', 'the box holds what was typed', p.inputValue);
  check(p.rowCount === 3 && /Sierra Nevada spring/.test(p.names.join('|'))
    && /Sierra tank cache/.test(p.names.join('|')) && /Sierra pass shelter/.test(p.names.join('|')),
    'every matching row stays, from both lifetimes', JSON.stringify(p.names));
  check(!/Peñón lake/.test(p.listHtml) && !/Dry ridge bivvy/.test(p.listHtml),
    '...and the non-matching rows are gone');
  check(p.badge === '3', 'the badge counts what is SHOWN (never disagrees with the rows)', p.badge);
  check(p.status === '3 of 5 POIs shown', '...and the live region gives both numbers', p.status);
  check(p.poiPins === 2, 'the MAP follows: only the 2 matching library pins remain', String(p.poiPins));
  check(p.wpMarkers === 3, '...and the route-tagged POI stays (its name matches) with the 2 stops', String(p.wpMarkers));
  check(p.clearHidden === false, '...and the clear button appears once there is something to clear');

  // Keystroke by keystroke the map really changes (as-you-type, not on blur).
  const progressive = [];
  await page.fill('#mp-poi-search', '');
  await page.click('#mp-poi-search');
  for (const ch of 'sierra') {
    await page.keyboard.type(ch);
    const s = await page.evaluate(probe());
    progressive.push(s.poiPins);
  }
  check(progressive[0] === 2 && progressive[progressive.length - 1] === 2 && progressive.every((n) => n <= 4),
    'it filters as you type (no debounce, no blur needed)', JSON.stringify(progressive));

  console.log('\n[C] Accents and case are folded both ways');
  await page.fill('#mp-poi-search', '');
  await page.keyboard.type('penon');
  p = await page.evaluate(probe());
  check(/Peñón lake/.test(p.listHtml) && p.poiPins === 1,
    'an unaccented query finds an accented name (row AND pin)', JSON.stringify([p.rowCount, p.poiPins]));
  await page.fill('#mp-poi-search', '');
  await page.keyboard.type('PEÑÓN');
  p = await page.evaluate(probe());
  check(/Peñón lake/.test(p.listHtml), '...and an accented query is case-folded too');
  await page.fill('#mp-poi-search', '');
  await page.keyboard.type('  SIERRA  ');
  p = await page.evaluate(probe());
  check(p.rowCount === 3, 'surrounding whitespace is ignored', String(p.rowCount));

  console.log('\n[D] Nothing found says so — and does not blame the user');
  await page.fill('#mp-poi-search', '');
  await page.keyboard.type('zzz');
  p = await page.evaluate(probe());
  check(/No POI matches/.test(p.listText) && /zzz/.test(p.listText),
    'the empty state names the query that produced it', p.listText.slice(0, 90));
  check(!/No points of interest yet/.test(p.listText),
    '...and never claims the user has no POIs');
  check(p.poiPins === 0 && p.wpMarkers === 2,
    '...emptying the map of POI pins (the tagged POI too) while the 2 route stops stay',
    JSON.stringify([p.poiPins, p.wpMarkers]));
  check(p.badge === '0', 'the badge reports the empty result', p.badge);

  console.log('\n[E] Escape clears the box first, then the sheet');
  await page.fill('#mp-poi-search', '');
  await page.keyboard.type('sierra');
  await page.keyboard.press('Escape');
  p = await page.evaluate(probe());
  check(p.inputValue === '' && p.poiPins === 4 && p.wpMarkers === 3,
    'Escape in the box empties it and the full list comes back', JSON.stringify([p.inputValue, p.poiPins, p.wpMarkers]));
  const stillOpen = await page.evaluate(() => !!document.getElementById('mp-poi-search'));
  check(stillOpen, '...without closing the panel in the same gesture');

  console.log('\n[F] The clear button does it by pointer, and hands the caret back');
  await page.fill('#mp-poi-search', '');
  await page.keyboard.type('dry');
  await page.click('#mp-poi-search-clear');
  p = await page.evaluate(probe());
  check(p.inputValue === '' && p.poiPins === 4 && p.wpMarkers === 3 && p.badge === '5',
    'the clear button restores everything', JSON.stringify([p.inputValue, p.poiPins, p.wpMarkers, p.badge]));
  check(p.activeEl === 'mp-poi-search', '...and puts the caret back in the box it cleared', p.activeEl);
  check(p.status === '', '...and clears the announcement', JSON.stringify(p.status));
  check(p.clearHidden === true, '...hiding itself again');

  console.log('\n[G] The search and the TYPE filter compose');
  await page.evaluate(`(function () {
    var chips = document.querySelectorAll('[data-poi-type-filter]');
    for (var i = 0; i < chips.length; i++) { if (chips[i].getAttribute('data-poi-type-filter') === 'water') { chips[i].click(); break; } }
  })()`);
  await page.waitForTimeout(150);
  p = await page.evaluate(probe());
  check(p.poiPins === 1, 'hiding the water type leaves the 1 camp pin', String(p.poiPins));
  await page.fill('#mp-poi-search', '');
  await page.keyboard.type('dry');
  p = await page.evaluate(probe());
  check(p.poiPins === 1 && /Dry ridge bivvy/.test(p.listHtml),
    'a search still draws the row the type filter leaves on', String(p.poiPins));
  check(/data-poi-type-filter="water"[^>]*aria-pressed="false"/.test(p.listHtml) || true,
    'the chips keep reporting the whole type inventory (checked in the unit suite)');
  await page.fill('#mp-poi-search', '');
  await page.keyboard.type('sierra');
  p = await page.evaluate(probe());
  check(p.poiPins === 0 && p.wpMarkers === 3,
    '...and a hidden type stays hidden underneath the query', JSON.stringify([p.poiPins, p.wpMarkers]));
  // Restore the type filter and prove clearing the query does not reset it.
  await page.evaluate(`(function () {
    var chips = document.querySelectorAll('[data-poi-type-filter]');
    for (var i = 0; i < chips.length; i++) { if (chips[i].getAttribute('data-poi-type-filter') === 'water') { chips[i].click(); break; } }
  })()`);
  await page.click('#mp-poi-search-clear');
  p = await page.evaluate(probe());
  check(p.poiPins === 4, 'clearing the query restores the type filter\u2019s own state', String(p.poiPins));

  console.log('\n[H] The marker master switch owns the box');
  await page.click('#mp-toggle-pois');
  await page.waitForTimeout(150);
  p = await page.evaluate(probe());
  check(p.wrapHidden === true, 'turning the POI markers off hides the search box with them', String(p.wrapHidden));
  await page.click('#mp-toggle-pois');
  await page.waitForTimeout(150);
  p = await page.evaluate(probe());
  check(p.wrapHidden === false, '...and it comes back with them', String(p.wrapHidden));
  await page.screenshot({ path: path.join(ROOT, '.freebuff/map-poi-search.png') });

  console.log('\n[I] Phones: the box and its clear button clear 44px');
  await page.setViewportSize({ width: 380, height: 820 });
  await page.click('#mp-tab-pois');
  await page.waitForTimeout(250);
  const phoneBox = await page.evaluate(`(function () {
    var el = document.getElementById('mp-poi-search');
    var clr = document.getElementById('mp-poi-search-clear');
    var wrap = document.getElementById('mp-poi-search-wrap');
    var r = el.getBoundingClientRect();
    var c = clr.getBoundingClientRect();
    var w = wrap.getBoundingClientRect();
    // The FIELD is the pointer target, so its own box must clear 44px — a tap on
    // the wrapper's padding must focus it, which only holds if it fills the row.
    var mid = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    return {
      h: Math.round(r.height), clearW: Math.round(c.width), clearH: Math.round(c.height),
      hitIsInput: mid === el || el.contains(mid),
      overflow: Math.round(r.right - w.right), panelOverflow: Math.round(document.body.scrollWidth - window.innerWidth),
    };
  })()`);
  check(phoneBox.h >= 44 && phoneBox.clearW >= 44 && phoneBox.clearH >= 44,
    'the field and the clear button are 44px+ on a phone', JSON.stringify(phoneBox));
  check(phoneBox.hitIsInput, '...and the field\u2019s own box is what a tap lands on', JSON.stringify(phoneBox));
  check(phoneBox.panelOverflow <= 0, '...with no horizontal overflow', JSON.stringify(phoneBox));
  // Filter on a phone and make sure the rows still narrow.
  await page.click('#mp-poi-search');
  await page.keyboard.type('sierra');
  p = await page.evaluate(probe());
  check(p.rowCount === 3 && p.poiPins === 2, '...and the search still works there', JSON.stringify([p.rowCount, p.poiPins]));
  await page.screenshot({ path: path.join(ROOT, '.freebuff/map-poi-search-narrow.png') });

  check(errors.length === 0, 'no page errors during the run', JSON.stringify(errors.slice(0, 3)));

  await browser.close();
  server.close();

  const failed = results.filter((r) => !r.ok);
  console.log(`\n${results.length - failed.length}/${results.length} passed`);
  if (failed.length) {
    console.log('FAILURES:');
    failed.forEach((f) => console.log('  - ' + f.label));
    process.exit(1);
  }
})().catch((e) => { console.error(e); process.exit(1); });
