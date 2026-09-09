/**
 * Tests for js/plugin-event-bus.mjs — the plugin-level pub/sub bus.
 *
 * The module is a window-attached IIFE (no import/export — GAS include
 * pipeline), so it is executed inside a vm sandbox with a `window` stub,
 * then exercised through window.PluginEventBus.
 */

'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');

(async () => {
  let passed = 0;
  let failed = 0;
  const failures = [];

  function ok(cond, msg) {
    if (cond) {
      passed++;
      console.log('  ✓', msg);
    } else {
      failed++;
      failures.push(msg);
      console.error('  ✗', msg);
    }
  }

  try {
    const source = fs.readFileSync(path.join(__dirname, 'plugin-event-bus.mjs'), 'utf8');

    function freshBus() {
      const sandbox = {
        window: {},
        console: {
          warn: () => {},
          error: () => {},
          log: () => {},
        },
      };
      vm.runInNewContext(source, sandbox, { filename: 'plugin-event-bus.mjs' });
      return sandbox.window.PluginEventBus;
    }

    const bus = freshBus();
    ok(bus && typeof bus === 'object', 'window.PluginEventBus is exposed');
    for (const method of ['on', 'off', 'onAny', 'emit', 'emitRpcData', 'getPluginForMethod']) {
      ok(typeof bus[method] === 'function', `PluginEventBus.${method} is a function`);
    }

    // on/emit delivers only to the subscribed plugin+event pair.
    const seen = [];
    bus.on('weather', 'data:updated', (d) => seen.push(['weather', d]));
    bus.on('locations', 'data:updated', (d) => seen.push(['locations', d]));
    bus.on('weather', 'data:error', (d) => seen.push(['weather-error', d]));
    bus.emit('weather', 'data:updated', { x: 1 });
    bus.emit('locations', 'data:updated', { x: 2 });
    bus.emit('weather', 'data:error', { x: 3 });
    ok(seen.length === 3, 'each plugin+event pair receives only its own emissions');

    // off removes a specific listener.
    const bus2 = freshBus();
    const calls = [];
    const cb = (d) => calls.push(d);
    bus2.on('gear', 'data:updated', cb);
    bus2.emit('gear', 'data:updated', 1);
    bus2.off('gear', 'data:updated', cb);
    bus2.emit('gear', 'data:updated', 2);
    ok(calls.length === 1 && calls[0] === 1, 'off(plugin, event, cb) removes the specific listener');

    // off without a callback clears the whole key.
    const bus3 = freshBus();
    const calls3 = [];
    bus3.on('sky', 'data:updated', () => calls3.push(1));
    bus3.on('sky', 'data:updated', () => calls3.push(2));
    bus3.off('sky', 'data:updated');
    bus3.emit('sky', 'data:updated', {});
    ok(calls3.length === 0, 'off(plugin, event) clears all listeners for the key');

    // The unsubscribe function returned by on() works.
    const bus4 = freshBus();
    const calls4 = [];
    const unsub = bus4.on('celestial', 'data:updated', () => calls4.push(1));
    bus4.emit('celestial', 'data:updated', {});
    unsub();
    bus4.emit('celestial', 'data:updated', {});
    ok(calls4.length === 1, 'unsubscribe returned by on() removes the listener');

    // onAny receives (pluginId, eventType, data) for any event.
    const bus5 = freshBus();
    const anySeen = [];
    bus5.onAny((pluginId, eventType, data) => anySeen.push([pluginId, eventType, data]));
    bus5.emit('weather', 'data:updated', { t: 9 });
    bus5.emit('gear', 'data:error', { t: 10 });
    ok(anySeen.length === 2 && anySeen[0][0] === 'weather' && anySeen[1][1] === 'data:error',
      'onAny receives (pluginId, eventType, data) for every event');

    // emitRpcData maps RPC method → plugin and emits data:updated.
    const bus6 = freshBus();
    const rpcSeen = [];
    bus6.on('weather', 'data:updated', (d) => rpcSeen.push(d));
    bus6.emitRpcData('getCurrentWeather', { temp: 22 });
    ok(rpcSeen.length === 1 && rpcSeen[0].method === 'getCurrentWeather' && rpcSeen[0].data.temp === 22,
      'emitRpcData emits data:updated with { method, data } for the mapped plugin');
    bus6.emitRpcData('getWeatherForecast', { days: 5 });
    bus6.emitRpcData('getAirPollution', { aqi: 2 });
    bus6.emitRpcData('getDailyForecast16', { days: 16 });
    ok(rpcSeen.length === 4
      && rpcSeen[1].method === 'getWeatherForecast'
      && rpcSeen[2].method === 'getAirPollution'
      && rpcSeen[3].method === 'getDailyForecast16',
      'weather capability RPC methods all map to the weather plugin');
    bus6.emitRpcData('unknownMethod', {});
    ok(rpcSeen.length === 4, 'emitRpcData is a no-op for unmapped methods');

    // getPluginForMethod.
    ok(bus6.getPluginForMethod('getAstroEventsData') === 'celestial', 'getPluginForMethod maps known methods');
    ok(bus6.getPluginForMethod('nope') === undefined, 'getPluginForMethod returns undefined for unknown methods');

    // Invalid args are safe no-ops.
    const bus7 = freshBus();
    ok(typeof bus7.on('', 'x', () => {}) === 'function', 'on with invalid plugin returns a no-op unsubscribe');
    bus7.emit('', 'x', {}); // must not throw
    ok(true, 'emit with invalid args does not throw');

    // A throwing listener does not break sibling listeners (defensive copy).
    const bus8 = freshBus();
    const got = [];
    bus8.on('gear', 'data:updated', () => { throw new Error('boom'); });
    bus8.on('gear', 'data:updated', () => got.push('ok'));
    bus8.emit('gear', 'data:updated', {});
    ok(got.length === 1 && got[0] === 'ok', 'a throwing listener does not prevent sibling listeners');

    console.log(`\n${passed} passed, ${failed} failed`);
    if (failed > 0) {
      console.log('\nFailures:');
      failures.forEach((f) => console.log('  -', f));
      process.exit(1);
    }
  } catch (err) {
    console.error('\n✗ Test harness crashed:', err.message);
    console.error(err.stack);
    process.exit(1);
  }
})();
