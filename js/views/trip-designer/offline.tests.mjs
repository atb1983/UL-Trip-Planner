'use strict';

/**
 * The Offline & freshness card's P0 contract: it paints, and its "trip changed
 * since last cache" marker survives a trip edit.
 *
 * Why this file exists: `_collectForecastTargets` was left inside
 * `tdCacheEverything` while the forecast summary and the card's render called it
 * at module scope. Every render threw `ReferenceError`, both call sites
 * (`tdRefreshCacheReadiness` in map.mjs, the mount in mount.mjs) swallow that,
 * and the card sat on its "—" / `data-level="unknown"` placeholder with no
 * error on screen (user report: "the offline feature is not working"). The
 * owning suite (src/views/TripDesignerView.tests.js) crashes in an unrelated
 * group before reaching its offline behaviour checks, so the render path is
 * pinned here against the module's own seams.
 *
 * The stub DOM only answers `querySelector`; every measurement seam the card
 * reads (store entry, tile coverage) is treated as absent/empty, which is a
 * legal state for it — the point under test is that it still PAINTS.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';

function stubEl() {
  return {
    _kids: {},
    _listeners: {},
    attrs: {},
    textContent: '',
    hidden: false,
    className: '',
    classList: {
      _cls: {},
      toggle(cls, on) { this._cls[cls] = !!on; },
      add() {},
      remove() {},
      contains(cls) { return !!this._cls[cls]; }
    },
    setAttribute(k, v) { this.attrs[k] = String(v); },
    getAttribute(k) { return k in this.attrs ? this.attrs[k] : null; },
    removeAttribute(k) { delete this.attrs[k]; },
    addEventListener(type, fn) { (this._listeners[type] = this._listeners[type] || []).push(fn); },
    querySelectorAll() { return []; },
    closest() { return null; },
    querySelector(sel) { return (this._kids[sel] || (this._kids[sel] = stubEl())); }
  };
}

/** A browser-shaped global: one canvas with the card's root, an empty store. */
function installBrowser() {
  const map = new Map();
  const storage = {
    getItem(k) { return map.has(k) ? map.get(k) : null; },
    setItem(k, v) { map.set(k, String(v)); },
    removeItem(k) { map.delete(k); },
    key(i) { return Array.from(map.keys())[i] ?? null; },
    get length() { return map.size; }
  };
  globalThis.localStorage = storage;
  // AppCache's real key contract: method + params (JSON, sorted keys). Seedable
  // so a test can say WHICH places have a stored copy — the per-place note is a
  // measurement, not a placeholder.
  const cache = new Map();
  const keyOf = (method, params) => method + '::' + JSON.stringify(params || {}, Object.keys(params || {}).sort());
  const AppCache = {
    put(method, params, data, ttl) { cache.set(keyOf(method, params), { data, ts: Date.now(), ttl: ttl || 21600 }); },
    peek(method, params) {
      const e = cache.get(keyOf(method, params));
      return e ? { data: e.data, ts: e.ts, ttl: e.ttl } : null;
    },
    get(method, params) {
      const e = cache.get(keyOf(method, params));
      return e ? e.data : null;
    }
  };
  globalThis.window = { localStorage: storage, AppCache };
  const card = stubEl();
  const canvas = {
    querySelector: (sel) => (sel === '#td-canvas-offline' ? card : card.querySelector(sel))
  };
  return { card, canvas, map, AppCache };
}

const LOCATION = (s) => (s && typeof s.lat === 'number' ? { lat: s.lat, lon: s.lon, name: 'P' } : null);
const TRIP_A = { origin: 'A', destination: 'B', lat: 40.4, lon: -3.7, startDate: '2026-11-20', durationDays: 2 };
const TRIP_B = { origin: 'A', destination: 'C', lat: 41.9, lon: -4.5, startDate: '2026-11-20', durationDays: 2 };

