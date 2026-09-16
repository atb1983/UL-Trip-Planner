'use strict';
/**
 * tmp-map-pois-toggle-persist.cjs — real-browser proof for the persisted POI
 * Show/Hide switch.
 *
 * User request: persist the Map markers (POIs) toggle the same way as the
 * sidebar and step-markers preferences — one storage key, fail-safe read.
 *
 * Uses the REAL `js/trip-dialed-storage.mjs` (not a stub), so the assertions can
 * look at localStorage itself: the namespaced key is written, no bare legacy key
 * is created, mounting writes nothing, and a RELOAD (a real page navigation,
 * i.e. a genuine "next session") paints the remembered state on the first frame.
 * Fail-safe is proven by planting values the reader must refuse.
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

const PAGE = `<!doctype html>
<html><head><meta charset="utf-8">
<link rel="stylesheet" href="/vendor/leaflet/leaflet.css">
<style>${PANEL_CSS}</style>
<style>html,body{margin:0;height:100%}#host{position:absolute;inset:0;width:360px}</style>
</head><body>
<div id="host"></div>
<script src="/vendor/leaflet/leaflet.js"></script>
<script src="/js/components/mapLeaflet.js"></script>
<script>
/* A POI collection that survives the reload for real (localStorage). */
window.__server = {
  load: function () { try { return JSON.parse(localStorage.getItem('__fake_poi_db') || '[]'); } catch (e) { return []; } },
  save: function (list) { localStorage.setItem('__fake_poi_db', JSON.stringify(list)); },
};
window.API = { rpc: function (method) {
  const args = Array.prototype.slice.call(arguments, 1);
  const list = window.__server.load();
  if (method === 'listPois') return Promise.resolve({ success: true, count: list.length, pois: list });
  if (method === 'addPoi') { list.push(args[0]); window.__server.save(list); return Promise.resolve({ success: true, poi: args[0] }); }
  return Promise.resolve({});
} };
window.__userIdentity = { id: 'u-persist' };
window.globalShowToast = function () {};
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
window.mapLeaflet.clearRouteOverlays = function () {};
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
      if (req.url === '/__poipersist.html' || req.url === '/') {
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
  results.push({ ok: !!label, label, pass: !!ok });
  console.log((ok ? '  ok   ' : '  FAIL ') + label + (ok || detail === undefined ? '' : '  → ' + detail));
}

const SEED = [
  { id: 'p-1', name: 'Sierra spring', lat: 40.31, lon: -3.31, pointType: 'water' },
  { id: 'p-2', name: 'Ridge camp', lat: 40.32, lon: -3.32, pointType: 'camp' },
];
const ROUTE = [
  { lat: 40.0, lon: -3.0, name: 'Start', type: 'origin' },
  { lat: 40.2, lon: -3.2, name: 'End', type: 'dest' },
];

const NS_KEY = 'tripdialed.storage.v1.td_map_pois_visible';
const FLAT_KEY = 'td_map_pois_visible';

/** The chip's painted state, the list's visibility, the search box, and how many
 *  markers the REAL Leaflet layers hold. */
