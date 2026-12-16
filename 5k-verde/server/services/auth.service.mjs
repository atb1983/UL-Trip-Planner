import crypto from 'node:crypto';
import bcrypt from 'bcrypt';
import { FiveKVerdeUser } from '../models/FiveKVerdeUser.mjs';

function b64url(input) { return Buffer.from(input).toString('base64url'); }
function unb64url(input) { return Buffer.from(String(input), 'base64url').toString('utf8'); }
function secret(env) { return String(env.FIVEK_VERDE_JWT_SECRET || '').trim(); }

export function signUserToken(payload, env) {
  const key = secret(env);
  if (!key) throw new Error('JWT_SECRET_MISSING');
  const body = b64url(JSON.stringify(payload));
  const sig = crypto.createHmac('sha256', key).update(body).digest('base64url');
  return `${body}.${sig}`;
}

export function verifyUserToken(token, env) {
  const key = secret(env);
  if (!key) return null;
  const [body, sig] = String(token || '').split('.');
  if (!body || !sig) return null;
  const expected = crypto.createHmac('sha256', key).update(body).digest('base64url');
  const a = Buffer.from(sig); const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const payload = JSON.parse(unb64url(body));
    if (!payload?.sub) return null;
    if (payload.exp && Date.now() > Number(payload.exp)) return null;
    return payload;
  } catch { return null; }
}

export function isTokenValidForUser(payload, user) {
  if (!payload || !user) return false;
  const sub = String(payload.sub || '').toLowerCase();
  const norm = String(user.normalizedRunnerId || '').toLowerCase();
  if (!sub || sub !== norm) return false;
  return Number(payload.sv || 0) === Number(user.sessionVersion || 0);
}

export function cookieOptions(env) {
  const isProd = String(env.NODE_ENV || '') === 'production';
  return { httpOnly: true, sameSite: 'lax', secure: isProd, path: '/', maxAge: 1000 * 60 * 60 * 24 * 30 };
}

export function publicUser(u) {
  if (!u) return null;
  const fullName = [u.firstName, u.lastName].filter(Boolean).join(' ').trim();
  return {
    runnerId: u.runnerId,
    firstName: u.firstName || '',
    lastName: u.lastName || '',
    displayName: (u.showFullName && fullName) ? fullName : `@${u.runnerId}`,
    showFullName: !!u.showFullName,
    email: u.email || null,
    club: u.club || '',
    gender: u.gender || '',
    birthYear: u.birthYear ?? null,
    totalRuns: u.totalRuns || 0,
    pbSeconds: u.pbSeconds ?? null,
  };
}

export async function registerUser({ runnerId, password }) {
  const normalizedRunnerId = String(runnerId).trim().toLowerCase();
  const exists = await FiveKVerdeUser.findOne({ normalizedRunnerId }).lean();
  if (exists) { const err = new Error('RUNNER_ID_TAKEN'); err.code = 'RUNNER_ID_TAKEN'; throw err; }
  const passwordHash = await bcrypt.hash(String(password), 12);
  const user = await FiveKVerdeUser.create({ runnerId: String(runnerId).trim(), normalizedRunnerId, passwordHash });
  return user.toObject();
}

export async function authenticateUser({ runnerId, password }) {
  const normalizedRunnerId = String(runnerId).trim().toLowerCase();
  const user = await FiveKVerdeUser.findOne({ normalizedRunnerId }).select('+passwordHash');
  if (!user) return null;
  const ok = await bcrypt.compare(String(password), String(user.passwordHash || ''));
  if (!ok) return null;
  return user.toObject();
}

export async function getUserByRunnerId(runnerId) {
  const normalizedRunnerId = String(runnerId || '').trim().toLowerCase();
  return FiveKVerdeUser.findOne({ normalizedRunnerId }).lean();
}

function sha256(value) {
  return crypto.createHash('sha256').update(String(value)).digest('hex');
}

export async function createPasswordResetToken({ runnerId, email, identifier }) {
  const id = String(identifier || '').trim();
  const normalizedRunnerId = String(runnerId || id || '').trim().toLowerCase();
  const normalizedEmail = String(email || (id.includes('@') ? id : '') || '').trim().toLowerCase();
  const or = [];
  if (normalizedRunnerId) or.push({ normalizedRunnerId });
  if (normalizedEmail) or.push({ email: normalizedEmail });
  if (!or.length) return null;
  // Only issue a reset when we can match a concrete account with an email.
  const user = await FiveKVerdeUser.findOne({ $or: or, email: { $type: 'string', $ne: '' } }).select('+resetPasswordTokenHash +resetPasswordExpiresAt');
  if (!user) return null;
  // If identifier was an email, require exact email match to the found account.
  if (normalizedEmail && String(user.email || '').toLowerCase() !== normalizedEmail) return null;
  const rawToken = crypto.randomBytes(32).toString('hex');
  user.resetPasswordTokenHash = sha256(rawToken);
  user.resetPasswordExpiresAt = new Date(Date.now() + 1000 * 60 * 60); // 1h
  await user.save();
  return { token: rawToken, user: user.toObject() };
}

export async function resetPasswordWithToken({ token, newPassword }) {
  const tokenHash = sha256(String(token || ''));
  const user = await FiveKVerdeUser.findOne({
    resetPasswordTokenHash: tokenHash,
    resetPasswordExpiresAt: { $gt: new Date() },
  }).select('+passwordHash +resetPasswordTokenHash +resetPasswordExpiresAt');
  if (!user) return null;
  user.passwordHash = await bcrypt.hash(String(newPassword), 12);
  user.sessionVersion = Number(user.sessionVersion || 0) + 1;
  user.resetPasswordTokenHash = null;
  user.resetPasswordExpiresAt = null;
  await user.save();
  return user.toObject();
}
