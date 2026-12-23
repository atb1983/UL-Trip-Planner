'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const ROOT = path.resolve(__dirname, '..');

(async () => {
  const backup = await import('./backup-mongo.mjs');
  const collections = backup.BACKUP_COLLECTIONS;

  // 1. Ephemeral collections are excluded; core app collections are included.
  for (const required of ['users', 'trips', 'gear_items', 'planned_trips', 'favourite_places']) {
    assert.ok(collections.includes(required), `backup includes ${required}`);
  }
  for (const ephemeral of ['sessions', 'rate_limits', 'push_tokens']) {
    assert.ok(!collections.includes(ephemeral), `backup excludes ${ephemeral}`);
  }
  assert.equal(new Set(collections).size, collections.length, 'no duplicate collection names');

  // 2. Database name resolution matches the documented contract.
  assert.equal(backup.dbNameFromUri('mongodb+srv://u:p@cluster.example/trip-planner?retryWrites=true'), 'trip-planner');
  assert.equal(backup.dbNameFromUri('not a uri'), '');

  // 3. Restore allowlist must accept only backup collections (source-level guard).
  const restoreSource = fs.readFileSync(path.join(ROOT, 'scripts/restore-mongo.mjs'), 'utf8');
  assert.match(restoreSource, /ALLOWED_COLLECTIONS\.has\(name\)/);
  assert.match(restoreSource, /--dry-run/);
  assert.match(restoreSource, /--yes/);

  // 4. Backup CLI exits cleanly with a usage error when no URI is given.
  let status = 0;
  try {
    execFileSync(process.execPath, ['scripts/backup-mongo.mjs', '--uri', ''], {
      cwd: ROOT,
      env: { ...process.env, MONGO_URI: '', MONGODB_URI: '' },
      stdio: 'pipe',
    });
  } catch (err) {
    status = err.status;
  }
  assert.equal(status, 2, 'missing URI exits 2');

  console.log('backup-mongo.tests.js: all assertions passed');
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
