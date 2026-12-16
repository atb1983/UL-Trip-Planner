import { FiveKVerdeEvent } from '../models/FiveKVerdeEvent.mjs';
import { FiveKVerdeUser } from '../models/FiveKVerdeUser.mjs';
import { FiveKVerdeAuditLog } from '../models/FiveKVerdeAuditLog.mjs';

function safeName(user) {
  const full = [user?.firstName, user?.lastName].filter(Boolean).join(' ').trim();
  if (user?.showFullName && full) return full;
  return user?.runnerId ? `@${user.runnerId}` : 'Unknown';
}

function pacePerKm(timeSeconds, distanceKm) {
  const d = Number(distanceKm) || 5;
  if (!(d > 0)) return 0;
  return Math.round((Number(timeSeconds) || 0) / d);
}

function ageGroupSnapshot() {
  return ''; // PR-5KV-06
}
function ageGradeValue() {
  return null; // PR-5KV-06
}

export async function syncEventDraft(payload, actor = {}) {
  const editionNumber = Number(payload.editionNumber);
  const existing = await FiveKVerdeEvent.findOne({ editionNumber });
  if (existing) {
    if (payload.draftId && existing.draftId && existing.draftId === payload.draftId) {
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
  const seenPos = new Set();
  const seenRunner = new Set();
  for (const f of finishersInput) {
    if (seenPos.has(f.position)) { const e = new Error('DUPLICATE_POSITION'); e.code = 'DUPLICATE_POSITION'; throw e; }
    seenPos.add(f.position);
    const rid = String(f.runnerId || '').trim().toLowerCase();
    if (rid) {
      if (seenRunner.has(rid)) { const e = new Error('DUPLICATE_RUNNER'); e.code = 'DUPLICATE_RUNNER'; throw e; }
      seenRunner.add(rid);
    }
  }

  const runnerIds = [...seenRunner];
  const users = runnerIds.length ? await FiveKVerdeUser.find({ normalizedRunnerId: { $in: runnerIds } }).lean() : [];
  const byNorm = new Map(users.map((u) => [String(u.normalizedRunnerId), u]));

  // Compute gender totals
  const genderTotals = {};
  for (const f of finishersInput) {
    const rid = String(f.runnerId || '').trim().toLowerCase();
    const u = rid ? byNorm.get(rid) : null;
    const g = u?.gender || '';
    if (g) genderTotals[g] = (genderTotals[g] || 0) + 1;
  }
  const genderSeen = {};

  const finishers = finishersInput
    .slice()
    .sort((a, b) => a.position - b.position)
    .map((f) => {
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
        displayNameSnapshot: u ? safeName(u) : (rid || 'Unknown'),
        genderSnapshot: gender,
        genderPosition: gender ? genderSeen[gender] : null,
        genderTotal: gender ? (genderTotals[gender] || null) : null,
        ageGroupSnapshot: ageGroupSnapshot(u, payload.date),
        ageGrade: ageGradeValue(u, payload.date, f.timeSeconds),
        clubSnapshot: u?.club || '',
        timeSeconds: f.timeSeconds,
        paceSecondsPerKm: pacePerKm(f.timeSeconds, payload.distanceKm || 5),
        isPB: false, // PR-5KV-06
        isFirstTimer: false, // PR-5KV-06
        userCurrentPBSeconds: u?.pbSeconds ?? null,
        userTotalRunsAtEvent: (u?.totalRuns || 0) + (u ? 1 : 0),
      };
    });

  const event = await FiveKVerdeEvent.create({
    editionNumber,
    draftId: payload.draftId || null,
    date: new Date(payload.date),
    timezone: payload.timezone || 'Europe/Madrid',
    locationName: payload.locationName || '5K Verde',
    distanceKm: payload.distanceKm || 5,
    volunteersCount: payload.volunteersCount || 0,
    recordedByRunnerId: payload.recordedByRunnerId || actor.runnerId || '',
    notes: payload.notes || '',
    finishers,
    status: 'published',
  });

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

  return { event: event.toObject(), idempotent: false };
}
