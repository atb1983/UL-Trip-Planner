import express from 'express';
import { z } from 'zod';
import { createSimpleRateLimit } from '../middleware/rate-limit.mjs';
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
  const pinLimit = createSimpleRateLimit({ windowMs: 15 * 60_000, max: 20, keyPrefix: '5kv-pin' });

  router.post('/volunteer-auth/verify', pinLimit, (req, res) => {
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

  router.put('/admin/events/:editionNumber', requireAdminFieldAuth, async (req, res) => {
    const editionNumber = Number(req.params.editionNumber);
    if (!Number.isInteger(editionNumber) || editionNumber < 1) return res.status(400).json({ ok: false, error: 'INVALID_EDITION' });
    const parsed = syncEventSchema.safeParse({ ...req.body, editionNumber });
    if (!parsed.success) return res.status(400).json({ ok: false, error: 'INVALID_BODY', issues: parsed.error.issues?.slice(0, 20) });
    try {
      const { FiveKVerdeEvent } = await import('../models/FiveKVerdeEvent.mjs');
      const { FiveKVerdeUser } = await import('../models/FiveKVerdeUser.mjs');
      const { FiveKVerdeAuditLog } = await import('../models/FiveKVerdeAuditLog.mjs');
      const { recalcAllStats } = await import('../services/recalc.service.mjs');
      const ev = await FiveKVerdeEvent.findOne({ editionNumber });
      if (!ev) return res.status(404).json({ ok: false, error: 'NOT_FOUND' });

      // Rebuild finishers using same normalization as sync (minimal duplication for admin edit).
      const finishersInput = Array.isArray(parsed.data.finishers) ? parsed.data.finishers : [];
      const seenPos = new Set();
      const seenRunner = new Set();
      for (const f of finishersInput) {
        if (seenPos.has(f.position)) return res.status(409).json({ ok: false, error: 'DUPLICATE_POSITION' });
        seenPos.add(f.position);
        const rid = String(f.runnerId || '').trim().toLowerCase();
        if (rid) {
          if (seenRunner.has(rid)) return res.status(409).json({ ok: false, error: 'DUPLICATE_RUNNER' });
          seenRunner.add(rid);
        }
      }
      const runnerIds = [...seenRunner];
      const users = runnerIds.length ? await FiveKVerdeUser.find({ normalizedRunnerId: { $in: runnerIds } }).lean() : [];
      const byNorm = new Map(users.map((u) => [String(u.normalizedRunnerId), u]));
      const genderTotals = {};
      for (const f of finishersInput) {
        const rid = String(f.runnerId || '').trim().toLowerCase();
        const u = rid ? byNorm.get(rid) : null;
        const g = u?.gender || '';
        if (g) genderTotals[g] = (genderTotals[g] || 0) + 1;
      }
      const genderSeen = {};
      ev.date = new Date(parsed.data.date);
      ev.timezone = parsed.data.timezone || ev.timezone;
      ev.locationName = parsed.data.locationName || ev.locationName;
      ev.distanceKm = parsed.data.distanceKm || 5;
      ev.volunteersCount = parsed.data.volunteersCount || 0;
      ev.notes = parsed.data.notes || '';
      ev.finishers = finishersInput.slice().sort((a,b)=>a.position-b.position).map((f) => {
        const rid = String(f.runnerId || '').trim();
        const norm = rid.toLowerCase();
        const u = norm ? byNorm.get(norm) : null;
        const isUnknown = !!f.isUnknown || !u;
        const gender = u?.gender || '';
        if (gender) genderSeen[gender] = (genderSeen[gender] || 0) + 1;
        return {
          position: f.position,
          tokenCode: f.tokenCode || '',
          isUnknown,
          user: u?._id || null,
          runnerIdSnapshot: u?.runnerId || (rid || 'Unknown'),
          displayNameSnapshot: u ? ([u.firstName, u.lastName].filter(Boolean).join(' ').trim() && u.showFullName ? [u.firstName, u.lastName].filter(Boolean).join(' ').trim() : `@${u.runnerId}`) : (rid || 'Unknown'),
          genderSnapshot: gender,
          genderPosition: gender ? genderSeen[gender] : null,
          genderTotal: gender ? (genderTotals[gender] || null) : null,
          ageGroupSnapshot: '',
          ageGrade: null,
          clubSnapshot: u?.club || '',
          timeSeconds: f.timeSeconds,
          paceSecondsPerKm: Math.round((Number(f.timeSeconds) || 0) / (Number(parsed.data.distanceKm) || 5)),
          isPB: false,
          isFirstTimer: false,
          userCurrentPBSeconds: null,
          userTotalRunsAtEvent: 0,
        };
      });
      await ev.save();
      const stats = await recalcAllStats();
      try {
        await FiveKVerdeAuditLog.create({
          actorType: 'admin',
          actorRunnerId: req.fivekField?.runnerId || '',
          action: 'event.update',
          targetType: 'event',
          targetId: String(editionNumber),
          summary: `Admin updated event #${editionNumber}`,
          metadata: { finishers: ev.finishers.length, recalc: stats },
        });
      } catch {}
      return res.json({ ok: true, event: { editionNumber: ev.editionNumber, date: ev.date }, recalc: stats });
    } catch (err) {
      return res.status(500).json({ ok: false, error: 'ADMIN_UPDATE_FAILED' });
    }
  });

  return router;
}
