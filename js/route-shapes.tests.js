/* route-shapes.tests.js — the edit toolbar's arithmetic + the km markers. */
'use strict';

const {
  loopBack, outAndBack, swapEnds, distanceMarkersAlong, distanceUnit,
} = require('./route-shapes.mjs');

let passed = 0;
const failures = [];
function check(cond, label) {
  if (cond) { passed++; return; }
  failures.push(label);
  console.log('  ✗ ' + label);
}
const route = () => ([
  { lat: 40.0, lon: 3.0, name: 'A', type: 'origin' },
  { lat: 40.01, lon: 3.0, name: 'B', type: 'waypt' },
  { lat: 40.02, lon: 3.0, name: 'C', type: 'dest' },
]);

console.log('route-shapes: loop back to the start');
const loop = loopBack(route());
check(loop.changed && loop.waypoints.length === 4, 'the start is appended as the closing stop');
check(loop.waypoints[3].name === 'A' && loop.waypoints[3].vias === undefined,
  'the closing stop is a copy of the start, with no shaping points of its own');
check(loopBack(route()).waypoints[0].lat === 40.0, 'the original list is not mutated');
check(loopBack([{ lat: 1, lon: 1 }]).changed === false, 'one stop has no loop');
const looped = loop.waypoints;
check(loopBack(looped).changed === false && loopBack(looped).reason === 'alreadyLoop',
  'a route that already ends where it started is left alone');
const withPlace = route().concat([{ lat: 41, lon: 3, name: 'Saved place', routing: false }]);
check(loopBack(withPlace).waypoints.length === 5, 'a non-routing place is not a stop (it is not closed on)');

console.log('route-shapes: out and back');
const back = outAndBack(route());
check(back.changed && back.waypoints.length === 5, 'the walk back adds one stop per return leg');
check(back.waypoints.map((w) => w.name).join(',') === 'A,B,C,B,A',
  'the return leg is the same stops in reverse, ending at the start');
check(back.waypoints[3].vias === undefined, 'shaping points of the way out are not walked backwards');
check(outAndBack([{ lat: 1, lon: 1 }]).changed === false, 'one stop cannot be walked back');

console.log('route-shapes: swap the ends');
const swapped = swapEnds(route());
check(swapped.changed && swapped.waypoints.map((w) => w.name).join(',') === 'C,B,A',
  'the route is walked the other way');
const shaped = route();
shaped[0].vias = [{ lat: 40.005, lon: 3.001 }, { lat: 40.008, lon: 3.0 }];
const swappedShape = swapEnds(shaped);
check(swappedShape.waypoints[2].vias.map((v) => v.lat).join(',') === '40.008,40.005',
  "a leg's shaping points reverse WITH the leg they were drawn on");
check(shaped[0].vias[0].lat === 40.005, 'the input is not mutated');
const mixed = route().concat([{ lat: 41, lon: 3, name: 'Place', routing: false }]);
check(swapEnds(mixed).waypoints[3].name === 'Place',
  'a place that is not a stop stays out of the route order');
check(swapEnds([]).changed === false, 'no stops, nothing to swap');

console.log('route-shapes: a marker every whole unit');
const straight = [[40.0, 3.0], [40.1, 3.0]];  // ~11.1 km
const kms = distanceMarkersAlong(straight, { unit: 'km' });
check(kms.length === 11, 'eleven whole kilometres are marked on 11.1 km (got ' + kms.length + ')');
check(kms[0].value === 1 && kms[10].value === 11, 'the markers count up from 1');
check(kms[0].lat > 40.0 && kms[0].lat < 40.1, 'a marker sits ON the line, not at an end');
const miles = distanceMarkersAlong(straight, { unit: 'mi' });
check(miles.length === 6 && miles[0].value === 1, 'miles are counted in miles (6 whole miles in 11.1 km)');
// A mile is 1.609 km, so the 1-mile marker sits FURTHER along than the 1-km one.
check(miles[0].lat > kms[0].lat, 'a mile marker lands on its own mile, not on a kilometre');
check(distanceMarkersAlong(straight, { unit: 'km', max: 3 }).length === 3, 'the marker count is bounded');
check(distanceMarkersAlong([[40, 3]], {}).length === 0, 'one point marks nothing');
check(distanceMarkersAlong(null, {}).length === 0, 'no line marks nothing');
const twoLegs = [[40.0, 3.0], [40.05, 3.0], [40.1, 3.0]];
check(distanceMarkersAlong(twoLegs, { unit: 'km' }).length === 11,
  'the distance keeps counting across a vertex instead of restarting');
check(distanceMarkersAlong([[40, 3], [40, 3]], {}).length === 0, 'a zero-length line marks nothing');

console.log('route-shapes: the unit');
check(distanceUnit({ isImperial: () => true }) === 'mi', 'an imperial user gets miles');
check(distanceUnit({ isImperial: () => false }) === 'km', 'a metric user gets kilometres');
check(distanceUnit(null) === 'km', 'no Units module means kilometres');

console.log('');
if (failures.length) { console.log('js/route-shapes: ' + passed + ' passed, ' + failures.length + ' failed'); process.exit(1); }
console.log('js/route-shapes: ' + passed + ' passed, 0 failed');
