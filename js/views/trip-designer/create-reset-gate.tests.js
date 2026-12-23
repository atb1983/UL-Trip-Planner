/**
 * create-reset-gate.tests.js
 *
 * The CREATE TRIP press must start a trip with nothing the previous one owned.
 * That rule lives in ONE place now — `src/stores/tripGate.mjs` (`runCreateResets`)
 * — and the designer only asks it and falls back for the plugins that did not
 * answer. `src/views/TripDesignerView.tests.js` cannot prove this: it crashes
 * (pre-existing, `td-inline-dist`) before it reaches its create-trip group, and
 * its sandbox loads neither the gear pack nor the consumption store.
 *
 * So this suite takes the SHIPPED block out of `wiring.mjs` and runs it:
 *   1. every plugin answers → the plugin's own bridge clears its state and the
 *      designer removes nothing itself (it does not own those keys any more);
 *   2. nothing answers (the designer/view sandbox) → the pinned fallbacks still
 *      clear what they always cleared;
 *   3. a partial answer → only the silent plugins fall back;
 *   4. the list the designer falls back for is the gate's list, byte for byte.
 */
'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const WIRING = path.join(__dirname, 'wiring.mjs');
const GATE = path.join(__dirname, '..', '..', '..', 'src', 'stores', 'tripGate.mjs');

let passed = 0;
let failed = 0;

function check(name, fn) {
  try {
    fn();
    passed += 1;
    console.log('  ✓ ' + name);
  } catch (err) {
    failed += 1;
    console.log('  ✗ ' + name);
    console.log('      ' + (err && err.message ? err.message : err));
  }
}

const wiringSrc = fs.readFileSync(WIRING, 'utf8');
const gateSrc = fs.readFileSync(GATE, 'utf8');

/** The shipped fresh-trip reset block, taken out of the create handler as-is. */
function extractResetBlock(src) {
  const lines = src.split('\n');
  const start = lines.findIndex((l) =>
    l.trim() === "if (typeof window !== 'undefined' && window.localStorage && !tdEditModeActive) {");
  if (start === -1) throw new Error('the fresh-trip reset block is gone from wiring.mjs');
  // The block closes at the first line that is exactly four-space `}` — every
  // statement inside it is indented deeper, so that line is the guard's own end.
  for (let i = start + 1; i < lines.length; i += 1) {
    if (lines[i] === '    }') return lines.slice(start, i + 1).join('\n');
  }
  throw new Error('the fresh-trip reset block has no closing brace');
}

