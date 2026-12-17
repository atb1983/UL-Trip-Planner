import test from 'node:test';
import assert from 'node:assert/strict';
import { connectFiveKDatabase, getFiveKDb, disconnectFiveKDatabase } from './db.mjs';
import { FiveKVerdeUser } from './models/FiveKVerdeUser.mjs';
import { FiveKVerdeEvent } from './models/FiveKVerdeEvent.mjs';
import { FiveKVerdeAuditLog } from './models/FiveKVerdeAuditLog.mjs';
import { usersRepo } from './repositories/users.repo.mjs';
import { eventsRepo } from './repositories/events.repo.mjs';
import { auditRepo } from './repositories/audit.repo.mjs';
import {
  registerUser,
  authenticateUser,
  createPasswordResetToken,
  resetPasswordWithToken,
} from './services/auth.service.mjs';
import { syncEventDraft } from './services/sync.service.mjs';

const uri = String(process.env.FIVEK_VERDE_TEST_MONGO_URI || '').trim();
const skip = uri ? false : 'Set FIVEK_VERDE_TEST_MONGO_URI to run MongoDB integration tests';
let connected = false;

test.before(async () => {
  if (!uri) return;
  const dbName = `fivek_verde_test_${process.pid}_${Date.now()}`;
  await connectFiveKDatabase(uri, { FIVEK_VERDE_MONGO_DB: dbName });
  await Promise.all([
    FiveKVerdeUser.init(),
    FiveKVerdeEvent.init(),
    FiveKVerdeAuditLog.init(),
  ]);
  connected = true;
});

test.after(async () => {
  if (!connected) return;
  try {
    // Atlas test users may not be allowed to drop a database; clear test documents instead.
    const db = getFiveKDb();
    const collections = db ? await db.collections() : [];
    await Promise.all(collections.map((collection) => collection.deleteMany({})));
  } finally {
    await disconnectFiveKDatabase();
  }
});

test('auth registration, login and one-time password reset work with MongoDB', { skip }, async () => {
  const created = await registerUser({ runnerId: 'IntRunner', password: 'password123' });
  assert.equal(created.runnerId, 'IntRunner');
  assert.equal((await authenticateUser({ runnerId: 'intrunner', password: 'password123' }))?.runnerId, 'IntRunner');
  assert.equal(await authenticateUser({ runnerId: 'IntRunner', password: 'wrongpass1' }), null);
  await usersRepo.updateProfile('intrunner', { email: 'int@example.com' });

  const issued = await createPasswordResetToken({ identifier: 'IntRunner' });
  assert.ok(issued?.token);
  const stored = await usersRepo.findByNormalizedRunnerId('intrunner');
  assert.ok(stored);
  assert.equal(stored.resetPasswordTokenHash, undefined); // select: false in default reads

  const reset = await resetPasswordWithToken({ token: issued.token, newPassword: 'newpass123' });
  assert.equal(reset.sessionVersion, 1);
  assert.equal(await authenticateUser({ runnerId: 'IntRunner', password: 'password123' }), null);
  assert.equal((await authenticateUser({ runnerId: 'IntRunner', password: 'newpass123' }))?.runnerId, 'IntRunner');
  assert.equal(await resetPasswordWithToken({ token: issued.token, newPassword: 'again1234' }), null);
});

test('sync idempotency, conflicts and admin overwrite work with MongoDB', { skip }, async () => {
  await registerUser({ runnerId: 'SyncRunner', password: 'password123' });
  const payload = {
    draftId: 'int-draft-1',
    editionNumber: 9001,
    date: '2026-07-04T08:00:00.000Z',
    timezone: 'Europe/Madrid',
    locationName: 'Ciudad Real - Playa Park',
    distanceKm: 5,
    volunteersCount: 2,
    notes: 'integration test',
    finishers: [{ position: 1, runnerId: 'SyncRunner', timeSeconds: 1200 }],
  };

  const first = await syncEventDraft(payload, { scope: 'volunteer', runnerId: 'V1' });
  assert.equal(first.idempotent, false);
  const again = await syncEventDraft(payload, { scope: 'volunteer', runnerId: 'V1' });
  assert.equal(again.idempotent, true);

  const changed = { ...payload, finishers: [{ ...payload.finishers[0], timeSeconds: 1250 }] };
  await assert.rejects(() => syncEventDraft(changed, { scope: 'volunteer', runnerId: 'V1' }), (err) => err.code === 'DRAFT_CONFLICT');
  await assert.rejects(
    () => syncEventDraft({ ...payload, draftId: 'int-draft-2' }, { scope: 'volunteer', runnerId: 'V1' }),
    (err) => err.code === 'EDITION_CONFLICT'
  );

  const corrected = await syncEventDraft(changed, { scope: 'admin', runnerId: 'A1' });
  assert.equal(corrected.corrected, true);
  const stored = await eventsRepo.findByEditionNumberLean(9001);
  assert.equal(stored.status, 'corrected');
  assert.equal(stored.finishers[0].timeSeconds, 1250);
  assert.ok(stored.finishers[0].user);
  assert.equal(stored.finishers[0].genderSnapshot, '');
  const runner = await usersRepo.findByNormalizedRunnerId('syncrunner');
  assert.equal(runner.totalRuns, 1);

  const logs = await auditRepo.listRecent(10);
  assert.ok(logs.some((log) => log.action === 'event.sync'));
  assert.ok(logs.some((log) => log.action === 'event.correct'));
  assert.equal((await auditRepo.pruneOlderThan(3650)).deletedCount, 0);
});
