/**
 * local-path-cache.tests.js — "we already have this" and "stop asking"
 * ====================================================================
 * Pairs with js/local-path-cache.mjs. Pins the two decisions that keep the
 * overlay (and the join) off the network: a cached answer COVERING the box is
 * an answer, and a refusal buys a growing silence instead of another request.
 *
 * Run: node js/local-path-cache.tests.js
 */

'use strict';

const {
  VIEW_KEY_TOLERANCE_DEG,
  BACKOFF_RATE_LIMIT_MS,
  BACKOFF_FAILURE_MS,
  BACKOFF_RATE_LIMIT_MAX_MS,
  parseViewKey,
  viewCovers,
  findCoveringView,
  backoffMs,
} = require('./local-path-cache.mjs');

let pass = 0;
const failures = [];
function check(cond, msg) { if (cond) pass++; else failures.push(msg); }
function report(label) {
  console.log(`\n${label}: ${pass} passed, ${failures.length} failed`);
  failures.forEach((f) => console.log('  ✗ ' + f));
  process.exitCode = failures.length ? 1 : 0;
}

console.log('local-path-cache: reading a view key');
const parsed = parseViewKey('14,38.98,-3.94,39, -3.9'.replace(' ', ''));
check(parsed && parsed.zoom === 14 && parsed.south === 38.98 && parsed.north === 39,
  'a cache key round-trips into its box');
check(parsed && Math.abs(parsed.east - -3.9) < 1e-9, 'the east edge survives the round-trip');
check(parseViewKey('join:38.9,-3.9,39,-3.8') === null,
  'a join corridor key is not a view (it carries no zoom)');
check(parseViewKey('14,39,-3.9,38.9,-3.8') === null, 'an inverted box is not a view');
check(parseViewKey('14,38.9,-3.9,39') === null, 'a short key is not a view');
check(parseViewKey('') === null && parseViewKey(null) === null, 'junk is not a view');

console.log('local-path-cache: does an answer cover the view?');
const loaded = { key: '14,38.98,-3.94,39.00,-3.90', elements: [{ type: 'way' }] };
check(viewCovers(loaded, { south: 38.985, west: -3.935, north: 38.995, east: -3.905, zoom: 14 }),
  'a view INSIDE the cached box is answered by it (panning needs no request)');
check(viewCovers(loaded, { south: 38.98, west: -3.94, north: 39.00, east: -3.90, zoom: 14 }),
  'the same view is answered by its own cache entry');
check(!viewCovers(loaded, { south: 38.90, west: -3.94, north: 39.00, east: -3.90, zoom: 14 }),
  'a view reaching past the cached box is NOT covered');
check(!viewCovers(loaded, { south: 38.985, west: -3.935, north: 38.995, east: -3.905, zoom: 16 }),
  'a coarser answer cannot stand in for a closer zoom (that would thin the paths)');
check(viewCovers(loaded, { south: 38.985, west: -3.935, north: 38.995, east: -3.905 }),
  'a box with no zoom asked for is covered by any zoom');
// Rounding slack: the key is rounded to 0.005°, so the live box can be a hair
// outside its own cache entry.
check(viewCovers(loaded, {
  south: 38.98 - VIEW_KEY_TOLERANCE_DEG / 2, west: -3.94,
  north: 39.00, east: -3.90, zoom: 14,
}), 'the key\u2019s own rounding does not make a view miss itself');
check(!viewCovers({ key: 'join:38.9,-3.9,39,-3.8' }, { south: 38.92, west: -3.88, north: 38.95, east: -3.85 }),
  'a join corridor never masquerades as a view answer');
check(!viewCovers(null, { south: 0, west: 0, north: 1, east: 1 }), 'no entry covers nothing');
check(!viewCovers(loaded, null), 'no box is covered by anything');

console.log('local-path-cache: picking the tightest answer');
const loose = { key: '14,38.90,-4.00,39.10,-3.80' };
const close = { key: '15,38.98,-3.94,39.00,-3.90' };
const box14 = { south: 38.985, west: -3.935, north: 38.995, east: -3.905, zoom: 14 };
check(findCoveringView([loose, close], box14) === close,
  'the tighter box wins when two answers cover the view');
check(findCoveringView([close], box14) === close, 'a single covering answer is used');
// Half a rounding step outside the cached box: inside the default slack, and
// outside it once the caller asks for no slack at all.
const nudged = {
  south: 38.98 - VIEW_KEY_TOLERANCE_DEG / 2, west: -3.94,
  north: 39.00, east: -3.90, zoom: 14,
};
check(findCoveringView([close], nudged) === close
  && findCoveringView([close], nudged, { tolerance: 0 }) === null,
  'tolerance is an option, not a hidden constant');
check(findCoveringView([], box14) === null, 'nothing cached is no answer');
check(findCoveringView(null, box14) === null, 'a missing cache list is no answer');
check(findCoveringView([loose, close], { south: 10, west: 10, north: 11, east: 11, zoom: 14 }) === null,
  'a view elsewhere is not covered by these boxes');

console.log('local-path-cache: how long to stop asking');
check(backoffMs('osm api http 429', 1) === BACKOFF_RATE_LIMIT_MS,
  'the first 429 buys two minutes of silence');
check(backoffMs('osm api http 429', 2) === BACKOFF_RATE_LIMIT_MS * 2,
  'a second consecutive 429 doubles it');
check(backoffMs('429', 99) === BACKOFF_RATE_LIMIT_MAX_MS,
  'and it is capped, so a long outage cannot park the overlay for an hour');
check(backoffMs('too many requests', 1) === BACKOFF_RATE_LIMIT_MS,
  'the refusal is recognised by meaning, not only by its number');
// Overpass's 502 page says "all query workers are busy and the request queue
// is full — retry with exponential backoff". That is the same class of answer
// as a 429: the service is loaded, so asking again in a minute is how a client
// stays refused (user log 2026-12-09: 502 from both overpass-api.de mirrors).
check(backoffMs('overpass http 502', 1) === BACKOFF_RATE_LIMIT_MS,
  'an instance at capacity buys the long pause, not the short one');
check(backoffMs('overpass http 503', 3) === BACKOFF_RATE_LIMIT_MS * 4,
  'and a streak of capacity answers doubles it');
check(backoffMs('overpass: instance at capacity (non-JSON answer)', 1) === BACKOFF_RATE_LIMIT_MS,
  'the queue page served with a 200 is recognised by its wording');
check(backoffMs('overpass: all query workers are busy', 2) === BACKOFF_RATE_LIMIT_MS * 2,
  'and so is the sentence on that page');
check(backoffMs('overpass http 502', 99) === BACKOFF_RATE_LIMIT_MAX_MS,
  'capacity is capped too, so a long outage cannot park the overlay for an hour');
check(backoffMs('osm api: bad answer', 1) === BACKOFF_FAILURE_MS,
  'a broken answer that is not congestion keeps the short pause');
check(backoffMs('osm api: bad answer', 99) === 5 * 60 * 1000, 'other failures are capped too');
check(backoffMs('', 0) === BACKOFF_FAILURE_MS, 'a missing streak still backs off the minimum');

report('js/local-path-cache');
