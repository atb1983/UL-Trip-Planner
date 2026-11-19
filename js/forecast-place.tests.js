'use strict';
// Run: node js/forecast-place.tests.js
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert');

const src = fs.readFileSync(path.join(__dirname, 'forecast-place.mjs'), 'utf8')
  .replace(/^export default .*$/m, '')
  .replace(/^export \{.*$/m, '');

function makeSb(entries) {
  const store = entries || {};
  const calls = [];
  const sb = {
    console, Math, Number, String, Object, Array, JSON, isFinite,
    __store: store, __calls: calls,
  };
  sb.window = sb;
  sb.globalThis = sb;
  sb.AppCache = {
    get: (method, args) => {
      const k = method + '|' + JSON.stringify(args);
      return Object.prototype.hasOwnProperty.call(store, k) ? Object.assign({}, store[k]) : null;
    },
  };
  sb.cachedRpc = (method, args, mode, flag, opts) => {
    calls.push({ method, args, opts });
    return Promise.resolve({ temp: 99 });
  };
  vm.createContext(sb);
  vm.runInContext(src, sb);
  return sb;
}

let passed = 0, failed = 0;
function check(name, fn) {
  try { fn(); passed++; console.log('  \u2713 ' + name); }
  catch (e) { failed++; console.log('  \u2717 ' + name + '\n      ' + e.message); }
}

check('resolves the trip places in route order, de-duplicated', () => {
  const sb = makeSb();
  const places = sb.ForecastPlace.resolvePlaces({
    origin: 'Home', originLat: 40, originLon: -3,
    destinations: ['Stop A', 'Stop B'],
    destination: 'Finish', destinationLat: 41, destinationLon: -2,
  });
  // Route order: both intermediate stops, then the end point.
  assert.strictEqual(places.map((p) => p.label).join('|'), 'Home|Stop A|Stop B|Finish');
});

check('draft-shaped destinations keep their own coordinates', () => {
  const sb = makeSb();
  const places = sb.ForecastPlace.resolvePlaces({
    origin: 'Home', originLat: 40, originLon: -3,
    destinations: [{ name: 'Camp', lat: 40.1, lon: -3.1 }],
    destination: 'Finish',
  });
  assert.strictEqual(places[1].label, 'Camp');
  assert.strictEqual(places[1].lat, 40.1);
});

check('50 km is the reuse radius, measured both ways', () => {
  const sb = makeSb();
  const a = { lat: 40, lon: -3 };
  const near = { lat: 40.2, lon: -3.1 };   // ~27 km
  const far = { lat: 41.5, lon: -3.1 };    // ~167 km
  assert.strictEqual(sb.ForecastPlace.nearby(a, near), true);
  assert.strictEqual(sb.ForecastPlace.nearby(a, far), false);
  assert.strictEqual(sb.ForecastPlace.findNearby(a, [far, near]).place, near);
});

check('a cache read never calls the RPC', () => {
  const sb = makeSb();
  sb.ForecastPlace.readCached({ label: 'Home', lat: 40, lon: -3 }, []);
  assert.strictEqual(sb.__calls.length, 0, 'readCached must not fetch');
});

check('a nearby trip place answers a cache miss, with its own key stamped', () => {
  const home = { lat: 40, lon: -3, label: 'Home' };
  const camp = { lat: 40.2, lon: -3.1, label: 'Camp' };
  const args = { lat: home.lat, lon: home.lon, name: 'Home' };
  const sb = makeSb({
    ['getWeatherForecast|' + JSON.stringify(args)]: { temp: 18, location: 'Home' },
  });
  const got = sb.ForecastPlace.readCached(camp, [home, camp]);
  assert(got && got.temp === 18, 'the shared copy is returned');
  assert.strictEqual(got._locKey, '40.2,-3.1', 'stamped for the ASKED place');
  assert.strictEqual(sb.__calls.length, 0, 'still no fetch');
});

check('no cache and no neighbour within 50 km reads null', () => {
  const sb = makeSb();
  const got = sb.ForecastPlace.readCached({ lat: 48, lon: 2, label: 'Far' }, [{ lat: 40, lon: -3, label: 'Home' }]);
  assert.strictEqual(got, null);
});

check('refresh is the only verb that forces a request', () => {
  const sb = makeSb();
  sb.ForecastPlace.refresh({ lat: 40, lon: -3, label: 'Home' });
  assert.strictEqual(sb.__calls.length, 1);
  assert.strictEqual(sb.__calls[0].method, 'getWeatherForecast');
  assert.strictEqual(sb.__calls[0].opts.forceRefresh, true);
  assert.strictEqual(JSON.stringify(sb.__calls[0].args), JSON.stringify({ lat: 40, lon: -3, name: 'Home' }));
});

console.log('\n' + passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
