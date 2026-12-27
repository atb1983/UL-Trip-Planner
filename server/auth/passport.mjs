import { Strategy as LocalStrategy } from 'passport-local';
import { emailMatch, normalizeEmail } from './identity.mjs';
import { googleIdentityFromProfile, linkGoogleAccount } from './google-link.mjs';
import { Strategy as GoogleStrategy } from 'passport-google-oauth20';
import bcrypt from 'bcrypt';
import crypto from 'crypto';
import mongoose from 'mongoose';
import { PASSWORD_HASH_COST } from './password-policy.mjs';

const GOOGLE_CALLBACK_PATH = '/api/auth/google/callback';

/**
 * Normalize a configured public origin: absolute http(s) only, no trailing
 * slash, no double slash when the callback path is appended.
 */
function normalizeOAuthBase(value) {
  const raw = String(value == null ? '' : value).trim();
  if (!raw) return '';
  let url;
  try {
    url = new URL(raw);
  } catch (_) {
    throw new Error('Google OAuth base URL must be a valid absolute URL.');
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new Error('Google OAuth base URL must use http or https.');
  }
  return (url.origin + url.pathname.replace(/\/+$/, '')).replace(/\/+$/, '') || url.origin;
}

/**
 * The ONE Google callback URL, resolved from the same origin on both legs.
 *
 * Google compares the `redirect_uri` byte-for-byte with the registration in
 * Cloud Console, so three things have to be true: the scheme is https in
 * production, there is no trailing slash, and the authorize request and the
 * token exchange send the SAME value. A configured APP_BASE_URL wins. With no
 * configured base (local development, or a deployment that forgot it) the
 * origin is derived from the request, using Express's proxy-aware
 * `req.protocol` so Render's TLS-terminating load balancer yields https rather
 * than http.
 *
 * Production without https fails loudly here instead of sending Google an
 * `http://…` redirect_uri and returning `redirect_uri_mismatch` to the user.
 */
export function getGoogleCallbackUrl({ port = 3000, appBaseUrl = '', req = null, production = false } = {}) {
  let base = normalizeOAuthBase(appBaseUrl);
  if (!base && req) {
    const host = typeof req.get === 'function' ? req.get('host') : '';
    if (host) base = `${req.protocol || 'http'}://${host}`.replace(/\/+$/, '');
  }
  if (!base) base = `http://127.0.0.1:${port}`;
  if (production && !/^https:\/\//i.test(base)) {
    throw new Error('Google OAuth callback must use https in production. Set APP_BASE_URL to the public https origin.');
  }
  return base + GOOGLE_CALLBACK_PATH;
}

/**
 * The User model, resolved per USE rather than once when strategies are wired.
 *
 * server.js compiles the model at module load and only then serves requests,
 * but `server/auth/passport.mjs` is loaded earlier still (the middleware — and
 * with it the session deserializer — is mounted at module load, before the DB
 * connects). Resolving through here keeps both callers correct: the strategy
 * handlers run long after the model exists, and the deserializer can be
 * registered at boot. A missing model therefore surfaces where it is meaningful
 * (a login attempt) instead of aborting the mount of the middleware chain.
 */
function userModel() {
  return mongoose.model('User');
}

/**
 * Register passport's session user (de)serialization.
 *
 * This is session PLUMBING, not a strategy: it touches no database at
 * registration time, so it must exist the moment passport.session() is mounted
 * — not when the rest of the auth surface is configured.
 *
 * Why it is separate (a measured boot failure, seen as a repeated
 * "Error: Failed to deserialize user out of session"):
 *
 *   1. the HTTP listener is bound BEFORE Mongo connects, deliberately, so
 *      liveness probes are reachable mid-boot (server.js startServer);
 *   2. the session store comes alive as soon as the pool connects —
 *      `bootLog('Session store client bound to the single mongoose pool')` in
 *      bootstrap/database.mjs, immediately followed by
 *      `await ensureIndexesForConnection(db)`;
 *   3. only AFTER connectDatabase() resolves does startServer() call
 *      setupAuthentication(), which used to be the only place a deserializer
 *      was ever registered.
 *
 * A request carrying a session cookie that lands in that window therefore ran
 * passport.session() against an EMPTY deserializer stack, and passport's own
 * `pass` helper throws `Error: Failed to deserialize user out of session`
 * (node_modules/passport/lib/authenticator.js — "no deserializer left"), which
 * Express turns into a 500 for what is really "signed in, but the server is
 * still starting". Registering here, before passport.session() is mounted,
 * closes the window: the session simply resolves once Mongo is up.
 *
 * Idempotent per passport instance — setupPassport() calls this too, so a
 * caller that wires strategies directly (the auth tests) still gets session
 * support, and the boot path cannot double-register a second deserializer.
 * Returns true when it registered, false when it was already done.
 */
