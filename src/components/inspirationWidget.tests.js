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
    const h = createHarness({ discovery: true, locations: false, celestial: false });
    h.win.globalGenerateInspiration(false);
    await Promise.resolve();
    assert.equal(h.calls.length, 0, 'disabled data plugins do not trigger an inspiration RPC');
  }

  {
    const h = createHarness({ discovery: true, locations: true, celestial: false });
    h.win.globalGenerateInspiration(false);
    await Promise.resolve();
    assert.equal(h.calls.length, 1, 'enabled Location Services can trigger an inspiration RPC');
    assert.equal(h.calls[0][6], false, 'disabled Celestial plugin sets fetchAstro=false');
    assert.equal(h.calls[0][7], true, 'enabled Location Services with coordinates sets fetchNearby=true');
  }

  {
    const h = createHarness({ discovery: true, locations: false, celestial: true });
    h.win.globalGenerateInspiration(false);
    await Promise.resolve();
    assert.equal(h.calls.length, 1, 'enabled Celestial can trigger an inspiration RPC');
    assert.equal(h.calls[0][6], true, 'enabled Celestial sets fetchAstro=true');
    assert.equal(h.calls[0][7], false, 'disabled Location Services sets fetchNearby=false');
  }

  {
    const h = createHarness({ discovery: true, locations: false, celestial: false });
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

    const eventHarness = createHarness({ discovery: true, locations: false, celestial: false });
    eventHarness.pluginState.locations = true;
    eventHarness.win.globalAppEventBus.emit('plugin:toggled', { pluginId: 'locations' });
    await Promise.resolve();
    assert.equal(eventHarness.calls.length, 1, 'Location toggle triggers an inspiration RPC');
    assert.equal(eventHarness.calls[0][6], false, 'disabled Celestial remains excluded after a Location toggle');
    assert.equal(eventHarness.calls[0][7], true, 'enabled Locations requests nearby data after the toggle event');
  }

  {
    // Empty configured sources must reach modern widget consumers immediately
    // instead of waiting for the dashboard timeout.
    const h = createHarness({ locations: true, celestial: true, discovery: true });
    h.values.insp_celestial = 'false';
    h.values.insp_moon = 'false';
    h.values.insp_activities = 'false';
    h.values.insp_favorites = 'false';
    h.values.insp_discovery = 'false';
    h.values.insp_savedRoutes = 'false';
    let emittedChoice;
    let emittedReason;
    h.win.globalGenerateInspiration(false, false, null, (choice, reason) => {
      emittedChoice = choice;
      emittedReason = reason;
    });
    await Promise.resolve();
    assert.equal(emittedChoice, null, 'empty source configuration emits no fabricated choice');
    assert.equal(emittedReason, 'sources-empty', 'empty source configuration emits an actionable reason code');
  }

  {
    // Strategy G (saved routes) must headline the ROUTE name, not just the
    // first waypoint ("Location 1"). Seed a named route + stub Math.random
    // so weighted selection deterministically lands on the saved-route idea.
    const h = createHarness({ discovery: true, locations: true, celestial: true });
    const realRandom = Math.random;
    Math.random = () => 0.99;
    try {
      h.values.td_saved_routes = JSON.stringify([
        {
          id: 'r1', name: 'Test Ridge Loop', activity: 'hiking',
          distance: 12, duration: 3600,
          waypoints: [{ name: 'Trailhead A', lat: 40.41, lon: -3.71 }]
        }
      ]);
      h.win.globalGenerateInspiration(false);
      await new Promise(r => setTimeout(r, 5)); // flush getInspirationData RPC + render
      const _slot = h.win.document.getElementById('inspiration-slot');
      assert.ok(_slot.innerHTML.includes('Test Ridge Loop'),
        'saved-route inspiration headlines the route name');
      assert.ok(_slot.innerHTML.includes('Trailhead A'),
        'saved-route inspiration still surfaces the starting waypoint');
    } finally {
      Math.random = realRandom;
    }
  }

  {
    // Regression: the season fallback's `const seasonImgs = _UAL.seasons`
    // was swallowed by a trailing // comment, so seasonImgs was undefined
    // and the photography fallback threw ReferenceError — the Inspiration
    // widget rendered blank '' for a user with only saved favourites or
    // discovered landmarks (no golden/blue-hour motif currently matching).
    // Assert (a) seasonImgs is on its own line, and (b) a favourites-only
    // cached render still resolves a real card instead of crashing.
    assert.ok(source.includes('\n        const seasonImgs = _UAL.seasons || {};'),
      'season fallback declares seasonImgs on its own line (was swallowed by a // comment)');

    const h = createHarness({ locations: true, celestial: true, discovery: true });
    // Cache a favourites-only data set + empty discovery/astro so the render
    // path exercises the season fallback branch (places present, no motif).
    h.values.insp_cache_favorites = JSON.stringify([{ name: 'Madrid, ES', lat: 40.4, lon: -3.7, img: 'x' }]);
    h.values.insp_cache_favorites_timestamp = String(Date.now());
    h.values.insp_cache_nearby = JSON.stringify([]);
    h.values.insp_cache_nearby_lat = '40.4';
    h.values.insp_cache_nearby_lon = '-3.7';
    h.values.insp_cache_astro_v3 = JSON.stringify({ events: [] });
    h.values.insp_cache_astro_v3_timestamp = String(Date.now());

    let emitted;
    let threw = null;
    try {
      h.win.globalGenerateInspiration(false, false, null, (c) => { emitted = c; });
    } catch (e) { threw = e; }
    await new Promise(r => setTimeout(r, 8));
    assert.ok(!threw, 'favourites-only generation does not throw (' + (threw && threw.message) + ')');
    assert.ok(emitted, 'favourites-only generation emits a choice (not a blank / crash)');
    assert.ok(emitted.text && String(emitted.text).trim(), 'emitted choice has real idea text (not "" )');
  }

  {
    // A suggestion's duration is DERIVED from the km and activity it quotes,
    // never a hardcoded day count (user report 2026-11: "for a walk of 5km we
    // shouldn't have a duration of 2 days"). Every strategy routes through the
    // pace-based duration helper.
    assert.ok(!/time: '\d+'/.test(source), 'no suggestion hardcodes its day count');
    assert.ok((source.match(/time: _inspDurationDays\(/g) || []).length >= 8,
      'every suggestion strategy derives its duration');
    assert.ok(source.includes('Math.min(7, Math.max(1, Math.ceil(hours / INSP_MAX_HOURS_DAY)))'),
      'duration is computed from distance/pace (hours per day)');

    const h = createHarness({ locations: true, celestial: true, discovery: true });
    h.values.insp_cache_favorites = JSON.stringify([{ name: 'Madrid, ES', lat: 40.4, lon: -3.7, img: 'x' }]);
    h.values.insp_cache_nearby = JSON.stringify([]);
    h.values.insp_cache_astro_v3 = JSON.stringify({ events: [] });
    let emitted;
    h.win.globalGenerateInspiration(false, false, null, (c) => { emitted = c; });
    await new Promise(r => setTimeout(r, 8));
    assert.ok(emitted, 'a suggestion is emitted');
    assert.ok(/^\d+$/.test(String(emitted.time || '')) && Number(emitted.time) >= 1 && Number(emitted.time) <= 7,
      'the emitted duration is a pace-derived day count');
  }

  {
    // User report: "Could not load inspiration right now" with ONLY saved
    // favourites selected as a source. The server's getInspirationData RPC
    // is a Phase 32 no-op stub returning {} — so on a cold/expired cache the
    // widget's favourites list stayed empty, handleAllData hit its
    // empty-state early-return WITHOUT calling onChoice, and the widget's
    // 15s timeout painted the error state. Regression: with client-side
    // favourites present (td_favourite_places) and a cold cache, generation
    // must fall back to the canonical client store and still emit a choice.
    assert.ok(source.includes('function _inspirationReadClientFavourites'),
      'client favourites fallback helper defined');
    assert.ok(source.includes("localStorage.getItem('td_favourite_places')"),
      'client favourites fallback reads the canonical td_favourite_places key');

    const h = createHarness({ locations: true, celestial: false, discovery: true });
    // Favourites as the ONLY enabled source (everything else off).
    h.values.insp_celestial = 'false';
    h.values.insp_moon = 'false';
    h.values.insp_activities = 'false';
    h.values.insp_discovery = 'false';
    h.values.insp_savedRoutes = 'false';
    // Cold cache (no insp_cache_favorites) + real client-side favourites.
    delete h.values.insp_cache_favorites;
    delete h.values.insp_cache_favorites_timestamp;
    h.values.td_favourite_places = JSON.stringify([
      { id: 'f1', name: 'Sierra de Guadarrama, ES', lat: 40.78, lon: -3.9, img: 'x' },
      { id: 'f2', name: 'Pedriza, ES', lat: 40.75, lon: -3.87, img: 'x' }
    ]);

    let emitted;
    let threw = null;
    try {
      h.win.globalGenerateInspiration(false, false, null, (c) => { emitted = c; });
    } catch (e) { threw = e; }
    await new Promise(r => setTimeout(r, 8)); // flush getInspirationData RPC + render
    assert.ok(!threw, 'favourites-only cold-cache generation does not throw (' + (threw && threw.message) + ')');
    assert.ok(emitted, 'favourites-only cold-cache generation emits a choice (RPC stub fallback)');
    assert.ok(emitted.place && /Sierra de Guadarrama|Pedriza/.test(String(emitted.place.name || '')),
      'emitted choice draws from the client-side saved favourites');
    assert.ok(h.values.insp_cache_favorites && h.values.insp_cache_favorites.indexOf('Sierra de Guadarrama') !== -1,
      'client favourites are seeded into the inspiration cache for the next render');
  }

  {
    // Sibling bug (user report): "Could not load inspiration right now" with
    // ONLY discovery landmark ideas selected. Discovery places also come only
    // from the stub getInspirationData RPC's discoveryPlaces — which never
    // arrives — so on a cold cache the discovery list stayed empty and the
    // widget timed out. Regression: with td_discovery_places populated
    // client-side, discovery-only generation must fall back and emit a choice.
    const h = createHarness({ locations: true, celestial: false, discovery: true });
    h.values.insp_celestial = 'false';
    h.values.insp_moon = 'false';
    h.values.insp_activities = 'false';
    h.values.insp_favorites = 'false';
    h.values.insp_savedRoutes = 'false';
    delete h.values.insp_cache_nearby;
    delete h.values.insp_cache_nearby_lat;
    delete h.values.insp_cache_nearby_lon;
    h.values.td_discovery_places = JSON.stringify([
      { id: 'd1', name: 'La Pedriza, ES', lat: 40.75, lon: -3.87, img: 'x' },
      { id: 'd2', name: 'Monfragüe, ES', lat: 39.84, lon: -6.0, img: 'x' }
    ]);

    let emitted;
    let threw = null;
    try {
      h.win.globalGenerateInspiration(false, false, null, (c) => { emitted = c; });
    } catch (e) { threw = e; }
    await new Promise(r => setTimeout(r, 8));
    assert.ok(!threw, 'discovery-only cold-cache generation does not throw (' + (threw && threw.message) + ')');
    assert.ok(emitted, 'discovery-only cold-cache generation emits a choice (RPC stub fallback)');
    assert.ok(emitted.place && /La Pedriza|Monfragüe/.test(String(emitted.place.name || '')),
      'emitted choice draws from the client-side discovery places');
    assert.ok(h.values.insp_cache_nearby && h.values.insp_cache_nearby.indexOf('La Pedriza') !== -1,
      'client discovery places are seeded into the nearby cache');
  }

  {
    // Sibling bug: ONLY saved-routes selected. Saved routes are purely
    // client-side (td_saved_routes) and don't depend on the RPC or basecamp,
    // but the empty-state early-return fired before Strategy G ran — so the
    // widget timed out. Regression: exempting savedRoutes lets a
    // saved-routes-only config emit a choice.
    const h = createHarness({ locations: false, celestial: false, discovery: false });
    h.values.insp_celestial = 'false';
    h.values.insp_moon = 'false';
    h.values.insp_activities = 'false';
    h.values.insp_favorites = 'false';
    h.values.insp_discovery = 'false';
    h.values.td_saved_routes = JSON.stringify([
      { id: 'r1', name: 'Test Ridge Loop', activity: 'hiking', distance: 12, duration: 3600,
        waypoints: [{ name: 'Trailhead A', lat: 40.41, lon: -3.71 }] }
    ]);

    let emitted;
    let threw = null;
    try {
      h.win.globalGenerateInspiration(false, false, null, (c) => { emitted = c; });
    } catch (e) { threw = e; }
    await new Promise(r => setTimeout(r, 8));
    assert.ok(!threw, 'saved-routes-only generation does not throw (' + (threw && threw.message) + ')');
    assert.ok(emitted, 'saved-routes-only generation emits a choice (guard exempts savedRoutes)');
    assert.ok(emitted.badge && /SAVED ROUTE/.test(String(emitted.badge)),
      'saved-routes-only choice is the SAVED ROUTE idea');
  }

  {
    // Sibling bug: ONLY celestial selected. Astro data also comes only from
    // the stub RPC's astroEventsData, so on a cold cache the astro events
    // list stayed empty. Regression: with td_astro_events_v3 populated
    // client-side, astro-only generation must fall back and emit a choice
    // that references the imminent event.
    const h = createHarness({ locations: false, celestial: true, discovery: false });
    h.values.insp_favorites = 'false';
    h.values.insp_moon = 'false';
    h.values.insp_activities = 'false';
    h.values.insp_discovery = 'false';
    h.values.insp_savedRoutes = 'false';
    delete h.values.insp_cache_astro_v3;
    delete h.values.insp_cache_astro_v3_timestamp;
    // CelestialOutlookPanel stores a bare events array in td_astro_events_v3.
    const future = new Date(Date.now() + 2 * 86400000).toISOString().slice(0, 10);
    h.values.td_astro_events_v3 = JSON.stringify([
      { name: 'Perseids Meteor Shower', type: 'meteor', date: future }
    ]);

    let emitted;
    let threw = null;
    try {
      h.win.globalGenerateInspiration(false, false, null, (c) => { emitted = c; });
    } catch (e) { threw = e; }
    await new Promise(r => setTimeout(r, 8));
    assert.ok(!threw, 'astro-only cold-cache generation does not throw (' + (threw && threw.message) + ')');
    assert.ok(emitted, 'astro-only cold-cache generation emits a choice (RPC stub fallback)');
    assert.ok(emitted.badge && /CELESTIAL/.test(String(emitted.badge)),
      'astro-only choice is a celestial idea');
  }

  {
    // User request 2026-09: when an idea's target IS the user's own base
    // location (stored as raw coordinates), the FULL MOON card must say
    // "your location" — never "near 40.4". Single favourite at the user's
    // own coords + moon phase 0.5 (full moon) + Math.random 0 → the only
    // pool item (the full-moon idea) wins.
    const h = createHarness({ locations: true, celestial: false, discovery: true });
    const realRandom = Math.random;
    Math.random = () => 0;
    try {
      h.values.insp_celestial = 'false';
      h.values.insp_activities = 'false';
      h.values.insp_discovery = 'false';
      h.values.insp_savedRoutes = 'false';
      delete h.values.insp_cache_favorites;
      delete h.values.insp_cache_favorites_timestamp;
      delete h.values.insp_cache_astro_v3;
      delete h.values.insp_cache_astro_v3_timestamp;
      // One favourite that is the user's own basecamp (coords + name coords).
      h.values.td_favourite_places = JSON.stringify([
        { id: 'home1', name: '40.4, -3.7', lat: 40.4, lon: -3.7, img: 'x' }
      ]);

      let emitted;
      let threw = null;
      try {
        h.win.globalGenerateInspiration(false, false, null, (c) => { emitted = c; });
      } catch (e) { threw = e; }
      await new Promise(r => setTimeout(r, 8)); // flush getInspirationData RPC + render
      assert.ok(!threw, 'full-moon generation does not throw (' + (threw && threw.message) + ')');
      assert.ok(emitted && emitted.badge && /FULL MOON/.test(String(emitted.badge)),
        'coords-at-home favourite still yields the FULL MOON card');
      assert.ok(emitted && String(emitted.text).indexOf('your location') !== -1,
        'full-moon copy says "your location" when the target is the user\'s own basecamp');
      assert.ok(emitted && String(emitted.text).indexOf('40.4') === -1,
        'full-moon copy never leaks the raw coordinate when the target is the user\'s own basecamp');
    } finally {
      Math.random = realRandom;
    }
  }

  {
    // Saved routes starting at the user's own basecamp (unnamed waypoint /
    // coordinate waypoint) must not leak a bare coordinate either — the
    // route headline + start suffix fall back to "your location".
    const h = createHarness({ locations: true, celestial: false, discovery: true });
    const realRandom2 = Math.random;
    Math.random = () => 0.99; // weighted selection lands on the LAST pool item (saved routes)
    try {
      h.values.insp_celestial = 'false';
      h.values.insp_moon = 'false';
      h.values.insp_activities = 'false';
      h.values.insp_discovery = 'false';
      h.values.insp_favorites = 'false';
      h.values.td_saved_routes = JSON.stringify([
        { id: 'r1', name: '', activity: 'hiking', distance: 12, duration: 3600,
          waypoints: [{ name: '40.4, -3.7', lat: 40.4, lon: -3.7 }] }
      ]);

      let emitted;
      let threw = null;
      try {
        h.win.globalGenerateInspiration(false, false, null, (c) => { emitted = c; });
      } catch (e) { threw = e; }
      await new Promise(r => setTimeout(r, 8));
      assert.ok(!threw, 'saved-route-at-home generation does not throw (' + (threw && threw.message) + ')');
      assert.ok(emitted && emitted.badge && /SAVED ROUTE/.test(String(emitted.badge)),
        'saved-route-at-home still yields the SAVED ROUTE card');
      assert.ok(emitted && String(emitted.text).indexOf('your location') !== -1,
        'saved-route copy says "your location" when it starts at the user\'s own basecamp');
      assert.ok(emitted && String(emitted.text).indexOf('40.4') === -1,
        'saved-route copy never leaks the raw coordinate for a home start');
    } finally {
      Math.random = realRandom2;
    }
  }

  console.log('inspirationWidget.tests.js: capability, cache, favourites-only season + your-location assertions passed');
}

run().catch(error => {
  console.error('FAIL:', error.message);
  process.exit(1);
});
