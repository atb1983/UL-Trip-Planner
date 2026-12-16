import test from 'node:test';
import assert from 'node:assert/strict';
import { draftFingerprint, assertUniqueFinishers, buildFinisherDocs } from './sync.service.mjs';

test('draftFingerprint is stable for same payload and changes with content', () => {
  const payload = {
    draftId: 'd1',
    editionNumber: 4,
    date: '2026-06-13T08:00:00.000Z',
    finishers: [
      { position: 2, runnerId: 'B2', timeSeconds: 1300 },
      { position: 1, runnerId: 'A1', timeSeconds: 1200 },
    ],
  };
  const reordered = { ...payload, finishers: [...payload.finishers].reverse() };
  assert.equal(draftFingerprint(payload), draftFingerprint(reordered));
  const changed = { ...payload, finishers: [{ ...payload.finishers[1], timeSeconds: 1201 }, payload.finishers[0]] };
  assert.notEqual(draftFingerprint(payload), draftFingerprint(changed));
});

test('assertUniqueFinishers rejects duplicate positions and runners', () => {
  assert.deepEqual(assertUniqueFinishers([{ position: 1, runnerId: 'A1' }, { position: 2, runnerId: 'B2' }]), ['a1', 'b2']);
  assert.throws(() => assertUniqueFinishers([{ position: 1 }, { position: 1 }]), /DUPLICATE_POSITION/);
  assert.throws(() => assertUniqueFinishers([{ position: 1, runnerId: 'A1' }, { position: 2, runnerId: 'A1' }]), /DUPLICATE_RUNNER/);
});

test('buildFinisherDocs links known users and keeps unknown rows', () => {
  const users = new Map([['a1', { _id: 'u1', runnerId: 'A1', normalizedRunnerId: 'a1', firstName: 'Ana', lastName: 'Uno', showFullName: true, gender: 'Female', club: 'Club' }]]);
  const docs = buildFinisherDocs([
    { position: 2, runnerId: 'Unknown', isUnknown: true, timeSeconds: 1400 },
    { position: 1, runnerId: 'A1', timeSeconds: 1200 },
  ], users, 5);
  assert.equal(docs[0].user, 'u1');
  assert.equal(docs[0].displayNameSnapshot, 'Ana Uno');
  assert.equal(docs[0].paceSecondsPerKm, 240);
  assert.equal(docs[0].isPB, false);
  assert.equal(docs[1].user, null);
  assert.equal(docs[1].isUnknown, true);
  assert.equal(docs[1].displayNameSnapshot, 'Unknown');
});
