/**
 * local-path-snap.mjs — following downloaded OSM ways with no request
 * ==================================================================
 * Pairs with js/local-path-snap.mjs. Pins the graph, the shortest walk, the
 * endpoint stubs and — most importantly — the cases where it must REFUSE to
 * pretend: no ways, disconnected ways, or stops too far from any way.
 *
 * Run: node js/local-path-snap.tests.js
 */

'use strict';

const {
  pathDistM,
  buildPathGraph,
  nearestNode,
  shortestWalk,
  snapPointsToWays,
  snapPointsToWaysReport,
  snapPointToWays,
  geomsNearElements
} = require('./local-path-snap.mjs');

let pass = 0;
const failures = [];
function check(cond, msg) { if (cond) pass++; else failures.push(msg); }
function report(label) {
  console.log(`\n${label}: ${pass} passed, ${failures.length} failed`);
  failures.forEach((f) => console.log('  ✗ ' + f));
  process.exitCode = failures.length ? 1 : 0;
}

// A north-south way and an east-west way that MEET at [0, 0.01].
const NORTH_SOUTH = [[0, 0], [0, 0.01], [0, 0.02]];
const EAST_WEST = [[0, 0.01], [0.01, 0.01]];
const CROSS = [NORTH_SOUTH, EAST_WEST];

console.log('local-path-snap: distances and graph');
check(Math.abs(pathDistM([0, 0], [0, 0.01]) - 1113.2) < 5, 'one hundredth of a degree of longitude at the equator is ~1113 m');
check(pathDistM([46, 7], [46, 7]) === 0, 'a point is zero metres from itself');

const graph = buildPathGraph(CROSS);
check(graph.nodes.length === 4, 'the shared meeting point is ONE node, not two');
check(nearestNode(graph, [0, 0.0005], 250) === 0, 'the nearest node is found');
check(nearestNode(graph, [5, 5], 250) === -1, 'nothing is returned when the point is out of range');

const walk = shortestWalk(graph, 0, 3);
check(Array.isArray(walk) && walk.length === 3, 'the walk crosses the shared node (0,0 → 0,0.01 → 0.01,0.01)');
check(walk[0][0] === 0 && walk[0][1] === 0, 'the walk starts at the start node');
check(walk[2][0] === 0.01, 'the walk ends at the goal node');

const isolated = buildPathGraph([[[0, 0], [0, 0.001]], [[1, 1], [1, 1.001]]]);
check(shortestWalk(isolated, 0, 3) === null, 'ways that do not touch are not connected');

console.log('local-path-snap: following the ways');
const a = [0.0001, 0.0001];
const b = [0.0001, 0.0199];
const snapped = snapPointsToWays(CROSS, [a, b], { maxSnapM: 250 });
check(Array.isArray(snapped) && snapped.length > 2, 'the line gains the way\\u2019s intermediate points (it follows, not cuts)');
check(snapped[0][0] === a[0] && snapped[0][1] === a[1], 'the line still starts at the exact waypoint (stub)');
check(snapped[snapped.length - 1][0] === b[0] && snapped[snapped.length - 1][1] === b[1],
  'and still ends at the exact waypoint (stub)');
check(snapped.some((p) => p[0] === 0 && p[1] === 0.01), 'the walk passes through the shared node');

const tooFar = snapPointsToWays(CROSS, [[2, 2], [2, 3]], { maxSnapM: 250 });
check(tooFar.length === 2, 'stops nowhere near a way keep the straight segment (no invented path)');

// The straight fallback is a LINE but not a ROUTED one, and callers must be able
// to tell: the stop list said "via mapped paths" over a straight chord while the
// far stop's ways were simply not loaded (user report 2026-12-08).
console.log('local-path-snap: saying whether the line followed anything');
const routedReport = snapPointsToWaysReport(CROSS, [a, b], { maxSnapM: 250 });
check(routedReport.routed === true, 'a walk along connected ways reports routed');
check(Array.isArray(routedReport.path) && routedReport.path.length > 2,
  'and carries the geometry that followed them');
const straightReport = snapPointsToWaysReport(CROSS, [[2, 2], [2, 3]], { maxSnapM: 250 });
check(straightReport.routed === false, 'stubs-only spans report NOT routed');
check(Array.isArray(straightReport.path) && straightReport.path.length === 2,
  'while still handing back the straight line to paint');
const emptyReport = snapPointsToWaysReport([], [a, b]);
check(emptyReport.path === null && emptyReport.routed === false,
  'no ways is no line and no routing claim');
// Two ways 1 km apart: both stops snap, nothing connects them.
const disconnected = [[[0, 0], [0, 0.01]], [[0, 0.02], [0, 0.03]]];
const disconnectedReport = snapPointsToWaysReport(disconnected, [[0, 0.0001], [0, 0.0299]], { maxSnapM: 250 });
check(disconnectedReport.routed === false && Array.isArray(disconnectedReport.path)
  && disconnectedReport.path.length === 2,
  'geometry on the device that does not CONNECT the stops is not a routed line');

