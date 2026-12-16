import { FiveKVerdeEvent } from '../models/FiveKVerdeEvent.mjs';
import { FiveKVerdeUser } from '../models/FiveKVerdeUser.mjs';
import { ageGroup, ageGradePercent, computePb, isFirstTimer } from './stats.service.mjs';

function pacePerKm(timeSeconds, distanceKm) {
  const d = Number(distanceKm) || 5;
  if (!(d > 0)) return 0;
  return Math.round((Number(timeSeconds) || 0) / d);
}

function safeName(user) {
  const full = [user?.firstName, user?.lastName].filter(Boolean).join(' ').trim();
  if (user?.showFullName && full) return full;
  return user?.runnerId ? `@${user.runnerId}` : 'Unknown';
}

export async function recalcAllStats() {
  const events = await FiveKVerdeEvent.find({}).sort({ date: 1, editionNumber: 1 });
  const users = await FiveKVerdeUser.find({});
  const byId = new Map(users.map((u) => [String(u._id), u]));

  // reset aggregates
  for (const u of users) {
    u.totalRuns = 0;
    u.pbSeconds = null;
    u.pbEventNumber = null;
    u.bestPosition = null;
    u.bestAgeGrade = null;
  }

  for (const ev of events) {
    // recompute gender totals/positions based on snapshots/user gender
    const genderTotals = {};
    for (const f of ev.finishers || []) {
      const g = f.genderSnapshot || (f.user ? byId.get(String(f.user))?.gender : '') || '';
      if (g) genderTotals[g] = (genderTotals[g] || 0) + 1;
    }
    const genderSeen = {};
    for (const f of ev.finishers || []) {
      const u = f.user ? byId.get(String(f.user)) : null;
      const gender = u?.gender || f.genderSnapshot || '';
      f.genderSnapshot = gender;
      if (gender) {
        genderSeen[gender] = (genderSeen[gender] || 0) + 1;
        f.genderPosition = genderSeen[gender];
        f.genderTotal = genderTotals[gender] || genderSeen[gender];
      } else {
        f.genderPosition = null;
        f.genderTotal = null;
      }
      f.ageGroupSnapshot = u ? ageGroup(gender, u.birthYear, ev.date) : (f.ageGroupSnapshot || '');
      f.ageGrade = u ? ageGradePercent(gender, u.birthYear, ev.date, f.timeSeconds) : null;
      f.clubSnapshot = u?.club || '';
      f.paceSecondsPerKm = pacePerKm(f.timeSeconds, ev.distanceKm || 5);
      if (u) {
        const totalRunsBefore = Number(u.totalRuns || 0);
        const pb = computePb(totalRunsBefore, u.pbSeconds ?? null, f.timeSeconds);
        f.isFirstTimer = isFirstTimer(totalRunsBefore);
        f.isPB = !!pb.isPB;
        f.userCurrentPBSeconds = pb.newPbSeconds;
        f.userTotalRunsAtEvent = totalRunsBefore + 1;
        f.displayNameSnapshot = safeName(u);
        f.runnerIdSnapshot = u.runnerId;

        u.totalRuns = totalRunsBefore + 1;
        if (typeof pb.newPbSeconds === 'number') u.pbSeconds = pb.newPbSeconds;
        if (f.isPB || f.isFirstTimer) u.pbEventNumber = ev.editionNumber;
        if (typeof f.position === 'number' && (u.bestPosition == null || f.position < u.bestPosition)) u.bestPosition = f.position;
        if (typeof f.ageGrade === 'number' && (u.bestAgeGrade == null || f.ageGrade > u.bestAgeGrade)) u.bestAgeGrade = f.ageGrade;
      } else {
        f.isFirstTimer = false;
        f.isPB = false;
        f.userCurrentPBSeconds = null;
        f.userTotalRunsAtEvent = 0;
      }
    }
    ev.markModified('finishers');
    await ev.save();
  }

  for (const u of users) {
    await u.save();
  }

  return { events: events.length, users: users.length };
}
