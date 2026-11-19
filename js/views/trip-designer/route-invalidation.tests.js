/**
 * js/views/trip-designer/route-invalidation.tests.js
 *
 * A roadmap edit invalidates the route applied to it (user request 2026-11-19:
 * "if roadmap changes i.e. adding a new waypoint, we need to update this as it
 * becomes a 'manual' route. the directions is no longer valid and it needs to be
 * recalculated, the estimation of time to complete, elevations won't be the
 * same").
 *
 * The rule is exercised on the REAL functions sliced out of map.mjs:
 *   • `tdRouteChainSignature` — the identity of the chain a route describes;
 *   • `tdInvalidateInlineRoute` — which route (if any) that chain change drops.
 *
 * Run: node js/views/trip-designer/route-invalidation.tests.js
 */

'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const mapSrc = fs.readFileSync(path.join(__dirname, 'map.mjs'), 'utf8');

function slice(marker) {
  const start = mapSrc.indexOf(marker);
  if (start === -1) throw new Error('slice marker missing: ' + marker);
  const end = mapSrc.indexOf('\n};', start);
  return mapSrc.slice(start, end + 3);
}

const sigSrc = slice('globalThis.tdRouteChainSignature = function');
const invSrc = slice('globalThis.tdInvalidateInlineRoute = function');

let passed = 0;
let failed = 0;
function check(msg, cond) {
  if (cond) { passed++; return; }
  failed++;
  console.log('  ✗ ' + msg);
}
function group(name, fn) {
  console.log('\n' + name);
  fn();
}

const APPLIED = [{ lat: 40.1, lon: -3.1 }, { lat: 40.25, lon: -3.25 }, { lat: 40.4, lon: -3.4 }];
const EDITED = APPLIED.concat([{ lat: 40.5, lon: -3.5 }]);

/**
 * Run the real invalidation over a stub canvas.
 * `appliedPoints` is the chain the route was measured for; `currentPoints` is
 * the chain the roadmap holds now.
 */
function invalidate(opts) {
  const o = opts || {};
  const chain = { points: o.appliedPoints || APPLIED };
  const state = Object.assign({
    routeId: 'sr-1',
    routeName: 'Saved route',
    distance: 12.5,
    distanceSource: 'route',
    ascent: 140,
    roundTrip: false,
    transportMode: 'cycle',
  }, o.state || {});
  const chip = { hidden: false };
  const canvasEl = {
    _tdRoute: o.route === undefined ? { id: 'sr-1', name: 'Saved route', inline: false } : o.route,
    _tdRouteChainSig: null,
    _tdRouteFieldBackup: o.backup === undefined
      ? { applied: { distance: 12.5, ascent: 140 } }
      : o.backup,
    querySelector: (sel) => (sel === '#td-route-applied' ? chip : null),
  };
  const calls = [];
  const ctx = {
    globalThis: {},
    window: { RouteUiHelpers: { orderedTripPoints: () => chain.points } },
    tdGetState: () => state,
    tdRefreshRouteDistance: () => calls.push('distance'),
    tdRefreshRouteActions: () => calls.push('actions'),
    tdRefreshCompletion: () => calls.push('completion'),
    tdRefreshCanvasMapPreview: () => calls.push('preview'),
    tdRefreshAddStopCap: () => calls.push('addStop'),
    tdRefreshRouteBarMode: () => calls.push('barMode'),
    Object, Number, String, Array, Math, isFinite, console,
  };
  vm.createContext(ctx);
  vm.runInContext(sigSrc, ctx);
  // The module publishes through `globalThis`, which the harness stubs with a
  // plain object, so mirror it onto the sandbox global the bare call sites use
  // (a browser's `globalThis` IS the global, so production needs no mirror).
  ctx.tdRouteChainSignature = ctx.globalThis.tdRouteChainSignature;
  vm.runInContext(invSrc, ctx);
  if (o.baseline !== 'none') {
    canvasEl._tdRouteChainSig = ctx.globalThis.tdRouteChainSignature(state);
  }
  chain.points = o.currentPoints || APPLIED;
  ctx.globalThis.tdInvalidateInlineRoute(canvasEl);
  return { canvasEl, state, chip, calls };
}

