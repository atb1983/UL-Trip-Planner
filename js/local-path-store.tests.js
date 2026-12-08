/**
 * local-path-store.tests.js — the retention policy of persisted path geometry
 * =========================================================================
 * Pairs with js/local-path-store.mjs. IndexedDB is not in Node, so the DB
 * plumbing is exercised by the browser; what is pinned here is the POLICY that
 * decides which stored views survive — the part that would silently grow the
 * device's storage or drop a view the routing still needs.
 *
 * Run: node js/local-path-store.tests.js
 */

'use strict';

const {
  prunePathViews,
  MAX_PATH_VIEWS,
  MAX_PATH_AGE_MS
} = require('./local-path-store.mjs');

let pass = 0;
const failures = [];
function check(cond, msg) { if (cond) pass++; else failures.push(msg); }
function report(label) {
  console.log(`\n${label}: ${pass} passed, ${failures.length} failed`);
  failures.forEach((f) => console.log('  ✗ ' + f));
  process.exitCode = failures.length ? 1 : 0;
}

const NOW = 1_800_000_000_000;
const view = (key, ageMs) => ({ key, at: NOW - ageMs, elements: [] });

console.log('local-path-store: retention');
check(MAX_PATH_VIEWS === 25, 'the documented view ceiling is 25');
check(MAX_PATH_AGE_MS === 30 * 24 * 60 * 60 * 1000, 'the documented age ceiling is 30 days');

const recent = [view('a', 1000), view('b', 2000), view('c', 3000)];
check(prunePathViews(recent, { now: NOW }).length === 3, 'fresh views all survive');
check(prunePathViews(recent, { now: NOW })[0].key === 'a', 'the list comes back newest first');

const stale = [view('old', MAX_PATH_AGE_MS + 1000), view('new', 1000)];
const kept = prunePathViews(stale, { now: NOW });
check(kept.length === 1 && kept[0].key === 'new', 'a view past the age ceiling is dropped');

const many = [];
for (let i = 0; i < 40; i++) many.push(view('k' + i, i * 1000));
const capped = prunePathViews(many, { now: NOW });
check(capped.length === MAX_PATH_VIEWS, 'the count ceiling is enforced');
check(capped[0].key === 'k0' && !capped.some((v) => v.key === 'k39'),
  'the newest views are the ones kept');

check(prunePathViews(null, { now: NOW }).length === 0, 'no records is an empty list');
check(prunePathViews([null, undefined], { now: NOW }).length === 0, 'garbage records are ignored');
check(prunePathViews([{ key: 'x' }], { now: NOW }).length === 0, 'a record with no timestamp is dropped');
check(prunePathViews([view('x', 1000)], { now: NOW, max: 0 }).length === 0, 'a zero ceiling keeps nothing');

report('js/local-path-store');
