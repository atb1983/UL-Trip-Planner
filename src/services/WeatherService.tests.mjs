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
import { WeatherInteractor, WeatherService, createTtlCache, attachWeatherCachePersistence } from '../services/WeatherService.mjs';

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

test('payloads state when they were FETCHED; cache hits keep it, forceRefresh advances it', async () => {
  const { provider } = makeProvider();
  installProvider(provider);
  const loc = { name: 'Mock City', lat: 38.984, lon: -3.93 };
  const first = WeatherInteractor.getWeatherData(loc, false, 'live', 'day', 0, 'gt18', 'clear');
  assert.equal(typeof first.fetchedAt, 'number', 'a fetched payload carries its fetch time');
  assert.ok(first.fetchedAt > 0, 'the fetch time is a real epoch');
  await new Promise((resolve) => setTimeout(resolve, 10));
  const cached = WeatherInteractor.getWeatherData(loc, false, 'live', 'day', 0, 'gt18', 'clear');
  assert.equal(cached.fetchedAt, first.fetchedAt,
    'a cache hit keeps the original fetch stamp instead of inventing the paint clock');
  const forced = WeatherInteractor.getWeatherData(loc, true, 'live', 'day', 0, 'gt18', 'clear');
  assert.ok(forced.fetchedAt > first.fetchedAt,
    'forceRefresh advances the fetch stamp, so an Updated badge can move honestly');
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

// ── WeatherService (DI) cache key: the PLACE, never its label ──────────────
//
// The server builds this class via `ServiceRegistry.getWeatherService()` and
// keeps ONE instance per process, so the key is shared by every user. It used
// to be `'ws_' + (name || 'unknown')` while the provider was asked with
// coordinates — so an unnamed payload collapsed onto one entry and a shared
// label collapsed unrelated places. Both shapes were measured against the real
// class (`.freebuff/probe-weather-cache-key.mjs`): four Nameless coordinates
// produced one fetch and four identical answers, and Madrid + Tokyo both named
// 'My Location' returned Madrid for both.

/** A provider that names the place it was asked for, so a wrong answer is
 *  visible instead of merely counted. */
function makeAnsweringProvider() {
  let fetches = 0;
  const seen = [];
  const provider = {
    disabled: false,
    fetch(searchSource) {
      fetches++;
      seen.push(String(searchSource));
      return {
        current: {
          name: 'for:' + searchSource,
          id: 1, dt: 100, sys: {},
          main: { temp: 1, feels_like: 10 },
        },
        forecast: { list: [], city: {} },
      };
    },
    formatSlot() { return { temp: 10, feel: '10°C' }; },
  };
  return { provider, getFetches: () => fetches, getSeen: () => seen.slice() };
}

test('nameless coordinate payloads are cached PER PLACE, not collapsed onto one entry', () => {
  const { provider, getFetches, getSeen } = makeAnsweringProvider();
  const svc = new WeatherService(provider);
  // The Conditions envelope's own call shape: one forecast per route cell,
  // `{ lat, lon }` and no name.
  const madrid = svc.getWeatherData({ lat: 40.416775, lon: -3.70379 }, false, 'live');
  const barcelona = svc.getWeatherData({ lat: 41.3874, lon: 2.1686 }, false, 'live');
  const seville = svc.getWeatherData({ lat: 37.3891, lon: -5.9845 }, false, 'live');
  assert.equal(getFetches(), 3, 'three different places must cost three provider fetches');
  assert.equal(getSeen().length, 3, 'the provider must be asked for each coordinate pair');
  assert.notEqual(madrid.location, barcelona.location, 'Barcelona must not be served Madrid');
  assert.notEqual(madrid.location, seville.location, 'Seville must not be served Madrid');
  assert.notEqual(barcelona.location, seville.location, 'no two places may share one answer');
});

test('a shared generic label does not collapse two continents onto one entry', () => {
  const { provider, getFetches } = makeAnsweringProvider();
  const svc = new WeatherService(provider);
  const madrid = svc.getWeatherData({ lat: 40.416775, lon: -3.70379, name: 'My Location' }, false, 'live');
  const tokyo = svc.getWeatherData({ lat: 35.6762, lon: 139.6503, name: 'My Location' }, false, 'live');
  assert.equal(getFetches(), 2, 'the same label at two coordinates is two places, not one');
  assert.notEqual(madrid.location, tokyo.location, 'Tokyo must not be served Madrid');
});

test('the per-place cache still HITS on a repeat, and rounds to the provider\'s own precision', () => {
  const { provider, getFetches } = makeAnsweringProvider();
  const svc = new WeatherService(provider);
  const first = svc.getWeatherData({ lat: 40.4168, lon: -3.7038 }, false, 'live');
  const again = svc.getWeatherData({ lat: 40.4168, lon: -3.7038 }, false, 'live');
  assert.equal(getFetches(), 1, 'an identical place is a cache HIT');
  assert.equal(first.location, again.location);
  // The same place reached at a different precision (the home store vs the
  // draft's own coordinates) is the SAME place — 3 decimals, the rounding the
  // provider's geocode / air / daily-16 caches already use.
  svc.getWeatherData({ lat: 40.41677, lon: -3.70379 }, false, 'live');
  assert.equal(getFetches(), 1, 'differing precision for one place must not miss the entry');
  // forceRefresh still bypasses it.
  svc.getWeatherData({ lat: 40.4168, lon: -3.7038 }, true, 'live');
  assert.equal(getFetches(), 2, 'forceRefresh re-fetches the same place');
});

test('a payload with neither label nor coordinates is never cached on a shared key', () => {
  const { provider, getFetches } = makeAnsweringProvider();
  const svc = new WeatherService(provider);
  // No place to key on: caching these under one entry is exactly the
  // collision this fix removes, so they are never stored — each call asks.
  svc.getWeatherData({}, false, 'live');
  svc.getWeatherData({}, false, 'live');
  assert.equal(getFetches(), 2, 'an unkeyable payload must not be served from a shared entry');
});

test('one chronological moment gets ONE Real Feel across current, day rows and hourly copies', () => {
  const svc = WeatherInteractor;
  const dt0 = Math.floor(Date.UTC(2026, 11, 28, 10, 0, 0) / 1000);
  const rawSlot = (dt, temp) => ({ dt, temp, feel: String(temp), wind: 25, gust: 40, humidity: 75, clouds: 20, uvi: null, rain: 0 });
  const payload = {
    dt: dt0,
    current: rawSlot(dt0, 6),
    days: [{
      dt: dt0 - 3600,
      actualLow: 4,
      actualHigh: 12,
      start: rawSlot(dt0, 6),
      cold: rawSlot(dt0, 6),
      peak: rawSlot(dt0 + 3 * 3600, 12),
      hourly: [
        { dt: dt0, time: '10:00', slot: rawSlot(dt0, 6) },
        { dt: dt0 + 3 * 3600, time: '13:00', slot: rawSlot(dt0 + 3 * 3600, 12) },
      ],
    }],
  };
  svc._attachEffectiveTemps(payload, { sunriseRaw: dt0 - 3600, sunsetRaw: dt0 + 8 * 3600 }, { lat: 40, lon: -3 }, true);
  const cur = payload.current;
  const day = payload.days[0];
  assert.equal(typeof cur.effectiveC, 'number', 'current states a Real Feel');
  assert.equal(day.cold.effectiveC, cur.effectiveC,
    'the cold copy of the same timestamp states the SAME Real Feel (got '
      + day.cold.effectiveC + ' vs ' + cur.effectiveC + ')');
  assert.equal(day.start.effectiveC, cur.effectiveC, 'day.start copy agrees');
  assert.equal(day.hourly[0].slot.effectiveC, cur.effectiveC,
    'the hourly copy of the same timestamp agrees (got '
      + day.hourly[0].slot.effectiveC + ' vs ' + cur.effectiveC + ')');
  assert.deepEqual(day.hourly[0].slot.effectiveMeta, cur.effectiveMeta,
    'the explanation rides the same single reading');
});
