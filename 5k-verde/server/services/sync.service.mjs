import crypto from 'node:crypto';
import { FiveKVerdeEvent } from '../models/FiveKVerdeEvent.mjs';
import { FiveKVerdeUser } from '../models/FiveKVerdeUser.mjs';
import { FiveKVerdeAuditLog } from '../models/FiveKVerdeAuditLog.mjs';
import { recalcAllStats } from './recalc.service.mjs';

export function safeName(user) {
  const full = [user?.firstName, user?.lastName].filter(Boolean).join(' ').trim();
  if (user?.showFullName && full) return full;
  return user?.runnerId ? `@${user.runnerId}` : 'Unknown';
}

function pacePerKm(timeSeconds, distanceKm) {
  const d = Number(distanceKm) || 5;
  if (!(d > 0)) return 0;
  return Math.round((Number(timeSeconds) || 0) / d);
}

function canonicalDate(value) {
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? String(value || '') : d.toISOString();
}

export function draftFingerprint(payload = {}) {
  const data = {
    editionNumber: Number(payload.editionNumber),
    date: canonicalDate(payload.date),
    timezone: payload.timezone || 'Europe/Madrid',
    locationName: payload.locationName || '5K Verde',
    distanceKm: Number(payload.distanceKm || 5),
    volunteersCount: Number(payload.volunteersCount || 0),
    recordedByRunnerId: payload.recordedByRunnerId || '',
    notes: payload.notes || '',
    finishers: (Array.isArray(payload.finishers) ? payload.finishers : [])
      .slice()
      .sort((a, b) => a.position - b.position)
      .map((f) => ({
        position: f.position,
        tokenCode: f.tokenCode || '',
        runnerId: String(f.runnerId || '').trim(),
        isUnknown: !!f.isUnknown,
        timeSeconds: Number(f.timeSeconds),
      })),
  };
  return crypto.createHash('sha256').update(JSON.stringify(data)).digest('hex');
}

export function assertUniqueFinishers(finishersInput = []) {
  const seenPos = new Set();
  const seenRunner = new Set();
  for (const f of finishersInput) {
    if (seenPos.has(f.position)) {
      const err = new Error('DUPLICATE_POSITION');
      err.code = 'DUPLICATE_POSITION';
      throw err;
    }
    seenPos.add(f.position);
    const rid = String(f.runnerId || '').trim().toLowerCase();
    if (rid) {
      if (seenRunner.has(rid)) {
        const err = new Error('DUPLICATE_RUNNER');
        err.code = 'DUPLICATE_RUNNER';
        throw err;
      }
      seenRunner.add(rid);
    }
  }
  return [...seenRunner];
}

export function buildFinisherDocs(finishersInput, usersByNorm, distanceKm) {
  return finishersInput
    .slice()
    .sort((a, b) => a.position - b.position)
    .map((f) => {
      const rid = String(f.runnerId || '').trim();
      const norm = rid.toLowerCase();
      const u = norm ? usersByNorm.get(norm) : null;
      const isUnknown = !!f.isUnknown || !u;
      return {
        position: f.position,
        tokenCode: f.tokenCode || '',
        isUnknown,
        user: u?._id || null,
        runnerIdSnapshot: u?.runnerId || (rid || 'Unknown'),
        displayNameSnapshot: u ? safeName(u) : (rid || 'Unknown'),
        genderSnapshot: u?.gender || '',
        genderPosition: null,
        genderTotal: null,
        ageGroupSnapshot: '',
        ageGrade: null,
        clubSnapshot: u?.club || '',
        timeSeconds: f.timeSeconds,
        paceSecondsPerKm: pacePerKm(f.timeSeconds, distanceKm),
        isPB: false,
        isFirstTimer: false,
        userCurrentPBSeconds: null,
        userTotalRunsAtEvent: 0,
      };
    });
}

export async function syncEventDraft(payload, actor = {}) {
  const editionNumber = Number(payload.editionNumber);
  const existing = await FiveKVerdeEvent.findOne({ editionNumber });
  if (existing) {
    if (payload.draftId && existing.draftId && existing.draftId === payload.draftId) {
      if (existing.draftFingerprint) {
        const incoming = draftFingerprint(payload);
        if (existing.draftFingerprint !== incoming) {
          const err = new Error('DRAFT_CONFLICT');
          err.code = 'DRAFT_CONFLICT';
          throw err;
        }
      }
      return { event: existing.toObject(), idempotent: true };
    }
    const err = new Error('EDITION_CONFLICT');
    err.code = 'EDITION_CONFLICT';
    throw err;
  }

  // Reject draftId reuse for a different edition.
  if (payload.draftId) {
    const draftUsed = await FiveKVerdeEvent.findOne({ draftId: payload.draftId });
    if (draftUsed) {
      const err = new Error('DRAFT_CONFLICT');
      err.code = 'DRAFT_CONFLICT';
      throw err;
    }
  }

  const finishersInput = Array.isArray(payload.finishers) ? payload.finishers : [];
  const runnerIds = assertUniqueFinishers(finishersInput);
  const users = runnerIds.length
    ? await FiveKVerdeUser.find({ normalizedRunnerId: { $in: runnerIds } }).lean()
    : [];
  const byNorm = new Map(users.map((u) => [String(u.normalizedRunnerId), u]));
  const distanceKm = payload.distanceKm || 5;
  const finishers = buildFinisherDocs(finishersInput, byNorm, distanceKm);

  const event = await FiveKVerdeEvent.create({
    editionNumber,
    draftId: payload.draftId || null,
    draftFingerprint: payload.draftId ? draftFingerprint(payload) : null,
    date: new Date(payload.date),
    timezone: payload.timezone || 'Europe/Madrid',
    locationName: payload.locationName || '5K Verde',
    distanceKm,
    volunteersCount: payload.volunteersCount || 0,
    recordedByRunnerId: payload.recordedByRunnerId || actor.runnerId || '',
    notes: payload.notes || '',
    finishers,
    status: 'published',
  });

  // Deterministic recalc keeps out-of-order/late syncs consistent with admin edits.
  await recalcAllStats();
  const saved = await FiveKVerdeEvent.findOne({ editionNumber }).lean();

  try {
    await FiveKVerdeAuditLog.create({
      actorType: actor.scope === 'admin' ? 'admin' : 'volunteer',
      actorRunnerId: actor.runnerId || '',
      action: 'event.sync',
      targetType: 'event',
      targetId: String(event.editionNumber),
      summary: `Synced event #${event.editionNumber}`,
      metadata: { draftId: payload.draftId || null, finishers: finishers.length },
    });
  } catch {
    // audit failure should not hide the saved event
  }

  return { event: saved || event.toObject(), idempotent: false };
}
