import { z } from 'zod';
import { MIN_PASSWORD_LENGTH } from './password-policy.mjs';

// The floor comes from ONE constant (password-policy.mjs) so this gate and the
// service check in auth.service.mjs cannot disagree — they used to be written
// out separately, and raising one left the other accepting what the first had
// just rejected.
const boundedPassword = z.string()
  .min(MIN_PASSWORD_LENGTH, `Password must be at least ${MIN_PASSWORD_LENGTH} characters`)
  .max(128, 'Password is too long');
const boundedEmail = z.string().trim().email('Invalid email address').max(254, 'Email is too long');

export const registerSchema = z.object({
  username: z.string().trim().min(1, 'Username is required').max(80, 'Username is too long'),
  email: boundedEmail,
  password: boundedPassword,
  captchaToken: z.string().max(4096, 'Captcha token is too long').optional(),
});

export const loginSchema = z.object({
  email: boundedEmail,
  password: z.string().min(1, 'Password is required').max(128, 'Password is too long'),
  captchaToken: z.string().max(4096, 'Captcha token is too long').optional(),
});

export const forgotPasswordSchema = z.object({
  email: boundedEmail,
});

export const resetPasswordSchema = z.object({
  token: z.string().trim().min(1, 'Token is required').max(256, 'Token is too long'),
  password: boundedPassword,
});

export const changePasswordSchema = z.object({
  oldPassword: z.string().min(1, 'Current password is required').max(128, 'Password is too long'),
  newPassword: boundedPassword,
});

export const updateProfileSchema = z.object({
  // Single profile-name concept (user request): the register form and the
  // profile panel both edit ONE name — no separate username. The name is
  // stored as both displayName and username so no surface can show a stale
  // handle.
  name: z.string().trim().min(1, 'Name is required').max(80, 'Name is too long'),
});

export const deleteAccountSchema = z.object({
  password: z.string().min(1, 'Password is required').max(128, 'Password is too long'),
});

export const resendVerificationSchema = z.object({
  email: boundedEmail.optional(),
});

export const preferencesSchema = z.object({
  preferences: z.record(z.string(), z.unknown()).superRefine((value, ctx) => {
    if (Object.keys(value).length > 100) {
      ctx.addIssue({ code: 'custom', message: 'Too many preference entries' });
      return;
    }
    try {
      if (Buffer.byteLength(JSON.stringify(value), 'utf8') > 100 * 1024) {
        ctx.addIssue({ code: 'custom', message: 'Preferences payload is too large' });
      }
    } catch (_) {
      ctx.addIssue({ code: 'custom', message: 'Preferences payload is invalid' });
    }
  }),
});

export const apiKeysSchema = z.object({
  openweather: z.string().max(500).optional(),
  nasa: z.string().max(500).optional(),
  unsplash: z.string().max(500).optional(),
  openrouteservice: z.string().max(500).optional(),
  opentripmap: z.string().max(500).optional(),
  garmin: z.string().max(2000).optional(),
});
