import { Strategy as LocalStrategy } from 'passport-local';
import { Strategy as GoogleStrategy } from 'passport-google-oauth20';
import bcrypt from 'bcrypt';
import mongoose from 'mongoose';

export function getGoogleCallbackUrl({ port = 3000, appBaseUrl = '' } = {}) {
  const origin = String(appBaseUrl || `http://127.0.0.1:${port}`).replace(/\/+$/, '');
  return `${origin}/api/auth/google/callback`;
}

export function setupPassport(passport, { port = 3000, appBaseUrl = '' } = {}) {
  const User = mongoose.model('User');
  const callbackURL = getGoogleCallbackUrl({ port, appBaseUrl });

  // Local authentication strategy
  passport.use(new LocalStrategy(
    { usernameField: 'email' },
    async (email, password, done) => {
      try {
        const user = await User.findOne({ email, authType: 'local' }).select('+password');
        if (!user) {
          return done(null, false, { message: 'Invalid email or password' });
        }

        if (!user.password) {
          console.error('User found but password is missing:', user._id);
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
    User.findById(id).then(user => {
      done(null, user);
    }).catch(err => done(err));
  });
}
