/**
 * weather-providers.tests.js — P6.0 PR-N — tests for the WeatherProvider extraction.
 * ==================================================================================
 *
 * Covers the 4 artifacts created in P6.0:
 *   - src/services/weather-providers/IWeatherProvider.mjs       (JSDoc interface — empty runtime)
 *   - src/services/weather-providers/BaseWeatherProvider.mjs    (abstract base — throws on unimplemented)
 *   - src/services/weather-providers/OpenWeatherMapProvider.mjs (OWM live — disabled + null short-circuit)
 *   - src/services/weather-providers/MockWeatherProvider.mjs    (synthetic 5-scenario 120h forecast)
 *
 * Strategy mirrors src/shell/shell.tests.js:
 *   - Use vm.runInContext to load the .mjs sources (stripped of imports/exports).
 *   - Provide a sandbox with stub `Utils/EnvKey.mjs#getApiKey` (returns null so OWM
 *     `disabled=true` short-circuits without calling httpFetch).
 *   - Use the project's in-house SimpleTester pattern (no jest/mocha deps).
 *
 * Coverage matrix (mirrors P0.2 ALPHA + P0.3 dark-block design):
 *   - Static source check: no `|| {}` / `?? {}` defensive fallbacks in any provider
 *     (catches silent-zero-token-drop patterns; loud-failure contract).
 *   - Runtime contract: BaseWeatherProvider throws on fetch/formatSlot; subclasses
 *     provide concrete implementations.
 *   - Functional: MockWeatherProvider fetch generates {current, forecast} with
 *     120-hour forecast for all 5 scenarios; formatSlot returns canonical slot shape;
 *     reverseGeocode returns the documented "Mock City, MC" stub.
 *   - Functional: OpenWeatherMapProvider fetch returns null when disabled.
 *   - IWeatherProvider: empty runtime module (JSDoc-only contract).
 *
 * Run with:    node src/services/weather-providers.tests.js
 *              npm test (added to the chain in package.json)
 */

'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');

// ─── SimpleTester (in-house, matches project's minimal-deps test style) ────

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

// ─── ESM → CJS source transform + sandbox setup ─────────────────────────────
//
// vm.runInContext parses the source as CJS (no `import` / `export` keywords).
// Strip both, then concatenate the 4 .mjs files in dependency order
// (IWeatherProvider is JSDoc-only and skipped; BaseWeatherProvider →
// OpenWeatherMapProvider + MockWeatherProvider) so the imports resolve
// in scope. The Utils/* imports (getApiKey, httpFetch, createTtlCache) are
// stubbed via the sandbox so the test runs without real network or cache.

function stripEsm(src) {
  return src
    .replace(/^\s*import\s+[^;]+;\s*$/gm, '')  // strip ESM imports
    .replace(/^\s*export\s+/gm, '');            // strip "export " kw
}

const SHELL_DIR = path.join(__dirname, 'weather-providers');
const baseSrc        = fs.readFileSync(path.join(SHELL_DIR, 'BaseWeatherProvider.mjs'),         'utf8');
const owmSrc         = fs.readFileSync(path.join(SHELL_DIR, 'OpenWeatherMapProvider.mjs'),       'utf8');
const mockSrc        = fs.readFileSync(path.join(SHELL_DIR, 'MockWeatherProvider.mjs'),          'utf8');

const combined =
  stripEsm(baseSrc) + '\n' +
  stripEsm(owmSrc) + '\n' +
  stripEsm(mockSrc) + '\n' +
  ';globalThis.BaseWeatherProvider = BaseWeatherProvider;\n' +
  ';globalThis.OpenWeatherMapProvider = OpenWeatherMapProvider;\n' +
  ';globalThis.MockWeatherProvider = MockWeatherProvider;\n';

// ─── Sandbox setup ───────────────────────────────────────────────────────────
//
// Stubs for Utils/* imports:
//   - getApiKey returns null → OWM `disabled` getter returns true → fetch short-circuits
//   - httpFetch: not actually called in tests (we only test disabled path)
//   - createTtlCache: in-memory Map-backed cache with .get/.put methods
//
// The stub uses globalThis to expose the stubs so the stripped `import`
// statements (which become bare references in the sandbox) resolve via
// the script's outer scope.

