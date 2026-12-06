/**
 * js/offline-cache.tests.js — OfflineCache classifier tests (PR-TF.2).
 * Pure Node. Run: node js/offline-cache.tests.js
 */
'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { execFileSync } = require('child_process');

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
// ── strategyFor: product photos (gear closet images) ──────────
// The closet shows remote item pictures from retailer CDNs. They belong on the
// device, so a closet opens with its photos — offline included.
t('a cross-origin product photo is device-cached (cache-first)', () => {
  const photo = 'https://images1.vinted.net/t/04_00936_56QsvxFWdaec7DyP3V3TkiA9/f800/1742117336.jpeg?s=d0e9534b';
  assert.strictEqual(OC.strategyFor('no-cors', photo, 'image', ORIGIN), 'images');
  assert.strictEqual(OC.strategyFor('no-cors', 'https://ae01.alicdn.com/kf/S5c52bc06.jpg', 'image', ORIGIN), 'images');
  assert.strictEqual(OC.IMAGE_CACHE, 'td-images-' + OC.CACHE_VERSION,
    'the image cache has its own name (not shared with tiles, not shared with static)');
});

t('only an IMAGE load is photo-cached, and only cross-origin', () => {
  // A stylesheet or a script from the same host keeps its existing verdict.
  assert.strictEqual(OC.strategyFor('no-cors', 'https://cdn.example.com/x.css', 'style', ORIGIN), 'network-only');
  // A same-origin image is a static asset (stale-while-revalidate), not a photo.
  assert.strictEqual(OC.strategyFor('no-cors', ORIGIN + '/assets/svg/wallpaper.svg', 'image', ORIGIN), 'static');
  // API traffic is still never cached, whatever its destination.
  assert.strictEqual(OC.strategyFor('no-cors', ORIGIN + '/api/photos/1', 'image', ORIGIN), 'network-only');
  // A tile host keeps its own (verified) strategy.
  assert.strictEqual(OC.strategyFor('no-cors', 'https://a.tile.openstreetmap.org/12/2048/1362.png', 'image', ORIGIN), 'tiles');
});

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
// Cross-origin traffic stays network-only with ONE deliberate exception: a
// product photo (a gear closet item's remote picture), which is device-cached so
// a closet opens with its images — see the photo cases below. A script, a
// stylesheet, a document or JSON from another origin is still never cached.
t('cross-origin requests other than product photos are network-only', () => {
  assert.strictEqual(OC.strategyFor('cors', 'https://example.com/app.js', 'script', ORIGIN), 'network-only');
  assert.strictEqual(OC.strategyFor('cors', 'https://example.com/style.css', 'style', ORIGIN), 'network-only');
  assert.strictEqual(OC.strategyFor('no-cors', 'https://example.com/feed.json', '', ORIGIN), 'network-only');
  assert.strictEqual(OC.strategyFor('navigate', 'https://example.com/', 'document', ORIGIN), 'network-only');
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
  assert.strictEqual(OC.strategyFor('cors', ORIGIN + '/js/widgets/NearbyTrailsWidget.mjs', 'script', ORIGIN), 'static');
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

// ── strategyFor: the shell's root-level ESM entries (offline boot) ─────
// `src/utils/GlobalCore.html` emits `<script type="module" src="src/utils/Config.mjs">`
// VERBATIM, so the browser requests /src/utils/Config.mjs and — through
// Config.mjs's own `./Theme.mjs` import — /src/utils/Theme.mjs. Outside dev both
// are BUILD OUTPUT served from the mirror, so an offline boot needs them cached;
// in dev the very same URLs are live Vite modules, so caching them would be the
// dev-module caching the bypass above exists to prevent. The classifier can't
// tell the two apart from the URL, so the mode is passed in — and the DEFAULT
// (no options) must stay exactly what the dev bypass already asserted.
t('shell ESM entries are NOT cached unless the caller establishes there is no dev server', () => {
  assert.strictEqual(OC.strategyFor('cors', ORIGIN + '/src/utils/Config.mjs', 'script', ORIGIN), 'network-only');
  assert.strictEqual(OC.strategyFor('cors', ORIGIN + '/src/utils/Theme.mjs', 'script', ORIGIN), 'network-only');
  assert.strictEqual(OC.strategyFor('cors', ORIGIN + '/src/utils/WeatherGrades.mjs', 'script', ORIGIN), 'network-only');
  assert.strictEqual(OC.strategyFor('cors', ORIGIN + '/src/utils/Config.mjs', 'script', ORIGIN, {}), 'network-only');
  assert.strictEqual(OC.strategyFor('cors', ORIGIN + '/src/utils/Config.mjs', 'script', ORIGIN, { shellModules: false }), 'network-only');
  // Fail-SAFE, like the other option readers in this codebase: only an explicit
  // `true` opens the door. A truthy stand-in must not.
  assert.strictEqual(OC.strategyFor('cors', ORIGIN + '/src/utils/Config.mjs', 'script', ORIGIN, { shellModules: 'yes' }), 'network-only');
  assert.strictEqual(OC.strategyFor('cors', ORIGIN + '/src/utils/Config.mjs', 'script', ORIGIN, { shellModules: 1 }), 'network-only');
});
t('with shellModules, the shipped entries cache like static assets', () => {
  const opts = { shellModules: true };
  assert.strictEqual(OC.strategyFor('cors', ORIGIN + '/src/utils/Config.mjs', 'script', ORIGIN, opts), 'static');
  assert.strictEqual(OC.strategyFor('cors', ORIGIN + '/src/utils/Theme.mjs', 'script', ORIGIN, opts), 'static');
  assert.strictEqual(OC.strategyFor('cors', ORIGIN + '/src/utils/WeatherGrades.mjs', 'script', ORIGIN, opts), 'static');
  // A bundler/appended query is the same file (the shell emits a bare src, but a
  // cache-buster must not silently drop the module out of the cache).
  assert.strictEqual(OC.strategyFor('cors', ORIGIN + '/src/utils/Config.mjs?t=1699999999', 'script', ORIGIN, opts), 'static');
  // ...and static means fresh-first: offline it falls back to the copy.
  assert.strictEqual(OC.strategyFor('cors', ORIGIN + '/src/utils/Config.mjs', 'script', ORIGIN, opts), 'static');
});
t('with shellModules, every OTHER /src/ URL is still dev-server traffic', () => {
  const opts = { shellModules: true };
  assert.strictEqual(OC.strategyFor('cors', ORIGIN + '/src/panels/MapPanel.mjs', 'script', ORIGIN, opts), 'network-only');
  assert.strictEqual(OC.strategyFor('cors', ORIGIN + '/src/utils/Secret.mjs', 'script', ORIGIN, opts), 'network-only');
  assert.strictEqual(OC.strategyFor('cors', ORIGIN + '/src/utils/Config.mjs.map', 'script', ORIGIN, opts), 'network-only');
  assert.strictEqual(OC.strategyFor('cors', ORIGIN + '/src/utils/Config.mjs/extra', 'script', ORIGIN, opts), 'network-only');
  assert.strictEqual(OC.strategyFor('cors', ORIGIN + '/src/utils/', 'script', ORIGIN, opts), 'network-only');
  assert.strictEqual(OC.strategyFor('cors', ORIGIN + '/@vite/client', 'script', ORIGIN, opts), 'network-only');
  assert.strictEqual(OC.strategyFor('cors', ORIGIN + '/node_modules/.vite/deps/leaflet.js', 'script', ORIGIN, opts), 'network-only');
  // The FOURTH mirror (src/presenters/PluginsPresenter.js) is an AUTHENTICATED
  // route: authenticated bytes must never enter a shared cache, whatever the
  // caller says about the mode.
  assert.strictEqual(OC.strategyFor('cors', ORIGIN + '/src/presenters/PluginsPresenter.js', 'script', ORIGIN, opts), 'network-only');
  assert.strictEqual(OC.isShellModuleUrl(ORIGIN + '/src/presenters/PluginsPresenter.js'), false);
  // Cross-origin stays untouched, and the option never widens API/tile handling.
  assert.strictEqual(OC.strategyFor('cors', 'https://evil.example/src/utils/Config.mjs', 'script', ORIGIN, opts), 'network-only');
  assert.strictEqual(OC.strategyFor('cors', ORIGIN + '/api/rpc', 'json', ORIGIN, opts), 'network-only');
  assert.strictEqual(OC.strategyFor('cors', 'https://tile.openstreetmap.org/1/1/1.png', 'image', ORIGIN, opts), 'tiles');
  assert.strictEqual(OC.strategyFor('cors', ORIGIN + '/js/panels/MapPanel.mjs', 'script', ORIGIN, opts), 'static');
});
t('isShellModuleUrl matches the shipped entries exactly', () => {
  assert.strictEqual(OC.isShellModuleUrl(ORIGIN + '/src/utils/Config.mjs'), true);
  assert.strictEqual(OC.isShellModuleUrl(ORIGIN + '/src/utils/Theme.mjs?x=1'), true);
  assert.strictEqual(OC.isShellModuleUrl(ORIGIN + '/src/utils/WeatherGrades.mjs'), true);
  assert.strictEqual(OC.isShellModuleUrl(ORIGIN + '/src/utils/config.mjs'), false);
  assert.strictEqual(OC.isShellModuleUrl(ORIGIN + '/src/utils/'), false);
  assert.strictEqual(OC.isShellModuleUrl('not-a-url'), false);
  assert.strictEqual(OC.isShellModuleUrl(''), false);
});

// ── the cacheable list IS the build's mirror list ─────────────────────
// The allowlist must not drift from what the build actually ships: the shell
// URLs it names have to exist as mirrored build output, and the authenticated
// presenter must never sneak in.
t('SHELL_MODULE_PATHS mirrors the build (src/utils/*.mjs, minus the authenticated route)', () => {
  const viteSrc = fs.readFileSync(path.join(__dirname, '..', 'vite.config.mjs'), 'utf8');
  const line = viteSrc.split('\n').find((l) => l.indexOf("'src/presenters/PluginsPresenter.js'") !== -1);
  assert.ok(line, 'vite.config.mjs still declares the staticFiles mirror list');
  const entries = (line.match(/'([^']+)'/g) || []).map((s) => s.slice(1, -1));
  const utilMirrors = entries.filter((p) => p.indexOf('src/utils/') === 0).map((p) => '/' + p);
  assert.ok(utilMirrors.length > 0, 'the mirror list still ships the shell\u2019s root-level ESM entries');
  // `[...]` (not `.slice()`) so the compared array is built in THIS realm — a
  // vm-context array has the sandbox's Array prototype and deepStrictEqual
  // fails on the prototype even when the contents match.
  assert.deepStrictEqual([...OC.SHELL_MODULE_PATHS].sort(), utilMirrors.sort(),
    'the cacheable shell entries are exactly the mirrored src/utils/*.mjs files');
  assert.ok(entries.indexOf('src/presenters/PluginsPresenter.js') !== -1,
    'the authenticated presenter is still mirrored for the server route');
  assert.strictEqual(OC.SHELL_MODULE_PATHS.indexOf('/src/presenters/PluginsPresenter.js'), -1,
    '...and is NOT in the cacheable list (authenticated bytes never enter a shared cache)');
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
  assert.strictEqual(typeof OC.isHtmlContentType, 'function');
  assert.strictEqual(typeof OC.isShellModuleUrl, 'function');
  assert.ok(Array.isArray(OC.SHELL_MODULE_PATHS) && OC.SHELL_MODULE_PATHS.length > 0,
    'the bridge exposes the cacheable shell-module list (the worker reads it to precache)');
});

// ── cache name export (offline-map proposal §0.4) ────────────────────
// Page-context warm/check helpers must open the REAL tile cache by name.
// The version lives here (imported by src/sw.js) so the SW and the page
// can never drift.
// The version is bumped when the SHAPE of what the worker stores changes, so
// activate's sweep purges entries the current worker cannot serve correctly
// (e.g. the tile entries written before the sw.js response-rebuild fix).
t('TILE_CACHE name is exported and versioned (shared with the SW)', () => {
  // The version is a DATE-STAMPED build marker, so this asserts its SHAPE and
  // the name's derivation — never a snapshot of one. The literal that used to
  // live here ('2026-11-13a') went stale on every bump after it, and the suite
  // failed for changes that were already correct: exactly what the comment
  // above promised would not happen.
  assert.ok(/^\d{4}-\d{2}-\d{2}[a-z]$/.test(OC.CACHE_VERSION),
    'the cache version is a date-stamped build marker (got ' + OC.CACHE_VERSION + ')');
  assert.strictEqual(OC.TILE_CACHE, 'td-tiles-' + OC.CACHE_VERSION);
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

// ── isHtmlContentType: shell-document verification ────────────────────
// The third member of the verify-before-caching family (modules: JavaScript,
// tiles: image/*, the shell DOCUMENT: text/html). '/' is session-gated, so a
// JSON or plain body stored under it would become the offline boot page — the
// first offline run is served from this entry alone (see src/sw.tests.js).
t('isHtmlContentType accepts text/html only', () => {
  assert.strictEqual(OC.isHtmlContentType('text/html'), true);
  assert.strictEqual(OC.isHtmlContentType('text/html; charset=utf-8'), true);
  assert.strictEqual(OC.isHtmlContentType('TEXT/HTML; charset=UTF-8'), true); // case-insensitive
  assert.strictEqual(OC.isHtmlContentType('application/json'), false);
  assert.strictEqual(OC.isHtmlContentType('text/plain'), false);
  assert.strictEqual(OC.isHtmlContentType('text/htmlx'), false); // a prefix is not a match
  assert.strictEqual(OC.isHtmlContentType(''), false);
  assert.strictEqual(OC.isHtmlContentType(null), false);
  assert.strictEqual(OC.isHtmlContentType(undefined), false);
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
  // The probe carries the same `credentials`/`referrerPolicy` pair the
  // page-side warm sends: OSM's tile usage policy requires a Referer, and a
  // worker-initiated fetch has no document referrer of its own — without the
  // policy the host answers 403 and the map reports a dead tile.
  assert.ok(/new Request\(request\.url, \{[^}]*mode: 'cors'[^}]*\}\)/.test(swSrc),
    'sw.js re-fetches tiles in CORS mode to verify they are real images');
  assert.ok(/new Request\(request\.url, \{[^}]*referrerPolicy: 'origin'[^}]*\}\)/.test(swSrc),
    'the tile probe sends an origin Referer (OSM blocks a referrerless tile request)');
  assert.ok(/new Request\(request\.url, \{[^}]*credentials: 'omit'[^}]*\}\)/.test(swSrc),
    'the tile probe sends no credentials to a third-party tile host');
  assert.ok(/isImageContentType\(res\.headers\.get\('content-type'\)\)/.test(swSrc),
    'sw.js validates the tile content-type via the tested isImageContentType helper');
  // Scoped to the TILE strategy: a tile's host allows CORS, so an opaque answer
  // is unverifiable and must never be stored. The product-PHOTO strategy is the
  // one documented exception (a retail CDN sends no CORS headers at all), and it
  // is bounded by the page's own eviction — asserted right after.
  const tileFn = (swSrc.match(/async function cacheFirst\(request, cacheName\)[\s\S]*?\n\}/) || [''])[0];
  assert.ok(tileFn.length > 200, 'precondition: the tile strategy is found in sw.js');
  assert.ok(tileFn.indexOf("type === 'opaque'") === -1,
    'the TILE strategy never caches opaque/unverifiable responses (ORB poisoning fix)');
  const photoFn = (swSrc.match(/async function cacheFirstImage\(request\)[\s\S]*?\n\}/) || [''])[0];
  assert.ok(photoFn.length > 200 && /isOpaque/.test(photoFn) && /trimImageCache/.test(photoFn),
    'the photo strategy separates opaque from readable answers and bounds its cache');
  assert.ok(/td-evict-image/.test(photoFn) === false && /td-evict-image/.test(swSrc),
    'the worker accepts the page\'s eviction for a photo its <img> could not paint');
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

