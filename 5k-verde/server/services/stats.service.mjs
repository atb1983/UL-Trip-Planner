/**
 * Stats for 5K Verde.
 * Age-grade table is a small embedded reference for 5K; replace with the
 * officially licensed table before production launch (PR-5KV-06).
 */
const AGE_GRADE_5K = {
  // seconds for "standard" 5K by age/gender (approximate; replace with licensed WMA/AG table)
  Male: { 20: 840, 25: 840, 30: 855, 35: 876, 40: 906, 45: 942, 50: 984, 55: 1032, 60: 1086, 65: 1152, 70: 1230, 75: 1326, 80: 1452 },
  Female: { 20: 990, 25: 990, 30: 996, 35: 1020, 40: 1056, 45: 1104, 50: 1158, 55: 1224, 60: 1302, 65: 1398, 70: 1518, 75: 1680, 80: 1908 },
};

function nearestAge(age) {
  const ages = [20,25,30,35,40,45,50,55,60,65,70,75,80];
  let best = ages[0];
  for (const a of ages) if (Math.abs(a - age) < Math.abs(best - age)) best = a;
  return best;
}

export function ageOnDate(birthYear, date) {
  if (!birthYear || !date) return null;
  const d = date instanceof Date ? date : new Date(date);
  const year = d.getUTCFullYear();
  const age = year - Number(birthYear);
  return Number.isFinite(age) && age > 0 && age < 120 ? age : null;
}

export function ageGroup(gender, birthYear, date) {
  const age = ageOnDate(birthYear, date);
  if (!age) return '';
  // 5-year bands like VM35 / VW35 / V35
  const band = Math.floor(age / 5) * 5;
  if (band < 35) return `S${band}`; // senior
  const prefix = gender === 'Female' ? 'VW' : gender === 'Male' ? 'VM' : 'V';
  return `${prefix}${band}`;
}

export function ageGradePercent(gender, birthYear, date, timeSeconds) {
  const age = ageOnDate(birthYear, date);
  if (!age || !timeSeconds) return null;
  const table = AGE_GRADE_5K[gender];
  if (!table) return null;
  const std = table[nearestAge(Math.max(20, Math.min(80, age)))];
  if (!std) return null;
  const pct = (std / Number(timeSeconds)) * 100;
  return Math.round(pct * 100) / 100;
}

export function isFirstTimer(totalRunsBeforeThisEvent) {
  return Number(totalRunsBeforeThisEvent || 0) === 0;
}

export function milestone(totalRuns) {
  const milestones = new Set([10, 25, 50, 100, 150, 200, 250, 300, 350, 400, 450, 500]);
  return milestones.has(Number(totalRuns)) ? Number(totalRuns) : null;
}

export function nextMilestone(totalRuns) {
  const milestones = [10, 25, 50, 100, 150, 200, 250, 300, 350, 400, 450, 500];
  const n = Number(totalRuns || 0);
  return milestones.find((m) => m > n) || null;
}

export function computePb(totalRunsBeforeThisEvent, previousPbSeconds, timeSeconds) {
  const prevRuns = Number(totalRunsBeforeThisEvent || 0);
  const time = Number(timeSeconds);
  if (!Number.isFinite(time) || time <= 0) return { isPB: false, newPbSeconds: previousPbSeconds ?? null };
  if (prevRuns <= 0) return { isPB: false, newPbSeconds: time }; // first finish establishes PB but not "New PB" badge? parkrun marks first as no PB badge
  if (previousPbSeconds == null) return { isPB: true, newPbSeconds: time };
  if (time < Number(previousPbSeconds)) return { isPB: true, newPbSeconds: time };
  return { isPB: false, newPbSeconds: Number(previousPbSeconds) };
}

export function computeFinisherStats({ user, finishersBefore = 0, previousPbSeconds = null, gender, birthYear, date, timeSeconds }) {
  const ag = ageGroup(gender, birthYear, date);
  const agPct = ageGradePercent(gender, birthYear, date, timeSeconds);
  const pb = computePb(finishersBefore, previousPbSeconds, timeSeconds);
  return {
    ageGroup: ag,
    ageGrade: agPct,
    isPB: pb.isPB,
    isFirstTimer: isFirstTimer(finishersBefore),
    newPbSeconds: pb.newPbSeconds,
  };
}
