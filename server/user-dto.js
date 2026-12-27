'use strict';

/**
 * server/user-dto.js — PR-R1.2 safe user-data projections.
 * ========================================================
 *
 * The single source of truth for serializing a user document to a browser
 * response. Every authenticated route that returns user data must use
 * toPublicUser() (an explicit allowlist) instead of returning the Mongoose
 * document or hand-rolling a projection — this is how the project
 * guarantees reset tokens, password hashes, verification tokens, and API
 * keys can never reach the browser even if the schema changes later.
 *
 * redactUserObject() is the defensive counterpart for the rare path where
 * a full document might otherwise escape (logging, diagnostics, generic
 * serializers): it strips every sensitive field from a copy.
 *
 * Pure functions only — no I/O, no globals.
 */

/** Fields a browser may see. Add a field here ONLY after confirming it is
 * not a secret and that every consumer is fine receiving it. */
const PUBLIC_USER_FIELDS = [
  'id',
  'username',
  'email',
  'displayName',
  'photo',
  'authType',
  'isEmailVerified',
  'isDeveloper',
  'fivekVerdeRunnerId',
  'fivekVerdeLinkedAt',
];

/** Fields that must never be serialized to a response. Keep in sync with
 * the User schema's `select: false` markers in server/server.js. */
const SENSITIVE_USER_FIELDS = [
  'password',
  'passwordResetToken',
  'passwordResetExpires',
  'emailVerifyToken',
  'emailVerifyExpires',
  'apiKeys',
];

/**
 * Project a user document (Mongoose doc or plain object) to its public
 * response shape. Unknown/sensitive fields are never copied; missing
 * optional values normalize to safe defaults. Returns null for falsy input.
 */
function toPublicUser(user) {
  if (!user) return null;
  return {
    id: String(user._id !== undefined && user._id !== null ? user._id : (user.id !== undefined && user.id !== null ? user.id : '')),
    username: user.username !== undefined && user.username !== null ? user.username : '',
    email: user.email !== undefined && user.email !== null ? user.email : '',
    displayName: user.displayName !== undefined && user.displayName !== null ? user.displayName : '',
    photo: user.photo !== undefined && user.photo !== null ? user.photo : null,
    authType: user.authType !== undefined && user.authType !== null ? user.authType : 'local',
    isEmailVerified: Boolean(user.isEmailVerified),
    isDeveloper: Boolean(user.isDeveloper),
    fivekVerdeRunnerId: user.fivekVerdeRunnerId ? String(user.fivekVerdeRunnerId) : '',
    fivekVerdeLinkedAt: user.fivekVerdeLinkedAt ? new Date(user.fivekVerdeLinkedAt).toISOString() : null,
  };
}

/**
 * Return a copy of a raw object with every sensitive field removed. Use
 * this defensively wherever a full user document could otherwise reach a
 * response or log boundary. Non-object input passes through unchanged.
 */
function redactUserObject(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return value;
  const out = { ...value };
  for (const field of SENSITIVE_USER_FIELDS) {
    delete out[field];
  }
  return out;
}

module.exports = {
  PUBLIC_USER_FIELDS,
  SENSITIVE_USER_FIELDS,
  redactUserObject,
  toPublicUser,
};
