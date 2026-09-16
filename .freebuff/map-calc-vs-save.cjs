'use strict';
/**
 * tmp-map-calc-vs-save.cjs — real-browser proof for the footer split.
 *
 * User request: "make this a bit more different than update route so the user
 * knows that this calculate route doesn't have anything to do with update
 * route". The claim is a VISUAL one, so it is measured in Chromium against the
 * real panel and the shipping stylesheet: computed background / border-style /
 * shadow / height of both CTAs, the caption that separates them, the hairline
 * between the tool row and the commit block, and the state pairing (the caption
 * steps aside with the button it explains).
 *
 * Both footer shapes are covered: a new route (Calculate + Save Route) and a
 * saved route (Calculate + Update Route + Update & plan trip).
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
/** The canonical CTA system (.ul-cta*) lives in the GLOBAL stylesheet, so a
 *  harness that injects only the panel CSS would measure every button without
 *  its real chrome — it would "prove" a difference that is really a missing
 *  stylesheet. Inject the generated global styles first, then the panel's own. */
const GLOBAL_CSS = fs.readFileSync(path.join(ROOT, 'src/styles/Styles.html'), 'utf8');

const PAGE = `<!doctype html>
<html><head><meta charset="utf-8">
<link rel="stylesheet" href="/vendor/leaflet/leaflet.css">
${GLOBAL_CSS}
<style>${PANEL_CSS}</style>
<style>html,body{margin:0;height:100%}#host{position:absolute;inset:0;width:340px}</style>
</head><body>
<div id="host"></div>
<script src="/vendor/leaflet/leaflet.js"></script>
<script src="/js/components/mapLeaflet.js"></script>
<script>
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
window.__userIdentity = { id: 'u-calc' };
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
      if (req.url === '/__calcsplit.html' || req.url === '/') {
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

/** Computed style + geometry of one footer button, plus the tool row around it. */
function measure(sel) {
  return `(function (s) {
    var el = document.querySelector(s);
    if (!el) return null;
    var cs = getComputedStyle(el);
    var r = el.getBoundingClientRect();
    var wrap = document.getElementById('mp-calc-route-wrap');
    var hint = document.getElementById('mp-calc-route-hint');
    var wrapCs = wrap ? getComputedStyle(wrap) : null;
    var hintR = hint ? hint.getBoundingClientRect() : null;
    return {
      text: String(el.textContent || '').trim(),
      background: cs.backgroundColor,
      borderStyle: cs.borderTopStyle,
      borderColor: cs.borderTopColor,
      shadow: cs.boxShadow,
      color: cs.color,
      height: Math.round(r.height),
      width: Math.round(r.width),
      top: Math.round(r.top),
      bottom: Math.round(r.bottom),
      wrapHidden: wrap ? !!wrap.hidden : null,
      wrapBorderBottom: wrapCs ? wrapCs.borderBottomStyle + ' ' + wrapCs.borderBottomColor : null,
      hintHidden: hint ? !!hint.hidden : null,
      hintText: hint ? String(hint.textContent || '').trim() : '',
      hintHeight: hintR ? Math.round(hintR.height) : 0,
      hintTop: hintR ? Math.round(hintR.top) : 0,
      pageOverflow: Math.round(document.body.scrollWidth - window.innerWidth),
      footerTop: Math.round((document.getElementById('mp-sidebar-footer') || el).getBoundingClientRect().top),
    };
  })(${JSON.stringify(sel)})`;
}

function mount(page, props) {
  return page.evaluate((p) => {
    const host = document.getElementById('host');
    host.innerHTML = '';
    const slot = document.createElement('div');
    slot.id = 'mp-slot';
    host.appendChild(slot);
    window.MapPanel.mount(slot, p);
  }, props);
}

(async () => {
  const { server, port } = await startServer();
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1000, height: 900 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));

  await page.goto(`http://127.0.0.1:${port}/__calcsplit.html`, { waitUntil: 'load' });
  await page.waitForFunction('window.__panelReady === true && !!window.MapPanel', null, { timeout: 20000 });

  const STOPS = [
    { lat: 40.0, lon: -3.0, name: 'Start', type: 'origin' },
    { lat: 40.2, lon: -3.2, name: 'End', type: 'dest' },
  ];

  console.log('\n[A] New route: Calculate vs Save Route');
  await mount(page, { newRoute: true, transportMode: 'walk', waypoints: STOPS });
  await page.waitForTimeout(350);
  const calc = await page.evaluate(measure('#mp-calc-route-footer-btn'));
  const save = await page.evaluate(measure('#mp-create-trip-btn'));
  check(!!calc && !!save, 'both footer CTAs are rendered', JSON.stringify([!!calc, !!save]));
  check(/Calculate Route/.test(calc.text) && /Save Route/.test(save.text),
    '...and say what they are', JSON.stringify([calc.text, save.text]));
  check(calc.borderStyle === 'dashed' && save.borderStyle === 'solid',
    'Calculate is OUTLINED (dashed), Save is solid', JSON.stringify([calc.borderStyle, save.borderStyle]));
  check(calc.shadow === 'none' && save.shadow !== 'none',
    '...and only the COMMIT action carries the primary glow', JSON.stringify([calc.shadow, save.shadow]));
  check(calc.borderColor !== save.borderColor || calc.background !== save.background,
    '...with a different fill/border, so they are not twins',
    JSON.stringify([calc.background, save.background, calc.borderColor, save.borderColor]));
  check(calc.height >= 44 && save.height >= 44,
    'both clear the 44px touch target', JSON.stringify([calc.height, save.height]));
  check(calc.width === save.width && calc.width > 120,
    '...and both span the sidebar (the difference is the tier, not the size)',
    JSON.stringify([calc.width, save.width]));

  console.log('\n[B] The tool row explains itself and is walled off from the commit block');
  check(calc.hintHidden === false && calc.hintHeight > 0,
    'the caption is PAINTED under the Calculate button', JSON.stringify([calc.hintHidden, calc.hintHeight]));
  check(/Builds the route line/.test(calc.hintText) && /Saving is a separate step/.test(calc.hintText),
    '...and says that calculating saves nothing', calc.hintText);
  check(calc.hintTop > calc.bottom && calc.hintTop < save.top,
    'the caption sits between the tool and the commit block (reading order: tool → why → commit)',
    JSON.stringify([calc.bottom, calc.hintTop, save.top]));
  check(/dashed/.test(calc.wrapBorderBottom),
    'a dashed hairline separates the tool row from the commit block', calc.wrapBorderBottom);
  check(calc.wrapHidden === false, 'the tool row is shown while the route is uncalculated', String(calc.wrapHidden));
  check(calc.pageOverflow <= 0, 'nothing overflows sideways', String(calc.pageOverflow));

  console.log('\n[C] Saved route (edit mode): Calculate vs Update Route');
  await mount(page, { routeId: 'r-1', transportMode: 'walk', waypoints: STOPS });
  await page.waitForTimeout(350);
  const calcEdit = await page.evaluate(measure('#mp-calc-route-footer-btn'));
  const update = await page.evaluate(measure('#mp-create-trip-btn'));
  const planBtn = await page.evaluate(measure('#mp-save-plan-btn'));
  check(/Update Route/.test(String(update && update.text)),
    'the commit action reads Update Route in edit mode', String(update && update.text));
  check(calcEdit.borderStyle === 'dashed' && update.borderStyle === 'solid'
    && calcEdit.shadow === 'none' && update.shadow !== 'none',
    'the split holds in the exact pairing the user reported (Calculate above Update)',
    JSON.stringify([calcEdit.borderStyle, update.borderStyle, calcEdit.shadow, update.shadow]));
  check(calcEdit.hintHidden === false && calcEdit.hintTop < update.top,
    '...with the caption still between them', JSON.stringify([calcEdit.hintTop, update.top]));
  check(!!planBtn && update.top < planBtn.top,
    'Update & plan trip keeps the commit block (it is not part of the tool row)',
    JSON.stringify([!!planBtn, update.top, planBtn && planBtn.top]));
  check(calcEdit.pageOverflow <= 0, 'no sideways overflow in edit mode either', String(calcEdit.pageOverflow));

  console.log('\n[D] Disabled state stays honest (fewer than 2 stops)');
  await mount(page, { newRoute: true, transportMode: 'walk', waypoints: [STOPS[0]] });
  await page.waitForTimeout(300);
  const oneStop = await page.evaluate(measure('#mp-calc-route-footer-btn'));
  const disabled = await page.evaluate(`(function () {
    var el = document.getElementById('mp-calc-route-footer-btn');
    return { disabled: !!el.disabled, opacity: getComputedStyle(el).opacity };
  })()`);
  check(disabled.disabled && Number(disabled.opacity) < 0.5,
    'with one stop the tool is disabled at the panel\\u2019s disabled opacity', JSON.stringify(disabled));
  check(oneStop.hintHidden === false,
    '...and the caption still explains what it would do', String(oneStop.hintHidden));

  console.log('\n[E] The whole tool row steps aside once a route exists');
  await mount(page, { newRoute: true, transportMode: 'walk', waypoints: STOPS });
  await page.waitForTimeout(300);
  // Driving a real routing response would need the network; the state pairing is
  // what matters and the unit suite drives it through the shipping handler. Here
  // the DOM contract is checked: hiding the button hides the row with it.
  await page.evaluate(`(function () {
    var wrap = document.getElementById('mp-calc-route-wrap');
    var btn = document.getElementById('mp-calc-route-footer-btn');
    wrap.hidden = true; btn.hidden = true;
  })()`);
  const hidden = await page.evaluate(`(function () {
    var wrap = document.getElementById('mp-calc-route-wrap');
    var hint = document.getElementById('mp-calc-route-hint');
    return {
      wrapDisplay: getComputedStyle(wrap).display,
      hintBox: Math.round(hint.getBoundingClientRect().height),
      commitVisible: Math.round(document.getElementById('mp-create-trip-btn').getBoundingClientRect().height) > 0,
    };
  })()`);
  check(hidden.wrapDisplay === 'none' && hidden.hintBox === 0,
    'a hidden tool row takes its caption with it (no orphan hint)', JSON.stringify(hidden));
  check(hidden.commitVisible, '...leaving the commit CTA in place', String(hidden.commitVisible));
  await page.screenshot({ path: path.join(ROOT, '.freebuff/map-calc-vs-save.png') });

  console.log('\n[F] Phones: still 44px, caption wraps inside the row');
  await page.setViewportSize({ width: 380, height: 820 });
  await mount(page, { newRoute: true, transportMode: 'walk', waypoints: STOPS });
  await page.waitForTimeout(350);
  const phone = await page.evaluate(`(function () {
    var wrap = document.getElementById('mp-calc-route-wrap');
    var btn = document.getElementById('mp-calc-route-footer-btn');
    var hint = document.getElementById('mp-calc-route-hint');
    var b = btn.getBoundingClientRect(), h = hint.getBoundingClientRect(), w = wrap.getBoundingClientRect();
    return {
      btnH: Math.round(b.height), hintH: Math.round(h.height),
      hintInside: Math.round(h.right - w.right) <= 1 && Math.round(w.left - h.left) <= 1,
      overflow: Math.round(document.body.scrollWidth - window.innerWidth),
    };
  })()`);
  check(phone.btnH >= 44, 'the tool keeps its 44px touch target on a phone', String(phone.btnH));
  check(phone.hintH > 0 && phone.hintInside && phone.overflow <= 0,
    '...and the caption wraps inside its own row', JSON.stringify(phone));
  await page.screenshot({ path: path.join(ROOT, '.freebuff/map-calc-vs-save-narrow.png') });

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
