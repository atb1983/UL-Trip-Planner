'use strict';
/**
 * .freebuff/shell-modules-offline.cjs — does the app still boot OFFLINE?
 * ====================================================================
 * The shell loads its root-level ESM entries straight from /src/:
 *   <script type="module" src="src/utils/Config.mjs">   (verbatim, GlobalCore.html)
 * and Config.mjs's own `./Theme.mjs` import, i.e. /src/utils/Theme.mjs. Outside
 * dev those are build output (public/src/utils mirror); in dev the SAME URLs are
 * live Vite modules. The worker used to treat every /src/ URL as network-only, so
 * an offline boot lost window.MAP_CONFIG / window.APP_CONSTANTS / window.CONFIG /
 * window.UNIFIED_ACTIVITIES and the app never started.
 *
 * This harness runs the REAL src/sw.js (module worker) + the REAL
 * js/offline-cache.mjs over HTTP with a Playwright Chromium, on TWO origins:
 *
 *   production-like  — /@vite/client answers 404 (the app's fallback shape)
 *   dev-like         — /@vite/client answers JavaScript (the HMR client)
 *
 * and asserts the two halves that matter:
 *   1. production: the install ALONE precaches the shell entries, and an offline
 *      reload still boots with window.MAP_CONFIG present;
 *   2. dev: nothing is precached, no /src/ URL ever lands in a cache, and the same
 *      offline reload CANNOT boot — the dev-module bypass is intact.
 */
const fs = require('fs');
const path = require('path');
const http = require('http');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..');

const FILES = {
  '/sw.js': ['src/sw.js', 'text/javascript; charset=utf-8'],
  '/js/offline-cache.mjs': ['js/offline-cache.mjs', 'application/javascript; charset=utf-8'],
  '/src/utils/Config.mjs': ['src/utils/Config.mjs', 'application/javascript; charset=utf-8'],
  '/src/utils/Theme.mjs': ['src/utils/Theme.mjs', 'application/javascript; charset=utf-8'],
  '/src/utils/WeatherGrades.mjs': ['src/utils/WeatherGrades.mjs', 'application/javascript; charset=utf-8'],
};

// A miniature shell: the root-level module entry the real include emits, then a
// probe that reports what it actually produced.
const PAGE = `<!doctype html>
<html><head><meta charset="utf-8"><title>shell-offline-probe</title></head>
<body><div id="boot">booting</div>
<script type="module" src="src/utils/Config.mjs"></script>
<script type="module">
  // The globals Config.mjs's browser branch actually publishes — the shell
  // cannot start without them. (window.THEME is only read defensively by a
  // legacy consumer with fallbacks; Theme.mjs publishes nothing.)
  window.__probe = {
    map: !!window.MAP_CONFIG,
    constants: !!window.APP_CONSTANTS,
    config: !!window.CONFIG,
    activities: !!window.UNIFIED_ACTIVITIES,
    taxonomy: !!(window.APP_CONSTANTS && window.APP_CONSTANTS.UNIFIED_GEAR_TAXONOMY),
    activitiesCount: (window.UNIFIED_ACTIVITIES || []).length
  };
  document.getElementById('boot').textContent = window.MAP_CONFIG ? 'booted' : 'no-config';
  window.__probeReady = true;
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('/sw.js', { type: 'module', scope: '/' }).catch(function () {});
  }
</script></body></html>`;