const _sessionSerializationRegistered = new WeakSet();
export function registerSessionSerialization(passport) {
  if (!passport || typeof passport.serializeUser !== 'function'
      || typeof passport.deserializeUser !== 'function') return false;
  if (_sessionSerializationRegistered.has(passport)) return false;
  _sessionSerializationRegistered.add(passport);

  // The session carries the account's epoch alongside its id, so the
  // deserializer can answer "is this session older than the last password
  // change?" without a second lookup. A bare id (every session minted before
  // epoch tracking) reads as epoch 0 — which is also every account's starting
  // epoch, so existing sign-ins survive the deploy.
  passport.serializeUser((user, done) => {
    done(null, { id: user.id, epoch: Number(user.sessionEpoch) || 0 });
  });

  passport.deserializeUser((payload, done) => {
    const id = typeof payload === 'string' ? payload : (payload && payload.id);
    const epoch = (payload && typeof payload === 'object' && Number.isFinite(Number(payload.epoch)))
      ? Number(payload.epoch)
      : 0;
    // A session may reference a user that no longer exists — deleted account,
    // wiped database, or a stale/corrupt session (e.g. after a dev DB reset).
    // Passport treats a deserializer resolving `null`/`false` as "user
    // removed": it clears the session user and passes the request through
    // unauthenticated. Resolving `undefined` instead throws
    // "Failed to deserialize user out of session" (500). Normalize every
    // not-found case (missing id, malformed ObjectId, no matching document)
    // to done(null, false); genuine lookup errors (e.g. a DB outage) still
    // surface via done(err) so the session is preserved rather than silently
    // cleared.
    if (!id || typeof id !== 'string') {
      return done(null, false);
    }
    // Resolved per request, NOT at registration: this function now runs while
    // the middleware is mounted (server.js module load), which is BEFORE the
    // User model is compiled a few lines later in the same file. By the time a
    // request arrives the model exists; if it somehow does not, the safe answer
    // is "not signed in" rather than a MissingSchemaError 500.
    let User;
    try {
      User = userModel();
    } catch (_) {
      return done(null, false);
    }
    User.findById(id).then((user) => {
      if (!user) return done(null, false);
      // Password changed or reset after this session was minted: treat it as
      // removed, which makes passport clear the session user. Every session
      // issued before the change dies here; the one that made the change
      // re-stamps its own epoch (see the change-password route).
      if ((Number(user.sessionEpoch) || 0) !== epoch) return done(null, false);
      done(null, user);
    }).catch((err) => {
      if (err && err.name === 'CastError') {
        return done(null, false);
      }
      done(err);
    });
  });
  return true;
}

