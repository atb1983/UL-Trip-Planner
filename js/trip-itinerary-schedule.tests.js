'use strict';

const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.resolve(__dirname, '..');

class T {
  constructor(){ this.passed=0; this.failed=0; this.failures=[]; }
  assert(cond,msg){ if(cond){ this.passed++; } else { this.failed++; this.failures.push(msg); console.log('  ✗ '+msg); } }
  group(name,fn){ console.log('\n'+name); return Promise.resolve(fn(this)); }
  report(){ console.log(`\n${this.passed} passed, ${this.failed} failed`); this.failures.forEach(f=>console.log('  - '+f)); return this.failed===0; }
}

function loadModule(win) {
  const src = fs.readFileSync(path.join(ROOT, 'js/trip-itinerary-schedule.mjs'), 'utf8');
  // strip ESM exports for vm eval
  const stripped = src.replace(/^export\s+(function|const|let|var)\s+/gm, '$1 ')
                      .replace(/^export\s+default\s+api;\s*$/m, '')
                      .replace(/^export\s+\{[^}]+\};?\s*$/gm, '');
  const sandbox = { window: win || {}, console, Date, Number, String, Array, Object, Math, isNaN, isFinite };
  vm.createContext(sandbox);
  vm.runInContext(stripped + '\nthis.__api = { readTripItinerarySchedule, scheduleStopForWaypoint, scheduleCampForWaypoint, formatScheduleTime, formatScheduleDateTime, deriveItinerarySchedule };', sandbox);
  return sandbox.__api;
}

