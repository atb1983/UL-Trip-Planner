/**
 * server/auth/auth.routes.mjs
 * Express router for all /api/auth/* endpoints.
 * All heavyweight business logic lives in auth.service.mjs.
 */
import express from 'express';
import passport from 'passport';
import { logOperationalEvent } from '../operational-log.js';
import mongoose from 'mongoose';
import { createOAuthState, consumeOAuthState } from './oauth-state.mjs';
import { describeOAuthFailure } from './oauth-errors.mjs';
import { getGoogleCallbackUrl } from './passport.mjs';
import { isUnverifiedLogin, UNVERIFIED_LOGIN_ERROR } from './email-verification.mjs';
import { isDatabaseUnavailable, databaseUnavailableBody } from '../db-availability.mjs';
import { safeRedirectTarget } from '../redirect-target.mjs';

// Express is proxy-aware in production (`trust proxy` = 1), so `req.protocol`
// is https behind Render's TLS terminator. Resolving the callback per request
// keeps the authorize leg and the token exchange on one byte-identical URI.
function oauthCallbackUrl(req) {
  return getGoogleCallbackUrl({
    req,
    production: String(process.env.NODE_ENV || '').trim().toLowerCase() === 'production',
  });
}
import {
  apiKeysSchema,
  changePasswordSchema,
  deleteAccountSchema,
  updateProfileSchema,
  forgotPasswordSchema,
  loginSchema,
  preferencesSchema,
  registerSchema,
  resendVerificationSchema,
  resetPasswordSchema,
} from './auth.schemas.mjs';

