/**
 * OAuth login-CSRF protection helpers.
 * State is stored in the user's server-side session and consumed exactly once.
 */
import crypto from 'crypto';

export function createOAuthState(req) {
  const state = crypto.randomBytes(32).toString('hex');
  if (req.session) req.session.oauthState = state;
  return state;
}

export function consumeOAuthState(req, presentedState) {
  const expectedState = req.session && req.session.oauthState;
  if (req.session) delete req.session.oauthState;
  if (typeof expectedState !== 'string' || typeof presentedState !== 'string') return false;

  const left = Buffer.from(expectedState);
  const right = Buffer.from(presentedState);
  return left.length === right.length && crypto.timingSafeEqual(left, right);
}
