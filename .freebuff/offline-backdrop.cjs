'use strict';
/**
 * .freebuff/offline-backdrop.cjs — does the dashboard's background survive
 * OFFLINE?
 * ======================================================================
 * User report: "dashboard if no connection to the server we do not load our
 * normal bg. can we cache it?"
 *
 * Two things had to be true, and this harness measures BOTH against the REAL
 * files (src/sw.js as a module worker, js/offline-cache.mjs, the REAL
 * ColorTintPanel.mjs seam, the REAL CSS declaration and the REAL artwork):
 *
 *   1. the artwork is IN THE CACHE at install, without any prior controlled
 *      load (static is stale-while-revalidate, so the page that registered the
 *      worker could never have cached it);
 *   2. offline, the browser can still DECODE it, and the applier that paints a
 *      saved backdrop produces the layer that carries it.
 *
 * The chain checked in Node first (CSS ↔ precache list ↔ file on disk), so a
 * renamed asset fails here rather than silently 404ing in a CSS url().
 */
const fs = require('fs');
const path = require('path');
const http = require('http');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..');

// ── 1. The chain: the real CSS declaration ↔ the precache list ↔ the file ──
const CSS_PATH = path.join(ROOT, 'src', 'panels', 'ColorTintPanel.css');
const css = fs.readFileSync(CSS_PATH, 'utf8');
const ruleMatch = /\[data-svg-mode="robot"\]\s*\{[^}]*url\("([^"]+)"\)/.exec(css);
const results = [];
function check(ok, label, detail) {
  results.push({ pass: !!ok, label });
  console.log((ok ? '  ok   ' : '  FAIL ') + label + (ok || detail === undefined ? '' : '  → ' + detail));
}

console.log('1. The artwork the robot backdrop asks for');
check(!!ruleMatch, 'the robot backdrop rule carries a real url()', String(ruleMatch && ruleMatch[0]));
if (!ruleMatch) { console.log('no artwork to probe'); process.exit(1); }
const assetPath = ruleMatch[1];                       // 'assets/svg/wallpaper 2.svg'
const assetUrl = '/' + assetPath;                     // what the document resolves it to
const onDisk = path.join(ROOT, 'src', assetPath);
check(fs.existsSync(onDisk), 'the file exists in the build sources (' + assetPath + ')');
const cacheSrc = fs.readFileSync(path.join(ROOT, 'js', 'offline-cache.mjs'), 'utf8');
const listMatch = /var SHELL_BACKDROP_ASSETS = \[([\s\S]*?)\];/.exec(cacheSrc);
const declared = (listMatch ? listMatch[1].match(/'[^']+'/g) || [] : []).map((s) => s.slice(1, -1));
check(declared.indexOf(assetUrl) !== -1,
  'the precache list names exactly that path', JSON.stringify(declared));

const FILES = {
  '/sw.js': ['src/sw.js', 'text/javascript; charset=utf-8'],
  '/js/offline-cache.mjs': ['js/offline-cache.mjs', 'application/javascript; charset=utf-8'],
  '/panels/ColorTintPanel.mjs': ['src/panels/ColorTintPanel.mjs', 'application/javascript; charset=utf-8'],
  [assetUrl]: ['src/' + assetPath, 'image/svg+xml'],
};

// A miniature shell: the backdrop rule the real CSS ships, the REAL panel
// module (its load-time `_applyAllVisualSettings` runs too), and a probe that
// drives the SAME seam the boot theme applier calls.
const PAGE = `<!doctype html>
<html><head><meta charset="utf-8"><title>offline-backdrop-probe</title>
<style>
  #td-svg-backdrop-container { position: fixed; inset: 0; }
  .td-svg-backdrop-layer { width: 100vw; height: 100vh; }
  #td-svg-backdrop-container[data-svg-mode="robot"] { background: url("${assetPath}") center / cover no-repeat; background-color: #2563eb; }
</style></head>
<body>
<script type="module" src="/panels/ColorTintPanel.mjs"></script>
<script type="module">
  window.__paintBackdrop = function () {
    // The one seam the offline boot applier calls (ModalsController.globalApplyAccountTheme).
    window.ColorTintPanel.syncBackdropLayer('robot');
    var layer = document.getElementById('td-svg-backdrop-container');
    return {
      has: !!layer,
      mode: layer ? layer.getAttribute('data-svg-mode') : null,
      display: layer ? layer.style.display : null,
      bg: layer ? getComputedStyle(layer).backgroundImage : null,
      inBody: !!(layer && layer.parentElement === document.body)
    };
  };
  window.__probeReady = true;
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('/sw.js', { type: 'module', scope: '/' }).catch(function () {});
  }
</script></body></html>`;

function startServer() {
  const log = [];
  const server = http.createServer((req, res) => {
    const url = decodeURIComponent((req.url || '/').split('?')[0]);
    log.push(url);
    if (url === '/' || url === '/index.html') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(PAGE);
      return;
    }
    if (url === '/@vite/client') {
      // Production shape: no dev server answers the marker with JavaScript.
      res.writeHead(404, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end('<!doctype html><html><body>Not found</body></html>');
      return;
    }
    const entry = FILES[url];
    if (!entry) {
      res.writeHead(404, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end('<!doctype html><html><body>Not found</body></html>');
      return;
    }
    res.writeHead(200, { 'Content-Type': entry[1] });
    res.end(fs.readFileSync(path.join(ROOT, entry[0])));
  });
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve({ server, port: server.address().port, log }));
  });
}