/** The ids the gate declares, read from its source (the module is ESM). */
function gateResetIds(src) {
  const m = src.match(/CREATE_RESET_IDS\s*=\s*\[([^\]]*)\]/);
  if (!m) throw new Error('CREATE_RESET_IDS is gone from tripGate.mjs');
  return m[1].split(',').map((s) => s.trim().replace(/^['"]|['"]$/g, '')).filter(Boolean);
}

/** Run the shipped block against a fake window. */
function runBlock(opts) {
  opts = opts || {};
  const removed = [];
  const store = Object.assign({}, opts.seed || {});
  const calls = [];
  const window = {
    localStorage: {
      getItem: (k) => (Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null),
      setItem: (k, v) => { store[k] = String(v); },
      removeItem: (k) => { removed.push(k); delete store[k]; },
    },
  };
  if (opts.gate) window.TripGate = opts.gate(calls);
  if (opts.bridges) Object.assign(window, opts.bridges(calls));
  const ctx = vm.createContext({ window, console, Array, String, Object, JSON, isFinite, isNaN, Math });
  // The handler resolves the ONE draft key before this block (the write below
  // needs it too); the block reads that binding.
  vm.runInContext("var tdEditModeActive = false; var _tdDraftKey = 'td_shell_designer_draft';", ctx,
    { filename: 'wiring.mjs' });
  vm.runInContext(extractResetBlock(wiringSrc), ctx, { filename: 'wiring.mjs' });
  return { removed, store, calls };
}

const block = extractResetBlock(wiringSrc);

console.log('\n1. The reset block is a gate call, not a key list');

check('it asks `runCreateResets()` before it touches any key', () => {
  const gateAt = block.indexOf('runCreateResets()');
  const firstRemove = block.indexOf('removeItem(');
  if (gateAt === -1) throw new Error('the block never asks the gate');
  if (firstRemove !== -1 && firstRemove < gateAt) throw new Error('a key is removed before the gate is asked');
});

check('every direct removal sits inside a silent-plugin guard', () => {
  const ids = gateResetIds(gateSrc);
  const lines = block.split('\n');
  let guard = null;
  lines.forEach((line, i) => {
    const g = line.match(/_resetSilent\.indexOf\('([^']+)'\)/);
    if (g) {
      guard = g[1];
      if (ids.indexOf(guard) === -1) throw new Error('guard names an id the gate does not own: ' + guard);
    }
    if (line.indexOf('removeItem(') !== -1 && !guard) {
      throw new Error('removeItem outside a guard at block line ' + (i + 1));
    }
  });
});

check('the fallback list is the gate’s list, in the gate’s order', () => {
  const declared = block.match(/_resetSilent\s*=\s*\[([^\]]*)\]/);
  if (!declared) throw new Error('the block no longer states the list it falls back for');
  const wiringIds = declared[1].split(',').map((s) => s.trim().replace(/^'|'$/g, '')).filter(Boolean);
  const ids = gateResetIds(gateSrc);
  if (wiringIds.join('|') !== ids.join('|')) {
    throw new Error('wiring falls back for [' + wiringIds.join(', ') + '] but the gate owns [' + ids.join(', ') + ']');
  }
});

check('the handler resolves the draft key once, before the block', () => {
  const declAt = wiringSrc.indexOf('var _tdDraftKey =');
  const blockAt = wiringSrc.indexOf(extractResetBlock(wiringSrc));
  if (declAt === -1) throw new Error('the handler no longer resolves the draft key through the seam');
  if (blockAt !== -1 && declAt > blockAt) throw new Error('the block runs before the draft key is resolved');
  const write = wiringSrc.match(/setItem\(_tdDraftKey[^)]*\)/);
  if (!write) throw new Error('the deploy no longer writes the seam key');
  const readBack = /_tdLocalSaveOk = window\.localStorage\.getItem\(_tdDraftKey\) !== null/.test(wiringSrc);
  if (!readBack) throw new Error('the deploy claims a save without reading the blob back');
});

check('there is no dead code left in the block', () => {
  if (/if\s*\(\s*false\s*\)/.test(block)) throw new Error('an `if (false)` block is still sitting in the reset');
});

console.log('\n2. Every plugin answers: its own bridge clears its state');

check('the bridges run and the designer removes nothing', () => {
  const seen = [];
  const res = runBlock({
    seed: {
      td_gear_checklist: '["water"]',
      td_gear_used_state: '{}',
      td_hnp_consumption_state: '{}',
      td_hnp_plan_adjust: '{}',
      td_camp_checklist: '{}',
      td_at_scope: '1',
    },
    gate: (calls) => ({
      runCreateResets: () => {
        calls.push('gate');
        // The real gate asks each bridge; the fake does the same so the block's
        // contract (bridge in, no keys) is what is being proven.
        seen.push('gate');
        return { ran: ['gear.pack', 'hnp.planAdjust', 'hnp.consumption', 'camp.checklist', 'at.keys'], missing: [], failed: [] };
      },
    }),
    bridges: (calls) => ({
      gearPackChecklistProgress: {
        resetTripPack: () => calls.push('pack'),
        clearTripScoped: () => calls.push('ghost'),
      },
      HydrationScenarioCalculator: { resetPlanAdjust: () => calls.push('adjust') },
      hnpConsumptionStore: { resetConsumption: () => calls.push('consume') },
      AT_ACTIVE_TRIP_KEYS: ['td_at_scope'],
    }),
  });
  if (res.calls.indexOf('gate') === -1) throw new Error('the gate was never asked');
  if (res.removed.length !== 0) {
    throw new Error('the designer removed a plugin key the gate already cleared: ' + res.removed.join(', '));
  }
});

