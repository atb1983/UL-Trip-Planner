/**
 * js/offline-cache.tests.js — OfflineCache classifier tests (PR-TF.2).
 * Pure Node. Run: node js/offline-cache.tests.js
 */
'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const SRC = fs.readFileSync(path.join(__dirname, 'offline-cache.mjs'), 'utf8');

function load() {
  // URL is a Node global, NOT a vm-context builtin — inject it explicitly.
  const sandbox = { window: {}, location: { origin: 'http://127.0.0.1:3000' }, URL, console };
  vm.createContext(sandbox);
  vm.runInContext(SRC.replace(/export\s*\{[^}]*\};?/, ''), sandbox, { filename: 'offline-cache.mjs' });
  return sandbox.window.OfflineCache;
}

let passed = 0;
let failed = 0;
function t(name, fn) {
  try {
    fn();
    passed++;
  } catch (e) {
    failed++;
    console.log(`  ✗ ${name} — ${e.message}`);
  }
}

const OC = load();
const ORIGIN = 'http://127.0.0.1:3000';

// ── strategyFor: security boundary (API never cached) ─────────────────
t('API endpoints are always network-only (auth/session data)', () => {
  assert.strictEqual(OC.strategyFor('cors', ORIGIN + '/api/auth/check', 'json', ORIGIN), 'network-only');
  assert.strictEqual(OC.strategyFor('cors', ORIGIN + '/api/rpc', 'json', ORIGIN), 'network-only');
  assert.strictEqual(OC.strategyFor('cors', ORIGIN + '/api/export/pdf', 'json', ORIGIN), 'network-only');
  assert.strictEqual(OC.strategyFor('navigate', ORIGIN + '/api/anything', 'document', ORIGIN), 'network-only');
});

