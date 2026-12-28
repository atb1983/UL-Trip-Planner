/**
 * server/auth/auth.service.mjs
 * Business logic for authentication: registration, email verification,
 * password lifecycle, and account deletion. Route handlers are thin;
 * all policy lives here.
 */
import mongoose from 'mongoose';
import bcrypt from 'bcrypt';
import crypto from 'crypto';
import { emailMatch, normalizeEmail, normalizeUsername } from './identity.mjs';
import { MIN_PASSWORD_LENGTH, PASSWORD_HASH_COST } from './password-policy.mjs';

export function createAuthService({ emailService, getBaseUrl, deleteUserData, verifyUserDataDeleted, externalFetch, toPublicUser, db, apiKeyCrypto, apiKeyEncryptionKey }) {
  const User = mongoose.model('User');

  // NASA's public DEMO_KEY (published in api.nasa.gov docs — not a user
  // secret) is the out-of-the-box Celestial Outlook fallback: the astro
  // service resolves `key || 'DEMO_KEY'` server-side when a user has no
  // key. Pre-seeding every NEW account with it makes the API Keys panel
  // show the key as configured (masked) instead of "Missing", and flips
  // the keyMissing signal off so the plugin actively fetches. Encrypt it
  // through the same api-key-crypto seam the POST /api/auth/api-keys
  // storage path uses; when the seam is absent (test harness / dev
  // without API_KEY_ENCRYPTION_KEY) the legacy plaintext shape is stored,
  // which decryptApiKeys passes through transparently.
  function defaultApiKeys() {
    if (apiKeyCrypto && typeof apiKeyCrypto.encryptApiKeys === 'function') {
      return apiKeyCrypto.encryptApiKeys({ nasa: 'DEMO_KEY' }, apiKeyEncryptionKey);
    }
    return { nasa: 'DEMO_KEY' };
  }

  /**
   * Verify a Cloudflare Turnstile token against canonical siteverify.
   *
   * Requires success === true, the expected widget action, and a hostname from
   * TURNSTILE_HOSTNAMES. Production fails closed when the allowlist is empty;
   * local development also accepts the loopback hosts (localhost, 127.0.0.1,
   * ::1) so the form works on a dev server.
   */
  async function verifyTurnstileToken(req, expectedAction) {
    const secret = (process.env.TURNSTILE_SECRET_KEY || '').trim();
    if (!secret) {
      if (process.env.NODE_ENV === 'production') {
        console.error('[Turnstile] TURNSTILE_SECRET_KEY is not set in production — captcha is DISABLED.');
        return { ok: false, error: 'Captcha is not configured on the server. Please contact the site administrator.' };
      }
      console.warn('[Turnstile] TURNSTILE_SECRET_KEY not set — captcha verification skipped (dev only).');
      return { ok: true, skipped: true };
    }

    const token = req.body && req.body.captchaToken;
    if (typeof token !== 'string' || token.length === 0 || token.length > 2048) {
      return { ok: false, error: 'Captcha token is required. Please complete the human verification check.' };
    }

    if (process.env.NODE_ENV !== 'production' && token.startsWith('XXXX.')) {
      return { ok: true, skipped: true };
    }

    if (typeof expectedAction !== 'string' || !/^[A-Za-z0-9_-]{1,32}$/.test(expectedAction)) {
      console.error('[Turnstile] Expected action is missing or invalid.');
      return { ok: false, error: 'Captcha verification could not be completed. Please try again.' };
    }

    const production = process.env.NODE_ENV === 'production';
    const configuredHostnames = String(process.env.TURNSTILE_HOSTNAMES || '')
      .split(',')
      .map((hostname) => hostname.trim().toLowerCase())
      .filter(Boolean);
    const expectedHostnames = new Set(configuredHostnames);
    if (!production) {
      expectedHostnames.add('localhost');
      expectedHostnames.add('127.0.0.1');
      expectedHostnames.add('::1');
    }
    if (expectedHostnames.size === 0) {
      console.error('[Turnstile] TURNSTILE_HOSTNAMES is empty — refusing to verify.');
      return { ok: false, error: 'Captcha is not configured on the server. Please contact the site administrator.' };
    }

    try {
      const remoteIp = (req.headers['cf-connecting-ip'] || req.ip || req.connection?.remoteAddress || '').toString();
      const formBody = new URLSearchParams();
      formBody.append('secret', secret);
      formBody.append('response', token);
      if (remoteIp) formBody.append('remoteip', remoteIp);

      const verifyRes = await externalFetch(
        'https://challenges.cloudflare.com/turnstile/v0/siteverify',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: formBody.toString(),
          timeoutMs: 10000
        }
      );
      if (!verifyRes || !verifyRes.ok) {
        throw new Error('siteverify HTTP ' + ((verifyRes && verifyRes.status) || 'error'));
      }
      const verifyData = await verifyRes.json();
      const hostname = typeof verifyData.hostname === 'string' ? verifyData.hostname.toLowerCase() : '';
      if (!verifyData.success || verifyData.action !== expectedAction || !expectedHostnames.has(hostname)) {
        console.warn('[Turnstile] Verification failed:', (verifyData['error-codes'] || ['action-or-hostname-mismatch']).join(','));
        return { ok: false, error: 'Captcha verification failed. Please try again.' };
      }
      return { ok: true };
    } catch (err) {
      console.error('[Turnstile] siteverify request failed:', err.message);
      return { ok: false, error: 'Captcha verification could not be completed. Please try again.' };
    }
  }

  /** Register a new local user. Returns { user } or throws. */
  async function register(req) {
    const captchaCheck = await verifyTurnstileToken(req, 'register');
    if (!captchaCheck.ok) throw Object.assign(new Error(captchaCheck.error), { status: 400 });

    const { password } = req.body;
    // ONE spelling per identity. Emails are matched (and stored) lowercased, and
    // names without surrounding whitespace, so a second attempt cannot slip past
    // the uniqueness check because the user typed `Sam@…` after `sam@…` (the
    // unique index then rejected the save with a raw 11000, which the route
    // reported as "Registration failed").
    const email = normalizeEmail(req.body.email);
    const username = normalizeUsername(req.body.username);
    if (!username || !email || !password) {
      throw Object.assign(new Error('Username, email, and password are required'), { status: 400 });
    }
    if (password.length < MIN_PASSWORD_LENGTH) {
      throw Object.assign(
        new Error(`Password must be at least ${MIN_PASSWORD_LENGTH} characters`),
        { status: 400 }
      );
    }

    // The two collisions are DIFFERENT problems with different fixes, and the
    // old answer — "Unable to create an account with those details. Please
    // try again." — named neither. A user whose email already exists was told
    // to retry a registration that could never succeed, with no sign-in or
    // reset route named (user report from production: that exact message,
    // repeatedly). Registration already reveals that ONE of the two is taken;
    // saying WHICH one does not widen that, and it is the only answer the user
    // can act on.
    const existingEmail = await User.findOne(emailMatch(email));
    if (existingEmail) {
      throw Object.assign(
        new Error('An account with this email already exists. Sign in, or use Forgot password to reset it.'),
        { status: 409, code: 'EMAIL_TAKEN' }
      );
    }
    const existingName = await User.findOne({ username });
    if (existingName) {
      throw Object.assign(
        new Error('That name is already in use. Please pick another.'),
        { status: 400, code: 'USERNAME_TAKEN' }
      );
    }

    const hashedPassword = await bcrypt.hash(password, PASSWORD_HASH_COST);
    const newUser = new User({ username, email, password: hashedPassword, authType: 'local', displayName: username });
    newUser.apiKeys = defaultApiKeys();

    const verifyToken = crypto.randomBytes(32).toString('hex');
    newUser.emailVerifyToken = crypto.createHash('sha256').update(verifyToken).digest('hex');
    newUser.emailVerifyExpires = Date.now() + 3600000 * 24; // 24 hours

    const verifyUrl = `${getBaseUrl(req)}/api/auth/verify-email/${verifyToken}`;


    // The pre-checks above can still race a second submit (or another tab):
    // the unique index is the real gate, so its 11000 gets the same actionable
    // answer instead of a generic 500. `keyPattern` says which field won.
    try {
      await newUser.save();
    } catch (err) {
      if (err && err.code === 11000) {
        const emailClash = !!(err.keyPattern && err.keyPattern.email);
        throw Object.assign(
          new Error(emailClash
            ? 'An account with this email already exists. Sign in, or use Forgot password to reset it.'
            : 'That name is already in use. Please pick another.'),
          { status: emailClash ? 409 : 400 }
        );
      }
      throw err;
    }
    // The account is durable BEFORE the email is attempted. Sending first
    // meant a mail outage threw here, so the route answered a bare
    // "Registration failed" with no account created and nothing in the log
    // naming the real cause (production report, 2026-11). A failed send is
    // now reported to the caller, not fatal to the registration.
    let verificationEmailSent = true;
    try {
      await emailService.send({
        to: newUser.email,
        subject: 'Trip Dialed - Verify Your Email',
        html: `<h2>Welcome!</h2><p>Please click the link to verify your email: <a href="${verifyUrl}">Verify Email</a></p>`,
        text: 'Welcome to Trip Dialed! Verify your email by opening this link (valid for 24 hours): ' + verifyUrl
      });
    } catch (err) {
      verificationEmailSent = false;
      console.error('[AUTH] Verification email could not be sent:', {
        code: (err && (err.code || err.name)) || 'EMAIL_SEND_FAILED',
        message: (err && err.message) ? String(err.message).slice(0, 200) : 'unknown error',
      });
    }
    return { user: newUser, verificationEmailSent };
  }

  /** Verify an email token. Returns { verified: true } or throws. */
  async function verifyEmail(token) {
    const hashedToken = crypto.createHash('sha256').update(token).digest('hex');
    const user = await User.findOne({
      emailVerifyToken: hashedToken,
      emailVerifyExpires: { $gt: Date.now() }
    });

    if (!user) {
      throw Object.assign(new Error('Token is invalid or has expired.'), { status: 400 });
    }

    user.isEmailVerified = true;
    user.emailVerifyToken = undefined;
    user.emailVerifyExpires = undefined;
    await user.save();
    return { verified: true };
  }

  /** Send a password reset email. Always responds success to prevent enumeration. */
  async function forgotPassword(req) {
    const email = normalizeEmail(req.body.email);
    const user = await User.findOne({ ...emailMatch(email), authType: 'local' });

    if (user) {
      const resetToken = crypto.randomBytes(32).toString('hex');
      user.passwordResetToken = crypto.createHash('sha256').update(resetToken).digest('hex');
      user.passwordResetExpires = Date.now() + 3600000; // 1 hour
      await user.save();

      const resetUrl = `${getBaseUrl(req)}/reset-password.html?token=${resetToken}`;
      await emailService.send({
        to: user.email,
        subject: 'Trip Dialed - Password Reset',
        html: `<h2>Password Reset Request</h2><p>Click the link to reset your password: <a href="${resetUrl}">Reset Password</a></p><p>This link expires in 1 hour.</p>`,
        text: 'A password reset was requested for your Trip Dialed account. Open this link to choose a new password (valid for 1 hour): ' + resetUrl
      });
    }

    return { success: true, message: 'If an account with that email exists, a password reset link has been sent.' };
  }

  /** Reset a password using a token. Returns { success } or throws. */
  async function resetPassword(req) {
    const { token, password } = req.body;
    const hashedToken = crypto.createHash('sha256').update(token).digest('hex');
    const user = await User.findOne({
      passwordResetToken: hashedToken,
      passwordResetExpires: { $gt: Date.now() }
    }).select('+password');

    if (!user) {
      throw Object.assign(new Error('Password reset token is invalid or has expired.'), { status: 400 });
    }

    user.password = await bcrypt.hash(password, PASSWORD_HASH_COST);
    user.passwordResetToken = undefined;
    user.passwordResetExpires = undefined;
    // Burn every session issued before this reset. A reset is usually the
    // answer to "someone else has my account", so leaving the attacker's
    // session valid would defeat the point of taking the action.
    user.sessionEpoch = (Number(user.sessionEpoch) || 0) + 1;
    await user.save();
    return { success: true, message: 'Password has been reset successfully.' };
  }

  /** Change an authenticated user's password. Returns { success } or throws. */
  async function changePassword(req) {
    const { oldPassword, newPassword } = req.body;
    if (!oldPassword || !newPassword) {
      throw Object.assign(new Error('Old password and new password are required.'), { status: 400 });
    }
    if (newPassword.length < MIN_PASSWORD_LENGTH) {
      throw Object.assign(
        new Error(`New password must be at least ${MIN_PASSWORD_LENGTH} characters`),
        { status: 400 }
      );
    }
    const user = await User.findById(req.user.id).select('+password');
    if (!user) throw Object.assign(new Error('User not found.'), { status: 404 });

    if (user.password) {
      const isMatch = await bcrypt.compare(oldPassword, user.password);
      if (!isMatch) throw Object.assign(new Error('Incorrect current password.'), { status: 400 });
    }
    user.password = await bcrypt.hash(newPassword, PASSWORD_HASH_COST);
    // Same invalidation as a reset. `sessionEpoch` is returned so the route can
    // re-stamp the session that made the change and keep THIS browser signed in
    // — every other session fails the check on its next request.
    user.sessionEpoch = (Number(user.sessionEpoch) || 0) + 1;
    await user.save();
    return { success: true, message: 'Password changed successfully.', sessionEpoch: user.sessionEpoch };
  }

  /** Update the user's profile name — the single name concept (user request:
   *  no username + profile name duality). The name is written to BOTH
   *  displayName (what every surface renders) and username (the stable unique
   *  handle the register flow seeds) so they can never drift apart. The new
   *  name must not collide with another account's username (the unique index
   *  would reject it server-side; a pre-check turns that into a clean 400). */
  async function updateProfile(req) {
    const name = String(req.body && req.body.name ? req.body.name : '').trim();
    if (!name) throw Object.assign(new Error('Name is required'), { status: 400 });
    if (name.length > 80) throw Object.assign(new Error('Name is too long'), { status: 400 });
    const user = await User.findById(req.user.id);
    if (!user) throw Object.assign(new Error('User not found.'), { status: 404 });
    const clash = await User.findOne({ username: name, _id: { $ne: req.user.id } });
    if (clash) {
      throw Object.assign(new Error('That name is already in use. Please pick another.'), { status: 400 });
    }
    user.displayName = name;
    user.username = name;
    await user.save();
    return { user };
  }

  /** Delete a user's account. Returns deletion summary or throws. */
  async function deleteAccount(req) {
    const { password } = req.body;
    if (!password) {
      throw Object.assign(new Error('Password is required to delete your account.'), { status: 400 });
    }
    const user = await User.findById(req.user.id).select('+password');
    if (!user) throw Object.assign(new Error('User not found.'), { status: 404 });

    if (user.password) {
      const isMatch = await bcrypt.compare(password, user.password);
      if (!isMatch) throw Object.assign(new Error('Incorrect password.'), { status: 400 });
    }

    const userId = req.user._id.toString();
    const deletion = await deleteUserData(db, userId, { deleteUserDoc: true });
    const remaining = await verifyUserDataDeleted(db, userId);

    if (typeof deletion.users !== 'number' || deletion.users < 1) {
      const err = Object.assign(
        new Error('Account deletion is incomplete. Please contact support or retry.'),
        { status: 500, deletionInfo: deletion }
      );
      throw err;
    }

    const hadErrors = Object.values(deletion.collections).some((v) => v && typeof v === 'object' && v.error);
    const pending = Object.keys(remaining);

    return { deletion, hadErrors, pending };
  }

  /** Resend a verification email. Always responds success to prevent enumeration. */
  async function resendVerification(req) {
    let user;

    if (req.isAuthenticated && req.isAuthenticated() && req.user) {
      user = await User.findById(req.user.id);
    } else if (req.body && req.body.email) {
      // Same identity spelling as registration and login: the stored email is
      // trimmed and lowercased, so a mixed-case resend would otherwise find no
      // account and silently answer success without sending anything.
      user = await User.findOne({
        ...emailMatch(req.body.email),
        authType: 'local'
      });
    }

    if (!user || user.isEmailVerified) {
      return { success: true, message: 'If your email exists and is unverified, a new link has been sent.' };
    }

    const verifyToken = crypto.randomBytes(32).toString('hex');
    user.emailVerifyToken = crypto.createHash('sha256').update(verifyToken).digest('hex');
    user.emailVerifyExpires = Date.now() + 3600000 * 24; // 24 hours

    const verifyUrl = `${getBaseUrl(req)}/api/auth/verify-email/${verifyToken}`;
    await emailService.send({
      to: user.email,
      subject: 'Trip Dialed - Verify Your Email',
      html: `<h2>Welcome!</h2><p>Please click the link to verify your email: <a href="${verifyUrl}">Verify Email</a></p>`,
      text: 'Welcome to Trip Dialed! Verify your email by opening this link (valid for 24 hours): ' + verifyUrl
    });

    await user.save();
    return { success: true, message: 'A new verification email has been sent.' };
  }

  return {
    verifyTurnstileToken,
    register,
    verifyEmail,
    forgotPassword,
    resetPassword,
    changePassword,
    updateProfile,
    deleteAccount,
    resendVerification,
  };
}
