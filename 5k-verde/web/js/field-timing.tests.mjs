import test from 'node:test';
import assert from 'node:assert/strict';
import { arrivalSplitSeconds, linkArrivalToRunner } from './field-timing.js';

test('arrivalSplitSeconds returns the gap from the previous arrival', () => {
  assert.equal(arrivalSplitSeconds(11, 7), 4);
  assert.equal(arrivalSplitSeconds(7, 0), 7);
  assert.equal(arrivalSplitSeconds(5, 9), 0);
  assert.equal(arrivalSplitSeconds(undefined, 3), 0);
});

test('linkArrivalToRunner assigns the earliest pending arrival only once', () => {
  const finishers = [
    { position: 1, runnerId: '', timeSeconds: 7, tokenCode: '', isUnknown: true },
    { position: 2, runnerId: '', timeSeconds: 10, tokenCode: '', isUnknown: true },
  ];
  const first = linkArrivalToRunner(finishers, 'A100', '5KVERDE:A100');
  assert.ok(first.assigned);
  assert.equal(first.assigned.position, 1);
  assert.equal(first.assigned.splitSeconds, 7);
  assert.equal(first.finishers[0].runnerId, 'A100');
  assert.equal(first.finishers[0].isUnknown, false);
  assert.equal(first.finishers[0].tokenCode, '5KVERDE:A100');
  assert.equal(first.finishers[1].runnerId, '');

  const second = linkArrivalToRunner(first.finishers, 'B200');
  assert.equal(second.assigned.position, 2);
  assert.equal(second.assigned.splitSeconds, 3);
  assert.equal(second.finishers[1].runnerId, 'B200');

  const none = linkArrivalToRunner(second.finishers, 'C300');
  assert.equal(none.assigned, null);
  assert.equal(linkArrivalToRunner(finishers, '').assigned, null);
});
