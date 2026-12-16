import { z } from 'zod';

const emptyToUndefined = (v) => (v === '' ? undefined : v);

export const profileUpdateSchema = z.object({
  email: z.preprocess(emptyToUndefined, z.string().trim().email().max(200).optional()),
  firstName: z.string().trim().max(80).optional(),
  lastName: z.string().trim().max(80).optional(),
  showFullName: z.boolean().optional(),
  club: z.string().trim().max(120).optional(),
  gender: z.enum(['Male', 'Female', 'Other', '']).optional(),
  birthYear: z.number().int().min(1900).max(2100).nullable().optional(),
  marketingOptIn: z.boolean().optional(),
}).strict();

export const passwordChangeSchema = z.object({
  currentPassword: z.string().min(1).max(200),
  newPassword: z.string().min(8).max(200),
}).strict();

export const forgotPasswordSchema = z.object({
  identifier: z.string().trim().min(1).max(254),
  runnerId: z.string().trim().min(1).max(20).optional(),
  email: z.string().trim().email().max(200).optional(),
}).passthrough();

export const resetPasswordSchema = z.object({
  token: z.string().min(10).max(500),
  newPassword: z.string().min(8).max(200),
}).strict();
