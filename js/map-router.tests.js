/**
 * js/map-router.tests.js — unit tests for the shared routing seam.
 *
 * Covers the fixes this module carries:
 *   F19 — one key probe / one missing-key policy for both routers
 *   F22 — the 2..50 coordinate cap and chunked elevation requests
 *   F23 — the stale-response guard
 *   F25 — the provider error taxonomy
 *   F26 — activity/transport → ORS profile mapping
 *
 * Loading mirrors js/pace-engine.tests.js: the module is a plain `.mjs`
 * IIFE, so tests load it through a vm sandbox with a window stub.
 *
 * Run: node js/map-router.tests.js
 */

'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');

function loadRouter(win, extra) {
  const src = fs.readFileSync(path.join(__dirname, 'map-router.mjs'), 'utf8');
  const sandbox = Object.assign({
    console: console,
    window: win,
    module: { exports: {} },
  }, extra || {});
  vm.createContext(sandbox);
  vm.runInContext(src, sandbox);
  return win.MapRouter || sandbox.module.exports;
}

function winWithStatus(configured) {
  return { __apiKeyStatus: { openrouteservice: { configured: !!configured } } };
}

let passed = 0, failed = 0;
function group(name, fn) {
  console.log('\n' + name);
  const t = (cond, msg) => {
    if (cond) { passed++; }
    else { failed++; console.log('  ✗ ' + msg); }
  };
  return fn(t);   // groups may return a promise (awaited by main)
}

function coords(n) {
  const out = [];
  for (let i = 0; i < n; i++) out.push([-3.7 + i * 0.001, 40.4]);
  return out;
}

/** A TripDialedStorage stand-in: same get/set/remove surface, plain object. */
function fakeStorage(seed) {
  const data = Object.assign({}, seed || {});
  return {
    get: (k, f) => (Object.prototype.hasOwnProperty.call(data, k)
      ? JSON.parse(JSON.stringify(data[k])) : f),
    set: (k, v) => { data[k] = JSON.parse(JSON.stringify(v)); },
    remove: (k) => { delete data[k]; },
    _data: data
  };
}

/** A two-point feature — the shape the cache refuses to serve below. */
function feat2() {
  return { geometry: { coordinates: [[0, 0], [1, 1]] }, properties: {} };
}

// ── Key probe (F19) ──────────────────────────────────────────────
group('hasKey: status-only DTO probe', (t) => {
  const on = loadRouter(winWithStatus(true));
  const off = loadRouter({ __apiKeyStatus: { openrouteservice: { configured: false } } });
  const none = loadRouter({});
  t(on.hasKey() === true, 'configured:true → true');
  t(off.hasKey() === false, 'configured:false → false');
  t(none.hasKey() === false, 'missing DTO → false (fails closed)');
});

// ── Profile mapping (F26) ────────────────────────────────────────
group('profileFor: transport mode + activity', (t) => {
  const R = loadRouter(winWithStatus(true));
  t(R.profileFor('walk') === 'foot-hiking', 'walk → foot-hiking');
  t(R.profileFor('cycle') === 'cycling-regular', 'cycle → cycling-regular');
  t(R.profileFor('car') === 'driving-car', 'car → driving-car');
  t(R.profileFor('bus') === 'driving-car', 'bus → driving-car');
  t(R.profileFor('hike') === 'foot-hiking', 'hike → foot-hiking');
  t(R.profileFor('run') === 'foot-hiking', 'run → foot-hiking (ORS has no trail-running profile)');
  t(R.profileFor('', 'cycling') === 'cycling-regular', 'activity-only cycling → cycling-regular');
  t(R.profileFor('', 'running') === 'foot-hiking', 'activity-only running → foot-hiking');
  t(R.profileFor('', '') === 'foot-hiking', 'no mode + no activity → foot-hiking');
  t(R.profileFor('walk', 'cycling') === 'foot-hiking', 'explicit mode wins over activity');
  t(R.MAX_ROUTE_COORDINATES === 50, 'MAX_ROUTE_COORDINATES mirrors the server cap (50)');
});