test('the card paints measured state instead of staying on its placeholder', async () => {
  const { card, canvas } = installBrowser();
  await import('./offline.mjs');
  globalThis.tdResolveForecastLocation = LOCATION;

  globalThis.tdRenderOfflineReadiness(canvas, TRIP_A);

  const verdict = card.querySelector('[data-bind="td-off-verdict"]');
  const forecast = card.querySelector('[data-bind="td-off-forecast-state"]');
  const lead = card.querySelector('[data-bind="td-off-lead"]');
  assert.notEqual(verdict.getAttribute('data-level'), 'unknown',
    'the verdict is a measured level, not the markup placeholder');
  assert.notEqual(verdict.textContent, '—', 'the verdict badge has real copy');
  assert.equal(forecast.getAttribute('data-state'), 'none',
    'the forecast row reports the measured (empty) store state');
  assert.ok(lead.textContent.length > 0, 'the verdict lead is painted');
  assert.equal(card.hidden, false, 'offline support on → the card is shown');
});

test('the card can be expanded on a surface that never ran the designer mount', async () => {
  // User report 2026-11-17: the Offline & freshness card was stuck collapsed in
  // the Active Trip — its header had no click listener at all, because only the
  // designer's mount wired it. The card's own render now wires the disclosure,
  // and a repaint no longer fights the user's expansion.
  const { card, canvas, map } = installBrowser();
  await import('./offline.mjs');
  globalThis.tdResolveForecastLocation = LOCATION;

  globalThis.tdRenderOfflineReadiness(canvas, TRIP_A);
  const head = card.querySelector('#td-off-head-toggle');
  assert.equal(head.getAttribute('data-wired'), '',
    'the card render wires its own disclosure (no designer mount required)');
  assert.ok(Array.isArray(head._listeners.click) && head._listeners.click.length === 1,
    'exactly one click listener is attached');

  globalThis.tdSetOfflineCard(canvas, true);
  assert.equal(head.getAttribute('aria-expanded'), 'false', 'precondition: the card is collapsed');
  head._listeners.click[0]();
  assert.equal(head.getAttribute('aria-expanded'), 'true', 'pressing the header expands the card');
  assert.equal(map.get('td_offline_collapsed'), '', 'the manual expansion is remembered as the user\u2019s choice');

  globalThis.tdRenderOfflineReadiness(canvas, TRIP_A);
  assert.equal(head.getAttribute('aria-expanded'), 'true', 'a repaint leaves the expanded card open');
  assert.equal(head._listeners.click.length, 1, 'a repaint does not stack a second listener');
});

test('the forecast row says whether both places are saved or one is reused', async () => {
  // User request 2026-11-17: "tell me if we have the forecast for the 2
  // locations or if we are reusing but mention this to the user". The row's
  // count measured cache TARGETS, which collapse within the 50 km reuse radius,
  // so a two-place trip covered by one copy read "1/1 forecasts cached" and
  // never said which place was living on the other's weather.
  const { card, canvas, AppCache } = installBrowser();
  await import('./offline.mjs');
  const HOME = { lat: 38.9861, lon: -3.9291, name: 'Ciudad Real, ES' };
  const NEAR = { lat: 38.9098, lon: -3.8046, name: 'Pozuelo de Calatrava, ES' };
  globalThis.tdResolveForecastLocation = (st) => (st && st.origin ? HOME : null);
  const trip = {
    origin: 'Ciudad Real, ES', originLat: HOME.lat, originLon: HOME.lon,
    destination: 'Pozuelo de Calatrava, ES', destinationLat: NEAR.lat, destinationLon: NEAR.lon,
    startDate: '2026-12-01T08:00', durationDays: 1
  };
  AppCache.put('getCurrentWeather', HOME, { temp: 19 });
  AppCache.put('getWeatherForecast', HOME, { temp: 19 });

  globalThis.tdRenderOfflineReadiness(canvas, trip);
  const sub = card.querySelector('[data-bind="td-off-forecast-sub"]');
  assert.match(sub.textContent, /reuses/,
    'the row states that the destination reuses the nearby copy (got ' + sub.textContent + ')');
  assert.match(sub.textContent, /Pozuelo de Calatrava, ES/,
    'and names the place that is relying on it');
  assert.match(sub.textContent, /Ciudad Real, ES/,
    'and names the place the copy came from');

  AppCache.put('getCurrentWeather', NEAR, { temp: 20 });
  AppCache.put('getWeatherForecast', NEAR, { temp: 20 });
  globalThis.tdRenderOfflineReadiness(canvas, trip);
  assert.match(sub.textContent, /both places/,
    'with a copy for each place the row says both are saved (got ' + sub.textContent + ')');
});