// ── strategyFor: tiles ────────────────────────────────────────────────
t('tile hosts are cache-first regardless of origin', () => {
  assert.strictEqual(OC.strategyFor('cors', 'https://tile.openstreetmap.org/12/2048/1362.png', 'image', ORIGIN), 'tiles');
  assert.strictEqual(OC.strategyFor('cors', 'https://a.tile.openstreetmap.org/12/2048/1362.png', 'image', ORIGIN), 'tiles');
  assert.strictEqual(OC.strategyFor('cors', 'https://tile.opentopomap.org/12/2048/1362.png', 'image', ORIGIN), 'tiles');
  assert.strictEqual(OC.strategyFor('cors', 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/12/2048/1362', 'image', ORIGIN), 'tiles');
  assert.strictEqual(OC.strategyFor('cors', 'https://openmeteo.s3.amazonaws.com/data_spatial/icon/12/2048/1362.png', 'image', ORIGIN), 'tiles');
  assert.strictEqual(OC.strategyFor('cors', 'https://tilecache.rainviewer.com/v2/radar/x/256/12/2048/1362/2/1_1.png', 'image', ORIGIN), 'tiles');
});
t('non-tile cross-origin requests are network-only', () => {
  assert.strictEqual(OC.strategyFor('cors', 'https://example.com/logo.png', 'image', ORIGIN), 'network-only');
});

// ── strategyFor: shell navigation ─────────────────────────────────────
t('same-origin navigation is shell (network-first)', () => {
  assert.strictEqual(OC.strategyFor('navigate', ORIGIN + '/', 'document', ORIGIN), 'shell');
  assert.strictEqual(OC.strategyFor('navigate', ORIGIN + '/index.html', 'document', ORIGIN), 'shell');
  assert.strictEqual(OC.strategyFor('navigate', ORIGIN + '/landing.html', 'document', ORIGIN), 'shell');
  assert.strictEqual(OC.strategyFor('no-cors', ORIGIN + '/', 'document', ORIGIN), 'shell');
});
t('cross-origin navigation is network-only', () => {
  assert.strictEqual(OC.strategyFor('navigate', 'https://evil.example/', 'document', ORIGIN), 'network-only');
});

// ── strategyFor: static assets ────────────────────────────────────────
t('same-origin static assets are stale-while-revalidate', () => {
  assert.strictEqual(OC.strategyFor('cors', ORIGIN + '/js/offline-cache.mjs', 'script', ORIGIN), 'static');
  assert.strictEqual(OC.strategyFor('cors', ORIGIN + '/styles/theme.css', 'style', ORIGIN), 'static');
  assert.strictEqual(OC.strategyFor('cors', ORIGIN + '/vendor/om-weather-map-layer.js', 'script', ORIGIN), 'static');
  assert.strictEqual(OC.strategyFor('cors', ORIGIN + '/fragments/map-view.html', 'fetch', ORIGIN), 'static');
  assert.strictEqual(OC.strategyFor('cors', ORIGIN + '/js/widgets/WaterRadarWidget.mjs', 'script', ORIGIN), 'static');
  assert.strictEqual(OC.strategyFor('cors', ORIGIN + '/assets/icon.svg', 'image', ORIGIN), 'static');
});
t('same-origin non-static non-API GETs stay network-only', () => {
  assert.strictEqual(OC.strategyFor('cors', ORIGIN + '/some-dynamic-route', 'json', ORIGIN), 'network-only');
});

// ── strategyFor: the dev server is never intercepted ────────────────
// `.mjs` matches STATIC_EXT_RE, so a Vite dev module used to classify as
// 'static' and get cached by the worker — a stale module graph, broken HMR, and
// "A ServiceWorker intercepted the request and encountered an unexpected error"
// on whichever /src/ module its respondWith failed for.
t('dev-server modules are never cached as static assets', () => {
  assert.strictEqual(OC.strategyFor('cors', ORIGIN + '/src/utils/Config.mjs', 'script', ORIGIN), 'network-only');
  assert.strictEqual(OC.strategyFor('cors', ORIGIN + '/src/panels/MapPanel.mjs', 'script', ORIGIN), 'network-only');
  assert.strictEqual(OC.strategyFor('cors', ORIGIN + '/src/panels/MapPanel.css', 'style', ORIGIN), 'network-only');
  assert.strictEqual(OC.strategyFor('cors', ORIGIN + '/@vite/client', 'script', ORIGIN), 'network-only');
  assert.strictEqual(OC.strategyFor('cors', ORIGIN + '/@id/__x00__virtual', 'script', ORIGIN), 'network-only');
  assert.strictEqual(OC.strategyFor('cors', ORIGIN + '/@fs/tmp/x.mjs', 'script', ORIGIN), 'network-only');
  assert.strictEqual(OC.strategyFor('cors', ORIGIN + '/node_modules/.vite/deps/leaflet.js', 'script', ORIGIN), 'network-only');
  // HMR query params don't change the verdict.
  assert.strictEqual(OC.strategyFor('cors', ORIGIN + '/src/utils/Config.mjs?t=1699999999', 'script', ORIGIN), 'network-only');
});
t('the dev-path bypass does not swallow the real app asset paths', () => {
  // Built output is served under /js/ + /styles/ — those stay cacheable, and a
  // route that merely CONTAINS "src" is not a dev path.
  assert.strictEqual(OC.strategyFor('cors', ORIGIN + '/js/offline-cache.mjs', 'script', ORIGIN), 'static');
  assert.strictEqual(OC.strategyFor('cors', ORIGIN + '/styles/theme.css', 'style', ORIGIN), 'static');
  assert.strictEqual(OC.strategyFor('cors', ORIGIN + '/source-map.json', 'json', ORIGIN), 'static');
});
t('isDevServerUrl only matches dev-server paths', () => {
  assert.strictEqual(OC.isDevServerUrl(ORIGIN + '/src/utils/Config.mjs'), true);
  assert.strictEqual(OC.isDevServerUrl(ORIGIN + '/js/Config.mjs'), false);
  assert.strictEqual(OC.isDevServerUrl(ORIGIN + '/index.html'), false);
  assert.strictEqual(OC.isDevServerUrl(''), false);
  assert.strictEqual(OC.isDevServerUrl('not-a-url'), false);
});

// ── helpers ───────────────────────────────────────────────────────────
t('isTileUrl host matching', () => {
  assert.strictEqual(OC.isTileUrl('https://b.tile.openstreetmap.org/1/1/1.png'), true);
  assert.strictEqual(OC.isTileUrl('https://www.openstreetmap.org/'), false);
  assert.strictEqual(OC.isTileUrl('not-a-url'), false);
});
t('isApiUrl path matching', () => {
  assert.strictEqual(OC.isApiUrl(ORIGIN + '/api/auth/csrf'), true);
  assert.strictEqual(OC.isApiUrl(ORIGIN + '/api.js'), false);
});
t('isSameOrigin with explicit base', () => {
  assert.strictEqual(OC.isSameOrigin(ORIGIN + '/x', ORIGIN), true);
  assert.strictEqual(OC.isSameOrigin('https://other.example/x', ORIGIN), false);
});

// ── window bridge ─────────────────────────────────────────────────────
t('window.OfflineCache bridge exposes strategyFor', () => {
  assert.strictEqual(typeof OC.strategyFor, 'function');
  assert.strictEqual(typeof OC.isTileUrl, 'function');
  assert.strictEqual(typeof OC.isApiUrl, 'function');
  assert.strictEqual(typeof OC.isImageContentType, 'function');
});

// ── cache name export (offline-map proposal §0.4) ────────────────────
// Page-context warm/check helpers must open the REAL tile cache by name.
// The version lives here (imported by src/sw.js) so the SW and the page
// can never drift.
// The version is bumped when the SHAPE of what the worker stores changes, so
// activate's sweep purges entries the current worker cannot serve correctly
// (e.g. the tile entries written before the sw.js response-rebuild fix).
t('TILE_CACHE name is exported and versioned (shared with the SW)', () => {
  assert.strictEqual(OC.CACHE_VERSION, '2026-09-15');
  assert.strictEqual(OC.TILE_CACHE, 'td-tiles-2026-09-15');
  assert.strictEqual(OC.TILE_CACHE.indexOf('td-tiles-'), 0);
});

// ── isImageContentType: tile-response verification (ORB poison fix) ────
// A tile server can answer an over-zoom / rate-limit request with an HTML
// page; caching that and serving it to an <img> triggers Chrome's
// OpaqueResponseBlocking on every load. The SW must verify image/* before
// storing a tile — this pure predicate is the tested decision.
t('isImageContentType accepts image/* only', () => {
  assert.strictEqual(OC.isImageContentType('image/png'), true);
  assert.strictEqual(OC.isImageContentType('image/jpeg'), true);
  assert.strictEqual(OC.isImageContentType('image/webp; charset=binary'), true);
  assert.strictEqual(OC.isImageContentType('Image/PNG'), true); // case-insensitive
  assert.strictEqual(OC.isImageContentType('text/html'), false);
  assert.strictEqual(OC.isImageContentType('application/json'), false);
  assert.strictEqual(OC.isImageContentType(''), false);
  assert.strictEqual(OC.isImageContentType(null), false);
  assert.strictEqual(OC.isImageContentType(undefined), false);
});

// ── SW tile cacheFirst policy guard (ORB poison fix) ──────────────────
// Previously the tiles branch cached EVERY opaque response, including HTML
// error/rate-limit pages from the tile server — served back to an <img>
// those triggered Chrome's OpaqueResponseBlocking on every load. The SW
// must now re-fetch tiles in CORS mode (our tile hosts send
// `Access-Control-Allow-Origin: *`), verify image/* via the tested
// isImageContentType helper, and never store opaque/unverifiable responses.
t('src/sw.js tile cacheFirst verifies real images (no opaque caching)', () => {
  const swSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'sw.js'), 'utf8');
  assert.ok(/import \{[^}]*CACHE_VERSION[^}]*\} from '\/js\/offline-cache\.mjs'/.test(swSrc),
    'sw.js imports CACHE_VERSION from offline-cache.mjs');
  assert.ok(swSrc.indexOf('const VERSION =') === -1,
    'sw.js no longer defines its own private VERSION (single source of truth)');
  assert.ok(/new Request\(request\.url, \{ mode: 'cors' \}\)/.test(swSrc),
    'sw.js re-fetches tiles in CORS mode to verify they are real images');
  assert.ok(/isImageContentType\(res\.headers\.get\('content-type'\)\)/.test(swSrc),
    'sw.js validates the tile content-type via the tested isImageContentType helper');
  assert.ok(swSrc.indexOf("res.type === 'opaque'") === -1,
    'sw.js no longer caches opaque/unverifiable tile responses (ORB poisoning fix)');
  assert.ok(/putQuietly\(cache, request, fresh\.clone\(\)\)/.test(swSrc),
    'sw.js still stores verified tiles for the offline map');
  // The verified tile is REBUILT (`new Response()`, type 'default') before it
  // is returned or stored: every tile request is a no-cors <img>, and a `cors`
  // response may not answer one — the browser failed the request and logged
  // "A ServiceWorker intercepted the request and encountered an unexpected
  // error" (see src/sw.tests.js for the behavioural coverage).
  assert.ok(/new Response\(await res\.arrayBuffer\(\)/.test(swSrc),
    'sw.js rebuilds the tile response so it is valid for a no-cors request');
  assert.ok(/function putQuietly\(cache, request, response\)/.test(swSrc)
    && /write\.catch\(\(\) => \{\}\)/.test(swSrc),
    'cache writes cannot reject into the fetch event (quota must not fail a tile)');
  assert.ok(/function settleWithResponse\(strategy, req\)/.test(swSrc),
    'a rejected strategy still settles the request (never a dead fetch event)');
});

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