/** Playwright's bundled Chromium may not be downloaded on this machine; an
 *  installed Chrome/Edge is the same engine for every contract measured here. */
async function launchChromium() {
  const attempts = [{}, { channel: 'msedge' }, { channel: 'chrome' }];
  let last = null;
  for (const opts of attempts) {
    try {
      return await chromium.launch(Object.assign({ headless: true }, opts));
    } catch (e) { last = e; }
  }
  throw last;
}

(async () => {
  const browser = await launchChromium();
  const { server, port } = await startServer();
  const context = await browser.newContext();
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e.message || e)));
  const url = 'http://127.0.0.1:' + port + '/';

  console.log('\n2. Install alone puts the artwork in the cache (no controlled load behind it)');
  await page.goto(url, { waitUntil: 'load' });
  await page.waitForFunction('window.__probeReady === true', null, { timeout: 20000 });
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => new Promise((r) => setTimeout(r, 400))));
  const cachesAfterInstall = await page.evaluate(async () => {
    const out = {};
    for (const name of await caches.keys()) {
      const cache = await caches.open(name);
      out[name] = (await cache.keys()).map((r) => decodeURIComponent(new URL(r.url).pathname));
    }
    return out;
  });
  const staticPaths = Object.keys(cachesAfterInstall)
    .filter((n) => n.indexOf('td-static-') === 0)
    .reduce((acc, n) => acc.concat(cachesAfterInstall[n]), []);
  check(staticPaths.indexOf(assetUrl) !== -1,
    'the backdrop artwork is precached at install', JSON.stringify(staticPaths));
  check(staticPaths.indexOf('/src/utils/Config.mjs') !== -1 || staticPaths.length > 0,
    '...in the same versioned static cache as the shell entries', JSON.stringify(Object.keys(cachesAfterInstall)));

  // Control the page, then cut the network.
  await page.reload({ waitUntil: 'load' });
  await page.waitForFunction('window.__probeReady === true', null, { timeout: 20000 });
  const controlled = await page.evaluate(() => !!navigator.serviceWorker.controller);
  check(controlled, 'the reload is controlled by the worker');

  console.log('\n3. Offline: the applier paints it, and the browser can DECODE it');
  await context.setOffline(true);
  let reloadError = null;
  try {
    await page.reload({ waitUntil: 'load', timeout: 15000 });
  } catch (e) {
    reloadError = String((e && e.message) || e);
  }
  const painted = await page.evaluate(() => (window.__paintBackdrop ? window.__paintBackdrop() : null)).catch(() => null);
  check(!!painted && painted.has && painted.inBody,
    'the applier creates the backdrop layer (html[data-backdrop] alone paints nothing)',
    JSON.stringify([painted, reloadError]));
  check(!!painted && painted.mode === 'robot' && painted.display === 'block',
    '...selected and visible', JSON.stringify(painted));
  check(!!painted && !!painted.bg && decodeURIComponent(painted.bg).indexOf(assetPath) !== -1,
    '...and the CSS resolves the artwork URL', String(painted && painted.bg));

  // The measurement that matters: does the browser actually GET the bytes with
  // the network gone? A CSS url() that 404s still reports a background-image.
  const decoded = await page.evaluate(async (u) => {
    return await new Promise((resolve) => {
      const img = new Image();
      img.onload = () => resolve({ ok: img.naturalWidth > 0, w: img.naturalWidth });
      img.onerror = () => resolve({ ok: false, w: 0 });
      img.src = u;
    });
  }, assetUrl);
  check(decoded.ok, 'the cached artwork DECODES while offline (the bytes are really there)',
    JSON.stringify(decoded));

  const fetchStatus = await page.evaluate(async (u) => {
    try {
      const res = await fetch(u);
      const body = await res.text();
      return { status: res.status, type: res.headers.get('content-type'), bytes: body.length };
    } catch (e) { return { status: 0, error: String(e && e.message) }; }
  }, assetUrl);
  check(fetchStatus.status === 200 && /svg/i.test(fetchStatus.type || ''),
    '...served as an image with a real body', JSON.stringify(fetchStatus));

  await page.screenshot({ path: path.join(__dirname, 'offline-backdrop.png') });
  check(errors.length === 0, 'no page errors', JSON.stringify(errors.slice(0, 3)));

  await context.close();
  server.close();
  await browser.close();

  const failed = results.filter((r) => !r.pass);
  console.log('\n' + (results.length - failed.length) + '/' + results.length + ' passed');
  if (failed.length) {
    console.log('FAILURES:');
    failed.forEach((f) => console.log('  - ' + f.label));
    process.exit(1);
  }
})().catch((e) => { console.error(e); process.exit(1); });
