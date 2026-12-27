#!/usr/bin/env node
/**
 * src/sw.tests.js — service worker fetch-strategy behaviour (Node harness).
 * =========================================================================
 * The tile path shipped a bug that only shows up in a browser: `cacheFirst`
 * answered every tile request with the response from its CORS-mode re-fetch.
 * A Leaflet tile request is `<img>`-driven, i.e. mode 'no-cors', and a `cors`
 * response may not answer a no-cors request — the browser fails the request and
 * logs "A ServiceWorker intercepted the request and encountered an unexpected
 * error" (at the `event.respondWith` line in sw.js). The same message appears
 * for ANY rejection inside a strategy, which is why a full tile cache
 * (QuotaExceededError from the offline warm) could take a map down too.
 *
 * This harness runs the REAL `src/sw.js` in a vm sandbox with a mock Cache API
 * and fetch, drives the shipping fetch listener, and asserts the contracts that
 * keep a request alive:
 *   1. a strategy ALWAYS settles respondWith with a real Response;
 *   2. a tile answer is mode-compatible (type 'default', never 'cors');
 *   3. a non-image answer never hands its body to the image request, and is
 *      never cached;
 *   4. cache failures (open / match / put) stay invisible to the caller;
 *   5. /api, non-GET and non-tile cross-origin traffic stays untouched.
 *
 * Run: node src/sw.tests.js
 */
'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const SW_SRC = fs.readFileSync(path.join(__dirname, 'sw.js'), 'utf8');
const CACHE_SRC = fs.readFileSync(path.join(__dirname, '..', 'js', 'offline-cache.mjs'), 'utf8');

const ORIGIN = 'http://127.0.0.1:3000';
const shellCacheFor = (sandbox) => 'td-shell-' + sandbox.CACHE_VERSION + '-dev';

const TILE_URL = 'https://a.tile.openstreetmap.org/13/4004/3133.png';
const PNG_BYTES = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const HTML_BYTES = new TextEncoder().encode('<html><body>429 Too Many Requests</body></html>');
const SVG_BYTES = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"></svg>');

/** Strip ESM syntax so the module source can run in a plain script context
 *  (same seam src/panels/MapPanel.tests.js uses). */
function stripEsm(src) {
  return src
    .replace(/^\s*import\s+[^;]+;\s*$/gm, '')
    .replace(/^\s*export\s+/gm, '');
}

// Node reports unhandled rejections by killing the process; a listener keeps
// them observable instead, so a strategy that leaks a rejected cache write
// FAILS the assertion below rather than the whole run.
const unhandled = [];
process.on('unhandledRejection', (reason) => { unhandled.push(reason); });
async function flushUnhandled() {
  await new Promise((r) => setTimeout(r, 0));
  await new Promise((r) => setTimeout(r, 0));
}

/**
 * A Cache API stand-in: per-name stores, plus switches for the failure modes a
 * real browser produces (quota-exceeded writes, an unusable cache storage, a
 * request shape `cache.match` refuses).
 */
function makeCaches(opts) {
  opts = opts || {};
  const stores = new Map();
  const api = {
    _stores: stores,
    _openCalls: 0,
    async open(name) {
      api._openCalls++;
      if (opts.openRejects) throw new DOMExceptionShim('Cache storage unavailable');
      if (!stores.has(name)) stores.set(name, new Map());
      return {
        match: async (req) => {
          if (opts.matchRejects) throw new TypeError('Unusable request');
          const hit = stores.get(name).get(typeof req === 'string' ? req : req.url);
          return hit ? hit.clone() : undefined;
        },
        put: (req, res) => {
          if (opts.putRejects) return Promise.reject(new Error('QuotaExceededError'));
          stores.get(name).set(typeof req === 'string' ? req : req.url, res);
          return Promise.resolve();
        },
        // A REAL delete: the worker prunes the photo cache by entry count and
        // forgets a photo the page says it could not paint, so a no-op here
        // would let both go untested.
        delete: async (req) => {
          const key = typeof req === 'string' ? req : req.url;
          return stores.get(name).delete(key);
        },
        keys: async () => [...stores.get(name).keys()],
      };
    },
    async keys() { return [...stores.keys()]; },
    async delete() { return true; },
    /** The store for a cache name, created on demand so a test can seed it
     *  before any request has run. */
    _entries(name) {
      if (!stores.has(name)) stores.set(name, new Map());
      return stores.get(name);
    },
  };
  return api;
}

function DOMExceptionShim(message) {
  const e = new Error(message);
  e.name = 'InvalidStateError';
  return e;
}

/** A response that LOOKS like a cross-origin fetch result: readable, and typed
 *  'cors' — exactly what the bug handed back to a no-cors <img>. */
function corsTypedResponse(body, contentType, status) {
  const res = new Response(body, {
    status: status || 200,
    headers: contentType ? { 'Content-Type': contentType } : undefined,
  });
  Object.defineProperty(res, 'type', { value: 'cors', configurable: true });
  return res;
}

/** What a plain (no-cors) fetch actually returns: opaque — status 0, headers
 *  and body unreadable. `new Response()` cannot produce one, so the harness
 *  models it, and tests that rely on it assert the TYPE (a real opaque tile
 *  cannot be inspected, which is why the worker never caches this path). */
function opaqueResponse(body) {
  return {
    type: 'opaque',
    status: 0,
    statusText: '',
    ok: false,
    headers: new Headers(),
    arrayBuffer: async () => body,
    text: async () => '',
    clone() { return opaqueResponse(body); },
  };
}

/**
 * Load the real sw.js. `fetchPlan` decides what the mocked fetch does per call:
 *   { cors: 'image' | 'html' | 'notok' | 'throw', plain: 'ok' | 'throw',
 *     shellModule: 'ok' | 'html' | '404' | 'throw',
 *     document: 'shell' | 'json' | 'notok' | 'throw',
 *     artwork: 'ok' | 'html' | 'throw' }
 * Every fetch is recorded so the tests can assert what was requested.
 */
