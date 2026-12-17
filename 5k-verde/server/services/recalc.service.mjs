import { eventsRepo } from '../repositories/events.repo.mjs';
import { usersRepo } from '../repositories/users.repo.mjs';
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

export function recalcStatsFromEvents({ events, users }) {
  const byId = new Map(users.map((u) => [String(u._id || u.id), u]));

  for (const u of users) {
    u.totalRuns = Number(u.simulatedBaseRuns || 0);
    u.pbSeconds = typeof u.simulatedBasePbSeconds === 'number' ? u.simulatedBasePbSeconds : null;
    u.pbEventNumber = null;
    u.bestPosition = null;
    u.bestAgeGrade = null;
  }

  const sorted = [...events].sort((a, b) => {
    const da = new Date(a.date).getTime() - new Date(b.date).getTime();
    if (da !== 0) return da;
    return Number(a.editionNumber || 0) - Number(b.editionNumber || 0);
  });

  for (const ev of sorted) {
    const frozen = ev.status === 'published' || ev.status === 'corrected';
    const genderTotals = {};
    for (const f of ev.finishers || []) {
      const g = f.genderSnapshot || (f.user ? byId.get(String(f.user))?.gender : '') || '';
      if (g) genderTotals[g] = (genderTotals[g] || 0) + 1;
    }
    const genderSeen = {};
    for (const f of ev.finishers || []) {
      const u = f.user ? byId.get(String(f.user)) : null;
      const gender = frozen ? (f.genderSnapshot || '') : (u?.gender || f.genderSnapshot || '');
      if (!frozen) f.genderSnapshot = gender;
      if (gender) {
        genderSeen[gender] = (genderSeen[gender] || 0) + 1;
        if (!frozen) { f.genderPosition = genderSeen[gender]; f.genderTotal = genderTotals[gender] || genderSeen[gender]; }
      } else {
        if (!frozen) { f.genderPosition = null; f.genderTotal = null; }
      }
      if (!frozen) {
        f.ageGroupSnapshot = u ? ageGroup(gender, u.birthYear, ev.date, ev.timezone) : (f.ageGroupSnapshot || '');
        f.ageGrade = u ? ageGradePercent(gender, u.birthYear, ev.date, f.timeSeconds, ev.timezone) : null;
        f.clubSnapshot = u?.club || '';
        f.paceSecondsPerKm = pacePerKm(f.timeSeconds, ev.distanceKm || 5);
      }
      if (u) {
        const totalRunsBefore = Number(u.totalRuns || 0);
        if (frozen) {
          // Published/corrected events are frozen: keep stored identity/stats snapshots.
          if (f.isPB && typeof f.userCurrentPBSeconds === 'number') u.pbSeconds = f.userCurrentPBSeconds;
          else if (typeof f.userCurrentPBSeconds === 'number') u.pbSeconds = f.userCurrentPBSeconds;
          if (f.isPB || f.isFirstTimer) u.pbEventNumber = ev.editionNumber;
          u.totalRuns = totalRunsBefore + 1;
          if (typeof f.position === 'number' && (u.bestPosition == null || f.position < u.bestPosition)) u.bestPosition = f.position;
          if (typeof f.ageGrade === 'number' && (u.bestAgeGrade == null || f.ageGrade > u.bestAgeGrade)) u.bestAgeGrade = f.ageGrade;
        } else {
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
        }
      } else if (!frozen) {
        f.isFirstTimer = false;
        f.isPB = false;
        f.userCurrentPBSeconds = null;
        f.userTotalRunsAtEvent = 0;
      }
    }
  }

  return { events: sorted, users };
}

export async function recalcAllStats() {
  const events = await eventsRepo.findAllForRecalc();
  const users = await usersRepo.findAllForRecalc();
  recalcStatsFromEvents({ events, users });
  for (const ev of events) {
    ev.markModified('finishers');
    await eventsRepo.saveEvent(ev);
  }
  for (const u of users) {
    await usersRepo.saveUser(u);
  }
  return { events: events.length, users: users.length };
}
