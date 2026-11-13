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

const source = fs.readFileSync(path.join(__dirname, 'overpass-discovery.mjs'), 'utf8');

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

test('a wide fallback scan samples the circle instead of one disc', () => {
  assert.ok(/function _geosearchCenters\(lat, lon, radiusM\)/.test(source),
    'the sampling helper exists');
  assert.ok(/ringFractions = \[0\.45, 0\.85\]/.test(source),
    'two rings cover a radius wider than one 10 km disc');
});
