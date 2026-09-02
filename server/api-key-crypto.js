'use strict';

/**
 * server/api-key-crypto.js — PR-R1.1 at-rest encryption for user API keys.
 * =======================================================================
 *
 * User-supplied provider keys (openweather, nasa, ipgeolocation, unsplash,
 * openrouteservice) are secrets stored in MongoDB. This module encrypts them
 * at rest with AES-256-GCM using an application-level key
 * (`API_KEY_ENCRYPTION_KEY`) that is managed OUTSIDE the database and is
 * required in production by server/env-contract.js.
 *
 * Storage shape: each provider value is stored as a JSON-encoded envelope
 * string so it fits the existing `apiKeys: { openweather: String, ... }`
 * Mongoose schema without a schema/migration change:
 *
 *   '{"v":1,"iv":"…","tag":"…","data":"…"}'
 *
 * Migration: legacy plaintext values are detected and passed through
 * unchanged by decryptApiKeys(), so existing users keep working; their keys
 * are encrypted on the next save.
 *
 * Development: when no key is configured (non-production), encryption is
 * disabled and values pass through unchanged — matching the ephemeral dev
 * posture of the rest of the environment contract while production always
 * enforces the key.
 *
 * API: encryptApiKeys/decryptApiKeys take the RAW secret (env value) and
 * derive the 32-byte AES key internally via deriveKey(). encryptValue/
 * decryptValue are the low-level envelope primitives and take the derived
 * key Buffer directly.
 *
 * Pure functions only — no I/O, no globals.
 */

const crypto = require('crypto');

const ENVELOPE_VERSION = 1;

/**
 * Derive a 32-byte AES-256 key from the configured secret. The secret's
 * minimum length is enforced by env-contract (production), so sha256 here
 * is a stable domain separation, not a substitute for a strong secret.
 */
function deriveKey(secret) {
  return crypto.createHash('sha256').update(String(secret)).digest();
}

/**
 * Encrypt one plaintext string into an envelope object.
 */
function encryptValue(plaintext, key) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([
    cipher.update(String(plaintext), 'utf8'),
    cipher.final(),
  ]);
  const tag = cipher.getAuthTag();
  return {
    v: ENVELOPE_VERSION,
    iv: iv.toString('base64'),
    tag: tag.toString('base64'),
    data: encrypted.toString('base64'),
  };
}

/**
 * Decrypt an envelope object back to plaintext. Throws a safe error (no
 * key material, no internal crypto details) when the envelope is tampered
 * with or the key does not match.
 */
function decryptValue(envelope, key) {
  try {
    const iv = Buffer.from(envelope.iv, 'base64');
    const tag = Buffer.from(envelope.tag, 'base64');
    const data = Buffer.from(envelope.data, 'base64');
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(data), decipher.final()]).toString('utf8');
  } catch (_) {
    throw new Error('api-key-crypto: stored API key could not be decrypted (tampered or wrong encryption key).');
  }
}

/**
 * Detect a JSON-encoded envelope string (the shape this module writes).
 * Returns false for empty strings, plaintext keys, and malformed JSON.
 */
function isEnvelopeString(value) {
  if (typeof value !== 'string' || value.length < 8 || value[0] !== '{') return false;
  let parsed;
  try {
    parsed = JSON.parse(value);
  } catch (_) {
    return false;
  }
  return Boolean(
    parsed &&
    parsed.v === ENVELOPE_VERSION &&
    typeof parsed.iv === 'string' &&
    typeof parsed.tag === 'string' &&
    typeof parsed.data === 'string'
  );
}

/**
 * Normalize a stored/plain apiKeys object before enumeration. Every server
 * caller passes `user.apiKeys`, which Mongoose returns as a subdocument
 * wrapper — `Object.keys(doc)` yields only internals (`$__parent`, `_doc`,
 * …) and the schema paths live inside `_doc`, so iterating the wrapper
 * directly would silently find NO providers (user report: a saved key
 * always read as "Missing" while the DB envelope was intact). Unwrap via
 * `toObject()` when present; plain objects pass through unchanged.
 */
function toPlainKeysObject(obj) {
  if (obj && typeof obj.toObject === 'function') return obj.toObject() || {};
  return obj || {};
}

/**
 * Encrypt an entire apiKeys object ({ provider: plaintext }) into its
 * stored shape ({ provider: envelope-json | '' }). The `secret` is the
 * raw application secret (e.g. the API_KEY_ENCRYPTION_KEY env value); it
 * is derived to the 32-byte AES-256 key here so callers can never pass an
 * invalid-length key to createCipheriv. When `secret` is falsy
 * (development without API_KEY_ENCRYPTION_KEY) the object passes through
 * unchanged so local workflows keep plaintext storage.
 */
function encryptApiKeys(plainObj, secret) {
  if (!secret) return toPlainKeysObject(plainObj);
  const src = toPlainKeysObject(plainObj);
  const key = deriveKey(secret);
  const out = {};
  for (const name of Object.keys(src)) {
    const value = String(src[name] || '').trim();
    out[name] = value ? JSON.stringify(encryptValue(value, key)) : '';
  }
  return out;
}

/**
 * Decrypt a stored apiKeys object back to plaintext. Legacy plaintext
 * strings pass through unchanged; envelope strings are decrypted; missing
 * values normalize to ''. When `secret` is falsy the object passes through
 * unchanged.
 */
function decryptApiKeys(storedObj, secret) {
  if (!secret) return toPlainKeysObject(storedObj);
  const src = toPlainKeysObject(storedObj);
  const key = deriveKey(secret);
  const out = {};
  for (const name of Object.keys(src)) {
    const value = src[name];
    if (isEnvelopeString(value)) {
      out[name] = decryptValue(JSON.parse(value), key);
    } else {
      out[name] = typeof value === 'string' ? value : '';
    }
  }
  return out;
}

module.exports = {
  ENVELOPE_VERSION,
  decryptApiKeys,
  decryptValue,
  deriveKey,
  encryptApiKeys,
  encryptValue,
  isEnvelopeString,
};
