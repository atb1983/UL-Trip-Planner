'use strict';

/**
 * server/api-key-crypto.tests.js — PR-R1.1 at-rest encryption tests.
 *
 * Covers the security-relevant contracts of server/api-key-crypto.js:
 *   - Encrypt/decrypt round-trips for every provider value.
 *   - The object-level API takes the RAW secret and derives the 32-byte
 *     AES key internally — the exact path server.js uses — so these tests
 *     exercise production behavior (never an invalid-length key).
 *   - Stored envelopes are JSON strings (fit the String Mongoose schema)
 *     and never contain the plaintext key.
 *   - Tampered or wrong-key envelopes fail with a safe error (no key data).
 *   - Legacy plaintext values migrate transparently (pass through on read).
 *   - No key (development) → plaintext passthrough both ways.
 *   - Empty values stay empty (nothing is encrypted).
 *   - Per-user isolation: two users' keys are independent envelopes.
 */

const assert = require('node:assert/strict');
const {
  decryptApiKeys,
  decryptValue,
  deriveKey,
  encryptApiKeys,
  encryptValue,
  isEnvelopeString,
} = require('./api-key-crypto');

const SECRET = 'a-very-long-app-encryption-key-0123456789abcdef';
const KEY = deriveKey(SECRET); // the low-level derived 32-byte key

const sampleKeys = {
  openweather: 'w_abc123',
  nasa: 'nasa_secret_xyz',
  ipgeolocation: '',
  unsplash: 'u_key_9999',
  openrouteservice: 'or_key_5555',
};

// ─── Low-level envelope round-trip (derived key) ─────────────────────────────
const envelope = encryptValue('sk_live_0123456789abcdef', KEY);
assert.equal(typeof envelope, 'object', 'encryptValue returns an envelope object');
assert.equal(envelope.v, 1, 'envelope carries version 1');
assert.ok(envelope.iv && envelope.tag && envelope.data, 'envelope has iv/tag/data');
assert.ok(!envelope.data.includes('sk_live'), 'envelope ciphertext does not contain the plaintext');
assert.equal(decryptValue(envelope, KEY), 'sk_live_0123456789abcdef', 'decryptValue round-trips the plaintext');

// ─── Tamper / wrong-key detection ────────────────────────────────────────────
const tampered = { ...envelope, data: envelope.data.slice(0, -2) + (envelope.data.endsWith('ab') ? 'zz' : 'aa') };
assert.throws(() => decryptValue(tampered, KEY), /could not be decrypted/, 'tampered ciphertext is rejected');
assert.throws(() => decryptValue(envelope, deriveKey('different-key-1234567890')),
  /could not be decrypted/, 'wrong key is rejected');
assert.throws(() => decryptValue(tampered, KEY),
  (err) => err.message.includes('api-key-crypto') && !err.message.includes('sk_live'),
  'decrypt error message is safe (no key material)');

// ─── Object-level encrypt/decrypt via the RAW secret (production path) ───────
const stored = encryptApiKeys(sampleKeys, SECRET);
assert.equal(typeof stored.openweather, 'string', 'encryptApiKeys stores each provider as a string');
assert.ok(isEnvelopeString(stored.openweather), 'non-empty values are envelope JSON strings');
assert.equal(stored.ipgeolocation, '', 'empty values stay empty strings (nothing to protect)');
assert.ok(!JSON.stringify(stored).includes('w_abc123'), 'stored object never contains a plaintext key');
const decrypted = decryptApiKeys(stored, SECRET);
assert.deepEqual(decrypted, sampleKeys, 'decryptApiKeys restores the exact original object');

// ─── Per-provider independence ───────────────────────────────────────────────
const single = encryptApiKeys({ openweather: 'ow_only' }, SECRET);
assert.ok(!('nasa' in single), 'unset providers are not created');

// ─── Per-user isolation ──────────────────────────────────────────────────────
const userA = encryptApiKeys({ openweather: 'key_a_1111', nasa: 'nasa_a_2222' }, SECRET);
const userB = encryptApiKeys({ openweather: 'key_b_3333' }, SECRET);
assert.ok(!userB.openweather.includes('key_a_1111'), "user B's stored envelope never contains user A's key");
assert.deepEqual(decryptApiKeys(userA, SECRET), { openweather: 'key_a_1111', nasa: 'nasa_a_2222' },
  'user A decrypts to their own values');
assert.deepEqual(decryptApiKeys(userB, SECRET), { openweather: 'key_b_3333' },
  'user B decrypts to their own values');
assert.deepEqual(decryptApiKeys(userA, SECRET).openweather, 'key_a_1111',
  'user A cannot read user B data (independent envelopes)');

// ─── Legacy plaintext migration ──────────────────────────────────────────────
const legacy = {
  openweather: 'legacy-plaintext-key',
  nasa: '',
  ipgeolocation: 'legacy-ip-key',
};
assert.deepEqual(decryptApiKeys(legacy, SECRET), legacy,
  'legacy plaintext values pass through unchanged on read');

// ─── No-key (development) passthrough ────────────────────────────────────────
assert.deepEqual(encryptApiKeys(sampleKeys, null), sampleKeys, 'no key → plaintext stored as-is');
assert.deepEqual(encryptApiKeys(sampleKeys, undefined), sampleKeys, 'no key (undefined) → plaintext stored as-is');
assert.deepEqual(decryptApiKeys(sampleKeys, ''), sampleKeys, 'no key → plaintext read as-is');

// ─── Mongoose subdocument unwrap (user report: a saved key always read as
// ─── "Missing" while the DB envelope was intact). Every server caller passes
// ─── user.apiKeys, which Mongoose returns as a subdocument wrapper whose
// ─── Object.keys() yields only internals ($__parent, _doc, …) — the schema
// ─── paths live inside _doc. encrypt/decrypt must enumerate through
// ─── toObject() so a real provider map is seen.
const mongooseShaped = {
  $__parent: null,
  $__: {},
  _doc: Object.assign({}, stored), // stored = envelope map, as Mongoose would hold after a save
  toObject: function () { return Object.assign({}, stored); },
};
assert.deepEqual(decryptApiKeys(mongooseShaped, SECRET), sampleKeys,
  'decryptApiKeys unwraps a Mongoose-shaped subdocument (toObject) before enumerating');
const mongoosePlain = {
  $__parent: null,
  $__: {},
  _doc: Object.assign({}, sampleKeys), // plaintext map, as Mongoose holds before first save
  toObject: function () { return Object.assign({}, sampleKeys); },
};
const reStored = encryptApiKeys(mongoosePlain, SECRET);
assert.ok(isEnvelopeString(reStored.openweather) && isEnvelopeString(reStored.nasa),
  'encryptApiKeys unwraps a Mongoose-shaped subdocument before enumerating');
assert.deepEqual(decryptApiKeys(reStored, SECRET), sampleKeys,
  'subdocument -> encrypt -> decrypt round-trips the original providers');

// ─── Envelope detection guards ───────────────────────────────────────────────
assert.equal(isEnvelopeString(''), false, 'empty string is not an envelope');
assert.equal(isEnvelopeString('plaintext-key'), false, 'plaintext key is not an envelope');
assert.equal(isEnvelopeString('{bad json'), false, 'malformed JSON is not an envelope');
assert.equal(isEnvelopeString('{"v":2,"iv":"a","tag":"b","data":"c"}'), false,
  'unknown envelope versions are not treated as v1 envelopes');

console.log('api-key-crypto.tests.js: all assertions passed');