function readState() {
  return `(function () {
    var chip = document.getElementById('mp-toggle-pois');
    var list = document.getElementById('mp-poi-list');
    var searchWrap = document.getElementById('mp-poi-search-wrap');
    var chips = document.getElementById('mp-poi-filters');
    var mi = window.mapLeaflet && window.mapLeaflet.mapInstance;
    var note = document.getElementById('mp-poi-hidden-note');
    var noteBtn = document.getElementById('mp-poi-hidden-show');
    var noteStatus = document.getElementById('mp-poi-hidden-status');
    var addBtn = document.getElementById('mp-add-poi-btn');
    function rectOf(el) { return el ? el.getBoundingClientRect() : null; }
    function rect(corner, el) { var r = rectOf(el); return r ? Math.round(r[corner]) : null; }
    // Escapes are avoided here on purpose: this code is emitted through a
    // template literal, and a whitespace-escape the template eats turns into a
    // plain "s" class — which quietly deleted every letter "s" from the copy it
    // was reading while every assertion around it still looked plausible.
    function txt(el) {
      if (!el) return null;
      return String(el.textContent || '')
        .split(String.fromCharCode(10)).join(' ')
        .split(String.fromCharCode(9)).join(' ')
        .trim().replace(/ +/g, ' ');
    }
    function count(key, idKey) {
      var g = mi && mi[key];
      if (!g || typeof g.getLayers !== 'function') return 0;
      var n = 0;
      g.getLayers().forEach(function (l) { if (idKey ? l[idKey] : true) n++; });
      return n;
    }
    return {
      pressed: chip ? chip.getAttribute('aria-pressed') : null,
      chipClass: chip ? chip.className : null,
      chipText: chip ? String(chip.textContent).trim() : null,
      chipI18n: chip ? chip.getAttribute('data-i18n') : null,
      listDisplay: list ? (list.style.display || '') : null,
      searchHidden: searchWrap ? !!searchWrap.hidden : null,
      chipsHidden: chips ? !!chips.hidden : null,
      // The remembered-off explainer: is it there, is it where the rows would
      // be, what does it say, and can it be pressed on a phone.
      noteHidden: note ? !!note.hidden : null,
      noteInPoiPanel: !!(note && note.closest && note.closest('#mp-tabpanel-pois')),
      noteTitle: txt(document.querySelector('.mp-poi-hidden-title')),
      noteDesc: txt(document.querySelector('.mp-poi-hidden-desc')),
      noteBtnText: txt(noteBtn),
      noteBtnHeight: rect('height', noteBtn),
      noteTop: rect('top', note),
      noteBottom: rect('bottom', note),
      toggleRowBottom: rect('bottom', document.querySelector('.mp-toggle-row')),
      addBtnTop: rect('top', addBtn),
      noteStatus: noteStatus ? String(noteStatus.textContent || '').trim() : null,
      // Rendering health: the note fits its column, its copy is not clipped, and
      // it does not push the panel into a horizontal scroll.
      noteWidth: note ? Math.round(note.getBoundingClientRect().width) : null,
      noteClipped: (function () {
        var d = document.querySelector('.mp-poi-hidden-desc');
        if (!d) return null;
        return d.scrollHeight > d.clientHeight + 1 || d.scrollWidth > d.clientWidth + 1;
      })(),
      panelOverflow: (function () {
        var p = document.getElementById('mp-tabpanel-pois');
        return p ? p.scrollWidth - p.clientWidth : null;
      })(),
      poiCountBadge: txt(document.getElementById('mp-pois-count')),
      focusId: document.activeElement && document.activeElement !== document.body
        ? (document.activeElement.id || document.activeElement.className || document.activeElement.tagName) : null,
      firstRowName: txt(document.querySelector('#mp-poi-list .mp-poi .mp-poi-name')),
      poiPins: count('_mpPoiGroup', '_mpPoiId'),
      routeMarkers: count('_mpWpGroup'),
      ns: localStorage.getItem(${JSON.stringify(NS_KEY)}),
      flat: localStorage.getItem(${JSON.stringify(FLAT_KEY)}),
      collapsedKey: localStorage.getItem('tripdialed.storage.v1.td_map_sidebar_collapsed'),
      stepKey: localStorage.getItem('tripdialed.storage.v1.td_map_step_markers'),
      // Every key the versioned helper actually holds (the namespace check).
      keys: Object.keys(localStorage).filter(function (k) { return k.indexOf('tripdialed.storage.v1.') === 0; }).sort(),
      // Every VISIBILITY key in the whole store. The toggle must own exactly
      // one, whatever else the app caches (the tab, the POI list itself…).
      visibilityKeys: Object.keys(localStorage).filter(function (k) { return /visible|hidden/i.test(k); }).sort(),
    };
  })()`;
}

async function boot(page) {
  await page.waitForFunction('window.__panelReady === true && !!window.MapPanel', null, { timeout: 20000 });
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
  await page.waitForTimeout(150);
}

