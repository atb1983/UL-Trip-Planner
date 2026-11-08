/**
 * Proof-of-address policy for sign-in.
 *
 * Production decision (2026-11): an account registered with an email address
 * that has not been verified must not obtain a session. Registration already
 * sends the verify link and `GET /api/auth/verify-email/:token` sets
 * `isEmailVerified`, but nothing enforced the flag at login, so an unverified
 * account signed in and used the app as if the address were proven.
 *
 * The rule lives here, not inline in the route, for two reasons:
 *   1. it is testable without Express, Mongo or a session, and
 *   2. the GRANDFATHERING rule needs to be stated once, loudly.
 *
 * Grandfathering: accounts created before the verification flow existed have
 * `isEmailVerified: false` (the schema default) and NO verification record.
 * They are indistinguishable from a verified legacy account, and locking them
 * out would be a data migration disguised as a login check — so the gate only
 * applies to accounts that actually carry a pending verification record
 * (`emailVerifyToken` / `emailVerifyExpires`). Verification clears those and
 * sets the flag, so the two signals cannot disagree for a new account.
 */

/** Is proof-of-address enforced in this environment? Production only. */
export function emailVerificationRequired(env = process.env) {
  return String((env && env.NODE_ENV) || '').trim().toLowerCase() === 'production';
}

/**
 * Should this login attempt be refused for an unverified address?
 *
 * @param {Object} user Mongo user document (or a plain object in tests)
 * @param {Object} [env] environment (defaults to process.env)
 */
export function isUnverifiedLogin(user, env = process.env) {
  if (!emailVerificationRequired(env)) return false;
  if (!user) return false;
  if (user.isEmailVerified === true) return false;
  // No verification record at all → pre-verification account, grandfathered.
  return !!(user.emailVerifyToken || user.emailVerifyExpires);
}

/**
 * Copy returned to the browser. It must contain "verify your email" verbatim:
 * the login page matches that phrase to open its resend-verification panel
 * (src/auth/Login.html), so the gate and its recovery path stay in sync.
 */
export const UNVERIFIED_LOGIN_ERROR =
  'Please verify your email before signing in — check your inbox for the link, or resend it below.';
