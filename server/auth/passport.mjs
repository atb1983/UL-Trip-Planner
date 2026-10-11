import { Strategy as LocalStrategy } from 'passport-local';
import { Strategy as GoogleStrategy } from 'passport-google-oauth20';
import bcrypt from 'bcrypt';
import mongoose from 'mongoose';

export function getGoogleCallbackUrl({ port = 3000, appBaseUrl = '' } = {}) {
  const origin = String(appBaseUrl || `http://127.0.0.1:${port}`).replace(/\/+$/, '');
  return `${origin}/api/auth/google/callback`;
}

export function setupPassport(passport, { port = 3000, appBaseUrl = '', apiKeyCrypto, apiKeyEncryptionKey } = {}) {
  const User = mongoose.model('User');
  const callbackURL = getGoogleCallbackUrl({ port, appBaseUrl });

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
  // the user records are hashed with (10 — see auth.service.mjs). The cost
  // factor IS the work: a cost-12 hash would make the "no such account" branch
  // measurably SLOWER than a real verify and just relocate the signal.
  // Compared against to burn the time a genuine verify would cost.
  // Precomputed rather than generated per request, so the per-request cost is
  // the compare alone.
  const TIMING_EQUALISER_HASH = '$2b$10$pMU.WntgNHfPZ8ob9K1.quGXxpUn.nKYukp0H.98h0BgaJpmPgcEC';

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
      await bcrypt.compare(typeof password === 'string' ? password : '', TIMING_EQUALISER_HASH);
    } catch (_) { /* the compare failing is the expected path */ }
  }

  // Local authentication strategy
  passport.use(new LocalStrategy(
    { usernameField: 'email' },
    async (email, password, done) => {
      try {
        const user = await User.findOne({ email, authType: 'local' }).select('+password');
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
          const existingUser = await User.findOne({ googleId: profile.id });
          if (existingUser) {
            return done(null, existingUser);
          }
          const newUser = await new User({
            googleId: profile.id,
            displayName: profile.displayName,
            email: profile.emails[0].value,
            photo: profile.photos[0].value,
            isEmailVerified: true, // Google-authenticated emails are already verified
            apiKeys: defaultApiKeys,
          }).save();
          done(null, newUser);
        } catch (err) {
          done(err);
        }
      }
    ));
  } else {
    console.warn('[AUTH] Google OAuth is not configured; Google sign-in is disabled.');
  }

  passport.serializeUser((user, done) => {
    done(null, user.id);
  });

  passport.deserializeUser((id, done) => {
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
    User.findById(id).then((user) => {
      done(null, user || false);
    }).catch((err) => {
      if (err && err.name === 'CastError') {
        return done(null, false);
      }
      done(err);
    });
  });
}