// ── Coordinate cap (F22) ─────────────────────────────────────────
group('coordinate cap', (t) => {
  const R = loadRouter(winWithStatus(true));
  t(R.exceedsCoordinateCap(coords(2)) === false, '2 points ok');
  t(R.exceedsCoordinateCap(coords(50)) === false, 'exactly 50 points ok');
  t(R.exceedsCoordinateCap(coords(51)) === true, '51 points over the cap');
  t(R.exceedsCoordinateCap(51) === true, 'numeric input also supported');
  t(R.exceedsCoordinateCap(null) === false, 'null → not over the cap');
});

// ── requestRoute ─────────────────────────────────────────────────
function testRequestRoute() {
  return group('requestRoute: validation + payload', (t) => {
    let seen = null;
    const win = winWithStatus(true);
    win.API = {
      apiRequest: (url, method, body) => {
        seen = { url, method, body };
        return Promise.resolve({ route: { features: [{ geometry: { coordinates: [[0, 0]] }, properties: {} }] } });
      }
    };
    const R = loadRouter(win);
    return R.requestRoute({ coordinates: coords(3), mode: 'cycle' }).then((feat) => {
      t(!!feat && !!feat.geometry, 'returns the first GeoJSON feature');
      t(seen.url === '/providers/openrouteservice/route', 'calls the authenticated adapter');
      t(seen.method === 'POST', 'POST');
      t(seen.body.profile === 'cycling-regular', 'profile resolved from the transport mode');
      t(seen.body.coordinates.length === 3, 'coordinates forwarded');
      t(seen.body.elevation === true, 'elevation defaults to true');
    });
  })
    .then(() => group('requestRoute: rejects before the network', (t) => {
      let calls = 0;
      const win = winWithStatus(true);
      win.API = { apiRequest: () => { calls++; return Promise.resolve({}); } };
      const R = loadRouter(win);
      const p1 = R.requestRoute({ coordinates: coords(1) }).then(() => null, (e) => e);
      const p2 = R.requestRoute({ coordinates: coords(51) }).then(() => null, (e) => e);
      return Promise.all([p1, p2]).then(([e1, e2]) => {
        t(e1 && e1.code === 'ROUTE_TOO_FEW_POINTS', 'fewer than 2 points rejected locally');
        t(e2 && e2.code === 'ROUTE_TOO_MANY_POINTS', 'over-cap rejected locally (no server round trip)');
        t(calls === 0, 'neither validation case hit the adapter');
      });
    }))
    .then(() => group('requestRoute: failure modes', (t) => {
      const noApi = loadRouter(winWithStatus(true));
      const empty = loadRouter(Object.assign(winWithStatus(true), {
        API: { apiRequest: () => Promise.resolve({ route: { features: [] } }) }
      }));
      return Promise.all([
        noApi.requestRoute({ coordinates: coords(2) }).then(() => null, (e) => e),
        empty.requestRoute({ coordinates: coords(2) }).then(() => null, (e) => e)
      ]).then(([e1, e2]) => {
        t(e1 && e1.code === 'ROUTING_UNAVAILABLE', 'missing adapter → ROUTING_UNAVAILABLE');
        t(e2 && e2.code === 'ROUTE_NOT_FOUND', 'empty feature list → ROUTE_NOT_FOUND');
      });
    }));
}

// ── Chunked elevation (F22) ──────────────────────────────────────
function testElevations() {
  return group('fetchElevations: chunked at the server cap, order-aligned', (t) => {
    const sizes = [];
    const win = winWithStatus(true);
    win.API = {
      apiRequest: (url, method, body) => {
        sizes.push(body.coordinates.length);
        return Promise.resolve({ elevations: body.coordinates.map((c, i) => 100 + i) });
      }
    };
    const R = loadRouter(win);
    return R.fetchElevations(coords(120)).then((out) => {
      t(R && sizes.join(',') === '50,50,20', 'chunks of 50/50/20 (got ' + sizes.join(',') + ')');
      t(out.length === 120, 'result length matches the input');
      // The stub numbers each chunk locally (0..n-1), so alignment means
      // chunk 2 starts over at 100 and the tail keeps its own ordering.
      t(out[0] === 100 && out[49] === 149 && out[50] === 100 && out[119] === 119,
        'values stay aligned across chunk boundaries');
    });
  })
    .then(() => group('fetchElevations: one failed chunk degrades to nulls', (t) => {
      let call = 0;
      const win = winWithStatus(true);
      win.API = {
        apiRequest: (url, method, body) => {
          call++;
          if (call === 2) return Promise.reject(Object.assign(new Error('boom'), { code: 'PROVIDER_UNAVAILABLE' }));
          return Promise.resolve({ elevations: body.coordinates.map(() => 250) });
        }
      };
      const R = loadRouter(win);
      return R.fetchElevations(coords(60)).then((out) => {
        t(out.length === 60, 'all chunks accounted for');
        t(out[0] === 250, 'first chunk kept its values');
        t(out[59] === null, 'failed chunk yields nulls instead of losing the rest');
      });
    }))
    .then(() => group('fetchElevations: no adapter / empty input', (t) => {
      const R = loadRouter(winWithStatus(true));
      return Promise.all([R.fetchElevations(coords(3)), R.fetchElevations([])]).then(([a, b]) => {
        t(Array.isArray(a) && a.length === 0, 'missing adapter → empty array');
        t(Array.isArray(b) && b.length === 0, 'empty input → empty array');
      });
    }));
}