test('a no-location job does not outlive the location it complained about', async () => {
  // User report 2026-11: the card said "Add a location to size the area" over
  // a trip whose Where section named ciudad real. A failed map job had recorded
  // the missing-location state as an ERROR, and it stayed on screen after the
  // location existed. The map row owns that state; the job line must let go.
  const { card, canvas } = installBrowser();
  await import('./offline.mjs');
  globalThis.tdResolveForecastLocation = LOCATION;
  globalThis.tdTripCacheBbox = () => ({ minLat: 40, maxLat: 41, minLon: -4, maxLon: -3 });
  canvas._tdOfflineCacheJob = {
    status: 'error',
    message: 'Add a location to size the area',
    code: 'no-location',
    at: Date.now()
  };

  globalThis.tdRenderOfflineReadiness(canvas, TRIP_A);

  assert.equal(canvas._tdOfflineCacheJob.status, 'idle',
    'the stale no-location error is cleared once an area exists');
  assert.equal(card.querySelector('[data-bind="td-off-job"]').hidden, true,
    'the job line is hidden instead of contradicting the map row');
  delete globalThis.tdTripCacheBbox;
});

test('a route-only trip measures from the route it already draws', async () => {
  const { canvas } = installBrowser();
  await import('./offline.mjs');
  globalThis.tdResolveForecastLocation = () => null;
  const routeOnly = { routeId: 'r1', startDate: '2026-11-20', durationDays: 1 };

  globalThis.window.RouteUiHelpers = {
    resolveActiveRoute: () => ({
      waypoints: [{ lat: 40.4, lon: -3.7 }, { lat: 41.0, lon: -4.0 }, { lat: 40.4, lon: -3.7 }]
    })
  };
  const withRoute = globalThis.tdOfflineCacheSignature(routeOnly);
  globalThis.window.RouteUiHelpers = { resolveActiveRoute: () => ({ waypoints: [] }) };
  const withoutRoute = globalThis.tdOfflineCacheSignature(routeOnly);

  assert.match(withRoute, /40\.400,-3\.700/,
    'the route\'s own points are forecast targets when the trip holds no coordinates');
  assert.equal(withRoute.split('|').filter((p) => p.indexOf(',') !== -1).length, 2,
    'the round trip\'s repeated origin is deduped to two places');
  assert.notEqual(withRoute, withoutRoute,
    'and the offline signature describes the route, not an empty trip');
  globalThis.tdRenderOfflineReadiness(canvas, routeOnly);
});

test('a changed trip reads stale only after a cache run recorded its inputs', async () => {
  const { card, canvas, map } = installBrowser();
  await import('./offline.mjs');
  globalThis.tdResolveForecastLocation = LOCATION;
  // The map row needs an area to measure: with no bbox seam the verdict is
  // 'empty' ("No trip set"), and an EMPTY trip deliberately outranks staleness
  // — there is nothing to re-cache. This test is about a real trip, so give it
  // the seam every real canvas has.
  globalThis.tdTripCacheBbox = () => [40, -4, 41, -3];
  const lead = card.querySelector('[data-bind="td-off-lead"]');

  assert.ok(globalThis.tdOfflineCacheSignature(TRIP_A).length > 0,
    'the signature seam is defined and describes the trip');
  globalThis.tdRenderOfflineReadiness(canvas, TRIP_B);
  assert.doesNotMatch(lead.textContent, /Trip changed since last cache/,
    'a trip that was never cached is not accused of being stale');

  globalThis.tdMarkOfflineCacheCurrent(canvas, TRIP_A);
  assert.ok(map.get('td_offline_cache_sig'), 'the signature is persisted for the draft');

  globalThis.tdRenderOfflineReadiness(canvas, TRIP_B);
  assert.match(lead.textContent, /Trip changed since last cache/,
    'changing the trip after caching asks for a re-cache');

  globalThis.tdRenderOfflineReadiness(canvas, TRIP_A);
  assert.doesNotMatch(lead.textContent, /Trip changed since last cache/,
    'returning to the cached inputs clears the warning');
  delete globalThis.tdTripCacheBbox;
});

