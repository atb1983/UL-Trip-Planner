import test from 'node:test';
import assert from 'node:assert/strict';
import { ageOnDate, ageGroup, ageGradePercent, computePb, isFirstTimer, milestone, nextMilestone } from './stats.service.mjs';

test('ageOnDate computes age from birth year', () => {
  assert.equal(ageOnDate(1990, '2026-06-13'), 36);
  assert.equal(ageOnDate(null, '2026-06-13'), null);
});

test('ageGroup returns 5-year band', () => {
  assert.equal(ageGroup('Male', 1990, '2026-06-13'), 'VM35');
  assert.equal(ageGroup('Female', 1980, '2026-06-13'), 'VW45');
  assert.equal(ageGroup('', 2000, '2026-06-13'), 'S25');
});

test('ageGradePercent returns a positive percentage', () => {
  const pct = ageGradePercent('Male', 1990, '2026-06-13', 20 * 60);
  assert.equal(typeof pct, 'number');
  assert.ok(pct > 0 && pct < 200);
});

test('computePb handles first timer and PB', () => {
  assert.deepEqual(computePb(0, null, 1500), { isPB: false, newPbSeconds: 1500 });
  assert.deepEqual(computePb(2, 1600, 1500), { isPB: true, newPbSeconds: 1500 });
  assert.deepEqual(computePb(2, 1500, 1600), { isPB: false, newPbSeconds: 1500 });
});

test('isFirstTimer', () => {
  assert.equal(isFirstTimer(0), true);
  assert.equal(isFirstTimer(3), false);
});

test('milestones', () => {
  assert.equal(milestone(10), 10);
  assert.equal(milestone(11), null);
  assert.equal(nextMilestone(11), 25);
  assert.equal(nextMilestone(500), null);
});
