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
import { WeatherInteractor } from '../services/WeatherService.mjs';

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
