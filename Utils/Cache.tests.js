/**
 * Utils/Cache.tests.js — PR-R5.2
 * Tests for createTtlCache: put, get, TTL expiry, delete, and edge cases.
 */
import { createTtlCache } from './Cache.mjs';

const assert = (condition, message) => {
  if (!condition) {
    console.error('Utils/Cache.tests.js FAILED:', message);
    process.exit(1);
  }
};

// ── Basic put / get ─────────────────────────────────────────────────
(function () {
  const cache = createTtlCache();
  cache.put('a', 42);
  assert(cache.get('a') === 42, 'put then get returns the stored value');
})();

// ── get on missing key returns null ─────────────────────────────────
(function () {
  const cache = createTtlCache();
  assert(cache.get('nonexistent') === null, 'get on missing key returns null');
})();

// ── Overwrite ───────────────────────────────────────────────────────
(function () {
  const cache = createTtlCache();
  cache.put('a', 1);
  cache.put('a', 2);
  assert(cache.get('a') === 2, 'overwrite returns latest value');
})();

// ── TTL expiry — value expires after ttlSeconds ─────────────────────
(function () {
  const cache = createTtlCache();
  cache.put('a', 'hello', 0);  // 0-second TTL = expires at Date.now()
  // Expiry checks Date.now() > expiresAt, so a 0-TTL entry may
  // survive a same-millisecond get. Force expiry by waiting.
  const start = Date.now();
  while (Date.now() === start) { /* busy-wait until next ms */ }
  assert(cache.get('a') === null, 'zero-TTL entry is expired after tick');
})();

// ── Default TTL (600s) — entry should be alive immediately after put
(function () {
  const cache = createTtlCache();
  cache.put('b', 'world');  // default 600s TTL
  assert(cache.get('b') === 'world', 'default-TTL entry alive on immediate get');
})();

// ── Negative TTL expires immediately ────────────────────────────────
(function () {
  const cache = createTtlCache();
  cache.put('c', 'val', -1);
  // Negative TTL: expiresAt is in the past
  assert(cache.get('c') === null, 'negative-TTL entry is expired');
})();

// ── delete returns true for existing key ────────────────────────────
(function () {
  const cache = createTtlCache();
  cache.put('a', 1);
  assert(cache.delete('a') === true, 'delete returns true for existing key');
  assert(cache.get('a') === null, 'deleted key returns null');
})();

// ── delete returns false for missing key ────────────────────────────
(function () {
  const cache = createTtlCache();
  assert(cache.delete('missing') === false, 'delete returns false for missing key');
})();

// ── Multiple keys ───────────────────────────────────────────────────
(function () {
  const cache = createTtlCache();
  cache.put('x', 10);
  cache.put('y', 20);
  cache.put('z', 30);
  assert(cache.get('x') === 10, 'key x');
  assert(cache.get('y') === 20, 'key y');
  assert(cache.get('z') === 30, 'key z');
})();

// ── Complex values (objects) ────────────────────────────────────────
(function () {
  const cache = createTtlCache();
  const obj = { name: 'test', nested: { a: 1 } };
  cache.put('obj', obj);
  assert(cache.get('obj').name === 'test', 'complex object stored and retrieved');
  assert(cache.get('obj').nested.a === 1, 'nested object property preserved');
})();

// ── null / undefined values ─────────────────────────────────────────
(function () {
  const cache = createTtlCache();
  cache.put('n', null);
  assert(cache.get('n') === null, 'null value stored and retrieved');

  cache.put('u', undefined);
  // Map stores undefined, but entry exists so it's not "missing"
  assert(cache.get('u') === undefined, 'undefined value stored and retrieved');
})();

// ── Self-cleaning on get of expired entry ───────────────────────────
(function () {
  const cache = createTtlCache();
  cache.put('a', 1, -1);  // expired (past timestamp)
  cache.put('b', 2);     // alive
  const a = cache.get('a');  // triggers delete of expired 'a'
  assert(a === null, 'expired entry returns null');
  // 'b' should still be alive
  assert(cache.get('b') === 2, 'alive entry unaffected by expired cleanup');
  assert(cache.delete('a') === false, 'expired key was self-deleted');
})();

console.log('Utils/Cache.tests.js: all tests passed');