console.log('\n3. No plugin answers: the pinned fallbacks still clear what they always did');

check('the legacy keys are cleared when the gate is not published', () => {
  const res = runBlock({
    seed: {
      td_gear_checklist: '["water"]',
      td_gear_used_state: '{}',
      gear_checklist_state: '{}',
      td_hnp_consumption_state: '{}',
      td_camp_checklist: '{}',
      td_at_scope: '1',
    },
    bridges: () => ({ AT_ACTIVE_TRIP_KEYS: ['td_at_scope'] }),
  });
  ['td_gear_checklist', 'td_gear_used_state', 'gear_checklist_state',
    'td_hnp_consumption_state', 'td_camp_checklist', 'td_at_scope'].forEach((k) => {
    if (res.removed.indexOf(k) === -1) throw new Error('the fresh create did not clear ' + k);
  });
});

check('the fallback never deletes the draft the create is about to write', () => {
  // `AT_ACTIVE_TRIP_KEYS[0]` is the deployed draft. This is the fresh-create
  // reset: removing it here is how a saved trip ends up with no blob for the
  // Trip Dialer to read.
  const res = runBlock({
    seed: { td_shell_designer_draft: '{"created":true}', td_at_other: '1' },
    bridges: () => ({ AT_ACTIVE_TRIP_KEYS: ['td_shell_designer_draft', 'td_at_other'] }),
  });
  if (res.removed.indexOf('td_shell_designer_draft') !== -1) {
    throw new Error('the create reset removed the draft it exists to write');
  }
  if (res.removed.indexOf('td_at_other') === -1) {
    throw new Error('and the rest of the Active Trip set must still be cleared');
  }
});

check('the gear ghost clear still runs when the pack does not answer', () => {
  const res = runBlock({ bridges: (c) => ({ gearPackChecklistProgress: { clearTripScoped: () => c.push('ghost') } }) });
  if (res.calls.indexOf('ghost') === -1) {
    throw new Error('the ghost-packed items of the last trip survived the create (recorded: '
      + JSON.stringify(res.calls) + ', removed: ' + JSON.stringify(res.removed) + ')');
  }
});

console.log('\n4. A partial answer falls back only for the silent plugin');

check('an answered plugin keeps its keys; a silent one is cleared here', () => {
  const res = runBlock({
    seed: { td_gear_checklist: '["water"]', td_hnp_consumption_state: '{ "a": 1 }' },
    gate: () => ({ runCreateResets: () => ({ ran: ['gear.pack'], missing: ['hnp.consumption'], failed: [] }) }),
    bridges: () => ({ gearPackChecklistProgress: { resetTripPack: () => {}, clearTripScoped: () => {} } }),
  });
  if (res.removed.indexOf('td_gear_checklist') !== -1) {
    throw new Error('the pack answered, yet the designer removed its checklist anyway');
  }
  if (res.removed.indexOf('td_hnp_consumption_state') === -1) {
    throw new Error('the consumption store was silent, so its key must be cleared here');
  }
});

console.log('\n5. The deploy writes a trip identity the buckets can file under');

