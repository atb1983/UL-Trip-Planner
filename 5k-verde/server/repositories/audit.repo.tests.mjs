import test from 'node:test';
import assert from 'node:assert/strict';
import { createAuditRepo } from './audit.repo.mjs';

test('auditRepo creates logs and lists recent bounded entries', async () => {
  const calls = [];
  const Model = {
    async create(entry) {
      calls.push(['create', entry]);
      return entry;
    },
    find(query) {
      calls.push(['find', query]);
      return {
        sort(sort) {
          calls.push(['sort', sort]);
          return {
            limit(limit) {
              calls.push(['limit', limit]);
              return {
                async lean() {
                  return [{ _id: 'audit-1', action: 'event.sync', createdAt: new Date('2026-01-03T10:00:00Z') }];
                },
              };
            },
          };
        },
      };
    },
  };
  const repo = createAuditRepo(Model);
  await repo.createLog({ action: 'event.sync', summary: 'Synced event #42' });
  const rows = await repo.listRecent(500);
  assert.equal(rows[0].action, 'event.sync');
  assert.deepEqual(calls[0], ['create', { action: 'event.sync', summary: 'Synced event #42' }]);
  assert.deepEqual(calls[1], ['find', {}]);
  assert.deepEqual(calls[2], ['sort', { createdAt: -1 }]);
  assert.deepEqual(calls[3], ['limit', 100]);

  await repo.listRecent(0);
  assert.deepEqual(calls[6], ['limit', 50]);
});