(async () => {
  const { server, port } = await startServer();
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1000, height: 900 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  const url = `http://127.0.0.1:${port}/__poipersist.html`;

  await page.goto(url, { waitUntil: 'load' });
  await page.evaluate((seed) => window.__server.save(seed), SEED);
  await boot(page);

  console.log('\n[A] First session: nothing stored, everything visible');
  let s = await page.evaluate(readState());
  check(s.pressed === 'true' && /\bon\b/.test(s.chipClass) && s.chipText === 'Show'
    && s.chipI18n === 'panel.map.show',
    'the switch opens ON with the Show label', JSON.stringify([s.pressed, s.chipText, s.chipI18n]));
  check(s.listDisplay === '' && s.searchHidden === false && s.chipsHidden === false,
    '...the list, the search box and the type chips are all shown',
    JSON.stringify([s.listDisplay, s.searchHidden, s.chipsHidden]));
  check(s.poiPins === 2 && s.routeMarkers === 2,
    '...and both POI pins plus the route markers are on the map',
    JSON.stringify([s.poiPins, s.routeMarkers]));
  check(s.ns === null && s.flat === null,
    'mounting wrote NOTHING (a preference is only stored when the user chooses one)',
    JSON.stringify([s.ns, s.flat]));

  console.log('\n[B] Pressing it writes ONE namespaced key');
  await page.click('#mp-toggle-pois');
  await page.waitForTimeout(250);
  s = await page.evaluate(readState());
  check(s.ns === 'false', 'the press stores `false` under the versioned key', String(s.ns));
  check(s.flat === null, '...and NOT under a bare legacy key', String(s.flat));
  check(s.pressed === 'false' && s.chipText === 'Hide' && s.chipI18n === 'panel.map.hide',
    '...while the chip flips to Hide with its i18n key', JSON.stringify([s.pressed, s.chipText, s.chipI18n]));
  check(s.poiPins === 0 && s.routeMarkers === 2,
    '...the POI pins come off the map and the route stops stay',
    JSON.stringify([s.poiPins, s.routeMarkers]));
  check(s.listDisplay === 'none' && s.searchHidden === true && s.chipsHidden === true,
    '...and the list / search box / type chips go with them',
    JSON.stringify([s.listDisplay, s.searchHidden, s.chipsHidden]));
  check(s.collapsedKey === null && s.stepKey === null,
    'the other preferences are untouched (one key per preference, no cross-talk)',
    JSON.stringify([s.collapsedKey, s.stepKey]));
  check(s.visibilityKeys.length === 1 && s.visibilityKeys[0] === NS_KEY,
    '...and it is the ONLY visibility key in the store (one preference, one key)',
    JSON.stringify(s.visibilityKeys));

  console.log('\n[C] A reload is the next session (first frame, no flash)');
  await page.reload({ waitUntil: 'load' });
  await boot(page);
  s = await page.evaluate(readState());
  check(s.pressed === 'false' && s.chipText === 'Hide' && s.chipI18n === 'panel.map.hide',
    'the remembered OFF is what the page paints', JSON.stringify([s.pressed, s.chipText]));
  check(s.listDisplay === 'none' && s.searchHidden === true,
    '...with the list already hidden (no flash of the wrong state)',
    JSON.stringify([s.listDisplay, s.searchHidden]));
  check(s.poiPins === 0 && s.routeMarkers === 2,
    '...and the pins stayed off through the reload', JSON.stringify([s.poiPins, s.routeMarkers]));
  check(s.ns === 'false', '...without the mount rewriting the stored value', String(s.ns));

  console.log('\n[D] Turning them back on is remembered too (the round trip)');
  await page.click('#mp-toggle-pois');
  await page.waitForTimeout(250);
  s = await page.evaluate(readState());
  check(s.ns === 'true' && s.poiPins === 2 && s.listDisplay === '',
    'pressing again stores `true` and restores the pins',
    JSON.stringify([s.ns, s.poiPins, s.listDisplay]));
  await page.reload({ waitUntil: 'load' });
  await boot(page);
  s = await page.evaluate(readState());
  check(s.pressed === 'true' && s.poiPins === 2 && s.ns === 'true',
    '...and the next session opens ON', JSON.stringify([s.pressed, s.poiPins, s.ns]));

  console.log('\n[E] Fail-SAFE: only a literal `false` may hide the user\u2019s places');
  const BAD = ['"false"', '0', '1', '""', '{}', 'null', '"yes"', '[]'];
  for (const raw of BAD) {
    await page.evaluate((v) => localStorage.setItem('tripdialed.storage.v1.td_map_pois_visible', v), raw);
    await page.reload({ waitUntil: 'load' });
    await boot(page);
    s = await page.evaluate(readState());
    check(s.pressed === 'true' && s.poiPins === 2 && s.listDisplay === '',
      'a stored ' + raw + ' still SHOWS the POIs (never hides them by accident)',
      JSON.stringify([s.pressed, s.poiPins, s.listDisplay]));
  }
  // ...and the one value that may: the literal false.
  await page.evaluate(() => localStorage.setItem('tripdialed.storage.v1.td_map_pois_visible', 'false'));
  await page.reload({ waitUntil: 'load' });
  await boot(page);
  s = await page.evaluate(readState());
  check(s.pressed === 'false' && s.poiPins === 0,
    '...while the literal `false` does hide them (the user\u2019s own choice is honoured)',
    JSON.stringify([s.pressed, s.poiPins]));

  console.log('\n[G] The remembered switch EXPLAINS the empty tab — and leads back');
  // User request: "Make the remembered POI switch discoverable to the user who
  // hid it and forgot, so an empty-looking POI tab explains itself." Planted OFF,
  // so the reload below is a genuine next session.
  await page.evaluate(() => localStorage.setItem('tripdialed.storage.v1.td_map_pois_visible', 'false'));
  await page.reload({ waitUntil: 'load' });
  await boot(page);
  s = await page.evaluate(readState());
  check(s.noteHidden === false, 'a remembered OFF puts the explainer on screen on the first frame',
    JSON.stringify([s.noteHidden, s.pressed]));
  check(s.noteInPoiPanel === true, '...inside the POI tab panel it is explaining',
    String(s.noteInPoiPanel));
  check(s.noteTitle === 'Map markers are off', '...naming the switch that did it', String(s.noteTitle));
  check(/remembered on this device/i.test(String(s.noteDesc)),
    '...and saying WHY it is still off (the choice is remembered, not a glitch)', String(s.noteDesc));
  check(String(s.noteDesc).indexOf('Map markers') !== -1,
    '...pointing at the control the user has to press', String(s.noteDesc));
  check(s.noteBtnText === 'Show my places', '...with one press that brings them back', String(s.noteBtnText));
  check(s.noteStatus === 'Map markers are off',
    'the state is announced in the live region too (not just drawn)', String(s.noteStatus));
  check(s.noteBtnHeight >= 44,
    'its action is a real touch target on a phone', String(s.noteBtnHeight));
  check(s.noteTop > s.toggleRowBottom - 1 && s.noteBottom < s.addBtnTop + 1,
    'it stands exactly where the hidden rows would be (below the switch, above Add POI)',
    JSON.stringify([s.noteTop, s.toggleRowBottom, s.noteBottom, s.addBtnTop]));
  check(s.poiCountBadge === '2',
    '...while the tab badge still counts the places (the tab never looks empty)',
    String(s.poiCountBadge));
  check(s.noteWidth > 200 && s.noteWidth < 340,
    '...sized to its column (a real block, not a sliver)', String(s.noteWidth));
  check(s.noteClipped === false && s.panelOverflow !== null && s.panelOverflow <= 1,
    '...with its copy fully visible and no horizontal overflow in the tab',
    JSON.stringify([s.noteClipped, s.panelOverflow]));
  await page.screenshot({ path: path.join(ROOT, '.freebuff/map-pois-hidden-note.png') });

  await page.click('#mp-poi-hidden-show');
  await page.waitForTimeout(250);
  s = await page.evaluate(readState());
  check(s.noteHidden === true, 'pressing it takes the explainer down', String(s.noteHidden));
  check(s.listDisplay === '' && s.poiPins === 2 && s.searchHidden === false,
    '...and the rows, the pins and the search box come back',
    JSON.stringify([s.listDisplay, s.poiPins, s.searchHidden]));
  check(s.pressed === 'true', '...through the SAME state the chip owns (one state, two entry points)',
    String(s.pressed));
  check(s.ns === 'true', '...and the choice is remembered under the one key', String(s.ns));
  check(/mp-poi/.test(String(s.focusId || '')),
    'focus lands on what came back, not on <body>', String(s.focusId));
  check(s.firstRowName === 'Sierra spring', '...which is the first restored row', String(s.firstRowName));

  // And the way back out: the chip hides them again, and the explainer returns
  // without a reload (the two entry points stay in step both directions).
  await page.click('#mp-toggle-pois');
  await page.waitForTimeout(250);
  s = await page.evaluate(readState());
  check(s.noteHidden === false && s.poiPins === 0 && s.ns === 'false',
    'hiding them again brings the explainer straight back — no reload needed',
    JSON.stringify([s.noteHidden, s.poiPins, s.ns]));

  console.log('\n[F] A malformed store cannot break the map');
  await page.evaluate(() => {
    localStorage.setItem('tripdialed.storage.v1.td_map_pois_visible', 'not json at all');
    localStorage.setItem('tripdialed.storage.v1.td_map_sidebar_collapsed', '{oops');
    localStorage.setItem('tripdialed.storage.v1.td_map_step_markers', 'nope');
  });
  await page.reload({ waitUntil: 'load' });
  await boot(page);
  s = await page.evaluate(readState());
  check(s.pressed === 'true' && s.poiPins === 2 && s.routeMarkers === 2,
    'garbage in the store leaves the map fully usable (POIs shown, route intact)',
    JSON.stringify([s.pressed, s.poiPins, s.routeMarkers]));
  check(errors.length === 0, 'no page errors during the whole run', JSON.stringify(errors.slice(0, 3)));
  // The malformed-store block above leaves the POIs SHOWN, so this shot is the
  // ordinary state; the explainer's own shot is taken in [G].
  await page.screenshot({ path: path.join(ROOT, '.freebuff/map-pois-toggle-persist.png') });

  await browser.close();
  server.close();

  const failed = results.filter((r) => !r.pass);
  console.log(`\n${results.length - failed.length}/${results.length} passed`);
  if (failed.length) {
    console.log('FAILURES:');
    failed.forEach((f) => console.log('  - ' + f.label));
    process.exit(1);
  }
})().catch((e) => { console.error(e); process.exit(1); });
