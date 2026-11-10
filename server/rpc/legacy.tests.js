'use strict';

/**
 * server/rpc/legacy.tests.js — PR-A8 slice 7 RPC coverage gate.
 *
 * The legacy VM-context bridge (server/rpc/legacy.js) is RETIRED — every
 * allowlisted RPC method is now claimed by a domain handler. This file
 * enforces that completeness contract:
 *
 *   1. Completeness gate — every allowlisted method is claimed by EXACTLY
 *      ONE domain handler. No gaps (an allowlisted method with no handler
 *      would 500 with METHOD_NOT_REGISTERED) and no overlaps (two handlers
 *      claiming one method would make dispatch order decide behavior).
 *   2. Retired-bridge guard — a `context[method]`-style function may still
 *      exist on the legacy compatibility context (server.js still wires
 *      some for classic-script global callers), but the RPC transport must
 *      NEVER dispatch through it. The inventory file must not be revived.
 */

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const { rpcSchemas } = require('../rpc-schemas');
const { LOGIC_RULE_METHODS } = require('./logic-rules');
const { GEAR_METHODS } = require('./gear-items');
const { CREW_METHODS } = require('./crew');
const { FAVOURITE_METHODS } = require('./favourites');
const { TRIP_STATE_METHODS } = require('./trip-state');
const { PLANNED_TRIP_METHODS } = require('./planned-trips');
const { SAVED_ROUTE_METHODS } = require('./saved-routes');
const { SYNC_REVISIONS_METHODS } = require('./sync-revisions');
const { GEAR_LOGIC_METHODS } = require('./gear-logic');
const { ASTRO_METHODS } = require('./astro');
const { LOCATION_METHODS } = require('./location');
// PR-A8 slice 7 — the remaining legacy-bridged RPCs live in these handlers.
const { WEATHER_METHODS } = require('./weather');
const { RENDER_METHODS } = require('./render');
const { JOURNAL_METHODS } = require('./journal');
const { USER_METHODS } = require('./user');
const { MISC_METHODS } = require('./misc');
const { POI_METHODS } = require('./pois');

async function run() {
  // ── 1. Completeness gate ──────────────────────────────────────────
  const domainMethods = new Set([
    ...LOGIC_RULE_METHODS,
    ...GEAR_METHODS,
    ...CREW_METHODS,
    ...FAVOURITE_METHODS,
    ...TRIP_STATE_METHODS,
    ...PLANNED_TRIP_METHODS,
    ...SAVED_ROUTE_METHODS,
    ...SYNC_REVISIONS_METHODS,
    ...GEAR_LOGIC_METHODS,
    ...ASTRO_METHODS,
    ...LOCATION_METHODS,
    ...WEATHER_METHODS,
    ...RENDER_METHODS,
    ...JOURNAL_METHODS,
    ...USER_METHODS,
    ...MISC_METHODS,
    ...POI_METHODS,
  ]);

  const allowlist = new Set(Object.keys(rpcSchemas));

  // No duplicates within the domain set (a method claimed by two handlers
  // would make dispatch order decide behavior).
  assert.equal(domainMethods.size,
    [...LOGIC_RULE_METHODS, ...GEAR_METHODS, ...CREW_METHODS, ...FAVOURITE_METHODS,
      ...TRIP_STATE_METHODS, ...PLANNED_TRIP_METHODS, ...SAVED_ROUTE_METHODS, ...SYNC_REVISIONS_METHODS,
      ...GEAR_LOGIC_METHODS, ...ASTRO_METHODS, ...LOCATION_METHODS,
      ...WEATHER_METHODS, ...RENDER_METHODS, ...JOURNAL_METHODS, ...USER_METHODS,
      ...MISC_METHODS, ...POI_METHODS].length,
    'no method may be claimed by more than one domain handler');

  // No gaps: every allowlisted method is claimed by exactly one handler.
  const unclaimed = [...allowlist].filter((m) => !domainMethods.has(m));
  assert.deepEqual(unclaimed, [],
    `every allowlisted method must be claimed by a domain handler; unclaimed: ${unclaimed.join(', ')}`);

  // No orphans: handlers may not invent methods that are not allowlisted
  // (that would add a dispatchable surface).
  const orphaned = [...domainMethods].filter((m) => !allowlist.has(m));
  assert.deepEqual(orphaned, [],
    `domain handlers may not claim methods absent from the allowlist: ${orphaned.join(', ')}`);

  // ── 2. Retire-bridge guard ────────────────────────────────────────
  const legacyPath = path.join(__dirname, 'legacy.js');
  assert.ok(!fs.existsSync(legacyPath),
    'server/rpc/legacy.js must stay deleted — the VM-context bridge is retired');

  console.log(`legacy.tests.js: all assertions passed (${allowlist.size} allowlisted methods, ${domainMethods.size} domain-claimed, legacy bridge retired)`);
}

if (require.main === module) {
  run().catch((error) => {
    console.error('legacy.tests.js FAILED:', error);
    process.exitCode = 1;
  });
}

module.exports = { run };