'use strict';

/**
 * Discovery has to answer inside the RPC client's patience.
 *
 * Production reported a scan that spun for a minute and then found nothing:
 * four Overpass mirrors were tried in sequence with a 15 s cap and a retry
 * each, while the Switzerland-only mirror answered 200 with zero elements and
 * was cached as a successful scan. These assertions pin the budget and the
 * empty-is-not-success rule.
 */

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const { pathToFileURL } = require('node:url');

const source = fs.readFileSync(path.join(__dirname, 'overpass-discovery.mjs'), 'utf8');
const modulePromise = import(pathToFileURL(path.join(__dirname, 'overpass-discovery.mjs')).href +
  '?cooldown=' + Date.now());

test('the Switzerland-only mirror is not in the endpoint list', () => {
  assert.ok(!/'https:\/\/overpass\.osm\.ch\/api\/interpreter'/.test(source), 'osm.ch returns zero elements outside CH');
});

test('each attempt is capped well under the 60 s RPC client timeout', () => {
  const match = source.match(/const OVERPASS_TIMEOUT_MS = (\d+);/);
  assert.ok(match, 'OVERPASS_TIMEOUT_MS is declared');
  assert.ok(Number(match[1]) <= 10000, 'a single attempt must not dominate the scan');
});

test('attempts run in parallel and do not retry', () => {
  assert.ok(/Promise\.allSettled\(/.test(source), 'mirrors are queried together');
  assert.ok(/retryable: false/.test(source), 'a retried timeout only doubles the wait');
});

test('a 200 with no elements is not a successful scan', () => {
  assert.ok(/attempt\.value\.length > 0/.test(source), 'empty responses fall through');
});

test('the Wikipedia fallback uses the list API that geo-tags every hit', () => {
  assert.ok(/list=geosearch/.test(source), 'list=geosearch carries lat/lon for every result');
  assert.ok(/gslimit=' \+ WIKI_GEOSEARCH_PER_REQUEST/.test(source), 'and asks for a full page');
});

test('the fallback clamps each request to the 10 km API maximum', () => {
  assert.ok(/WIKI_GEOSEARCH_MAX_M = 10000/.test(source), 'gsradius is capped at 10 km by the API');
  assert.ok(/Math\.min\(Math\.round\(radiusM\), WIKI_GEOSEARCH_MAX_M\)/.test(source),
    'no geosearch request can exceed the API radius cap');
});

test('a throttled mirror is benched instead of being asked again', async () => {
  // The reported warning ("Limited scan — the map provider is unavailable") is
  // what a scan looks like once the public instances are refusing this client.
  // The mirror that refused is benched, so the next scan spends its requests on
  // the mirrors that still answer instead of re-provoking the same one.
  const mod = await modulePromise;
  const before = mod._healthyEndpoints();
  assert.ok(before.length >= 2, 'precondition: more than one mirror is in service');
  const endpoint = before[0];
  assert.equal(mod._noteMirrorFailure(endpoint, { code: 'HTTP_429', status: 429 }), 'throttled');
  const after = mod._healthyEndpoints();
  assert.ok(after.indexOf(endpoint) === -1, 'the refused mirror is skipped on the next scan');
  assert.equal(after.length, before.length - 1, 'and only it is skipped');
  assert.ok((mod._mirrorCooldownUntil.get(endpoint) || 0) > Date.now(), 'for a bounded window');
  // An answer releases the bench at once: a recovered mirror is not punished.
  assert.equal(mod._noteMirrorSuccess(endpoint), true, 'a success clears the bench');
  assert.ok(mod._healthyEndpoints().indexOf(endpoint) !== -1, 'and the mirror is back in service');
});

test('only a refusal benches a mirror', async () => {
  // A 400 is our query's fault, a network blip is the route's: cooling either
  // would take a working mirror out of service.
  const mod = await modulePromise;
  const endpoint = mod._healthyEndpoints()[0];
  assert.equal(mod._noteMirrorFailure(endpoint, { code: 'HTTP_ERROR', status: 400 }), '');
  assert.equal(mod._noteMirrorFailure(endpoint, { code: 'NETWORK' }), '');
  assert.ok(!mod._mirrorCooldownUntil.has(endpoint), 'neither benches the mirror');
  assert.equal(mod._noteMirrorFailure(endpoint, { code: 'TIMEOUT' }), 'outage',
    'a timeout is an outage, and is benched');
  mod._noteMirrorSuccess(endpoint);
});

test('a scan always has a mirror to ask', async () => {
  // The bench is a budget hint, not a hard gate: with every mirror benched the
  // full list is asked again rather than answering "nothing nearby".
  const mod = await modulePromise;
  const all = mod._healthyEndpoints();
  all.forEach((endpoint) => mod._noteMirrorFailure(endpoint, { code: 'HTTP_429', status: 429 }));
  assert.equal(mod._healthyEndpoints().length, all.length, 'the full list comes back');
  all.forEach((endpoint) => mod._noteMirrorSuccess(endpoint));
});

test('both scan paths draw their mirrors from the healthy set', () => {
  assert.ok(/_healthyEndpoints\(\)\.map\(/.test(source), 'the single-scan fan-out asks the healthy set');
  assert.ok(/var endpointsNow = _healthyEndpoints\(\);/.test(source), 'the tiled scan draws from it too');
  assert.ok(/_noteMirrorFailure\(endpoint, err\)/.test(source), 'and a refused attempt is recorded');
});

test('a wide fallback scan samples the circle instead of one disc', () => {
  assert.ok(/function _geosearchCenters\(lat, lon, radiusM\)/.test(source),
    'the sampling helper exists');
  assert.ok(/ringFractions = \[0\.45, 0\.85\]/.test(source),
    'two rings cover a radius wider than one 10 km disc');
});