group('route invalidation: a changed roadmap makes the route manual', () => {
  // (a) The chain the route was applied for is unchanged → the route stays.
  const same = invalidate({ currentPoints: APPLIED });
  check('an unchanged chain keeps the applied route', !!same.canvasEl._tdRoute);
  check('an unchanged chain keeps the library association', same.state.routeId === 'sr-1');
  check('an unchanged chain leaves the route numbers alone', same.state.distance === 12.5);

  // (b) A waypoint was added → the route described a chain that no longer
  //     exists: it is dropped, and the trip falls back to manual estimates.
  const edited = invalidate({ currentPoints: EDITED });
  check('an added waypoint drops the applied route', edited.canvasEl._tdRoute === null);
  // The IDENTIFIER survives the drop (user request 2026-11-19: "if route is
  // already saved, we should say update instead of save"): the library entry
  // still exists, so the Save CTA must be able to offer Update and re-save into
  // that same record rather than writing a duplicate. What the trip stops
  // claiming is the route GEOMETRY, not the record's identity.
  check('the trip keeps the record id so the CTA can offer Update',
    edited.state.routeId === 'sr-1' && edited.state.route === null);
  check('the route name goes with it', edited.state.routeName === '');
  check('the route distance is cleared so the chain is measured instead',
    edited.state.distance === null);
  check('the route ascent is cleared', edited.state.ascent === 0);
  check('the field backup is dropped (it described the old chain)',
    edited.canvasEl._tdRouteFieldBackup === null);
  check('the applied card is hidden', edited.chip.hidden === true);
  check('the time estimate is recomputed from the new chain',
    edited.calls.indexOf('completion') !== -1);

  // (c) No baseline (a route applied before this rule existed): staleness cannot
  //     be proven, so nothing is dropped on a signature alone.
  const unknown = invalidate({ currentPoints: EDITED, baseline: 'none' });
  check('an unknown baseline keeps the route rather than guessing',
    !!unknown.canvasEl._tdRoute);

  // (d) An inline (calculated) route still drops on any chain change, baseline
  //     or not — the pre-existing rule is unchanged.
  const inline = invalidate({
    route: { inline: true, name: 'Calculated' },
    currentPoints: EDITED,
    baseline: 'none',
    backup: null,
  });
  check('an inline calculated route is still dropped', inline.canvasEl._tdRoute === null);

  // (e) The signature is what makes (a) and (b) different: a point move must
  //     change it, and an unchanged chain must not.
  const sigCtx = {
    globalThis: {},
    window: { RouteUiHelpers: { orderedTripPoints: () => APPLIED } },
    Object, Number, String, Array, Math, isFinite, console,
  };
  vm.createContext(sigCtx);
  vm.runInContext(sigSrc, sigCtx);
  const base = sigCtx.globalThis.tdRouteChainSignature({ transportMode: 'cycle', roundTrip: false });
  sigCtx.window.RouteUiHelpers.orderedTripPoints = () => EDITED;
  const moved = sigCtx.globalThis.tdRouteChainSignature({ transportMode: 'cycle', roundTrip: false });
  check('a new waypoint changes the chain signature', base !== moved);
  sigCtx.window.RouteUiHelpers.orderedTripPoints = () => APPLIED;
  const again = sigCtx.globalThis.tdRouteChainSignature({ transportMode: 'cycle', roundTrip: false });
  check('the same chain produces the same signature', base === again);
  const bus = sigCtx.globalThis.tdRouteChainSignature({ transportMode: 'bus', roundTrip: false });
  check('a different transport is a different chain', base !== bus);
  const round = sigCtx.globalThis.tdRouteChainSignature({ transportMode: 'cycle', roundTrip: true });
  check('the trip shape is part of the signature', base !== round);
});

console.log('\n' + passed + ' passed, ' + failed + ' failed');
process.exit(failed === 0 ? 0 : 1);
