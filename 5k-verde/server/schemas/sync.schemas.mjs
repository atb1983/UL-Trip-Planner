import { z } from 'zod';

export const finisherSchema = z.object({
  position: z.number().int().min(1),
  tokenCode: z.string().max(20).optional().default(''),
  runnerId: z.string().trim().max(20).optional().default(''),
  isUnknown: z.boolean().optional().default(false),
  timeSeconds: z.number().int().min(0).max(60 * 60 * 24),
});

export const syncEventSchema = z.object({
  draftId: z.string().min(1).max(100),
  editionNumber: z.number().int().min(1),
  date: z.string().min(1),
  volunteersCount: z.number().int().min(0).max(500).optional().default(0),
  recordedByRunnerId: z.string().max(20).optional().default(''),
  notes: z.string().max(1000).optional().default(''),
  finishers: z.array(finisherSchema).max(5000),
});