function loadSw(overrides) {
  overrides = overrides || {};
  const listeners = {};
  const calls = [];
  const cachesApi = makeCaches(overrides.cacheOpts);
  const sandbox = {
    console,
    URL,
    Request,
    Response,
    Headers,
    TextEncoder,
    caches: cachesApi,
    // The browser's own offline claim. `onLine: false` is what a phone with no
    // signal reports, and it is the one case the worker must not wait through.
    navigator: { onLine: overrides.onLine !== false },
    // The classifier resolves same-origin against the page origin, which in a
    // worker is the client's origin — the sandbox has to provide it.
    location: { origin: ORIGIN },
    setTimeout,
    clearTimeout,
    fetch: async (req) => {
      const url = typeof req === 'string' ? req : req.url;
      const mode = typeof req === 'string' ? 'default' : req.mode;
      calls.push({ url, mode, cacheMode: typeof req === 'string' ? null : req.cache });
      const plan = overrides.fetchPlan || {};
      // The dev-server marker the worker probes for. A real Vite dev server
      // answers /@vite/client with JavaScript; production answers 404 (or the
      // app's HTML fallback) — which is how the worker tells the two apart.
      if (url.indexOf('/@vite/client') !== -1) {
        const kind = plan.devClient || 'missing';
        if (kind === 'throw') throw new TypeError('Failed to fetch');
        if (kind === 'js') return corsTypedResponse('export const c = 1;', 'text/javascript; charset=utf-8');
        if (kind === 'html') return corsTypedResponse('<html><body>index</body></html>', 'text/html; charset=utf-8');
        return corsTypedResponse('<html><body>not found</body></html>', 'text/html; charset=utf-8', 404);
      }
      // The shell's root-level ESM entries (mirrored build output outside dev).
      if (url.indexOf('/src/utils/') !== -1) {
        if (plan.shellModule === 'throw') throw new TypeError('Failed to fetch');
        if (plan.shellModule === '404') return corsTypedResponse('<html>404</html>', 'text/html', 404);
        if (plan.shellModule === 'html') return corsTypedResponse('<html>maintenance</html>', 'text/html; charset=utf-8');
        return corsTypedResponse('window.MAP_CONFIG = { tile: 1 };', 'application/javascript; charset=utf-8');
      }
      if (mode === 'cors') {
        const kind = plan.cors || 'image';
        if (kind === 'throw') throw new TypeError('Failed to fetch');
        if (kind === 'html') return corsTypedResponse(HTML_BYTES, 'text/html; charset=utf-8');
        if (kind === 'notok') return corsTypedResponse(HTML_BYTES, 'image/png', 429);
        if (kind === 'weirdstatus') {
          // A misbehaving host can send a status line the Response constructor
          // rejects; rebuilding must not throw (that would fall into the
          // opaque fallback and hand the <img> a response it cannot use).
          return {
            ok: true,
            status: 200,
            statusText: 'bad\nstatus',
            headers: new Headers({ 'Content-Type': 'image/png' }),
            arrayBuffer: async () => PNG_BYTES,
            clone: () => corsTypedResponse(PNG_BYTES, 'image/png'),
            type: 'cors',
          };
        }
        return corsTypedResponse(PNG_BYTES, 'image/png');
      }
      if (plan.plain === 'throw') throw new TypeError('Failed to fetch');
      // A static asset behind an origin that never answers (a booting host):
      // the fetch stays pending, exactly like a cold start past the event budget.
      if (plan.plain === 'hang') return new Promise(() => {});
      if (plan.plain === 'slow') {
        return new Promise((resolve) => setTimeout(
          () => resolve(new Response(SVG_BYTES, { headers: { 'Content-Type': 'image/svg+xml' } })),
          40));
      }
      if (plan.plain === '503') return new Response('<html>outage</html>', { status: 503, statusText: 'Service Unavailable', headers: { 'Content-Type': 'text/html; charset=utf-8' } });
      // The app's image-based backdrop artwork, precached at install. Reached
      // only after the offline switch above, so `plain: 'throw'` takes it down
      // with everything else (an offline install caches nothing).
      if (url.indexOf('/assets/svg/') !== -1) {
        const kind = plan.artwork || 'ok';
        if (kind === 'throw') throw new TypeError('Failed to fetch');
        if (kind === 'html') return new Response('<html>not an image</html>', { headers: { 'Content-Type': 'text/html; charset=utf-8' } });
        if (kind === '503') return new Response('<html>outage</html>', { status: 503, statusText: 'Service Unavailable', headers: { 'Content-Type': 'text/html; charset=utf-8' } });
        return new Response(SVG_BYTES, { headers: { 'Content-Type': 'image/svg+xml' } });
      }
      // Shell graph members (the module/style/font graph the shell boots with).
      // Only reached when a document body actually references them, so every
      // other test's call list is unchanged.
      const pathname = (() => { try { return new URL(url).pathname; } catch (_) { return ''; } })();
      if (/^\/js\//.test(pathname)) {
        const kind = plan.graph || 'ok';
        if (kind === 'throw') throw new TypeError('Failed to fetch');
        if (kind === 'html') return corsTypedResponse('<html>maintenance</html>', 'text/html; charset=utf-8');
        const bodies = plan.graphBodies || {};
        const body = Object.prototype.hasOwnProperty.call(bodies, pathname) ? bodies[pathname] : 'export const x = 1;\n';
        return corsTypedResponse(body, 'text/javascript; charset=utf-8');
      }
      if (/^\/styles\//.test(pathname)) {
        if (plan.graph === 'throw') throw new TypeError('Failed to fetch');
        return corsTypedResponse('body{color:red}', 'text/css; charset=utf-8');
      }
      // The shell DOCUMENT (the worker's scope root) — fetched plain at install,
      // or as the navigation itself. Simulated AFTER the plain-throw switch, so a
      // test that takes the network down still takes it down here.
      if (url === ORIGIN + '/' || url === ORIGIN + '/index.html') {
        const kind = plan.document || 'shell';
        if (kind === 'throw') throw new TypeError('Failed to fetch');
        if (kind === 'notok') return corsTypedResponse('<html>500</html>', 'text/html; charset=utf-8', 500);
        if (kind === '503') return corsTypedResponse('<html>Reconnecting to your data</html>', 'text/html; charset=utf-8', 503);
        if (kind === 'json') return corsTypedResponse('{"ok":true}', 'application/json');
        if (kind === 'graph') {
          return corsTypedResponse('<html><body>shell'
            + '<script src="/js/a.mjs"></script><link href="/styles/app.css">'
            + '</body></html>', 'text/html; charset=utf-8');
        }
        if (kind === 'graph-relative') {
          // The built shell writes these the way it really does: relative.
          return corsTypedResponse('<html><body>shell'
            + '<script src="js/rel.mjs"></script><link href="styles/rel.css">'
            + '</body></html>', 'text/html; charset=utf-8');
        }
        return corsTypedResponse('<html><body>shell</body></html>', 'text/html; charset=utf-8');
      }
      return opaqueResponse(PNG_BYTES);
    },
    self: {
      addEventListener: (type, fn) => { (listeners[type] = listeners[type] || []).push(fn); },
      skipWaiting: () => {},
      clients: { claim: async () => {}, matchAll: async () => [], openWindow: async () => {} },
      registration: { showNotification: async () => {} },
      // A real worker global has self.location (the worker's own URL); the
      // install probe builds its absolute /@vite/client URL from it.
      location: { href: ORIGIN + '/sw.js', origin: ORIGIN },
    },
  };
  vm.createContext(sandbox);
  vm.runInContext(stripEsm(CACHE_SRC) + '\n' + stripEsm(SW_SRC), sandbox, { filename: 'sw.js' });
  overrides.fetchPlan = overrides.fetchPlan || {};
  return { sandbox, listeners, calls, caches: cachesApi, plan: overrides.fetchPlan };
}

/** Drive a lifecycle event (install / activate) the way the browser does and
 *  wait for what it asked the runtime to keep alive — the worker resolves the
 *  dev-vs-production question inside install's waitUntil. */
function fireLifecycle(sw, type) {
  const waits = [];
  const event = { waitUntil: (p) => waits.push(p) };
  (sw.listeners[type] || []).forEach((fn) => fn(event));
  return Promise.all(waits);
}

/** Drive the shipping fetch listener the way the browser does. */
function dispatch(sw, requestLike) {
  const request = typeof requestLike === 'string' ? requestLike : requestLike;
  const event = {
    request,
    waitUntil: () => {},
    _responded: null,
    respondWith(promise) { event._responded = promise; },
  };
  (sw.listeners.fetch || []).forEach((fn) => fn(event));
  return {
    responded: event._responded !== null,
    response: event._responded,
  };
}

/** A navigation request. `Request` refuses mode 'navigate' outside a browser
 *  (only the browser sets it), and the worker only reads method/url/mode/
 *  destination — so the harness passes the same shape the browser would. */
function navigateRequest(url) {
  return { url: url, method: 'GET', mode: 'navigate', destination: 'document' };
}

function tileRequest(url) {
  return new Request(url || TILE_URL, { mode: 'no-cors' });
}

/** A `<script type="module">` request: same-origin (module scripts are always
 *  fetched CORS), destination 'script'. `Request` refuses to set destination
 *  (only the browser sets it), so this passes the same shape the browser would,
 *  exactly like navigateRequest above. */
function scriptRequest(url) {
  return { url: url, method: 'GET', mode: 'cors', destination: 'script', cache: 'default' };
}

/** A static asset request (an `<img>` or a stylesheet), same shape the browser
 *  hands the worker. */
function staticAssetRequest(url) {
  return { url: url, method: 'GET', mode: 'no-cors', destination: 'image', cache: 'default' };
}

// ── Harness ────────────────────────────────────────────────────────────
let passed = 0;
let failed = 0;
async function t(name, fn) {
  try {
    await fn();
    passed++;
  } catch (e) {
    failed++;
    console.log(`  \u2717 ${name} \u2014 ${e.message}`);
  }
}

