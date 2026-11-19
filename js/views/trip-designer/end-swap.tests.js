// Focused suite for the endpoint swap.
//
// User report 2026-11-19: a two-point chain (Ciudad Real → madrid) disabled
// "Move left" on the destination with "Nothing before it to swap with", although
// the START is its left neighbour. The fix lets the two ends trade places, which
// reverses the route; only a far end with no coordinates stays blocked.
//
// The FIELD NAMES are part of the contract: the start lives in origin /
// originName / originLat / originLon and the end in destination / destinationName
// / destinationLat / destinationLon (draft.mjs persists exactly that list).
// Reading `destLat` here is how a fix looks right and changes nothing.
//
// tdMoveRouteEnd lives in wiring.mjs, which the designer suite cannot reach (it
// aborts earlier), so this slices the one function and runs it against a state
// stub — the same approach map.tests.js uses.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const wiringSrc = fs.readFileSync(path.join(__dirname, 'wiring.mjs'), 'utf8');
const START = 'globalThis.tdMoveRouteEnd = function';
const start = wiringSrc.indexOf(START);
if (start === -1) throw new Error('tdMoveRouteEnd is not defined in wiring.mjs');
const fnSrc = wiringSrc.slice(start, wiringSrc.indexOf('\n};', start) + 3);

let passed = 0;
const failures = [];
function check(name, fn) {
  try {
    fn();
    passed++;
    process.stdout.write('  \u2713 ' + name + '\n');
  } catch (err) {
    failures.push(name + ': ' + err.message);
    process.stdout.write('  \u2717 ' + name + '\n');
  }
}

function load(state, opts) {
  opts = opts || {};
  const seen = { invalidated: 0, rendered: 0, refreshed: 0 };
  const ctx = {
    globalThis: {},
    window: {},
    // Called as BARE globals by the module, so they are context properties.
    tdGetState: () => state,
    tdInvalidateInlineRoute: () => { seen.invalidated++; },
    tdRenderLocationPills: () => { seen.rendered++; },
    tdScheduleInspectorRefresh: () => { seen.refreshed++; },
    Object, Number, Array, Math, String, isFinite,
  };
  vm.createContext(ctx);
  vm.runInContext(fnSrc, ctx);
  const pills = opts.pills || [];
  const canvas = {
    querySelector: (sel) => (sel === '#td-extra-dests'
      ? { querySelectorAll: () => pills }
      : null),
  };
  return { fn: ctx.globalThis.tdMoveRouteEnd, canvas, state, seen };
}

function pair() {
  return {
    origin: 'Ciudad Real, ES', originName: 'Ciudad Real, ES',
    originLat: 38.98, originLon: -3.93,
    destination: 'madrid', destinationName: 'madrid',
    destinationLat: 40.41, destinationLon: -3.7,
    destinations: [],
  };
}

check('move left on the destination swaps it with the start', () => {
  const state = pair();
  const t = load(state);
  assert.equal(t.fn(t.canvas, 'destination', -1), true, 'the move is allowed');
  assert.equal(state.origin, 'madrid', 'the end is now the start');
  assert.equal(state.originName, 'madrid');
  assert.equal(state.originLat, 40.41);
  assert.equal(state.originLon, -3.7);
  assert.equal(state.destination, 'Ciudad Real, ES', 'and the start is now the end');
  assert.equal(state.destinationName, 'Ciudad Real, ES');
  assert.equal(state.destinationLat, 38.98);
  assert.equal(state.destinationLon, -3.93);
  assert.equal(t.seen.invalidated, 1, 'a derived route is dropped: the chain changed');
  assert.equal(t.seen.rendered, 1, 'the pills repaint from the new order');
  assert.equal(t.seen.refreshed, 1, 'the inspector follows');
});

check('move right on the start is the same swap', () => {
  const state = pair();
  const t = load(state);
  assert.equal(t.fn(t.canvas, 'origin', 1), true, 'the move is allowed');
  assert.equal(state.origin, 'madrid');
  assert.equal(state.destination, 'Ciudad Real, ES');
});

check('an end without coordinates keeps the move blocked', () => {
  const state = pair();
  delete state.destinationLat;
  delete state.destinationLon;
  const t = load(state);
  assert.equal(t.fn(t.canvas, 'destination', -1), false, 'nothing located to trade with');
  assert.equal(state.origin, 'Ciudad Real, ES', 'and nothing was moved');
  assert.equal(state.destination, 'madrid');
  assert.equal(t.seen.invalidated, 0, 'a refused move does not drop the route');
});

check('a stop between the ends still swaps with the STOP, not the far end', () => {
  const state = pair();
  state['destination-1'] = 'Valdepenas';
  state['destination-1Name'] = 'Valdepenas';
  state['destination-1Lat'] = 38.76;
  state['destination-1Lon'] = -3.38;
  state.destinations = ['Valdepenas'];
  const t = load(state, { pills: [{}] });
  assert.equal(t.fn(t.canvas, 'destination', -1), true, 'the stop move still happens');
  assert.equal(state.origin, 'Ciudad Real, ES', 'the start is not involved when a stop exists');
  assert.equal(state.destination, 'Valdepenas', 'the end takes the stop, with its coordinates');
  assert.equal(state.destinationLat, 38.76);
  assert.equal(state.destinationLon, -3.38);
  assert.equal(state['destination-1'], 'madrid', 'and the old end becomes that stop');
  assert.equal(state['destination-1Lat'], 40.41);
  // The list mirrors the SLOT, and the slot now holds the old end — the place
  // the user just moved into that stop position.
  assert.equal(state.destinations[0], 'madrid', 'the stop list mirrors the slot');
});

process.stdout.write(`\n${passed} passed, ${failures.length} failed\n`);
failures.forEach((f) => process.stdout.write('  - ' + f + '\n'));
process.exit(failures.length ? 1 : 0);
