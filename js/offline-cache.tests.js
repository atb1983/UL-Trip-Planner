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
});

// ── cache name export (offline-map proposal §0.4) ────────────────────
// Page-context warm/check helpers must open the REAL tile cache by name.
// The version lives here (imported by src/sw.js) so the SW and the page
// can never drift.
t('TILE_CACHE name is exported and versioned (shared with the SW)', () => {
  assert.strictEqual(OC.CACHE_VERSION, '2026-08-8-2');
  assert.strictEqual(OC.TILE_CACHE, 'td-tiles-2026-08-8-2');
  assert.strictEqual(OC.TILE_CACHE.indexOf('td-tiles-'), 0);
});

// ── SW tile cacheFirst policy guard (offline-map proposal §0.3) ───────
// The SW must store opaque responses for the tiles branch; the module-level
// contract here is that the SW source imports TILE_CACHE + CACHE_VERSION
// from this module (never a private copy), so the page and worker agree.
t('src/sw.js imports the shared cache name (no private VERSION drift)', () => {
  const swSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'sw.js'), 'utf8');
  assert.ok(/import \{[^}]*CACHE_VERSION[^}]*\} from '\/js\/offline-cache\.mjs'/.test(swSrc),
    'sw.js imports CACHE_VERSION from offline-cache.mjs');
  assert.ok(swSrc.indexOf('const VERSION =') === -1,
    'sw.js no longer defines its own private VERSION (single source of truth)');
  assert.ok(swSrc.indexOf("res.type === 'opaque'") !== -1 && swSrc.indexOf('cache.put(request, res.clone())') !== -1,
    'sw.js tiles branch stores opaque responses (the offline-map §0.3 fix)');
});

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
