/**
 * WeatherService.tests.mjs — regression tests for WeatherInteractor.getWeatherData
 * caching. Guards the fix for "we call the weather too many times": demo/mock
 * results were never cached (and the "Requested for" log fired before the cache
 * check), so identical requests re-fetched the provider on every call.
 *
 * Run with: node --test src/services/WeatherService.tests.mjs
 *           npm test (auto-discovered by scripts/run-all-tests.mjs)
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { WeatherInteractor, createTtlCache, attachWeatherCachePersistence } from '../services/WeatherService.mjs';

// Real environment provides APP_CONSTANTS globally; stub the slice we touch.
globalThis.APP_CONSTANTS = { WEATHER: { CACHE_VERSION: 'vTEST', CACHE_TTL: 900 } };

/** Build a disabled provider whose fetch counts calls and returns minimal valid data. */
function makeProvider() {
  let fetches = 0;
  const provider = {
    disabled: true,
    fetch(locKey, scenario) {
      fetches++;
      return {
        current: { name: 'X', id: 1, dt: 100, sys: {}, main: { feels_like: 10 } },
        forecast: { list: [], city: {} }
      };
    },
    formatSlot() { return { temp: 10, feel: '10°C' }; }
  };
  return { provider, getFetches: () => fetches };
}

function installProvider(provider) {
  WeatherInteractor.clearCache();
  WeatherInteractor._providers = { live: provider, mock: provider };
}

test('demo (live+disabled) identical calls collapse into ONE provider fetch', () => {
  const { provider, getFetches } = makeProvider();
  installProvider(provider);
  const loc = { name: 'Mock City', lat: 38.984, lon: -3.93 };
  WeatherInteractor.getWeatherData(loc, false, 'live', 'day', 0, 'gt18', 'clear');
  WeatherInteractor.getWeatherData(loc, false, 'live', 'day', 0, 'gt18', 'clear');
  assert.equal(getFetches(), 1, 'second identical demo call must hit cache, not re-fetch');
});

test('createTtlCache dump/load round-trips entries with their remaining TTL', () => {
  const c = createTtlCache();
  c.put('a', 'v1', 600);
  c.put('b', 'v2');
  const dump = c.dump();
  assert.equal(dump.length, 2);
  const c2 = createTtlCache();
  c2.load(dump);
  assert.equal(c2.get('a'), 'v1');
  assert.equal(c2.get('b'), 'v2');
});

test('attachWeatherCachePersistence hydrates from + persists to the injected adapter (server restart fix)', () => {
  let disk = null;
  const c = createTtlCache();
  const attached = attachWeatherCachePersistence(c, {
    read: () => disk,
    write: (json) => { disk = json; },
  });
  assert.equal(attached, true);
  c.put('k', 'payload', 300);
  assert.ok(typeof disk === 'string' && disk.includes('"k"'), 'put writes the snapshot through to the adapter');
  // A fresh cache (simulated server restart) rehydrates from the snapshot.
  const c2 = createTtlCache();
  attachWeatherCachePersistence(c2, { read: () => disk, write: () => {} });
  assert.equal(c2.get('k'), 'payload', 'restarted cache serves the persisted entry');
  // Refuses to attach when the adapter is missing.
  assert.equal(attachWeatherCachePersistence(createTtlCache(), {}), false, 'no adapter → stays in-memory (opt-in)');
});

test('mock mode is scenario-specific AND caches repeats (clear != extreme)', () => {
  const { provider, getFetches } = makeProvider();
  installProvider(provider);
  const loc = { name: 'Mock City', lat: 38.984, lon: -3.93 };
  const m1 = WeatherInteractor.getWeatherData(loc, false, 'mock', 'day', 0, 'gt18', 'clear');
  const m2 = WeatherInteractor.getWeatherData(loc, false, 'mock', 'day', 0, 'gt18', 'extreme');
  const m3 = WeatherInteractor.getWeatherData(loc, false, 'mock', 'day', 0, 'gt18', 'clear'); // repeat
  assert.equal(m1.demoScenario, 'clear');
  assert.equal(m2.demoScenario, 'extreme');
  // clear, extreme => 2 distinct fetches; the repeated clear => cache HIT (no 3rd fetch)
  assert.equal(getFetches(), 2, 'distinct scenarios fetch once each; repeat hits cache');
  assert.notEqual(m1, m2, 'different scenarios must not share a cached object');
});

test('forceRefresh bypasses the cache for an otherwise-identical call', () => {
  const { provider, getFetches } = makeProvider();
  installProvider(provider);
  const loc = { name: 'Mock City', lat: 38.984, lon: -3.93 };
  WeatherInteractor.getWeatherData(loc, false, 'live', 'day', 0, 'gt18', 'clear');
  WeatherInteractor.getWeatherData(loc, true, 'live', 'day', 0, 'gt18', 'clear');
  assert.equal(getFetches(), 2, 'forceRefresh must re-fetch despite an identical prior call');
});

test('WeatherService.airPollution / dailyForecast16 passthrough to the provider', () => {
  const air = { aqi: 2, category: 'Fair', components: {} };
  const daily = { list: [{ dt: 1 }], city: 'X' };
  let airCalls = 0;
  let dailyCalls = 0;
  const provider = {
    disabled: false,
    fetch() { return null; },
    airPollution(lat, lon) { airCalls++; return { ...air, lat, lon }; },
    dailyForecast16(lat, lon) { dailyCalls++; return { ...daily, lat, lon }; },
  };
  const svc = new WeatherService(provider);
  const airResult = svc.airPollution(40.4, -3.7);
  assert.equal(airResult.aqi, 2);
  assert.equal(airCalls, 1);
  const dailyResult = svc.dailyForecast16(40.4, -3.7);
  assert.equal(dailyResult.city, 'X');
  assert.equal(dailyCalls, 1);
  // Providers without the capability return null (graceful, not a crash).
  const basic = new WeatherService({ disabled: false, fetch() { return null; } });
  assert.equal(basic.airPollution(1, 2), null);
  assert.equal(basic.dailyForecast16(1, 2), null);
});
