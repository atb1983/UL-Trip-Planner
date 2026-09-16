'use strict';
/**
 * map-add-idle-hint.cjs — real-browser proof of the idle add buttons' hint.
 *
 * "Give the disabled add buttons a way to explain themselves on demand": the
 * real button stays `disabled`, so the WRAPPER around it must be what answers a
 * click. Only a browser can prove that the click lands there (a `disabled`
 * control swallows its own activation, and whether a click reaches the parent is
 * engine-defined) — hence this harness: it fires real mouse clicks and real
 * keyboard input at the real panel with the shipping stylesheet.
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

/** The SHIPPING panel stylesheet: the idle pointer path is a CSS contract. */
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
window.__toasts = [];
window.globalShowToast = function (m, kind) { window.__toasts.push([String(m), String(kind || '')]); };
window.__userIdentity = { id: 'u-hint' };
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
      if (req.url === '/__addhint.html' || req.url === '/') {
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
  results.push({ ok: !!ok, label, detail });
  console.log((ok ? '  ok   ' : '  FAIL ') + label + (ok || detail === undefined ? '' : '  → ' + detail));
}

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

/** What an element under a point really is (hit-testing, not source).
 *  Returns 'self' when the target itself is hit, 'wrapper'/'inside' when the hit
 *  belongs to an ancestor container, otherwise a descriptor of what won. */
function hitTest(sel) {
  return `(function (s) {
    var el = document.querySelector(s);
    if (!el) return 'missing';
    var r = el.getBoundingClientRect();
    var hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    if (!hit) return 'nothing';
    if (hit === el) return 'self';
    if (el.contains(hit)) return 'inside';
    if (hit.contains && hit.contains(el)) return hit.id === s + '' ? 'wrapper' : 'wrapper';
    return (hit.id ? '#' + hit.id : hit.className) || hit.tagName;
  })(${JSON.stringify(sel)})`;
}

/** A REAL mouse click at the element's center. Playwright's own click refuses an
 *  element that carries `aria-disabled="true"`, but a user's pointer does not —
 *  and proving that is the point of this harness, so the click goes in by
 *  coordinates (which also exercises the hit-testing above). */
async function clickCenter(page, sel) {
  const box = await page.evaluate(`(function () {
    var el = document.querySelector(${JSON.stringify(sel)});
    if (!el) return null;
    // Scroll it into view first: with a long stop list the add button sits below
    // the fold, and a coordinate click has to land on real pixels.
    if (el.scrollIntoView) el.scrollIntoView({ block: 'center' });
    var r = el.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2, h: r.height };
  })()`);
  if (!box) throw new Error('no element for ' + sel);
  if (!box.h) throw new Error(sel + ' has no box to click');
  await page.mouse.click(box.x, box.y);
}

function wrapState(id) {
  return `(function (prefix) {
    var wrap = document.getElementById(prefix + '-wrap');
    var btn = document.getElementById(prefix + '-btn');
    if (!wrap || !btn) return null;
    return {
      idleClass: wrap.classList.contains('is-idle'),
      role: wrap.getAttribute('role'),
      tabindex: wrap.getAttribute('tabindex'),
      ariaDisabled: wrap.getAttribute('aria-disabled'),
      label: wrap.getAttribute('aria-label'),
      btnDisabled: !!btn.disabled,
      btnText: String(btn.textContent || '').trim(),
      cursor: getComputedStyle(wrap).cursor,
      btnPointerEvents: getComputedStyle(btn).pointerEvents,
      // The visible hint line under the button (user request). hintBox is its
      // measured rectangle, so "published" means painted, not merely present.
      hintHidden: !!(document.getElementById(prefix + '-hint') || {}).hidden,
      hintText: String((document.getElementById(prefix + '-hint') || {}).textContent || ''),
      hintBox: (function () {
        var h = document.getElementById(prefix + '-hint');
        if (!h) return null;
        var r = h.getBoundingClientRect();
        return { h: Math.round(r.height), top: Math.round(r.top), visible: getComputedStyle(h).display !== 'none' && r.height > 0 };
      })(),
    };
  })(${JSON.stringify(id)})`;
}

