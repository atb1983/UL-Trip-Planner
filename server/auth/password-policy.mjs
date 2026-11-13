/**
 * server/auth/password-policy.mjs — ONE owner for the two password numbers.
 *
 * Both used to be written out at each site that cared:
 *
 *   • `password.length < 6` in `auth.service.mjs` and `min(6, …)` in
 *     `auth.schemas.mjs` — the Zod gate and the service check could disagree,
 *     and the user saw whichever rejected first.
 *   • `bcrypt.hash(…, 10)` in three places, plus a precomputed "timing
 *     equaliser" hash in `passport.mjs` that MUST carry the same cost. A
 *     different cost there does not fail a test — it makes the "no such
 *     account" branch measurably faster than a real verify, which is exactly
 *     the user-enumeration signal the equaliser exists to remove.
 *
 * Neither number is a secret, so one module holds them and everything reads.
 */

/** Minimum accepted password length, in characters. */
export const MIN_PASSWORD_LENGTH = 8;

/**
 * bcrypt cost factor for every new password hash.
 *
 * Raising this does not invalidate existing hashes — the cost is embedded in
 * the hash string, so a stored `$2b$10$…` keeps verifying at 10 and is
 * transparently re-hashed at the new cost the next time the password is set.
 * No migration, no forced reset.
 */
export const PASSWORD_HASH_COST = 12;