test('a stale trip cannot be repainted "Ready offline" by the map probe', async () => {
  // User report 2026-11-17: the card read "Ready offline" while its own job
  // line said "Trip changed since last cache", and no cache or download
  // control was visible. The async coverage probe settles AFTER the render and
  // repaints the badge from the two row states alone; with no staleness input
  // it wiped the render's "Needs re-cache" and re-hid the one-press CTA.
  const { card, canvas } = installBrowser();
  await import('./offline.mjs');
  globalThis.tdResolveForecastLocation = LOCATION;
  globalThis.tdTripCacheBbox = () => [40, -4, 41, -3];
  globalThis.window.AppCache = { peek: () => ({ ts: Date.now(), ttl: 21600, data: { temp: 18 } }) };
  globalThis.window.mapLeaflet = { checkCacheCoverage: () => Promise.resolve({ state: 'cached' }) };

  const settle = async () => {
    await new Promise((r) => setTimeout(r, 0));
    await new Promise((r) => setTimeout(r, 0));
  };
  const verdict = card.querySelector('[data-bind="td-off-verdict"]');
  const cta = card.querySelector('#td-off-cache-all');
  const job = card.querySelector('[data-bind="td-off-job"]');

  globalThis.tdRenderOfflineReadiness(canvas, TRIP_A);
  await settle();
  assert.equal(verdict.textContent, 'Ready offline',
    'baseline: a fully cached, unchanged trip is ready');
  assert.equal(cta.hidden, true, 'and nothing is offered to cache');

  globalThis.tdMarkOfflineCacheCurrent(canvas, TRIP_A);
  globalThis.tdRenderOfflineReadiness(canvas, TRIP_B);
  await settle();
  assert.equal(verdict.textContent, 'Needs re-cache',
    'the probe settle keeps the stale verdict the render painted');
  assert.notEqual(verdict.getAttribute('data-level'), 'ready',
    'and never parks a ready level under that copy');
  assert.equal(cta.hidden, false,
    'the card that asks to re-cache offers the action that does it');
  assert.equal(job.hidden, false,
    'the job line and the badge state the same fact');

  globalThis.tdMarkOfflineCacheCurrent(canvas, TRIP_B);
  globalThis.tdRenderOfflineReadiness(canvas, TRIP_B);
  await settle();
  assert.equal(verdict.textContent, 'Ready offline',
    're-caching the edited trip clears the stale verdict');
  assert.equal(cta.hidden, true,
    'and the one-press CTA returns to hidden once nothing is left to store');
  assert.equal(job.hidden, true, 'the stale job warning is cleared by its code, not its copy');

  delete globalThis.tdTripCacheBbox;
  delete globalThis.window.mapLeaflet;
});

test('cache everything copies the anchor forecast to nearby trip places', async () => {
  // User report 2026-11-17: CREATE TRIP downloaded the map but the destination
  // chip still said "No forecast cached". The fetch loop stores one entry per
  // target, and places within the 50 km reuse radius are deliberately deduped
  // to that one fetch — so the deduped place's OWN key has to be written from
  // the anchor, or every chip reads the miss that reuse was meant to prevent.
  const { canvas } = installBrowser();
  await import('./offline.mjs');
  globalThis.tdResolveForecastLocation = () => ({ lat: 40.4, lon: -3.7, name: 'A' });
  const trip = {
    origin: 'A', destination: 'B', destinationLat: 40.5, destinationLon: -3.7,
    startDate: '2026-11-20', durationDays: 1
  };
  globalThis.tdGetState = () => trip;
  let aliased = 0;
  globalThis.tdEnvAliasNearbyTripForecasts = () => { aliased += 1; return 1; };
  globalThis.window.AppCache = { peek: () => null, put: () => {} };
  globalThis.window.cachedRpc = () => Promise.resolve({ days: [] });
  globalThis.tdTripCacheBbox = () => null;

  await globalThis.tdCacheEverything(canvas, {
    manageButton: false, silentToast: true, forceRefresh: true
  });

  assert.equal(aliased, 1,
    'the cache pass runs the 50 km reuse copy after fetching the anchor');
  delete globalThis.tdGetState;
  delete globalThis.tdTripCacheBbox;
  delete globalThis.tdEnvAliasNearbyTripForecasts;
});

