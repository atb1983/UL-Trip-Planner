import express from 'express';
import { z } from 'zod';
import { syncEventSchema } from '../schemas/sync.schemas.mjs';
import { requireFieldAuth, requireAdminFieldAuth } from '../middleware/field-auth.mjs';
import { signFieldToken, verifyPin } from '../services/field-auth.service.mjs';
import { syncEventDraft } from '../services/sync.service.mjs';

const verifyPinSchema = z.object({
  pin: z.string().min(1).max(100),
  operatorRunnerId: z.string().trim().max(20).optional().default(''),
});

export function createFieldRoutes(deps = {}) {
  const router = express.Router();
  const env = deps.env || process.env;

  router.post('/volunteer-auth/verify', (req, res) => {
    const parsed = verifyPinSchema.safeParse(req.body || {});
    if (!parsed.success) return res.status(400).json({ ok: false, error: 'INVALID_BODY' });
    const hit = verifyPin(parsed.data.pin, env);
    if (!hit) return res.status(401).json({ ok: false, error: 'INVALID_PIN' });
    try {
      const token = signFieldToken({
        scope: hit.scope,
        runnerId: parsed.data.operatorRunnerId || '',
        exp: Date.now() + (1000 * 60 * 60 * 12), // 12h
      }, env);
      return res.json({ ok: true, token, scope: hit.scope, expiresInSeconds: 43200 });
    } catch (err) {
      return res.status(500).json({ ok: false, error: 'FIELD_AUTH_CONFIG_ERROR' });
    }
  });

  router.get('/field/runners', requireFieldAuth, async (_req, res) => {
    try {
      const { FiveKVerdeUser } = await import('../models/FiveKVerdeUser.mjs');
      const users = await FiveKVerdeUser.find({}, { runnerId: 1, firstName: 1, lastName: 1, showFullName: 1 }).sort({ runnerId: 1 }).lean();
      const runners = users.map((u) => {
        const full = [u.firstName, u.lastName].filter(Boolean).join(' ').trim();
        return { runnerId: u.runnerId, displayName: (u.showFullName && full) ? full : `@${u.runnerId}` };
      });
      res.json({ ok: true, runners });
    } catch {
      res.status(500).json({ ok: false, error: 'RUNNERS_FAILED' });
    }
  });

  router.post('/field/events/sync', requireFieldAuth, async (req, res) => {
    const parsed = syncEventSchema.safeParse(req.body || {});
    if (!parsed.success) return res.status(400).json({ ok: false, error: 'INVALID_BODY', issues: parsed.error.issues?.slice(0, 20) });
    try {
      const result = await syncEventDraft(parsed.data, req.fivekField || {});
      return res.status(result.idempotent ? 200 : 201).json({ ok: true, idempotent: result.idempotent, event: { editionNumber: result.event.editionNumber, date: result.event.date } });
    } catch (err) {
      const code = String(err?.code || err?.message || 'SYNC_FAILED');
      const status = ['EDITION_CONFLICT', 'DRAFT_CONFLICT', 'DUPLICATE_POSITION', 'DUPLICATE_RUNNER'].includes(code) ? 409 : 500;
      return res.status(status).json({ ok: false, error: code });
    }
  });

  router.put('/admin/events/:editionNumber', requireAdminFieldAuth, async (_req, res) => {
    return res.status(501).json({ ok: false, error: 'NOT_IMPLEMENTED' });
  });

  return router;
}
