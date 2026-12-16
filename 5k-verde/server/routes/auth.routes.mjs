import express from 'express';
import bcrypt from 'bcrypt';
import { registerSchema, loginSchema, runnerIdSchema } from '../schemas/auth.schemas.mjs';
import { createSimpleRateLimit } from '../middleware/rate-limit.mjs';
import { verifyTurnstileToken } from '../services/turnstile.service.mjs';
import { profileUpdateSchema, passwordChangeSchema, forgotPasswordSchema, resetPasswordSchema } from '../schemas/profile.schemas.mjs';
import {
  signUserToken,
  verifyUserToken,
  cookieOptions,
  publicUser,
  registerUser,
  authenticateUser,
  getUserByRunnerId,
  createPasswordResetToken,
  resetPasswordWithToken,
} from '../services/auth.service.mjs';
import { FiveKVerdeUser } from '../models/FiveKVerdeUser.mjs';

const COOKIE = '5kverde_session';

function getCookie(req, name) {
  const header = String(req.headers?.cookie || '');
  for (const part of header.split(';')) {
    const [k, ...rest] = part.trim().split('=');
    if (k === name) return decodeURIComponent(rest.join('='));
  }
  return '';
}

function requireUser(req, res, next) {
  const token = getCookie(req, COOKIE);
  const payload = verifyUserToken(token, process.env);
  if (!payload?.sub) return res.status(401).json({ ok: false, error: 'UNAUTHORIZED' });
  req.fivekUser = payload;
  return next();
}

