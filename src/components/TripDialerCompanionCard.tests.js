import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { computeCompanionReadiness, renderCompanionCardHtml, collectCompanionParams, renderTrailSunWarningHtml, TripDialerCompanionCard } from './TripDialerCompanionCard.mjs';
// The card itself carries NO `import` on purpose: in the served app it is an
// inlined include that closes over `TrailProgress.mjs`, which `index-shell.html`
// loads immediately above it (see the file header). A unit harness has no such
// block, so the ONE progress engine has to be installed on `globalThis` before
// the progress rows can be asserted — otherwise every call throws and the
// try/catch correctly renders nothing.
import { buildTrailProgress, waypointId, composeReturnProjection } from '../services/TrailProgress.mjs';

globalThis.buildTrailProgress = buildTrailProgress;
globalThis.waypointId = waypointId;
globalThis.composeReturnProjection = composeReturnProjection;

// The collector reads the app's canonical browser sources (window.localStorage,
// the weather bridge, the trip-state helper). The unit tests stub `window` so
// every surface that renders the card feeds it the same inputs.
function withWindow(win, fn) {
  const had = Object.prototype.hasOwnProperty.call(globalThis, 'window');
  const prev = globalThis.window;
  globalThis.window = win;
  try { return fn(); } finally {
    if (had) globalThis.window = prev;
    else delete globalThis.window;
  }
}

function mkLocalStorage(store) {
  return {
    getItem: (k) => (Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null),
    setItem: (k, v) => { store[k] = String(v); },
    removeItem: (k) => { delete store[k]; },
  };
}

test('TripDialerCompanionCard: collect gathers the canonical inputs for every surface', () => {
  const store = {
    td_gear_checklist: JSON.stringify({ Tent: true, Bag: true, Stove: false }),
    td_user_profile: JSON.stringify({ emergencyName: 'Jordan', emergencyPhone: '555' }),
    crew_explorers_list: JSON.stringify([{ id: 'h1', name: 'Alex', isActive: true }]),
    crew_partners_list: JSON.stringify([{ id: 'p1', name: 'Rex', type: 'partner', isActive: true }]),
  };
  const params = withWindow({
    localStorage: mkLocalStorage(store),
    __tdWeatherService: { getWeatherData: () => ({ current: { temp: 18, wind: 12 } }) },
    atDeriveTripState: () => 'pre-deploy',
    atHazardsNeedAcknowledgement: () => false,
  }, () => collectCompanionParams(
    { origin: 'Sierra', startDate: '2099-04-10T06:00', crew: 'h1,p1' },
    { isPluginEnabled: () => true }
  ));

  assert.equal(params.phase, 'prep', 'phase derives from the trip state machine');
  assert.deepEqual(params.gear, { packed: 2, total: 3 }, 'gear reads the canonical checklist');
  assert.equal(params.crewTxt, '1 pet', 'crew counts only the SELECTED crew members');
  assert.equal(params.env.peakWind, 12, 'peak wind comes from the weather bridge');
  assert.ok(params.env.weatherData, 'live weather payload rides into env');
  assert.equal(params.env.emergencyContact.name, 'Jordan', 'emergency contact reads the profile');
  assert.equal(params.env.hazardsNeedAck, false, 'hazard-ack reads the live confirm state');
  assert.match(params.departs, /^\d+d left$/, 'departs is a real countdown');

  const html = renderCompanionCardHtml(params);
  assert.match(html, /2 of 3 gear packed/);
  assert.doesNotMatch(html, /1 pet/, 'crew cell is hidden from the trip prep grid');
  assert.match(html, /Trip Dialer/);
});