// ── The configured basemaps are all cacheable (config ↔ allowlist parity) ──
// MAP_CONFIG.tiles is the ONE basemap list — the tile pickers render from it
// (mapLeaflet.tileOptions). The worker's TILE_HOST_PATTERNS stays explicit on
// purpose: it is the allowlist deciding what may be cached cache-first, so a
// map-config edit must not widen the worker's caching surface by itself. The
// cost of that choice is a manual mirror, and this pins the two together: a
// basemap the picker offers must be one the worker warms — otherwise the new
// tile paints a blank grid offline while every other basemap keeps working.
t('every configured basemap host is on the tile allowlist (offline parity)', () => {
  const cfgUrl = require('url').pathToFileURL(
    path.join(__dirname, '..', 'src', 'utils', 'Config.mjs')).href;
  const code = 'const m = await import(' + JSON.stringify(cfgUrl) + ');'
    + 'process.stdout.write(JSON.stringify('
    + 'm.MAP_CONFIG.tiles.map(function (t) { return [t.id, t.url]; })));';
  const raw = execFileSync(process.execPath, ['--input-type=module', '-e', code], { encoding: 'utf8' });
  const tiles = JSON.parse(raw);
  assert.ok(tiles.length > 0, 'MAP_CONFIG.tiles is not empty');
  tiles.forEach(([id, url]) => {
    const probe = url.replace(/\{s\}/g, 'a').replace('{z}', '12')
      .replace('{x}', '2048').replace('{y}', '1362');
    assert.strictEqual(OC.strategyFor('cors', probe, 'image', ORIGIN), 'tiles',
      'basemap "' + id + '" (' + probe + ') is not on TILE_HOST_PATTERNS — its tiles would\n'
      + '      never be cached offline; add its host in js/offline-cache.mjs');
  });
});

// ── Push click targets: same-origin only ──────────────────────────────
// The worker hands `notification.data.url` to client.navigate()/openWindow(),
// so a server-authored payload must not be able to point the app window at a
// foreign origin.
t('push click URLs are constrained to this origin', () => {
  assert.strictEqual(OC.safeNotificationUrl('/trips/1', ORIGIN), ORIGIN + '/trips/1');
  assert.strictEqual(OC.safeNotificationUrl(ORIGIN + '/a?b=1#c', ORIGIN), ORIGIN + '/a?b=1#c');
  assert.strictEqual(OC.safeNotificationUrl('https://evil.example/x', ORIGIN), ORIGIN + '/');
  assert.strictEqual(OC.safeNotificationUrl('javascript:alert(1)', ORIGIN), ORIGIN + '/');
  assert.strictEqual(OC.safeNotificationUrl('', ORIGIN), ORIGIN + '/');
  assert.strictEqual(OC.safeNotificationUrl(null, ORIGIN), ORIGIN + '/');
});

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
