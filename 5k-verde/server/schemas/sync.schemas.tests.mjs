import test from 'node:test';
import assert from 'node:assert/strict';
import { syncEventSchema } from './sync.schemas.mjs';

test('syncEventSchema accepts valid draft payload', () => {
  const parsed = syncEventSchema.safeParse({
    draftId: 'draft_123',
    editionNumber: 1,
    date: '2026-06-13T08:00:00.000Z',
    locationName: '5K Verde',
    distanceKm: 5,
    volunteersCount: 3,
    finishers: [
      { position: 1, runnerId: 'A1002966', timeSeconds: 1200 },
      { position: 2, isUnknown: true, timeSeconds: 1300 },
    ],
  });
  assert.equal(parsed.success, true);
});

test('syncEventSchema rejects bad payload', () => {
  const parsed = syncEventSchema.safeParse({ editionNumber: 0, finishers: [] });
  assert.equal(parsed.success, false);
});