test('a ready trip condenses the card again on the next arrival, even after an expansion', async () => {
  // user request 2026-12-08: "if ready offline . we can auto collapse this".
  // The automatic condense existed but was gated on "the user has never chosen",
  // so the ONE time they open a ready card to read it, the preference it stored
  // ('' = expanded) blocked the condense for good and the card stayed open on
  // every later visit. Ready is now an ARRIVAL: the paint that first finds the
  // trip ready condenses it, later ready paints leave it alone so the reader can
  // still open it (the 2026-11-17 complaint), and the next arrival at ready
  // condenses it again.
  const { card, canvas, map } = installBrowser();
  await import('./offline.mjs');
  globalThis.tdResolveForecastLocation = LOCATION;
  globalThis.tdTripCacheBbox = () => [40, -4, 41, -3];
  globalThis.window.AppCache = { peek: () => ({ ts: Date.now(), ttl: 21600, data: { temp: 18 } }) };
  globalThis.window.mapLeaflet = { checkCacheCoverage: () => Promise.resolve({ state: 'cached' }) };
  const settle = async () => {
    await new Promise((r) => setTimeout(r, 0));
    await new Promise((r) => setTimeout(r, 0));
  };
  const head = card.querySelector('#td-off-head-toggle');
  const verdictEl = card.querySelector('[data-bind="td-off-verdict"]');

  // The card element's own id, as the real markup carries it: the collapse
  // helper resolves the card through this id when it is handed the element.
  card.id = 'td-canvas-offline';
  // The remembered expansion: 'true' collapsed / '' expanded.
  map.set('td_offline_collapsed', '');
  globalThis.tdWireOfflineReadiness(canvas); // a fresh mount
  globalThis.tdRenderOfflineReadiness(canvas, TRIP_A);
  await settle();
  assert.equal(verdictEl.textContent, 'Ready offline', 'PRECONDITION: the trip measures ready');
  assert.equal(head.getAttribute('aria-expanded'), 'false',
    'a ready trip condenses the card on arrival, remembered expansion or not');

  head._listeners.click[0]();
  assert.equal(head.getAttribute('aria-expanded'), 'true', 'the header still opens it');
  globalThis.tdRenderOfflineReadiness(canvas, TRIP_A);
  await settle();
  assert.equal(head.getAttribute('aria-expanded'), 'true',
    'and a ready repaint leaves it open while the reader is reading it');

  // Coming BACK to the surface is an arrival too: the mount clears the memory
  // of the last verdict, so the first measured ready is allowed to condense the
  // card again — otherwise the one manual expansion would outlive the visit and
  // the card would stay open on every later trip.
  globalThis.tdWireOfflineReadiness(canvas);
  globalThis.tdRenderOfflineReadiness(canvas, TRIP_A);
  await settle();
  assert.equal(verdictEl.textContent, 'Ready offline',
    'PRECONDITION: still ready on the next mount');
  assert.equal(head.getAttribute('aria-expanded'), 'false',
    'coming back to a ready trip condenses it again');
  delete globalThis.tdTripCacheBbox;
});

test('the save CTA is told about the cache in edit mode too', async () => {
  // User report 2026-11-19: the bar reading "Update and continue" said nothing
  // about caching, because the hint returned early whenever edit mode was on —
  // the one state where the trip's window and map area most often just changed.
  const { canvas } = installBrowser();
  await import('./offline.mjs');
  globalThis.window.isOfflineSupportAllowed = () => true;
  globalThis.tdEditModeActive = true;
  globalThis.tdOfflineCacheSummary = () => ({ forecast: 'unknown', map: 'unknown' });

  const hint = globalThis.tdGetPendingOfflineCacheHint(TRIP_A, canvas);

  assert.ok(hint && hint.length > 0, 'edit mode still gets a cache hint');
  assert.match(hint, /map/i, 'and it names the map, not just the forecast');
  assert.match(hint, /save/i, 'in wording that covers Update and continue, not only Create trip');
});