export function setupPassport(passport, { port = 3000, appBaseUrl = '', apiKeyCrypto, apiKeyEncryptionKey } = {}) {
  const callbackURL = getGoogleCallbackUrl({
    port,
    appBaseUrl,
    production: String(process.env.NODE_ENV || '').trim().toLowerCase() === 'production',
  });

  // Session (de)serialization first: it is the part of auth setup the request
  // path needs the earliest, and registering it before the strategies means a
  // throwing strategy cannot leave sessions unrestorable (see the function).
  registerSessionSerialization(passport);

  // New accounts start with NASA's public DEMO_KEY (api.nasa.gov docs — not
  // a user secret) so Celestial Outlook works out of the box and the API
  // Keys panel shows the key as configured. Same storage rule as the local
  // registration path in auth.service.mjs: encrypted through the api-key
  // crypto seam when available, legacy plaintext otherwise (decryptApiKeys
  // passes plaintext through transparently).
  const defaultApiKeys = (apiKeyCrypto && typeof apiKeyCrypto.encryptApiKeys === 'function')
    ? apiKeyCrypto.encryptApiKeys({ nasa: 'DEMO_KEY' }, apiKeyEncryptionKey)
    : { nasa: 'DEMO_KEY' };

  // A REAL bcrypt hash of a value nobody can supply, at the SAME cost factor
  // the user records are hashed with (PASSWORD_HASH_COST — one constant, see
  // password-policy.mjs). The cost factor IS the work: a hash minted at a
  // different cost makes the "no such account" branch measurably faster or
  // slower than a real verify, which relocates the enumeration signal instead
  // of removing it. Minting it from the shared constant is what stops the two
  // drifting apart — the previous copy carried a pasted cost-10 hash and a
  // comment asking the next reader to keep it in step.
  //
  // Built once, lazily: the work happens on the first unknown-account attempt
  // rather than at module load, so importing this file stays free.
  let timingEqualiserHash = null;
  function getTimingEqualiserHash() {
    if (!timingEqualiserHash) {
      timingEqualiserHash = bcrypt.hashSync(crypto.randomBytes(32).toString('hex'), PASSWORD_HASH_COST);
    }
    return timingEqualiserHash;
  }

  /**
   * Burn the time a real password verification would have taken.
   *
   * Never throws and never rejects: a failed dummy compare is the expected
   * outcome (the attacker supplied the wrong password, which is the whole
   * point), and letting that rejection escape would turn an enumeration
   * defence into a login outage.
   */
  async function _burnPasswordCompare(password) {
    try {
      await bcrypt.compare(typeof password === 'string' ? password : '', getTimingEqualiserHash());
    } catch (_) { /* the compare failing is the expected path */ }
  }

  // Local authentication strategy
  passport.use(new LocalStrategy(
    { usernameField: 'email' },
    async (email, password, done) => {
      try {
        const User = userModel();
        // Registration stores ONE spelling (trimmed, lowercased — see
        // auth.service.mjs), so the login read must ask with that same
        // spelling. Without it, an account created as `Sam@Example.com` could
        // never sign in as `Sam@Example.com` after the service normalized the
        // stored value, and the failure looked like a wrong password.
        const lookupEmail = normalizeEmail(email);
        const user = await User.findOne({ ...emailMatch(lookupEmail), authType: 'local' }).select('+password');
        if (!user) {
          // EQUALISE THE COST before returning. A generic error message is
          // only half of not-enumerating: when the "no such account" path
          // skips bcrypt entirely it is measurably faster than the "wrong
          // password" path, and that timing gap enumerates registered emails
          // exactly as well as the message would have. The dummy compare runs
          // against a fixed bcrypt hash, so both branches pay the same
          // deliberate work and the response time no longer answers the
          // question the message refuses to.
          await _burnPasswordCompare(password);
          return done(null, false, { message: 'Invalid email or password' });
        }

        if (!user.password) {
          console.error('User found but password is missing:', user._id);
          await _burnPasswordCompare(password);
          return done(null, false, { message: 'Invalid email or password' });
        }

        const isPasswordValid = await bcrypt.compare(password, user.password);
        if (!isPasswordValid) {
          return done(null, false, { message: 'Invalid email or password' });
        }

        return done(null, user);
      } catch (err) {
        console.error('Login error:', err);
        return done(err);
      }
    }
  ));

  if (process.env.GOOGLE_AUTH_CLIENT_ID && process.env.GOOGLE_AUTH_CLIENT_SECRET) {
    passport.use(new GoogleStrategy({
      clientID: process.env.GOOGLE_AUTH_CLIENT_ID,
      clientSecret: process.env.GOOGLE_AUTH_CLIENT_SECRET,
      callbackURL: callbackURL
    },
      async (accessToken, refreshToken, profile, done) => {
        try {
          const User = userModel();

          // Already signed in with Google before: settle the account (flag,
          // pending verification record) and return it.
          const byGoogleId = await User.findOne({ googleId: profile.id });
          if (byGoogleId) {
            const linked = linkGoogleAccount(byGoogleId, profile);
            if (linked.action === 'refuse' || linked.action === 'conflict') {
              return done(null, false, { message: linked.message });
            }
            if (linked.changed) await byGoogleId.save();
            return done(null, byGoogleId);
          }

          // An account already owns this address (local password, or a Google
          // link under a different id). The unique email index forbids a second
          // account, so the existing one is LINKED — or refused as a conflict —
          // by the policy in google-link.mjs rather than guessed here.
          const { email } = googleIdentityFromProfile(profile);
          if (!email) {
            return done(null, false, {
              message: 'Google did not share an email address, so this sign-in cannot be completed.',
            });
          }
          const byEmail = await User.findOne(emailMatch(email));
          if (byEmail) {
            const linked = linkGoogleAccount(byEmail, profile);
            if (linked.action === 'refuse' || linked.action === 'conflict') {
              return done(null, false, { message: linked.message });
            }
            if (linked.changed) await byEmail.save();
            return done(null, byEmail);
          }

          const newUser = await new User({
            googleId: profile.id,
            displayName: profile.displayName,
            email,
            photo: profile.photos && profile.photos[0] ? profile.photos[0].value : undefined,
            isEmailVerified: true, // Google-authenticated emails are already verified
            apiKeys: defaultApiKeys,
          }).save();
          // Signal a first-time Google account so the client clears any stale
          // welcome flags from another account in this browser.
          newUser._welcomeNewAccount = true;
          done(null, newUser);
        } catch (err) {
          done(err);
        }
      }
    ));
  } else {
    console.warn('[AUTH] Google OAuth is not configured; Google sign-in is disabled.');
  }

}