function startServer(mode) {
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
      // The dev-server marker: JavaScript from a dev server, 404 (or the app's
      // HTML fallback) from production.
      if (mode === 'dev') {
        res.writeHead(200, { 'Content-Type': 'text/javascript; charset=utf-8' });
        res.end('export const createHotContext = () => ({});\n');
      } else {
        res.writeHead(404, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end('<!doctype html><html><body>Not found</body></html>');
      }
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

const results = [];
function check(ok, label, detail) {
  results.push({ pass: !!ok, label });
  console.log((ok ? '  ok   ' : '  FAIL ') + label + (ok || detail === undefined ? '' : '  → ' + detail));
}

/** What the worker actually cached, by cache name → path list. */
function readCaches(page) {
  return page.evaluate(async () => {
    const out = {};
    for (const name of await caches.keys()) {
      const cache = await caches.open(name);
      out[name] = (await cache.keys()).map((r) => new URL(r.url).pathname).sort();
    }
    return out;
  });
}

function staticEntries(all) {
  const out = [];
  Object.keys(all).filter((n) => n.indexOf('td-static-') === 0).forEach((n) => out.push(...all[n]));
  return out;
}

(async () => {
  const browser = await chromium.launch({ headless: true });

  for (const mode of ['production', 'dev']) {
    console.log('\n[' + mode.toUpperCase() + '] /@vite/client answers ' +
      (mode === 'dev' ? 'JavaScript (a dev server)' : '404 (no dev server)'));

    const { server, port, log } = await startServer(mode);
    const context = await browser.newContext();
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e.message || e)));
    const url = 'http://127.0.0.1:' + port + '/';

    // ── First visit: the worker installs (and, outside dev, precaches). ──
    await page.goto(url, { waitUntil: 'load' });
    await page.waitForFunction('window.__probeReady === true', null, { timeout: 20000 });
    await page.evaluate(() => navigator.serviceWorker.ready.then(() => new Promise((r) => setTimeout(r, 400))));
    const online = await page.evaluate(() => window.__probe);
    const published = !!(online.map && online.constants && online.config
      && online.activities && online.taxonomy && online.activitiesCount > 0);
    check(published, 'online: the root-level module ran and published its globals',
      JSON.stringify(online));
    check(log.indexOf('/@vite/client') !== -1,
      'install asked the origin whether a dev server is serving it');

    const afterInstall = await readCaches(page);
    const staticPaths = staticEntries(afterInstall);
    const cachedConfig = staticPaths.indexOf('/src/utils/Config.mjs') !== -1;
    const cachedTheme = staticPaths.indexOf('/src/utils/Theme.mjs') !== -1;
    if (mode === 'production') {
      check(cachedConfig && cachedTheme,
        'the install ALONE cached the shell entries (no page load needed)',
        JSON.stringify(afterInstall));
      check(Object.keys(afterInstall).some((n) => n.indexOf('td-static-') === 0),
        '...under the versioned static cache the page shares');
    } else {
      check(!cachedConfig && !cachedTheme,
        'a dev server means NOTHING is precached', JSON.stringify(afterInstall));
    }

    // ── Second online visit: the page is now under worker control. ──
    await page.reload({ waitUntil: 'load' });
    await page.waitForFunction('window.__probeReady === true', null, { timeout: 20000 });
    const controlled = await page.evaluate(() => !!(navigator.serviceWorker.controller));
    check(controlled, 'the second visit is controlled by the worker');
    const afterSecond = await readCaches(page);
    const secondPaths = staticEntries(afterSecond);
    if (mode === 'dev') {
      check(secondPaths.filter((p) => p.indexOf('/src/') === 0).length === 0,
        '...and no /src/ URL ever lands in a cache (the dev-module bypass is intact)',
        JSON.stringify(secondPaths));
    } else {
      check(secondPaths.indexOf('/src/utils/Config.mjs') !== -1,
        '...and the entry is still cached (nothing evicted it)');
    }

    // ── The real test: reboot with the network gone. ──
    await context.setOffline(true);
    let reloadError = null;
    try {
      await page.reload({ waitUntil: 'load', timeout: 15000 });
    } catch (e) {
      reloadError = String((e && e.message) || e);
    }
    const offlineProbe = await page.evaluate(() => window.__probe || null).catch(() => null);
    const body = await page.evaluate(() => (document.getElementById('boot') || {}).textContent).catch(() => null);

    if (mode === 'production') {
      // The strongest form of "it still boots": the offline page published
      // EXACTLY the same globals as the online one.
      check(!!offlineProbe && JSON.stringify(offlineProbe) === JSON.stringify(online),
        'offline: the boot publishes the same globals as the online one (the fix)',
        JSON.stringify([offlineProbe, online, body, reloadError]));
      check(body === 'booted', '...and the shell itself says so', String(body));
    } else {
      check(!offlineProbe || !offlineProbe.map,
        'offline: the dev module was NOT served from cache (no stale module graph)',
        JSON.stringify([offlineProbe, body]));
    }
    check(errors.length === 0 || mode === 'dev',
      'no page errors' + (mode === 'dev' ? ' beyond the expected offline module failure' : ''),
      JSON.stringify(errors.slice(0, 3)));

    await page.screenshot({ path: path.join(ROOT, '.freebuff/shell-modules-offline-' + mode + '.png') });
    await context.close();
    server.close();
  }

  await browser.close();
  const failed = results.filter((r) => !r.pass);
  console.log('\n' + (results.length - failed.length) + '/' + results.length + ' passed');
  if (failed.length) {
    console.log('FAILURES:');
    failed.forEach((f) => console.log('  - ' + f.label));
    process.exit(1);
  }
})().catch((e) => { console.error(e); process.exit(1); });