function buildSandbox() {
  const _cacheStore = new Map();
  const sandbox = {
    console,
    setTimeout, clearTimeout, setInterval, clearInterval,
    // Utils stubs (referenced by the stripped imports)
    getApiKey: () => null,                    // → OWM disabled=true → fetch returns null
    httpFetch: () => { throw new Error('httpFetch should not be called in disabled-state tests'); },
    createTtlCache: () => ({
      get: (k) => _cacheStore.get(k),
      put: (k, v) => _cacheStore.set(k, v),
    }),
  };
  vm.createContext(sandbox);
  return sandbox;
}

// ─── Test runner ────────────────────────────────────────────────────────────

async function runTests() {
  const tester = new SimpleTester();

  // ─── 1. BaseWeatherProvider: loud-failure contract ────────────────────────
  await tester.group('BaseWeatherProvider: throws on unimplemented methods (loud-failure)', (t) => {
    const sb = buildSandbox();
    vm.runInContext(combined, sb);
    const { BaseWeatherProvider } = sb;

    const bp = new BaseWeatherProvider();

    let fetchThrew = false;
    try { bp.fetch('anywhere'); } catch (e) { fetchThrew = true; }
    t.assert(fetchThrew, 'BaseWeatherProvider.fetch() throws (loud-failure contract)');

    let formatThrew = false;
    try { bp.formatSlot({}); } catch (e) { formatThrew = true; }
    t.assert(formatThrew, 'BaseWeatherProvider.formatSlot() throws (loud-failure contract)');

    // reverseGeocode has a default fallback (no throw) — it's the one
    // method the base class provides a sensible default for.
    const fallback = bp.reverseGeocode(40.41, -3.70);
    t.assert(fallback === '40.4100, -3.7000', `default reverseGeocode returns "lat, lon" string: got "${fallback}"`);
  });

  // ─── 2. MockWeatherProvider: fetch shape for all 5 scenarios ─────────────
  await tester.group('MockWeatherProvider.fetch: returns {current, forecast} for all 5 scenarios', (t) => {
    const sb = buildSandbox();
    vm.runInContext(combined, sb);
    const { MockWeatherProvider } = sb;

    const provider = new MockWeatherProvider();

    for (const scenario of ['clear', 'bad', 'extreme', 'night', 'heat']) {
      const result = provider.fetch('Mock City, World', scenario);
      t.assert(result !== null && typeof result === 'object', `[${scenario}] fetch returns an object`);
      t.assert(result.current && typeof result.current === 'object', `[${scenario}] fetch returns .current`);
      t.assert(result.forecast && Array.isArray(result.forecast.list), `[${scenario}] fetch returns .forecast.list array`);
      t.assert(result.forecast.list.length === 120, `[${scenario}] forecast has 120 hourly entries (5 days), got ${result.forecast.list.length}`);
      t.assert(typeof result.current.main.temp === 'number', `[${scenario}] current.main.temp is a number`);
      t.assert(typeof result.current.weather[0].main === 'string', `[${scenario}] current.weather[0].main is a string`);
    }
  });

  // ─── 3. MockWeatherProvider: scenario-specific temperatures ────────────────
  await tester.group('MockWeatherProvider: scenario-specific current.temp behavior', (t) => {
    const sb = buildSandbox();
    vm.runInContext(combined, sb);
    const { MockWeatherProvider } = sb;

    const provider = new MockWeatherProvider();

    const heat = provider.fetch('X', 'heat').current.main.temp;
    const extreme = provider.fetch('X', 'extreme').current.main.temp;
    const bad = provider.fetch('X', 'bad').current.main.temp;
    const night = provider.fetch('X', 'night').current.main.temp;
    const clear = provider.fetch('X', 'clear').current.main.temp;

    t.assert(heat === 36, `heat scenario: current.temp=36 (got ${heat})`);
    t.assert(extreme === -8, `extreme scenario: current.temp=-8 (got ${extreme})`);
    t.assert(bad === 9, `bad scenario: current.temp=9 (got ${bad})`);
    t.assert(night === 5, `night scenario: current.temp=5 (got ${night})`);
    t.assert(clear === 20, `clear scenario: current.temp=20 (got ${clear})`);
  });

  // ─── 4. MockWeatherProvider.formatSlot: returns canonical WeatherSlot shape ─
  await tester.group('MockWeatherProvider.formatSlot: returns canonical WeatherSlot shape', (t) => {
    const sb = buildSandbox();
    vm.runInContext(combined, sb);
    const { MockWeatherProvider } = sb;

    const provider = new MockWeatherProvider();

    // formatSlot handles undefined gracefully via the defensive default
    const slot = provider.formatSlot(undefined);
    t.assert(typeof slot.dt === 'number', 'slot.dt is a number');
    t.assert(typeof slot.temp === 'number', 'slot.temp is a number');
    t.assert(typeof slot.feel === 'string' && slot.feel.endsWith('°C'), `slot.feel ends with °C (got "${slot.feel}")`);
    t.assert(typeof slot.wind === 'number', 'slot.wind is a number');
    t.assert(typeof slot.windDeg === 'number', 'slot.windDeg is a number');
    t.assert(typeof slot.rain === 'number', 'slot.rain is a number');
    t.assert(typeof slot.clouds === 'number', 'slot.clouds is a number');
    t.assert(typeof slot.uvi === 'number', 'slot.uvi is a number');
    t.assert(typeof slot.humidity === 'number', 'slot.humidity is a number');
    t.assert(typeof slot.condition === 'string', 'slot.condition is a string');
    t.assert(typeof slot.thermalIcon === 'string', 'slot.thermalIcon is a string');
  });

  // ─── 5. MockWeatherProvider: thermalIcon thresholds ────────────────────────
  await tester.group('MockWeatherProvider.formatSlot: thermalIcon logic (>30=🔥, <5=🧊, else 🌡️)', (t) => {
    const sb = buildSandbox();
    vm.runInContext(combined, sb);
    const { MockWeatherProvider } = sb;

    const provider = new MockWeatherProvider();

    t.assert(provider.formatSlot({ main: { temp: 35, feels_like: 35 } }).thermalIcon === '🔥', 'temp>30 → 🔥');
    t.assert(provider.formatSlot({ main: { temp: 3, feels_like: 3 } }).thermalIcon === '🧊', 'temp<5 → 🧊');
    t.assert(provider.formatSlot({ main: { temp: 20, feels_like: 20 } }).thermalIcon === '🌡️', 'temp in range → 🌡️');
  });

  // ─── 6. MockWeatherProvider.reverseGeocode: stub returns "Mock City, MC" ───
  await tester.group('MockWeatherProvider.reverseGeocode: returns stub "Mock City, MC"', (t) => {
    const sb = buildSandbox();
    vm.runInContext(combined, sb);
    const { MockWeatherProvider } = sb;

    const provider = new MockWeatherProvider();

    t.assert(provider.reverseGeocode(40.41, -3.70) === 'Mock City, MC',
      `reverseGeocode returns "Mock City, MC" stub (got "${provider.reverseGeocode(0, 0)}")`);
  });

  // ─── 7. OpenWeatherMapProvider: disabled-state short-circuit ───────────────
  await tester.group('OpenWeatherMapProvider: disabled-state short-circuit (fetch returns null)', (t) => {
    const sb = buildSandbox();  // getApiKey stub returns null → disabled=true
    vm.runInContext(combined, sb);
    const { OpenWeatherMapProvider } = sb;

    const provider = new OpenWeatherMapProvider();

    t.assert(provider.disabled === true, 'disabled getter returns true when no API key');
    t.assert(provider.apiKey === null, 'apiKey getter returns null');

    const result = provider.fetch('Madrid, ES');
    t.assert(result === null, 'fetch returns null when disabled (Phase 13 short-circuit)');
  });

  // ─── 8. OpenWeatherMapProvider.reverseGeocode: disabled-state ─────────────
  await tester.group('OpenWeatherMapProvider.reverseGeocode: returns "Unknown Location" when disabled', (t) => {
    const sb = buildSandbox();
    vm.runInContext(combined, sb);
    const { OpenWeatherMapProvider } = sb;

    const provider = new OpenWeatherMapProvider();
    const result = provider.reverseGeocode(40.41, -3.70);
    t.assert(result === 'Unknown Location', `reverseGeocode returns "Unknown Location" when disabled (got "${result}")`);
  });

  // ─── 9. BaseWeatherProvider.reverseGeocode: null/undefined coords guard ───
  await tester.group('BaseWeatherProvider.reverseGeocode: never crashes on null coords (lat is null)', (t) => {
    const sb = buildSandbox();
    vm.runInContext(combined, sb);
    const { BaseWeatherProvider } = sb;

    const provider = new BaseWeatherProvider();
    // Regression: a stored home location with lat: null previously crashed
    // with "can't access property toFixed, lat is null" (PR: null-lat guard).
    const cases = [
      { lat: null, lon: 40.41 },
      { lat: 40.41, lon: null },
      { lat: undefined, lon: 40.41 },
      { lat: '40.41', lon: -3.70 }, // non-number strings must not reach toFixed
      { lat: NaN, lon: -3.70 },
      { lat: Infinity, lon: -3.70 },
    ];
    for (const c of cases) {
      let threw = false;
      let out = null;
      try { out = provider.reverseGeocode(c.lat, c.lon); } catch (e) { threw = true; }
      t.assert(!threw, `reverseGeocode(${c.lat}, ${c.lon}) must not throw (got ${threw})`);
      t.assert(out === 'Unknown Location', `reverseGeocode(${c.lat}, ${c.lon}) returns "Unknown Location" (got "${out}")`);
    }
    // Valid coords still format normally.
    t.assert(provider.reverseGeocode(40.41, -3.70) === '40.4100, -3.7000',
      'valid coords still format to "lat, lon"');
  });

  // ─── 10. Static source check: no `|| {}` / `?? {}` defensive fallbacks ─────
  await tester.group('static source check: no `|| {}` / `?? {}` defensive fallbacks (loud-failure contract)', (t) => {
    // Mirror build-theme-css.tests.js's static check. Any future refactor
    // that adds a defensive fallback (e.g. `Object.entries(THEME.DARK ?? {})`)
    // would silently mask contract violations. The static check guards
    // the loud-failure contract.
    for (const [filename, src] of [
      ['BaseWeatherProvider.mjs', baseSrc],
      ['OpenWeatherMapProvider.mjs', owmSrc],
      ['MockWeatherProvider.mjs', mockSrc],
    ]) {
      t.assert(
        !/\|\|\s*\{\s*\}/.test(src) && !/\?\?\s*\{\s*\}/.test(src),
        `${filename} must NOT contain \`|| {}\` or \`?? {}\` defensive fallbacks (loud-failure contract)`
      );
    }

    // Also confirm IWeatherProvider.mjs is JSDoc-only — exports nothing at runtime.
    const ifaceSrc = fs.readFileSync(path.join(SHELL_DIR, 'IWeatherProvider.mjs'), 'utf8');
    t.assert(ifaceSrc.includes('export {}'), 'IWeatherProvider.mjs has `export {};` (JSDoc-only marker)');
    t.assert(ifaceSrc.includes('@typedef'), 'IWeatherProvider.mjs has @typedef declarations');
  });

  // ─── 10. Runtime contract: subclassing BaseWeatherProvider works ───────────
  await tester.group('runtime contract: subclassing BaseWeatherProvider + overriding fetch works', (t) => {
    const sb = buildSandbox();
    vm.runInContext(combined, sb);
    const { BaseWeatherProvider } = sb;

    // A future provider can extend BaseWeatherProvider without inheriting
    // the throw-on-unimplemented behavior for the methods it overrides.
    const FakeProvider = class extends BaseWeatherProvider {
      fetch() { return { custom: true }; }
      formatSlot(m) { return { dt: m.dt, temp: 0, feel: '0°C', wind: 0, windDeg: 0, gust: null, rain: 0, clouds: 0, uvi: 0, humidity: 0, condition: 'Custom', thermalIcon: '🌡️' }; }
    };

    const p = new FakeProvider();
    t.assert(p.fetch().custom === true, 'subclass override of fetch works');
    t.assert(typeof p.formatSlot({ dt: 1 }) === 'object', 'subclass override of formatSlot works');

    // And the parent's reverseGeocode default fallback is inherited.
    t.assert(typeof p.reverseGeocode(0, 0) === 'string', 'subclass inherits default reverseGeocode from BaseWeatherProvider');
  });

  return tester.report();
}

runTests()
  .then(ok => { process.exit(ok ? 0 : 1); })
  .catch(err => { console.error('Test runner crashed:', err); process.exit(2); });