(async () => {
  const t = new T();
  const api = loadModule();

  await t.group('deriveItinerarySchedule: honors first-class waypoint schedule fields', () => {
    const draft = {
      startDate: '2026-11-12',
      startTime: '07:00',
      durationDays: 1,
      route: {
        distance: 10,
        duration: 7200,
        waypoints: [
          { id: 'wp-start', name: 'Trailhead', plannedDepartureAt: '2026-11-12T07:15:00' },
          { id: 'wp-mid', name: 'Ridge', plannedArrivalAt: '2026-11-12T09:00:00', plannedDepartureAt: '2026-11-12T09:20:00', kind: 'stop', dayIndex: 0, scheduleNotes: 'scenic' },
          { id: 'wp-end', name: 'Summit', plannedArrivalAt: '2026-11-12T11:30:00' }
        ]
      }
    };
    const sched = api.deriveItinerarySchedule(draft);
    t.assert(!!sched && Array.isArray(sched.stops), 'returns schedule with stops');
    t.assert(sched.stops[0].plannedDepartureAt === '2026-11-12T07:15:00', 'start uses waypoint plannedDepartureAt');
    t.assert(sched.stops[1].plannedArrivalAt === '2026-11-12T09:00:00', 'middle uses waypoint plannedArrivalAt');
    t.assert(sched.stops[1].plannedDepartureAt === '2026-11-12T09:20:00', 'middle uses waypoint plannedDepartureAt');
    t.assert(sched.stops[1].notes === 'scenic', 'middle preserves scheduleNotes');
    t.assert(sched.stops[2].plannedArrivalAt === '2026-11-12T11:30:00', 'end uses waypoint plannedArrivalAt');
  });

  await t.group('deriveItinerarySchedule: fills missing waypoint times from derivation', () => {
    const draft = {
      startDate: '2026-11-12',
      startTime: '07:00',
      durationDays: 1,
      route: {
        duration: 3600,
        waypoints: [
          { id: 'wp-0', name: 'Start' },
          { id: 'wp-1', name: 'End' }
        ]
      }
    };
    const sched = api.deriveItinerarySchedule(draft);
    t.assert(!!sched && sched.stops.length === 2, 'returns two stops');
    t.assert(!!sched.stops[0].plannedDepartureAt, 'start departure derived');
    t.assert(!!sched.stops[1].plannedArrivalAt, 'end arrival derived');
  });

  await t.group('deriveItinerarySchedule: an overnight round trip camps at the far point and returns', () => {
    const start = '2026-11-16T11:23:00';
    const travelSec = 10320; // 2 h 52 m home
    const durationDays = 0.87; // window ends 2026-11-17T08:15
    const draft = {
      startDate: start,
      durationDays: durationDays,
      roundTrip: true,
      originName: 'A',
      destinationName: 'B',
      route: {
        distance: 12,
        duration: travelSec,
        waypoints: [
          { id: 'wp-0', name: 'A' },
          { id: 'wp-1', name: 'B' }
        ]
      }
    };
    const sched = api.deriveItinerarySchedule(draft);
    const startMs = Date.parse(start);
    const endMs = startMs + durationDays * 86400000;
    const ret = sched.stops.filter((s) => s.kind === 'return')[0];
    t.assert(!!ret && ret.name === 'A',
      'the plan closes back at the origin (got ' + JSON.stringify(ret) + ')');
    // The ISO helper stores whole minutes, so a fractional-day window lands
    // within a minute of the raw instant.
    t.assert(!!ret && Math.abs(Date.parse(ret.plannedArrivalAt) - endMs) < 60000,
      'the return arrives at the trip window end (got ' + (ret && ret.plannedArrivalAt) + ')');
    const camp = sched.overnightCamps[0] || {};
    const pitch = new Date(Date.parse(camp.plannedArriveBy));
    t.assert(pitch.getDate() === 16 && pitch.getHours() >= 17,
      'camp is pitched on the evening of day 1, not 18h after the start clock (got '
        + camp.plannedArriveBy + ')');
    t.assert(!!camp.plannedDepartAt
      && Math.abs(Date.parse(camp.plannedDepartAt) - (endMs - travelSec * 1000)) < 60000,
      'the last morning leaves camp `return travel` before the window closes (got '
        + camp.plannedDepartAt + ')');
    t.assert(camp.name === 'B' && Date.parse(camp.plannedArriveBy) < Date.parse(camp.plannedDepartAt),
      'a single overnight camps at the far point, as an interval (got ' + JSON.stringify(camp) + ')');
  });

  await t.group('deriveItinerarySchedule: the canonical window end owns the return instant', () => {
    // The window is the one the designer states (overnight ends at the next
    // sunrise, 08:22:40 here), not start + durationDays. The derived return
    // must land on THAT instant, or the timeline's end-of-window filter drops
    // the only row that says the trip comes home.
    const canonical = new Date('2026-11-18T08:22:40');
    const apiEnd = loadModule({ tdTripEndDate: function () { return canonical; } });
    const draft = {
      startDate: '2026-11-17T09:02:00',
      durationDays: 1,
      roundTrip: true,
      originName: 'Ciudad Real, ES',
      destinationName: 'Ermita',
      route: {
        duration: 18480,
        waypoints: [
          { id: 'wp-0', name: 'Ciudad Real, ES' },
          { id: 'wp-1', name: 'Ermita' }
        ]
      }
    };
    const sched = apiEnd.deriveItinerarySchedule(draft);
    const ret = sched.stops.filter(function (s) { return s.kind === 'return'; })[0];
    t.assert(!!ret, 'the round trip still closes with a return stop');
    t.assert(!!ret && Math.abs(Date.parse(ret.plannedArrivalAt) - canonical.getTime()) < 60000,
      'and arrives at the canonical window end (got ' + (ret && ret.plannedArrivalAt) + ')');
  });

  await t.group('readTripItinerarySchedule: normalizes stop fields', () => {
    const sched = api.readTripItinerarySchedule({
      itinerarySchedule: {
        version: 1,
        stops: [{ waypointId: 'wp-1', index: 1, plannedDepartureAt: '2026-11-12T08:00:00', name: 'Stop' }],
        overnightCamps: []
      }
    });
    t.assert(!!sched, 'returns normalized schedule');
    t.assert(sched.stops[0].plannedDepartureAt === '2026-11-12T08:00:00', 'preserves plannedDepartureAt');
  });

  process.exit(t.report() ? 0 : 1);
})();
