import { z } from 'zod';

export const runnerIdSchema = z.string().trim().min(3).max(20).regex(/^[a-zA-Z0-9_-]+$/);
export const registerSchema = z.object({
  runnerId: runnerIdSchema,
  password: z.string().min(8).max(200),
  acceptTerms: z.literal(true),
  turnstileToken: z.string().max(2048).optional().default(''),
});
export const loginSchema = z.object({
  runnerId: runnerIdSchema,
  password: z.string().min(1).max(200),
});
