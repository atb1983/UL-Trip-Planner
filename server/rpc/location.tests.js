'use strict';

const assert = require('node:assert/strict');
const { LOCATION_METHODS, createLocationHandler } = require('./location');

async function run() {
  const calls = [];
  const fakeProvider = {
    reverseGeocode(lat, lon) {
      calls.push(['reverseGeocode', lat, lon]);
      return `Place ${lat},${lon}`;
    },
    geocode(name) {
      calls.push(['geocode', name]);
      if (name === 'Resolvable') return { lat: 1, lon: 2 };
      return null;
    },
  };
  const getWeatherService = () => ({ getProvider: () => fakeProvider });
  const externalFetch = async () => ({
    ok: true,
    json: async () => ({ thumbnail: { source: 'https://img' }, extract: 'A place.' }),
  });
  const nearbyBackend = async (lat, lon) => [{ name: 'Near', lat, lon }];
  const getNearbyLocations = () => nearbyBackend;

  const handler = createLocationHandler({ getWeatherService, externalFetch, getNearbyLocations });
  const bareHandler = createLocationHandler({
    getWeatherService: () => null,
    externalFetch,
    getNearbyLocations: () => null,
  });

  assert.deepEqual(
    [...LOCATION_METHODS].sort(),
    ['deleteRecentLocation', 'fetchNearbyLocations', 'getEnrichedRecentLocations', 'getIpLocation', 'reverseGeocode', 'validateLocation'].sort(),
  );
  assert.equal(handler.canHandle('reverseGeocode'), true, 'reverseGeocode is a location-domain method');
  assert.equal(handler.canHandle('validateLocation'), true, 'validateLocation is a location-domain method');
  assert.equal(handler.canHandle('getGearItems'), false, 'location handler does not claim non-location methods');

  // reverseGeocode with a name echoes the name.
  const named = await handler.execute('reverseGeocode', [{ name: 'Paris' }], 'user-a');
  assert.equal(named.success, true);
  assert.equal(named.name, 'Paris');
  assert.equal(named.cached, false);

  // reverseGeocode with coords delegates to the provider.
  const coord = await handler.execute('reverseGeocode', [{ lat: 48.8, lon: 2.3 }], 'user-a');
  assert.ok(calls.some((c) => c[0] === 'reverseGeocode'), 'reverseGeocode delegated to provider.reverseGeocode');
  assert.equal(coord.name, 'Place 48.8,2.3');

  // Stub RPCs preserve their contract.
  const ip = await handler.execute('getIpLocation', [], 'user-a');
  assert.deepEqual(ip, { success: true, note: 'stub - no impl' });
  const enriched = await handler.execute('getEnrichedRecentLocations', [], 'user-a');
  assert.deepEqual(enriched, { success: true, note: 'stub - no impl' });
  const del = await handler.execute('deleteRecentLocation', ['x'], 'user-a');
  assert.deepEqual(del, { success: true, note: 'stub - no impl' });

  // fetchNearbyLocations delegates to the real discovery backend.
  const nearby = await handler.execute('fetchNearbyLocations', [10, 20, false, 1000, 'all'], 'user-a');
  assert.deepEqual(nearby, [{ name: 'Near', lat: 10, lon: 20 }], 'fetchNearbyLocations delegates to backend');

  // validateLocation: name-only → forward geocode resolves with Wikipedia enrichment.
  const resolved = await handler.execute('validateLocation', ['Resolvable'], 'user-a');
  assert.equal(resolved.success, true);
  assert.equal(resolved.valid, true);
  assert.equal(resolved.lat, 1);
  assert.equal(resolved.lon, 2);
  assert.equal(resolved.wikipedia, 'https://en.wikipedia.org/wiki/Resolvable');
  assert.equal(resolved.image, 'https://img');

  // validateLocation: unresolvable name → valid:false (not a hard error).
  const unresolved = await handler.execute('validateLocation', ['Nowhere'], 'user-a');
  assert.equal(unresolved.success, true);
  assert.equal(unresolved.valid, false);
  assert.equal(unresolved.lat, null);

  // validateLocation: empty name → failure.
  const empty = await handler.execute('validateLocation', [''], 'user-a');
  assert.equal(empty.success, false);

  // Graceful degradation: no weather service → reverseGeocode falls back to a
  // synthetic label (no throw); validateLocation returns valid:false.
  const bareCoord = await bareHandler.execute('reverseGeocode', [{ lat: 1, lon: 2 }], 'user-a');
  assert.equal(bareCoord.success, true, 'reverseGeocode degrades gracefully without a provider');
  const bareVal = await bareHandler.execute('validateLocation', ['Resolvable'], 'user-a');
  assert.equal(bareVal.success, true);
  assert.equal(bareVal.valid, false, 'validateLocation degrades gracefully without a provider');

  // fetchNearbyLocations without a backend → safe stub shape.
  const bareNearby = await bareHandler.execute('fetchNearbyLocations', [1, 2], 'user-a');
  assert.deepEqual(bareNearby, { nearby: [], note: 'stub - discovery backend unavailable' });

  // Input/ownership guards.
  await assert.rejects(
    () => handler.execute('reverseGeocode', [{ name: 'x' }], ''),
    /user ID is required/,
  );
  await assert.rejects(
    () => handler.execute('unknown', [], 'user-a'),
    /Unsupported location RPC method/,
  );
  assert.throws(() => createLocationHandler({}), /requires getWeatherService/);

  console.log('location.tests.js: all assertions passed');
}

if (require.main === module) {
  run().catch((error) => {
    console.error('location.tests.js FAILED:', error);
    process.exitCode = 1;
  });
}

module.exports = { run };
