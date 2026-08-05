'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, 'inspirationWidget.js'), 'utf8');

function createHarness(pluginState) {
  const calls = [];
  const listeners = {};
  const values = {
    user_location_name: 'Madrid, ES',
    user_location_coords: JSON.stringify({ lat: 40.4, lon: -3.7 })
  };
  const slot = {
    innerHTML: '',
    querySelector() { return null; },
    querySelectorAll() { return []; }
  };
  const document = {
    readyState: 'complete',
    getElementById(id) { return id === 'inspiration-slot' ? slot : null; },
    querySelector() { return null; },
    addEventListener() {}
  };
  const localStorage = {
    getItem(key) { return Object.prototype.hasOwnProperty.call(values, key) ? values[key] : null; },
    setItem(key, value) { values[key] = String(value); },
    removeItem(key) { delete values[key]; }
  };
  const win = {
    UNSPLASH_ASSETS: { inspiration: { fallbacks: [] } },
    localStorage,
    document,
    globalAppEventBus: {
      on(event, callback) {
        (listeners[event] ||= []).push(callback);
        return () => {};
      },
      emit(event, payload) {
        (listeners[event] || []).slice().forEach(callback => callback(payload));
      }
    },
    globalIsPluginEnabled(id) { return pluginState[id] !== false; },
    API: {
      rpc(...args) {
        calls.push(args);
        return Promise.resolve({});
      }
    },
    globalCalculateDistance() { return 0; },
    globalEstimateTravelTime() { return ''; }
  };
  const sandbox = {
    window: win,
    document,
    localStorage,
    console: { log() {}, warn() {}, error() {} },
    setTimeout,
    clearTimeout,
    Date,
    Math,
    JSON,
    Number,
    String,
    Promise
  };
  vm.createContext(sandbox);
  vm.runInContext(source, sandbox);
  return { win, calls, listeners, values, pluginState };
}

async function run() {
  {
    const h = createHarness({ inspiration: true, locations: false, celestial: false });
    h.win.globalGenerateInspiration(false);
    await Promise.resolve();
    assert.equal(h.calls.length, 0, 'disabled data plugins do not trigger an inspiration RPC');
  }

  {
    const h = createHarness({ inspiration: true, locations: true, celestial: false });
    h.win.globalGenerateInspiration(false);
    await Promise.resolve();
    assert.equal(h.calls.length, 1, 'enabled Location Services can trigger an inspiration RPC');
    assert.equal(h.calls[0][6], false, 'disabled Celestial plugin sets fetchAstro=false');
    assert.equal(h.calls[0][7], true, 'enabled Location Services with coordinates sets fetchNearby=true');
  }

  {
    const h = createHarness({ inspiration: true, locations: false, celestial: true });
    h.win.globalGenerateInspiration(false);
    await Promise.resolve();
    assert.equal(h.calls.length, 1, 'enabled Celestial can trigger an inspiration RPC');
    assert.equal(h.calls[0][6], true, 'enabled Celestial sets fetchAstro=true');
    assert.equal(h.calls[0][7], false, 'disabled Location Services sets fetchNearby=false');
  }

  {
    const h = createHarness({ inspiration: true, locations: false, celestial: false });
    let refreshes = 0;
    h.values.insp_cache_favorites = 'cached-favorites';
    h.values.insp_cache_favorites_timestamp = '123';
    h.values.insp_cache_nearby = 'cached-nearby';
    h.values.insp_cache_nearby_lat = '40.4';
    h.values.insp_cache_nearby_lon = '-3.7';
    h.values.insp_cache_astro_v3 = 'cached-astro';
    h.values.insp_cache_astro_v3_timestamp = '123';
    h.win.globalRefreshInspiration = () => { refreshes++; };
    h.win.globalAppEventBus.emit('plugin:toggled', { pluginId: 'locations' });
    assert.equal(refreshes, 1, 'enabling Location Services refreshes inspiration');
    assert.equal(h.values.insp_cache_favorites, undefined, 'Location toggle invalidates favourites cache');
    assert.equal(h.values.insp_cache_nearby, undefined, 'Location toggle invalidates nearby cache');
    assert.equal(h.values.insp_cache_astro_v3, 'cached-astro', 'Location toggle preserves astronomy cache');
    h.win.globalAppEventBus.emit('plugin:toggled', { pluginId: 'celestial' });
    h.win.globalAppEventBus.emit('plugin:toggled', { pluginId: 'weather' });
    assert.equal(refreshes, 2, 'relevant plugin toggles refresh inspiration; unrelated plugins do not');
    assert.equal(h.values.insp_cache_astro_v3, undefined, 'Celestial toggle invalidates astronomy cache');

    const eventHarness = createHarness({ inspiration: true, locations: false, celestial: false });
    eventHarness.pluginState.locations = true;
    eventHarness.win.globalAppEventBus.emit('plugin:toggled', { pluginId: 'locations' });
    await Promise.resolve();
    assert.equal(eventHarness.calls.length, 1, 'Location toggle triggers an inspiration RPC');
    assert.equal(eventHarness.calls[0][6], false, 'disabled Celestial remains excluded after a Location toggle');
    assert.equal(eventHarness.calls[0][7], true, 'enabled Locations requests nearby data after the toggle event');
  }

  console.log('inspirationWidget.tests.js: capability and cache assertions passed');
}

run().catch(error => {
  console.error('FAIL:', error.message);
  process.exit(1);
});
