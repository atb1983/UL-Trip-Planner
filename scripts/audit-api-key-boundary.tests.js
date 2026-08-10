#!/usr/bin/env node
/**
 * audit-api-key-boundary.tests.js — PR-A3 browser-global key-boundary gate.
 * =========================================================================
 *
 * Proves that no raw provider credentials escape into broad browser
 * globals or direct browser→provider fetches. The earlier PR-A3 slices
 * migrated the OpenRouteService path and the save flow; this gate pins
 * the *remaining* boot-path boundary so a regression cannot silently
 * re-introduce:
 *
 *   1. `window.currentPluginsApiKeys` — the old broad raw-key global.
 *      Any *write* (assignment) is forbidden. Stale mentions in comments
 *      are allowed (documented history) but must not be runtime code.
 *   2. Direct browser-side provider verification fetches that interpolate
 *      a raw key into a third-party URL (api.openweathermap.org / api.nasa.gov /
 *      api.ipgeolocation.io). PR-A3 moved these behind /api/providers/*.
 *   3. `window.__userApiKeysForSave` / `window.__preferencesApiKeys` raw
 *      caches — the save flow now posts only the edited field and the
 *      server merges encrypted siblings.
 *   4. `openrouteservice_api_key` localStorage — the ORS key now lives
 *      server-side; localStorage writes are forbidden (a read-only
 *      fallback in src/utils/Config.mjs metadata is tolerated).
 *
 * Source scans only — no server, no network, no VM sandbox. Mirrors the
 * repo's literal-token regression pattern (js/api.service.tests.js,
 * scripts/audit-*.tests.js).
 *
 * Run:    node scripts/audit-api-key-boundary.tests.js
 */

'use strict';

const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');

// ─── SimpleTester (repo convention) ───────────────────────────────────────
class SimpleTester {
  constructor() { this.passed = 0; this.failed = 0; this.failures = []; }
  group(name, fn) {
    console.log(`\n${name}`);
    const t = new SimpleTester();
    return Promise.resolve(fn(t)).then(() => {
      this.passed += t.passed; this.failed += t.failed;
      this.failures.push(...t.failures);
    });
  }
  assert(cond, msg) {
    if (cond) { this.passed++; }
    else { this.failed++; this.failures.push(msg); console.log(`  ✗ ${msg}`); }
  }
  report() {
    console.log(`\n${this.passed} passed, ${this.failed} failed`);
    if (this.failed > 0) this.failures.forEach(f => console.log(`  - ${f}`));
    return this.failed === 0;
  }
}

function readSource(relPath) {
  return fs.readFileSync(path.join(ROOT, relPath), 'utf8');
}

function walk(dir, ext, out) {
  out = out || [];
  for (const entry of fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name.startsWith('.')) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, ext, out);
    else if (ext.some((e) => entry.name.endsWith(e))) out.push(full);
  }
  return out;
}

