/* route-vias.tests.js — the model behind a reshaped route line. */
'use strict';

const {
  MAX_VIAS_PER_LEG, MAX_VIAS_TOTAL, normalizeVias, viaCount, joinPoints,
  legIndexForPoint, insertVia, moveVia, removeVia, hasVias,
} = require('./route-vias.mjs');

let passed = 0;
const failures = [];
function check(cond, label) {
  if (cond) { passed++; return; }
  failures.push(label);
  console.log('  ✗ ' + label);
}
const stops = () => ([
  { lat: 40.0, lon: 3.0, name: 'A' },
  { lat: 40.01, lon: 3.0, name: 'B' },
  { lat: 40.02, lon: 3.0, name: 'C' },
]);

console.log('route-vias: cleaning what was stored');
check(normalizeVias(null).length === 0, 'no list is no vias');
check(normalizeVias([{ lat: 1, lon: 2 }, { lat: 'x', lon: 2 }, null, { lat: 91, lon: 0 }]).length === 1,
  'invalid coordinates are dropped, not stored');
check(normalizeVias([{ lat: 1, lon: 2 }, { lat: 1.00001, lon: 2.00001 }]).length === 2,
  'distinct nearby vias are both kept');
const dup = normalizeVias([{ lat: 1, lon: 2 }, { lat: 1, lon: 2 }]);
check(dup.length === 1, 'an exact duplicate is collapsed');
check(normalizeVias([{ lat: 1, lon: 2 }], 0).length === 0, 'a zero limit stores nothing');
const many = normalizeVias(Array.from({ length: MAX_VIAS_PER_LEG + 5 }, (_, i) => ({ lat: 1 + i / 1000, lon: 2 })));
check(many.length === MAX_VIAS_PER_LEG, 'one leg is bounded');
check(normalizeVias([{ lat: 1.123456789, lon: 2 }])[0].lat === 1.123457, 'stored coordinates are rounded');

console.log('route-vias: the line through the stops');
const plain = joinPoints(stops());
check(plain.length === 3, 'a route with no vias is just its stops');
check(plain[0][0] === 40.0 && plain[2][1] === 3.0, 'points are [lat, lon] in stop order');
const shaped = stops();
shaped[0].vias = [{ lat: 40.004, lon: 3.001 }, { lat: 40.008, lon: 3.0 }];
const joined = joinPoints(shaped);
check(joined.length === 5 && joined[1][0] === 40.004 && joined[2][0] === 40.008,
  "a stop's vias ride between it and the next stop, in order");
const skipped = stops();
skipped[1].routing = false;
check(joinPoints(skipped).length === 2, 'a stop that is not a routing point is not on the line');
check(joinPoints(skipped, (wp) => wp.name !== 'A').length === 1,
  "the caller's routing test decides which stops the line reaches");
check(joinPoints(null).length === 0, 'no waypoints is an empty line');

console.log('route-vias: which leg a click belongs to');
check(legIndexForPoint(stops(), { lat: 40.005, lon: 3.0 }) === 0, 'a click in the first span is leg 0');
check(legIndexForPoint(stops(), { lat: 40.015, lon: 3.0 }) === 1, 'a click in the second span is leg 1');
check(legIndexForPoint(stops(), null) === -1, 'no point is no leg');
check(legIndexForPoint([{ lat: 40, lon: 3 }], { lat: 40, lon: 3 }) === -1,
  'a single stop has no leg to shape');

console.log('route-vias: adding a point');
const one = insertVia(stops(), 0, { lat: 40.005, lon: 3.001 });
check(one.added === true && one.waypoints[0].vias.length === 1, 'a via lands on the leg it was dropped on');
check(one.waypoints[1].vias === undefined, 'the other stops are untouched');
check(stops()[0].vias === undefined, 'the input array is not mutated');
const fwd = insertVia(one.waypoints, 0, { lat: 40.009, lon: 3 });
const back = insertVia(fwd.waypoints, 0, { lat: 40.001, lon: 3 });
check(back.waypoints[0].vias.map((v) => v.lat).join(',') === '40.001,40.005,40.009',
  'vias stay ordered along the leg however they are dropped');
check(insertVia(stops(), 2, { lat: 40.03, lon: 3 }).added === false,
  'the last stop has no leg to shape');
check(insertVia(stops(), 0, { lat: 999, lon: 3 }).added === false, 'an impossible point is refused');
let full = stops();
for (let i = 0; i < MAX_VIAS_PER_LEG; i++) full = insertVia(full, 0, { lat: 40.001 + i / 1000, lon: 3.0 }).waypoints;
const overflow = insertVia(full, 0, { lat: 40.0095, lon: 3 });
check(overflow.added === false && overflow.reason === 'leg', 'a leg stops at its own bound');
// A long route can carry a full leg's worth on every leg; the ROUTE bound is
// what stops it, so fill exactly the total and try to drop one more.
const wide = Array.from({ length: 1 + MAX_VIAS_TOTAL / MAX_VIAS_PER_LEG + 1 }, (_, i) => ({ lat: 40 + i * 0.01, lon: 3 }));
for (let i = 0; i < MAX_VIAS_TOTAL / MAX_VIAS_PER_LEG; i++) {
  wide[i].vias = Array.from({ length: MAX_VIAS_PER_LEG }, (_, k) => ({ lat: 40 + i * 0.01 + (k + 1) / 10000, lon: 3 }));
}
check(viaCount(wide) === MAX_VIAS_TOTAL, 'the count walks every leg');
const total = insertVia(wide, MAX_VIAS_TOTAL / MAX_VIAS_PER_LEG, { lat: 40.056, lon: 3 });
check(total.added === false && total.reason === 'total', 'the route as a whole stops at its bound');

console.log('route-vias: moving and removing');
const moved = moveVia(one.waypoints, 0, 0, { lat: 40.0055, lon: 3.002 });
check(moved.moved === true && moved.waypoints[0].vias[0].lat === 40.0055, 'a drag rewrites the point in place');
check(moveVia(one.waypoints, 0, 5, { lat: 1, lon: 2 }).moved === false, 'moving a point that is not there is refused');
check(moveVia(one.waypoints, 0, 0, { lat: 0, lon: 999 }).moved === false, 'a drag to nowhere is refused');
const removed = removeVia(one.waypoints, 0, 0);
check(removed.removed === true && removed.waypoints[0].vias === undefined,
  'the last via takes the field with it (a clean waypoint is stored, not an empty list)');
check(removeVia(one.waypoints, 0, 3).removed === false, 'removing a point that is not there is refused');
check(hasVias(one.waypoints) && !hasVias(stops()), 'the route knows whether it was shaped');

console.log('');
if (failures.length) { console.log('js/route-vias: ' + passed + ' passed, ' + failures.length + ' failed'); process.exit(1); }
console.log('js/route-vias: ' + passed + ' passed, 0 failed');