test('TripDialerCompanionCard: a place that is both ends reads as the START first', () => {
  // User report 2026-12-13: the card said "Check in · Final destination ·
  // Ciudad Real" for a stop the log beside it stated as "Start · Ciudad Real",
  // on a trip that had not left yet. A one-stop walk (or an out-and-back whose
  // return is the trailhead) has one place that is both the first and the last,
  // and the last-wins reading named a finish for a departure.
  const params = {
    draft: { origin: 'Ciudad Real', startDate: '2026-12-13T15:42', routeId: 'r1', activity: 'hike', distance: 12, durationDays: 1 },
    phase: 'active',
    gear: { packed: 0, total: 0 },
    env: { isPluginEnabled: () => true },
    onTrail: { clock: '⏱ 01:00:00', checkinLabel: 'Check in' },
  };
  const both = withWindow({
    localStorage: mkLocalStorage({}),
    atDeriveTripState: () => 'active',
    // ONE place, nothing logged: it is the start and the final destination.
    atCurrentLocation: () => ({
      waypoints: [{ name: 'Ciudad Real', distKm: 0 }],
      visitedIds: [],
      current: null,
      total: 1,
    }),
    RouteUiHelpers: { baseKphForActivity: () => 4.5 },
  }, () => renderCompanionCardHtml(params));
  assert.match(both, /aria-label="Check in \u00b7 Start \u00b7 Ciudad Real"/,
    'a stop that is both ends names the START while nothing is logged (got '
      + JSON.stringify((both.match(/br-ot-checkin[^>]*aria-label="([^"]*)"/) || [])[1] || null) + ')');
  assert.doesNotMatch(both, /Final destination/,
    'and never the destination for an act that is the departure');
  const startBtn = (both.match(/<button[^>]*class="br-ot-checkin"[^>]*>([^<]*)<\/button>/) || [])[1] || '';
  assert.match(startBtn, /^Check in \u00b7 Start/,
    'the button states it too, so the reader sees which end it is (got ' + JSON.stringify(startBtn) + ')');
  assert.doesNotMatch(startBtn, /destination/, 'and never calls a departure a destination');

  // Once the walk has logged that stop, the SAME place is the finish it names.
  const finished = withWindow({
    localStorage: mkLocalStorage({}),
    atDeriveTripState: () => 'active',
    atCurrentLocation: () => ({
      waypoints: [{ name: 'Ciudad Real', distKm: 0 }, { name: 'Valdepeñas', distKm: 8 }],
      visitedIds: ['wp-0'],
      current: null,
      total: 2,
    }),
    RouteUiHelpers: { baseKphForActivity: () => 4.5 },
  }, () => renderCompanionCardHtml(params));
  assert.match(finished, /aria-label="Check in \u00b7 Final destination \u00b7 Valdepe\u00f1as"/,
    'and a real last stop still names the final destination (got '
      + JSON.stringify((finished.match(/br-ot-checkin[^>]*aria-label="([^"]*)"/) || [])[1] || null) + ')');
});

test('TripDialerCompanionCard: the on-trail card owns the clock, next stop and check-in', () => {
  // 2026-11 rebuild: the host's band is gone. Its live facts arrive as DATA and
  // the card lays them out itself, so an active trip has ONE status surface —
  // clock + planned return, ONE progress statement, the next stop with its
  // check-in action, then the reference cells (recommended pace first: it
  // replaced the temperature cell, which the Conditions card already covers).
  // A live location makes the route progress (and therefore the next stop and
  // its check-in action) resolvable; without it the card rightly says nothing.
  const mount = (params) => withWindow({
    localStorage: mkLocalStorage({}),
    atDeriveTripState: () => 'active',
    // Distances on the stops + the reached SET are what let the card project:
    // no measurement means no projection, which the `bare` case below proves.
    atCurrentLocation: () => ({
      waypoints: [{ name: 'Trailhead', distKm: 0 }, { name: 'Meadow', distKm: 8 }],
      visitedIds: ['wp-0'],
      current: null,
    }),
    RouteUiHelpers: { baseKphForActivity: () => 4.5 },
    atTripWindowEndInfo: () => ({ plannedEndMs: new Date(2026, 10, 17, 8, 0).getTime() }),
    PaceEngine: {
      projectReturn: () => ({
        ok: true,
        projectedAt: new Date(2026, 10, 17, 15, 34).getTime(),
        deltaMin: 24,
        state: 'behind',
      }),
    },
  }, () => renderCompanionCardHtml(params));
  const base = {
    draft: { origin: 'Sierra', startDate: '2099-04-10T06:00', routeId: 'r1', activity: 'hike', distance: 12, durationDays: 1 },
    phase: 'active',
    gear: { packed: 0, total: 0 },
    env: { isPluginEnabled: () => true },
  };
  const hosted = mount({ ...base, onTrail: { clock: '⏱ 01:02:03', returnLabel: 'Nov 17, 08:00', checkinLabel: 'Check in', routeTab: true } });
  assert.match(hosted, /data-trip-dialer-companion="1"/, 'the card still renders');
  assert.match(hosted, /<button type="button" class="br-ot-clock" id="atf-status-big"[^>]*>/,
    'the running clock is the card\u2019s own hero (the ticker keeps its id)');
  assert.match(hosted, /01:02:03/);
  assert.doesNotMatch(hosted, /data-at-clock-value="1">⏱/);
  assert.match(hosted, /Back by<\/span> <b>Nov 17, 08:00<\/b>/, 'the planned return rides beside it');
  assert.match(hosted, /br-ot-back-proj/, 'the projected return rides the same row as the plan');
  assert.match(hosted, /proj\. <b>Nov 17, 15:34<\/b>/, 'with the projected clock time');
  assert.match(hosted, /\(\+24 min vs plan\)/, 'and the delta against the plan');
  // NO PROGRESS BAR ON THE CARD (user request 2026-12-11: "remove the
  // br-ot-prog block"): a walk states its progress once, in the Active Trip
  // hero footer beside the CTA.
  assert.doesNotMatch(hosted, /br-ot-prog/, 'the card draws no second progress bar');
  assert.doesNotMatch(hosted, /atf-status-strip/, 'no host band inside or beside the card');
  assert.match(hosted, /data-br-checkin="1"/, 'the next stop can be checked in from here');
  assert.match(hosted, /class="br-ot-checkin" data-br-checkin="1" aria-label="Check in \u00b7 Final destination \u00b7 Meadow">Check in \u00b7 Final destination \u00b7 Meadow<\/button>/,
    'the final stop check-in names the destination and return');
  assert.doesNotMatch(hosted, /br-ot-checkin-ico/,
    'no check-in icon is rendered');
  // The row is the route pane's stop row (user request 2026-12-04): name, then a
  // foot that states the walk and carries the action.
  assert.match(hosted, /<b class="br-ot-nextname" id="atf-status-next-name">Meadow<\/b>/,
    'the row names the stop it is about');
  // NO STATE WORD (user request 2026-12-04: "we don't need 'You are here'"):
  // the row names the stop and its time, and the foot is the check-in alone.
  assert.match(hosted, /<div class="br-ot-nextfoot">/,
    'the foot carries the action and no state chip');
  assert.doesNotMatch(hosted, /br-ot-nextstate|You are here|Heading to/,
    'no "You are here" / "Heading to" chip on the row');
  assert.match(hosted, /data-jump-tab="route"/, 'and the itinerary door is the card\u2019s own');
  assert.match(hosted, /br-ot-cell--pace/, 'the pace cell replaced the temperature cell');
  assert.doesNotMatch(hosted, /trail-weather/, 'the temperature control is gone');
  assert.doesNotMatch(hosted, /br-card-sub/, 'one clock, not two (no coarse header sub)');

  const bare = mount(base);
  assert.doesNotMatch(bare, /data-br-checkin/, 'no live trip \u2192 no check-in action');
  assert.doesNotMatch(bare, /data-jump-tab/, 'and no itinerary door');
  assert.match(bare, /br-card-sub/, 'the preview keeps its own header sub');
  assert.doesNotMatch(bare, /br-ot-back-proj/, 'without a host row there is no projection to hang it on');

  // No engine / no planned end → the projection is omitted, never fabricated.
  const noEngine = withWindow({
    localStorage: mkLocalStorage({}),
    atDeriveTripState: () => 'active',
    atCurrentLocation: () => ({
      waypoints: [{ name: 'Trailhead', distKm: 0 }, { name: 'Meadow', distKm: 8 }],
      visitedIds: ['wp-0'],
      current: null,
    }),
  }, () => renderCompanionCardHtml({ ...base, onTrail: { clock: '\u23f1 01:02:03', returnLabel: 'Nov 17, 08:00', routeTab: true } }));
  assert.doesNotMatch(noEngine, /br-ot-back-proj/, 'no pace engine → no projection (never a guess)');

  // A RETURN THAT HAS PASSED (user report 2026-11-30): the row keeps the plan's
  // clock and gains the tint + the window-over note, so "Back by 13:33" is not
  // read as an expectation a past hour can still meet.
  const overdue = withWindow({
    localStorage: mkLocalStorage({}),
    atDeriveTripState: () => 'active',
    atCurrentLocation: () => ({
      waypoints: [{ name: 'Trailhead', distKm: 0 }, { name: 'Meadow', distKm: 8 }],
      visitedIds: ['wp-0'],
      current: null,
    }),
    atTripWindowEndInfo: () => ({
      plannedEndMs: Date.now() - 2 * 3600000,
      minsLeft: -120,
      endingSoon: false,
      overdue: { label: '2h', minsPast: 120 },
    }),
  }, () => renderCompanionCardHtml({ ...base, onTrail: { clock: '⏱ 08:28:13', returnLabel: 'Nov 30, 13:33' } }));
  assert.match(overdue, /class="br-ot-back is-past"/, 'a passed return tints the row');
  assert.match(overdue, /window over · 2h past/, 'and says the window is over');
  assert.match(overdue, /<b>Nov 30, 13:33<\/b>/, 'the planned clock is still stated');

  // Just past the planned end, INSIDE the app's 60-minute grace: the return
  // clock is still passed, so the tint shows even though `overdue` has not
  // fired yet (the grace delays the banner, it does not re-open the window).
  const justPast = withWindow({
    localStorage: mkLocalStorage({}),
    atDeriveTripState: () => 'active',
    atTripWindowEndInfo: () => ({ plannedEndMs: Date.now() - 10 * 60000, minsLeft: -10, endingSoon: false, overdue: null }),
  }, () => renderCompanionCardHtml({ ...base, onTrail: { clock: '⏱ 13:43:00', returnLabel: 'Nov 30, 13:33' } }));
  assert.match(justPast, /class="br-ot-back is-past"/, 'the tint starts at the planned end');
  assert.match(justPast, /window over/, 'and says so without inventing an elapsed label');
});

test('TripDialerCompanionCard: gear counts the pack, not the stored checklist', () => {
  // User report: the card read "0 of 2 packed" beside a Trip Dialer showing
  // "0/15 pkd" for the same trip. `td_gear_checklist` holds only rows with an
  // entry, while the pack's universe (plan rows included) is what every other
  // gear surface counts. One seam, one answer.
  const store = { td_gear_checklist: JSON.stringify({ Tent: true, Stove: false }) };
  const params = withWindow({
    localStorage: mkLocalStorage(store),
    gearPackChecklistProgress: () => ({ packed: 0, total: 15, pct: 0 }),
  }, () => collectCompanionParams(
    { origin: 'Sierra', startDate: '2099-04-10T06:00' },
    { isPluginEnabled: () => true }
  ));
  assert.deepEqual(params.gear, { packed: 0, total: 15 },
    'the pack universe is the denominator, not the 2 stored keys');
  assert.match(renderCompanionCardHtml(params), /0\/15 pkd/,
    'and the card prints the same fraction the Trip Dialer shows');

  // A document with no pack bridge keeps its stored-checklist fallback.
  const noSeam = withWindow({ localStorage: mkLocalStorage(store) }, () => collectCompanionParams(
    { origin: 'Sierra' }, { isPluginEnabled: () => true }
  ));
  assert.deepEqual(noSeam.gear, { packed: 1, total: 2 }, 'no bridge ⇒ the stored checklist answers');
});

test('TripDialerCompanionCard: collect honours plugin gates, state + overrides', () => {
  const store = {};
  // adventureTeam off → crew cell never inflates from the stored roster.
  const offCrew = withWindow({ localStorage: mkLocalStorage(store) }, () => collectCompanionParams(
    { origin: 'Sierra', crew: 'h1,p1' },
    { isPluginEnabled: (id) => id !== 'adventureTeam' }
  ));
  assert.equal(offCrew.crewTxt, '', 'adventureTeam off → no crew text');

  // State override + explicit weather overrides (widgets already hold them).
  const active = withWindow({ localStorage: mkLocalStorage(store) }, () => collectCompanionParams(
    { origin: 'Sierra' },
    { state: 'active', weatherData: { current: { wind: 30 } }, peakWind: 30, hazardsNeedAck: true }
  ));
  assert.equal(active.phase, 'active');
  assert.equal(active.env.peakWind, 30, 'explicit peakWind wins over derivation');
  assert.equal(active.env.hazardsNeedAck, true, 'explicit hazard-ack wins over derivation');

  const done = withWindow({ localStorage: mkLocalStorage(store) }, () => collectCompanionParams(
    { origin: 'Sierra' }, { state: 'complete' }
  ));
  assert.equal(done.phase, 'wrap', 'completed trip collects the wrap phase');
});

test('TripDialerCompanionCard: calculates readiness & radar state correctly', () => {
  const draft = { origin: 'Trailhead', startDate: '2028-09-01T08:00:00' };
  const gear = { packed: 2, total: 3 };
  const env = {
    isPluginEnabled: () => true,
    overnight: true,
    weatherData: { temp: 20 },
    peakWind: 10,
    emergencyContact: { name: 'Alex' },
    hazardsNeedAck: false
  };

  const result = computeCompanionReadiness(draft, gear, env);
  assert.equal(result.pct, 80);
  assert.equal(result.blocker.icon, '🎒');
  assert.equal(result.blocker.label, '2 of 3 gear packed');
  assert.equal(result.pillars.route, true);
  assert.equal(result.pillars.weather, true);
  assert.equal(result.pillars.gear, false);
  assert.equal(result.pillars.pitch, true);
  assert.equal(result.pillars.sos, true);

  const html = renderCompanionCardHtml({ draft, gear, env, departs: '3d left' });
  assert.match(html, /br-card--tripprep/);
  assert.match(html, /br-tp-pill/);
  assert.match(html, /br-micro-radar/);
  assert.match(html, /2 of 3 gear packed/);
  assert.match(html, /80% · 1 check to review/, 'one outstanding check reads singular');
  assert.doesNotMatch(html, /br-tp-pct|br-tp-track/,
    'readiness is stated once, not as a pill plus a duplicate number and bar');
  assert.match(html, /3d left/);
});

test('TripDialerCompanionCard: a RED hazard blocker escalates the line (user request)', () => {
  // "Review serious hazards" is not the same kind of blocker as "pack your
  // checklist": the trip is fine to plan and not fine to leave. The verdict
  // carries the severity on the PILLAR, so the renderer reads one answer
  // instead of re-deriving hazardsNeedAck — which is how the card and the
  // panel's fallback renderer used to be able to disagree.
  const draft = { origin: 'Trailhead', startDate: '2028-09-01T08:00:00' };
  const gear = { packed: 3, total: 3 };
  const base = {
    isPluginEnabled: () => true,
    weatherData: { temp: 20 },
    peakWind: 10,
    emergencyContact: { name: 'Alex' }
  };

  const hazardEnv = Object.assign({}, base, { hazardsNeedAck: true });
  const verdict = computeCompanionReadiness(draft, gear, hazardEnv);
  assert.equal(verdict.blocker.label, 'Review serious hazards');
  assert.equal(verdict.blocker.critical, true, 'the hazard pillar carries the severity');
  const hazardHtml = renderCompanionCardHtml({ draft, gear, env: hazardEnv, departs: '3d left' });
  // The hazard blocker is a CONTROL now — it opens the Active Trip footer's
  // warnings row — so it carries the action class as well; the severity is what
  // this asserts.
  assert.match(hazardHtml, /class="br-tp-blocker br-tp-blocker--action critical"/, 'the blocker line is red');
  assert.match(hazardHtml, /Review serious hazards/);

  // Every OTHER blocker stays amber — a red line must mean "serious", not
  // "something is outstanding".
  const gearEnv = Object.assign({}, base, { hazardsNeedAck: false });
  const gearVerdict = computeCompanionReadiness(draft, { packed: 1, total: 3 }, gearEnv);
  assert.equal(gearVerdict.blocker.critical, undefined, 'a plain blocker carries no severity');
  const gearHtml = renderCompanionCardHtml({ draft, gear: { packed: 1, total: 3 }, env: gearEnv, departs: '3d left' });
  assert.match(gearHtml, /class="br-tp-blocker/, 'an ordinary blocker keeps the amber line');
  assert.doesNotMatch(gearHtml, /br-tp-blocker critical/);

  // All-clear is still green, never red.
  const clearVerdict = computeCompanionReadiness(draft, gear, gearEnv);
  assert.equal(clearVerdict.blocker, null);
  const clearHtml = renderCompanionCardHtml({ draft, gear, env: gearEnv, departs: '3d left' });
  // The all-clear LINE is gone (user request): the 100% pill and the green radar
  // dots already state it, so the card prints a line only for what still holds
  // the trip back.
  assert.doesNotMatch(clearHtml, /br-tp-blocker/, 'no all-clear line beside the 100% badge');
  assert.doesNotMatch(clearHtml, /br-tp-blocker critical/);
});

test('TripDialerCompanionCard: a blocker that names its remedy is a real button', () => {
  // Reported: the card stated "La fecha de salida ya pasó — actualízala" as a
  // plain <div>, so it named a repair it would not perform, while the working
  // control for the same repair ("⏰ Actualizar Inicio") lived in the Trip Dialer
  // widget. Two blockers have a single destination — a passed start date and a
  // missing emergency contact — so both are controls. The rest keep the plain
  // line: "Pack your checklist" / "Review the forecast" have no single editor,
  // and a button opening the panel you are already inside is a control that lies.
  const env = {
    isPluginEnabled: () => true,
    weatherData: { temp: 20 },
    peakWind: 10,
    hazardsNeedAck: false,
    emergencyContact: { name: '', phone: '' },
  };
  const past = new Date(Date.now() - 60 * 60 * 1000).toISOString().slice(0, 16);

  // 1. A PASSED start date → a button that fixes it.
  const routeDraft = { origin: 'Trailhead', startDate: past };
  const routeVerdict = computeCompanionReadiness(routeDraft, { packed: 3, total: 3 }, env);
  assert.equal(routeVerdict.blocker.key, 'route', 'a passed start is the route blocker');
  const routeHtml = renderCompanionCardHtml({ draft: routeDraft, gear: { packed: 3, total: 3 }, env, departs: 'started' });
  assert.match(routeHtml, /<button[^>]*class="br-tp-blocker br-tp-blocker--action/,
    'the passed-start blocker is a real <button>, not a div');
  assert.match(routeHtml, /data-br-blocker-action="fix-start"/,
    'it carries the fix-start action');
  assert.match(routeHtml, /br-tp-blocker-cta/,
    'an actionable blocker shows the affordance chevron');
  assert.doesNotMatch(routeHtml, /<div class="br-tp-blocker[^"]*">[^<]*<span class="br-tp-ico"/,
    'no plain div carries the actionable blocker');

  // 2. A MISSING emergency contact → the button that opens its editor.
  const sosDraft = { origin: 'Trailhead', startDate: '2099-04-10T06:00' };
  const sosVerdict = computeCompanionReadiness(sosDraft, { packed: 3, total: 3 }, env);
  assert.equal(sosVerdict.blocker.key, 'sos');
  const sosHtml = renderCompanionCardHtml({ draft: sosDraft, gear: { packed: 3, total: 3 }, env, departs: '3d left' });
  assert.match(sosHtml, /data-br-blocker-action="emergency"/, 'the SOS blocker is actionable too');

  // 3. An unpacked / UNCONFIRMED pack names the gear checklist, so the blocker
  //    opens that surface — the Active Trip footer's "Gear pack" row route
  //    (user request 2026-11: "16 of 16 packed — confirm the pack" "should open
  //    or perform the same action as tapping here").
  const gearDraft = { origin: 'Trailhead', startDate: '2099-04-10T06:00' };
  const gearVerdict = computeCompanionReadiness(gearDraft, { packed: 1, total: 3 }, env);
  assert.equal(gearVerdict.blocker.key, 'gear', 'an unpacked kit is the top blocker here');
  const gearHtml = renderCompanionCardHtml({ draft: gearDraft, gear: { packed: 1, total: 3 }, env, departs: '3d left' });
  assert.match(gearHtml, /<button[^>]*class="br-tp-blocker br-tp-blocker--action/,
    'the gear blocker is a real <button>, not a line that names a repair it will not perform');
  assert.match(gearHtml, /data-br-blocker-action="gear-checklist"/,
    'it carries the gear-checklist action');
  assert.doesNotMatch(gearHtml, /<div class="br-tp-blocker[^"]*">[^<]*<span class="br-tp-ico"/,
    'no plain div carries the actionable gear blocker');
});

test('TripDialerCompanionCard: one resolver performs every blocker action', () => {
  // Two hosts render this card (Briefing panel + Active Trip summary), each with
  // its own delegated click handler — so the ACTION has one owner here, or the
  // hosts grow divergent switches. The Active Trip host had none at all, which
  // meant its button bubbled to the card's activation and opened the Trip
  // Dialer over the top of the editor it had just promised.
  assert.equal(typeof TripDialerCompanionCard.runBlockerAction, 'function',
    'the action resolver is exported for the hosts');
  // Four single-destination blockers: a passed start, a missing contact,
  // "Review the weather warnings", and the gear pack — the last two open the
  // Active Trip footer's own rows (user requests).
  assert.deepEqual(TripDialerCompanionCard.blockerActions,
    { route: 'fix-start', sos: 'emergency', weather: 'weather-warnings', gear: 'gear-checklist' },
    'exactly the blockers with one destination are actionable');

  // fix-start → the ONE canonical past-start repair (the same seam the Trip
  // Dialer's "Update Start" button and the Trip Dialer FULL banner call). It
  // asks with the shared compare dialog, so a fix never lands silently.
  let fixed = 0;
  withWindow({ tdFixPastStart: () => { fixed++; } }, () => {
    assert.equal(TripDialerCompanionCard.runBlockerAction('fix-start'), true);
  });
  assert.equal(fixed, 1, 'fix-start delegates to the canonical tdFixPastStart');

  // With that seam absent (pre-boot / a build without it) the action must NOT
  // silently no-op — it opens the Trip Dialer, which owns the real control.
  let opened = 0;
  withWindow({ globalOpenWidgetFullPanel: (n) => { if (n === 'TripDialer') opened++; } }, () => {
    assert.equal(TripDialerCompanionCard.runBlockerAction('fix-start'), true);
  });
  assert.equal(opened, 1, 'without the designer seam it opens the Trip Dialer rather than doing nothing');

  // emergency → the emergency-contact editor.
  let openedSos = 0;
  withWindow({ atOpenEmergencySetup: () => { openedSos++; } }, () => {
    assert.equal(TripDialerCompanionCard.runBlockerAction('emergency'), true);
  });
  assert.equal(openedSos, 1, 'the emergency action opens the emergency-contact editor');

  // gear-checklist → the gear checklist panel, the footer "Gear pack" row's own
  // route (that is where the pack is packed AND confirmed).
  let openedGear = 0, gearPanel = '';
  withWindow({ globalShowPanel: (p) => { openedGear++; gearPanel = p; } }, () => {
    assert.equal(TripDialerCompanionCard.runBlockerAction('gear-checklist'), true);
  });
  assert.equal(openedGear, 1, 'the gear action opens a panel');
  assert.equal(gearPanel, 'gear-checklist', 'and it is the gear checklist, not a second destination');

  // The shell's panel route may be absent before boot; the inspector mount is
  // the footer row's documented fallback, so the action uses it too.
  let mountedGear = '';
  withWindow({ globalRightInspector: { mountPanel: (p) => { mountedGear = p; } } }, () => {
    assert.equal(TripDialerCompanionCard.runBlockerAction('gear-checklist'), true);
  });
  assert.equal(mountedGear, 'gear-checklist', 'without the panel route it mounts the same panel in the inspector');

  // An unknown action is refused, so a typo cannot fire something arbitrary.
  let any = 0;
  withWindow({ tdFixPastStart: () => { any++; }, atOpenEmergencySetup: () => { any++; } }, () => {
    assert.equal(TripDialerCompanionCard.runBlockerAction('nope'), false);
  });
  assert.equal(any, 0, 'an unknown action performs nothing');
});

test('TripDialerCompanionCard: 100% readiness when all items packed', () => {
  const draft = { origin: 'Trailhead', startDate: '2028-09-01T08:00:00' };
  const gear = { packed: 3, total: 3 };
  const env = {
    isPluginEnabled: () => true,
    overnight: true,
    weatherData: { temp: 20 },
    peakWind: 10,
    emergencyContact: { name: 'Alex' },
    hazardsNeedAck: false
  };

  const result = computeCompanionReadiness(draft, gear, env);
  assert.equal(result.pct, 100);
  assert.equal(result.blocker, null);

  const html = renderCompanionCardHtml({ draft, gear, env, departs: 'Today' });
  assert.match(html, /100% Ready/);
  assert.doesNotMatch(html, /No blockers — ready to depart/,
    'the 100% badge is the only all-clear the card prints');
});

test('TripDialerCompanionCard: departure countdown is sub-day aware', () => {
  const store = {};
  const collect = (startIso) => withWindow({
    localStorage: mkLocalStorage(store),
    atDeriveTripState: () => 'pre-deploy',
    atHazardsNeedAcknowledgement: () => false,
    atTripRangeLabel: () => 'Aug 23 10:00 – Aug 25 18:00',
  }, () => collectCompanionParams({ origin: 'Sierra', startDate: startIso }, { isPluginEnabled: () => true }));

  // Minutes away: the old whole-day rounding collapsed this to "1d left".
  const minutes = collect(new Date(Date.now() + 10 * 60000).toISOString());
  assert.match(minutes.departs, /^in \d+m$/, 'minutes-away departure counts minutes (got ' + minutes.departs + ')');

  // Hours away (under a day) counts hours + minutes.
  const hours = collect(new Date(Date.now() + 3 * 3600000 + 20 * 60000).toISOString());
  assert.match(hours.departs, /^in 3h \d+m$/, 'sub-day departure counts hours + minutes (got ' + hours.departs + ')');

  // Multi-day keeps the day countdown (no regression).
  const days = collect(new Date(Date.now() + 3 * 86400000).toISOString());
  assert.match(days.departs, /^\d+d left$/, 'multi-day departure still reads Nd left (got ' + days.departs + ')');

  // Already departed → Today.
  const past = collect(new Date(Date.now() - 60000).toISOString());
  assert.equal(past.departs, 'Today', 'passed start reads Today');
});

test('TripDialerCompanionCard: Window cell carries the canonical trip range', () => {
  const store = {};
  const params = withWindow({
    localStorage: mkLocalStorage(store),
    atDeriveTripState: () => 'pre-deploy',
    atHazardsNeedAcknowledgement: () => false,
    atTripRangeLabel: () => 'Aug 23 10:00 – Aug 25 18:00',
  }, () => collectCompanionParams(
    { origin: 'Sierra', startDate: '2099-08-23T10:00', durationDays: 3 },
    { isPluginEnabled: () => true }
  ));
  assert.equal(params.tripWindow, 'Aug 23 10:00 – Aug 25 18:00',
    'collector forwards the canonical atTripRangeLabel (departure + return date/time)');

  const html = renderCompanionCardHtml(Object.assign({}, params, {
    gear: { packed: 1, total: 2 },
  }));
  assert.match(html, /Window/, 'the Window cell renders');
  assert.match(html, /Aug 23 10:00 – Aug 25 18:00/, 'the Window cell shows the departure + return date/time');

  // No seam / no start → the cell is omitted rather than fabricated.
  const noSeam = withWindow({ localStorage: mkLocalStorage(store) }, () => collectCompanionParams(
    { origin: 'Sierra' }, { isPluginEnabled: () => true }
  ));
  assert.equal(noSeam.tripWindow, '', 'no range seam → empty tripWindow');
  assert.doesNotMatch(renderCompanionCardHtml(Object.assign({}, noSeam, { gear: { packed: 0, total: 0 } })), /br-tp-lbl"><span class="br-tp-ico" aria-hidden="true">🗓️/,
    'no Window cell when there is no range');
});

// ── i18n (audit 2026-09 D6) ─────────────────────────────────────────────
// The card renders in the Briefing side panel AND the Active Trip inspector
// and used to be English-only in both locales. These assertions drive the
// canonical companion keys from js/i18n-dict.mjs so a regression (missing
// key, wrong dict branch, dropped translation) fails here.
async function companionDict() {
  const dict = (await import('../../js/i18n-dict.mjs')).default;
  const out = {};
  // The card reads its own companion keys PLUS the canonical Trip Dialer keys
  // the consolidation repointed it at, so the fixture must carry those names
  // too — otherwise the ES assertion would pass on a fallback, not a value.
  const SHARED = [
    'dashboard.widget.tripDialer.title',
    'dashboard.widget.tripDialer.gearPkd',
    'dashboard.widget.tripDialer.readyPct',
    'dashboard.widget.tripDialer.confirmNow',
    'dashboard.widget.tripDialer.radarNotSet',
    'dashboard.widget.tripDialer.radarCrew',
  ];
  for (const k of Object.keys(dict.en)) {
    if (k.indexOf('dashboard.widget.tripDialerCompanion.') === 0 || SHARED.indexOf(k) !== -1) {
      out[k] = { en: dict.en[k], es: dict.es[k] };
    }
  }
  return out;
}

// `shapeFacts` is the canonical trip-shape owner. Left undefined on purpose by
// default: the card FAILS CLOSED without it, so the default fixture is a DAY
// trip, which is what the radar-label assertion below is about.
function renderIn(locale, i18nDict, shapeFacts) {
  const store = {
    // The canonical locale key every surface persists (Dialog.html::tdGetLocale).
    td_locale: locale,
    td_gear_checklist: JSON.stringify({ Tent: true, Bag: false }),
    crew_explorers_list: JSON.stringify([{ id: 'h1', name: 'Alex', isActive: true }]),
  };
  return withWindow({
    localStorage: mkLocalStorage(store),
    i18nDict: i18nDict,
    navigator: { language: locale },
    atDeriveTripState: () => 'pre-deploy',
    atHazardsNeedAcknowledgement: () => false,
    atTripRangeLabel: () => '23 ago 10:00 – 25 ago 18:00',
    __tdTripShapeFacts: shapeFacts,
  }, () => renderCompanionCardHtml(collectCompanionParams(
    { origin: 'Sierra', destination: 'Lakes', startDate: '2099-08-23T10:00', crew: 'h1' },
    { isPluginEnabled: () => true }
  )));
}

test('TripDialerCompanionCard: renders Spanish copy through window.i18nDict', async () => {
  const dict = await companionDict();
  assert.ok(Object.keys(dict).length >= 25, 'companion keys exist in the canonical dict (' + Object.keys(dict).length + ')');
  for (const k of Object.keys(dict)) {
    assert.equal(typeof dict[k].es, 'string', k + ' carries a Spanish value');
  }

  const es = renderIn('es', dict);
  assert.match(es, /Sintonizador de Viaje/, 'card title localized');
  assert.match(es, /Ruta/, 'radar pillar labels localized');
  // The label counts the pillars it DRAWS. It used to be a literal 5, which
  // already lied with the pitch plugin off and lies on every day trip — this
  // fixture has no shape owner, so it is a day trip and draws four.
  assert.match(es, /aria-label="Resumen de preparación de 4 pilares"/,
    'radar aria-label localized AND counts the pillars it draws');
  assert.equal((es.match(/br-radar-pillar/g) || []).length, 4,
    'precondition: the same number of radar pillars is on screen as the label states');
  const esNight = renderIn('es', dict, () => ({ shape: 'overnight', overnight: true, quick: false }));
  assert.match(esNight, /aria-label="Resumen de preparación de 5 pilares"/,
    'an overnight trip labels its five pillars');
  assert.match(es, /Sale<\/span>/, 'Departs cell label localized');
  assert.match(es, /Revisa el pronóstico/, 'blocker pillar label localized');
  assert.match(es, /1\/2 empaq\./, 'gear cell localized');
  assert.match(es, /quedan \d+ d/, 'departure countdown localized');
  assert.doesNotMatch(es, /No blockers/, 'no English leakage');

  // Fully-ready trip → the all-clear line is localized too (it only renders
  // when no pillar is blocking).
  const store = {
    td_locale: 'es',
    td_gear_checklist: JSON.stringify({ Tent: true, Bag: true }),
    td_user_profile: JSON.stringify({ emergencyName: 'Alex', emergencyPhone: '555' }),
  };
  const esReady = withWindow({
    localStorage: mkLocalStorage(store),
    i18nDict: dict,
    __tdWeatherService: { getWeatherData: () => ({ current: { temp: 18, wind: 5 } }) },
    atDeriveTripState: () => 'pre-deploy',
    atHazardsNeedAcknowledgement: () => false,
  }, () => renderCompanionCardHtml(collectCompanionParams(
    { origin: 'Sierra', startDate: '2099-08-23T10:00' },
    { isPluginEnabled: () => true }
  )));
  // A clear trip prints NO all-clear line (user request: the 100% badge already
  // states it), in either locale.
  assert.doesNotMatch(esReady, /Sin bloqueos/, 'no all-clear line in the Spanish card');
  assert.match(esReady, /100% Listo/, 'ready pill localized');

  const en = renderIn('en', dict);
  assert.match(en, /Trip Dialer/, 'English title from the same dict');
  assert.match(en, /Departs<\/span>/, 'English cell label');
  assert.match(en, /Review the forecast/, 'English blocker pillar label');
  assert.match(en, /\d+d left/, 'English countdown');
});

test('TripDialerCompanionCard: missing dict entries degrade to the English fallback', () => {
  const html = renderIn('es', {});
  assert.match(html, /Trip Dialer/, 'no dict → English fallback title (never a raw key)');
  assert.match(html, /1\/2 pkd/, 'no dict → English fallback gear cell');
  assert.match(html, /Review the forecast/, 'no dict → English fallback pillar label');
  assert.doesNotMatch(html, /dashboard\.widget\.tripDialerCompanion/, 'raw keys never leak into the DOM');
});

// The card's blocker must be the SAME pillar the compact widget names. The two
// used to differ purely because their pillar arrays were ordered differently
// (audit 2026-09); the shared order is route → weather → gear → pitch → sos.
test('TripDialerCompanionCard: blocker order matches the widget readiness order', () => {
  const draft = { origin: 'Trailhead', startDate: '2028-09-01T08:00:00' };
  const env = { isPluginEnabled: () => true, overnight: true, emergencyContact: { name: 'Alex' } };

  // Weather unknown AND gear incomplete → weather wins (it is ranked first).
  const weatherFirst = computeCompanionReadiness(draft, { packed: 1, total: 3 }, env);
  assert.equal(weatherFirst.blocker.key, 'weather', 'weather outranks gear as the blocker');

  // Weather satisfied → gear becomes the blocker, ahead of pitch and SOS.
  const gearNext = computeCompanionReadiness(draft, { packed: 1, total: 3 }, {
    isPluginEnabled: () => true,
    overnight: true,
    weatherData: { temp: 18 },
    peakWind: 10,
    emergencyContact: { name: 'Alex' },
    hazardsNeedAck: false,
  });
  assert.equal(gearNext.blocker.key, 'gear', 'gear becomes the blocker once weather is satisfied');

  // Always-applicable order is route → weather → gear → pitch → sos.
  const keys = computeCompanionReadiness(draft, { packed: 0, total: 0 }, env).pillars;
  assert.deepEqual(Object.keys(keys).sort(), ['gear', 'pitch', 'route', 'sos', 'weather'],
    'the readiness map exposes all five canonical pillar keys');
});

// ── "100% Ready" while warnings and a pack confirm are still outstanding ──
// User report: the card rendered `100% Ready` + "No blockers — ready to
// depart" while the user still had weather condition warnings to review and
// an unconfirmed gear pack.
//
// Two different questions were being answered:
//   weather — "did the forecast LOAD?" (`!!wData`), which is true the moment a
//              payload arrives, advisories or not;
//   gear    — "is every box TICKED?" (`packed === total`), which is not the
//              same as confirmed: `packedComplete` is set by the pack's own
//              Confirm bar (globalFinishPacking), and the pre-deploy hero
//              already raises a gear caution for exactly that difference.
// The canonical rules are the Active Trip view's atWeatherStepSatisfied and
// atGearPackPending; these pin that the card READS them.
const FULL_ENV = {
  isPluginEnabled: () => true,
  overnight: true,
  weatherData: { temp: 20 },
  peakWind: 10,
  emergencyContact: { name: 'Alex' },
  hazardsNeedAck: false,
  wind: 10,
};
const READY_DRAFT = { origin: 'Trailhead', startDate: '2028-09-01T08:00:00' };
const PACKED_GEAR = { packed: 1, total: 1 };

test('TripDialerCompanionCard: a LOADED forecast with unreviewed warnings is NOT ready', () => {
  // Exactly the reported state: the payload arrived, but the conditions step
  // is unsatisfied because advisories are still unreviewed.
  const result = computeCompanionReadiness(READY_DRAFT, PACKED_GEAR, {
    ...FULL_ENV, weatherNeedsReview: true,
  });
  assert.equal(result.pillars.weather, false,
    'a loaded forecast is not a reviewed forecast');
  assert.equal(result.pct, 80, '4 of 5 pillars done (weather is the outstanding one)');
  // The pillar carries its OWN key; asserting the key rather than the glyph
  // keeps this test about the blocker's meaning after the icon moved to SVG.
  assert.equal(result.blocker.key, 'weather', 'the blocker is the weather pillar');
  assert.match(result.blocker.label, /Review the weather warnings/,
    'the blocker names the outstanding review, not a vague "review the forecast"');
});

test('TripDialerCompanionCard: reviewing the warnings turns the weather pillar green', () => {
  const result = computeCompanionReadiness(READY_DRAFT, PACKED_GEAR, {
    ...FULL_ENV, weatherNeedsReview: false,
  });
  assert.equal(result.pillars.weather, true);
  assert.equal(result.pct, 100);
  assert.equal(result.blocker, null);
});

test('TripDialerCompanionCard: a TICKED but UNCONFIRMED pack is NOT ready', () => {
  // The reported state: "1/1 pkd" in the cell, but never confirmed.
  const result = computeCompanionReadiness(READY_DRAFT, PACKED_GEAR, {
    ...FULL_ENV, gearNeedsConfirm: true,
  });
  assert.equal(result.pillars.gear, false, 'ticking every box is not confirming the pack');
  assert.equal(result.blocker.icon, '\u{1F392}');
  assert.match(result.blocker.label, /confirm the pack/,
    'the blocker names the confirmation that is outstanding');
});

test('TripDialerCompanionCard: confirming the pack turns the gear pillar green', () => {
  const result = computeCompanionReadiness(READY_DRAFT, PACKED_GEAR, {
    ...FULL_ENV, gearNeedsConfirm: false,
  });
  assert.equal(result.pillars.gear, true);
  assert.equal(result.pct, 100);
  assert.equal(result.blocker, null);
});

test('TripDialerCompanionCard: a CONFIRMED pack is done even with rows left unticked', () => {
  // Reported state: 16 of 18 rows ticked and the pack CONFIRMED. Readiness
  // kept it as the top blocker ("16 of 18 gear packed →") with a warn dot.
  const partial = { packed: 16, total: 18 };
  const result = computeCompanionReadiness(READY_DRAFT, partial, {
    ...FULL_ENV, gearNeedsConfirm: false, gearConfirmed: true,
  });
  assert.equal(result.pillars.gear, true, 'the confirmation settles the gear pillar');
  assert.equal(result.blocker, null, 'a confirmed pack is no longer the blocker');
  assert.equal(result.pct, 100);

  const html = renderCompanionCardHtml({
    draft: READY_DRAFT,
    gear: partial,
    env: { ...FULL_ENV, gearNeedsConfirm: false, gearConfirmed: true },
    departs: 'in 3h',
  });
  assert.doesNotMatch(html, /data-br-blocker-action="gear-checklist"/,
    'the "gear packed" blocker button is gone once the pack is confirmed');

  // UNCONFIRMED with rows missing still counts: the rule only relaxes for a
  // confirmation, which is the user's word, not a hop the count could take.
  const unconfirmed = computeCompanionReadiness(READY_DRAFT, partial, {
    ...FULL_ENV, gearNeedsConfirm: true, gearConfirmed: false,
  });
  assert.equal(unconfirmed.pillars.gear, false, 'an unconfirmed partial pack is still outstanding');
});

test('TripDialerCompanionCard: BOTH outstanding ⇒ the card cannot read 100% / no blockers', () => {
  // The full reported state, end to end through the rendered HTML.
  const env = { ...FULL_ENV, weatherNeedsReview: true, gearNeedsConfirm: true };
  const result = computeCompanionReadiness(READY_DRAFT, PACKED_GEAR, env);
  assert.equal(result.pillars.weather, false);
  assert.equal(result.pillars.gear, false);
  assert.equal(result.pct, 60, '3 of 5 pillars done');
  assert.ok(result.blocker, 'there IS a blocker');

  const html = renderCompanionCardHtml({ draft: READY_DRAFT, gear: PACKED_GEAR, env, departs: 'in 11h 42m' });
  assert.doesNotMatch(html, /No blockers — ready to depart/,
    'the all-clear line is withheld while work is outstanding');
  assert.doesNotMatch(html, /100% Ready/);
  assert.doesNotMatch(html, /60% Ready/, 'the word "Ready" is never paired with a partial score');
  assert.match(html, /60% · 2 checks to review/);
  assert.match(html, /Review the weather warnings/);
  // The weather + gear radar dots must be amber, not green. Asserted with a
  // lookbehind on the pillar NAME rather than on adjacent markup, so the
  // check survives a wrapper element being added around the label.
  const dotFor = (name) => {
    const i = html.indexOf('>' + name + '<');
    assert.notEqual(i, -1, name + ' radar pillar is rendered');
    const open = html.lastIndexOf('<div class="br-radar-pillar">', i);
    return /<span class="br-dot([^"]*)"><\/span>/.exec(html.slice(open, i))[1];
  };
  assert.match(dotFor('Weather'), /\bwarn\b/, 'the weather dot is amber while warnings are unreviewed');
  assert.match(dotFor('Gear'), /\bwarn\b/, 'the gear dot is amber while the pack is unconfirmed');
  assert.doesNotMatch(dotFor('Route'), /\bwarn\b/, 'the settled pillars stay green');
});

test('TripDialerCompanionCard: falls back to the canonical AT readers when env omits them', () => {
  // A host that only fills the OLD env shape must still get the fix, by
  // reading window.atWeatherStepSatisfied / window.atGearPackPending.
  withWindow({
    atWeatherStepSatisfied: () => false,   // warnings still unreviewed
    atGearPackPending: () => true,          // pack ticked but unconfirmed
  }, () => {
    const result = computeCompanionReadiness(READY_DRAFT, PACKED_GEAR, { ...FULL_ENV });
    assert.equal(result.pillars.weather, false, 'reads atWeatherStepSatisfied when env omits the flag');
    assert.equal(result.pillars.gear, false, 'reads atGearPackPending when env omits the flag');
  });
  // And when the AT view is NOT mounted, the readers degrade to the previous
  // behaviour rather than blocking the card.
  withWindow({}, () => {
    const result = computeCompanionReadiness(READY_DRAFT, PACKED_GEAR, { ...FULL_ENV });
    assert.equal(result.pillars.weather, true, 'no AT view ⇒ no invented weather blocker');
    assert.equal(result.pillars.gear, true, 'no AT view ⇒ no invented gear blocker');
  });
});

// ── The word "Ready" beside a partial score ──
// User report: the card read `60% Ready` while a serious hazard was still to
// be acknowledged. The ARITHMETIC was never wrong — 3 of 5 pillars clear IS
// 60% — but the word beside it claims something the score does not mean: a
// percentage says how much is done, never that you may go. A departure gate
// was counted the same as "set an emergency contact".
//
// So the number stays, the word goes, and the outstanding count takes its
// place — the SAME set the radar dots and the blocker line are drawn from,
// so the pill, the dots and the blocker can no longer tell three stories.
test('TripDialerCompanionCard: the pill states the outstanding count, never "Ready", while any pillar is pending', () => {
  const env = { ...FULL_ENV, weatherNeedsReview: true, gearNeedsConfirm: true };
  const result = computeCompanionReadiness(READY_DRAFT, PACKED_GEAR, env);
  assert.equal(result.pending, 2, 'both outstanding pillars are counted');
  assert.equal(result.total, 5, 'the denominator is the applicable pillar count');
  assert.equal(result.pct, 60, 'the score is unchanged — only the word beside it was wrong');

  const html = renderCompanionCardHtml({ draft: READY_DRAFT, gear: PACKED_GEAR, env, departs: 'in 11h 42m' });
  assert.match(html, /60% · 2 checks to review/, 'the pill names the work that is left');
  assert.doesNotMatch(html, /% Ready/, 'a partial score is never labelled Ready');
  assert.match(html, /br-tp-pill warn/, 'the pill is amber while work is outstanding');
});

test('TripDialerCompanionCard: a fully clear trip still reads 100% Ready', () => {
  // The word is not banned — it is withheld exactly while a pillar is pending.
  const env = { ...FULL_ENV, weatherNeedsReview: false, gearNeedsConfirm: false };
  const result = computeCompanionReadiness(READY_DRAFT, PACKED_GEAR, env);
  assert.equal(result.pending, 0);

  const html = renderCompanionCardHtml({ draft: READY_DRAFT, gear: PACKED_GEAR, env, departs: 'Today' });
  assert.match(html, /100% Ready/);
  assert.match(html, /br-tp-pill success/);
  assert.doesNotMatch(html, /to review/);
  // The pill rides the card HEAD, immediately LEFT of the ▾ toggle (user request
  // 2026-11-23) — not the top of the body beneath the divider.
  const headAt = html.indexOf('br-card-head');
  const head = html.slice(headAt, html.indexOf('br-card-sep', headAt));
  assert.ok(head.indexOf('br-tp-pill') !== -1,
    'the readiness pill is inside the card head');
  assert.ok(head.indexOf('br-tp-pill') < head.indexOf('br-card-toggle'),
    'and sits to the left of the collapse toggle');
  assert.strictEqual((html.match(/br-tp-pill/g) || []).length, 1,
    'there is exactly one pill — moving it must not leave a copy in the body');
});

test('TripDialerCompanionCard: on-trail / completed phases outrank the pill branch', () => {
  // An active trip has an open hazard review by definition, so the pending
  // branch must not overwrite the phase the user is actually in.
  //
  // CHANGED (on-trail card): the active phase no longer renders the readiness
  // pill at all — it renders the on-trail card (state, not preparation), so
  // the assertion is now that the readiness branch is absent ENTIRELY and the
  // on-trail controls are what the user is offered. "On Trail" as a pill is
  // replaced by "· On trail {elapsed}" in the card head, which needs a
  // mission_deployed_at stamp to read a duration.
  const env = { ...FULL_ENV, weatherNeedsReview: true, gearNeedsConfirm: true };
  const active = renderCompanionCardHtml({ draft: READY_DRAFT, gear: PACKED_GEAR, env, phase: 'active', departs: 'Day 2' });
  assert.doesNotMatch(active, /to review/, 'the readiness branch never renders on trail');
  assert.doesNotMatch(active, /br-tp-pill/, 'no readiness pill while the trip is running');
  assert.doesNotMatch(active, /data-br-blocker-action="fix-start"/,
    'the destructive start-date repair is never offered while the trip is running');
  // 2026-11: the temperature cell is replaced by the recommended pace, so the
  // on-trail grid is Pace + Water (the missing emergency contact stays a
  // blocker line, not a cell).
  assert.match(active, /br-ot-cell--pace/, 'the recommended-pace cell renders');
  // NO WATER OR FOOD CELL (user request 2026-12-12: remove the 'Water' and
  // 'Food & electrolytes' cells). The hydration card states both.
  assert.doesNotMatch(active, /br-ot-cell--food/, 'no food cell on the on-trail grid');
  assert.match(active, /br-ot-cell--pace[\s\S]{0,800}br-ot-cell-hint/,
    'the pace cell states its plan band under the number');
  assert.match(active, /br-ot-cell--pace[\s\S]{0,800}(km\/h|—)/,
    'and the value is a pace, or an honest dash when the plan has no distance/time');
  assert.doesNotMatch(active, /trail-weather/, 'no temperature control on trail');
  assert.doesNotMatch(active, /data-br-trail-action="trail-water"/,
    'and no water cell either');
  assert.doesNotMatch(active, /data-br-trail-action="trail-sos"/);
  const wrap = renderCompanionCardHtml({ draft: READY_DRAFT, gear: PACKED_GEAR, env, phase: 'wrap', departs: 'done' });
  assert.match(wrap, /Completed/);
  assert.doesNotMatch(wrap, /to review/);
});

test('TripDialerCompanionCard: the on-trail grid states no water cell', () => {
  // The water cell was the hydration plugin's number, so it came and went with
  // the plugin. It is gone from the card entirely (user request 2026-12-12): the
  // hydration card states the pack, and this card states the walk.
  const on = withWindow(onTrailWindow(), () => renderCompanionCardHtml({
    draft: READY_DRAFT, gear: PACKED_GEAR, phase: 'active',
    env: { ...FULL_ENV, onTrail: true, weatherData: null },
  }));
  assert.doesNotMatch(on, /data-br-trail-action="trail-water"/,
    'no water cell while the plugin is on');
  assert.match(on, /br-ot-cell--pace/, 'the pace cell is still the grid\u2019s first answer');
});

test('TripDialerCompanionCard: a `na` pillar is neither done nor pending, so it never inflates the count', () => {
  // plugin disabled ⇒ the pitch pillar does not apply. Denominator drops to 4,
  // so the outstanding count in the pill is the set that can actually be acted
  // on — not the raw number of amber dots the radar happens to render.
  const env = { ...FULL_ENV, isPluginEnabled: (p) => p !== 'pitch', weatherNeedsReview: true };
  const result = computeCompanionReadiness(READY_DRAFT, PACKED_GEAR, env);
  assert.equal(result.total, 4, 'the disabled pitch pillar leaves the denominator');
  assert.equal(result.pending, 1);
  assert.equal(result.pct, 75, '3 of 4 applicable pillars done');
  const html = renderCompanionCardHtml({ draft: READY_DRAFT, gear: PACKED_GEAR, env, departs: 'in 11h 42m' });
  assert.match(html, /75% · 1 check to review/, 'one outstanding check reads singular');
});
// ── The pitch pillar is a CAMP question, and a day trip never camps ──
// Same user report as the dialer card ("Campsite Pitch" offered on a quick
// day fastpack), on the readiness surface: the pillar used to key off the
// pitch PLUGIN alone, so a trip with no overnight carried a "Verify camp
// pitch" pillar and radar dot it could never satisfy — dragging the score
// down for work the trip shape makes impossible.
//
// Note the pillar MAP deliberately reports `na` as `true` (a pillar that does
// not apply is never counted as pending), so `pillars.pitch` is identical for
// both fixtures. What distinguishes them is whether the pillar COUNTED — the
// denominator, the dot set, and the verdict's own `pitchApplies`.
//
// Written as a PAIR for the same reason as the dialer's: "the day trip has no
// pitch pillar" passes just as well if the overnight trip has none either.
test('TripDialerCompanionCard: a DAY trip carries no pitch pillar, radar dot or score weight', () => {
  const dayEnv = { ...FULL_ENV, overnight: false };
  const night = computeCompanionReadiness(READY_DRAFT, PACKED_GEAR, FULL_ENV);
  const day = computeCompanionReadiness(READY_DRAFT, PACKED_GEAR, dayEnv);

  // ANCHOR: the overnight fixture really does have all three.
  assert.equal(night.pitchApplies, true);
  assert.equal(night.total, 5, 'precondition: five applicable pillars when the trip camps');
  assert.match(renderCompanionCardHtml({ draft: READY_DRAFT, gear: PACKED_GEAR, env: FULL_ENV, departs: '3d left' }),
    /Pitch</, 'precondition: and the radar dot is painted');

  // The reported bug.
  assert.equal(day.pitchApplies, false, 'the verdict reports that pitch does not apply to a day trip');
  assert.equal(day.overnight, false);
  assert.equal(day.total, 4, 'the pitch pillar leaves the denominator rather than sitting there unsatisfiable');
  assert.equal(day.pct, 100, 'a fully packed day trip is 4 of 4 ready; the night trip it mirrors was 4 of 5');

  const html = renderCompanionCardHtml({ draft: READY_DRAFT, gear: PACKED_GEAR, env: dayEnv, departs: '3d left' });
  assert.doesNotMatch(html, /Pitch</, 'the radar paints no pitch dot for a day trip');
  // The other four pillars are untouched: this is a gate on PITCH, not on the trip.
  assert.match(html, /Route</);
  assert.match(html, /SOS</);
});

// The env flag is what the host states; when a surface has none, the card asks
// the canonical owner (GearPackCore, through the window.__tdTripShapeFacts
// seam) instead of assuming the trip camps. collectCompanionParams is that
// host, so it is where the shape has to be answered honestly — and the stub
// here RECORDS what it was asked, because "the host passed the right draft"
// is the claim this unit can actually make (GearPackCore.tests.js owns the
// shape rules themselves).
test('TripDialerCompanionCard: collect derives the trip shape from the canonical owner', () => {
  function collect(draft, shape) {
    const asked = [];
    const win = {
      localStorage: mkLocalStorage({}),
      atDeriveTripState: () => 'pre-deploy',
      __tdTripShapeFacts: (d) => { asked.push(d); return shape; },
    };
    return { params: withWindow(win, () => collectCompanionParams(draft, { isPluginEnabled: () => true })), asked: asked };
  }

  const NIGHT = { origin: 'Trailhead', destination: 'Summit', nights: 1 };
  const night = collect(NIGHT, { shape: 'overnight', overnight: true, quick: false });
  assert.equal(night.params.env.overnight, true, 'an overnight verdict from the owner is stated as overnight');
  assert.equal(night.asked.length, 1, 'the owner is asked exactly once');
  assert.equal(night.asked[0], NIGHT, 'and it is asked about THIS draft, not a stale one');

  // The reported trip: five hours out and back, no camp.
  const DAY = { origin: 'Trailhead', destination: 'Summit', durationHours: 5 };
  const day = collect(DAY, { shape: 'day', overnight: false, quick: true });
  assert.equal(day.params.env.overnight, false, "a day fastpack's verdict is stated as a DAY trip");
  const verdict = computeCompanionReadiness(DAY, PACKED_GEAR, day.params.env);
  assert.equal(verdict.pitchApplies, false, 'and the collected env withholds the pitch pillar');
  assert.equal(verdict.total, 4);

  // Fails CLOSED: the owner not loaded is not evidence that the trip camps —
  // the bug was pitch advice on a day trip, and a missing seam must not invert
  // that.
  const noOwner = withWindow({ localStorage: mkLocalStorage({}), atDeriveTripState: () => 'pre-deploy' },
    () => collectCompanionParams(NIGHT, { isPluginEnabled: () => true }));
  assert.equal(noOwner.env.overnight, false, 'with no owner loaded the shape is unknown, hence not overnight');
});

// ── The on-trail card ──────────────────────────────────────────────────
// While the trip is RUNNING this card reports state, not preparation. The
// pre-trip version scored five pillars, offered a repair for the top one and
// listed a departure window; mid-trip the start date has passed on purpose and
// the pack is closed, so none of that is live — and the top blocker was
// literally "Start date passed — update it", a button wired to
// tdFixPastStart(), which rewrites startDate to now + 5 min. One tap
// re-anchored the window of the trip the user was standing in.

const ON_TRAIL_WPS = [
  { id: 'w1', name: 'Collado del Lobo', lat: 40.1, lon: -3.2, distKm: 0 },
  { id: 'w2', name: 'Fuente de los Navarros', lat: 40.2, lon: -3.3, distKm: 8.4 },
  { id: 'w3', name: 'Refugio', lat: 40.3, lon: -3.4, distKm: 21 },
];

// A window that answers the seams the on-trail card reads: the check-in
// pointer, the solar calculator, the hydration planner, and the two panel
// openers (so the actions can be asserted, not just rendered).
function onTrailWindow(over = {}) {
  const wps = ON_TRAIL_WPS;
  const rec = { opened: [], sos: 0 };
  const win = {
    localStorage: mkLocalStorage({ td_user_profile: JSON.stringify({ emergencyName: 'Ana', emergencyPhone: '555' }) }),
    atDeriveTripState: () => 'active',
    atLoadConfirmState: () => ({ mission_deployed_at: new Date(Date.now() - 84 * 60000).toISOString() }),
    // The canonical seam's real shape: the pointer PLUS the reached set. The
    // card no longer reads the pointer's own km as "distance walked" (audit
    // §3.4); progress is the projection's answer for who is actually reached.
    atCurrentLocation: () => ({
      waypoints: wps, current: wps[2], complete: false, total: wps.length,
      visitedIds: ['w1', 'w2'], arrivedCount: 2,
    }),
    TripTimeAdvisor: { sunTimesFor: () => ({ sunrise: 6 * 60 + 40, sunset: 20 * 60 + 14 }) },
    HydrationScenarioCalculator: {
      tripDraftScenario: () => ({ people: [{}] }),
      calculate: () => ({ totalWater: 9.4 }),
    },
    globalOpenWidgetFullPanel: (name) => { rec.opened.push(name); return true; },
    // The hydration row opens the PANEL (the surface with the estimate and the
    // plan); the full widget's dashboard body is the meal plan now.
    globalShowPanel: (name) => { rec.opened.push(name); return true; },
    atOpenEmergencySetup: () => { rec.sos += 1; },
    __tdWeatherService: { getWeatherData: () => ({ current: { temp: 14, feel: 12, wind: 18 } }) },
  };
  win.__rec = rec;
  Object.assign(win, over);
  return win;
}

test('TripDialerCompanionCard: the on-trail card reports state, not a readiness score', () => {
  const w = onTrailWindow();
  const html = withWindow(w, () => renderCompanionCardHtml({
    // An on-trail card is drawn for a trip already under way, so its start is
    // behind the render clock (the shared fixture's 2028 date reads as a
    // future trip and hides the sun rows).
    draft: { ...READY_DRAFT, startDate: new Date(Date.now() - 2 * 3600000).toISOString() },
    gear: PACKED_GEAR,
    phase: 'active',
    env: { ...FULL_ENV, weatherData: w.__tdWeatherService.getWeatherData(), onTrail: true },
  }));

  // The card names the NEXT stop and leaves the progress bar to the Active Trip
  // footer — one statement of the walk, beside the CTA.
  assert.match(html, /Refugio/, 'it names the waypoint that is next');
  assert.doesNotMatch(html, /br-ot-route|br-ot-prog/,
    'and draws no second progress bar (that lives in the Active Trip footer)');

  // Daylight through the ONE solar calculator, at the waypoint the user is at.
  // The countdown is now withheld until the light is inside its last six hours,
  // so this fact is read on a render taken near sunset (user request
  // 2026-11-21: don't show it "if it is too far in the future").
  // The countdown is withheld until the light is inside its last six hours
  // (user request 2026-11-21: don't show it "if it is too far in the future"),
  // so a render at the fixture's hour states no sunset at all. The sunset row
  // itself, and that it comes from TripTimeAdvisor, is pinned by the daylight
  // window tests below (19:45 / 20:10 / 16:30 renders).
  assert.doesNotMatch(html, /br-ot-sun\x22/,
    'no sunset countdown while the light is hours ahead');

  // Time on trail, from the mission stamp — not " · Live".
  // The elapsed is measured from a stamp built as `Date.now() - 84 * 60000` at
  // FIXTURE time against `Date.now()` again at RENDER time, so the two readings
  // sit on either side of a wall-clock minute boundary — it failed in a
  // full-suite run and passed when the file ran alone seconds later.
  //
  // The tolerated band is 83–85 minutes, and the DOWNWARD end is the common one:
  // `atLoadConfirmState` is a thunk, so the stamp is built `Date.now() - 84min`
  // when the card CALLS it — after the render already captured its own `now`.
  // The card floors (`Math.floor((nowMs - ms) / 60000)`), so any measurable gap
  // between those two reads floors to 1h 23m; a minute boundary crossed the
  // other way gives 1h 24m/1h 25m. Anything else — 1h 20m, an hour out, a
  // missing head — still fails.
  assert.match(html, /On trail 1h 2[345]m/,
    'the head states how long the trip has been running (got '
    + (/On trail [^<]*/.exec(html) || ['(none)'])[0] + ')');
  assert.doesNotMatch(html, /· Live/, 'the old live sub-label is gone');

  // The pre-trip facts are GONE, and the readiness score with them.
  assert.doesNotMatch(html, /Departs/, 'a departure countdown means nothing mid-trip');
  assert.doesNotMatch(html, /br-micro-radar/, 'no pillar radar on trail');
  assert.doesNotMatch(html, /br-tp-pct/, 'no readiness percentage on trail');
  assert.doesNotMatch(html, /br-ot-pre/,
    'the pre-trip checks line is hidden while the trip is active');
});

// ── The deploy stamp's SHAPE: never raw-Date.parse a legacy en-GB string ──
// User report: the head read ` · On trail 2136h 0m` while the hero timer
// beside it read "Past planned end · 1h 43m". 2136h = 89 days = exactly the
// distance from 7 OCTOBER (today, the en-GB "07/10/2026" the legacy locale
// writer stores) to 10 JULY — the US reading Date.parse gives that string.
// The card must delegate the parse to atParseDeployStamp (ActiveTripView's
// exported seam, always present in the shell), the same rule the hero,
// TimerWidget and the completed-trip summary each already follow.
test('TripDialerCompanionCard: the on-trail elapsed parses the deploy stamp through the canonical seam', () => {
  const asked = [];
  // ONE clock for the card and the stamp. `_renderOnTrailCard` reads `nowMs`
  // BEFORE it asks the seam for the deploy stamp, so a stamp built from its own
  // `Date.now()` lands a fraction of a millisecond after that read and the
  // card's `Math.floor((now - stamp) / 60000)` turns 120 minutes into 119. This
  // test then passed or failed on whether the two reads shared a millisecond —
  // it failed in a full-suite run ("On trail 1h 59m") and passed run alone.
  // Pinning both ends to one `now` (the card's own `params.now` seam) makes the
  // elapsed exact; the claim stays sharp, because 2h 1m, 2136h, an hour out or a
  // missing head still fail.
  const now = Date.now();
  const w = onTrailWindow({
    atLoadConfirmState: () => ({ mission_deployed_at: '07/10/2026 06:00' }),
    // The stub RECORDS the raw stamp it was handed: "the card delegates
    // instead of raw-parsing" is the claim under test. The seam's own
    // day-first behaviour is pinned in ActiveTripView.tests.js (Group 31-B).
    atParseDeployStamp: (raw) => {
      asked.push(raw);
      return now - 2 * 3600000; // the truth: deployed exactly 2h before `now`
    },
  });
  const html = withWindow(w, () => renderCompanionCardHtml({
    draft: { ...READY_DRAFT },
    gear: PACKED_GEAR,
    phase: 'active',
    env: { ...FULL_ENV, weatherData: w.__tdWeatherService.getWeatherData(), onTrail: true },
    now,
  }));
  assert.equal(asked.length, 1,
    'the confirm-state deploy stamp is parsed through atParseDeployStamp');
  assert.equal(asked[0], '07/10/2026 06:00',
    'and the seam receives the RAW stamp, un-mangled');
  assert.match(html, /On trail 2h 0m/, 'the head states the real 2h elapsed');
  assert.doesNotMatch(html, /2136h/,
    'never the US-parsed 89-day fabrication the user reported');
});

// With no seam loaded the card must not fall back to the US reading either:
// an ambiguous day-first slash shape yields the honest ' · Live' placeholder,
// because a fabricated duration is worse than none (the philosophy
// atCanonicalizeDeployStamps states for unparseable stamps). Epoch and ISO
// stamps stay locale-independent and keep working — the default on-trail
// fixture above proves that half.
test('TripDialerCompanionCard: an absent seam never fabricates a duration from an ambiguous stamp', () => {
  const w = onTrailWindow({
    atLoadConfirmState: () => ({ mission_deployed_at: '07/10/2026 06:00' }),
  });
  const html = withWindow(w, () => renderCompanionCardHtml({
    // An on-trail card is drawn for a trip already under way, so its start is
    // behind the render clock (the shared fixture's 2028 date reads as a
    // future trip and hides the sun rows).
    draft: { ...READY_DRAFT, startDate: new Date(Date.now() - 2 * 3600000).toISOString() },
    gear: PACKED_GEAR,
    phase: 'active',
    env: { ...FULL_ENV, weatherData: w.__tdWeatherService.getWeatherData(), onTrail: true },
  }));
  assert.match(html, /· Live/, 'the honest placeholder renders instead of a wrong number');
  assert.doesNotMatch(html, /On trail \d/,
    'no elapsed duration is claimed from a stamp this context cannot date');
});

// User request: once the trip is ACTIVE the pre-trip checks line is hidden —
// "1 pre-trip check still open — 0 of 3 gear packed" is pre-trip news reading
// as scolding mid-trip. The verdict still computes and names what is open (the
// Trip Dialer panel owns readiness); the on-trail card never renders the line.
test('TripDialerCompanionCard: the on-trail card hides the pre-trip checks line', () => {
  const w = onTrailWindow();
  const env = {
    ...FULL_ENV, weatherData: w.__tdWeatherService.getWeatherData(),
    weatherNeedsReview: true, onTrail: true,
  };
  const verdict = withWindow(w, () => computeCompanionReadiness(READY_DRAFT, PACKED_GEAR, env));
  assert.deepEqual(verdict.open.map((p) => p.key), ['weather'],
    'the verdict still names WHICH checks are open, for the Trip Dialer');

  const html = withWindow(w, () => renderCompanionCardHtml({
    draft: { ...READY_DRAFT }, gear: PACKED_GEAR, phase: 'active', env,
  }));
  assert.doesNotMatch(html, /br-ot-pre/,
    'no pre-trip checks line renders while the trip is active');
  assert.doesNotMatch(html, /pre-trip check/,
    'and none of the pre-trip copy leaks into the on-trail card');
});

test('TripDialerCompanionCard: several open checks stay off the on-trail card', () => {
  const w = onTrailWindow({ localStorage: mkLocalStorage({}) });
  const env = {
    ...FULL_ENV, emergencyContact: { name: '', phone: '' },
    weatherData: w.__tdWeatherService.getWeatherData(),
    weatherNeedsReview: true, onTrail: true,
  };
  const html = withWindow(w, () => renderCompanionCardHtml({
    draft: { ...READY_DRAFT }, gear: PACKED_GEAR, phase: 'active', env,
  }));
  assert.doesNotMatch(html, /pre-trip check/,
    'two open checks render no pre-trip line while the trip is active');

  // A third outstanding check (gear still unpacked): still nothing rendered —
  // the card itself opens the Trip Dialer, which owns the readiness list.
  const htmlThree = withWindow(w, () => renderCompanionCardHtml({
    draft: { ...READY_DRAFT }, gear: { packed: 0, total: 2 }, phase: 'active',
    env: { ...env, gearNeedsConfirm: false },
  }));
  assert.doesNotMatch(htmlThree, /pre-trip check/,
    'and the three-open-check case ("0 of 2 gear packed") never ships mid-trip either');
});

test('TripDialerCompanionCard: the destructive start-date blocker cannot appear on trail', () => {
  const w = onTrailWindow();
  const verdict = withWindow(w, () => computeCompanionReadiness(
    { ...READY_DRAFT, startDate: new Date(Date.now() - 3600000).toISOString() },
    PACKED_GEAR,
    { ...FULL_ENV, onTrail: true }
  ));
  assert.notEqual(verdict.blocker && verdict.blocker.key, 'route',
    'a trip in progress never has a route blocker');
  assert.equal(verdict.pillars.route, true,
    'the route pillar is n/a while running, so it cannot count against readiness');
  const html = withWindow(w, () => renderCompanionCardHtml({
    draft: { ...READY_DRAFT, startDate: new Date(Date.now() - 3600000).toISOString() },
    gear: PACKED_GEAR, phase: 'active', env: { ...FULL_ENV, onTrail: true },
  }));
  assert.doesNotMatch(html, /data-br-blocker-action="fix-start"/,
    'the button that rewrites startDate to now is never rendered mid-trip');
  assert.doesNotMatch(html, /Start date passed/);
});

test('TripDialerCompanionCard: a missing emergency contact IS still on-trail news', () => {
  const w = onTrailWindow({ localStorage: mkLocalStorage({}) });
  const html = withWindow(w, () => renderCompanionCardHtml({
    draft: { ...READY_DRAFT }, gear: PACKED_GEAR, phase: 'active',
    env: { ...FULL_ENV, emergencyContact: { name: '', phone: '' }, onTrail: true },
  }));
  assert.match(html, /No emergency contact/, 'the one pre-trip item that still matters on trail');
  assert.match(html, /data-br-trail-action="trail-sos"/);
});

test('TripDialerCompanionCard: the three on-trail controls open what they name', () => {
  const w = onTrailWindow();
  withWindow(w, () => {
    assert.equal(TripDialerCompanionCard.runTrailAction(TripDialerCompanionCard.trailActions.weather), true);
    assert.equal(TripDialerCompanionCard.runTrailAction(TripDialerCompanionCard.trailActions.water), true);
    assert.equal(TripDialerCompanionCard.runTrailAction(TripDialerCompanionCard.trailActions.sos), true);
  });
  assert.deepEqual(w.__rec.opened, ['Forecast', 'hydration-and-nutrition'],
    'weather opens the Weather panel and water opens the Hydration & Nutrition panel');
  assert.equal(w.__rec.sos, 1, 'SOS opens the emergency-contact dialog this card already used');

  // No seam, no silent no-op dressed as a control.
  const bare = withWindow({ localStorage: mkLocalStorage({}) }, () => TripDialerCompanionCard.runTrailAction('trail-weather'));
  assert.equal(bare, false, 'with no panel seam the action reports it did nothing');
});

test('TripDialerCompanionCard: the Water cell opens the log the hydration card opens', () => {
  // User request 2026-11-21: tapping Water "should open the same as" the
  // hydration card's consumption row — the On-trail LOG, where what was drunk
  // is recorded, not the read-only plan panel.
  let dialogOpened = 0;
  const w = onTrailWindow({
    HydrationOnTrailDialog: { openOnTrailDialog: () => { dialogOpened++; return { close() {} }; } }
  });
  withWindow(w, () => {
    assert.equal(TripDialerCompanionCard.runTrailAction('trail-water'), true);
  });
  assert.equal(dialogOpened, 1, 'the cell calls the On-trail dialog the card row calls');
  assert.deepEqual(w.__rec.opened, [], 'and does not fall back to the plan panel');

  // A dialog that cannot open (no confirm seam) still lands somewhere: the
  // panel stays the fallback rather than a press that does nothing.
  const fallback = onTrailWindow({
    HydrationOnTrailDialog: { openOnTrailDialog: () => null }
  });
  withWindow(fallback, () => {
    assert.equal(TripDialerCompanionCard.runTrailAction('trail-water'), true);
  });
  assert.deepEqual(fallback.__rec.opened, ['hydration-and-nutrition'],
    'when the dialog cannot open, the panel is the fallback');
});

test('TripDialerCompanionCard: the card no longer states its own progress fraction', () => {
  // The card used to print "0 of 2 stops · 0%" above a route track. Both are
  // gone (user request 2026-12-11): the Active Trip hero footer owns the bar,
  // and a second fraction here could disagree with it (the row once read
  // "1 / 1 stops" at 0% while the dialer said "0 of 2 waypoints logged").
  const stop = { name: '38.9838, -3.9307', lat: 40.1, lon: -3.2, distKm: 0 };
  const progressOf = (arrived) => {
    const w = onTrailWindow({
      atCurrentLocation: () => ({
        waypoints: [stop], current: null, complete: false,
        total: 2, arrivedCount: arrived,
        visitedIds: arrived ? ['wp-0'] : [],
      }),
    });
    return withWindow(w, () => renderCompanionCardHtml({
      draft: { ...READY_DRAFT, destination: '', routeId: '', waypoints: [stop], startDate: new Date(Date.now() - 2 * 3600000).toISOString() },
      gear: PACKED_GEAR, phase: 'active', env: { ...FULL_ENV, onTrail: true },
    }));
  };
  const fresh = progressOf(0);
  assert.doesNotMatch(fresh, /br-ot-proglbl|br-ot-progpct/, 'no stop fraction and no percentage');
  assert.doesNotMatch(fresh, /br-ot-route/, 'and no route track beside them');
  assert.doesNotMatch(fresh, /0 of 2 stops/, 'the fraction the dialer prints is not repeated here');
  const started = progressOf(1);
  assert.doesNotMatch(started, /br-ot-prog|br-ot-route/, 'the row stays gone once the walk starts');
});

test('TripDialerCompanionCard: detected nearby POIs are a cell that opens the Nearby POIs full view', () => {
  // User request 2026-11-27: the on-trail grid should carry the places the
  // route actually passes, and tapping them should open the Nearby POIs
  // widget — the surface that lists, filters and frames them on the map.
  const draft = {
    ...READY_DRAFT,
    waypoints: [
      { name: 'Trailhead', lat: 40.1, lon: -3.2 },
      { name: 'Refugio', lat: 40.3, lon: -3.4 },
    ],
  };
  const poiSeams = {
    routeLineLatLngs: (d, coords) => coords,
    fmtRouteDist: (km) => Number(km).toFixed(1) + ' km',
    routePoisNearby: () => [
      { name: 'Fuente del Roble', km: null, routeKm: 0.4 },
      { name: 'Mirador Alto', km: null, routeKm: 1.1 },
    ],
  };
  const w = onTrailWindow({ RouteUiHelpers: poiSeams });
  const html = withWindow(w, () => renderCompanionCardHtml({
    draft: { ...draft, startDate: new Date(Date.now() - 2 * 3600000).toISOString() },
    gear: PACKED_GEAR, phase: 'active', env: { ...FULL_ENV, onTrail: true },
  }));
  // The places ride the NEXT row, as the route pane's stop row does, and each
  // one is a door to the Nearby POIs view.
  assert.match(html, /<div class="br-ot-pois">/,
    'the detected places are a list inside the next row');
  assert.match(html, /data-br-trail-action="trail-pois" aria-label="Open Fuente del Roble in Nearby POIs"/,
    'each place names itself and where it goes');
  assert.match(html, /<span class="br-ot-pois-km">0\.4 km from the route<\/span>/,
    'and states how far it sits from the route');
  const rowHtml = html.slice(html.indexOf('br-ot-nextrow'));
  assert.ok(rowHtml.indexOf('br-ot-nextname') < rowHtml.indexOf('br-ot-nextfoot')
    && rowHtml.indexOf('br-ot-nextfoot') < rowHtml.indexOf('br-ot-pois'),
    'the order is the route pane\u2019s: name, foot, then the places');
  assert.doesNotMatch(html, /br-ot-cell--pois/,
    'the same places are not stated twice (no grid cell beside the list)');
  // ONE PLACE AND THE DOOR (user request 2026-12-14: "only show the nearest POI
  // and the see all … in 1 line"). The nearest is the one with the smallest
  // distance, not the first one detected.
  assert.equal((html.match(/class="br-ot-pois-row"/g) || []).length, 1,
    'exactly one place is listed (got '
      + (html.match(/class="br-ot-pois-row[^"]*"/g) || []).join(', ') + ')');
  assert.doesNotMatch(html, /Mirador Alto/,
    'and it is the nearest of the detected places');
  assert.match(html, /See all 2 places/,
    'with one door that counts every place');

  withWindow(w, () => {
    assert.equal(TripDialerCompanionCard.runTrailAction(TripDialerCompanionCard.trailActions.pois), true);
  });
  assert.deepEqual(w.__rec.opened, ['NearbyTrails'],
    'the tap opens the Nearby POIs full widget through the registry seam');

  // Nothing detected → no cell: an empty door is not a fact.
  const none = onTrailWindow({
    RouteUiHelpers: { routeLineLatLngs: (d, coords) => coords, fmtRouteDist: (km) => km + ' km', routePoisNearby: () => [] },
  });
  const noCell = withWindow(none, () => renderCompanionCardHtml({
    draft: { ...draft, startDate: new Date(Date.now() - 2 * 3600000).toISOString() },
    gear: PACKED_GEAR, phase: 'active', env: { ...FULL_ENV, onTrail: true },
  }));
  assert.doesNotMatch(noCell, /br-ot-pois/, 'no detected place → no places list');

  // A trip whose stops live in the SAVED route (`routeId`, no inline
  // `draft.waypoints`) still counts: the resolver is the same one the route
  // pane reads, and reading only the inline list hid the places the route
  // passes (user report 2026-12-04).
  const resolved = onTrailWindow({
    RouteUiHelpers: {
      resolveActiveRoute: () => ({
        waypoints: [{ name: 'Trailhead', lat: 40.1, lon: -3.2 }, { name: 'Refugio', lat: 40.3, lon: -3.4 }],
      }),
      routeLineLatLngs: (d, coords) => coords,
      fmtRouteDist: (km) => km + ' km',
      routePoisNearby: () => [{ name: 'Fuente del Roble', km: null, routeKm: 0.4 }],
    },
  });
  const resolvedHtml = withWindow(resolved, () => renderCompanionCardHtml({
    draft: { ...READY_DRAFT, routeId: 'r1', waypoints: [], startDate: new Date(Date.now() - 2 * 3600000).toISOString() },
    gear: PACKED_GEAR, phase: 'active', env: { ...FULL_ENV, onTrail: true },
  }));
  assert.match(resolvedHtml, /br-ot-pois-row/,
    'a saved route\u2019s stops count even with no inline waypoints');
});

test('TripDialerCompanionCard: on-trail rows are omitted rather than invented', () => {
  // No route, no solar seam, no hydration bridge: the card says what it knows
  // and drops the rest. A placeholder would be a measurement never taken.
  const w = onTrailWindow({
    atCurrentLocation: () => null,
    TripTimeAdvisor: undefined,
    HydrationScenarioCalculator: undefined,
  });
  const html = withWindow(w, () => renderCompanionCardHtml({
    draft: { ...READY_DRAFT }, gear: PACKED_GEAR, phase: 'active',
    env: { ...FULL_ENV, onTrail: true, weatherData: null },
  }));
  assert.doesNotMatch(html, /br-ot-route|br-ot-prog/,
    'no progress row here at all — the Active Trip footer owns the bar');
  assert.doesNotMatch(html, /br-ot-sun/, 'no solar answer ⇒ no daylight row');
  assert.doesNotMatch(html, /data-br-trail-action="trail-water"/,
    'no water cell to invent a figure for');
  assert.match(html, /br-ot-cell--pace/, 'the pace cell remains');
});

test('TripDialerCompanionCard: the card states no food or water cell', () => {
  // User request 2026-12-12: remove the 'Water' and 'Food & electrolytes' cells.
  // Both figures belong to the hydration card, which can also log them; a cell
  // here only repeated the plan and opened a panel.
  const w = {
    HydrationScenarioCalculator: {
      tripDraftScenario: () => ({}),
      calculate: () => ({ totalWater: 1.2, foodKg: 1.24, electrolytes: 4 }),
    },
    JournalService: { readIntakeFoodGrams: function () { return 250; } },
  };
  const html = withWindow(w, () => renderCompanionCardHtml({
    draft: READY_DRAFT, gear: PACKED_GEAR, phase: 'active',
    env: { ...FULL_ENV, onTrail: true, weatherData: null },
  }));
  assert.doesNotMatch(html, /br-ot-cell--food/, 'no food cell');
  assert.doesNotMatch(html, /data-br-trail-action="trail-water"/, 'no water cell');
});

test('TripDialerCompanionCard: on trail the cells state the bag, not the plan', () => {
  // User request 2026-12-08: "if ON trail mode, we need to show how many liters
  // we have left for water and something similar for food. we don't care about
  // what is planned but what it is packed in the gear backpack". The pack's own
  // seam (snapshotRows — the PACKED rows with the weight it resolves) answers,
  // so the card states the bag the gear list shows.
  const w = onTrailWindow(); // the plan says 9.4 L
  w.gearPackChecklistProgress = {
    snapshotRows: () => ([
      { name: 'Water Carry 2.2L', syncId: 'hyd:water', g: 2200 },
      { name: 'Cook Water 0.4L', syncId: 'hyd:cookWater', g: 400 },
      { name: 'Food Rations 0.6 kg', syncId: 'hyd:food', g: 600 },
      { name: 'Electrolyte Tabs x3', syncId: 'hyd:electrolyte', g: 15 },
      { name: 'Tent 2p', syncId: '', g: 1250 },
    ]),
  };
  const html = withWindow(w, () => renderCompanionCardHtml({
    draft: { ...READY_DRAFT }, gear: PACKED_GEAR, phase: 'active',
    env: { ...FULL_ENV, onTrail: true, weatherData: null },
  }));
  // The cell is gone (user request 2026-12-12), so the pack's litres are not
  // stated here at all — the hydration card owns them.
  assert.doesNotMatch(html, /data-br-trail-action="trail-water"/,
    'the card states no water cell, packed or planned');
  assert.doesNotMatch(html, /br-ot-cell--food/,
    'and no food cell states the packed rations either');

  // An empty bag is a fact, not a gap: it states 0 rather than falling back to
  // the plan the walker did not pack.
  const emptyWin = onTrailWindow();
  emptyWin.gearPackChecklistProgress = { snapshotRows: () => ([]) };
  const empty = withWindow(emptyWin, () => renderCompanionCardHtml({
    draft: { ...READY_DRAFT }, gear: PACKED_GEAR, phase: 'active',
    env: { ...FULL_ENV, onTrail: true, weatherData: null },
  }));
  assert.doesNotMatch(empty, /data-br-trail-action="trail-water"/,
    'an unreadable pack states no water cell at all');
});

// ── Sun windows ────────────────────────────────────────────────────────
// User request: "if we are detecting that it is almost sunrise… we could
// mention when, the temp etc. something useful about it like best way to
// depart… do something similar when detecting that sunset is close."
//
// Both windows state the same three facts — when the event is, what the
// temperatures are, and what to do about it — because the two are the same
// kind of statement at each end of the day. The sunrise one carries the
// opportunity (the cool hours, spent before the day's own high arrives); the
// sunset one rides the daylight row, which already owns the deadline.
//
// `params.now` pins the clock: these are the only time-relative rows on the
// card, so asserting them must not depend on when the suite happens to run.
function sunWindowHtml(over, nowIso, envOver) {
  const w = onTrailWindow(over);
  const html = withWindow(w, () => renderCompanionCardHtml({
    // An on-trail card renders for a trip that has STARTED: the shared
    // READY_DRAFT is 2028, which would (correctly) hide the sun rows as
    // future-trip noise. The pinned now is 2026-09-18, so the fixture starts
    // that morning.
    draft: { ...READY_DRAFT, startDate: '2026-09-18T08:00' },
    gear: PACKED_GEAR, phase: 'active', now: nowIso,
    env: { ...FULL_ENV, onTrail: true, ...(envOver || {}) },
  }));
  return { html, w };
}

// Sunrise 06:14, sunset 20:40 — the fixed day every case below is rendered on.
const SUN_DAY = { TripTimeAdvisor: { sunTimesFor: () => ({ sunrise: 6 * 60 + 14, sunset: 20 * 60 + 40 }) } };

// 05:32 — 42 min before sunrise.
const BEFORE_RISE = '2026-09-18T05:32:00';

const caseWeather = (over) => ({
  current: { temp: 6, wind: 4, ...(over.current || {}) },
  days: [Object.assign({ actualHigh: 24, actualLow: 3 }, over.day || {})],
});

test('TripDialerCompanionCard: a close sunrise states when, the temps and the window', () => {
  const { html } = sunWindowHtml(SUN_DAY, BEFORE_RISE, { weatherData: caseWeather({}) });

  assert.match(html, /br-ot-sunrise/,
    'the sunrise window is its own row while the sun is still down');
  assert.match(html, /Sunrise 06:14 — in 42m/,
    'it states WHEN the sun comes up and how far off it is, in the user\'s clock');
  assert.match(html, /6° now, 24° high/,
    'and the temperatures the window is about: the reading now, the day\'s own high');
  assert.match(html, /best window to move is first light/,
    'with what to do about it — the departure advice, stated as the window it belongs to');
  assert.doesNotMatch(html, /stop and make camp/,
    'a sunrise is not a camp alarm');
  assert.doesNotMatch(html, /Sunset 20:40 — 15h 8m of light left/,
    'before sunrise the sunset/daylight-left row is suppressed (not useful until the sun is up)');
});

test('TripDialerCompanionCard: a hot day turns the sunrise line into an order to move', () => {
  // 31 °C is past the app's heat threshold (28), where the per-day plan gives
  // the day a heat buffer and says "start early": the cool hours have to be
  // SPENT, not merely noted.
  const { html } = sunWindowHtml(SUN_DAY, BEFORE_RISE, { weatherData: caseWeather({ day: { actualHigh: 31 } }) });
  assert.match(html, /6° now, 31° high/, 'the day\'s own high is what makes the window matter');
  assert.match(html, /move now — the heat builds from here/,
    'the advice switches on the heat threshold, not on a second opinion');
  assert.doesNotMatch(html, /best window to move is first light/);
});

test('TripDialerCompanionCard: the sunrise window closes once the sun is up', () => {
  // 07:10 — the 06:14 sunrise is 56 min BEHIND. "Sunrise is near" is stale news
  // then, and the daylight row already owns the rest of the day.
  const { html } = sunWindowHtml(SUN_DAY, '2026-09-18T07:10:00', { weatherData: caseWeather({}) });
  assert.doesNotMatch(html, /br-ot-sunrise/, 'no sunrise row after the sun is up');
  assert.doesNotMatch(html, /best window to move/);
  assert.doesNotMatch(html, /br-ot-sun"/,
    'and the sunset countdown is still hours off at 07:10, so it stays back');
});

test('TripDialerCompanionCard: a close sunset adds the temps and the action to the daylight row', () => {
  // 19:45 — 55 min of light left (the daylight row's amber band). Non-overnight
  // day trip: the actionable advice is to get back, not to camp.
  const { html } = sunWindowHtml(SUN_DAY, '2026-09-18T19:45:00', { weatherData: caseWeather({}) });
  assert.match(html,
    /Sunset 20:40 · 55m left · 6° now, 3° overnight · try to get back as soon as you can/,
    'the deadline arrives with the temperatures and the decision attached');
  assert.match(html, /class="br-ot-sun"/, 'it is still the daylight row (no sunrise row this late)');
  assert.doesNotMatch(html, /br-ot-sunrise/);
});

test('TripDialerCompanionCard: inside the last 45 minutes the sunset row says what to do NOW', () => {
  // 20:10 — 30 min of light: crit threshold (<45). Non-overnight day trip:
  // getting back is the action, not camping.
  const { html } = sunWindowHtml(SUN_DAY, '2026-09-18T20:10:00', { weatherData: caseWeather({}) });
  assert.match(html, /br-ot-sun crit/, 'the crit tone is unchanged');
  assert.match(html, /Sunset 20:40 · 30m left · 6° now, 3° overnight · try to get back as soon as you can/,
    'inside the last 45 minutes the row states the action');
});

test('TripDialerCompanionCard: mid-day is neither window — the card adds nothing', () => {
  const { html } = sunWindowHtml(SUN_DAY, '2026-09-18T13:00:00', { weatherData: caseWeather({}) });
  assert.doesNotMatch(html, /br-ot-sunrise/, 'no sunrise row at 13:00');
  assert.doesNotMatch(html, /overnight|before dark|first light/, 'and no sun-window copy anywhere');
  assert.doesNotMatch(html, /br-ot-sun/,
    'the sunset countdown is withheld while the light is still hours away (user request 2026-11-21)');

  // Even 4h 10m out is too early — the countdown appears only in the last hour.
  const evening = sunWindowHtml(SUN_DAY, '2026-09-18T16:30:00', { weatherData: caseWeather({}) });
  assert.doesNotMatch(evening.html, /br-ot-sun/,
    'and stays hidden until the last hour before sunset');
});

test('TripDialerCompanionCard: the Trip Route row waits for the last hour and names golden hour', () => {
  const at = (nowIso) => withWindow(onTrailWindow(SUN_DAY), () => renderTrailSunWarningHtml({
    draft: { ...READY_DRAFT, startDate: '2026-09-18T08:00' },
    now: nowIso,
    env: { onTrail: true, weatherData: caseWeather({}) },
    maxSunsetLeftMins: 60,
    goldenHourNote: true,
  }));

  assert.doesNotMatch(at('2026-09-18T17:00:00'), /br-ot-sun/,
    '3h 40m of light is not a warning: the Trip Route row waits for the last hour (user request 2026-11-24)');
  const lastHour = at('2026-09-18T19:45:00');
  assert.match(lastHour, /Sunset 20:40 · 55m left · golden hour/,
    'inside the last hour the deadline names the golden hour it sits on');
  assert.match(lastHour, /br-ot-sun/, 'and the row itself is the same daylight row');

  // The shared on-trail card now uses the same last-hour default.
  const card = withWindow(onTrailWindow(SUN_DAY), () => renderTrailSunWarningHtml({
    draft: { ...READY_DRAFT, startDate: '2026-09-18T08:00' },
    now: '2026-09-18T16:30:00',
    env: { onTrail: true, weatherData: caseWeather({}) },
  }));
  assert.doesNotMatch(card, /br-ot-sun/, 'more than 1h before sunset stays hidden by default');
  assert.doesNotMatch(card, /golden hour/, 'and it does not add the golden-hour note');
});

test('TripDialerCompanionCard: a trip still in the future shows no daylight countdown', () => {
  // The sun rows answer TODAY (sunset 20:40, "7h 40m of light left"). On a trip
  // that starts next month that is a fact about the reader's evening, not the
  // walk's — user report: "Sunset 17:47 — 9h 15m of light left" on a trip too
  // far in the future. A start later than the render day's own end hides both.
  const w = onTrailWindow(SUN_DAY);
  const html = withWindow(w, () => renderCompanionCardHtml({
    draft: { ...READY_DRAFT, startDate: '2026-10-20T08:30', durationHours: 9 },
    gear: PACKED_GEAR, phase: 'active', now: '2026-09-18T13:00:00',
    env: { ...FULL_ENV, onTrail: true, weatherData: caseWeather({}) },
  }));
  assert.doesNotMatch(html, /br-ot-sun/, 'no daylight countdown before the trip has its own day');
  assert.doesNotMatch(html, /br-ot-sunrise/, 'and no sunrise window either');

  // Later TODAY still shares the light that is left, so the row stays.
  const today = withWindow(onTrailWindow(SUN_DAY), () => renderCompanionCardHtml({
    draft: { ...READY_DRAFT, startDate: '2026-09-18T19:30', durationHours: 2 },
    gear: PACKED_GEAR, phase: 'active', now: '2026-09-18T19:50:00',
    env: { ...FULL_ENV, onTrail: true, weatherData: caseWeather({}) },
  }));
  assert.match(today, /Sunset 20:40/, 'a trip later today keeps its evening reading');
});

test('TripDialerCompanionCard: an unknown temperature omits the clause rather than printing "—°"', () => {
  // The payload has no day block (pre-forecast boot): the window is still the
  // card's news, but the temperatures are not known and are not invented.
  const { html } = sunWindowHtml(SUN_DAY, BEFORE_RISE, { weatherData: { current: { temp: 6 } } });
  assert.match(html, /Sunrise 06:14 — in 42m · best window to move is first light/,
    'the window renders without the temperature clause');
  assert.doesNotMatch(html, /° now,/);

  // Neither number alone is enough — a window is never "6° now, —° high".
  const { html: noNow } = sunWindowHtml(SUN_DAY, BEFORE_RISE, { weatherData: { days: [{ actualHigh: 24 }] } });
  assert.match(noNow, /Sunrise 06:14 — in 42m · best window to move is first light/);
  assert.doesNotMatch(noNow, /° now,/);
});

test('TripDialerCompanionCard: with no solar seam at all there is no sun window', () => {
  const { html } = sunWindowHtml({ TripTimeAdvisor: undefined }, BEFORE_RISE, { weatherData: caseWeather({}) });
  assert.doesNotMatch(html, /br-ot-sunrise/, 'no calculator ⇒ no window (never a guessed sunrise)');
  assert.doesNotMatch(html, /br-ot-sun/, 'and no daylight row either');
});

// ── The card's check-in is the route card's check-in ─────────────────────
//
// User report 2026-12-06: pressing the on-trail card's "Check in" did nothing
// (on the Briefing host it bubbled to the card's own activation instead of
// logging the stop), while the route card's "Start from here" advanced the
// trip. ONE resolver now performs the SAME store write, so these assertions are
// about the write — the index, the route key, the trip start — and about the
// recovery the confirmation carries.
test('TripDialerCompanionCard: runCheckin logs the NEXT stop through the route store', () => {
  const calls = { checkIn: [], toasts: [] };
  const w = onTrailWindow({
    WaypointCheckins: {
      checkIn: (store, draft, opts) => { calls.checkIn.push(opts); return { ok: true, wpId: 'w3' }; },
      tripStartMs: () => 1700000000000,
      EVENT: 'td:waypoint-checkin',
    },
    RouteUiHelpers: { activeRouteKey: () => 'route-42' },
    globalShowToast: (msg, tone) => { calls.toasts.push({ msg: msg, tone: tone }); },
    tdDraftKey: () => 'td_shell_designer_draft',
  });
  w.localStorage.setItem('td_shell_designer_draft', JSON.stringify({ ...READY_DRAFT, startDate: new Date(Date.now() - 3600000).toISOString() }));

  const ok = withWindow(w, () => TripDialerCompanionCard.runCheckin());
  assert.equal(ok, true, 'the check-in reported success');
  assert.equal(calls.checkIn.length, 1, 'exactly one store write');
  const opts = calls.checkIn[0];
  assert.equal(opts.index, 2, 'the index is the stop the card names (Refugio, the third)');
  assert.deepEqual(opts.waypoints, ON_TRAIL_WPS, 'the store gets the route the card projected');
  assert.equal(opts.routeKey, 'route-42', 'the route key comes from the shared helper, not a local guess');
  assert.equal(opts.since, 1700000000000, 'and the trip start is the store\'s own, so the pace sample is honest');
  assert.equal(calls.toasts.length, 1, 'one confirmation');
  assert.match(calls.toasts[0].msg, /Checked in/, 'it says what happened');
  assert.equal(calls.toasts[0].tone, 'success', 'and it is a success toast');
});

test('TripDialerCompanionCard: the confirmation carries an Undo for the record it just wrote', () => {
  const removed = [];
  const list = [{ wpId: 'w3', routeKey: 'route-42' }, { wpId: 'w1', routeKey: 'route-42' }];
  let toastOpts = null;
  const w = onTrailWindow({
    WaypointCheckins: {
      checkIn: () => ({ ok: true, wpId: 'w3' }),
      loadCheckins: () => list,
      removeCheckin: (l, sel) => { removed.push(sel); return l.filter((r) => r.wpId !== sel.wpId); },
      saveCheckins: (next) => { w.__saved = next; },
      EVENT: 'td:waypoint-checkin',
    },
    globalShowToast: (msg, tone, opts) => { toastOpts = opts; },
    tdDraftKey: () => 'td_shell_designer_draft',
  });
  w.localStorage.setItem('td_shell_designer_draft', JSON.stringify({ ...READY_DRAFT, startDate: new Date(Date.now() - 3600000).toISOString() }));

  withWindow(w, () => TripDialerCompanionCard.runCheckin());
  assert.ok(toastOpts && toastOpts.action && typeof toastOpts.action.onPress === 'function',
    'the toast offers the store\'s own removal');
  toastOpts.action.onPress();
  assert.equal(removed.length, 1, 'pressing Undo removes the check-in it announced');
  assert.equal(removed[0].wpId, 'w3', 'the record is the one the store returned');
  assert.equal(w.__saved.length, 1, 'and the shortened list is written back');
});

test('TripDialerCompanionCard: a refused write says so and reports failure', () => {
  const toasts = [];
  const w = onTrailWindow({
    WaypointCheckins: { checkIn: () => ({ ok: false }), EVENT: 'td:waypoint-checkin' },
    globalShowToast: (msg, tone) => { toasts.push({ msg: msg, tone: tone }); },
    tdDraftKey: () => 'td_shell_designer_draft',
  });
  w.localStorage.setItem('td_shell_designer_draft', JSON.stringify({ ...READY_DRAFT, startDate: new Date(Date.now() - 3600000).toISOString() }));

  assert.equal(withWindow(w, () => TripDialerCompanionCard.runCheckin()), false,
    'a refused write is a failure, not a silent success');
  assert.equal(toasts.length, 1, 'and it is announced');
  assert.equal(toasts[0].tone, 'warning', 'as a warning');
});

test('TripDialerCompanionCard: nothing to check in to is a no-op, never a toast', () => {
  const toasts = [];
  const base = {
    globalShowToast: (msg, tone) => { toasts.push(tone); },
    tdDraftKey: () => 'td_shell_designer_draft',
    WaypointCheckins: { checkIn: () => ({ ok: true }), EVENT: 'td:waypoint-checkin' },
  };
  const wNoStore = onTrailWindow({ ...base, WaypointCheckins: undefined });
  wNoStore.localStorage.setItem('td_shell_designer_draft', JSON.stringify(READY_DRAFT));
  assert.equal(withWindow(wNoStore, () => TripDialerCompanionCard.runCheckin()), false,
    'no store seam (pre-boot) → false, not a crash');

  // The chain is complete: the card offers no check-in, so the resolver must
  // not write one either.
  const wDone = onTrailWindow({
    ...base,
    atCurrentLocation: () => ({
      waypoints: ON_TRAIL_WPS, current: null, complete: true, total: ON_TRAIL_WPS.length,
      visitedIds: ON_TRAIL_WPS.map((w2) => w2.id), arrivedCount: ON_TRAIL_WPS.length,
    }),
  });
  wDone.localStorage.setItem('td_shell_designer_draft', JSON.stringify({ ...READY_DRAFT, startDate: new Date(Date.now() - 3600000).toISOString() }));
  assert.equal(withWindow(wDone, () => TripDialerCompanionCard.runCheckin()), false,
    'a completed chain has nothing to advance');
  assert.equal(toasts.length, 0, 'and neither case shows a toast');
});

test('TripDialerCompanionCard: both hosts route the check-in through the one resolver', () => {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const briefing = fs.readFileSync(path.join(here, '..', 'panels', 'BriefingPanel.mjs'), 'utf8');
  const at = fs.readFileSync(path.join(here, '..', 'views', 'widgets', 'ActiveTripFullWidget.mjs'), 'utf8');
  assert.match(briefing, /closest\('\[data-br-checkin\]'\)/,
    'the Briefing host claims the press before card activation');
  assert.match(briefing, /TripDialerCompanionCard\.runCheckin\(\)/,
    '…and runs the shared resolver');
  assert.match(at, /TripDialerCompanionCard\.runCheckin\(\)/,
    'the Active Trip host falls back to the same resolver when its route button is absent');
});

test('TripDialerCompanionCard: the pitch cell counts down to camp, or to breaking camp', () => {
  // User request 2026-12-11: "if pitch is one for the trip (overnight) mention
  // here how long do we have until recommended camp (or camp break depending on
  // the day)". The clocks are TripTimeAdvisor's own — the ones the weather
  // timeline prints — and `now` is pinned, so the countdowns are asserted at a
  // stated hour instead of whenever the suite happens to run.
  const TTA = {
    computeSunTimes: () => ({ sunrise: 6 * 60 + 40, sunset: 20 * 60 + 14 }),
    recommendedCamp: () => '8:14 PM',
    recommendedDepart: () => ({ time: '7:10 AM', iso: '07:10' }),
    parseTimeToMinutes: (txt) => {
      const m = /^(\d{1,2}):(\d{2})\s*(AM|PM)?/i.exec(String(txt || '').trim());
      if (!m) return null;
      let h = Number(m[1]);
      if (/pm/i.test(m[3] || '') && h < 12) h += 12;
      return h * 60 + Number(m[2]);
    },
  };

  const render = (draft, nowMs, pitchApplies) => withWindow({ TripTimeAdvisor: TTA }, () =>
    renderCompanionCardHtml({
      draft: draft,
      phase: 'prep',
      gear: { packed: 0, total: 5 },
      departs: 'Today',
      now: nowMs,
      verdict: {
        pct: 100, pending: 0, total: 5, blocker: null,
        pillars: { route: true, weather: true, gear: true, pitch: true, sos: true },
        pitchApplies: pitchApplies !== false,
      },
      env: { isPluginEnabled: () => true, overnight: pitchApplies !== false },
    }));

  const values = (html) => (html.match(/<strong class="br-tp-val" title="[^"]*">[^<]*/g) || []).join(' | ');

  // Day 1, 09:00 — the evening's camp is 11h 14m away.
  const firstDay = { origin: 'Trailhead', startDate: '2026-06-10T07:00', endDate: '2026-06-11T09:00' };
  const morning = render(firstDay, new Date(2026, 5, 10, 9, 0, 0).getTime());
  assert.match(morning, /Pitch camp/, 'a camp night states the camp label');
  assert.match(morning, /8:14 PM · in 11h 14m/,
    'beside the timeline clock, how long until it (got ' + values(morning) + ')');

  // Day 2 (a night already spent), 06:00 — the morning breaks camp first.
  const secondDay = { origin: 'Trailhead', startDate: '2026-06-09T07:00', endDate: '2026-06-11T09:00' };
  const dawn = render(secondDay, new Date(2026, 5, 10, 6, 0, 0).getTime());
  assert.match(dawn, /Break camp/, 'after a night on the trail the next milestone is breaking camp');
  assert.match(dawn, /7:10 AM · in 1h 10m/, 'with its own countdown (got ' + values(dawn) + ')');
  assert.doesNotMatch(dawn, /Pitch camp/, 'one milestone per cell, never both');

  // Past the recommended hour, still inside the trip: "Now", not a negative countdown.
  const evening = render(firstDay, new Date(2026, 5, 10, 21, 0, 0).getTime());
  assert.match(evening, /8:14 PM · Now/, 'a due camp reads Now (got ' + values(evening) + ')');

  // A day trip has no campsite, so it has no pitch cell at all.
  const dayTrip = render({ origin: 'Trailhead', startDate: '2026-06-10T07:00' }, new Date(2026, 5, 10, 9, 0, 0).getTime(), false);
  assert.doesNotMatch(dayTrip, /Pitch camp|Break camp/, 'a day trip draws no pitch cell');
});

test('TripDialerCompanionCard: the grid states the trip distance as its fourth cell', () => {
  // User request 2026-12-14: "we need a fourth element (cell)" — Departs /
  // Window / Gear left the second row of a two-column grid half empty. The cell
  // states the trip's OWN distance, and a trip that states none draws no cell
  // rather than a made-up one.
  const params = (draft) => ({
    draft: draft,
    phase: 'prep',
    gear: { packed: 0, total: 5 },
    departs: 'Today',
    now: new Date(2026, 5, 10, 9, 0, 0).getTime(),
    verdict: {
      pct: 100, pending: 0, total: 5, blocker: null,
      pillars: { route: true, weather: true, gear: true, pitch: true, sos: true },
      pitchApplies: false,
    },
    env: { isPluginEnabled: () => true, overnight: false },
  });
  const cells = (html) => html.match(/<span class="br-tp-lbl">[\s\S]*?<\/strong>/g) || [];
  const walked = renderCompanionCardHtml(params({ origin: 'Trailhead', startDate: '2026-06-10T07:00', distance: 9.44 }));
  const distCell = cells(walked).filter((c) => /Distance/.test(c))[0] || '';
  assert.ok(distCell !== '', 'a trip that states a distance draws the cell');
  assert.match(distCell, /9\.4 km/, 'at one decimal, in km (got ' + distCell + ')');
  const none = renderCompanionCardHtml(params({ origin: 'Trailhead', startDate: '2026-06-10T07:00' }));
  assert.equal(cells(none).filter((c) => /Distance/.test(c)).length, 0,
    'and a trip with no stated distance draws none');
});