function bodyText(res) {
  return res.text();
}

(async function run() {
  console.log('\n1. Tiles: cache-first, and every answer the caller can actually use');

  await t('a cached tile is served from the cache without touching the network', async () => {
    const sw = loadSw({});
    const request = tileRequest();
    sw.caches._entries('td-tiles-' + sw.sandbox.CACHE_VERSION).set(request.url, corsTypedResponse(PNG_BYTES, 'image/png'));
    const out = dispatch(sw, request);
    assert.ok(out.responded, 'the tile request must be handled by the worker');
    const res = await out.response;
    assert.strictEqual(res.status, 200, 'the cached tile is returned');
    assert.deepStrictEqual(sw.calls, [], 'no network call for a cache hit');
  });

  await t('a tile miss returns a mode-compatible image AND stores a verified copy', async () => {
    const sw = loadSw({ fetchPlan: { cors: 'image' } });
    const out = dispatch(sw, tileRequest());
    const res = await out.response;
    assert.strictEqual(res.status, 200, 'the tile loads');
    assert.strictEqual(res.headers.get('content-type'), 'image/png', '...as an image');
    assert.notStrictEqual(res.type, 'cors',
      'a cors response may not answer a no-cors <img> request (the reported bug)');
    assert.strictEqual(res.type, 'default', 'the tile is rebuilt, so it fits every request mode');
    const stored = sw.caches._entries('td-tiles-' + sw.sandbox.CACHE_VERSION).get(TILE_URL);
    assert.ok(stored, 'the verified tile is cached for offline use');
    assert.deepStrictEqual(sw.calls.map((c) => c.mode), ['cors'],
      'the tile is verified through a CORS-mode fetch');
  });

  await t('a non-image answer (rate limit / over-zoom) never hands its body to the image request', async () => {
    for (const kind of ['html', 'notok']) {
      const sw = loadSw({ fetchPlan: { cors: kind } });
      const out = dispatch(sw, tileRequest());
      const res = await out.response;
      const body = await bodyText(res);
      assert.strictEqual(body, '', `a ${kind} answer must not hand HTML to the <img> (ORB blocks it)`);
      assert.ok(res.status === 429 || res.status === 502, 'the upstream status is preserved');
      assert.strictEqual(sw.caches._entries('td-tiles-' + sw.sandbox.CACHE_VERSION).size, 0,
        'an unverified answer is never cached');
    }
  });

  await t('a hostile status line cannot break the rebuild (nor smuggle a body through)', async () => {
    const sw = loadSw({ fetchPlan: { cors: 'weirdstatus' } });
    const res = await dispatch(sw, tileRequest()).response;
    assert.strictEqual(res.status, 200, 'the tile still resolves');
    assert.strictEqual(res.type, 'default', '...as the rebuilt image, not the opaque fallback');
    assert.strictEqual(res.headers.get('content-type'), 'image/png', '...still typed as an image');
    // The Response constructor rejects a status line with a control character,
    // which would throw the rebuild into the opaque fallback above.
    assert.throws(() => new Response('x', { status: 200, statusText: 'bad\nstatus' }),
      'the browser rule this guards against is real');
    assert.strictEqual(sw.sandbox.safeStatusText('bad\nstatus'), '', 'the hostile status line is dropped');
    assert.strictEqual(sw.sandbox.safeStatusText('Not Found'), 'Not Found', 'a normal one is kept');
  });

  await t('an unusable cache write (quota) does not fail the tile', async () => {
    unhandled.length = 0;
    const sw = loadSw({ fetchPlan: { cors: 'image' }, cacheOpts: { putRejects: true } });
    const out = dispatch(sw, tileRequest());
    const res = await out.response;
    assert.strictEqual(res.status, 200, 'the tile still loads while the cache is full');
    assert.notStrictEqual(res.type, 'cors', '...and is still mode-compatible');
    await flushUnhandled();
    assert.deepStrictEqual(unhandled.map((r) => String(r && r.message || r)), [],
      'the rejected cache write is handled, not leaked (an unhandled rejection is a dead request)');
  });

  await t('an unusable Cache API (open/match) degrades to the network, never to a dead request', async () => {
    unhandled.length = 0;
    for (const cacheOpts of [{ openRejects: true }, { matchRejects: true }]) {
      const sw = loadSw({ fetchPlan: { cors: 'image' }, cacheOpts });
      const out = dispatch(sw, tileRequest());
      const res = await out.response;
      assert.strictEqual(res.status, 200, 'the tile still loads');
      // The STRATEGY degrades, not just the safety net: the tile is still the
      // verified, rebuilt image ('default' type), not an opaque pass-through.
      assert.strictEqual(res.type, 'default', 'the strategy itself degrades gracefully');
      assert.strictEqual(res.headers.get('content-type'), 'image/png', '...still verifying the tile');
    }
    await flushUnhandled();
    assert.deepStrictEqual(unhandled, [], 'no cache rejection escapes the strategy');
  });

  await t('a CORS failure falls back to a plain fetch, a total failure to an explicit 504', async () => {
    const fallback = loadSw({ fetchPlan: { cors: 'throw', plain: 'ok' } });
    const viaFallback = await dispatch(fallback, tileRequest()).response;
    assert.strictEqual(viaFallback.type, 'opaque',
      'a host without CORS headers still serves the tile (opaque — displays, unverifiable)');
    assert.deepStrictEqual(fallback.calls.map((c) => c.mode), ['cors', 'no-cors'],
      'the fallback re-requests with the original (no-cors) mode');
    assert.strictEqual(fallback.caches._entries('td-tiles-' + fallback.sandbox.CACHE_VERSION).size, 0,
      'an unverifiable opaque response is never cached');

    const offline = loadSw({ fetchPlan: { cors: 'throw', plain: 'throw' } });
    const res = await dispatch(offline, tileRequest()).response;
    assert.strictEqual(res.status, 504, 'offline with nothing cached is an explicit 504');
  });

  console.log('\n2. The fetch event always ends with a response');

  await t('a strategy that rejects still answers (belt-and-braces net)', async () => {
    unhandled.length = 0;
    const sw = loadSw({});
    const netted = await sw.sandbox.settleWithResponse(Promise.reject(new Error('boom')), tileRequest());
    assert.strictEqual(netted.type, 'opaque', 'the rejection is converted into the network response');
    const offline = loadSw({ fetchPlan: { cors: 'throw', plain: 'throw' } });
    const netless = await offline.sandbox.settleWithResponse(
      Promise.reject(new Error('boom')),
      new Request('https://a.tile.openstreetmap.org/13/4004/3133.png')
    );
    assert.strictEqual(await bodyText(netless), '', 'and to a body-less 504 when the network is gone too');
    await flushUnhandled();
    assert.deepStrictEqual(unhandled, [], 'the swallowed rejection is not leaked');
  });

  await t('API, non-GET and non-tile cross-origin traffic is never intercepted', async () => {
    const sw = loadSw({});
    assert.strictEqual(dispatch(sw, ORIGIN + '/api/auth/check').responded, false,
      'API responses are never served from the worker');
    assert.strictEqual(dispatch(sw, new Request(ORIGIN + '/api/rpc', { method: 'POST' })).responded, false,
      'mutations are never intercepted');
    assert.strictEqual(dispatch(sw, new Request('https://example.com/logo.png', { mode: 'no-cors' })).responded, false,
      'a non-tile third party is left alone');
  });

  console.log('\n3. Static assets + shell navigation');

  await t('static uses stale-while-revalidate and survives a failing network write', async () => {
    unhandled.length = 0;
    const url = ORIGIN + '/js/offline-cache.mjs';

    // Network answers: the caller gets the FRESH copy, and it replaces the
    // cached one for the next load.
    const fresh = loadSw({});
    fresh.caches._entries('td-static-' + fresh.sandbox.CACHE_VERSION + '-dev')
      .set(url, new Response('cached-body', { headers: { 'Content-Type': 'text/javascript' } }));
    const served = await dispatch(fresh, new Request(url)).response;
    const servedBody = await bodyText(served);
    assert.ok(servedBody && servedBody !== 'cached-body', 'the network copy wins while online');
    assert.ok(fresh.caches._entries('td-static-' + fresh.sandbox.CACHE_VERSION + '-dev').get(url),
      '...and a successful response is stored for the next load');

    // Network down AND the cache refuses the write: the cached copy is still
    // served and nothing rejects into the event.
    const offline = loadSw({ fetchPlan: { cors: 'throw' }, cacheOpts: { putRejects: true } });
    offline.caches._entries('td-static-' + offline.sandbox.CACHE_VERSION + '-dev')
      .set(url, new Response('cached-body', { headers: { 'Content-Type': 'text/javascript' } }));
    const fallback = await dispatch(offline, new Request(url)).response;
    assert.strictEqual(await bodyText(fallback), 'cached-body', 'the cached copy is served offline');
    await flushUnhandled();
    assert.deepStrictEqual(unhandled, [], 'the failed cache write is handled');
  });

  await t('a hung network answers inside the worker budget, not the browser cut-off', async () => {
    unhandled.length = 0;
    const url = ORIGIN + '/assets/svg/plugins/briefing.svg';
    // A booting origin never answers. Chrome aborts the fetch event after ~30 s
    // and reports it as "A ServiceWorker intercepted the request and encountered
    // an unexpected error" AT THE respondWith LINE — a worker-shaped message for
    // an origin that is simply slow — so the strategy has to settle on its own.
    const cached = loadSw({ fetchPlan: { plain: 'hang' } });
    const cacheName = 'td-static-' + cached.sandbox.CACHE_VERSION + '-dev';
    cached.caches._entries(cacheName)
      .set(url, new Response(SVG_BYTES, { headers: { 'Content-Type': 'image/svg+xml' } }));
    const res = await cached.sandbox.staleWhileRevalidate(staticAssetRequest(url), cacheName, 20);
    assert.strictEqual(res.status, 200, 'the cached asset answers while the origin is still booting');
    assert.ok(/<svg/.test(await bodyText(res)), '...with its own body');

    const cold = loadSw({ fetchPlan: { plain: 'hang' } });
    const res2 = await cold.sandbox.staleWhileRevalidate(
      staticAssetRequest(url), 'td-static-' + cold.sandbox.CACHE_VERSION + '-dev', 20);
    assert.strictEqual(res2.status, 504, 'an uncached asset fails fast and cleanly');
    assert.strictEqual(await bodyText(res2), '', '...with no body an <img> could misread');
    await flushUnhandled();
    assert.deepStrictEqual(unhandled, [], 'the abandoned fetch does not leak a rejection');
  });

  await t('an answer that arrives after the budget is still cached for next time', async () => {
    const url = ORIGIN + '/assets/svg/plugins/briefing.svg';
    const sw = loadSw({ fetchPlan: { plain: 'slow' } });
    const cacheName = 'td-static-' + sw.sandbox.CACHE_VERSION + '-dev';
    const res = await sw.sandbox.staleWhileRevalidate(staticAssetRequest(url), cacheName, 10);
    assert.strictEqual(res.status, 504, 'the caller is not made to wait past the budget');
    await new Promise((r) => setTimeout(r, 80));
    const stored = sw.caches._entries(cacheName).get(url);
    assert.ok(stored, 'the late answer fills the cache, so the next load is a hit');
    assert.strictEqual(stored.headers.get('content-type'), 'image/svg+xml', '...as the asset it really is');
  });

  await t('shell navigation is network-first, then the cached shell, then an offline page', async () => {
    const sw = loadSw({ fetchPlan: { plain: 'throw' } });
    const cachedShell = new Response('<html>shell</html>', { headers: { 'Content-Type': 'text/html' } });
    sw.caches._entries(shellCacheFor(sw.sandbox)).set(ORIGIN + '/', cachedShell);
    const res = await dispatch(sw, navigateRequest(ORIGIN + '/')).response;
    assert.strictEqual(await bodyText(res), '<html>shell</html>', 'the cached shell boots offline');

    const cold = loadSw({ fetchPlan: { plain: 'throw' } });
    const res2 = await dispatch(cold, navigateRequest(ORIGIN + '/')).response;
    const html = await bodyText(res2);
    assert.ok(/You&#39;re offline|You're offline/.test(html), 'a cold offline reload gets the offline page');
  });

  await t('a 503 outage page falls back to the cached shell for navigation', async () => {
    const sw = loadSw({ fetchPlan: { document: '503' } });
    sw.caches._entries(shellCacheFor(sw.sandbox)).set(ORIGIN + '/', new Response('<html>shell</html>', { headers: { 'Content-Type': 'text/html' } }));
    const res = await dispatch(sw, navigateRequest(ORIGIN + '/')).response;
    assert.strictEqual(await bodyText(res), '<html>shell</html>', 'cached shell boots instead of outage page');
  });

  await t('a 503 outage page is shown when no cached shell exists', async () => {
    const sw = loadSw({ fetchPlan: { document: '503' } });
    const res = await dispatch(sw, navigateRequest(ORIGIN + '/')).response;
    assert.strictEqual(res.status, 503, 'no cached shell means the real outage page is shown');
  });

  await t('an offline reload boots from the cached shell without waiting for the origin', async () => {
    unhandled.length = 0;
    const sw = loadSw({ fetchPlan: { plain: 'hang' }, onLine: false });
    sw.caches._entries(shellCacheFor(sw.sandbox))
      .set(ORIGIN + '/', new Response('<html>shell</html>', { headers: { 'Content-Type': 'text/html' } }));
    const started = Date.now();
    const res = await dispatch(sw, navigateRequest(ORIGIN + '/')).response;
    const elapsed = Date.now() - started;
    assert.strictEqual(await bodyText(res), '<html>shell</html>',
      'the cached shell boots while the origin never answers');
    assert.ok(elapsed < 250, 'and it is on the next tick, not after the budget (took ' + elapsed + ' ms)');
    // The revalidation still happens — offline is a claim, not a promise.
    await new Promise((r) => setTimeout(r, 30));
    assert.ok(sw.calls.some((c) => c.url.indexOf(ORIGIN + '/') === 0),
      'the worker still asks the network behind the answer');
    await flushUnhandled();
    assert.deepStrictEqual(unhandled, [], 'the hanging revalidation leaks nothing');
  });

  await t('an offline asset answers from the cache immediately, not after 8 s', async () => {
    const url = ORIGIN + '/assets/svg/plugins/briefing.svg';
    const sw = loadSw({ fetchPlan: { plain: 'hang' }, onLine: false });
    const cacheName = 'td-static-' + sw.sandbox.CACHE_VERSION + '-dev';
    sw.caches._entries(cacheName)
      .set(url, new Response(SVG_BYTES, { headers: { 'Content-Type': 'image/svg+xml' } }));
    const started = Date.now();
    const res = await dispatch(sw, staticAssetRequest(url)).response;
    const elapsed = Date.now() - started;
    assert.strictEqual(res.status, 200, 'the cached asset answers');
    assert.ok(/<svg/.test(await bodyText(res)), '...with its own body');
    assert.ok(elapsed < 250, 'without the network budget first (took ' + elapsed + ' ms)');
    await flushUnhandled();
  });

  await t('a cached shell answers inside the budget when the origin hangs', async () => {
    const sw = loadSw({ fetchPlan: { plain: 'hang' } });
    const shellCache = shellCacheFor(sw.sandbox);
    sw.caches._entries(shellCache)
      .set(ORIGIN + '/', new Response('<html>shell</html>', { headers: { 'Content-Type': 'text/html' } }));
    const res = await sw.sandbox.networkFirst(navigateRequest(ORIGIN + '/'), shellCache, 20);
    assert.strictEqual(await bodyText(res), '<html>shell</html>',
      'the cached document answers while the origin is still booting');
    // …and an UNCACHED navigation still waits for the network: the budget is a
    // fallback for a copy we hold, not a way to give up on a first visit.
    const cold = loadSw({ fetchPlan: { plain: 'slow' } });
    const res2 = await cold.sandbox.networkFirst(
      navigateRequest(ORIGIN + '/'), shellCacheFor(cold.sandbox), 20);
    assert.strictEqual(res2.status, 200, 'a first visit still gets the real document');
    assert.ok(!/<html>shell<\/html>/.test(await bodyText(res2)), '...not a stale stand-in');
    await flushUnhandled();
  });

  await t('an uncached static miss gets a longer budget than a cached hit', () => {
    // A booting Render instance can take longer than 8 s to serve the module
    // graph; the short budget is only a fallback for a cached copy. An uncached
    // miss used to answer 504 after 8 s, which Firefox reports as
    // "Failed to load ''" (constructed responses have an empty URL).
    assert.ok(/const STATIC_COLD_MISS_TIMEOUT_MS = 25000/.test(SW_SRC),
      'the cold-miss static budget is defined');
    assert.ok(/hit \? STATIC_NETWORK_TIMEOUT_MS : STATIC_COLD_MISS_TIMEOUT_MS/.test(SW_SRC),
      'static revalidation uses the short budget only when a cached copy exists');
  });

  console.log('\n4. Source contracts (the fix must not be edited away)');

  await t('the tile path verifies images, rebuilds the response, and never stores opaque data', () => {
    // The probe's options are pinned, not just its mode: OSM answers a tile
    // request with no Referer with 403, and a worker-initiated fetch has no
    // document referrer of its own — so `referrerPolicy: 'origin'` and
    // `credentials: 'omit'` (the pair the page-side warm already sent) are part
    // of the contract, not decoration.
    assert.ok(/new Request\(request\.url, \{[^}]*mode: 'cors'[^}]*\}\)/.test(SW_SRC),
      'tiles are still verified through a CORS re-fetch');
    assert.ok(/new Request\(request\.url, \{[^}]*referrerPolicy: 'origin'[^}]*\}\)/.test(SW_SRC)
      && /new Request\(request\.url, \{[^}]*credentials: 'omit'[^}]*\}\)/.test(SW_SRC),
      '...sending an origin Referer and no credentials to the tile host');
    assert.ok(/isImageContentType\(res\.headers\.get\('content-type'\)\)/.test(SW_SRC),
      '...with the tested image content-type helper');
    assert.ok(/new Response\(await res\.arrayBuffer\(\)/.test(SW_SRC),
      '...and the verified tile is rebuilt so it can answer a no-cors request');
    assert.ok(/const write = cache\.put\(request, response\);/.test(SW_SRC)
      && /write\.catch\(\(\) => \{\}\)/.test(SW_SRC),
      'every cache write is guarded (quota must not fail a tile)');
    assert.ok(/function settleWithResponse\(strategy, req\)/.test(SW_SRC)
      && (SW_SRC.match(/settleWithResponse\(/g) || []).length === 6,
      'all five strategies are wrapped by the response net (plus its own definition)');
    // Scoped to the TILE strategy (see the photo section below): a tile host
    // allows CORS, so an opaque tile is unverifiable and never stored. A
    // product photo is the one exception, and the page evicts it when it cannot
    // paint — so the generic phrase must not appear in the tile function.
    const tileBody = (SW_SRC.match(/async function cacheFirst\(request, cacheName\)[\s\S]*?\n\}/) || [''])[0];
    assert.ok(tileBody.length > 200 && tileBody.indexOf("res.type === 'opaque'") === -1,
      'opaque responses are still never cached by the TILE strategy');
  });

  console.log('\n5. Shell modules: cached outside dev, never behind a dev server');

  const CONFIG_URL = ORIGIN + '/src/utils/Config.mjs';
  const staticCacheName = (sw) => 'td-static-' + sw.sandbox.CACHE_VERSION + '-dev';
  // The classifier is concatenated into the same vm context, so its top-level
  // `var SHELL_MODULE_PATHS` is a global there — read it that way rather than
  // through window.OfflineCache (a real worker has no window).
  const shellPaths = (sw) => sw.sandbox.SHELL_MODULE_PATHS;

  await t('outside dev, install precaches the shell ESM entries (no page load needed)', async () => {
    const sw = loadSw({ fetchPlan: { devClient: 'missing', plain: 'ok' } });
    await fireLifecycle(sw, 'install');
    const probe = sw.calls.filter((c) => c.url.indexOf('/@vite/client') !== -1);
    assert.strictEqual(probe.length, 1, 'install asks the origin whether a dev server is serving it');
    assert.strictEqual(probe[0].cacheMode, 'no-store', '...without leaving the marker in the HTTP cache');
    const store = sw.caches._entries(staticCacheName(sw));
    const paths = shellPaths(sw);
    assert.ok(paths.indexOf('/src/utils/Config.mjs') !== -1 && paths.indexOf('/src/utils/Theme.mjs') !== -1,
      'the shell\u2019s two root-level entries are on the list');
    paths.forEach((p) => assert.ok(store.has(ORIGIN + p), 'precached ' + p));
  });

  await t('a shell module is served from the network online, the cache offline', async () => {
    const online = loadSw({ fetchPlan: { devClient: 'missing', plain: 'ok' } });
    await fireLifecycle(online, 'install');
    const out = dispatch(online, scriptRequest(CONFIG_URL));
    assert.ok(out.responded, 'the shell module is handled (this is the offline-boot fix)');
    assert.ok(/MAP_CONFIG/.test(await bodyText(await out.response)),
      'online the FRESH file answers (static is stale-while-revalidate, never stale-first)');

    // Offline: the network is gone, so the cached copy has to boot the shell.
    const offline = loadSw({ fetchPlan: { devClient: 'missing', plain: 'throw' } });
    offline.caches._entries(staticCacheName(offline)).set(CONFIG_URL,
      new Response('window.MAP_CONFIG = { tile: 1 };', { headers: { 'Content-Type': 'application/javascript' } }));
    await fireLifecycle(offline, 'install');
    const res = await dispatch(offline, scriptRequest(CONFIG_URL)).response;
    assert.ok(/MAP_CONFIG/.test(await bodyText(res)),
      'offline the cached module answers, so window.MAP_CONFIG survives the boot');
    assert.notStrictEqual(res.status, 504, '...and the request is not the bare offline 504');
  });

  await t('a non-JavaScript body is never pinned into the cache (a mid-deploy HTML page)', async () => {
    const sw = loadSw({ fetchPlan: { devClient: 'missing', plain: 'ok', shellModule: 'html' } });
    await fireLifecycle(sw, 'install');
    const keys = [...sw.caches._entries(staticCacheName(sw)).keys()];
    shellPaths(sw).forEach((p) => assert.ok(keys.indexOf(ORIGIN + p) === -1,
      'a 200 text/html answer at ' + p + ' is not stored (the browser would refuse it, with nosniff)'));
    // The artwork list is the only other thing install puts in this cache.
    assert.deepStrictEqual(keys.filter((k) => k.indexOf('/assets/svg/') === -1), [],
      'nothing beyond the artwork list was stored');
  });

  await t('behind a dev server they are left alone AND never cached', async () => {
    const sw = loadSw({ fetchPlan: { devClient: 'js', plain: 'ok' } });
    await fireLifecycle(sw, 'install');
    assert.strictEqual(sw.caches._entries(staticCacheName(sw)).size, 0,
      'nothing is precached when the origin answers the HMR client with JavaScript');
    assert.strictEqual(dispatch(sw, scriptRequest(CONFIG_URL)).responded, false,
      'the live module request is not intercepted at all (HMR + the module graph stay the dev server\u2019s)');
    assert.strictEqual(dispatch(sw, scriptRequest(ORIGIN + '/src/panels/MapPanel.mjs')).responded, false,
      '...and every other /src/ module keeps the bypass it always had');
    assert.strictEqual(dispatch(sw, scriptRequest(ORIGIN + '/@vite/client')).responded, false,
      '...as does the dev server\u2019s own client');
    // The HTML fallback case: a dev server that answers the marker with HTML is
    // still a dev server by the content-type test? No \u2014 it is production
    // answering 200 text/html, which is exactly what production does.
    const prod = loadSw({ fetchPlan: { devClient: 'html', plain: 'ok' } });
    await fireLifecycle(prod, 'install');
    assert.ok(prod.caches._entries(staticCacheName(prod)).has(CONFIG_URL),
      'a non-JavaScript answer to the marker means production (the app\u2019s own HTML fallback)');
  });

  await t('an inconclusive probe keeps them out of the cache, and activate retries', async () => {
    const sw = loadSw({ fetchPlan: { devClient: 'throw', plain: 'ok' } });
    await fireLifecycle(sw, 'install');
    assert.strictEqual(sw.caches._entries(staticCacheName(sw)).size, 0,
      'an unknown mode caches nothing (the safe direction)');
    // An unknown verdict still ANSWERS a shell-module request (cache if there,
    // network if not — see shellModuleWhileUnknown: a restarted worker has to
    // boot an offline app), but it must never pin what it cannot vouch for.
    const unknown = dispatch(sw, scriptRequest(CONFIG_URL));
    assert.ok(unknown.responded, '...while still answering a shell module');
    await unknown.response;
    assert.strictEqual(sw.caches._entries(staticCacheName(sw)).size, 0,
      '...and storing nothing from it');
    // The origin answers properly before activate: the retry resolves it.
    sw.plan.devClient = 'missing';
    await fireLifecycle(sw, 'activate');
    assert.ok(sw.caches._entries(staticCacheName(sw)).has(CONFIG_URL),
      'activate retries, so a transient install-time failure heals in the same generation');
  });

  console.log('\n5b. Shell document: the FIRST offline boot needs no prior navigation');
  // The page that registers the worker was never controlled by it, so a
  // navigation response is only stored once the user navigates again while
  // controlled. The first-ever offline reload therefore found an EMPTY shell
  // cache and met the minimal offline page — even with every module it needs
  // already cached. The document is now precached at install, next to them.
  const shellCacheName = (sw) => 'td-shell-' + sw.sandbox.CACHE_VERSION + '-dev';
  const ROOT = ORIGIN + '/';

  await t('outside dev, install precaches the shell document itself', async () => {
    const sw = loadSw({ fetchPlan: { devClient: 'missing', plain: 'ok' } });
    await fireLifecycle(sw, 'install');
    const docCalls = sw.calls.filter((c) => c.url === ROOT);
    assert.strictEqual(docCalls.length, 1, 'install asks the scope root for the document');
    assert.strictEqual(docCalls[0].cacheMode, 'no-store',
      '...without leaving the marker in the HTTP cache');
    assert.strictEqual(docCalls[0].mode, 'same-origin',
      '...as a same-origin request, so the session that serves the shell is carried');
    assert.ok(sw.caches._entries(shellCacheName(sw)).has(ROOT),
      'the document is pinned under the URL a boot actually navigates to');
  });

  await t('the first offline boot is served by that document, with no navigation behind it', async () => {
    const sw = loadSw({ fetchPlan: { devClient: 'missing', plain: 'ok' } });
    await fireLifecycle(sw, 'install');
    // The network is gone AND the user has never navigated while controlled.
    sw.plan.plain = 'throw';
    sw.plan.document = 'throw';
    const body = await bodyText(await dispatch(sw, navigateRequest(ROOT)).response);
    assert.strictEqual(body, '<html><body>shell</body></html>',
      'the precached document answers, so the first offline run boots the app');
    assert.ok(!/You&#39;re offline|You're offline/.test(body),
      '...instead of the minimal offline page');
  });

  await t('a non-HTML answer at the scope root is never pinned as the boot page', async () => {
    const json = loadSw({ fetchPlan: { devClient: 'missing', plain: 'ok', document: 'json' } });
    await fireLifecycle(json, 'install');
    assert.strictEqual(json.caches._entries(shellCacheName(json)).size, 0,
      "a JSON body answered for '/' must not become the offline boot page");
    const notok = loadSw({ fetchPlan: { devClient: 'missing', plain: 'ok', document: 'notok' } });
    await fireLifecycle(notok, 'install');
    assert.strictEqual(notok.caches._entries(shellCacheName(notok)).size, 0,
      '...neither may an error status (the next online navigation fills it)');
  });

  await t('behind a dev server the document stays the dev server\u2019s', async () => {
    const sw = loadSw({ fetchPlan: { devClient: 'js', plain: 'ok' } });
    await fireLifecycle(sw, 'install');
    assert.strictEqual(sw.calls.filter((c) => c.url === ROOT).length, 0,
      'the live dev shell is never fetched, let alone cached (a stale dev shell is the trap)');
    assert.strictEqual(sw.caches._entries(shellCacheName(sw)).size, 0, '...so the shell cache stays empty');
  });

  console.log('\n5c. Backdrop artwork: the chosen background survives a cold offline run');
  // User report: "dashboard if no connection to the server we do not load our
  // normal bg". Every backdrop mode except the robot wallpaper is pure CSS (a
  // gradient or a data: URI), so the wallpaper is the ONE ambient image the
  // dashboard pulls — and static is stale-while-revalidate, i.e. an asset is
  // only in the cache after a fetch this worker CONTROLLED. The load that
  // registered the worker was not controlled, so a first-ever offline run found
  // an empty static cache and the backdrop URL 404'd in the CSS.
  const artworkUrl = (p) => new URL(p, ORIGIN + '/sw.js').href;
  const ART = artworkUrl('/assets/svg/wallpaper 2.svg');

  await t('outside dev, install precaches the backdrop artwork', async () => {
    const sw = loadSw({ fetchPlan: { devClient: 'missing', plain: 'ok' } });
    await fireLifecycle(sw, 'install');
    const paths = sw.sandbox.SHELL_BACKDROP_ASSETS;
    assert.ok(Array.isArray(paths) && paths.length >= 1, 'the artwork list is not empty');
    const store = sw.caches._entries(staticCacheName(sw));
    paths.forEach((p) => assert.ok(store.has(artworkUrl(p)), 'precached ' + p));
    const req = sw.calls.filter((c) => c.url.indexOf('/assets/svg/') !== -1);
    assert.strictEqual(req.length, paths.length, 'each artwork path is fetched exactly once');
    assert.strictEqual(req[0].cacheMode, 'no-store', '...without leaving a copy in the HTTP cache');
    assert.strictEqual(req[0].mode, 'same-origin', '...as a same-origin request');
    // The URL is the one the CSS asks for (the file name has a space in it), so
    // the cache key has to be the normalized form the browser requests.
    assert.ok(store.has(ORIGIN + '/assets/svg/wallpaper%202.svg'),
      'the space in the file name is encoded the way the CSS url() is');
  });

  await t('…and the cached artwork answers its request offline', async () => {
    const sw = loadSw({ fetchPlan: { devClient: 'missing', plain: 'ok' } });
    await fireLifecycle(sw, 'install');
    sw.plan.plain = 'throw';
    // A CSS background / <img> request: no-cors, destination 'image'.
    const out = dispatch(sw, { url: ART, method: 'GET', mode: 'no-cors', destination: 'image' });
    assert.ok(out.responded, 'the artwork request is handled by the worker');
    const body = await bodyText(await out.response);
    assert.ok(/<svg/.test(body), 'the cached artwork is served, so the dashboard still paints its bg');
    assert.notStrictEqual(body.length, 0, '...as a real body, not a bare 504');
  });

  await t('a non-image answer for the artwork is never pinned', async () => {
    const sw = loadSw({ fetchPlan: { devClient: 'missing', plain: 'ok', artwork: 'html' } });
    await fireLifecycle(sw, 'install');
    const store = sw.caches._entries(staticCacheName(sw));
    sw.sandbox.SHELL_BACKDROP_ASSETS.forEach((p) =>
      assert.ok(!store.has(artworkUrl(p)), 'HTML answered for ' + p + ' is not stored'));
    // The shell modules are still precached — this refuses ONE file, not install.
    assert.ok(store.has(ORIGIN + '/src/utils/Config.mjs'), 'the module precache is unaffected');
    const unreachable = loadSw({ fetchPlan: { devClient: 'missing', plain: 'ok', artwork: 'throw' } });
    await fireLifecycle(unreachable, 'install');
    assert.ok(unreachable.caches._entries(staticCacheName(unreachable)).has(ORIGIN + '/src/utils/Config.mjs'),
      'an unreachable artwork only costs the artwork (install still completes)');
  });

  await t('behind a dev server the artwork is not fetched at all', async () => {
    const sw = loadSw({ fetchPlan: { devClient: 'js', plain: 'ok' } });
    await fireLifecycle(sw, 'install');
    assert.strictEqual(sw.calls.filter((c) => c.url.indexOf('/assets/svg/') !== -1).length, 0,
      'a live dev server owns the asset graph; nothing is precached from it');
  });

  console.log('\n5d. Cold start: the shell graph is in the cache before the first offline run');
  // User report: "the app works offline but I restart the app (and no server is
  // running) it doesn't work at all". Static is stale-while-revalidate, so a
  // response is only stored when THIS worker controlled the request — and the
  // page that registers the worker is not controlled. A single normal visit
  // therefore left the cache with the document and the root-level modules and
  // no `/js/` module at all: an offline restart got the shell HTML and an empty
  // graph (window.CONFIG never arrived, no widget mounted).
  const graphDoc = () => loadSw({ fetchPlan: { devClient: 'missing', plain: 'ok', document: 'graph' } });

  await t('install warms the graph the document asks for, and follows its imports', async () => {
    const sw = graphDoc();
    sw.plan.graphBodies = {
      '/js/a.mjs': 'import "/js/b.mjs";\nexport const a = 1;',
      '/js/b.mjs': 'import "/src/utils/Config.mjs";\nexport const b = 1;',
    };
    await fireLifecycle(sw, 'install');
    const store = sw.caches._entries(staticCacheName(sw));
    assert.ok(store.has(ORIGIN + '/js/a.mjs'), 'the document\u2019s own module is pinned');
    assert.ok(store.has(ORIGIN + '/js/b.mjs'), '...and the module that module imports (a partial graph is a LinkError)');
    assert.ok(store.has(ORIGIN + '/styles/app.css'), 'stylesheets are part of the graph');
    assert.strictEqual(sw.calls.filter((c) => c.url.indexOf('/src/presenters/') !== -1).length, 0,
      'the /src/ namespace stays out of the crawl (authenticated + dev-server URLs live there)');
    const stored = store.get(ORIGIN + '/js/a.mjs');
    assert.strictEqual(stored.headers.get('content-type'), 'text/javascript; charset=utf-8',
      'a graph member is stored as the file it claims to be');
  });

  await t('a relative reference is resolved, and a module\u2019s own imports resolve against it', async () => {
    const sw = loadSw({ fetchPlan: { devClient: 'missing', plain: 'ok', document: 'graph-relative' } });
    sw.plan.graphBodies = {
      '/js/rel.mjs': 'import "./nested/dir/b.mjs";',
      '/js/nested/dir/b.mjs': 'export const b = 1;',
    };
    await fireLifecycle(sw, 'install');
    const store = sw.caches._entries(staticCacheName(sw));
    assert.ok(store.has(ORIGIN + '/js/rel.mjs'),
      'src="js/rel.mjs" in the document is the same file as /js/rel.mjs (the shell ships it relative)');
    assert.ok(store.has(ORIGIN + '/styles/rel.css'), '...as is href="styles/rel.css" (the generated theme)');
    assert.ok(store.has(ORIGIN + '/js/nested/dir/b.mjs'),
      'a relative import inside a module resolves against THAT module, not the root');
  });

  await t('a non-JavaScript answer at a module URL is never pinned', async () => {
    const sw = graphDoc();
    sw.plan.graph = 'html';
    await fireLifecycle(sw, 'install');
    const store = sw.caches._entries(staticCacheName(sw));
    assert.ok(!store.has(ORIGIN + '/js/a.mjs'),
      'a text/html body at a module URL is not stored (the browser would refuse it, with nosniff)');
    assert.ok(store.has(ORIGIN + '/src/utils/Config.mjs'), 'the rest of install is unaffected');
  });

  await t('an unreachable graph never fails install', async () => {
    const sw = graphDoc();
    sw.plan.plain = 'throw';
    sw.plan.document = 'graph';
    await fireLifecycle(sw, 'install');
    const keys = [...sw.caches._entries(staticCacheName(sw)).keys()];
    assert.deepStrictEqual(keys.filter((k) => /\/js\/|\/styles\//.test(k)), [],
      'no graph member is stored when the origin is unreachable');
  });

  await t('a restarted worker still serves the shell modules from the cache', async () => {
    // No install, no activate: exactly what the browser hands a worker after a
    // relaunch — the dev-vs-production verdict is gone, the cache is not.
    const sw = loadSw({ fetchPlan: { plain: 'throw' } });
    sw.caches._entries(staticCacheName(sw)).set(CONFIG_URL,
      new Response('window.MAP_CONFIG = { tile: 1 };', { headers: { 'Content-Type': 'application/javascript' } }));
    const out = dispatch(sw, scriptRequest(CONFIG_URL));
    assert.ok(out.responded, 'the shell module is still handled by the worker');
    const res = await out.response;
    assert.strictEqual(await bodyText(res), 'window.MAP_CONFIG = { tile: 1 };',
      'the cached module answers, so an offline relaunch keeps window.MAP_CONFIG');
  });

  await t('while the verdict is unknown a cache MISS is never stored (the dev-module trap)', async () => {
    const sw = loadSw({});
    const out = dispatch(sw, scriptRequest(CONFIG_URL));
    assert.ok(out.responded, 'the request is handled');
    await out.response;
    assert.strictEqual(sw.caches._entries(staticCacheName(sw)).size, 0,
      'an unknown verdict must not pin a module it cannot vouch for');
  });

  await t('a navigation the worker never saw falls back to the precached shell document', async () => {
    // The offline page used to answer any path that was not exactly '/', so a
    // relaunch at /index.html (a bookmark, a desktop shell URL) was a dead end.
    const sw = loadSw({ fetchPlan: { devClient: 'missing', plain: 'ok' } });
    await fireLifecycle(sw, 'install');
    sw.plan.plain = 'throw';
    sw.plan.document = 'throw';
    const body = await bodyText(await dispatch(sw, navigateRequest(ORIGIN + '/index.html')).response);
    assert.strictEqual(body, '<html><body>shell</body></html>',
      'the app shell answers for a different boot path');
    assert.ok(!/You&#39;re offline|You're offline/.test(body), '...instead of the offline page');
  });

  console.log('\n6. Source contracts: the decision stays measured, never guessed');

  await t('the dev-vs-production decision is measured, and the default stays off', () => {
    assert.ok(/let shellModuleCaching = false;/.test(SW_SRC),
      'the worker starts from "do not cache shell modules"');
    assert.ok(SW_SRC.indexOf('async function probeDevServer()') !== -1
      && SW_SRC.indexOf("shellModuleUrl('/@vite/client')") !== -1,
      'a probe answers the question instead of the URL shape guessing it');
    assert.ok(/if \(dev === null\) return false;/.test(SW_SRC),
      'an inconclusive probe keeps them out of the cache');
    assert.ok(SW_SRC.indexOf("new Request(shellModuleUrl('/@vite/client'), { cache: 'no-store', mode: 'same-origin' })") !== -1,
      'the probe is a same-origin, no-store request');
    assert.ok(SW_SRC.indexOf('/@vite/client') !== -1 && CACHE_SRC.indexOf("'/@vite/'") !== -1,
      'the probe target is a member of the classifier\u2019s dev-server namespace');
    assert.ok(/strategyFor\(req\.mode, req\.url, req\.destination, undefined, \{ shellModules: shellModuleCaching \}\)/.test(SW_SRC),
      'the fetch handler passes the measured mode into the classifier');
    assert.ok(/opts\.shellModules === true/.test(CACHE_SRC),
      'the classifier only opens up for an explicit true (fail-safe)');
    assert.ok(/SHELL_MODULE_PATHS/.test(SW_SRC) && /precacheShellModules\(\)/.test(SW_SRC),
      'install precaches the classifier\u2019s own list (never a second copy)');
    assert.ok(/if \(shellModuleCaching\) \{[\s\S]{0,600}precacheShellModules\(\);[\s\S]{0,600}precacheShellDocument\(\);/.test(SW_SRC),
      'the ONE decision point precaches the document next to the root-level modules');
    assert.ok(/const SHELL_DOCUMENT_PATH = '\.\/';/.test(SW_SRC),
      'the document URL is the worker\u2019s own scope root, never a hardcoded /index.html');
    assert.ok(SW_SRC.indexOf("new Request(url, { cache: 'no-store', mode: 'same-origin' })") !== -1
      && /isHtmlContentType\(res\.headers\.get\('content-type'\)\)/.test(SW_SRC),
      'the document is fetched no-store and verified as HTML before it is cached');
    assert.ok(SW_SRC.indexOf('precacheShellDocument') < SW_SRC.indexOf('async function resolveShellModuleMode('),
      'the document precache is defined before the decision point that calls it');
    // The backdrop artwork rides the SAME decision (see 5c): one list in the
    // shared classifier module, one image-verified precache in the worker, and
    // no directory scan (the generated artwork set is 79 SVGs).
    assert.ok(/var SHELL_BACKDROP_ASSETS = \[[\s\S]*?\];/.test(CACHE_SRC)
      && /'\/assets\/svg\//.test(CACHE_SRC),
      'the artwork is an explicit same-origin list in the classifier module');
    assert.ok(!/SHELL_BACKDROP_ASSETS[\s\S]{0,200}(?:readdir|glob)/.test(CACHE_SRC + SW_SRC),
      '...never a directory scan');
    assert.ok(/import \{[^}]*SHELL_BACKDROP_ASSETS[^}]*\} from '\/js\/offline-cache\.mjs';/.test(SW_SRC),
      'the worker imports that list instead of copying it');
    assert.ok(/async function precacheBackdropArtwork\(\)/.test(SW_SRC)
      && /isImageContentType\(res\.headers\.get\('content-type'\)\)/.test(SW_SRC),
      'the artwork must BE an image before it is pinned');
    assert.ok(/if \(shellModuleCaching\) \{[\s\S]{0,900}precacheBackdropArtwork\(\);/.test(SW_SRC),
      'it is precached only once this origin is known not to be a dev server');
    assert.ok(SW_SRC.indexOf('console.log') === -1,
      'no bare console.log in the worker (audit:console is a blocking gate)');
  });

  console.log('\n7. Gear photos: device-cached, bounded, and evictable');

  const PHOTO_URL = 'https://images1.vinted.net/t/04_00936_56QsvxFWdaec7DyP3V3TkiA9/f800/1742117336.jpeg?s=d0e9534b';
  function remoteImageRequest(url) {
    // What an <img> from another origin asks for: no-cors, destination image.
    return { url: url || PHOTO_URL, method: 'GET', mode: 'no-cors', destination: 'image', cache: 'default' };
  }

  await t('a product photo is stored, then served without touching the network', async () => {
    const sw = loadSw({});
    const first = await dispatch(sw, remoteImageRequest()).response;
    assert.ok(first, 'the photo request is handled by the worker');
    const cacheName = 'td-images-' + sw.sandbox.CACHE_VERSION;
    assert.strictEqual(sw.caches._entries(cacheName).size, 1,
      'the photo is device-cached (a retail CDN answers opaquely — the only shape it gives)');
    assert.deepStrictEqual(sw.calls.map((c) => c.mode), ['no-cors'],
      'the photo is fetched the way the <img> asked for it');
    const second = await dispatch(sw, remoteImageRequest()).response;
    assert.ok(second, 'the second load answers');
    assert.strictEqual(sw.calls.length, 1, 'the cached photo is not requested again');
  });

  await t('a READABLE answer must be an image before it is stored', async () => {
    const sw = loadSw({ fetchPlan: { cors: 'html' } });
    const res = await dispatch(sw, {
      url: PHOTO_URL, method: 'GET', mode: 'cors', destination: 'image', cache: 'default',
    }).response;
    assert.strictEqual(await res.text(), '', 'an HTML error page is never handed to the <img>');
    assert.strictEqual(res.status, 502, 'it is reported as a bad gateway');
    assert.strictEqual(sw.caches._entries('td-images-' + sw.sandbox.CACHE_VERSION).size, 0,
      'nothing unverified is stored');
  });

  await t('offline with no cached photo is an explicit status, not a dead request', async () => {
    const sw = loadSw({ fetchPlan: { plain: 'throw' } });
    const res = await dispatch(sw, remoteImageRequest()).response;
    assert.strictEqual(res.status, 504, 'the <img> fails cleanly, so the page paints the item glyph');
  });

  await t('the page evicts a photo its <img> could not paint', async () => {
    const sw = loadSw({});
    await dispatch(sw, remoteImageRequest()).response;
    const cacheName = 'td-images-' + sw.sandbox.CACHE_VERSION;
    assert.strictEqual(sw.caches._entries(cacheName).size, 1, 'precondition: the photo is cached');
    const waits = [];
    (sw.listeners.message || []).forEach((fn) => fn({
      data: { type: 'td-evict-image', url: PHOTO_URL },
      waitUntil: (p) => waits.push(p),
    }));
    await Promise.all(waits);
    assert.strictEqual(sw.caches._entries(cacheName).size, 0,
      'an entry that could not decode is forgotten — the next load asks the network instead of repainting a failure');
  });

  await t('the photo cache is bounded by entry count', async () => {
    const sw = loadSw({});
    const cacheName = 'td-images-' + sw.sandbox.CACHE_VERSION;
    const store = sw.caches._entries(cacheName);
    for (let i = 0; i < 245; i++) store.set('https://cdn.example.com/p' + i + '.jpg', opaqueResponse(PNG_BYTES));
    await dispatch(sw, remoteImageRequest()).response;
    // The prune runs on its own (it must never hold a photo back), so let it land.
    await new Promise((r) => setTimeout(r, 0));
    await new Promise((r) => setTimeout(r, 0));
    assert.strictEqual(store.size, 240,
      'the oldest photos are dropped at the cap instead of growing without limit (got ' + store.size + ')');
    assert.ok(store.has('https://cdn.example.com/p244.jpg'), 'a recent photo survives the prune');
    assert.ok(!store.has('https://cdn.example.com/p0.jpg'), 'the oldest is the one that goes');
  });

  await t('a refused photo fetch while ONLINE stops the worker intercepting photos', async () => {
    const sw = loadSw({ fetchPlan: { plain: 'throw' } });
    const first = dispatch(sw, remoteImageRequest());
    const res = await first.response;
    assert.strictEqual(res.status, 504, 'the first refused photo answers with a status');
    // …and the SECOND one is not intercepted at all, so the browser loads it
    // natively under the page policy (a photo that works today cannot be broken
    // by this cache).
    const second = dispatch(sw, remoteImageRequest());
    assert.strictEqual(second.responded, false,
      'after a refusal the worker leaves photos to the browser instead of failing them');
  });

  await t('a same-origin image is NOT photo-cached (it is a static asset)', async () => {
    const sw = loadSw({});
    const request = { url: ORIGIN + '/assets/svg/wallpaper%202.svg', method: 'GET', mode: 'no-cors', destination: 'image', cache: 'default' };
    const out = dispatch(sw, request);
    assert.ok(out.responded, 'the request is still served by the worker');
    await out.response;
    assert.strictEqual(sw.caches._entries('td-images-' + sw.sandbox.CACHE_VERSION).size, 0,
      'the photo cache holds photos only');
  });

  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed === 0 ? 0 : 1);
})();
