'use strict';

/**
 * server/rpc/sync-revisions.tests.js — per-domain change counters.
 *
 * The browser uses these counters to decide which mirrors to revalidate on a
 * foreground pass. The important properties are: an absent domain reads as 0,
 * a bump increments only its own domain, and reads are scoped by user.
 */

const assert = require('node:assert/strict');
const {
  SYNC_DOMAINS,
  SYNC_REVISIONS_COLLECTION,
  mutationDomainFor,
  bumpSyncRevision,
  createSyncRevisionsHandler,
} = require('./sync-revisions');

function makeDb(seed = []) {
  const docs = seed.map((doc) => ({ ...doc, domains: { ...(doc.domains || {}) } }));
  const calls = [];
  return {
    docs,
    calls,
    collection(name) {
      assert.equal(name, SYNC_REVISIONS_COLLECTION);
      return {
        async findOne(filter) {
          calls.push(['findOne', filter]);
          const doc = docs.find((d) => d.userId === filter.userId);
          return doc ? { ...doc, domains: { ...doc.domains } } : null;
        },
        async updateOne(filter, update, options) {
          calls.push(['updateOne', filter, update, options]);
          let doc = docs.find((d) => d.userId === filter.userId);
          if (!doc) {
            doc = { ...(update.$setOnInsert || {}), ...filter, domains: { ...(update.$setOnInsert && update.$setOnInsert.domains || {}) } };
            docs.push(doc);
          }
          // Mirror real Mongo $inc semantics for dot-paths like "domains.crew".
          for (const [key, amount] of Object.entries(update.$inc || {})) {
            if (!key.startsWith('domains.')) continue;
            const domain = key.slice('domains.'.length);
            if (!domain) continue;
            doc.domains[domain] = (Number(doc.domains[domain]) || 0) + Number(amount);
          }
          return { acknowledged: true };
        },
      };
    },
  };
}

async function main() {
  // Method → domain mapping. Only real mutators that affect a registered
  // domain are listed; a read or an unrelated method must not bump anything.
  assert.equal(mutationDomainFor('saveCrewMember'), 'crew');
  assert.equal(mutationDomainFor('savePlannedTrip'), 'plannedTrips');
  assert.equal(mutationDomainFor('saveSavedRoute'), 'savedRoutes');
  assert.equal(mutationDomainFor('saveFavouritePlace'), 'favourites');
  assert.equal(mutationDomainFor('addGearItemServer'), 'gear');
  assert.equal(mutationDomainFor('getCrewMembers'), '', 'a read never bumps a revision');
  assert.equal(mutationDomainFor(''), '');
  assert.equal(mutationDomainFor(null), '');
  for (const domain of ['gear', 'favourites', 'plannedTrips', 'crew', 'savedRoutes']) {
    assert.ok(SYNC_DOMAINS.includes(domain), `the registry knows ${domain}`);
  }

  // 1. An absent row reads as zeros for every known domain.
  {
    const db = makeDb();
    const handler = createSyncRevisionsHandler({ getDb: () => db });
    const revisions = await handler.execute('getSyncRevisions', [], 'user-a');
    assert.deepEqual(revisions,
      { gear: 0, favourites: 0, plannedTrips: 0, crew: 0, savedRoutes: 0 });
  }

  // 2. A bump increments exactly one domain and is upserted on first use.
  {
    const db = makeDb();
    await bumpSyncRevision(db, 'user-a', 'crew', new Date('2026-01-01T00:00:00Z'));
    await bumpSyncRevision(db, 'user-a', 'crew');
    await bumpSyncRevision(db, 'user-a', 'gear');

    // Pin the real Mongo $inc shape: dot-path ("domains.crew"), not a nested
    // object ({ domains: { crew: 1 } }) which Mongo rejects as non-numeric.
    const bumpCalls = db.calls.filter((c) => c[0] === 'updateOne');
    assert.equal(bumpCalls.length, 3);
    assert.deepEqual(bumpCalls[0][2].$inc, { 'domains.crew': 1 });
    assert.deepEqual(bumpCalls[2][2].$inc, { 'domains.gear': 1 });

    const handler = createSyncRevisionsHandler({ getDb: () => db });
    const revisions = await handler.execute('getSyncRevisions', [], 'user-a');
    assert.equal(revisions.crew, 2);
    assert.equal(revisions.gear, 1);
    assert.equal(revisions.savedRoutes, 0);
    assert.equal(db.docs.length, 1, 'one revision document per user');
  }

  // 3. Revisions are per user: another account does not see them.
  {
    const db = makeDb([{ userId: 'user-b', domains: { crew: 9 } }]);
    const handler = createSyncRevisionsHandler({ getDb: () => db });
    const revisions = await handler.execute('getSyncRevisions', [], 'user-a');
    assert.equal(revisions.crew, 0);
    const other = await handler.execute('getSyncRevisions', [], 'user-b');
    assert.equal(other.crew, 9);
  }

  // 4. Fail closed.
  {
    const handler = createSyncRevisionsHandler({ getDb: () => makeDb() });
    await assert.rejects(() => handler.execute('getSyncRevisions', [], ''), /user ID is required/);
    await assert.rejects(() => handler.execute('nope', [], 'user-a'), /Unsupported/);
    assert.equal(await bumpSyncRevision(null, 'user-a', 'crew'), false);
    assert.equal(await bumpSyncRevision({}, '', 'crew'), false);
    assert.equal(await bumpSyncRevision({}, 'user-a', ''), false);
  }

  console.log('sync-revisions.tests.js: all assertions passed');
}

main().catch((error) => {
  console.error('sync-revisions.tests.js FAILED:', error);
  process.exit(1);
});
