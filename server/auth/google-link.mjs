/**
 * Google sign-in when an account ALREADY exists for that address.
 *
 * The unique email index means a Google login cannot simply create a second
 * account: it must decide what the existing one becomes. The policy is:
 *
 *   - same Google id        → settle the account (flag / pending token) and
 *                             sign in; nothing else changes.
 *   - different Google id   → CONFLICT. Two Google identities claiming one
 *                             address is not something to silently overwrite.
 *   - local account, proven → LINK: attach googleId, keep the password, so
 *                             both doors keep working.
 *   - local account, UNPROVEN (pending verification record) → LINK and CLEAR
 *                             THE PASSWORD. Anyone can register someone else's
 *                             address; until Google proved the mailbox only the
 *                             squatter's password existed. Keeping it after
 *                             Google proved ownership would leave the squatter
 *                             a second way in. The proven owner (or Forgot
 *                             password) recovers the account.
 *   - pre-verification account (no pending record) → keep the password: those
 *                             accounts predate the flow and were never unproven.
 *
 * Pure: no DB, no passport. The caller loads the document and saves it when
 * `changed` is true.
 */
import { normalizeEmail } from './identity.mjs';

/** { email, verified } from a Google profile, normalized the way login is. */
export function googleIdentityFromProfile(profile) {
  const entry = (profile && Array.isArray(profile.emails) && profile.emails.length) ? profile.emails[0] : null;
  const value = entry && entry.value ? String(entry.value) : '';
  return {
    email: value ? normalizeEmail(value) : '',
    verified: entry ? entry.verified : undefined,
  };
}

const REFUSE_UNVERIFIED =
  'Google has not verified this email address, so it cannot be used to sign in.';
const REFUSE_NO_EMAIL =
  'Google did not share an email address, so this sign-in cannot be completed.';
const CONFLICT_OTHER_GOOGLE =
  'This email is already linked to another Google account. Sign in with that Google account, or contact support.';

/**
 * Apply the Google identity to an existing account.
 *
 * @param {Object} user Mongo user document or plain object
 * @param {Object} profile passport Google profile
 * @returns {{action: 'linked'|'already-linked'|'conflict'|'refuse', changed?: boolean, message?: string}}
 */
export function linkGoogleAccount(user, profile) {
  const { email, verified } = googleIdentityFromProfile(profile);
  if (verified === false) return { action: 'refuse', message: REFUSE_UNVERIFIED };
  if (!email) return { action: 'refuse', message: REFUSE_NO_EMAIL };
  const googleId = (profile && profile.id != null) ? String(profile.id) : '';
  if (!googleId) return { action: 'refuse', message: REFUSE_NO_EMAIL };

  const priorGoogleId = user && user.googleId ? String(user.googleId) : '';
  if (priorGoogleId && priorGoogleId !== googleId) {
    return { action: 'conflict', message: CONFLICT_OTHER_GOOGLE };
  }

  const wasVerified = user.isEmailVerified === true;
  // The same "was this address ever actually proven?" signal the login gate
  // uses: a pending verification record, not the schema default.
  const hadPendingVerification = !!(user.emailVerifyToken || user.emailVerifyExpires);
  let changed = false;

  if (priorGoogleId !== googleId) { user.googleId = googleId; changed = true; }
  if (!wasVerified) { user.isEmailVerified = true; changed = true; }
  if (user.emailVerifyToken) { user.emailVerifyToken = undefined; changed = true; }
  if (user.emailVerifyExpires) { user.emailVerifyExpires = undefined; changed = true; }

  if (hadPendingVerification && !wasVerified && user.password) {
    user.password = undefined;
    changed = true;
  }
  if (!user.photo && profile.photos && profile.photos[0] && profile.photos[0].value) {
    user.photo = profile.photos[0].value;
    changed = true;
  }
  return { action: priorGoogleId ? 'already-linked' : 'linked', changed };
}