(async () => {
  const tester = new SimpleTester();

  await tester.group('1. No window.currentPluginsApiKeys writes in src/ or js/', async (t) => {
    const files = [...walk('src', ['.mjs', '.js', '.html']), ...walk('js', ['.mjs', '.js'])];
    const violators = [];
    for (const rel of files) {
      const lines = readSource(rel).split('\n');
      lines.forEach((line, i) => {
        // Assignment write (with optional window./globalThis. prefix). Comment
        // mentions are fine — they document the retired exception.
        if (/currentPluginsApiKeys\s*=|currentPluginsApiKeys\]\s*=/.test(line)) {
          violators.push(`${rel}:${i + 1}: ${line.trim()}`);
        }
      });
    }
    t.assert(violators.length === 0,
      'no raw-key global writes remain (violators: ' + (violators.join('; ') || 'none') + ')');
  });

  await tester.group('2. No direct browser→provider verify fetches with raw keys', async (t) => {
    // The PreferencesPanel testApiKeyDirectly flow was the last browser-side
    // verify surface. After PR-A3 every provider routes through
    // /api/providers/<name>/verify. Scan the three files that historically
    // held direct provider calls.
    const prefSrc = readSource('src/components/PreferencesPanel.html');
    const directFetches = [
      /api\.openweathermap\.org\/data\/2\.5\/weather\?[^`"]*appid=\$\{/,
      /api\.nasa\.gov\/planetary\/apod\?api_key=\$\{/,
      /api\.ipgeolocation\.io\/ipgeo\?apiKey=\$\{/,
    ];
    t.assert(!directFetches.some((re) => re.test(prefSrc)),
      'PreferencesPanel no longer verifies OpenWeather/NASA/IPGeolocation keys with direct browser fetches');
    t.assert(/\/providers\/'\s*\+/.test(prefSrc) || /providers\//.test(prefSrc),
      'PreferencesPanel routes key verification through /api/providers/*');
    // Provider-executing service modules (weather-providers/, AstroEventsService,
    // WeatherCoordinator) are allowed to reference provider URLs: their
    // `getApiKey()` reads resolve through the AsyncLocalStorage request
    // context server-side, and the browser can never obtain a raw key (no
    // `window.currentUser` writer exists in browser code, so browser-side
    // getApiKey() returns '' and the providers stay disabled). The real
    // invariant to pin is: the browser has NO writer that could seed raw
    // keys into getApiKey()'s input path.
    const serverExecuted = ['weather-providers', 'AstroEventsService', 'WeatherCoordinator'];

    // Prove the browser never writes window.currentUser / globalThis.currentUser
    // (the identity mirror that Utils/UserContext.mjs and EnvKey.mjs read).
    const browserFiles = [...walk('src', ['.mjs', '.js', '.html']), ...walk('js', ['.mjs', '.js'])];
    const currentUserWriters = browserFiles.filter((rel) => {
      const src = readSource(rel);
      return /(?:window|globalThis)\.currentUser\s*=/.test(src);
    });
    t.assert(currentUserWriters.length === 0,
      'browser code never writes window.currentUser / globalThis.currentUser (violators: ' + (currentUserWriters.join(', ') || 'none') + '); the server RPC dispatcher owns identity for provider paths');

    // The server-owned adapters may reference provider hosts, but browser-side
    // modules OUTSIDE the server-executed set must not interpolate a key
    // variable into a provider URL.
    const keyInterp = browserFiles.filter((rel) => {
      if (serverExecuted.some((name) => rel.includes(name))) return false;
      const src = readSource(rel);
      return /https:\/\/api\.(?:openweathermap\.org|nasa\.gov|ipgeolocation\.io)[^`"]*\$\{/.test(src);
    });
    t.assert(keyInterp.length === 0,
      'no browser file interpolates a raw key into a provider URL (violators: ' + (keyInterp.join(', ') || 'none') + ')');
  });

  await tester.group('3. No raw-key save caches (__userApiKeysForSave / __preferencesApiKeys)', async (t) => {
    const files = [...walk('src', ['.mjs', '.js', '.html']), ...walk('js', ['.mjs', '.js'])];
    const violators = [];
    for (const rel of files) {
      const src = readSource(rel);
      if (/__userApiKeysForSave\s*=\s*\{/.test(src) || /__userApiKeysForSave\[/.test(src)) {
        violators.push(rel + ' (__userApiKeysForSave write)');
      }
      if (/__preferencesApiKeys\s*=\s*\{\s*[^}]/.test(src) && !/getInfo|validate|validationMessage|persist|test/.test(src)) {
        // The preferences bridge object is allowed — it exposes FUNCTIONS,
        // not raw key values. Only flag a write that looks like raw data.
        violators.push(rel + ' (__preferencesApiKeys data write)');
      }
    }
    t.assert(violators.length === 0,
      'no raw-key save caches remain (violators: ' + (violators.join('; ') || 'none') + ')');
  });

  await tester.group('4. No openrouteservice_api_key localStorage writes', async (t) => {
    const files = [...walk('src', ['.mjs', '.js', '.html']), ...walk('js', ['.mjs', '.js'])];
    const violators = [];
    for (const rel of files) {
      const src = readSource(rel);
      if (/localStorage\.setItem\(\s*['"]openrouteservice_api_key['"]/.test(src)) {
        violators.push(rel + ' (openrouteservice_api_key setItem)');
      }
    }
    t.assert(violators.length === 0,
      'no localStorage writes of the ORS key remain (violators: ' + (violators.join('; ') || 'none') + ')');
    // The metadata constant in Config.mjs is a read-only label, not a write.
    const configSrc = readSource('src/utils/Config.mjs');
    t.assert(configSrc.includes("apiKeyStorageKey: 'openrouteservice_api_key'"),
      'Config.mjs metadata constant remains (read-only reference tolerated)');
  });

  await tester.group('5. Server verify adapters exist and stay status-only', async (t) => {
    const providersSrc = readSource('server/api/providers.routes.mjs');
    for (const provider of ['openweather', 'nasa', 'ipgeolocation', 'openrouteservice']) {
      t.assert(new RegExp(`router.post\\('/${provider}/verify'`).test(providersSrc),
        `server owns /${provider}/verify`);
    }
    t.assert(/createVerifyHandler/.test(providersSrc),
      'verify flows share the createVerifyHandler adapter');
    // The adapters must never echo the key back in the response.
    t.assert(!/res\.json\(\{[\s\S]*key:/.test(providersSrc),
      'verify responses do not echo the submitted key');
  });

  const ok = tester.report();
  process.exit(ok ? 0 : 1);
})().catch((err) => {
  console.error('audit-api-key-boundary.tests.js crashed:', err);
  process.exit(2);
});