// ── Stale-response guard (F23) ───────────────────────────────────
group('createGuard: only the newest request may paint', (t) => {
  const R = loadRouter(winWithStatus(true));
  const g = R.createGuard();
  const first = g.begin();
  const second = g.begin();
  t(g.isCurrent(second) === true, 'the newest id is current');
  t(g.isCurrent(first) === false, 'the superseded id is stale');
  g.invalidate();
  t(g.isCurrent(second) === false, 'invalidate() retires in-flight ids');
});

// ── Error taxonomy (F25) ─────────────────────────────────────────
group('classifyError: provider codes + back-compat message matching', (t) => {
  const R = loadRouter(winWithStatus(true));
  const byCode = (code) => R.classifyError(Object.assign(new Error('x'), { code }));
  t(byCode('PROVIDER_AUTH_FAILED').key === 'panel.map.badApiKey', 'auth failure names the key');
  t(byCode('PROVIDER_RATE_LIMITED').key === 'panel.map.rateLimited', 'rate limit is distinct');
  t(byCode('PROVIDER_KEY_MISSING').key === 'panel.map.keyMissing', 'missing key is distinct');
  t(byCode('PROVIDER_UNAVAILABLE').key === 'panel.map.serviceUnavailable', 'outage is distinct');
  t(byCode('OFFLINE').key === 'panel.map.routeOffline', 'offline is distinct');
  t(byCode('ROUTE_TOO_MANY_POINTS').key === 'panel.map.tooManyPoints', 'over-cap is distinct');
  t(byCode('ROUTE_TOO_FEW_POINTS').key === 'panel.map.needWaypoints', 'too few points is distinct');
  t(R.classifyError(new Error('Invalid ORS key')).code === 'AUTH_FAILED',
    'message mention of Invalid still maps to AUTH_FAILED');
  t(R.classifyError(Object.assign(new Error('nope'), { code: 'WHAT' })).key === 'panel.map.routeError',
    'unknown code → generic route error');
  t(R.classifyError(null).code === 'UNKNOWN', 'null error is tolerated');
  t(byCode('PROVIDER_AUTH_FAILED').level === 'error', 'auth failure is an error-level toast');
  t(byCode('PROVIDER_RATE_LIMITED').level === 'warn', 'rate limit is a warn-level toast');
});

// ── Missing-key policy (F19) ─────────────────────────────────────
group('applyMissingKeyPolicy: preview line + warn once per session', (t) => {
  const added = [];
  const L = {
    polyline: (latlngs, opts) => {
      const layer = { latlngs, opts, addTo: () => layer };
      added.push(layer);
      return layer;
    }
  };
  const win = winWithStatus(false);
  win.L = L;
  const R = loadRouter(win);
  const notifications = [];
  const notify = (level, key, fallback) => notifications.push({ level, key, fallback });
  const map = {};
  const ep = { origin: { lat: 40, lon: -3 }, destination: { lat: 41, lon: -2 } };

  const first = R.applyMissingKeyPolicy(Object.assign({ map, notify }, ep));
  const second = R.applyMissingKeyPolicy(Object.assign({ map, notify }, ep));

  t(first.drew === true && added.length === 2, 'a preview line is drawn on each call');
  t(added[0].opts.dashArray === '6, 8', 'the fallback is a dashed line');
  t(first.notified === true, 'the first call explains the key requirement');
  t(second.notified === false, 'the explanation is not repeated in the same session');
  t(notifications.length === 1, 'exactly one notice (no toast spam)');
  t(notifications[0].key === 'panel.map.needApiKey', 'both routers share one copy key');
  t(R.missingKeyNotice().key === 'panel.map.needApiKey', 'missingKeyNotice exposes the shared copy');

  R._resetNoticeLatch();
  const third = R.applyMissingKeyPolicy(Object.assign({ map, notify }, ep));
  t(third.notified === true, 'the latch can be reset (new session)');
});