// A MIXED line must say WHICH span is straight: `routed` alone is true when any
// pair followed a way, which is how a join kept a straight chord in the middle
// while the list said "via mapped paths" (user report 2026-12-08).
console.log('local-path-snap: per-leg verdicts');
const oneLeg = snapPointsToWaysReport(CROSS, [a, b], { maxSnapM: 250 });
check(Array.isArray(oneLeg.legs) && oneLeg.legs.length === 1, 'one pair is one leg');
check(oneLeg.legs[0].routed === true && oneLeg.legs[0].path.length > 2,
  'a routed leg carries its own geometry');
const mixedLegs = snapPointsToWaysReport(CROSS, [a, b, [2, 2]], { maxSnapM: 250 });
check(mixedLegs.legs.length === 2
  && mixedLegs.legs[0].routed === true && mixedLegs.legs[1].routed === false,
  'a mixed line says WHICH leg is straight, so the caller routes just that one');
check(mixedLegs.legs[1].path.length === 2 && mixedLegs.legs[1].path[0][0] === b[0],
  'the straight leg still spans its own pair, endpoints included');
check(emptyReport.legs.length === 0, 'no ways is no leg to report');

const noWays = snapPointsToWays([], [a, b]);
check(noWays === null, 'no downloaded ways means no snapped line (caller keeps its straight one)');
check(snapPointsToWays(CROSS, [a]) === null, 'one point is not a line');
check(snapPointsToWays(CROSS, null) === null, 'missing points are not a line');

console.log('local-path-snap: bounds');
const many = [];
for (let i = 0; i < 6000; i++) many.push([[0, i / 100000], [0, (i + 1) / 100000]]);
check(snapPointsToWays(many, [a, b], { maxNodes: 5000 }) === null,
  'a graph past the node cap is refused instead of freezing the map');
check(Array.isArray(snapPointsToWays(many, [a, b])),
  'a dense view past the old 5 000-node cap still snaps instead of giving up');

const mixed = snapPointsToWays(CROSS, [a, b, [2, 2]], { maxSnapM: 250 });
check(mixed.length > 3, 'a later straight pair does not discard the routed part');

console.log('local-path-snap: picking downloaded ways near the stops');
const way = (id, coords) => ({ type: 'way', id, tags: {}, geometry: coords.map(([lat, lon]) => ({ lat, lon })) });
const lists = [
  [way('near', [[0, 0], [0, 0.01]]), way('far', [[40, 40], [40, 40.01]])],
  [way('stored', [[0.001, 0], [0.001, 0.01]])]
];
const near = geomsNearElements(lists, [[0, 0], [0, 0.01]], 0.02);
check(near.length === 2, 'ways near the stops are collected from every downloaded view');
check(near.every((g) => g.length === 2), 'geometry comes back as [lat, lon] pairs');
const capped = geomsNearElements(lists, [[0, 0], [0, 0.01]], 0.02, 1);
check(capped.length === 1, 'the geometry cap is honoured');
check(geomsNearElements(lists, [[80, 80]], 0.02).length === 0, 'a stop with nothing near it collects no ways');
check(geomsNearElements([], [[0, 0]], 0.02).length === 0, 'no downloaded lists is no geometry');
check(geomsNearElements(lists, null, 0.02).length === 0, 'no stops is no geometry');

console.log('local-path-snap: snapping ONE picked point onto a way');
// A pick becomes a waypoint, so the tap has to land ON the trail it was tapped
// beside — not on the closest graph NODE, which can sit hundreds of metres away
// on the far side of a long way (user request 2026-12-09).
const eastWest = [[[0, 0], [0, 0.01]]];   // ~1.1 km of way along the equator
const thirtyOff = { lat: 0.00027, lon: 0.005 };  // ≈30 m north of its middle
const onePick = snapPointToWays(eastWest, thirtyOff);
check(onePick.snapped === true, 'a tap ~30 m off a way snaps onto it');
check(Math.abs(onePick.lat) < 1e-9 && Math.abs(onePick.lon - 0.005) < 1e-9,
  'the snapped point is the nearest place ON the segment, not a node at either end');
check(Math.abs(onePick.distM - 30) < 2, 'and it reports how far it moved (≈30 m)');
const tooFarPick = snapPointToWays(eastWest, { lat: 0.001, lon: 0.005 });
check(tooFarPick.snapped === false && tooFarPick.lat === 0.001,
  'a tap ~111 m from the way keeps its exact coordinates (a pick is not teleported)');
const pastEndPick = snapPointToWays(eastWest, { lat: 0.0002, lon: 0.0101 });
check(pastEndPick.snapped === true && Math.abs(pastEndPick.lon - 0.01) < 1e-9,
  'past a way\u2019s end the snap CLAMPS to that end — it never extrapolates');
check(snapPointToWays([], thirtyOff).snapped === false
  && snapPointToWays([], thirtyOff).distM === Infinity,
  'no downloaded ways is no snap (the caller keeps the raw tap)');
check(snapPointToWays(eastWest, { lat: NaN, lon: 0 }).snapped === false,
  'a non-finite tap is never snapped');
check(snapPointToWays(eastWest, { lat: 0.0001, lon: 0.005 }, { maxSnapM: 5 }).snapped === false,
  'the caller owns the reach: a tighter maxSnapM refuses an ~11 m offset');

report('js/local-path-snap');