(async () => {
  const { server, port } = await startServer();
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 900, height: 900 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));

  await page.goto(`http://127.0.0.1:${port}/__addhint.html`, { waitUntil: 'load' });
  await page.waitForFunction('window.__panelReady === true && !!window.MapPanel', null, { timeout: 20000 });
  await mountPanel(page, {
    newRoute: true,
    transportMode: 'walk',
    waypoints: [
      { lat: 40.0, lon: -3.0, name: 'Start', type: 'origin' },
      { lat: 40.1, lon: -3.1, name: 'End', type: 'dest' },
    ],
  });

  console.log('\n[A] Idle: the wrapper is the control that answers');
  let stop = await page.evaluate(wrapState('mp-add-route-stop'));
  let poi = await page.evaluate(wrapState('mp-add-poi'));
  check(stop && stop.btnDisabled && poi && poi.btnDisabled,
    'both add buttons really are disabled while nothing is selected', JSON.stringify([stop && stop.btnDisabled, poi && poi.btnDisabled]));
  check(stop.idleClass && poi.idleClass, '...and both wrappers carry the idle state');
  check(stop.role === 'button' && stop.tabindex === '0' && stop.ariaDisabled === 'true',
    '...announced as an unavailable button that is reachable with the keyboard', JSON.stringify([stop.role, stop.tabindex, stop.ariaDisabled]));
  check(/Add route stop/.test(String(stop.label)) && /click on the map first/i.test(String(stop.label)),
    '...named after the button, with the hint as the reason', String(stop.label));
  check(stop.cursor === 'not-allowed', '...showing the unavailable cursor', stop.cursor);
  check(stop.btnPointerEvents === 'none',
    '...and the disabled button is out of the pointer path (CSS, not an inline patch)', stop.btnPointerEvents);
  check(stop.hintHidden === false && stop.hintBox && stop.hintBox.visible && stop.hintBox.h > 0,
    'the reason is published IN SIGHT under the button (painted, not just present)', JSON.stringify(stop.hintBox));
  check(/click on the map first/i.test(stop.hintText),
    '...with the click-the-map-first copy', stop.hintText);
  const hintPlacement = await page.evaluate(`(function () {
    var btn = document.getElementById('mp-add-route-stop-btn').getBoundingClientRect();
    var hint = document.getElementById('mp-add-route-stop-hint').getBoundingClientRect();
    return { below: hint.top >= btn.bottom - 1, sameWidth: Math.abs(hint.width - btn.width) < 2 };
  })()`);
  check(hintPlacement.below && hintPlacement.sameWidth,
    '...immediately under the button it belongs to, across the same width', JSON.stringify(hintPlacement));
  check(poi.hintHidden === false && /click on the map first/i.test(poi.hintText),
    'the POI list carries its own line as well', poi.hintText);
  const hitIdle = await page.evaluate(hitTest('#mp-add-route-stop-btn'));
  check(hitIdle === 'wrapper',
    'a hit-test on the button\u2019s own pixels resolves to the WRAPPER (so the gesture lands on it)', hitIdle);

  console.log('\n[B] Clicking the idle button area explains itself');
  await page.evaluate(() => { window.__toasts.length = 0; });
  await clickCenter(page, '#mp-add-route-stop-wrap');
  let toasts = await page.evaluate(() => window.__toasts.map((t) => t[0] + '|' + t[1]));
  let wps = await page.evaluate(() => window.MapPanel.getWaypoints().length);
  check(toasts.length === 1 && /click on the map first/i.test(toasts[0]),
    'a real mouse click on the idle control answers with the hint toast', JSON.stringify(toasts));
  check(wps === 2, '...and adds nothing (the button never became live)', String(wps));
  // The POI button lives on the POIs tab, which is hidden while Stops is showing.
  await page.click('#mp-tab-pois');
  await page.evaluate(() => { window.__toasts.length = 0; });
  await clickCenter(page, '#mp-add-poi-wrap');
  toasts = await page.evaluate(() => window.__toasts.map((t) => t[0]));
  check(toasts.length === 1 && /click on the map first/i.test(toasts[0]),
    'the POI wrapper explains itself the same way (and saves no place)', JSON.stringify(toasts));

  console.log('\n[C] The keyboard gets the same answer');
  await page.click('#mp-tab-stops');
  await page.evaluate(() => { window.__toasts.length = 0; });
  await page.evaluate(() => document.getElementById('mp-add-route-stop-wrap').focus());
  await page.keyboard.press('Enter');
  toasts = await page.evaluate(() => window.__toasts.map((t) => t[0]));
  check(toasts.length === 1 && /click on the map first/i.test(toasts[0]),
    'Enter on the focused idle wrapper says the same thing as a click', JSON.stringify(toasts));
  await page.evaluate(() => { window.__toasts.length = 0; });
  await page.keyboard.press('Space');
  toasts = await page.evaluate(() => window.__toasts.map((t) => t[0]));
  check(toasts.length === 1 && /click on the map first/i.test(toasts[0]),
    '...and so does Space', JSON.stringify(toasts));
  await page.evaluate(() => { window.__toasts.length = 0; });
  await page.keyboard.press('Tab');
  await page.keyboard.press('ArrowDown');
  toasts = await page.evaluate(() => window.__toasts.map((t) => t[0]));
  check(toasts.length === 0, 'other keys are left alone (no hint spam)', JSON.stringify(toasts));
  await page.screenshot({ path: path.join(ROOT, '.freebuff/map-add-idle-hint.png') });

  console.log('\n[D] Armed: the wrapper steps aside for the real button');
  await page.evaluate(() => window.MapPanel.setPendingWaypoint(40.25, -3.25));
  stop = await page.evaluate(wrapState('mp-add-route-stop'));
  check(!stop.idleClass && stop.role === null && stop.tabindex === null && stop.label === null,
    'arming drops the wrapper\u2019s idle role, tab stop and name (one control in the tab order)', JSON.stringify(stop));
  check(stop.btnDisabled === false && stop.btnPointerEvents !== 'none',
    '...and the real button is live and back in the pointer path', JSON.stringify([stop.btnDisabled, stop.btnPointerEvents]));
  check(stop.hintHidden === true && stop.hintText === '',
    '...and the visible reason is withdrawn (emptied, so nothing stale shows next time)',
    JSON.stringify([stop.hintHidden, stop.hintText]));
  const hitArmed = await page.evaluate(hitTest('#mp-add-route-stop-btn'));
  check(hitArmed === 'self',
    'a hit-test on the armed button resolves to the BUTTON (the wrapper no longer intercepts)', hitArmed);
  await page.evaluate(() => { window.__toasts.length = 0; });
  await page.click('#mp-add-route-stop-btn');
  toasts = await page.evaluate(() => window.__toasts.map((t) => t[0]));
  wps = await page.evaluate(() => window.MapPanel.getWaypoints().length);
  check(wps === 3 && toasts.some((m) => /Waypoint added/.test(m)),
    'a real click on the armed button adds the stop (no hint in the way)', JSON.stringify({ wps, toasts }));
  check(!toasts.some((m) => /click on the map first/i.test(m)),
    '...and the idle hint does not fire on the click that does the real thing');

  console.log('\n[E] A different reason gets different words');
  // 21 routing stops is past the ceiling; a point IS selected, so blaming the
  // missing map tap would send the user to do the thing they already did.
  const many = [];
  for (let i = 0; i < 21; i++) many.push({ lat: 40 + i * 0.01, lon: -3, name: 'Stop ' + (i + 1) });
  await mountPanel(page, { newRoute: true, transportMode: 'walk', waypoints: many });
  await page.evaluate(() => window.MapPanel.setPendingWaypoint(41.5, -3.5));
  const capWrap = await page.evaluate(wrapState('mp-add-route-stop'));
  check(capWrap.btnDisabled && capWrap.idleClass,
    'at the ceiling the stop button stays disabled with a point selected', JSON.stringify(capWrap.btnDisabled));
  check(capWrap.hintHidden === false && /Maximum \d+ route stops/.test(capWrap.hintText)
    && !/click on the map first/i.test(capWrap.hintText),
    '...and the line under it names the ceiling, not the missing map tap', capWrap.hintText);
  await page.evaluate(() => { window.__toasts.length = 0; });
  await clickCenter(page, '#mp-add-route-stop-wrap');
  toasts = await page.evaluate(() => window.__toasts.map((t) => t[0]));
  check(toasts.length === 1 && /Maximum \d+ route stops/.test(toasts[0])
    && !/click on the map first/i.test(toasts[0]),
    'the wrapper names the ceiling instead of the map tap', JSON.stringify(toasts));

  console.log('\n[F] The line fits the narrowest sidebar');
  // The copy is a full sentence in a column that can be 280px wide, so it has to
  // wrap rather than push the panel sideways or clip itself.
  await page.setViewportSize({ width: 320, height: 800 });
  await page.evaluate(() => { document.getElementById('host').style.width = '280px'; });
  await mountPanel(page, {
    newRoute: true,
    transportMode: 'walk',
    waypoints: [{ lat: 40.0, lon: -3.0, name: 'Start', type: 'origin' }],
  });
  const narrow = await page.evaluate(`(function () {
    var hint = document.getElementById('mp-add-route-stop-hint');
    var slot = document.getElementById('mp-slot');
    var r = hint.getBoundingClientRect();
    return {
      lines: Math.round(r.height / 14),
      height: Math.round(r.height),
      overflowsSelf: hint.scrollWidth > hint.clientWidth + 1,
      overflowsPanel: slot.scrollWidth > slot.clientWidth + 1,
      text: String(hint.textContent || ''),
    };
  })()`);
  check(narrow.height > 0 && !narrow.overflowsSelf && !narrow.overflowsPanel,
    'the hint wraps inside a 280px sidebar (nothing overflows, nothing clipped)', JSON.stringify(narrow));
  check(/click on the map first/i.test(narrow.text), '...still saying why the button is unavailable', narrow.text);
  await page.screenshot({ path: path.join(ROOT, '.freebuff/map-add-idle-hint-narrow.png') });

  const jsErrors = errors.filter((e) => !/Failed to load resource/.test(e));
  check(jsErrors.length === 0, 'no JS errors during the whole run', jsErrors.slice(0, 4).join(' | '));

  const failed = results.filter((r) => !r.ok);
  console.log('\n' + (results.length - failed.length) + '/' + results.length + ' checks passed');
  if (failed.length) console.log('FAILED: ' + failed.map((f) => f.label).join(' · '));

  await browser.close();
  server.close();
  process.exit(failed.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