group('applyMissingKeyPolicy: quiet + defensive variants', (t) => {
  const notifications = [];
  const stubWin = winWithStatus(false);
  stubWin.L = { polyline: () => ({ addTo: () => ({}) }) };
  const R = loadRouter(stubWin);
  const quiet = R.applyMissingKeyPolicy({
    map: {}, origin: { lat: 1, lon: 1 }, destination: { lat: 2, lon: 2 },
    notify: () => notifications.push(1), quiet: true
  });
  t(quiet.drew === true && quiet.notified === false, 'quiet draws without notifying');
  t(notifications.length === 0, 'quiet never calls notify');
  t(R.applyMissingKeyPolicy({ map: {}, notify: () => {} }).drew === false, 'missing endpoints → no line, no crash');
  const noLeaflet = loadRouter(winWithStatus(false));
  t(noLeaflet.drawStraightLineFallback({}, { lat: 1, lon: 1 }, { lat: 2, lon: 2 }) === null, 'no Leaflet → null');
  t(R.drawStraightLineFallback(null, { lat: 1, lon: 1 }, { lat: 2, lon: 2 }) === null, 'no map → null');
});

// ── Request cache ────────────────────────────────────────────────
// Directions are local (the steps ride on the applied route), so the bandwidth is
// spent when a route is CALCULATED. Re-asking for the same route must not spend a
// second request (user request 2026-11-19: "cache the directions ... save some
// bandwidth").
function testRouteCache() {
  return group('requestRoute: the same route is paid for once', (t) => {
    let calls = 0;
    const win = winWithStatus(true);
    win.API = {
      apiRequest: () => {
        calls++;
        return Promise.resolve({ route: { features: [{ geometry: { coordinates: [[0, 0]] }, properties: {} }] } });
      }
    };
    const R = loadRouter(win);
    const req = () => R.requestRoute({ coordinates: coords(3), mode: 'cycle' });
    return req().then((first) => {
      t(calls === 1, 'the first request reaches the adapter');
      return req().then((second) => {
        t(calls === 1, 'the identical request is served from the cache');
        t(second === first, 'the cached feature is the same object');
        return R.requestRoute({ coordinates: coords(3), mode: 'car' }).then(() => {
          t(calls === 2, 'a different profile is a different request');
          return R.requestRoute({ coordinates: coords(4), mode: 'cycle' }).then(() => {
            t(calls === 3, 'different coordinates are a different request');
            return R.requestRoute({ coordinates: coords(3), mode: 'cycle', fresh: true }).then(() => {
              t(calls === 4, 'opts.fresh bypasses the cache');
              R.clearRouteCache();
              return req().then(() => {
                t(calls === 5, 'clearRouteCache drops the stored answer');
              });
            });
          });
        });
      });
    });
  })
    .then(() => group('requestRoute: dedupes in-flight requests', (t) => {
      let calls = 0;
      const win = winWithStatus(true);
      win.API = {
        apiRequest: () => new Promise((resolve) => {
          calls++;
          setTimeout(() => resolve({
            route: { features: [{ geometry: { coordinates: [[0, 0]] }, properties: {} }] }
          }), 5);
        })
      };
      const R = loadRouter(win);
      const a = R.requestRoute({ coordinates: coords(2), mode: 'walk' });
      const b = R.requestRoute({ coordinates: coords(2), mode: 'walk' });
      return Promise.all([a, b]).then(([f1, f2]) => {
        t(calls === 1, 'two concurrent identical requests share one POST');
        t(f1 === f2, 'both callers receive the same feature');
      });
    }))
    .then(() => group('requestRoute: failures are never cached', (t) => {
      let calls = 0;
      const win = winWithStatus(true);
      win.API = { apiRequest: () => { calls++; return Promise.resolve({ route: { features: [] } }); } };
      const R = loadRouter(win);
      const attempt = () => R.requestRoute({ coordinates: coords(2) }).then(() => null, (e) => e);
      return attempt().then((e1) => attempt().then((e2) => {
        t(e1 && e1.code === 'ROUTE_NOT_FOUND', 'the first attempt reports the failure');
        t(e2 && e2.code === 'ROUTE_NOT_FOUND', 'a retry reports it again');
        t(calls === 2, 'a failed request is retried, not replayed from a cache');
      }));
    }))
    .then(() => group('requestRoute: the cache survives a reload', (t) => {
      let calls = 0;
      const store = fakeStorage();
      const win = winWithStatus(true);
      win.TripDialedStorage = store;
      win.API = {
        apiRequest: () => { calls++; return Promise.resolve({ route: { features: [feat2()] } }); }
      };
      const req = (R) => R.requestRoute({ coordinates: coords(2), mode: 'cycle' });
      return req(loadRouter(win)).then((first) => {
        t(calls === 1, 'the first page load pays for the route');
        t(first && first.geometry.coordinates.length === 2, 'the adapter answer came back');
        // A RELOAD: a fresh module instance over the same storage. That is the
        // page after a refresh — no memory, the stored copy is all it has.
        const reloaded = loadRouter(win);
        return req(reloaded).then((second) => {
          t(calls === 1, 'a reload is served from the persisted cache');
          t(second && second.geometry && second.geometry.coordinates.length === 2,
            'the stored feature comes back intact');
          return reloaded.requestRoute({ coordinates: coords(2), mode: 'cycle', fresh: true })
            .then(() => {
              t(calls === 2, 'opts.fresh still re-costs the request after a reload');
              reloaded.clearRouteCache();
              t(Object.keys(store._data).length === 0,
                'clearRouteCache removes the persisted copy');
              return req(loadRouter(win)).then(() => {
                t(calls === 3, 'a cleared cache is not resurrected by the next load');
              });
            });
        });
      });
    }))
    .then(() => group('requestRoute: a tampered stored payload is ignored', (t) => {
      let calls = 0;
      // The key this request will compute, plus three entries that must not be
      // served: a line with no coordinates, a key this module never writes, and
      // a null. Validating both halves is what keeps foreign storage inert.
      const goodKey = 'cycling-regular|e|-3.70000,40.40000;-3.69900,40.40000';
      const store = fakeStorage({
        map_router_route_cache: {
          v: 1,
          entries: {
            [goodKey]: { geometry: { coordinates: [] } },
            'not-a-cache-key': feat2(),
            [goodKey + '-x']: null
          }
        }
      });
      const win = winWithStatus(true);
      win.TripDialedStorage = store;
      win.API = { apiRequest: () => { calls++; return Promise.resolve({ route: { features: [feat2()] } }); } };
      return loadRouter(win).requestRoute({ coordinates: coords(2), mode: 'cycle' }).then((f) => {
        t(calls === 1, 'no invalid entry is served as a route');
        t(f && f.geometry.coordinates.length === 2, 'the real answer is returned instead');
      });
    }));
}

// ── Exposure contract ────────────────────────────────────────────
group('exposure contract: window attach + GAS-include safe', (t) => {
  const src = fs.readFileSync(path.join(__dirname, 'map-router.mjs'), 'utf8');
  t(/window\.MapRouter\s*=/.test(src), 'attaches window.MapRouter');
  t(!/^\s*import\s+/m.test(src), 'no ESM import statements (GAS include-pipeline safe)');
  t(!/^\s*export\s+(default|function|const|let|var|class)/m.test(src),
    'no ESM export statements (GAS include-pipeline safe)');
  t(/module\.exports\s*=/.test(src), 'CommonJS export for Node test harnesses');
});

// ── Main (awaits the async groups in order) ──────────────────────
Promise.resolve()
  .then(testRequestRoute)
  .then(testRouteCache)
  .then(testElevations)
  .then(() => {
    console.log('\n' + passed + ' passed, ' + failed + ' failed');
    process.exit(failed === 0 ? 0 : 1);
  })
  .catch((err) => {
    console.error('map-router.tests: unhandled failure', err);
    process.exit(1);
  });