export function createAuthRoutes(deps = {}) {
  const router = express.Router();
  const env = deps.env || process.env;
  const authLimit = createSimpleRateLimit({ windowMs: 60_000, max: 20, keyPrefix: '5kv-auth' });
  const forgotLimit = createSimpleRateLimit({ windowMs: 15 * 60_000, max: 10, keyPrefix: '5kv-forgot' });

  router.get('/auth/check-id/:runnerId', authLimit, async (req, res) => {
    const parsed = runnerIdSchema.safeParse(req.params.runnerId);
    if (!parsed.success) return res.status(400).json({ ok: false, error: 'INVALID_RUNNER_ID' });
    const normalized = parsed.data.toLowerCase();
    const exists = await FiveKVerdeUser.findOne({ normalizedRunnerId: normalized }).lean();
    if (!exists) return res.json({ ok: true, available: true, suggestions: [] });
    const base = parsed.data;
    const suggestions = [`${base}5k`, `${base}_verde`, `${base}26`].slice(0, 3);
    return res.json({ ok: true, available: false, suggestions });
  });

  router.post('/auth/register', authLimit, async (req, res) => {
    const parsed = registerSchema.safeParse(req.body || {});
    if (!parsed.success) return res.status(400).json({ ok: false, error: 'INVALID_BODY' });
    const turnstile = await verifyTurnstileToken({ token: req.body?.turnstileToken, remoteIp: req.ip, env });
    if (!turnstile.ok) return res.status(400).json({ ok: false, error: 'TURNSTILE_FAILED' });
    try {
      const user = await registerUser(parsed.data);
      const token = signUserToken({ sub: user.normalizedRunnerId, runnerId: user.runnerId, exp: Date.now() + (1000 * 60 * 60 * 24 * 30) }, env);
      res.cookie(COOKIE, token, cookieOptions(env));
      return res.status(201).json({ ok: true, user: publicUser(user) });
    } catch (err) {
      if (err?.code === 'RUNNER_ID_TAKEN') return res.status(409).json({ ok: false, error: 'RUNNER_ID_TAKEN' });
      if (String(err?.message) === 'JWT_SECRET_MISSING') return res.status(500).json({ ok: false, error: 'AUTH_CONFIG_ERROR' });
      return res.status(500).json({ ok: false, error: 'REGISTER_FAILED' });
    }
  });

  router.post('/auth/login', authLimit, async (req, res) => {
    const parsed = loginSchema.safeParse(req.body || {});
    if (!parsed.success) return res.status(400).json({ ok: false, error: 'INVALID_BODY' });
    try {
      const user = await authenticateUser(parsed.data);
      if (!user) return res.status(401).json({ ok: false, error: 'INVALID_CREDENTIALS' });
      const token = signUserToken({ sub: user.normalizedRunnerId, runnerId: user.runnerId, exp: Date.now() + (1000 * 60 * 60 * 24 * 30) }, env);
      res.cookie(COOKIE, token, cookieOptions(env));
      return res.json({ ok: true, user: publicUser(user) });
    } catch (err) {
      if (String(err?.message) === 'JWT_SECRET_MISSING') return res.status(500).json({ ok: false, error: 'AUTH_CONFIG_ERROR' });
      return res.status(500).json({ ok: false, error: 'LOGIN_FAILED' });
    }
  });

  router.post('/auth/logout', (_req, res) => {
    res.clearCookie(COOKIE, { path: '/' });
    res.json({ ok: true });
  });

  router.post('/auth/forgot-password', forgotLimit, async (req, res) => {
    const parsed = forgotPasswordSchema.safeParse(req.body || {});
    // Generic response to avoid account enumeration.
    if (!parsed.success) return res.status(200).json({ ok: true });
    const turnstile = await verifyTurnstileToken({ token: req.body?.turnstileToken, remoteIp: req.ip, env });
    if (!turnstile.ok) return res.status(200).json({ ok: true });
    try {
      const result = await createPasswordResetToken(parsed.data);
      if (result?.token && typeof deps.sendPasswordResetEmail === 'function') {
        await deps.sendPasswordResetEmail({
          to: result.user.email,
          runnerId: result.user.runnerId,
          token: result.token,
        });
      }
    } catch {
      // swallow - generic response
    }
    return res.status(200).json({ ok: true });
  });

  router.post('/auth/reset-password', forgotLimit, async (req, res) => {
    const parsed = resetPasswordSchema.safeParse(req.body || {});
    if (!parsed.success) return res.status(400).json({ ok: false, error: 'INVALID_BODY' });
    try {
      const user = await resetPasswordWithToken(parsed.data);
      if (!user) return res.status(400).json({ ok: false, error: 'INVALID_OR_EXPIRED_TOKEN' });
      return res.json({ ok: true });
    } catch {
      return res.status(500).json({ ok: false, error: 'RESET_FAILED' });
    }
  });

  router.get('/me', requireUser, async (req, res) => {
    const user = await getUserByRunnerId(req.fivekUser.sub);
    if (!user) return res.status(404).json({ ok: false, error: 'NOT_FOUND' });
    res.json({ ok: true, user: publicUser(user) });
  });

  router.put('/me', requireUser, async (req, res) => {
    const parsed = profileUpdateSchema.safeParse(req.body || {});
    if (!parsed.success) return res.status(400).json({ ok: false, error: 'INVALID_BODY' });
    const update = { ...parsed.data };
    if (update.email === undefined) delete update.email;
    const user = await FiveKVerdeUser.findOneAndUpdate(
      { normalizedRunnerId: String(req.fivekUser.sub).toLowerCase() },
      { $set: update },
      { new: true }
    ).lean();
    if (!user) return res.status(404).json({ ok: false, error: 'NOT_FOUND' });
    res.json({ ok: true, user: publicUser(user) });
  });

  router.put('/me/password', requireUser, async (req, res) => {
    const parsed = passwordChangeSchema.safeParse(req.body || {});
    if (!parsed.success) return res.status(400).json({ ok: false, error: 'INVALID_BODY' });
    const user = await FiveKVerdeUser.findOne({ normalizedRunnerId: String(req.fivekUser.sub).toLowerCase() }).select('+passwordHash');
    if (!user) return res.status(404).json({ ok: false, error: 'NOT_FOUND' });
    const ok = await bcrypt.compare(String(parsed.data.currentPassword), String(user.passwordHash || ''));
    if (!ok) return res.status(401).json({ ok: false, error: 'INVALID_CREDENTIALS' });
    user.passwordHash = await bcrypt.hash(String(parsed.data.newPassword), 12);
    await user.save();
    res.json({ ok: true });
  });

  return router;
}