function escHtmlText(s) {
  return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function authHtml(title, body) {
  const esc = (s) => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  // The icon link is what stops the browser probing /favicon.ico on these
  // standalone pages (verify-email, OAuth failure). Without it the console
  // carried a 404 that read like a broken asset on a page that was already
  // telling the user something had gone wrong.
  return '<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">'
    + '<link rel="icon" type="image/svg+xml" href="/assets/favicon.svg">'
    + '<title>' + esc(title) + '</title></head><body style="font-family:system-ui,sans-serif;max-width:560px;margin:40px auto;padding:0 16px">'
    + '<h1>' + esc(title) + '</h1>' + body + '</body></html>';
}

/** A support line the user can quote, without leaking anything about the
 *  session or the provider's response body. */
function authSupportLine(req) {
  const id = req && req.requestId ? String(req.requestId) : '';
  return id ? '<p style="color:#64748b;font-size:12px">Reference: ' + escHtmlText(id) + '</p>' : '';
}

export function createAuthRouter({
  authService,
  rateLimits,
  getSessionClearCookieOptions,
  createCsrfTokenHandler,
  toPublicUser,
  apiKeyCrypto,
  apiKeyEncryptionKey,
  buildApiKeyStatusDto,
  getDevEnvKeys,
  buildEffectiveApiKeys,
  deleteUserData,
  verifyUserDataDeleted,
  db,
}) {
  const router = express.Router();

  const User = mongoose.model('User');

  function validateBody(schema) {
    return (req, res, next) => {
      const parsed = schema.safeParse(req.body || {});
      if (!parsed.success) {
        const issue = parsed.error.issues[0];
        return res.status(400).json({
          error: issue ? issue.message : 'Invalid request body.',
          code: 'AUTH_VALIDATION_ERROR',
        });
      }
      req.body = parsed.data;
      return next();
    };
  }

  // ── Inline ensureAuthenticated for API routes (JSON, no redirect) ────────────
  function requireAuth(req, res, next) {
    if (req.isAuthenticated()) return next();
    // See db-availability.mjs: 401 is a promise that the session is dead, and
    // the browser clears the user's identity on it. While the store is
    // unreachable we cannot make that promise, so this fails retryably.
    if (isDatabaseUnavailable()) {
      return res.status(503).json(databaseUnavailableBody());
    }
    return res.status(401).json({ error: 'Authentication required.' });
  }

  // ── Registration ─────────────────────────────────────────────────────────────
  router.post('/register', rateLimits.register, validateBody(registerSchema), async (req, res) => {
    try {
      const { user, verificationEmailSent } = await authService.register(req);
      // The account exists either way. Saying the mail did not go out is
      // the difference between a user retrying a signup that already
      // succeeded and one who knows to use the resend button.
      const emailSent = verificationEmailSent !== false;
      // Production: registration must not mint a session for an unverified
      // address. The login gate would refuse one a moment later, and this
      // auto-login was the way around it. The login page renders this exact
      // shape ("needsVerification") as a check-your-email panel instead of
      // redirecting into the app.
      if (isUnverifiedLogin(user)) {
        return res.status(201).json({
          success: true,
          needsVerification: true,
          emailSent,
          message: emailSent
            ? 'Account created! Please check your email to verify before logging in.'
            : 'Account created, but we could not send the verification email. Use "Resend verification email" in a minute, or contact support.',
        });
      }
      req.logIn(user, (err) => {
        if (err) {
          console.error('Auto-login after registration failed:', err);
          return res.status(201).json({ success: true, message: 'Account created! You can now log in.' });
        }
        return res.status(201).json({ success: true, user: toPublicUser(user) });
      });
    } catch (err) {
      if (err.status && err.status < 500) {
        return res.status(err.status).json({ error: err.message });
      }
      console.error('Registration error:', err);
      res.status(500).json({ error: 'Registration failed' });
    }
  });

  // ── Login ─────────────────────────────────────────────────────────────────────
  // Two limiters, because they answer different attacks: `login` bounds one
  // ADDRESS (a botnet is never slowed by it), `loginAccount` bounds one ACCOUNT
  // (spraying a single password across many addresses is never slowed by the
  // IP one). Both must pass.
  router.post('/login', rateLimits.login, rateLimits.loginAccount, validateBody(loginSchema), async (req, res, next) => {
    try {
      const captchaCheck = await authService.verifyTurnstileToken(req, 'login');
      if (!captchaCheck.ok) {
        return res.status(400).json({ error: captchaCheck.error });
      }
    } catch (error) {
      console.error('[AUTH] Login verification failed:', error.message);
      return res.status(503).json({ error: 'Authentication is temporarily unavailable.' });
    }
    passport.authenticate('local', (err, user, info) => {
      if (err) {
        console.error('[AUTH] Local login failed:', {
          requestId: req.requestId || null,
          code: err.code || 'LOCAL_AUTH_ERROR',
          message: err.message || 'provider error',
        });
        return res.status(503).json({ error: 'Authentication is temporarily unavailable.' });
      }
      if (!user) return res.status(401).json({ error: 'Invalid email or password' });
      // Production only (user decision 2026-11): an unverified address cannot
      // obtain a session. The copy below contains "verify your email", the
      // phrase src/auth/Login.html matches to open its resend-verification
      // panel — the gate and its recovery path ship together.
      if (isUnverifiedLogin(user)) {
        logOperationalEvent({
          event: 'login_blocked_unverified_email',
          level: 'warn',
          code: 'EMAIL_UNVERIFIED',
        });
        return res.status(403).json({ error: UNVERIFIED_LOGIN_ERROR, code: 'EMAIL_UNVERIFIED' });
      }
      req.logIn(user, (err) => {
        if (err) return res.status(500).json({ error: 'Login failed' });
        return res.json({ success: true, user: toPublicUser(user) });
      });
    })(req, res, next);
  });

  // ── Logout ────────────────────────────────────────────────────────────────────
  router.post('/logout', rateLimits.logout, (req, res) => {
    req.logout((logoutError) => {
      if (logoutError) return res.status(500).json({ error: 'Logout failed' });
      req.session.destroy((sessionError) => {
        if (sessionError) return res.status(500).json({ error: 'Logout failed' });
        res.clearCookie('tripdialed.sid', getSessionClearCookieOptions(process.env));
        return res.json({ success: true });
      });
    });
  });

  // GET logout is intentionally non-mutating. State-changing logout is
  // POST-only so the global CSRF/origin middleware and rate limit apply.
  router.get('/logout', (_req, res) => res.redirect('/login.html'));

  // ── CSRF token issuance ───────────────────────────────────────────────────────
  // The token lives in the session, so a store that cannot be read cannot mint
  // one. Answering 503 beats a 500 from dereferencing a missing session.
  router.get('/csrf', (req, res, next) => {
    if (isDatabaseUnavailable()) return res.status(503).json(databaseUnavailableBody());
    return createCsrfTokenHandler(process.env)(req, res, next);
  });

  // ── Session check ─────────────────────────────────────────────────────────────
  router.get('/check', (req, res) => {
    if (req.isAuthenticated()) {
      return res.json({ authenticated: true, user: toPublicUser(req.user) });
    }
    // "We cannot read your session" and "you are not signed in" are different
    // answers, and the shell signs out on the second. When the store is
    // unreachable the only honest answer is the first: 503 with a retryable
    // code, which the client keeps the cached identity for.
    if (isDatabaseUnavailable()) {
      return res.status(503).json(databaseUnavailableBody());
    }
    res.json({ authenticated: false });
  });

  // ── Preferences ───────────────────────────────────────────────────────────────
  router.get('/preferences', requireAuth, async (req, res) => {
    try {
      const user = await User.findById(req.user.id);
      res.json({ preferences: user?.preferences || {} });
    } catch (err) {
      console.error('Fetch preferences error:', err);
      res.status(500).json({ error: 'Failed to retrieve preferences.' });
    }
  });

  router.post('/preferences', requireAuth, rateLimits.preferences, validateBody(preferencesSchema), async (req, res) => {
    try {
      const { preferences } = req.body;
      const user = await User.findById(req.user.id);
      if (!user) return res.status(404).json({ error: 'User not found.' });
      user.preferences = { ...(user.preferences || {}), ...preferences };
      user.markModified('preferences');
      await user.save();
      res.json({ success: true, preferences: user.preferences });
    } catch (err) {
      console.error('Save preferences error:', err);
      res.status(500).json({ error: 'Failed to save preferences.' });
    }
  });

  // ── API Keys ──────────────────────────────────────────────────────────────────
  // Status-only seam for UI and provider availability checks. Unlike the
  // legacy `/api-keys` compatibility route below, this response never
  // contains raw user or developer credentials.
  router.get('/api-key-status', requireAuth, async (req, res) => {
    try {
      const user = await User.findById(req.user.id).select('+apiKeys');
      if (!user) return res.status(404).json({ error: 'User not found' });
      const plainUserKeys = apiKeyCrypto.decryptApiKeys(user.apiKeys || {}, apiKeyEncryptionKey);
      const devEnvKeys = user.isDeveloper ? getDevEnvKeys() : {};
      const effectiveApiKeys = buildEffectiveApiKeys(plainUserKeys, devEnvKeys);
      return res.json({ status: buildApiKeyStatusDto(effectiveApiKeys) });
    } catch (err) {
      console.error('Get API-key status error:', err);
      return res.status(500).json({ error: 'Failed to retrieve API-key status.' });
    }
  });

  // Legacy compatibility route. PR-A3: raw key maps (apiKeys, devEnvKeys,
  // effectiveApiKeys) were removed once every browser consumer migrated to
  // `/api-key-status` + the server-owned `/api/providers/*` adapters. The
  // route is retained as a status-only alias so any stale caller still
  // receives the masked DTO and the developer flag — never a credential.
  router.get('/api-keys', requireAuth, async (req, res) => {
    try {
      const user = await User.findById(req.user.id).select('+apiKeys');
      if (!user) return res.status(404).json({ error: 'User not found' });
      const plainUserKeys = apiKeyCrypto.decryptApiKeys(user.apiKeys || {}, apiKeyEncryptionKey);
      const devEnvKeys = user.isDeveloper ? getDevEnvKeys() : {};
      const effectiveApiKeys = buildEffectiveApiKeys(plainUserKeys, devEnvKeys);
      res.json({
        isDeveloper: user.isDeveloper,
        status: buildApiKeyStatusDto(effectiveApiKeys)
      });
    } catch (err) {
      console.error('Get API keys error:', err);
      res.status(500).json({ error: 'Failed to retrieve API keys.' });
    }
  });

  router.post('/api-keys', requireAuth, rateLimits.apiKeys, validateBody(apiKeysSchema), async (req, res) => {
    try {
      const { openweather, nasa, unsplash, openrouteservice, opentripmap, garmin } = req.body;
      const user = await User.findById(req.user.id).select('+apiKeys');
      if (!user) return res.status(404).json({ error: 'User not found' });
      const existingKeys = apiKeyCrypto.decryptApiKeys(user.apiKeys || {}, apiKeyEncryptionKey);
      const submittedKeys = { openweather, nasa, unsplash, openrouteservice, opentripmap, garmin };
      const mergedKeys = { ...existingKeys };
      for (const keyName of Object.keys(submittedKeys)) {
        if (Object.prototype.hasOwnProperty.call(req.body, keyName)) {
          mergedKeys[keyName] = submittedKeys[keyName] || '';
        }
      }
      user.apiKeys = apiKeyCrypto.encryptApiKeys(mergedKeys, apiKeyEncryptionKey);
      user.markModified('apiKeys');
      await user.save();
      const plainUserKeys = apiKeyCrypto.decryptApiKeys(user.apiKeys, apiKeyEncryptionKey);
      const effectiveApiKeys = buildEffectiveApiKeys(
        plainUserKeys,
        user.isDeveloper ? getDevEnvKeys() : {}
      );
      res.json({
        success: true,
        message: 'API keys saved successfully.',
        status: buildApiKeyStatusDto(effectiveApiKeys)
      });
    } catch (err) {
      console.error('Save API keys error:', err);
      res.status(500).json({ error: 'Failed to save API keys.' });
    }
  });

  // ── Google OAuth ──────────────────────────────────────────────────────────────
  router.get('/google', rateLimits.oauth, (req, res, next) => {
    if (!process.env.GOOGLE_AUTH_CLIENT_ID || !process.env.GOOGLE_AUTH_CLIENT_SECRET) {
      return res.status(503).json({ error: 'Google sign-in is not configured.' });
    }
    return passport.authenticate('google', {
      scope: ['profile', 'email'],
      state: createOAuthState(req),
      callbackURL: oauthCallbackUrl(req),
    })(req, res, next);
  });

  router.get('/google/callback', rateLimits.oauth, (req, res, next) => {
    if (!consumeOAuthState(req, req.query && req.query.state)) {
      return res.status(400).type('html').send(authHtml('Authentication failed', '<p>Authentication could not be verified. Please try again.</p><p><a href="/login.html">Go to Login</a></p>'));
    }
    if (!process.env.GOOGLE_AUTH_CLIENT_ID || !process.env.GOOGLE_AUTH_CLIENT_SECRET) {
      return res.status(503).json({ error: 'Google sign-in is not configured.' });
    }
    passport.authenticate('google', { callbackURL: oauthCallbackUrl(req) }, (err, user, info) => {
      if (err) {
        // Name the fault. passport wraps provider failures in an
        // InternalOAuthError whose own `code` is undefined and whose reason
        // lives in `oauthError` — logging `err.code` alone made every failure
        // look identical. See server/auth/oauth-errors.mjs.
        const failure = describeOAuthFailure(err);
        console.error('[AUTH] Google callback failed:', {
          requestId: req.requestId || null,
          code: failure.code || failure.providerError || 'OAUTH_ERROR',
          providerStatus: failure.status,
          retryable: failure.retryable,
          message: err.message || 'provider error',
        });
        // An authorization code is single-use and short-lived: "expired or
        // already used" is a fresh attempt to make, not a server fault, and
        // answering 502 told the user the app was down.
        if (failure.retryable) {
          return res.status(400).type('html').send(authHtml(
            'Google sign-in expired',
            '<p>That sign-in could not be completed — the sign-in link had expired or had already been used. Please start again.</p>'
            + '<p><a href="/login.html">Go to Login</a></p>' + authSupportLine(req)
          ));
        }
        return res.status(502).type('html').send(authHtml(
          'Authentication failed',
          '<p>Authentication failed. Please try again.</p><p><a href="/login.html">Go to Login</a></p>' + authSupportLine(req)
        ));
      }
      if (!user) {
        // A refused link is a DECISION, not a crash: say why (Google did not
        // verify the address, the email belongs to another Google account, …)
        // instead of bouncing to a login form that would only repeat it.
        const reason = (info && info.message)
          ? String(info.message)
          : 'Google sign-in could not be completed. Please try again.';
        return res.status(403).type('html').send(authHtml(
          'Google sign-in could not continue',
          '<p>' + escHtmlText(reason) + '</p><p><a href="/login.html">Go to Login</a></p>'
        ));
      }
      req.logIn(user, (err) => {
        if (err) {
          console.error('Login error:', err);
          return res.status(500).type('html').send(authHtml('Login failed', '<p>Login failed. Please try again.</p><p><a href="/login.html">Go to Login</a></p>'));
        }
        return res.redirect(safeRedirectTarget(user && user._welcomeNewAccount ? '/?welcome=1' : '/', '/'));
      });
    })(req, res, next);
  });

  // ── Email Verification ────────────────────────────────────────────────────────
  // Email links are GET by design; they are token-authenticated and
  // deliberately exempt from CSRF, but remain IP-rate-limited and consume
  // the token exactly once in authService.verifyEmail().
  router.get('/verify-email/:token', rateLimits.verifyEmail, async (req, res) => {
    try {
      await authService.verifyEmail(req.params.token);
      res.type('html').send(authHtml('Email Verified', '<p>Your email has been successfully verified. You can now <a href="/login.html?verified=1">sign in</a>.</p>'));
    } catch (err) {
      if (err.status === 400) {
        return res.status(400).type('html').send(authHtml('Email Verification Failed', '<p>Token is invalid or has expired.</p><p><a href="/login.html">Go to Login</a></p>'));
      }
      console.error('Email verification error:', err);
      res.status(500).type('html').send(authHtml('Error', '<p>An internal error occurred.</p>'));
    }
  });

  // ── Forgot Password ───────────────────────────────────────────────────────────
  router.post('/forgot-password', rateLimits.forgotPassword, validateBody(forgotPasswordSchema), async (req, res) => {
    try {
      const result = await authService.forgotPassword(req);
      res.json(result);
    } catch (err) {
      console.error('Forgot password error:', err);
      res.status(500).json({ error: 'An internal error occurred.' });
    }
  });

  // ── Reset Password ────────────────────────────────────────────────────────────
  router.post('/reset-password', rateLimits.resetPassword, validateBody(resetPasswordSchema), async (req, res) => {
    try {
      const result = await authService.resetPassword(req);
      res.json(result);
    } catch (err) {
      if (err.status === 400) return res.status(400).json({ error: err.message });
      res.status(500).json({ error: 'An internal error occurred.' });
    }
  });

  // ── Change Password ───────────────────────────────────────────────────────────
  router.post('/change-password', requireAuth, rateLimits.changePassword, validateBody(changePasswordSchema), async (req, res) => {
    try {
      const result = await authService.changePassword(req);
      // Re-stamp this session with the epoch the change just minted. Without
      // it the deserializer sees a session older than the last password change
      // and signs the user out of the browser they just used — while every
      // other session is invalidated, which is the point of the epoch.
      if (req.session && req.session.passport && typeof result.sessionEpoch === 'number') {
        req.session.passport.user = { id: String(req.user._id), epoch: result.sessionEpoch };
      }
      res.json(result);
    } catch (err) {
      if (err.status && err.status < 500) return res.status(err.status).json({ error: err.message });
      console.error('Change password error:', err);
      res.status(500).json({ error: 'An internal error occurred.' });
    }
  });

  // ── Profile (single name) ─────────────────────────────────────────────────────
  router.post('/profile', requireAuth, rateLimits.profile, validateBody(updateProfileSchema), async (req, res) => {
    try {
      const { user } = await authService.updateProfile(req);
      res.json({ success: true, user: toPublicUser(user) });
    } catch (err) {
      if (err.status && err.status < 500) return res.status(err.status).json({ error: err.message });
      console.error('Profile update error:', err);
      res.status(500).json({ error: 'An internal error occurred.' });
    }
  });

  // ── Delete Account ────────────────────────────────────────────────────────────
  router.post('/delete-account', requireAuth, rateLimits.deleteAccount, validateBody(deleteAccountSchema), async (req, res) => {
    try {
      const { deletion, hadErrors, pending } = await authService.deleteAccount(req);

      const clearAuthSession = (status, body) => {
        const clearCookie = () => {
          try { res.clearCookie('tripdialed.sid', getSessionClearCookieOptions(process.env)); } catch (_) {}
          return res.status(status).json(body);
        };
        if (req.session && typeof req.session.destroy === 'function') {
          req.session.destroy((sessionError) => {
            if (sessionError) {
              // Data is already deleted; still clear the browser cookie.
              clearCookie();
              return;
            }
            clearCookie();
          });
          return;
        }
        clearCookie();
      };

      req.logout((err) => {
        if (err) {
          // The account data is already deleted; force-clear the cookie so
          // the browser does not keep an orphaned auth session.
          try { res.clearCookie('tripdialed.sid', getSessionClearCookieOptions(process.env)); } catch (_) {}
          return res.status(500).json({ error: 'Failed to clear session.' });
        }
        if (hadErrors || pending.length > 0) {
          return clearAuthSession(500, {
            success: false,
            message: 'Account deletion is incomplete. Please contact support or retry.',
            pending,
            deletion: {
              collections: deletion.collections,
              sessions: deletion.sessions,
              users: deletion.users,
            },
          });
        }
        return clearAuthSession(200, {
          success: true,
          message: 'Account deleted.',
          deletion: {
            collections: deletion.collections,
            sessions: deletion.sessions,
          },
        });
      });
    } catch (err) {
      if (err.status === 500 && err.deletionInfo) {
        console.error(`[DELETE-ACCOUNT] user document not removed:`, err.deletionInfo);
        return res.status(500).json({
          success: false,
          message: err.message,
          deletion: {
            collections: err.deletionInfo.collections,
            sessions: err.deletionInfo.sessions,
            users: err.deletionInfo.users,
          },
        });
      }
      if (err.status && err.status < 500) return res.status(err.status).json({ error: err.message });
      console.error('Delete account error:', err);
      res.status(500).json({ error: 'An internal error occurred.' });
    }
  });

  // ── Resend Verification ───────────────────────────────────────────────────────
  router.post('/resend-verification', rateLimits.resendVerification, validateBody(resendVerificationSchema), async (req, res) => {
    try {
      const result = await authService.resendVerification(req);
      res.json(result);
    } catch (err) {
      if (err && err.code === 'EMAIL_NOT_CONFIGURED') {
        logOperationalEvent({
          event: 'resend_verification_email_unconfigured',
          level: 'error',
          code: 'EMAIL_NOT_CONFIGURED',
        });
        return res.status(503).json({
          error: 'Email delivery is not configured on this server. Please contact support.',
          code: 'EMAIL_NOT_CONFIGURED',
        });
      }
      console.error('Resend verification error:', err);
      res.status(500).json({ error: 'An internal error occurred.' });
    }
  });

  // ── Factory Reset ─────────────────────────────────────────────────────────────
  router.post('/reset', requireAuth, rateLimits.factoryReset, async (req, res) => {
    try {
      const userIdStr = req.user._id.toString();
      // Do not log email or user identifiers; the operational logger owns
      // redaction and keeps reset events useful without exposing PII.
      logOperationalEvent({
        event: 'factory_reset_started',
        requestId: req.requestId,
        data: { operation: 'factory_reset' },
      });

      const deletion = await deleteUserData(db, userIdStr, { deleteUserDoc: false });
      const remaining = await verifyUserDataDeleted(db, userIdStr);
      const hadErrors = Object.values(deletion.collections).some((v) => v && typeof v === 'object' && v.error);
      const pending = Object.keys(remaining);

      req.logout((err) => {
        if (err) {
          console.error('Logout error during reset:', err);
          return res.status(500).json({ error: 'Failed to logout after reset' });
        }
        req.session.destroy(() => {
          if (hadErrors || pending.length > 0) {
            return res.status(500).json({
              success: false,
              message: 'Factory reset is incomplete. Some user data could not be removed.',
              pending,
              deletion: deletion.collections,
            });
          }
          res.json({
            success: true,
            message: 'All user data has been reset.',
            deletion: deletion.collections,
          });
        });
      });
    } catch (error) {
      console.error('Error during factory reset:', error);
      res.status(500).json({ error: 'Internal server error during factory reset' });
    }
  });

  return router;
}