check('CREATE writes a tripId, and an EDIT carries it (with createdAt)', () => {
  // Without an id, `mealTripKey` falls back to origin|destination|startDate —
  // the same string for any two trips from the same place on the same day, so a
  // brand-new trip opened with the previous one's meals (user report 2026-12-05).
  const writesTripId = /tripId:\s*_tdTripId|tripId: _tdTripId/.test(wiringSrc) || /_tdTripId/.test(wiringSrc);
  if (!writesTripId) throw new Error('the deploy no longer mints a tripId');
  if (!/tdEditModeActive && _tdPrevCreated && typeof _tdPrevCreated\.tripId === 'string'/.test(wiringSrc)) {
    throw new Error('an edit no longer carries the tripId — the edited trip would be a stranger to its own meals');
  }
  if (!/createdAt:\s*\(tdEditModeActive && _tdPrevCreated/.test(wiringSrc)) {
    throw new Error('an edit re-stamps createdAt, which is the trip identity the gate reads');
  }
  // The migration rides the same two moments: the EDIT carries a legacy trip's
  // buckets onto its new id, and the write proves the id is live, so the
  // fingerprint buckets nothing can address any more are pruned.
  if (!/carryTripIdentity\(_tdPrevTrip, draft\)/.test(wiringSrc)) {
    throw new Error('an edit no longer carries the meal buckets across the identity change');
  }
  if (!/carryPlanAdjustIdentity\(_tdPrevTrip, draft\)/.test(wiringSrc)) {
    throw new Error('an edit no longer carries the stepped amounts across the identity change');
  }
  if (!/pruneLegacyBuckets\(draft\)/.test(wiringSrc) || !/pruneLegacyPlanAdjust\(draft\)/.test(wiringSrc)) {
    throw new Error('the create no longer prunes the orphaned fingerprint buckets');
  }
  // A RE-SAVED TRIP IS A NEW COMMITMENT OF ITS CONDITIONS: the edit re-prices
  // the plan here (a repaint must not, which is what the snapshot is for).
  if (!/recalculateTripPlan\(draft\)/.test(wiringSrc)) {
    throw new Error('a re-saved trip no longer re-prices its hydration plan');
  }
  if (!/td:hydration-changed/.test(wiringSrc)) {
    throw new Error('the re-priced plan is not announced to the surfaces that quote it');
  }
});

console.log('\n6. An edit is not a create');

check('an edit leaves every key alone', () => {
  const removed = [];
  const store = { td_gear_checklist: '["water"]' };
  const window = {
    localStorage: {
      getItem: (k) => store[k] || null,
      setItem: (k, v) => { store[k] = v; },
      removeItem: (k) => { removed.push(k); delete store[k]; },
    },
    TripGate: { runCreateResets: () => { removed.push('gate-ran'); return { ran: [], missing: [], failed: [] }; } },
  };
  const ctx = vm.createContext({ window, console, Array, String, Object, JSON, isFinite, isNaN, Math });
  vm.runInContext('var tdEditModeActive = true;', ctx, { filename: 'wiring.mjs' });
  vm.runInContext(block, ctx, { filename: 'wiring.mjs' });
  if (removed.length !== 0) throw new Error('editing a trip cleared ' + removed.join(', '));
});

console.log('\n7. The gear autofill arms on create only, after the draft is written');

check('the create handler arms autofill only for a new trip, after the save', () => {
  const saveAt = wiringSrc.indexOf('_tdLocalSaveOk = window.localStorage.getItem(_tdDraftKey) !== null');
  const armAt = wiringSrc.indexOf('window.gearPackChecklistProgress.armAutofillOnCreate()');
  if (saveAt === -1 || armAt === -1 || armAt < saveAt) {
    throw new Error('the creation autofill must be armed after the new draft is written');
  }
  const guard = wiringSrc.slice(Math.max(0, armAt - 300), armAt);
  if (!/_tdLocalSaveOk && !tdEditModeActive/.test(guard)) {
    throw new Error('the creation autofill is not guarded by a successful new-trip save');
  }
});

check('a resumed created draft is treated as an existing trip', () => {
  const mountSrc = fs.readFileSync(path.join(__dirname, 'mount.mjs'), 'utf8');
  if (!/resumeExistingDraft\s*=\s*!!\(_resumeExisting && _resumeExisting\.created\)/.test(mountSrc)) {
    throw new Error('a resumed created draft is no longer detected');
  }
  if (!/tdEditModeActive = editActivePending \|\| resumeExistingDraft/.test(mountSrc)) {
    throw new Error('a resumed created draft is no longer guarded from fresh-create resets');
  }
});

console.log('\ncreate-reset-gate tests: ' + passed + ' passed / ' + failed + ' failed');
process.exit(failed ? 1 : 0);
