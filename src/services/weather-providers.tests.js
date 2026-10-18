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
const weatherNextSrc = fs.readFileSync(path.join(SHELL_DIR, 'WeatherNextProvider.mjs'),          'utf8');

const combined =
  stripEsm(baseSrc) + '\n' +
  stripEsm(owmSrc) + '\n' +
  stripEsm(mockSrc) + '\n' +
  stripEsm(weatherNextSrc) + '\n' +
  ';globalThis.BaseWeatherProvider = BaseWeatherProvider;\n' +
  ';globalThis.OpenWeatherMapProvider = OpenWeatherMapProvider;\n' +
  ';globalThis.MockWeatherProvider = MockWeatherProvider;\n' +
  ';globalThis.WeatherNextProvider = WeatherNextProvider;\n';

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

  // ─── 10. OpenWeatherMapProvider capability expansion: geocodeDirect / airPollution / dailyForecast16 ──
  // The provider now resolves OWM's Geocoding (geo/1.0/direct), Air
  // Pollution (data/2.5/air_pollution) and 16-day daily forecast
  // (data/2.5/forecast/daily) endpoints through the same key seam. These
  // tests exercise the enabled path with a canned httpFetch (OWM-shaped
  // JSON payloads) and the disabled short-circuit.
  await tester.group('OpenWeatherMapProvider: OWM capability methods (geocodeDirect / airPollution / dailyForecast16)', (t) => {
    function makeResponse(status, body) {
      return {
        getResponseCode: () => status,
        getContentText: () => JSON.stringify(body),
      };
    }
    function buildKeyedSandbox(responder) {
      const sb = buildSandbox();
      // Load the combined source FIRST, then install the keyed stubs: the
      // provider files declare top-level `function getApiKey`/`httpFetch`
      // helpers that delegate to globalThis at CALL time, and in the vm
      // context those declarations clobber any pre-load globals — so the
      // stubs must be set after runInContext to survive.
      vm.runInContext(combined, sb);
      sb.getApiKey = () => 'test-owm-key';
      sb.httpFetch = (url) => responder(url);
      return sb;
    }

    // ── geocodeDirect: resolves via geo/1.0/direct ──
    {
      const sb = buildKeyedSandbox((url) => {
        t.assert(url.includes('api.openweathermap.org/geo/1.0/direct'), 'geocodeDirect hits OWM geo/1.0/direct (got: ' + url.slice(0, 60) + '…)');
        t.assert(url.includes('q=Madrid'), 'query is URL-encoded in the request');
        return makeResponse(200, [{ name: 'Madrid', lat: 40.4168, lon: -3.7038, country: 'ES' }]);
      });
      const { OpenWeatherMapProvider } = sb;
      const provider = new OpenWeatherMapProvider();
      const result = provider.geocodeDirect('Madrid');
      t.assert(result && result.lat === 40.4168 && result.lon === -3.7038, 'geocodeDirect returns lat/lon from OWM');
      t.assert(result.name === 'Madrid' && result.country === 'ES', 'geocodeDirect carries name + country');
    }

    // ── geocodeDirect: empty result → null ──
    {
      const sb = buildKeyedSandbox(() => makeResponse(200, []));
      const { OpenWeatherMapProvider } = sb;
      const provider = new OpenWeatherMapProvider();
      t.assert(provider.geocodeDirect('Atlantis') === null, 'geocodeDirect returns null on empty OWM results');
    }

    // ── geocode: prefers OWM direct when a key exists ──
    {
      let nominatimCalled = false;
      const sb = buildKeyedSandbox((url) => {
        if (url.includes('geo/1.0/direct')) {
          return makeResponse(200, [{ name: 'Ciudad Real', lat: 38.9861, lon: -3.9292, country: 'ES' }]);
        }
        nominatimCalled = true;
        return makeResponse(200, []);
      });
      const { OpenWeatherMapProvider } = sb;
      const provider = new OpenWeatherMapProvider();
      const result = provider.geocode('Ciudad Real');
      t.assert(result && result.lat === 38.9861 && result.lon === -3.9292, 'geocode prefers OWM direct when key configured');
      t.assert(nominatimCalled === false, 'Nominatim is NOT called when OWM direct resolves');
    }

    // ── geocode: falls back to Nominatim when OWM direct misses ──
    {
      const sb = buildKeyedSandbox((url) => {
        if (url.includes('geo/1.0/direct')) return makeResponse(200, []);
        return makeResponse(200, [{ lat: '40.4168', lon: '-3.7038', display_name: 'Madrid, Spain' }]);
      });
      const { OpenWeatherMapProvider } = sb;
      const provider = new OpenWeatherMapProvider();
      const result = provider.geocode('Madrid');
      t.assert(result && result.lat === 40.4168 && result.lon === -3.7038, 'geocode falls back to Nominatim when OWM direct misses');
    }

    // ── airPollution: normalized payload ──
    {
      const sb = buildKeyedSandbox((url) => {
        t.assert(url.includes('data/2.5/air_pollution'), 'airPollution hits data/2.5/air_pollution');
        return makeResponse(200, {
          list: [{
            dt: 1700000000,
            main: { aqi: 2 },
            components: { co: 201.94, no2: 0.77, o3: 68.87, so2: 0.64, pm2_5: 0.5, pm10: 0.54 },
          }],
        });
      });
      const { OpenWeatherMapProvider } = sb;
      const provider = new OpenWeatherMapProvider();
      const result = provider.airPollution(40.4168, -3.7038);
      t.assert(result && result.aqi === 2, 'airPollution returns aqi (got ' + JSON.stringify(result) + ')');
      t.assert(result.category === 'Fair', 'airPollution maps aqi 2 → Fair (got "' + (result && result.category) + '")');
      t.assert(result.components && result.components.pm2_5 === 0.5, 'airPollution carries components');
    }

    // ── airPollution: disabled → null ──
    {
      const sb = buildSandbox(); // no key → disabled
      vm.runInContext(combined, sb);
      const { OpenWeatherMapProvider } = sb;
      const provider = new OpenWeatherMapProvider();
      t.assert(provider.airPollution(40.41, -3.70) === null, 'airPollution returns null when disabled');
    }

    // ── dailyForecast16: normalized 16-day list ──
    {
      const sb = buildKeyedSandbox((url) => {
        t.assert(url.includes('data/2.5/forecast/daily'), 'dailyForecast16 hits data/2.5/forecast/daily');
        t.assert(url.includes('cnt=16'), 'dailyForecast16 requests cnt=16');
        const list = Array.from({ length: 16 }, (_, i) => ({
          dt: 1700000000 + i * 86400,
          temp: { day: 20 + i, min: 12 + i, max: 26 + i },
          weather: [{ main: i % 2 === 0 ? 'Clear' : 'Clouds' }],
          pop: 0.2,
          uvi: 5.1,
          speed: 4.2,
        }));
        return makeResponse(200, { list, city: { name: 'Madrid', country: 'ES' } });
      });
      const { OpenWeatherMapProvider } = sb;
      const provider = new OpenWeatherMapProvider();
      const result = provider.dailyForecast16(40.4168, -3.7038);
      t.assert(result && Array.isArray(result.list) && result.list.length === 16, 'dailyForecast16 returns 16 days (got ' + (result && result.list && result.list.length) + ')');
      t.assert(result.city === 'Madrid, ES', 'dailyForecast16 carries city label');
      const first = result.list[0];
      t.assert(first.tempMin === 12 && first.tempMax === 26, 'dailyForecast16 normalizes tempMin/tempMax');
      t.assert(first.condition === 'Clear' && first.pop === 20, 'dailyForecast16 normalizes condition + pop%');
      t.assert(first.uvi === 5.1 && first.wind === 15, 'dailyForecast16 carries uvi + wind km/h');
    }

    // ── dailyForecast16: disabled → null ──
    {
      const sb = buildSandbox(); // no key → disabled
      vm.runInContext(combined, sb);
      const { OpenWeatherMapProvider } = sb;
      const provider = new OpenWeatherMapProvider();
      t.assert(provider.dailyForecast16(40.41, -3.70) === null, 'dailyForecast16 returns null when disabled');
    }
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

  // ─── 11. WeatherNextProvider: disabled-state short-circuit ──────────────────
  await tester.group('WeatherNextProvider: disabled-state short-circuit (fetch returns null)', (t) => {
    const sb = buildSandbox(); // no getWeatherNextAccessToken → disabled
    vm.runInContext(combined, sb);
    const { WeatherNextProvider } = sb;

    const provider = new WeatherNextProvider();

    t.assert(provider.disabled === true, 'disabled getter returns true when no BigQuery credentials');
    t.assert(provider.apiKey === null, 'apiKey getter returns null when disabled');

    const result = provider.fetch('Madrid, ES');
    t.assert(result === null, 'fetch returns null when disabled');

    const result2 = provider.fetch({ name: 'Madrid', lat: 40.41, lon: -3.70 });
    t.assert(result2 === null, 'fetch returns null for coords object when disabled');
  });

  // ─── 12. WeatherNextProvider: fetch requires coordinates ────────────────────
  await tester.group('WeatherNextProvider: fetch requires valid coordinates', (t) => {
    const sb = buildSandbox();
    vm.runInContext(combined, sb);
    const { WeatherNextProvider } = sb;

    const provider = new WeatherNextProvider();

    t.assert(provider.fetch('Madrid, ES') === null, 'name-only location returns null (no coords)');
    t.assert(provider.fetch({ name: 'Madrid' }) === null, 'object without lat/lon returns null');
    t.assert(provider.fetch({ lat: 40.41, lon: -3.70, name: 'Madrid' }) === null, 'coords object returns null when disabled (no token)');
  });

  // ─── 13. WeatherNextProvider: formatSlot returns canonical WeatherSlot ───────
  await tester.group('WeatherNextProvider.formatSlot: returns canonical WeatherSlot shape', (t) => {
    const sb = buildSandbox();
    vm.runInContext(combined, sb);
    const { WeatherNextProvider } = sb;

    const provider = new WeatherNextProvider();

    const match = {
      dt: 1700000000,
      main: { temp: 22, feels_like: 20, humidity: 65 },
      wind: { speed: 12, deg: 180 },
      clouds: { all: 40 },
      pop: 0.3,
      uvi: 5,
      weather: [{ main: 'Clouds' }],
      rain: 3,
      tempMin: 18,
      tempMax: 26,
    };

    const slot = provider.formatSlot(match);
    t.assert(typeof slot.dt === 'number', 'slot.dt is a number');
    t.assert(typeof slot.temp === 'number', 'slot.temp is a number');
    t.assert(typeof slot.feel === 'string' && slot.feel.endsWith('°C'), 'slot.feel ends with °C');
    t.assert(typeof slot.wind === 'number', 'slot.wind is a number');
    t.assert(typeof slot.windDeg === 'number', 'slot.windDeg is a number');
    t.assert(typeof slot.rain === 'number', 'slot.rain is a number');
    t.assert(typeof slot.clouds === 'number', 'slot.clouds is a number');
    t.assert(typeof slot.uvi === 'number', 'slot.uvi is a number (nullable)');
    t.assert(typeof slot.humidity === 'number', 'slot.humidity is a number');
    t.assert(typeof slot.condition === 'string', 'slot.condition is a string');
    t.assert(typeof slot.thermalIcon === 'string', 'slot.thermalIcon is a string');
    t.assert(slot.temp === 22, 'slot.temp matches main.temp');
    t.assert(slot.condition === 'Clouds', 'slot.condition matches weather[0].main');
  });

  // ─── 14. WeatherNextProvider: formatSlot thermalIcon thresholds ─────────────
  await tester.group('WeatherNextProvider.formatSlot: thermalIcon logic (>30=🔥, <5=🧊, else 🌡️)', (t) => {
    const sb = buildSandbox();
    vm.runInContext(combined, sb);
    const { WeatherNextProvider } = sb;

    const provider = new WeatherNextProvider();

    t.assert(provider.formatSlot({ main: { temp: 35, feels_like: 35 } }).thermalIcon === '🔥', 'temp>30 → 🔥');
    t.assert(provider.formatSlot({ main: { temp: 3, feels_like: 3 } }).thermalIcon === '🧊', 'temp<5 → 🧊');
    t.assert(provider.formatSlot({ main: { temp: 20, feels_like: 20 } }).thermalIcon === '🌡️', 'temp in range → 🌡️');
  });

  // ─── 15. WeatherNextProvider: reverseGeocode fallback ───────────────────────
  await tester.group('WeatherNextProvider.reverseGeocode: returns "lat, lon" fallback', (t) => {
    const sb = buildSandbox();
    vm.runInContext(combined, sb);
    const { WeatherNextProvider } = sb;

    const provider = new WeatherNextProvider();

    t.assert(provider.reverseGeocode(40.41, -3.70) === '40.4100, -3.7000',
      'reverseGeocode returns "lat, lon" string');
    t.assert(provider.reverseGeocode(null, -3.70) === 'Unknown Location',
      'null lat returns "Unknown Location"');
    t.assert(provider.reverseGeocode(40.41, NaN) === 'Unknown Location',
      'NaN lon returns "Unknown Location"');
  });

  // ─── 16. WeatherNextProvider: inherits BaseWeatherProvider contract ──────────
  await tester.group('WeatherNextProvider: subclassing BaseWeatherProvider contract', (t) => {
    const sb = buildSandbox();
    vm.runInContext(combined, sb);
    const { WeatherNextProvider, BaseWeatherProvider } = sb;

    const provider = new WeatherNextProvider();
    t.assert(provider instanceof BaseWeatherProvider, 'WeatherNextProvider instanceof BaseWeatherProvider');
    t.assert(typeof provider.fetch === 'function', 'fetch is a function');
    t.assert(typeof provider.formatSlot === 'function', 'formatSlot is a function');
    t.assert(typeof provider.reverseGeocode === 'function', 'reverseGeocode is a function');
  });

  // ─── 17. WeatherNextProvider: static source check ───────────────────────────
  await tester.group('static source check: WeatherNextProvider has no defensive || {} fallbacks', (t) => {
    t.assert(
      !/\|\|\s*\{\s*\}/.test(weatherNextSrc) && !/\?\?\s*\{\s*\}/.test(weatherNextSrc),
      'WeatherNextProvider.mjs must NOT contain || {} or ?? {} defensive fallbacks'
    );
  });

  // ─── 18. WeatherNextProvider: fetch() maps a BigQuery REST response ─────────
  // The slice shipped with a DOUBLE Kelvin→°C conversion — the SQL subtracted
  // 273.15 AND `_kToC` subtracted it again (≈ −261 °C) — and nothing could see
  // it, because every other group exercised the disabled path or `formatSlot`.
  // This group feeds a canned BigQuery response through the ENABLED provider.
  await tester.group('WeatherNextProvider.fetch: maps a BigQuery REST response (single K→°C)', (t) => {
    const rowTime = (offsetSec) => Math.floor(Date.now() / 1000) + offsetSec;
    const FIELDS = ['forecast_time', 'forecast_hour', 'temp_k', 'temp_p50_k', 'temp_p10_k', 'temp_p90_k', 'wind_mps', 'precip_mm_hr', 'rel_humidity_pct', 'cape_jkg'];
    // One row per step: [time, hour, tempK, p50K, p10K, p90K, windMps, precipMmHr, humidity, cape]
    const rows = [
      [rowTime(-3600), 0, 268.15, 269.15, 267.15, 270.15, 5, 1.0, 70, 0],    // −5 °C, 1 mm/hr (snow)
      [rowTime(0), 1, 285.15, 286.15, 284.15, 287.15, 2.5, 0.5, 80, 100],    // 12 °C — the step nearest to now
      [rowTime(3600), 2, 288.15, 289.15, 287.15, 290.15, 10, 2.0, 60, 0],    // 15 °C, 10 m/s
    ];
    const bigQueryBody = {
      schema: { fields: FIELDS.map((name) => ({ name })) },
      rows: rows.map((r) => ({ f: r.map((v) => ({ v: String(v) })) })),
    };
    const makeResponse = (status, body) => ({ getResponseCode: () => status, getContentText: () => JSON.stringify(body) });

    let seenUrl = '';
    let seenBody = null;
    const sb = buildSandbox();
    vm.runInContext(combined, sb);
    sb.APP_CONSTANTS = { WEATHER_NEXT: { PROJECT_ID: 'proj', DATASET_ID: 'ds', TABLE: 'tbl', MAX_HOURS: 120 } };
    sb.getWeatherNextAccessToken = () => 'test-token';
    sb.httpFetch = (url, opts) => { seenUrl = url; seenBody = JSON.parse(opts.payload); return makeResponse(200, bigQueryBody); };

    const { WeatherNextProvider } = sb;
    const provider = new WeatherNextProvider();
    t.assert(provider.disabled === false, 'provider is ENABLED when project + dataset + token are present');

    const result = provider.fetch({ name: 'Madrid', lat: 40.41, lon: -3.70 });
    t.assert(result !== null && result.current && result.forecast && Array.isArray(result.forecast.list),
      'fetch returns { current, forecast.list }');

    // Kelvin → °C exactly once (the shipped bug read ≈ −261 °C here).
    t.assert(result.forecast.list[0].main.temp === -5,
      `first step reads −5 °C from 268.15 K (got ${result.forecast.list[0].main.temp})`);
    t.assert(result.current.main.temp === 12,
      `current reads 12 °C from 285.15 K (got ${result.current.main.temp})`);
    t.assert(result.current.main.feels_like === 13,
      `current feels_like reads 13 °C from temp_p50_k (got ${result.current.main.feels_like})`);
    // `current` is the step NEAREST to now, not forecastList[0].
    t.assert(result.current.dt === Math.floor(rows[1][0]),
      `current is the nearest step to now (got ${result.current.dt}, expected ${rows[1][0]})`);
    t.assert(result.forecast.list.length === 3, `all three steps are carried (got ${result.forecast.list.length})`);
    t.assert(result.forecast.list[2].wind.speed === 36, `10 m/s reads 36 km/h (got ${result.forecast.list[2].wind.speed})`);

    // A forecast step keeps its derived band (no real-time-only gate).
    const slot = provider.formatSlot(result.forecast.list[2]);
    t.assert(slot.tempMin === 13 && slot.tempMax === 17,
      `forecast slot keeps its derived band (got ${slot.tempMin}/${slot.tempMax})`);

    // The SQL is a raw projection: the single conversion lives in the provider.
    t.assert(seenUrl.includes('/projects/proj/queries'), `POSTs to the BigQuery queries endpoint (got ${seenUrl})`);
    t.assert(seenBody.useLegacySql === false, 'uses standard SQL');
    t.assert(seenBody.query.includes('AS temp_k'), 'SQL aliases the raw Kelvin column');
    t.assert(!/-\s*273\.15/.test(seenBody.query), 'SQL no longer converts Kelvin (single owner: the provider)');
    // Precipitation AMOUNT per 3h block (mm), the half `pop`/`rain` cannot
    // state: 2.0 mm/hr in the payload is a 6 mm block.
    t.assert(result.forecast.list[2].precipMm === 6,
      `2.0 mm/hr becomes a 6 mm 3h block (got ${result.forecast.list[2].precipMm})`);
    t.assert(result.current.precipMm === 1.5,
      `the current reading carries its own 3h amount (got ${result.current.precipMm})`);
    t.assert(provider.formatSlot(result.forecast.list[2]).precipMm === 6,
      'formatSlot states the amount the block carries');
    // A sub-zero block IS snow: the source has no phase split, and the block
    // must not be classified as a rain tier before the temperature is read.
    t.assert(result.forecast.list[0].weather[0].main === 'Snow',
      `−5 °C with precipitation is Snow (got ${result.forecast.list[0].weather[0].main})`);
    t.assert(result.forecast.list[0].snowMm === 3,
      `the cold block's 1 mm/hr is a 3 mm snow block (got ${result.forecast.list[0].snowMm})`);
    t.assert(result.forecast.list[1].snowMm === null,
      `a block with no precipitation states no snow amount (got ${result.forecast.list[1].snowMm})`);
  });

  // ─── 19. Amount, not probability: the slot's precipMm half ─────────────────
  // `rain` is a probability, so "12%" and "12 mm" were indistinguishable and
  // nothing could answer "how heavy could the rain be". These groups pin the
  // AMOUNT contract on all three providers: mm per 3h block, null when the
  // payload states nothing (never a fabricated 0).
  await tester.group('OpenWeatherMapProvider.formatSlot: precipMm / snowMm / visibility (amount, not probability)', (t) => {
    const sb = buildSandbox();
    vm.runInContext(combined, sb);
    const { OpenWeatherMapProvider } = sb;
    const provider = new OpenWeatherMapProvider();

    // A 5-day forecast block: OWM states the amount for the 3h block it covers.
    const block = {
      dt: 1700000000,
      main: { temp: 9, feels_like: 7, humidity: 90 },
      wind: { speed: 4, deg: 200 },
      weather: [{ main: 'Rain' }],
      pop: 0.6,
      rain: { '3h': 4.37 },
      clouds: { all: 95 },
    };
    const slot = provider.formatSlot(block);
    t.assert(slot.precipMm === 4.4, `rain{"3h"} 4.37 → 4.4 mm (got ${slot.precipMm})`);
    t.assert(slot.rain === 60, `rain stays the PROBABILITY it always was (got ${slot.rain})`);
    t.assert(slot.snowMm === null, `no snow block → snowMm null, not 0 (got ${slot.snowMm})`);
    t.assert(slot.visibility === null, `a forecast block states no visibility (got ${slot.visibility})`);

    const snowy = provider.formatSlot({ ...block, weather: [{ main: 'Snow' }], rain: undefined, snow: { '3h': 2.5 } });
    t.assert(snowy.snowMm === 2.5, `snow{"3h"} 2.5 → snowMm 2.5 (got ${snowy.snowMm})`);
    t.assert(snowy.precipMm === null, 'a snow-only block states no liquid amount');

    // The current reading states the last HOUR; it is scaled to the same 3h
    // block so consumers never compare an hour to three.
    const now = provider.formatSlot({ dt: 1, main: { temp: 6 }, weather: [{ main: 'Rain' }], rain: { '1h': 1.2 }, visibility: 800 }, true);
    t.assert(now.precipMm === 3.6, `rain{"1h"} 1.2 → 3.6 mm per 3h block (got ${now.precipMm})`);
    t.assert(now.visibility === 800, `visibility is carried in metres (got ${now.visibility})`);

    const dry = provider.formatSlot({ dt: 2, main: { temp: 20 }, weather: [{ main: 'Clear' }], pop: 0 });
    t.assert(dry.precipMm === null && dry.snowMm === null,
      'a payload with no rain/snow object states null, not 0 mm');

    t.assert(provider.formatSlot(undefined).precipMm === null,
      'the empty-slot fallback keeps the field (shape stability)');
  });

  await tester.group('MockWeatherProvider.formatSlot: no amount is claimed', (t) => {
    const sb = buildSandbox();
    vm.runInContext(combined, sb);
    const { MockWeatherProvider } = sb;
    const slot = new MockWeatherProvider().formatSlot({ main: { temp: 9 }, pop: 0.75, weather: [{ main: 'Rain' }] });
    t.assert(slot.precipMm === null, `synthetic data states no amount (got ${slot.precipMm})`);
    t.assert(slot.snowMm === null, 'synthetic data states no snow amount');
    t.assert(slot.visibility === null, 'synthetic data states no visibility');
    t.assert(slot.rain === 75, 'the probability is still there for the fallback path');
  });

  await tester.group('WeatherNextProvider.formatSlot: precipMm only when the block states one', (t) => {
    const sb = buildSandbox();
    vm.runInContext(combined, sb);
    const { WeatherNextProvider } = sb;
    const provider = new WeatherNextProvider();

    const withAmount = provider.formatSlot({ dt: 1, main: { temp: 4 }, precipMm: 9, snowMm: null, weather: [{ main: 'Rain' }] });
    t.assert(withAmount.precipMm === 9, `the block's 3h amount is carried (got ${withAmount.precipMm})`);
    t.assert(withAmount.snowMm === null, 'no snow amount stated → null');

    const legacy = provider.formatSlot({ dt: 2, main: { temp: 4 }, rain: 12, weather: [{ main: 'Rain' }] });
    t.assert(legacy.precipMm === null,
      'a block carrying only the legacy `rain` number states NO amount (null ≠ a fabricated 0)');

    t.assert(provider.formatSlot(undefined).precipMm === null, 'the empty-slot fallback keeps the field');
  });

  return tester.report();
}

runTests()
  .then(ok => { process.exit(ok ? 0 : 1); })
  .catch(err => { console.error('Test runner crashed:', err); process.exit(2); });