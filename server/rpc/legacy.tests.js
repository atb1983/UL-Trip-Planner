'use strict';

/**
 * server/rpc/legacy.tests.js — PR-R2.4 legacy RPC inventory contract tests.
 *
 * Three layers:
 *   1. Completeness gate — every allowlisted method is claimed by exactly
 *      one handler: the six domain handlers ∪ the documented legacy
 *      inventory. No gaps (an allowlisted method with no handler would
 *      silently reach the old `context[method]` catch-all) and no overlaps
 *      (two handlers claiming one method would make dispatch order decide
 *      behavior).
 *   2. Inventory documentation — every legacy entry records owner,
 *      removalTarget, and a status of 'bridged' or 'missing'.
 *   3. Handler behavior — delegation through the injected context,
 *      METHOD_NOT_REGISTERED for missing context fns, fail-closed for
 *      methods not in the inventory (even when a context fn exists).
 */

const assert = require('node:assert/strict');

const { rpcSchemas } = require('../rpc-schemas');
const { LOGIC_RULE_METHODS } = require('./logic-rules');
const { GEAR_METHODS } = require('./gear-items');
const { CREW_METHODS } = require('./crew');
const { FAVOURITE_METHODS } = require('./favourites');
const { TRIP_STATE_METHODS } = require('./trip-state');
const { GEAR_LOGIC_METHODS } = require('./gear-logic');
// PR-A8 — astro domain handler (getLunarForecastData migrated out of the
// legacy bridge) participates in the completeness gate like every other
// domain handler.
const { ASTRO_METHODS } = require('./astro');
// PR-A8 slice 5 — the location domain handler (6 geo RPCs migrated out of the
// legacy bridge) also participates in the completeness gate.
const { LOCATION_METHODS } = require('./location');
const {
  LEGACY_RPC_INVENTORY,
  LEGACY_RPC_METHODS,
  createLegacyHandler,
} = require('./legacy');

async function run() {
  // ── 1. Completeness gate ──────────────────────────────────────────
  const domainMethods = new Set([
    ...LOGIC_RULE_METHODS,
    ...GEAR_METHODS,
    ...CREW_METHODS,
    ...FAVOURITE_METHODS,
    ...TRIP_STATE_METHODS,
    ...GEAR_LOGIC_METHODS,
    ...ASTRO_METHODS,
    ...LOCATION_METHODS,
  ]);

  const allowlist = new Set(Object.keys(rpcSchemas));

  // No overlap: a method claimed by both a domain handler and the legacy
  // inventory would make dispatch order decide behavior.
  const overlap = [...domainMethods].filter((m) => LEGACY_RPC_METHODS.has(m));
  assert.deepEqual(overlap, [], `no method may be claimed by both a domain handler and the legacy inventory: ${overlap.join(', ')}`);

  // No gaps: every allowlisted method is claimed by exactly one side.
  const union = new Set([...domainMethods, ...LEGACY_RPC_METHODS]);
  const unclaimed = [...allowlist].filter((m) => !union.has(m));
  assert.deepEqual(unclaimed, [],
    `every allowlisted method must be claimed by a handler (domain ∪ legacy); unclaimed: ${unclaimed.join(', ')}`);

  // No orphan inventory entries: the inventory may not invent methods that
  // are not allowlisted (that would add a dispatchable surface).
  const orphaned = [...LEGACY_RPC_METHODS].filter((m) => !allowlist.has(m));
  assert.deepEqual(orphaned, [],
    `legacy inventory may not contain methods absent from the allowlist: ${orphaned.join(', ')}`);

  // ── 2. Inventory documentation ────────────────────────────────────
  assert.equal(LEGACY_RPC_METHODS.size, Object.keys(LEGACY_RPC_INVENTORY).length,
    'LEGACY_RPC_METHODS must be the exact key set of LEGACY_RPC_INVENTORY');
  for (const [method, doc] of Object.entries(LEGACY_RPC_INVENTORY)) {
    assert.ok(doc && typeof doc === 'object', `${method} must have an inventory entry`);
    assert.equal(typeof doc.owner, 'string', `${method}.owner must be a documented owner string`);
    assert.equal(typeof doc.removalTarget, 'string', `${method}.removalTarget must be documented`);
    assert.ok(doc.owner.length > 0, `${method}.owner must not be empty`);
    assert.ok(doc.removalTarget.length > 0, `${method}.removalTarget must not be empty`);
    assert.ok(doc.status === 'bridged' || doc.status === 'missing',
      `${method}.status must be 'bridged' or 'missing'`);
  }

  // ── 3. Handler behavior ───────────────────────────────────────────
  const contextFns = {
    getSheetUrl: () => 'https://example.com/sheet',
    getAllGearHtml: async (mode) => ({ html: `gear-${mode || 'list'}` }),
  };
  const handler = createLegacyHandler({ getContext: () => contextFns });

  assert.equal(handler.canHandle('getSheetUrl'), true);
  assert.equal(handler.canHandle('getAllGearHtml'), true);
  assert.equal(handler.canHandle('getGearItems'), false, 'domain-handled methods are not legacy');
  assert.equal(handler.canHandle('not-a-method'), false);

  // Delegation passes args through and returns the context fn result.
  const sheetUrl = await handler.execute('getSheetUrl', [], 'user-a');
  assert.equal(sheetUrl, 'https://example.com/sheet');
  const gearHtml = await handler.execute('getAllGearHtml', ['compact'], 'user-a');
  assert.deepEqual(gearHtml, { html: 'gear-compact' });

  // A documented-but-missing context fn fails closed with
  // METHOD_NOT_REGISTERED (the legacy dispatcher's 500 contract).
  await assert.rejects(
    () => handler.execute('getImportProgress', [], 'user-a'),
    (error) => {
      assert.equal(error.code, 'METHOD_NOT_REGISTERED');
      assert.match(error.message, /not available on the server runtime/);
      return true;
    }
  );

  // Fail-closed: an inventory-less method must be rejected even when a
  // context fn with that name exists (the inventory is the only key to
  // the bridge — never a name match). `getCrewMembers` is a domain-handled
  // method, so it is deliberately NOT in the legacy inventory; the context
  // fake also defines it to prove the name alone grants no access.
  const greedyContext = {
    getSheetUrl: () => 'sheet',
    getCrewMembers: () => 'should-not-run',
  };
  const strictHandler = createLegacyHandler({ getContext: () => greedyContext });
  await assert.rejects(
    () => strictHandler.execute('getCrewMembers', [], 'user-a'),
    (error) => {
      assert.equal(error.code, 'METHOD_NOT_REGISTERED');
      assert.match(error.message, /not in the documented inventory/);
      return true;
    }
  );

  // Factory validation.
  assert.throws(() => createLegacyHandler({}), /requires getContext/);
  assert.throws(() => createLegacyHandler({ getContext: 'nope' }), /requires getContext/);

  console.log(`legacy.tests.js: all assertions passed (${LEGACY_RPC_METHODS.size} documented legacy methods)`);
}

if (require.main === module) {
  run().catch((error) => {
    console.error('legacy.tests.js FAILED:', error);
    process.exitCode = 1;
  });
}

module.exports = { run };
